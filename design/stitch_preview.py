"""Build a standalone Stitch frame or verify the gallery against the last sync."""
import base64
import hashlib
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parent
STITCH = ROOT / 'stitch'


def asset(match):
    path = (STITCH / match[0]).resolve()
    if ROOT not in path.parents:
        raise ValueError(path)
    kind = 'jpeg' if path.suffix == '.jpg' else 'png'
    return 'data:image/' + kind + ';base64,' + base64.b64encode(path.read_bytes()).decode()


def render(path):
    """Inline shared resources. Keep local demo behavior off the Stitch canvas."""
    key = path.stem.split('-mobile-')[1]

    def style(match):
        name, tab = match.groups()
        css = (STITCH / name).read_text()
        # Restore the original per-frame CSS from shared local styles.
        if name == 'wallet.css':
            css = css.replace('nav button[aria-current]', f'nav button:nth-child({tab})')
            if key == 'signin':
                css = css.replace('.view-welcome', '.view-signin')
        if name == 'flight.css':
            image = 'url(../wing.jpg)' if key in ('welcome','signin') else 'none'
            css = css.replace("url('../wing.jpg')", image)
        if name == 'feed.css' and key == 'feed-notifications':
            css = css.removesuffix('body{--photo:url(../wing.jpg)}')
        return '<style>' + css + '</style>'

    html = path.read_text().replace('<script src="demo.js"></script>', '')
    html = re.sub(r'<link rel="stylesheet" href="([a-z-]+\.css)"(?: data-tab="(\d)")?>', style, html)
    return re.sub(r'\.\./[a-z/-]+\.(?:png|jpg)', asset, html)


def check():
    index = json.loads((ROOT / 'screens.js').read_text().split(' = ', 1)[1].rstrip(';\n'))
    ids, names, hashes, failures = set(), set(), set(), []
    for view in index:
        for theme in ('light', 'dark'):
            frame = view[theme]
            stem = f"{theme}-mobile-{view['key']}"
            page = STITCH / (stem + '.html')
            content = render(page)
            digest = hashlib.sha256(content.encode()).hexdigest()
            if digest != frame['sha256']:
                failures.append(f'{stem} differs from Stitch')
            if digest in hashes or frame['id'] in ids or stem in names:
                failures.append(f'{stem} is a duplicate')
            if 'class="lm-wallet"' not in content or 'location.' in content:
                failures.append(f'{stem} is missing branding or contains a local redirect')
            hashes.add(digest)
            ids.add(frame['id'])
            names.add(stem)
    for folder, pattern in [(STITCH,'*.html'), (ROOT / 'screenshots','*.png')]:
        actual = {p.stem for p in folder.glob(pattern) if p.name != 'overview.png'}
        if actual != names:
            failures.append(f'{folder.name} inventory mismatch: {sorted(actual ^ names)}')
    if failures:
        sys.exit('\n'.join(failures))
    print(f'{len(index)} light/dark pairs, {len(ids)} unique Stitch frames. All exports match.')


if __name__ == '__main__':
    if sys.argv[1:] == ['--check']:
        check()
    elif len(sys.argv) == 2:
        sys.stdout.write(render(Path(sys.argv[1])))
    else:
        sys.exit('Pass a screen HTML path or --check')
