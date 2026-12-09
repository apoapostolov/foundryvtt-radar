$ErrorActionPreference = 'Stop'

$nssm = 'C:\Users\theap\AppData\Local\Microsoft\WinGet\Packages\NSSM.NSSM_Microsoft.Winget.Source_8wekyb3d8bbwe\nssm-2.24-101-g897c7ad\win64\nssm.exe'
$root = 'C:\git-public\foundryvtt-radar'
$logs = Join-Path $root '.data\logs'
$service = 'FoundrySonar'
$launcher = Join-Path $root 'scripts\dev-service.cmd'

if (-not (Test-Path $nssm)) { throw "NSSM not found at $nssm" }
if (-not (Test-Path $launcher)) { throw "Dev launcher not found at $launcher" }
New-Item -ItemType Directory -Path $logs -Force | Out-Null

$existing = Get-Service -Name $service -ErrorAction SilentlyContinue
if ($existing) {
  $ErrorActionPreference = 'Continue'
  & $nssm stop $service 2>&1 | Out-Null
  Start-Sleep -Seconds 2
  & $nssm remove $service confirm 2>&1 | Out-Null
  $ErrorActionPreference = 'Stop'
}

& $nssm install $service "$env:WINDIR\System32\cmd.exe" "/c `"$launcher`""
& $nssm set $service AppDirectory $root
& $nssm set $service DisplayName 'Foundry Sonar (local dev server)'
& $nssm set $service Description 'Runs the Sonar API and Vite with hot reload. API on 4173, UI on 5173.'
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
& $nssm set $service AppStdout (Join-Path $logs 'dev-stdout.log')
& $nssm set $service AppStderr (Join-Path $logs 'dev-stderr.log')
& $nssm set $service AppExit Default Restart
& $nssm set $service AppRestartDelay 5000
& $nssm set $service Start SERVICE_AUTO_START
& $nssm start $service
& $nssm status $service
