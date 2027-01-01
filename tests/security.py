#!/usr/bin/env python3
"""Security regression tests. Made-up data only.  Run:  python3 tests/security.py"""
import base64, hashlib, pathlib, re, shutil, subprocess, sys, tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
JSC = shutil.which('jsc') or '/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc'
failed = []

def check(name, ok):
    print(('ok   ' if ok else 'FAIL ') + name)
    if not ok: failed.append(name)

def read(rel): return (ROOT / rel).read_text()

def run_js(rel, asserts):
    """Run the file's safety block, then the assertions, in JavaScriptCore."""
    block = re.search(r'/\* safety:start \*/(.*?)/\* safety:end \*/', read(rel), re.S)
    if not block: return check(rel + ': has a safety block', False)
    js = block.group(1) + "\nconst t=(n,ok)=>print((ok?'1 ':'0 ')+n);\n" + asserts
    with tempfile.NamedTemporaryFile('w', suffix='.js') as f:
        f.write(js); f.flush()
        p = subprocess.run([JSC, f.name], capture_output=True, text=True)
    check(rel + ': safety tests ran', p.returncode == 0 and p.stdout.strip() != '')
    for line in p.stdout.splitlines(): check(rel + ': ' + line[2:], line[0] == '1')

def csp(rel):
    m = re.search(r'http-equiv="Content-Security-Policy" content="([^"]*)"', read(rel))
    return m.group(1) if m else ''

run_js('app.js', """
const X='"><img src=x onerror=alert(1)>';
const good={id:'a',name:'Passport',category:'documents',due:'2027-03-01',repeat:{n:10,unit:'year'},warn:{n:9,unit:'month'},details:{cost:'5'},history:[{on:'2026-01-01',due:null}],created:'2026-01-01',updated:'2026-01-01'};
t('a good item is untouched', cleanItem(good)===good);
const gone={id:'z',deleted:true,updated:'2026-01-01'};
t('a deletion marker is untouched', cleanItem(gone)===gone);
const b=cleanItem({id:'b',name:5,category:null,due:X,repeat:{n:X,unit:'year'},details:{phone:{}},history:[null,{on:X}]});
t('markup is removed', !JSON.stringify(b).includes('<'));
t('missing reminder gets a default', b.warn.n===1 && b.warn.unit==='month');
t('bad entries are dropped', cleanItems([null,{name:'no id'}]).length===0 && cleanItems('x').length===0);
""")
app, page, sw = read('app.js'), read('index.html'), read('sw.js')
policy = csp('index.html')
check('has a policy that blocks inline script', "script-src 'self'" in policy and "'unsafe-inline'" not in policy.split('script-src')[1].split(';')[0])
check('frame check', 'window.top !== window.self' in app)
check('every sync checks the repo is private', 'await this.test(state.sync);' in app and 'await Sync.test(s);' in app and 'repo.private !== true' in app)
check('service worker ignores other sites', 'url.origin !== location.origin' in sw)
check("service worker keeps other apps' caches", "k.startsWith('ts-')" in sw)

sys.exit(1 if failed else 0)
