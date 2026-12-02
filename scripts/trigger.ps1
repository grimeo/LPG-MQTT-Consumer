<#
.SYNOPSIS
  Simulated ESP32. Publishes Smart LPG test messages with mosquitto_pub.

.DESCRIPTION
  The payload built here is the reference the ESP32 firmware must match
  (see smart-lpg-data-contract-v1.md). Simulator state (bootId, sequence,
  weight, gas, batteries) is kept per device in %TEMP%\smartlpg-sim.

.EXAMPLE
  .\scripts\trigger.ps1 online
  .\scripts\trigger.ps1 low
  .\scripts\trigger.ps1 normal -DeviceId device-999
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true, Position = 0)]
    [ValidateSet('normal', 'low', 'critical', 'refill', 'gas-leak', 'gas-clear', 'unstable',
        'duplicate', 'invalid', 'online', 'offline', 'reset')]
    [string]$Scenario,

    [ValidatePattern('^[A-Za-z0-9_-]{1,64}$')]
    [string]$DeviceId = 'device-001',

    [string]$BrokerHost = '127.0.0.1',
    [int]$Port = 1883,
    [string]$MosquittoPub = 'mosquitto_pub'
)

$ErrorActionPreference = 'Stop'

$stateDir = Join-Path $env:TEMP 'smartlpg-sim'
$statePath = Join-Path $stateDir "$DeviceId.json"
$lastPath = Join-Path $stateDir "$DeviceId.last.json"
$payloadPath = Join-Path $stateDir 'payload.json'
$topicBase = "smartlpg/v1/devices/$DeviceId"
$utf8NoBom = New-Object System.Text.UTF8Encoding $false
$invariant = [System.Globalization.CultureInfo]::InvariantCulture

New-Item -ItemType Directory -Force -Path $stateDir | Out-Null

function New-SimState {
    [pscustomobject]@{
        bootId               = 'sim-' + [guid]::NewGuid().ToString('N').Substring(0, 12)
        sequence             = 0
        grossWeightKg        = 22.0
        mq6RawAdc            = 300
        mq6Status            = 'normal'
        motherBatteryPercent = 92
        childBatteryPercent  = 87
    }
}

function Write-Utf8File([string]$Path, [string]$Text) {
    # No BOM: PowerShell 5.1 adds one by default, which breaks JSON.parse.
    [System.IO.File]::WriteAllText($Path, $Text, $utf8NoBom)
}

function Save-SimState($State) {
    Write-Utf8File $statePath ($State | ConvertTo-Json -Compress)
}

function Send-Mqtt {
    param([string]$Topic, [string]$Json, [switch]$Retain)

    # A file avoids PowerShell 5.1 mangling the quotes in -m "<json>".
    Write-Utf8File $payloadPath $Json
    $pubArgs = @('-h', $BrokerHost, '-p', "$Port", '-t', $Topic, '-q', '1', '-f', $payloadPath)
    if ($Retain) { $pubArgs += '-r' }

    & $MosquittoPub @pubArgs
    if ($LASTEXITCODE -ne 0) { throw "mosquitto_pub failed with exit code $LASTEXITCODE." }

    Write-Host "Published '$Scenario' to $Topic"
    Write-Host $Json
}

$state = if (Test-Path $statePath) { Get-Content -Raw -Path $statePath | ConvertFrom-Json } else { New-SimState }

switch ($Scenario) {
    'reset' {
        $state = New-SimState
        Save-SimState $state
        Write-Host "Simulator reset for $DeviceId (bootId $($state.bootId), 22.0 kg, gas normal)."
        return
    }
    'online' { Send-Mqtt "$topicBase/status" '{"schemaVersion":1,"status":"online"}' -Retain; return }
    'offline' { Send-Mqtt "$topicBase/status" '{"schemaVersion":1,"status":"offline"}' -Retain; return }
    'invalid' { Send-Mqtt "$topicBase/telemetry" '{"schemaVersion":1,"bootId":"sim-invalid","sequence":-1}'; return }
    'duplicate' {
        if (-not (Test-Path $lastPath)) { throw 'No telemetry to resend yet. Publish another scenario first.' }
        Send-Mqtt "$topicBase/telemetry" ([System.IO.File]::ReadAllText($lastPath))
        return
    }
    'normal' { $state.grossWeightKg = [math]::Round([double]$state.grossWeightKg - 0.1, 2) }
    'low' { $state.grossWeightKg = 15.8 }       # 16.4 %
    'critical' { $state.grossWeightKg = 14.8 }  # 7.3 %
    'refill' { $state.grossWeightKg = 25.0 }    # 100 %
    'gas-leak' { $state.mq6Status = 'alarm'; $state.mq6RawAdc = 3200 }
    'gas-clear' { $state.mq6Status = 'normal'; $state.mq6RawAdc = 300 }
    'unstable' { }                              # one-off: cylinder lifted, see below
}

$unstable = $Scenario -eq 'unstable'
$grossWeightKg = if ($unstable) { 3.0 } else { [double]$state.grossWeightKg }
$state.sequence = [int]$state.sequence + 1

$payload = [ordered]@{
    schemaVersion = 1
    bootId        = $state.bootId
    sequence      = $state.sequence
    sentAt        = [DateTime]::UtcNow.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", $invariant)
    power         = [ordered]@{
        motherBatteryPercent = $state.motherBatteryPercent
        childBatteryPercent  = $state.childBatteryPercent
    }
    sensors       = [ordered]@{
        loadCell = [ordered]@{
            grossWeightKg = $grossWeightKg
            rawCounts     = [int][math]::Round($grossWeightKg * 10000)
            stable        = -not $unstable
        }
        mq6      = [ordered]@{
            rawAdc = $state.mq6RawAdc
            status = $state.mq6Status
        }
    }
}

$json = $payload | ConvertTo-Json -Depth 5 -Compress
Send-Mqtt "$topicBase/telemetry" $json
Save-SimState $state
Write-Utf8File $lastPath $json
