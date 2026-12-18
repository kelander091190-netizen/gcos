# -*- coding: utf-8 -*-
"""本轮最终备份：增量同步 7 个代码变更 + 全部交付文档，校验 SHA，upsert manifest，
重算 keyhash/restore，更新 metadata。no-prune。"""
import os, hashlib, json, shutil, random
from datetime import datetime, timezone, timedelta

BASE = "<AUTHORITY_WORKSPACE>"
IG = "<BACKUP_ROOT>"; CUR = IG + "/CURRENT"
TASKREL = "docs/delivery/GCOS_DELIVERY_GCOS-UNIFIED-REMAINING-FUNCTIONS-COMPLETION-001_20261219"

def sha(p):
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        for b in iter(lambda: f.read(1 << 20), b''):
            h.update(b)
    return h.hexdigest()

now = datetime.now(timezone(timedelta(hours=8))).isoformat(timespec='seconds')

# preflight
rv = json.load(open(IG + "/RESTORE_VERIFICATION.json", encoding="utf-8-sig"))
assert int(rv['failCount']) == 0, "pre-existing restore FAIL, abort"

# collect: 7 code files + all delivery files
code = [
    "apps/api/src/financial-ledger/governance/finance-export.ts",
    "apps/api/src/financial-ledger/governance/finance-export.service.ts",
    "apps/api/src/financial-ledger/governance/finance-export.test.ts",
    "apps/api/src/financial-ledger/governance/finance-export.service.test.ts",
    "apps/api/src/financial-ledger/governance/finance-export.controller.test.ts",
    "apps/api/src/financial-ledger/governance/finance-governance.controller.ts",
    "apps/api/src/financial-ledger/governance/finance-governance.module.ts",
]
delivery = []
for fn in sorted(os.listdir(BASE + "/" + TASKREL)):
    p = BASE + "/" + TASKREL + "/" + fn
    if os.path.isfile(p):
        delivery.append(TASKREL + "/" + fn)
rels = code + delivery

# copy + verify
copied = 0
for rel in rels:
    sf = os.path.join(BASE, rel.replace('/', os.sep))
    cf = os.path.join(CUR, rel.replace('/', os.sep))
    os.makedirs(os.path.dirname(cf), exist_ok=True)
    hs = sha(sf)
    if not (os.path.exists(cf) and sha(cf) == hs):
        shutil.copy2(sf, cf)
    assert sha(cf) == hs, f"SHA MISMATCH after copy: {rel}"
    copied += 1
print(f"STEP COPY_VERIFY_OK copied={copied}")

# upsert manifests
def upsert(tsv):
    lines = open(tsv, encoding='utf-8').read().splitlines()
    out = {}
    for l in lines[1:]:
        if l.strip():
            p = l.split('\t'); out[p[0]] = l
    for rel in rels:
        relwin = rel.replace('/', '\\')
        sf = os.path.join(BASE, rel.replace('/', os.sep))
        out[relwin] = f"{relwin}\t{os.path.getsize(sf)}\t{sha(sf)}"
    with open(tsv, 'w', encoding='utf-8', newline='') as f:
        f.write(lines[0] + '\n')
        for k in sorted(out):
            f.write(out[k] + '\n')
    return len(out)

n1 = upsert(IG + "/SOURCE_HASH_MANIFEST.tsv")
n2 = upsert(IG + "/CURRENT_HASH_MANIFEST.tsv")
h1 = sha(IG + "/SOURCE_HASH_MANIFEST.tsv"); h2 = sha(IG + "/CURRENT_HASH_MANIFEST.tsv")
assert h1 == h2, "SOURCE/CURRENT manifest mismatch"
print(f"STEP MANIFEST rows={n1}/{n2} hash={h1[:16]}")

# key hash verification
cfg = json.load(open(IG + "/BACKUP_CONFIG.json", encoding='utf-8-sig'))
krows = []
for kf in cfg['keyFiles']:
    sf = os.path.join(BASE, kf.replace('/', os.sep)); cf = os.path.join(CUR, kf.replace('/', os.sep))
    ok = os.path.exists(sf) and os.path.exists(cf) and sha(sf) == sha(cf)
    krows.append((kf, sha(sf) if os.path.exists(sf) else '', sha(cf) if os.path.exists(cf) else '', 'PASS' if ok else 'FAIL'))
kfail = sum(1 for r in krows if r[3] != 'PASS')
with open(IG + "/KEY_HASH_VERIFICATION.tsv", 'w', encoding='utf-8', newline='') as f:
    f.write("relative_path\tsource_sha256\tbackup_sha256\tmatch\n")
    for r in krows: f.write("\t".join(r) + '\n')
assert kfail == 0, f"key hash FAIL={kfail}"
print(f"STEP KEY_HASH {len(krows)}/{kfail}")

# restore verification sample 35
mh = open(IG + "/SOURCE_HASH_MANIFEST.tsv", encoding='utf-8').read().splitlines()[1:]
pool = [l.split('\t')[0].replace('\\', '/') for l in mh if l.strip() and '\t' in l]
random.seed(20261219)
sample = random.sample(pool, 35)
tmp = IG + "/.restore_verify_tmp"; os.makedirs(tmp, exist_ok=True)
rp = fc = 0
for rel in sample:
    sf = os.path.join(BASE, rel.replace('/', os.sep)); cf = os.path.join(CUR, rel.replace('/', os.sep))
    tr = os.path.join(tmp, rel.replace('/', os.sep))
    if not (os.path.exists(sf) and os.path.exists(cf)): fc += 1; continue
    os.makedirs(os.path.dirname(tr), exist_ok=True)
    shutil.copy2(cf, tr)
    if sha(sf) == sha(tr): rp += 1
    else: fc += 1
shutil.rmtree(tmp, ignore_errors=True)
assert fc == 0, f"restore FAIL={fc}"
print(f"STEP RESTORE {rp}/{fc}")

# metadata
inc = sum(len(fs) for _, _, fs in os.walk(CUR))
byt = sum(os.path.getsize(os.path.join(r, f)) for r, _, fs in os.walk(CUR) for f in fs)
md = json.load(open(IG + "/BACKUP_METADATA.json", encoding='utf-8-sig'))
md['lastUpdatedAt'] = now; md['includedFiles'] = inc; md['includedBytes'] = byt
md['keyFilesVerified'] = len(krows)
md['lastSync'] = {
    'taskId': 'GCOS-UNIFIED-REMAINING-FUNCTIONS-COMPLETION-001', 'syncedAt': now,
    'mode': 'INCREMENTAL_CODE_AND_DELIVERY', 'newOrChangedFiles': len(rels),
    'manifestHash': h1, 'keyHashPass': len(krows), 'keyHashFail': 0,
    'restorePass': rp, 'restoreFail': fc, 'noPrune': True,
}
with open(IG + "/BACKUP_METADATA.json", 'w', encoding='utf-8') as f:
    json.dump(md, f, ensure_ascii=False, indent=2)

rv2 = json.load(open(IG + "/RESTORE_VERIFICATION.json", encoding='utf-8-sig'))
rv2['verifiedAt'] = now; rv2['sampleCount'] = 35; rv2['restoredFileCount'] = 35
rv2['passCount'] = rp; rv2['failCount'] = fc; rv2['result'] = 'PASS' if fc == 0 else 'FAIL'
with open(IG + "/RESTORE_VERIFICATION.json", 'w', encoding='utf-8') as f:
    json.dump(rv2, f, ensure_ascii=False, indent=2)

log = {'at': now, 'taskId': 'GCOS-UNIFIED-REMAINING-FUNCTIONS-COMPLETION-001',
       'mode': 'INCREMENTAL_CODE_AND_DELIVERY', 'newOrChangedFiles': len(rels),
       'includedFiles': inc, 'includedBytes': byt, 'manifestHash': h1,
       'keyHash': f'{len(krows)}/0', 'restore': f'{rp}/{fc}', 'result': 'PASS'}
with open(IG + "/ROLLING_SYNC_LOG.ndjson", 'a', encoding='utf-8') as f:
    f.write(json.dumps(log, ensure_ascii=False) + '\n')

print(f"RESULT BACKUP_SYNC=PASS newOrChanged={len(rels)} keyHash={len(krows)}/{kfail} restore={rp}/{fc} includedFiles={inc} manifestHash={h1[:16]}")
