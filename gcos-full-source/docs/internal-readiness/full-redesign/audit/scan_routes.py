import os, re, json
root = "<AUTHORITY_WORKSPACE>/apps/web/src/app"
out = "<AUTHORITY_WORKSPACE>/docs/internal-readiness/full-redesign/audit/ROUTE_MAP.json"
pages = []
for dp, dn, fn in os.walk(root):
    for f in fn:
        if f != 'page.tsx':
            continue
        p = os.path.join(dp, f)
        rel = os.path.relpath(dp, root).replace('\\', '/')
        route = '/' + ('' if rel == '.' else rel)
        route = re.sub(r'\[([^\]]+)\]', r':\1', route)
        title = ''
        try:
            s = open(p, encoding='utf-8').read()
            m = re.search(r'title:\s*[\'"]([^\'"]+)', s)
            if not m:
                m = re.search(r'<h1[^>]*>([^<]+)', s)
            if m:
                title = m.group(1).strip()
        except Exception:
            pass
        # detect api module imports
        apis = sorted(set(re.findall(r"from\s+['\"]([^'\"]*(?:api|Api)[^'\"]*)['\"]", open(p, encoding='utf-8', errors='ignore').read())))
        pages.append({"route": route, "title": title, "file": p.replace(root, ''), "apiImports": apis})
pages.sort(key=lambda x: x['route'])
json.dump({"count": len(pages), "pages": pages}, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
print("TOTAL", len(pages))
for x in pages:
    print(f"{x['route']}\t{x['title']}\t{','.join(x['apiImports'])}")
