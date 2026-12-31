<#
.SYNOPSIS
    Cleanly stops ONLY the node process listening on TCP port 3000.

.DESCRIPTION
    Inspects TCP listeners on port 3000 and stops only processes whose image
    name is `node` (never kills `cloudflared` or any other process).

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\scripts\stop_desk_buddy.ps1

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\scripts\stop_desk_buddy.ps1 -WhatIf
#>
[CmdletBinding(SupportsShouldProcess = $true)]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$port = 3000

$listeners = @(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
if ($listeners.Count -eq 0) {
    Write-Output "No process is currently listening on port $port."
    exit 0
}

$pids = @($listeners | Select-Object -ExpandProperty OwningProcess -Unique | Where-Object { $_ -gt 4 })
if ($pids.Count -eq 0) {
    Write-Output "No user-owned process found listening on port $port."
    exit 0
}

$stoppedAny = $false
foreach ($procId in $pids) {
    $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
    if ($null -eq $proc) {
        continue
    }

    # Strict safety guard: ONLY stop node.exe, never cloudflared or anything else.
    if ($proc.ProcessName -ieq 'cloudflared') {
        Write-Output "Refusing to stop cloudflared (PID $procId)."
        continue
    }
    if ($proc.ProcessName -ine 'node') {
        Write-Output "Skipping non-node process '$($proc.ProcessName)' (PID $procId) on port $port."
        continue
    }

    if ($PSCmdlet.ShouldProcess("node (PID $procId) listening on port $port", 'Stop-Process')) {
        Stop-Process -Id $procId -Force
        Write-Output "Stopped node process PID $procId listening on port $port."
        $stoppedAny = $true
    }
}

if (-not $stoppedAny -and -not $WhatIfPreference) {
    Write-Output "No node process was stopped on port $port."
}
