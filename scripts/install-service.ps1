$ErrorActionPreference = 'Stop'

$nssm = 'C:\Users\theap\AppData\Local\Microsoft\WinGet\Packages\NSSM.NSSM_Microsoft.Winget.Source_8wekyb3d8bbwe\nssm-2.24-101-g897c7ad\win64\nssm.exe'
$node = 'C:\Program Files\nodejs\node.exe'
$root = 'C:\git-public\foundryvtt-radar'
$logs = Join-Path $root '.data\logs'
$service = 'FoundrySonar'

if (-not (Test-Path $nssm)) { throw "NSSM not found at $nssm" }
if (-not (Test-Path $node)) { throw "Node not found at $node" }
New-Item -ItemType Directory -Path $logs -Force | Out-Null

$existing = Get-Service -Name $service -ErrorAction SilentlyContinue
if ($existing) {
  & $nssm stop $service 2>$null | Out-Null
  & $nssm remove $service confirm 2>$null | Out-Null
}

& $nssm install $service $node (Join-Path $root 'server\index.js')
& $nssm set $service AppDirectory $root
& $nssm set $service DisplayName 'Foundry Sonar (local discovery console)'
& $nssm set $service Description 'Snapshots the Foundry package catalog and serves the local discovery UI on port 4173'
$envPairs = @(
  'RADAR_CDP_URL=http://127.0.0.1:9337',
  "HOME=C:\Users\theap",
  "USERPROFILE=C:\Users\theap",
  "HERMES_HOME=C:\Users\theap\AppData\Local\hermes"
)
foreach ($name in @('PATREON_CLIENT_ID', 'PATREON_CLIENT_SECRET', 'PATREON_REDIRECT_URI', 'PATREON_CLIENT_NAME')) {
  $value = [Environment]::GetEnvironmentVariable($name, 'Process')
  if ($value) { $envPairs += "$name=$value" }
}
& $nssm set $service AppEnvironmentExtra ($envPairs -join "`n")
& $nssm set $service AppStdout (Join-Path $logs 'stdout.log')
& $nssm set $service AppStderr (Join-Path $logs 'stderr.log')
& $nssm set $service AppExit Default Restart
& $nssm set $service AppRestartDelay 5000
& $nssm set $service Start SERVICE_AUTO_START
& $nssm start $service
& $nssm status $service
