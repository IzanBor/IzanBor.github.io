param(
    [Parameter(Mandatory = $true)][string]$Root,
    [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'
$Root = [IO.Path]::GetFullPath($Root)
if (-not [IO.File]::Exists((Join-Path $Root 'index.html'))) {
    throw 'No se encuentra index.html en la carpeta del portfolio.'
}
Add-Type -Path (Join-Path $Root 'scripts\LocalPreviewServer.cs')
$server = New-Object Ukara.LocalPreviewServer($Root)
try {
    $server.Start()
    Write-Host ''
    Write-Host 'UKARA - Vista previa local'
    Write-Host 'http://127.0.0.1:4173/'
    Write-Host 'Actualiza el navegador para ver tus cambios.'
    Write-Host 'Mantén esta ventana abierta. Ctrl+C o cerrar la ventana detiene el servidor.'
    Write-Host ''
    if (-not $NoBrowser) {
        try { Start-Process 'http://127.0.0.1:4173/' }
        catch { Write-Warning 'No se pudo abrir el navegador. Abre http://127.0.0.1:4173/ manualmente.' }
    }
    while ($true) { Start-Sleep -Milliseconds 200 }
}
finally { $server.Dispose() }
