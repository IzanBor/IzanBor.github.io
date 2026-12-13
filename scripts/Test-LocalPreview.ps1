# Native integration tests; temporary binary fixtures are removed in finally.
param([string]$Root = (Split-Path $PSScriptRoot -Parent))
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath($Root)
Add-Type -Path (Join-Path $root 'scripts\LocalPreviewServer.cs')
$server = New-Object Ukara.LocalPreviewServer($root)
$fixture = Join-Path $root ('assets\preview-test-' + [Guid]::NewGuid().ToString('N'))
$passed = 0

function Request([string]$Target, [string]$Extra = '', [string]$Method = 'GET', [string]$HostValue = '127.0.0.1:4173') {
    $client = New-Object Net.Sockets.TcpClient
    try {
        $client.ReceiveTimeout = 5000
        $client.SendTimeout = 5000
        $client.Connect('127.0.0.1', 4173)
        $stream = $client.GetStream()
        $bytes = [Text.Encoding]::ASCII.GetBytes("$Method $Target HTTP/1.1`r`nHost: $HostValue`r`n${Extra}Connection: close`r`n`r`n")
        $stream.Write($bytes, 0, $bytes.Length)
        $memory = New-Object IO.MemoryStream
        $stream.CopyTo($memory)
        $raw = $memory.ToArray()
        $text = [Text.Encoding]::GetEncoding(28591).GetString($raw)
        $split = $text.IndexOf("`r`n`r`n")
        if ($split -lt 0) { throw 'Invalid HTTP response' }
        return @{ Header = $text.Substring(0, $split); Body = $text.Substring($split + 4); Status = [int]$text.Split(' ')[1] }
    }
    finally { $client.Close() }
}
function Check([bool]$Condition, [string]$Name) {
    if (-not $Condition) { throw "FAIL: $Name" }
    $script:passed++
    Write-Host "PASS: $Name"
}

try {
    $server.Start()
    $listeners = @([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() | Where-Object { $_.Port -eq 4173 })
    Check ($listeners.Count -eq 1 -and $listeners[0].Address.ToString() -eq '127.0.0.1') 'Listening exclusively on IPv4 loopback'
    $paths = @('/index.html') + @(Get-ChildItem (Join-Path $root 'pages') -Filter '*.html' | ForEach-Object { '/pages/' + $_.Name }) +
        @(Get-ChildItem (Join-Path $root 'css') -Filter '*.css' | ForEach-Object { '/css/' + $_.Name }) +
        @(Get-ChildItem (Join-Path $root 'js') -Filter '*.js' | ForEach-Object { '/js/' + $_.Name }) +
        @(Get-ChildItem (Join-Path $root 'data') -Filter '*.json' | ForEach-Object { '/data/' + $_.Name })
    foreach ($path in $paths) { Check ((Request $path).Status -eq 200) "HTTP 200 $path" }
    Check ((Request '/').Body -eq [IO.File]::ReadAllText((Join-Path $root 'index.html'), [Text.Encoding]::GetEncoding(28591))) 'Home bytes preserved'
    Check ((Request '/js/main.js').Header.Contains('Content-Type: text/javascript')) 'JavaScript module MIME'
    Check ((Request '/data/translations.json').Header.Contains('Content-Type: application/json')) 'JSON MIME'
    Check ((Request '/css/base.css').Header.Contains('Content-Type: text/css')) 'CSS MIME'
    Check ((Request '/?refresh=1').Header.Contains('Cache-Control: no-store')) 'Refresh without cached response'
    $null = New-Item -ItemType Directory -Path $fixture
    $prefix = '/assets/' + [IO.Path]::GetFileName($fixture)
    $mimes = @{ png='image/png'; jpg='image/jpeg'; webp='image/webp'; mp4='video/mp4'; webm='video/webm'; woff2='font/woff2' }
    foreach ($extension in $mimes.Keys) {
        [IO.File]::WriteAllBytes((Join-Path $fixture "sample.$extension"), [byte[]](0..255))
        $reply = Request "$prefix/sample.$extension"
        Check ($reply.Status -eq 200 -and $reply.Header.Contains('Content-Type: ' + $mimes[$extension]) -and $reply.Body.Length -eq 256) "MIME and binary length .$extension"
    }
    foreach ($extension in @('mp4', 'webm')) {
        $url = "$prefix/sample.$extension"
        $r = Request $url "Range: bytes=10-19`r`n"
        Check ($r.Status -eq 206 -and $r.Header.Contains('Content-Range: bytes 10-19/256') -and $r.Body.Length -eq 10 -and [int][char]$r.Body[0] -eq 10) "Closed range .$extension"
        $r = Request $url "Range: bytes=250-`r`n"
        Check ($r.Status -eq 206 -and $r.Body.Length -eq 6) "Open range .$extension"
        $r = Request $url "Range: bytes=-8`r`n"
        Check ($r.Status -eq 206 -and $r.Header.Contains('Content-Range: bytes 248-255/256') -and $r.Body.Length -eq 8) "Suffix range .$extension"
        $r = Request $url "Range: bytes=999-`r`n"
        Check ($r.Status -eq 416 -and $r.Header.Contains('Content-Range: bytes */256')) "Unsatisfiable range .$extension"
    }
    $r = Request "$prefix/sample.mp4" "Range: bytes=0-1,4-5`r`n"
    Check ($r.Status -eq 200 -and $r.Body.Length -eq 256) 'Multiple ranges return full representation'
    $r = Request "$prefix/sample.mp4" '' 'HEAD'
    Check ($r.Status -eq 200 -and $r.Body.Length -eq 0 -and $r.Header.Contains('Content-Length: 256')) 'HEAD without response body'
    [IO.File]::WriteAllText((Join-Path $fixture 'reload.json'), 'before')
    Check ((Request "$prefix/reload.json").Body -eq 'before') 'Read initial file'
    [IO.File]::WriteAllText((Join-Path $fixture 'reload.json'), 'after')
    Check ((Request "$prefix/reload.json").Body -eq 'after') 'Read edited file without restarting'
    foreach ($target in @('/.git/config', '/.gitkeep', '/README.md', '/ABRIR_PORTFOLIO.bat', '/scripts/serve.cjs', '/scripts/LocalPreviewServer.cs', '/../index.html', '/assets/%2e%2e/index.html', '/assets/%252e%252e/index.html', '/assets/..%5cindex.html', '/index.html:secret', '//127.0.0.1/index.html')) {
        Check ((Request $target).Status -eq 403) "Forbidden $target"
    }
    Check ((Request '/pages/missing.html').Status -eq 404) 'Missing resource 404'
    Check ((Request '/' '' 'POST').Status -eq 405) 'Read-only methods'
    Check ((Request '/' '' 'GET' 'example.com').Status -eq 403) 'Reject foreign Host'
    $second = New-Object Ukara.LocalPreviewServer($root)
    $occupied = $false
    try { $second.Start() } catch { $occupied = $true } finally { $second.Dispose() }
    Check $occupied 'Occupied port fails without changing port'
}
finally {
    $server.Dispose()
    $safeParent = [IO.Path]::GetFullPath((Join-Path $root 'assets')) + [IO.Path]::DirectorySeparatorChar
    if ([IO.Path]::GetFullPath($fixture).StartsWith($safeParent, [StringComparison]::OrdinalIgnoreCase) -and (Test-Path -LiteralPath $fixture)) {
        Remove-Item -LiteralPath $fixture -Recurse -Force
    }
}
$restart = New-Object Ukara.LocalPreviewServer($root)
try { $restart.Start(); Check ((Request '/').Status -eq 200) 'Port released and server restarts' }
finally { $restart.Dispose() }
Write-Host "TOTAL: $passed checks passed. No browser or real media decoding tested."
