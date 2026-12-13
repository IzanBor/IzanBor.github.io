// Local development only. Compiled in memory by Windows PowerShell / .NET.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;

namespace Ukara
{
    public sealed class LocalPreviewServer : IDisposable
    {
        private readonly string root;
        private readonly TcpListener listener = new TcpListener(IPAddress.Loopback, 4173);
        private readonly HashSet<TcpClient> clients = new HashSet<TcpClient>();
        private volatile bool stopping;
        private Thread acceptThread;
        private static readonly Dictionary<string, string> Types = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase) {
            { ".html", "text/html; charset=utf-8" }, { ".css", "text/css; charset=utf-8" },
            { ".js", "text/javascript; charset=utf-8" }, { ".mjs", "text/javascript; charset=utf-8" },
            { ".json", "application/json; charset=utf-8" }, { ".png", "image/png" },
            { ".jpg", "image/jpeg" }, { ".jpeg", "image/jpeg" }, { ".webp", "image/webp" },
            { ".mp4", "video/mp4" }, { ".webm", "video/webm" }, { ".woff2", "font/woff2" },
            { ".svg", "image/svg+xml" }, { ".ico", "image/x-icon" }, { ".gif", "image/gif" }
        };

        public LocalPreviewServer(string directory) {
            root = Path.GetFullPath(directory).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
        }

        public void Start() {
            listener.Server.ExclusiveAddressUse = true;
            try { listener.Start(16); }
            catch (SocketException error) {
                throw new InvalidOperationException("No se puede escuchar en 127.0.0.1:4173. El puerto puede estar ocupado o bloqueado. Cierra la otra vista previa; no se cambiara de puerto.", error);
            }
            acceptThread = new Thread(AcceptLoop);
            acceptThread.IsBackground = true;
            acceptThread.Start();
        }

        private void AcceptLoop() {
            while (!stopping) {
                TcpClient client;
                try { client = listener.AcceptTcpClient(); }
                catch (SocketException) { if (stopping) return; continue; }
                catch (ObjectDisposedException) { return; }
                lock (clients) {
                    if (stopping || clients.Count >= 16) { client.Close(); continue; }
                    clients.Add(client);
                }
                ThreadPool.QueueUserWorkItem(delegate { Handle(client); });
            }
        }

        private static void Headers(Stream stream, int status, string reason, long length, string type, string extra) {
            string text = "HTTP/1.1 " + status + " " + reason + "\r\n" +
                "Content-Length: " + length.ToString(CultureInfo.InvariantCulture) + "\r\n" +
                "Content-Type: " + type + "\r\n" +
                "Cache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n" + extra + "\r\n";
            byte[] bytes = Encoding.ASCII.GetBytes(text);
            stream.Write(bytes, 0, bytes.Length);
        }

        private static void Error(Stream stream, int status, string reason, bool head, string extra) {
            byte[] body = Encoding.UTF8.GetBytes(status + " " + reason + "\n");
            Headers(stream, status, reason, body.Length, "text/plain; charset=utf-8", extra);
            if (!head) stream.Write(body, 0, body.Length);
        }

        private string Resolve(string target) {
            // Only origin-form URLs; no proxies, network paths or alternate streams.
            if (!target.StartsWith("/") || target.StartsWith("//")) return null;
            string url = target.Split('?')[0];
            string decoded = Uri.UnescapeDataString(url);
            if (decoded.IndexOfAny(new char[] { '\\', ':', '\0', '%', '#', '?' }) >= 0) return null;
            if (decoded == "/") decoded = "/index.html";
            string[] parts = decoded.Substring(1).Split('/');
            foreach (string part in parts) {
                if (part.Length == 0 || part.StartsWith(".") || part.EndsWith(".") || part.EndsWith(" ") ||
                    part.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0) return null;
            }
            string extension = Path.GetExtension(decoded);
            if (!Types.ContainsKey(extension)) return null;
            // Serve only the public web tree, never scripts, README, Git or tool state.
            bool allowed = parts.Length == 1 && parts[0] == "index.html";
            if (parts.Length > 1) {
                allowed = (parts[0] == "pages" && extension == ".html") ||
                    (parts[0] == "css" && extension == ".css") ||
                    (parts[0] == "js" && (extension == ".js" || extension == ".mjs")) ||
                    (parts[0] == "data" && extension == ".json") || parts[0] == "assets";
            }
            if (!allowed) return null;
            string file = Path.GetFullPath(Path.Combine(root, String.Join(Path.DirectorySeparatorChar.ToString(), parts)));
            if (!file.StartsWith(root, StringComparison.OrdinalIgnoreCase)) return null;
            string current = root;
            foreach (string part in parts) {
                current = Path.Combine(current, part);
                if ((File.Exists(current) || Directory.Exists(current)) &&
                    (File.GetAttributes(current) & FileAttributes.ReparsePoint) != 0) return null;
            }
            return file;
        }

        private void Handle(TcpClient client) {
            try {
                client.ReceiveTimeout = 5000;
                client.SendTimeout = 15000;
                using (NetworkStream stream = client.GetStream()) {
                    var header = new StringBuilder();
                    DateTime deadline = DateTime.UtcNow.AddSeconds(5);
                    while (header.Length < 16384) {
                        if (DateTime.UtcNow > deadline) return;
                        int value = stream.ReadByte();
                        if (value < 0) return;
                        header.Append((char)value);
                        int n = header.Length;
                        if (n >= 4 && header[n-4] == '\r' && header[n-3] == '\n' && header[n-2] == '\r' && header[n-1] == '\n') break;
                    }
                    if (header.Length >= 16384) { Error(stream, 431, "Request Header Fields Too Large", false, ""); return; }
                    string[] lines = header.ToString().Split(new string[] { "\r\n" }, StringSplitOptions.None);
                    string[] first = lines[0].Split(' ');
                    if (first.Length != 3 || (first[2] != "HTTP/1.1" && first[2] != "HTTP/1.0")) { Error(stream, 400, "Bad Request", false, ""); return; }
                    bool head = first[0] == "HEAD";
                    if (!head && first[0] != "GET") { Error(stream, 405, "Method Not Allowed", false, "Allow: GET, HEAD\r\n"); return; }
                    var fields = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                    for (int i = 1; i < lines.Length && lines[i] != ""; i++) {
                        int colon = lines[i].IndexOf(':');
                        if (colon < 1) { Error(stream, 400, "Bad Request", head, ""); return; }
                        string name = lines[i].Substring(0, colon);
                        if (fields.ContainsKey(name)) { Error(stream, 400, "Bad Request", head, ""); return; }
                        fields[name] = lines[i].Substring(colon + 1).Trim();
                    }
                    string host;
                    if (!fields.TryGetValue("Host", out host) || host != "127.0.0.1:4173") { Error(stream, 403, "Forbidden", head, ""); return; }
                    string file;
                    try { file = Resolve(first[1]); }
                    catch (ArgumentException) { file = null; }
                    catch (NotSupportedException) { file = null; }
                    catch (PathTooLongException) { file = null; }
                    if (file == null) { Error(stream, 403, "Forbidden", head, ""); return; }
                    if (!File.Exists(file)) { Error(stream, 404, "Not Found", head, ""); return; }
                    using (var input = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)) {
                        long total = input.Length, start = 0, end = total - 1;
                        string range;
                        bool partial = false;
                        // HEAD ignores Range. Multiple ranges may legally be ignored (full 200).
                        if (!head && !fields.ContainsKey("If-Range") && fields.TryGetValue("Range", out range) &&
                            range.StartsWith("bytes=", StringComparison.OrdinalIgnoreCase) && !range.Contains(",")) {
                            string[] bounds = range.Substring(6).Split('-');
                            bool valid = bounds.Length == 2 && total > 0;
                            long number;
                            if (valid && bounds[0] == "") {
                                valid = Int64.TryParse(bounds[1], NumberStyles.None, CultureInfo.InvariantCulture, out number) && number > 0;
                                if (valid) start = total - Math.Min(total, number);
                            } else if (valid) {
                                valid = Int64.TryParse(bounds[0], NumberStyles.None, CultureInfo.InvariantCulture, out start) && start < total;
                                if (bounds[1] != "") {
                                    valid = valid && Int64.TryParse(bounds[1], NumberStyles.None, CultureInfo.InvariantCulture, out end);
                                    end = Math.Min(end, total - 1);
                                }
                                valid = valid && end >= start;
                            }
                            if (!valid) { Error(stream, 416, "Range Not Satisfiable", false, "Content-Range: bytes */" + total + "\r\nAccept-Ranges: bytes\r\n"); return; }
                            partial = true;
                        }
                        long count = total == 0 ? 0 : end - start + 1;
                        string extra = "Accept-Ranges: bytes\r\n";
                        if (partial) extra += "Content-Range: bytes " + start + "-" + end + "/" + total + "\r\n";
                        Headers(stream, partial ? 206 : 200, partial ? "Partial Content" : "OK", count, Types[Path.GetExtension(file)], extra);
                        if (head) return;
                        input.Position = start;
                        byte[] buffer = new byte[65536];
                        while (count > 0 && !stopping) {
                            int read = input.Read(buffer, 0, (int)Math.Min(buffer.Length, count));
                            if (read == 0) break;
                            stream.Write(buffer, 0, read);
                            count -= read;
                        }
                    }
                }
            }
            catch (IOException) { /* Browser disconnected, timeout or file changed during a read. */ }
            catch (SocketException) { }
            catch (ObjectDisposedException) { }
            catch (UnauthorizedAccessException) { }
            finally { lock (clients) { clients.Remove(client); } client.Close(); }
        }

        public void Dispose() {
            stopping = true;
            listener.Stop();
            lock (clients) { foreach (TcpClient client in clients) client.Close(); }
            if (acceptThread != null) acceptThread.Join(1000);
        }
    }
}
