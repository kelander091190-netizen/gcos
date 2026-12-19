$ErrorActionPreference = "Stop"

# Phase33 CURRENT incremental sync (POLICY-004): copy all Phase33 manifest files
# from E: authority workspace into <BACKUP_ROOT>\CURRENT, verify byte-identical SHA256,
# update SOURCE/CURRENT hash manifests and BACKUP_METADATA.json lastUpdatedAt.
# No full backup re-run, no history accumulation, no production touch.

$cfg = Get-Content -LiteralPath "<BACKUP_ROOT>\BACKUP_CONFIG.json" -Raw -Encoding UTF8 | ConvertFrom-Json
$Source = $cfg.sourceRoot
$Current = Join-Path $cfg.backupRoot $cfg.currentName
$manifest = Join-Path $Source "docs\internal-readiness\phase33\PHASE33_SOURCE_MANIFEST.sha256"

Write-Output "=== STEP 0: preflight CURRENT recoverable ==="
$verify = Get-Content -LiteralPath "<BACKUP_ROOT>\RESTORE_VERIFICATION.json" -Raw -Encoding UTF8 | ConvertFrom-Json
if ([int]$verify.failCount -ne 0) { throw "CURRENT restore verification failCount<>0, abort" }
Write-Output ("RESTORE_VERIFICATION pass={0} fail={1} sampleCount={2}" -f $verify.passCount, $verify.failCount, $verify.sampleCount)

Write-Output "=== STEP 1: parse manifest ==="
$rows = @()
foreach ($line in [System.IO.File]::ReadAllLines($manifest, [System.Text.Encoding]::UTF8)) {
  if ($line -match '^([a-f0-9]{64})  (.+)$') {
    $rows += [pscustomobject]@{ sha = $Matches[1]; rel = $Matches[2] }
  }
}
Write-Output ("MANIFEST_ROWS={0}" -f $rows.Count)
if ($rows.Count -lt 50) { throw "manifest row count too low" }

Write-Output "=== STEP 2: copy E -> CURRENT + verify SHA ==="
$copied = 0; $created = 0
foreach ($r in $rows) {
  $relWin = $r.rel -replace "/", "\"
  $sf = Join-Path $Source $relWin
  $cf = Join-Path $Current $relWin
  if (-not (Test-Path -LiteralPath $sf -PathType Leaf)) { throw "SOURCE MISSING: $($r.rel)" }
  $hs = (Get-FileHash -LiteralPath $sf -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($hs -ne $r.sha) { throw "SOURCE SHA MISMATCH: $($r.rel) expected=$($r.sha) actual=$hs" }
  $parent = Split-Path -Parent $cf
  if (-not (Test-Path -LiteralPath $parent -PathType Container)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null; $created++ }
  Copy-Item -LiteralPath $sf -Destination $cf -Force
  $hc = (Get-FileHash -LiteralPath $cf -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($hc -ne $r.sha) { throw "CURRENT SHA MISMATCH AFTER COPY: $($r.rel) actual=$hc" }
  $copied++
}
Write-Output ("COPY_VERIFY_OK copied={0} newDirs={1}" -f $copied, $created)

Write-Output "=== STEP 3: update SOURCE + CURRENT hash manifests (upsert rows) ==="
$tsvPaths = @("<BACKUP_ROOT>\SOURCE_HASH_MANIFEST.tsv", "<BACKUP_ROOT>\CURRENT_HASH_MANIFEST.tsv")
foreach ($tsv in $tsvPaths) {
  $lines = [System.Collections.Generic.List[string]]::new()
  foreach ($l in [System.IO.File]::ReadAllLines($tsv, [System.Text.Encoding]::UTF8)) { $lines.Add($l) }
  $index = @{}
  for ($i = 1; $i -lt $lines.Count; $i++) {
    $p = $lines[$i] -split "`t"
    if ($p.Count -ge 1) { $index[$p[0]] = $i }
  }
  $upd = 0; $add = 0
  foreach ($r in $rows) {
    $relWin = $r.rel -replace "/", "\"
    $bytes = (Get-Item -LiteralPath (Join-Path $Source $relWin)).Length
    $newLine = ("{0}`t{1}`t{2}" -f $relWin, $bytes, $r.sha)
    if ($index.ContainsKey($relWin)) { $lines[$index[$relWin]] = $newLine; $upd++ }
    else { $lines.Add($newLine); $index[$relWin] = $lines.Count - 1; $add++ }
  }
  $enc = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllLines($tsv, $lines.ToArray(), $enc)
  Write-Output ("{0}: updated={1} added={2} totalLines={3}" -f (Split-Path $tsv -Leaf), $upd, $add, $lines.Count)
}

Write-Output "=== STEP 4: update BACKUP_METADATA.json lastUpdatedAt (dynamic totals kept) ==="
$metaPath = "<BACKUP_ROOT>\BACKUP_METADATA.json"
$meta = Get-Content -LiteralPath $metaPath -Raw -Encoding UTF8 | ConvertFrom-Json
$meta.lastUpdatedAt = (Get-Date -Format o)
$metaJson = $meta | ConvertTo-Json -Depth 5
$enc2 = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($metaPath, $metaJson, $enc2)
Write-Output ("BACKUP_METADATA lastUpdatedAt -> {0}; includedFiles(inception)={1}; includedBytes(inception)={2}" -f $meta.lastUpdatedAt, $meta.includedFiles, $meta.includedBytes)

Write-Output "=== STEP 5: post-sync spot verify 5 phase33 files ==="
$sample = $rows | Select-Object -First 5
foreach ($r in $sample) {
  $cf = Join-Path $Current ($r.rel -replace "/", "\")
  $hc = (Get-FileHash -LiteralPath $cf -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($hc -ne $r.sha) { throw "POST SYNC MISMATCH: $($r.rel)" }
}
Write-Output "SPOT_VERIFY_5: PASS"
Write-Output "PHASE33_CURRENT_SYNC_RESULT: PASS"
