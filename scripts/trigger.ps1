<#
.SYNOPSIS
  Simulated mother board: publishes Smart LPG test messages with mosquitto_pub.

.EXAMPLE
  .\scripts\trigger.ps1 online
  .\scripts\trigger.ps1 gas-leak -DeviceId trigger-device-002
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true, Position = 0)]
    [ValidateSet('reset', 'online', 'offline', 'normal', 'low', 'critical', 'refill', 'gas-leak', 'gas-clear',
        'tilt', 'flat', 'no-weight', 'late', 'duplicate', 'invalid')]
    [string]$Scenario,

    [ValidatePattern('^[A-Za-z0-9_-]{1,64}$')]
    [string]$DeviceId = 'trigger-device-001',

    [string]$BrokerHost = '127.0.0.1',
    [int]$Port = 1883,
    [string]$MosquittoPub = 'mosquitto_pub'
)

$ErrorActionPreference = 'Stop'

$dir = Join-Path $env:TEMP 'smartlpg-sim'
$statePath = Join-Path $dir "$DeviceId.json"
$lastPath = Join-Path $dir "$DeviceId.last.json"
$topic = "smartlpg/v1/devices/$DeviceId"
New-Item -ItemType Directory -Force -Path $dir | Out-Null

function Write-NoBom([string]$Path, [string]$Text) {
    # PowerShell 5.1 adds a BOM by default, which breaks JSON.parse.
    [System.IO.File]::WriteAllText($Path, $Text, (New-Object System.Text.UTF8Encoding $false))
}

function Send-Message([string]$Subtopic, [string]$Json, [switch]$Retain) {
    # A file avoids PowerShell 5.1 mangling the quotes in -m "<json>".
    $file = Join-Path $dir 'payload.json'
    Write-NoBom $file $Json
    $pubArgs = @('-h', $BrokerHost, '-p', "$Port", '-t', "$topic/$Subtopic", '-q', '1', '-f', $file)
    if ($Retain) { $pubArgs += '-r' }

    & $MosquittoPub @pubArgs
    if ($LASTEXITCODE -ne 0) { throw "mosquitto_pub failed with exit code $LASTEXITCODE." }
    Write-Host "$Scenario -> $topic/$Subtopic"
    Write-Host $Json
}

$state = [pscustomobject]@{ totalKg = 0.5; level = 'normal'; gas = 'normal'; tilt = 'flat'; angleDeg = 1.5 }
if ($Scenario -ne 'reset' -and (Test-Path $statePath)) { $state = Get-Content -Raw $statePath | ConvertFrom-Json }
if (-not $state.PSObject.Properties['level']) { $state | Add-Member -NotePropertyName level -NotePropertyValue 'normal' }

switch ($Scenario) {
    'reset' { Write-NoBom $statePath ($state | ConvertTo-Json -Compress); Write-Host "Simulator reset for $DeviceId."; return }
    'online' { Send-Message 'connection' '{"connection":"online"}' -Retain; return }
    'offline' { Send-Message 'connection' '{"connection":"offline"}' -Retain; return }
    'invalid' { Send-Message 'telemetry' '{"sentAt":"not-a-time"}'; return }
    'duplicate' {
        if (-not (Test-Path $lastPath)) { throw 'Nothing to resend yet. Publish a reading first.' }
        Send-Message 'telemetry' ([System.IO.File]::ReadAllText($lastPath))
        return
    }
    'normal' { $state.totalKg = [math]::Round([double]$state.totalKg - 0.005, 3) }
    'low' { $state.totalKg = 0.045; $state.level = 'low' }
    'critical' { $state.totalKg = 0.02; $state.level = 'critical' }
    'refill' { $state.totalKg = 0.5; $state.level = 'normal' }
    'gas-leak' { $state.gas = 'alarm' }
    'gas-clear' { $state.gas = 'normal' }
    'tilt' { $state.tilt = 'tilted'; $state.angleDeg = 35 }
    'flat' { $state.tilt = 'flat'; $state.angleDeg = 1.5 }
}

$sentAt = [DateTime]::UtcNow
if ($Scenario -eq 'late') { $sentAt = $sentAt.AddSeconds(-60) }

$reading = [ordered]@{ sentAt = $sentAt.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", [Globalization.CultureInfo]::InvariantCulture) }
$reading.weight = [ordered]@{}
if ($Scenario -ne 'no-weight') { $reading.weight.totalKg = [double]$state.totalKg }
$reading.weight.level = $state.level
$reading.gas = @{ status = $state.gas }
$reading.tilt = [ordered]@{ angleDeg = [double]$state.angleDeg; status = $state.tilt }

$json = $reading | ConvertTo-Json -Depth 3 -Compress
Send-Message 'telemetry' $json
Write-NoBom $statePath ($state | ConvertTo-Json -Compress)
Write-NoBom $lastPath $json
