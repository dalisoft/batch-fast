# batch-fast (-agy) one-command standalone AoT binary & AI Agent MCP installer for Windows PowerShell
#
# Quick install (no Bun / Node / git required):
#   irm https://raw.githubusercontent.com/dalisoft/batch-fast/agy-port/install.ps1 | iex
#
# Non-interactive with specific agents:
#   & ([scriptblock]::Create((irm https://raw.githubusercontent.com/dalisoft/batch-fast/agy-port/install.ps1))) -Agent claude,antigravity,codex,opencode
#
# Binary only:
#   & ([scriptblock]::Create((irm https://raw.githubusercontent.com/dalisoft/batch-fast/agy-port/install.ps1))) -NoAgent
#
# Local plugin subcommands (from a verified checkout):
#   .\install.ps1 doctor
#   .\install.ps1 mcp-config --host generic --quiet

$__agyFastScriptPath = ""
if ($null -ne $MyInvocation.MyCommand -and $null -ne $MyInvocation.MyCommand.PSObject.Properties["Path"]) {
  $__agyFastScriptPath = [string]$MyInvocation.MyCommand.Path
}
$__agyFastScriptRoot = if ($null -ne $PSScriptRoot) { [string]$PSScriptRoot } else { "" }
$__agyFastWasFile = -not [string]::IsNullOrEmpty($__agyFastScriptPath)
$__agyFastAcceptArgs = $__agyFastWasFile -or ($MyInvocation.InvocationName -eq "&")
$__agyFastArgList = New-Object 'System.Collections.Generic.List[string]'
if ($__agyFastAcceptArgs -and $null -ne $args) {
  foreach ($__agyFastItem in $args) {
    if ($null -ne $__agyFastItem) {
      $__agyFastArgList.Add([string]$__agyFastItem)
    }
  }
}
[string[]]$__agyFastRawArgs = $__agyFastArgList.ToArray()
$__agyFastState = @{ ExitCode = 0 }

& {
  param(
    [string[]]$InputArgs = @(),
    [string]$ScriptRoot = "",
    [hashtable]$State
  )

  $ErrorActionPreference = "Stop"

  $pluginSubcmds = @("install", "update", "config", "mcp", "mcp-config", "uninstall", "status", "doctor")
  $hasPluginSubcmd = ($InputArgs.Length -gt 0) -and ($pluginSubcmds -contains $InputArgs[0])
  $forceBinMode = $false
  $hasPluginFlag = $false

  foreach ($a in $InputArgs) {
    if ($a -match '^-(Agent|NoAgent|SkipAgent|BinDir|Version|Repo|Yes|Uninstall)$' -or
        $a -match '^--(agent|no-agent|skip-agent|bin-dir|version|repo|yes|uninstall|bin)(=|$)') {
      $forceBinMode = $true
    } elseif ($a -match '^--(project|plugin|target|link)(=|$)') {
      $hasPluginFlag = $true
    }
  }

  # Forward verified local checkout plugin subcommands (never infer from CWD under irm | iex)
  if (-not $forceBinMode -and ($hasPluginSubcmd -or $hasPluginFlag) -and -not [string]::IsNullOrEmpty($ScriptRoot)) {
    $localManifest = Join-Path $ScriptRoot "plugin.json"
    $localInstaller = Join-Path $ScriptRoot "scripts\install.mjs"
    if ((Test-Path -LiteralPath $localManifest) -and (Test-Path -LiteralPath $localInstaller)) {
      $isAgyFast = $false
      try {
        $manifestObj = Get-Content -LiteralPath $localManifest -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($null -ne $manifestObj -and [string]$manifestObj.name -eq "agy-fast") {
          $isAgyFast = $true
        }
      } catch {
        $isAgyFast = $false
      }
      if ($isAgyFast) {
        $runtime = if (Get-Command bun -ErrorAction SilentlyContinue) { "bun" } elseif (Get-Command node -ErrorAction SilentlyContinue) { "node" } else { "" }
        if (-not [string]::IsNullOrEmpty($runtime)) {
          $argList = New-Object 'System.Collections.Generic.List[string]'
          $argList.Add($localInstaller)
          if (-not $hasPluginSubcmd) { $argList.Add("install") }
          foreach ($ia in $InputArgs) { $argList.Add([string]$ia) }
          [string[]]$runArgs = $argList.ToArray()
          $savedEap = $ErrorActionPreference
          $ErrorActionPreference = "Continue"
          try {
            & $runtime @runArgs
            $State.ExitCode = $LASTEXITCODE
          } finally {
            $ErrorActionPreference = $savedEap
          }
          return
        }
      }
    }
  }

  # Parse standalone AoT binary & MCP installer flags
  $Agent = New-Object 'System.Collections.Generic.List[string]'
  $NoAgent = $false
  $BinDir = ""
  $Version = ""
  $Repo = ""
  $Yes = $false
  $Uninstall = $false
  $Help = $false

  for ($i = 0; $i -lt $InputArgs.Length; $i++) {
    $tok = $InputArgs[$i]
    switch -Regex ($tok) {
      '^(-h|--help|-Help)$' { $Help = $true }
      '^(-y|--yes|-Yes)$' { $Yes = $true }
      '^(--no-agent|--skip-agent|-NoAgent|-SkipAgent)$' { $NoAgent = $true }
      '^(--uninstall|-Uninstall)$' { $Uninstall = $true }
      '^(--bin)$' { }
      '^(--agent|-Agent)$' {
        if ($i + 1 -ge $InputArgs.Length) { throw "Option $tok requires a value." }
        $i++; $Agent.Add($InputArgs[$i])
      }
      '^--agent=(.+)$' { $Agent.Add($Matches[1]) }
      '^(--bin-dir|-BinDir)$' {
        if ($i + 1 -ge $InputArgs.Length) { throw "Option $tok requires a value." }
        $i++; $BinDir = $InputArgs[$i]
      }
      '^--bin-dir=(.+)$' { $BinDir = $Matches[1] }
      '^(--version|-Version)$' {
        if ($i + 1 -ge $InputArgs.Length) { throw "Option $tok requires a value." }
        $i++; $Version = $InputArgs[$i]
      }
      '^--version=(.+)$' { $Version = $Matches[1] }
      '^(--repo|-Repo)$' {
        if ($i + 1 -ge $InputArgs.Length) { throw "Option $tok requires a value." }
        $i++; $Repo = $InputArgs[$i]
      }
      '^--repo=(.+)$' { $Repo = $Matches[1] }
      default { throw "Unknown option '$tok'. Run with -Help for usage." }
    }
  }

  if ($Help) {
    @"
batch-fast (-agy) standalone AoT binary & AI Agent MCP installer (Windows)

Usage:
  install.ps1 [options]

Options:
  -Agent <list>      Comma-separated AI agents to configure as MCP
                     (claude, antigravity, codex, opencode, cursor, windsurf, zed, pi, all, none)
  -NoAgent           Install binary only; skip AI agent MCP configuration
  -BinDir <dir>      Installation directory (default: `$env:USERPROFILE\.local\bin)
  -Version <tag>     Pin release tag (e.g. v0.1.1-agy; default: latest -agy release)
  -Repo <owner/re>   GitHub repository (default: dalisoft/batch-fast)
  -Yes               Non-interactive: configure all detected AI agents
  -Uninstall         Remove installed batch-fast.exe
  -Help              Show this help message
"@ | Write-Host
    return
  }

  if ([string]::IsNullOrWhiteSpace($Repo)) {
    $Repo = if (-not [string]::IsNullOrWhiteSpace($env:BATCH_FAST_REPO)) { $env:BATCH_FAST_REPO } else { "dalisoft/batch-fast" }
  }
  if ([string]::IsNullOrWhiteSpace($Version) -and -not [string]::IsNullOrWhiteSpace($env:BATCH_FAST_VERSION)) {
    $Version = $env:BATCH_FAST_VERSION
  }
  $homeDir = if (-not [string]::IsNullOrWhiteSpace($env:USERPROFILE)) { $env:USERPROFILE } else { $HOME }
  if ([string]::IsNullOrWhiteSpace($BinDir)) {
    $BinDir = if (-not [string]::IsNullOrWhiteSpace($env:BATCH_FAST_BIN_DIR)) { $env:BATCH_FAST_BIN_DIR } else { Join-Path $homeDir ".local\bin" }
  }

  $binPath = Join-Path $BinDir "batch-fast.exe"

  if ($Uninstall) {
    if (Test-Path -LiteralPath $binPath) {
      Remove-Item -LiteralPath $binPath -Force
      Write-Host "Removed $binPath"
    } else {
      Write-Host "Nothing to remove at $binPath"
    }
    return
  }

  $assetName = "batch-fast-windows-x64-agy.exe"
  $downloadBase = $env:BATCH_FAST_DOWNLOAD_URL

  if ([string]::IsNullOrWhiteSpace($Version) -and [string]::IsNullOrWhiteSpace($downloadBase)) {
    $headers = @{ Accept = "application/vnd.github+json"; "User-Agent" = "batch-fast-installer" }
    $releases = Invoke-RestMethod -Uri "https://api.github.com/repos/$Repo/releases?per_page=15" -Headers $headers
    $agyRel = $releases | Where-Object { $_.tag_name -like "*-agy*" } | Select-Object -First 1
    if ($null -eq $agyRel) {
      $agyRel = $releases | Select-Object -First 1
    }
    if ($null -eq $agyRel -or [string]::IsNullOrWhiteSpace($agyRel.tag_name)) {
      throw "Could not resolve latest release tag from https://github.com/$Repo/releases. Pass -Version <tag> explicitly."
    }
    $Version = [string]$agyRel.tag_name
  }

  $baseUrl = if (-not [string]::IsNullOrWhiteSpace($downloadBase)) {
    $downloadBase.TrimEnd("/")
  } else {
    "https://github.com/$Repo/releases/download/$Version"
  }

  $tmpDir = Join-Path ([System.IO.Path]::GetTempPath()) ("batch-fast-bin-" + [System.Guid]::NewGuid().ToString("N"))
  New-Item -ItemType Directory -Path $tmpDir -Force | Out-Null
  try {
    $tmpBin = Join-Path $tmpDir $assetName
    $tmpSha = Join-Path $tmpDir "$assetName.sha256"

    Write-Host "Downloading $assetName ($Version)..."
    Invoke-WebRequest -Uri "$baseUrl/$assetName" -OutFile $tmpBin -UseBasicParsing
    Invoke-WebRequest -Uri "$baseUrl/$assetName.sha256" -OutFile $tmpSha -UseBasicParsing

    $expectedSha = ((Get-Content -LiteralPath $tmpSha -Raw).Trim() -split '\s+')[0].ToLowerInvariant()
    $actualSha = (Get-FileHash -LiteralPath $tmpBin -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($expectedSha -ne $actualSha) {
      throw "SHA-256 checksum mismatch for $assetName! Expected $expectedSha, got $actualSha"
    }

    New-Item -ItemType Directory -Path $BinDir -Force | Out-Null
    Move-Item -LiteralPath $tmpBin -Destination $binPath -Force
    Write-Host "Installed batch-fast to $binPath"
  } finally {
    Remove-Item -LiteralPath $tmpDir -Recurse -Force -ErrorAction SilentlyContinue
  }

  $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
  $pathParts = if ($userPath) { $userPath -split ';' } else { @() }
  if (-not ($pathParts | Where-Object { $_.TrimEnd('\') -ieq $BinDir.TrimEnd('\') })) {
    $newPath = if ($userPath) { "$userPath;$BinDir" } else { $BinDir }
    [Environment]::SetEnvironmentVariable("Path", $newPath, "User")
    Write-Host "Added $BinDir to User PATH (restart your terminal to pick it up)."
  }

  if ($NoAgent) {
    return
  }

  $agents = @(
    @{ Id = "claude";      Path = (Join-Path $homeDir ".claude.json");                        Mode = "standard"; Detected = ((Test-Path (Join-Path $homeDir ".claude.json")) -or (Test-Path (Join-Path $homeDir ".claude")) -or [bool](Get-Command claude -ErrorAction SilentlyContinue)) },
    @{ Id = "antigravity"; Path = (Join-Path $homeDir ".gemini\antigravity\mcp_config.json"); Mode = "standard"; Detected = ((Test-Path (Join-Path $homeDir ".gemini")) -or [bool](Get-Command agy -ErrorAction SilentlyContinue)) },
    @{ Id = "codex";       Path = (Join-Path $homeDir ".codex\config.toml");                  Mode = "toml";     Detected = ((Test-Path (Join-Path $homeDir ".codex")) -or [bool](Get-Command codex -ErrorAction SilentlyContinue)) },
    @{ Id = "opencode";    Path = (Join-Path $homeDir ".config\opencode\opencode.json");      Mode = "opencode"; Detected = ((Test-Path (Join-Path $homeDir ".config\opencode")) -or [bool](Get-Command opencode -ErrorAction SilentlyContinue)) },
    @{ Id = "cursor";      Path = (Join-Path $homeDir ".cursor\mcp.json");                    Mode = "standard"; Detected = ((Test-Path (Join-Path $homeDir ".cursor")) -or [bool](Get-Command cursor -ErrorAction SilentlyContinue)) },
    @{ Id = "windsurf";    Path = (Join-Path $homeDir ".codeium\windsurf\mcp_config.json");   Mode = "standard"; Detected = ((Test-Path (Join-Path $homeDir ".codeium\windsurf")) -or [bool](Get-Command windsurf -ErrorAction SilentlyContinue)) },
    @{ Id = "zed";         Path = (Join-Path $homeDir ".config\zed\settings.json");           Mode = "zed";      Detected = ((Test-Path (Join-Path $homeDir ".config\zed")) -or [bool](Get-Command zed -ErrorAction SilentlyContinue)) },
    @{ Id = "pi";          Path = (Join-Path $homeDir ".pi\agent\mcp.json");                  Mode = "standard"; Detected = ((Test-Path (Join-Path $homeDir ".pi")) -or [bool](Get-Command pi -ErrorAction SilentlyContinue)) }
  )

  $selected = @{}
  foreach ($a in $agents) { $selected[$a.Id] = $false }

  if ($Agent.Count -gt 0) {
    $tokens = ($Agent -join ",") -split ","
    foreach ($raw in $tokens) {
      $tok = $raw.Trim().ToLowerInvariant()
      switch ($tok) {
        ""            { }
        "none"        { foreach ($a in $agents) { $selected[$a.Id] = $false } }
        "all"         { foreach ($a in $agents) { $selected[$a.Id] = $true } }
        "claude"      { $selected["claude"] = $true }
        "claude-code" { $selected["claude"] = $true }
        "antigravity" { $selected["antigravity"] = $true }
        "agy"         { $selected["antigravity"] = $true }
        "gemini"      { $selected["antigravity"] = $true }
        "codex"       { $selected["codex"] = $true }
        "opencode"    { $selected["opencode"] = $true }
        "cursor"      { $selected["cursor"] = $true }
        "windsurf"    { $selected["windsurf"] = $true }
        "zed"         { $selected["zed"] = $true }
        "pi"          { $selected["pi"] = $true }
        "pi-agent"    { $selected["pi"] = $true }
        default       { throw "Unknown agent '$raw'. Valid: claude, antigravity, codex, opencode, cursor, windsurf, zed, pi, all, none." }
      }
    }
  } else {
    foreach ($a in $agents) { $selected[$a.Id] = [bool]$a.Detected }
    if (-not $Yes -and [Environment]::UserInteractive) {
      while ($true) {
        Write-Host ""
        Write-Host "Configure batch-fast MCP for AI Agents:"
        for ($i = 0; $i -lt $agents.Count; $i++) {
          $a = $agents[$i]
          $mark = if ($selected[$a.Id]) { "x" } else { " " }
          $tag = if ($a.Detected) { " [detected]" } else { "" }
          Write-Host ("  {0}) [{1}] {2,-11} ({3}){4}" -f ($i + 1), $mark, $a.Id, $a.Path, $tag)
        }
        $reply = Read-Host "Toggle numbers (e.g. '1 3'), 'a' (all), 'n' (none), or Enter to apply"
        if ([string]::IsNullOrWhiteSpace($reply)) { break }
        $trimmed = $reply.Trim().ToLowerInvariant()
        if ($trimmed -eq "a" -or $trimmed -eq "all") {
          foreach ($a in $agents) { $selected[$a.Id] = $true }
        } elseif ($trimmed -eq "n" -or $trimmed -eq "none") {
          foreach ($a in $agents) { $selected[$a.Id] = $false }
        } else {
          foreach ($tok in ($trimmed -split '[,\s]+')) {
            $n = 0
            if ([int]::TryParse($tok, [ref]$n) -and $n -ge 1 -and $n -le $agents.Count) {
              $id = $agents[$n - 1].Id
              $selected[$id] = -not $selected[$id]
            }
          }
        }
      }
    }
  }

  function Set-JsonMcpConfig {
    param([string]$CfgPath, [string]$Mode, [string]$CommandPath)
    $parent = Split-Path -Parent $CfgPath
    if (-not [string]::IsNullOrWhiteSpace($parent)) {
      New-Item -ItemType Directory -Path $parent -Force | Out-Null
    }
    $data = @{}
    if (Test-Path -LiteralPath $CfgPath) {
      Copy-Item -LiteralPath $CfgPath -Destination "$CfgPath.bak" -Force
      $raw = Get-Content -LiteralPath $CfgPath -Raw -Encoding UTF8
      if (-not [string]::IsNullOrWhiteSpace($raw)) {
        $parsed = $raw | ConvertFrom-Json
        if ($null -ne $parsed) {
          foreach ($p in $parsed.PSObject.Properties) { $data[$p.Name] = $p.Value }
        }
      }
    }
    if ($Mode -eq "opencode") {
      $mcp = @{}
      if ($data.ContainsKey("mcp") -and $null -ne $data["mcp"]) {
        foreach ($p in $data["mcp"].PSObject.Properties) { $mcp[$p.Name] = $p.Value }
      }
      $null = $mcp.Remove("batch-fast")
      $servers = @{}
      if ($mcp.ContainsKey("servers") -and $null -ne $mcp["servers"]) {
        foreach ($p in $mcp["servers"].PSObject.Properties) { $servers[$p.Name] = $p.Value }
      }
      $servers["batch-fast"] = @{ type = "local"; command = @($CommandPath); disabled = $false }
      $mcp["servers"] = $servers
      $data["mcp"] = $mcp
    } elseif ($Mode -eq "zed") {
      $cs = @{}
      if ($data.ContainsKey("context_servers") -and $null -ne $data["context_servers"]) {
        foreach ($p in $data["context_servers"].PSObject.Properties) { $cs[$p.Name] = $p.Value }
      }
      $cs["batch-fast"] = @{ command = @{ path = $CommandPath; args = @() } }
      $data["context_servers"] = $cs
    } else {
      $servers = @{}
      if ($data.ContainsKey("mcpServers") -and $null -ne $data["mcpServers"]) {
        foreach ($p in $data["mcpServers"].PSObject.Properties) { $servers[$p.Name] = $p.Value }
      }
      $servers["batch-fast"] = @{ command = $CommandPath; args = @() }
      $data["mcpServers"] = $servers
    }
    $json = ($data | ConvertTo-Json -Depth 16) + "`n"
    Set-Content -LiteralPath $CfgPath -Value $json -Encoding UTF8
  }

  function Set-CodexTomlConfig {
    param([string]$CfgPath, [string]$CommandPath)
    $parent = Split-Path -Parent $CfgPath
    if (-not [string]::IsNullOrWhiteSpace($parent)) {
      New-Item -ItemType Directory -Path $parent -Force | Out-Null
    }
    $escapedCmd = $CommandPath.Replace('\', '\\')
    $block = "[mcp_servers.batch-fast]`ncommand = `"$escapedCmd`"`nargs = []`n"
    if (Test-Path -LiteralPath $CfgPath) {
      Copy-Item -LiteralPath $CfgPath -Destination "$CfgPath.bak" -Force
      $raw = Get-Content -LiteralPath $CfgPath -Raw -Encoding UTF8
      if ($raw -match '(?m)^\[mcp_servers\.batch-fast\]') {
        $updated = [regex]::Replace($raw, '(?ms)^\[mcp_servers\.batch-fast\].*?(?=^\[|\z)', $block)
        Set-Content -LiteralPath $CfgPath -Value $updated -Encoding UTF8
        return
      }
      $sep = if ($raw.EndsWith("`n")) { "`n" } else { "`n`n" }
      Set-Content -LiteralPath $CfgPath -Value ($raw + $sep + $block) -Encoding UTF8
      return
    }
    Set-Content -LiteralPath $CfgPath -Value $block -Encoding UTF8
  }

  $configured = 0
  foreach ($a in $agents) {
    if ($selected[$a.Id]) {
      if ($a.Mode -eq "toml") {
        Set-CodexTomlConfig -CfgPath $a.Path -CommandPath $binPath
      } else {
        Set-JsonMcpConfig -CfgPath $a.Path -Mode $a.Mode -CommandPath $binPath
      }
      Write-Host ("Configured MCP for {0,-11} -> {1}" -f $a.Id, $a.Path)
      $configured++
    }
  }

  if ($configured -eq 0) {
    Write-Host "No AI agents selected. You can configure later with:"
    Write-Host "  install.ps1 -Agent claude,antigravity,codex,opencode"
  }
  Write-Host "Done!"
} -InputArgs $__agyFastRawArgs -ScriptRoot $__agyFastScriptRoot -State $__agyFastState

$__agyFastFinalExit = [int]$__agyFastState.ExitCode
if ($__agyFastWasFile) {
  exit $__agyFastFinalExit
}
if ($__agyFastFinalExit -ne 0) {
  $global:LASTEXITCODE = $__agyFastFinalExit
}
