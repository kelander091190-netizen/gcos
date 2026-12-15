import sys
log,summary=sys.argv[1],sys.argv[2]
lines=open(log,encoding='utf-8',errors='replace').read().split('\n')
for i,l in enumerate(lines):
    if l.startswith('SUMMARY:'): lines[i]='SUMMARY: '+summary; break
open(log,'w',encoding='utf-8').write('\n'.join(lines))
