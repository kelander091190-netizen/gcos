# -*- coding: utf-8 -*-
"""滚动单份备份增量同步：仅同步本任务新交付文件，校验 SHA，upsert manifest，
重算 key hash / restore 抽样，更新 metadata。no-prune，不删除任何文件。"""
import os, hashlib, json, shutil, random
from datetime import datetime, timezone, timedelta

BASE = "<AUTHORITY_WORKSPACE>"
IG = "<BACKUP_ROOT>"
CUR = IG + "/CURRENT"
TASKREL = "docs/delivery/GCOS_DELIVERY_GCOS-PARTIAL-ACCEPTANCE-CLOSURE-001_20261219"
SRCDIR = BASE + "/" + TASKREL

def sha(p):
    h=hashlib.sha256()
    with open(p,'rb') as f:
        for b in iter(lambda:f.read(1<<20),b''): h.update(b)
    return h.hexdigest()

now = datetime.now(timezone(timedelta(hours=8))).isoformat(timespec='seconds')

# STEP 0: preflight restore verification must be PASS
rv=json.load(open(IG+"/RESTORE_VERIFICATION.json",encoding='utf-8-sig'))
assert int(rv['failCount'])==0, "pre-existing restore verification FAIL, abort"

# STEP 1: collect task files (source of truth = disk)
files=[]
for fn in sorted(os.listdir(SRCDIR)):
    sf=os.path.join(SRCDIR,fn)
    if os.path.isfile(sf):
        files.append(fn)

# STEP 2: copy E -> CURRENT + verify SHA256
copied=0
for fn in files:
    sf=os.path.join(SRCDIR,fn)
    rel=TASKREL+"/"+fn
    cf=os.path.join(CUR,rel.replace('/',os.sep))
    os.makedirs(os.path.dirname(cf),exist_ok=True)
    hs=sha(sf)
    if not (os.path.exists(cf) and sha(cf)==hs):
        shutil.copy2(sf,cf)
    hc=sha(cf)
    assert hc==hs, f"CURRENT SHA MISMATCH after copy: {rel}"
    copied+=1
print(f"STEP2 COPY_VERIFY_OK copied={copied}")

# STEP 3: upsert SOURCE + CURRENT hash manifests
def upsert(tsv):
    lines=open(tsv,encoding='utf-8').read().splitlines()
    hdr=lines[0]; out={}
    for l in lines[1:]:
        if not l.strip(): continue
        p=l.split('\t')
        if len(p)>=1: out[p[0]]=l
    upd=0
    for fn in files:
        rel=TASKREL+"/"+fn
        relwin=rel.replace('/','\\')
        # match both slash styles defensively
        key=None
        for cand in (relwin,rel):
            if cand in out: key=cand; break
        sz=os.path.getsize(os.path.join(SRCDIR,fn))
        newline=f"{relwin}\t{sz}\t{sha(os.path.join(SRCDIR,fn))}"
        if key: out.pop(key)
        out[relwin]=newline; upd+=1
    with open(tsv,'w',encoding='utf-8',newline='') as f:
        f.write(hdr+'\n')
        for k in sorted(out): f.write(out[k]+'\n')
    return len(out)
n1=upsert(IG+"/SOURCE_HASH_MANIFEST.tsv")
n2=upsert(IG+"/CURRENT_HASH_MANIFEST.tsv")
print(f"STEP3 MANIFEST_UPSERT source_rows={n1} current_rows={n2}")

# STEP 4: verify source manifest == current manifest (hash of file)
hsrc=sha(IG+"/SOURCE_HASH_MANIFEST.tsv"); hcur=sha(IG+"/CURRENT_HASH_MANIFEST.tsv")
assert hsrc==hcur, f"SOURCE/CURRENT manifest hash mismatch {hsrc[:12]} vs {hcur[:12]}"
print(f"STEP4 MANIFEST_HASH_MATCH sha={hsrc[:16]}")

# STEP 5: key hash verification (all keyFiles from config)
cfg=json.load(open(IG+"/BACKUP_CONFIG.json",encoding='utf-8-sig'))
krows=[]
for kf in cfg['keyFiles']:
    sf=os.path.join(BASE,kf.replace('/',os.sep))
    cf=os.path.join(CUR,kf.replace('/',os.sep))
    ok=os.path.exists(sf) and os.path.exists(cf) and sha(sf)==sha(cf)
    krows.append((kf, sha(sf) if os.path.exists(sf) else '', sha(cf) if os.path.exists(cf) else '', 'PASS' if ok else 'FAIL'))
kfail=sum(1 for r in krows if r[3]!='PASS')
with open(IG+"/KEY_HASH_VERIFICATION.tsv",'w',encoding='utf-8',newline='') as f:
    f.write("relative_path\tsource_sha256\tbackup_sha256\tmatch\n")
    for r in krows: f.write("\t".join(r)+'\n')
print(f"STEP5 KEY_HASH_VERIFICATION total={len(krows)} fail={kfail}")
assert kfail==0, "key hash verification FAIL"

# STEP 6: restore verification (sample 35 files from manifest, byte-compare to temp restore)
mh=open(IG+"/SOURCE_HASH_MANIFEST.tsv",encoding='utf-8').read().splitlines()[1:]
pool=[l.split('\t')[0].replace('\\','/') for l in mh if l.strip() and '\t' in l]
random.seed(20261219)
sample=random.sample(pool,35)
tmp=IG+"/.restore_verify_tmp"
os.makedirs(tmp,exist_ok=True)
rp=fc=0
for rel in sample:
    sf=os.path.join(BASE,rel.replace('/',os.sep))
    cf=os.path.join(CUR,rel.replace('/',os.sep))
    tr=os.path.join(tmp,rel.replace('/',os.sep))
    if not (os.path.exists(sf) and os.path.exists(cf)): fc+=1; continue
    os.makedirs(os.path.dirname(tr),exist_ok=True)
    shutil.copy2(cf,tr)
    if sha(sf)==sha(tr): rp+=1
    else: fc+=1
shutil.rmtree(tmp,ignore_errors=True)
assert fc==0, f"restore verification FAIL count={fc}"
print(f"STEP6 RESTORE_VERIFICATION pass={rp} fail={fc}")

# STEP 7: update metadata (recompute includedFiles/bytes by scanning CURRENT, excluding meta files at <BACKUP_ROOT> root)
inc_files=0; inc_bytes=0
for root,dirs,fs in os.walk(CUR):
    for f in fs:
        inc_files+=1; inc_bytes+=os.path.getsize(os.path.join(root,f))
md=json.load(open(IG+"/BACKUP_METADATA.json",encoding='utf-8-sig'))
md['lastUpdatedAt']=now
md['includedFiles']=inc_files
md['includedBytes']=inc_bytes
md['keyFilesVerified']=len(krows)
md['lastSync']={
    'taskId':'GCOS-PARTIAL-ACCEPTANCE-CLOSURE-001',
    'syncedAt':now,
    'mode':'INCREMENTAL_NEW_FILES_ONLY',
    'newFiles':len(files),
    'manifestHash':hsrc,
    'keyHashPass':len(krows),
    'keyHashFail':0,
    'restorePass':rp,
    'restoreFail':fc,
    'noPrune':True,
}
with open(IG+"/BACKUP_METADATA.json",'w',encoding='utf-8') as f:
    json.dump(md,f,ensure_ascii=False,indent=2)

rv2=json.load(open(IG+"/RESTORE_VERIFICATION.json",encoding='utf-8-sig'))
rv2['verifiedAt']=now; rv2['sampleCount']=35; rv2['restoredFileCount']=35
rv2['passCount']=rp; rv2['failCount']=fc; rv2['result']='PASS' if fc==0 else 'FAIL'
with open(IG+"/RESTORE_VERIFICATION.json",'w',encoding='utf-8') as f:
    json.dump(rv2,f,ensure_ascii=False,indent=2)

# append rolling sync log
log={'at':now,'taskId':'GCOS-PARTIAL-ACCEPTANCE-CLOSURE-001','mode':'INCREMENTAL_NEW_FILES_ONLY',
     'newFiles':len(files),'includedFiles':inc_files,'includedBytes':inc_bytes,
     'manifestHash':hsrc,'keyHash':f'{len(krows)}/0','restore':f'{rp}/{fc}','result':'PASS'}
with open(IG+"/ROLLING_SYNC_LOG.ndjson",'a',encoding='utf-8') as f:
    f.write(json.dumps(log,ensure_ascii=False)+'\n')

print(f"STEP7 METADATA updated includedFiles={inc_files} includedBytes={inc_bytes}")
print("RESULT BACKUP_SYNC=PASS newFiles=%d keyHash=%d/%d restore=%d/%d manifestHash=%s"%(len(files),len(krows),kfail,rp,fc,hsrc[:16]))
