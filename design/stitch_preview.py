import re,base64
from pathlib import Path
import sys
p=Path(sys.argv[1])
s=re.sub(r'\.\./providers/([a-z-]+\.png)',lambda m:'data:image/png;base64,'+base64.b64encode(Path('design/providers',m[1]).read_bytes()).decode(),p.read_text())
s=s.replace('../brand/icons/brand/header.png','data:image/png;base64,'+base64.b64encode(Path('design/brand/icons/brand/header.png').read_bytes()).decode())
css=Path("design/stitch/flight.css").read_text()
image="none"
if p.stem.endswith(("-link","-welcome","-signin")):
    image="url(data:image/jpeg;base64,"+base64.b64encode(Path("design/wing.jpg").read_bytes()).decode()+")"
css=css.replace("url('../wing.jpg')",image)
s=s.replace('<link rel="stylesheet" href="flight.css">','<style>'+css+'</style>')
# Stitch frames have no sibling HTML routes. Preserve navigation only in local demos.
s=re.sub(r'<script[^>]*>.*?</script>| (?:onclick|onkeydown)="[^"]*"| href="(?:light|dark)-mobile-[^"]+"','',s,flags=re.S)
assert 'location.' not in s
print(s)
