@echo off
setlocal
title Ukara - Vista previa local
set "UKARA_PREVIEW_ROOT=%~dp0"
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -Command "& { try { $source = [IO.File]::ReadAllText((Join-Path $env:UKARA_PREVIEW_ROOT 'scripts\serve-windows.ps1')); & ([scriptblock]::Create($source)) -Root $env:UKARA_PREVIEW_ROOT } catch { Write-Host ('ERROR: ' + $_.Exception.Message); exit 1 } }"
if errorlevel 1 (
  echo.
  echo No se pudo iniciar la vista previa. Consulta el mensaje anterior.
  pause
)
endlocal
