$ErrorActionPreference = 'Stop'

$nssm = 'C:\Users\theap\AppData\Local\Microsoft\WinGet\Packages\NSSM.NSSM_Microsoft.Winget.Source_8wekyb3d8bbwe\nssm-2.24-101-g897c7ad\win64\nssm.exe'
$node = 'C:\Program Files\nodejs\node.exe'
$root = 'C:\git-public\foundryvtt-radar'
$logs = Join-Path $root '.data\logs'
$service = 'FoundryRadar'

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
& $nssm set $service DisplayName 'Foundry Radar (local discovery console)'
& $nssm set $service Description 'Snapshots the Foundry package catalog and serves the local discovery UI on port 4173'
& $nssm set $service StdOut (Join-Path $logs 'stdout.log')
& $nssm set $service StdErr (Join-Path $logs 'stderr.log')
& $nssm set $service Start SERVICE_AUTO_START
& $nssm start $service
& $nssm status $service
