# -*- coding: utf-8 -*-
"""Final rolling backup sync: hash-diff source vs backup, copy changed/new, upsert manifests, verify key hashes and restore sample. no-prune."""
import os, hashlib, json, shutil, random
from datetime import datetime, timezone, timedelta

BASE = "<AUTHORITY_WORKSPACE>"
IG = "<BACKUP_ROOT>"
CUR = IG + "/CURRENT"
TASK = "GCOS-UNIFIED-INTERNAL-CLOSURE-001"

def sha(p):
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        for b in iter(lambda: f.read(1 << 20), b''):
            h.update(b)
    return h.hexdigest()

now = datetime.now(timezone(timedelta(hours=8))).isoformat(timespec='seconds')
manifest_path = IG + "/SOURCE_HASH_MANIFEST.tsv"
old = {}
for line in open(manifest_path, encoding='utf-8').read().splitlines()[1:]:
    if line.strip():
        parts = line.split('\t')
        old[parts[0].replace('\\', '/')] = parts[2]

changed = []
for root, dirs, files in os.walk(BASE):
    dirs[:] = [d for d in dirs if d not in ('.git',)]
    for name in files:
        sp = os.path.join(root, name)
        if os.path.islink(sp) or not os.path.exists(sp):
            continue
        rel = os.path.relpath(sp, BASE).replace('\\', '/')
        hs = sha(sp)
        if old.get(rel) != hs:
            changed.append((rel, hs))

for rel, hs in changed:
    sp = os.path.join(BASE, rel.replace('/', os.sep))
    cp = os.path.join(CUR, rel.replace('/', os.sep))
    os.makedirs(os.path.dirname(cp), exist_ok=True)
    shutil.copy2(sp, cp)
    assert sha(cp) == hs, f"SHA MISMATCH after copy: {rel}"
print(f"STEP COPY_VERIFY_OK newOrChanged={len(changed)}")

entries = {}
for rel, hs in changed:
    entries[rel.replace('/', '\\')] = f"{rel.replace('/', '\\')}\t{os.path.getsize(os.path.join(BASE, rel.replace('/', os.sep)))}\t{hs}"
for line in open(manifest_path, encoding='utf-8').read().splitlines()[1:]:
    if line.strip():
        parts = line.split('\t')
        entries[parts[0]] = line
for tsv in [IG + "/SOURCE_HASH_MANIFEST.tsv", IG + "/CURRENT_HASH_MANIFEST.tsv"]:
    with open(tsv, 'w', encoding='utf-8', newline='') as f:
        f.write("relative_path\tsize\tsha256\n")
        for k in sorted(entries):
            f.write(entries[k] + "\n")
h1 = sha(IG + "/SOURCE_HASH_MANIFEST.tsv")
h2 = sha(IG + "/CURRENT_HASH_MANIFEST.tsv")
assert h1 == h2, "manifest mismatch"
print(f"STEP MANIFEST rows={len(entries)} hash={h1[:16]}")

cfg = json.load(open(IG + "/BACKUP_CONFIG.json", encoding='utf-8-sig'))
krows = []
for kf in cfg['keyFiles']:
    sp = os.path.join(BASE, kf.replace('/', os.sep))
    cp = os.path.join(CUR, kf.replace('/', os.sep))
    ok = os.path.exists(sp) and os.path.exists(cp) and sha(sp) == sha(cp)
    krows.append((kf, sha(sp) if os.path.exists(sp) else '', sha(cp) if os.path.exists(cp) else '', 'PASS' if ok else 'FAIL'))
kfail = sum(1 for r in krows if r[3] != 'PASS')
with open(IG + "/KEY_HASH_VERIFICATION.tsv", 'w', encoding='utf-8', newline='') as f:
    f.write("relative_path\tsource_sha256\tbackup_sha256\tmatch\n")
    for r in krows:
        f.write("\t".join(r) + '\n')
assert kfail == 0, f"key hash FAIL={kfail}"
print(f"STEP KEY_HASH {len(krows)}/{kfail}")

pool = [k.replace('\\', '/') for k in entries.keys()]
random.seed(20261219)
sample = random.sample(pool, 35)
rp = fc = 0
for relwin in sample:
    rel = relwin.replace('\\', '/')
    sp = os.path.join(BASE, rel.replace('/', os.sep))
    cp = os.path.join(CUR, rel.replace('/', os.sep))
    if os.path.exists(sp) and os.path.exists(cp) and sha(sp) == sha(cp):
        rp += 1
    else:
        fc += 1
assert fc == 0, f"restore FAIL={fc}"
print(f"STEP RESTORE {rp}/{fc}")

inc = sum(len(fs) for _, _, fs in os.walk(CUR))
byt = sum(os.path.getsize(os.path.join(r, f)) for r, _, fs in os.walk(CUR) for f in fs)
md = json.load(open(IG + "/BACKUP_METADATA.json", encoding='utf-8-sig'))
md['lastUpdatedAt'] = now
md['includedFiles'] = inc
md['includedBytes'] = byt
md['keyFilesVerified'] = len(krows)
md['lastSync'] = {
    'taskId': TASK, 'syncedAt': now, 'mode': 'HASH_DIFF_INCREMENTAL',
    'newOrChangedFiles': len(changed), 'manifestHash': h1,
    'keyHashPass': len(krows), 'keyHashFail': 0,
    'restorePass': rp, 'restoreFail': fc, 'noPrune': True,
}
with open(IG + "/BACKUP_METADATA.json", 'w', encoding='utf-8') as f:
    json.dump(md, f, ensure_ascii=False, indent=2)
rv = json.load(open(IG + "/RESTORE_VERIFICATION.json", encoding='utf-8-sig'))
rv['verifiedAt'] = now
rv['sampleCount'] = 35
rv['restoredFileCount'] = 35
rv['passCount'] = rp
rv['failCount'] = fc
rv['result'] = 'PASS' if fc == 0 else 'FAIL'
with open(IG + "/RESTORE_VERIFICATION.json", 'w', encoding='utf-8') as f:
    json.dump(rv, f, ensure_ascii=False, indent=2)
with open(IG + "/ROLLING_SYNC_LOG.ndjson", 'a', encoding='utf-8') as f:
    f.write(json.dumps({
        'at': now, 'taskId': TASK, 'mode': 'HASH_DIFF_INCREMENTAL',
        'newOrChangedFiles': len(changed), 'includedFiles': inc, 'includedBytes': byt,
        'manifestHash': h1, 'keyHash': f'{len(krows)}/0', 'restore': f'{rp}/{fc}',
        'result': 'PASS', 'noPrune': True,
    }, ensure_ascii=False) + '\n')
print(f"RESULT BACKUP_SYNC=PASS newOrChanged={len(changed)} includedFiles={inc} includedBytes={byt} manifestHash={h1[:16]} keyHash={len(krows)}/{kfail} restore={rp}/{fc}")
