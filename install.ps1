# batch-fast one-command installer for Windows PowerShell
# Local usage:
#   .\install.ps1
#   .\install.ps1 --project C:\path\to\repo
#   .\install.ps1 doctor
#   .\install.ps1 uninstall
# Remote usage:
#   irm https://raw.githubusercontent.com/dalisoft/batch-fast/main/install.ps1 | iex

$__batchFastScriptPath = ""
if ($null -ne $MyInvocation.MyCommand -and $null -ne $MyInvocation.MyCommand.PSObject.Properties["Path"]) {
  $__batchFastScriptPath = [string]$MyInvocation.MyCommand.Path
}
$__batchFastScriptRoot = if ($null -ne $PSScriptRoot) { [string]$PSScriptRoot } else { "" }
$__batchFastIsFile = -not [string]::IsNullOrEmpty($__batchFastScriptPath)
$__batchFastAcceptArgs = $__batchFastIsFile -or ($MyInvocation.InvocationName -eq "&")
$__batchFastArgList = New-Object 'System.Collections.Generic.List[string]'
if ($__batchFastAcceptArgs -and $null -ne $args) {
  foreach ($__batchFastItem in $args) {
    if ($null -ne $__batchFastItem) {
      $__batchFastArgList.Add([string]$__batchFastItem)
    }
  }
}
[string[]]$__batchFastRawArgs = $__batchFastArgList.ToArray()
$__batchFastState = @{ ExitCode = 0 }

& {
  param(
    [string[]]$InputArgs = @(),
    [string]$ScriptRoot = "",
    [hashtable]$State
  )

  $ErrorActionPreference = "Stop"
  $defaultRepo = "https://github.com/dalisoft/batch-fast.git"

  if (-not (Get-Command bun -ErrorAction SilentlyContinue)) {
    Write-Error "Bun >= 1.4.0 is required. Install Bun first: https://bun.com/"
    $State.ExitCode = 1
    return
  }

  $prevEap = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try {
    $bunVersionRaw = (& bun --version | Out-String).Trim()
    $bunCheckExit = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $prevEap
  }
  $bunVersion = $null
  $bunVersionCore = ($bunVersionRaw -split '[-+]')[0]
  if ($bunCheckExit -ne 0 -or -not [version]::TryParse($bunVersionCore, [ref]$bunVersion) -or $bunVersion -lt [version]"1.4.0") {
    Write-Error "Bun >= 1.4.0 is required (found $bunVersionRaw)."
    $State.ExitCode = 1
    return
  }

  $subcommands = @("install", "update", "config", "mcp", "mcp-config", "uninstall", "status", "doctor", "-h", "--help")
  $hasSubcmd = ($InputArgs.Length -gt 0) -and ($subcommands -contains $InputArgs[0])

  $forwardList = New-Object 'System.Collections.Generic.List[string]'
  if (-not $hasSubcmd) {
    $forwardList.Add("install")
  }
  foreach ($a in $InputArgs) {
    $forwardList.Add([string]$a)
  }
  [string[]]$forwardArgs = $forwardList.ToArray()

  function Invoke-BunInstaller {
    param(
      [string]$InstallerPath,
      [string[]]$ForwardArgs,
      [hashtable]$RunState
    )
    # Always build a >= 2 element [string[]] so Windows PowerShell 5.1 never
    # unwraps a 1-element array to a scalar [string] and splats it char-by-char
    # (e.g. "install" -> 'i' 'n' 's' 't' 'a' 'l' 'l').
    $argList = New-Object 'System.Collections.Generic.List[string]'
    # Bun reads .env and bunfig.toml (which can preload code) from the working directory.
    # Start the installer with the plugin's own, empty bunfig.toml instead; a checkout from
    # before that file existed gets --no-env-file alone.
    $argList.Add("--no-env-file")
    $bunConfig = Join-Path (Split-Path -Parent (Split-Path -Parent $InstallerPath)) "bunfig.toml"
    if (Test-Path -LiteralPath $bunConfig) {
      $argList.Add("--config=$bunConfig")
    }
    $argList.Add($InstallerPath)
    foreach ($fa in $ForwardArgs) {
      $argList.Add([string]$fa)
    }
    [string[]]$bunArgs = $argList.ToArray()

    $savedEap = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
      & bun @bunArgs
      $RunState.ExitCode = $LASTEXITCODE
    } finally {
      $ErrorActionPreference = $savedEap
    }
  }

  # In `irm ... | iex`, $ScriptRoot is empty. Never infer a local plugin from the
  # current workspace in that case, and verify plugin identity before running local scripts\install.mjs.
  if (-not [string]::IsNullOrEmpty($ScriptRoot)) {
    $localManifest = Join-Path $ScriptRoot "plugin.json"
    $localInstaller = Join-Path $ScriptRoot "scripts\install.mjs"
    if ((Test-Path -LiteralPath $localManifest) -and (Test-Path -LiteralPath $localInstaller)) {
      $isBatchFast = $false
      try {
        $manifestObj = Get-Content -LiteralPath $localManifest -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($null -ne $manifestObj -and [string]$manifestObj.name -eq "batch-fast") {
          $isBatchFast = $true
        }
      } catch {
        $isBatchFast = $false
      }
      if ($isBatchFast) {
        Invoke-BunInstaller -InstallerPath $localInstaller -ForwardArgs $forwardArgs -RunState $State
        return
      }
    }
  }

  $homeDir = if (-not [string]::IsNullOrWhiteSpace($env:USERPROFILE)) {
    $env:USERPROFILE
  } elseif (-not [string]::IsNullOrWhiteSpace($HOME)) {
    $HOME
  } else {
    ""
  }
  if ($hasSubcmd -and ($InputArgs[0] -ne "install") -and (-not [string]::IsNullOrWhiteSpace($homeDir))) {
    $defaultTarget = Join-Path $homeDir ".gemini\config\plugins\batch-fast"
    $installedInstaller = Join-Path $defaultTarget "scripts\install.mjs"
    if (Test-Path -LiteralPath $installedInstaller) {
      Invoke-BunInstaller -InstallerPath $installedInstaller -ForwardArgs $forwardArgs -RunState $State
      return
    }
  }

  $repoUrl = if ($env:BATCH_FAST_REPO) { $env:BATCH_FAST_REPO } else { $defaultRepo }

  if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    Write-Error "git is required for remote installation."
    $State.ExitCode = 1
    return
  }

  $tmpClone = Join-Path ([System.IO.Path]::GetTempPath()) ("batch-fast-install-" + [System.Guid]::NewGuid().ToString("N"))
  try {
    Write-Host "Cloning batch-fast from $repoUrl..."
    $savedEap = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
      & git clone --depth 1 $repoUrl $tmpClone
      $gitExit = $LASTEXITCODE
    } finally {
      $ErrorActionPreference = $savedEap
    }
    if ($gitExit -ne 0) {
      Write-Error "git clone failed with exit code $gitExit."
      $State.ExitCode = $gitExit
      return
    }

    $clonedInstaller = Join-Path $tmpClone "scripts\install.mjs"
    Invoke-BunInstaller -InstallerPath $clonedInstaller -ForwardArgs $forwardArgs -RunState $State
  } finally {
    if (Test-Path $tmpClone) {
      Remove-Item -Path $tmpClone -Recurse -Force -ErrorAction SilentlyContinue
    }
  }
} -InputArgs $__batchFastRawArgs -ScriptRoot $__batchFastScriptRoot -State $__batchFastState

$__batchFastFinalExit = $__batchFastState.ExitCode
$__batchFastWasFile = $__batchFastIsFile
Remove-Variable -Name __batchFastScriptPath, __batchFastScriptRoot, __batchFastIsFile, __batchFastAcceptArgs, __batchFastArgList, __batchFastItem, __batchFastRawArgs, __batchFastState -ErrorAction SilentlyContinue
if ($__batchFastWasFile) {
  Remove-Variable -Name __batchFastWasFile -ErrorAction SilentlyContinue
  exit $__batchFastFinalExit
}
Remove-Variable -Name __batchFastFinalExit, __batchFastWasFile -ErrorAction SilentlyContinue

