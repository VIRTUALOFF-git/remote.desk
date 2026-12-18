# Сборка программы для Windows из нашей копии кода (engine/client).
# Вызывается из .github/workflows/engine-windows.yml; можно запускать и вручную
# в Developer PowerShell (нужны Visual Studio 2022 с C++ и Clang, xmake ≥ 3.1.1, NSIS).
#
# Результат — в engine/client/apps/desktop/scripts/windows/:
#   *-win-x64-<версия>.exe            установщик (со службой Windows — нужен для экрана входа)
#   *-win-x64-portable-<версия>.zip   разовая программа без установки
#
# Адрес сервиса для разовой программы (ввод кода от инженера) зашивается при
# сборке: параметр -ServiceUrl или переменная окружения VIRTUALOFF_SERVICE_URL,
# например https://service.example. В репозитории адрес не хранится.

param(
  [Parameter(Mandatory = $true)]
  [string]$Version,
  [string]$ServiceUrl = $env:VIRTUALOFF_SERVICE_URL,
  [switch]$SkipInstaller
)

$ErrorActionPreference = "Stop"
$clientRoot = Join-Path $PSScriptRoot "..\client" | Resolve-Path
$pkgScript = Join-Path $clientRoot "apps\desktop\scripts\windows\pkg.ps1"
$ServiceUrl = if ($ServiceUrl) { $ServiceUrl.Trim() } else { "" }

function Invoke-Checked {
  param([string]$Exe, [string[]]$Arguments)
  & $Exe @Arguments
  if ($LASTEXITCODE -ne 0) { throw "$Exe $($Arguments -join ' ') завершился с кодом $LASTEXITCODE" }
}

function Invoke-Test {
  param([string]$Target)
  Invoke-Checked xmake @("b", "-y", $Target)
  Invoke-Checked xmake @("r", $Target)
}

function Build-Variant {
  param([bool]$Portable)
  $portableFlag = if ($Portable) { "true" } else { "false" }
  $configure = @("f", "-c", "-p", "windows", "-a", "x64", "-m", "release",
    "--VIRTUALOFF_VERSION=$Version", "--VIRTUALOFF_PORTABLE=$portableFlag", "--USE_CUDA=false", "-y")
  if ($Portable) {
    if ($ServiceUrl -and $ServiceUrl -notmatch '^https://[A-Za-z0-9.\-:\[\]]+[A-Za-z0-9./\-_~]*$') {
      throw "Адрес сервиса должен начинаться с https:// и не содержать пробелов, кавычек и параметров"
    }
    if ($ServiceUrl) {
      $configure += "--VIRTUALOFF_SERVICE_URL=$ServiceUrl"
    } else {
      Write-Warning "Адрес сервиса не задан: разовая программа покажет «Программа собрана без адреса сервиса»."
    }
  }
  Invoke-Checked xmake $configure
  Invoke-Checked xmake @("b", "-y", "virtualoff")
  if ($Portable) {
    # Тест протокола ядра (разбор сообщений, в том числе рисования) — один раз на сборку.
    Invoke-Test "virtualoff_wire_test"
    # Окно согласия на подключение: разбор сообщений, очередь и отсчёт.
    Invoke-Test "connect_consent_test"
    # Разовая программа: ввод кода, запрос и ответ сервиса, временная папка данных.
    Invoke-Test "one_time_code_test"
    Invoke-Test "path_manager_portable_test"
    # Разовая программа запускается и рядом с установленной.
    Invoke-Test "instance_application_test"
    Invoke-Test "instance_application_installed_test"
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
