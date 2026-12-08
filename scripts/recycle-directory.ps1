param(
  [Parameter(Mandatory = $true)][string]$Path
)

Add-Type -AssemblyName Microsoft.VisualBasic
$full = [System.IO.Path]::GetFullPath($Path)
if (-not [System.IO.Directory]::Exists($full)) {
  Write-Output "MISSING"
  exit 0
}
[Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory(
  $full,
  [Microsoft.VisualBasic.FileIO.UIOption]::OnlyErrorDialogs,
  [Microsoft.VisualBasic.FileIO.RecycleOption]::SendToRecycleBin
)
Write-Output "RECYCLED"
