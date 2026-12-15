# Сборка программы для Windows из нашей копии кода (engine/client).
# Вызывается из .github/workflows/engine-windows.yml; можно запускать и вручную
# в Developer PowerShell (нужны Visual Studio 2022 с C++ и Clang, xmake ≥ 3.1.1, NSIS).
#
# Результат — в engine/client/apps/desktop/scripts/windows/:
#   *-win-x64-<версия>.exe            установщик (со службой Windows — нужен для экрана входа)
#   *-win-x64-portable-<версия>.zip   разовая программа без установки

param(
  [Parameter(Mandatory = $true)]
  [string]$Version,
  [switch]$SkipInstaller
)

$ErrorActionPreference = "Stop"
$clientRoot = Join-Path $PSScriptRoot "..\client" | Resolve-Path
$pkgScript = Join-Path $clientRoot "apps\desktop\scripts\windows\pkg.ps1"

function Invoke-Checked {
  param([string]$Exe, [string[]]$Arguments)
  & $Exe @Arguments
  if ($LASTEXITCODE -ne 0) { throw "$Exe $($Arguments -join ' ') завершился с кодом $LASTEXITCODE" }
}

function Build-Variant {
  param([bool]$Portable)
  $portableFlag = if ($Portable) { "true" } else { "false" }
  Invoke-Checked xmake @("f", "-c", "-p", "windows", "-a", "x64", "-m", "release",
    "--VIRTUALOFF_VERSION=$Version", "--VIRTUALOFF_PORTABLE=$portableFlag", "--USE_CUDA=false", "-y")
  Invoke-Checked xmake @("b", "-y", "virtualoff")
  if ($Portable) {
    # Тест протокола ядра (разбор сообщений, в том числе рисования) — один раз на сборку.
    Invoke-Checked xmake @("b", "-y", "virtualoff_wire_test")
    Invoke-Checked xmake @("r", "virtualoff_wire_test")
    # Окно согласия на подключение: разбор сообщений, очередь и отсчёт.
    Invoke-Checked xmake @("b", "-y", "connect_consent_test")
    Invoke-Checked xmake @("r", "connect_consent_test")
  }
  if ($Portable) {
    & $pkgScript -Version $Version -Arch x64 -Portable
  } else {
    & $pkgScript -Version $Version -Arch x64
  }
}

Push-Location $clientRoot
try {
  Build-Variant -Portable $true
  if (-not $SkipInstaller) { Build-Variant -Portable $false }
} finally {
  Pop-Location
}
