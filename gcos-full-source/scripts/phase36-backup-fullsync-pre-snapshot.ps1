param(
  [string]$ConfigPath = "<BACKUP_ROOT>\BACKUP_CONFIG.json"
)

$ErrorActionPreference = "Stop"

# E-group owned. READ-ONLY against <BACKUP_ROOT> and the E source. Creates a rollback
# evidence snapshot under docs/internal-readiness/phase36-37/E_SECURITY_RELIABILITY/evidence/phase36_fullsync_pre/.
# Keyfiles are stored with flat index names because several original relative paths
# exceed the Win32 MAX_PATH (260) limit once nested under this evidence folder.
$cfg = Get-Content -LiteralPath $ConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json
$root = $cfg.backupRoot
$current = Join-Path $root $cfg.currentName
$workspace = $cfg.sourceRoot
$evRoot = Join-Path $workspace "docs\internal-readiness\phase36-37\E_SECURITY_RELIABILITY\evidence\phase36_fullsync_pre"
$keyDir = Join-Path $evRoot "keyfiles_flat"

if (-not (Test-Path -LiteralPath $evRoot)) {
  New-Item -ItemType Directory -Path $evRoot -Force | Out-Null
}
if (Test-Path -LiteralPath $keyDir) { Remove-Item -LiteralPath $keyDir -Recurse -Force }
New-Item -ItemType Directory -Path $keyDir -Force | Out-Null

function Copy-EvidenceFile {
  param([string]$From, [string]$Name)
  $to = Join-Path $evRoot $Name
  if (Test-Path -LiteralPath $From -PathType Leaf) {
    Copy-Item -LiteralPath $From -Destination $to -Force
    Write-Output ("SNAPSHOT {0} <- {1}" -f $Name, $From)
  } else {
    Write-Output ("SNAPSHOT_MISSING {0} <- {1}" -f $Name, $From)
  }
}

Copy-EvidenceFile -From (Join-Path $root "BACKUP_METADATA.json")       -Name "BACKUP_METADATA.json"
Copy-EvidenceFile -From (Join-Path $root "KEY_HASH_VERIFICATION.tsv")  -Name "KEY_HASH_VERIFICATION.tsv"
Copy-EvidenceFile -From (Join-Path $root "SOURCE_HASH_MANIFEST.tsv")   -Name "SOURCE_HASH_MANIFEST.tsv"
Copy-EvidenceFile -From (Join-Path $root "CURRENT_HASH_MANIFEST.tsv")  -Name "CURRENT_HASH_MANIFEST.tsv"
Copy-EvidenceFile -From (Join-Path $root "EXCLUSION_MANIFEST.tsv")     -Name "EXCLUSION_MANIFEST.tsv"
Copy-EvidenceFile -From (Join-Path $root "RESTORE_VERIFICATION.json")  -Name "RESTORE_VERIFICATION.json"
Copy-EvidenceFile -From (Join-Path $root "RESTORE_VERIFICATION.tsv")   -Name "RESTORE_VERIFICATION.tsv"
Copy-EvidenceFile -From (Join-Path $root "UPDATE_CURRENT.log")         -Name "UPDATE_CURRENT.log"

# Snapshot the 44 keyFiles exactly as they exist in CURRENT right now, and hash them.
$enc = New-Object System.Text.UTF8Encoding($false)
$shaPath = Join-Path $evRoot "KEYFILES_CURRENT_PRE_SHA256.tsv"
$w = New-Object System.IO.StreamWriter($shaPath, $false, $enc)
$missing = 0
$idx = 0
try {
  $w.WriteLine("idx`trelative_path`tbytes`tsha256`tsnapshot_file")
  foreach ($key in $cfg.keyFiles) {
    $idx++
    $rel = $key -replace "/", "\"
    $srcInCurrent = Join-Path $current $rel
    if (-not (Test-Path -LiteralPath $srcInCurrent -PathType Leaf)) {
      Write-Output ("KEYFILE_MISSING_IN_CURRENT {0}" -f $rel)
      $missing++
      continue
    }
    $snapName = ("k{0:d3}" -f $idx)
    $dest = Join-Path $keyDir $snapName
    Copy-Item -LiteralPath $srcInCurrent -Destination $dest -Force
    $h = (Get-FileHash -LiteralPath $dest -Algorithm $cfg.hashAlgorithm).Hash.ToLowerInvariant()
    $b = (Get-Item -LiteralPath $dest).Length
    $w.WriteLine(("{0}`t{1}`t{2}`t{3}`tkeyfiles_flat/{4}" -f $idx, $rel, $b, $h, $snapName))
  }
} finally {
  $w.Close()
}

$cnt = @(Get-ChildItem -LiteralPath $current -Recurse -File -Force -ErrorAction SilentlyContinue).Count
$summary = [ordered]@{
  capturedAt = (Get-Date -Format o)
  currentPath = $current
  currentPhysicalFileCount = $cnt
  keyFileCount = @($cfg.keyFiles).Count
  keyFileMissingCount = $missing
  keyfileLayout = "flat index names (k001..k044) mapped by KEYFILES_CURRENT_PRE_SHA256.tsv; avoids Win32 MAX_PATH"
  note = "Rollback evidence only. No <BACKUP_ROOT> source of truth and no E source were modified."
}
$summary | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $evRoot "PRE_SNAPSHOT_SUMMARY.json") -Encoding UTF8
Write-Output ("SNAPSHOT_DONE currentPhysicalFiles={0} keyFiles={1} missing={2} dir={3}" -f $cnt, @($cfg.keyFiles).Count, $missing, $evRoot)
