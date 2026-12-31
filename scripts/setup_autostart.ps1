<#
.SYNOPSIS
    Idempotently registers (or removes) Kindle Desk Buddy auto-start in the
    current user's Windows Startup folder. No administrator rights required.

.DESCRIPTION
    Creates a shortcut "Kindle Desk Buddy.lnk" in the per-user Startup folder
    that runs scripts\start_desk_buddy.vbs via wscript.exe //B //Nologo so
    `node server.js` launches silently on login without spawning duplicates.

    Optional persistent named cloudflared tunnel auto-start:
    This script intentionally does NOT install, start, or modify cloudflared.
    If you later create a persistent named tunnel and config file at:
        %USERPROFILE%\.cloudflared\config.yml
    you can add a separate Startup shortcut (or Windows service) running:
        cloudflared.exe tunnel run <tunnel-name>
    See docs\AUTOSTART.md for details.

.PARAMETER Remove
    Removes the "Kindle Desk Buddy.lnk" shortcut from the Startup folder.

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\scripts\setup_autostart.ps1

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\scripts\setup_autostart.ps1 -WhatIf

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\scripts\setup_autostart.ps1 -Remove
#>
[CmdletBinding(SupportsShouldProcess = $true)]
param(
    [switch]$Remove
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$projectDir = Split-Path -Parent $scriptDir
$vbsPath = Join-Path $scriptDir 'start_desk_buddy.vbs'
$startupDir = [Environment]::GetFolderPath('Startup')
if ([string]::IsNullOrWhiteSpace($startupDir) -and -not [string]::IsNullOrWhiteSpace($env:APPDATA)) {
    $startupDir = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup'
}
if ([string]::IsNullOrWhiteSpace($startupDir)) {
    throw 'Unable to determine the current user Windows Startup folder.'
}
$shortcutName = 'Kindle Desk Buddy.lnk'
$shortcutPath = Join-Path $startupDir $shortcutName

if ($Remove) {
    if (-not (Test-Path -LiteralPath $shortcutPath)) {
        Write-Output "Not installed: '$shortcutPath' does not exist."
        exit 0
    }
    if ($PSCmdlet.ShouldProcess($shortcutPath, 'Remove Startup shortcut')) {
        Remove-Item -LiteralPath $shortcutPath -Force
        Write-Output "Removed auto-start shortcut: $shortcutPath"
    }
    exit 0
}

if (-not (Test-Path -LiteralPath $vbsPath)) {
    throw "Missing launcher script: $vbsPath"
}

$wscriptPath = Join-Path $env:SystemRoot 'System32\wscript.exe'
if (-not (Test-Path -LiteralPath $wscriptPath)) {
    $wscriptPath = 'wscript.exe'
}

$expectedArgs = "//B //Nologo `"$vbsPath`""
$expectedDescription = 'Starts Kindle Desk Buddy local Node.js server silently on port 3000'

$wsh = New-Object -ComObject WScript.Shell
$alreadyMatches = $false

if (Test-Path -LiteralPath $shortcutPath) {
    try {
        $existing = $wsh.CreateShortcut($shortcutPath)
        if (
            ($existing.TargetPath -ieq $wscriptPath) -and
            ($existing.Arguments -eq $expectedArgs) -and
            ($existing.WorkingDirectory -ieq $projectDir)
        ) {
            $alreadyMatches = $true
        }
    } catch {
        $alreadyMatches = $false
    }
}

if ($alreadyMatches) {
    Write-Output "Already configured: '$shortcutPath' -> $wscriptPath $expectedArgs"
    Write-Output 'Note: Optional named cloudflared tunnel (~/.cloudflared/config.yml) is documented in docs\AUTOSTART.md.'
    exit 0
}

if ($PSCmdlet.ShouldProcess($shortcutPath, "Create Startup shortcut targeting $vbsPath")) {
    $shortcut = $wsh.CreateShortcut($shortcutPath)
    $shortcut.TargetPath = $wscriptPath
    $shortcut.Arguments = $expectedArgs
    $shortcut.WorkingDirectory = $projectDir
    $shortcut.WindowStyle = 7
    $shortcut.Description = $expectedDescription
    $shortcut.Save()
    Write-Output "Registered auto-start shortcut: $shortcutPath"
    Write-Output "Target: $wscriptPath $expectedArgs"
    Write-Output 'Note: Optional named cloudflared tunnel (~/.cloudflared/config.yml) is documented in docs\AUTOSTART.md.'
}
