#!/usr/bin/env python3
"""Проставляет версию в ссылки на CSS и JS, чтобы браузер не держал старый код."""
import hashlib, re, datetime, pathlib

root = pathlib.Path(__file__).resolve().parent.parent
h = hashlib.md5()
assets = ['assets/app.js', 'assets/style.css', 'assets/olmat.js', 'assets/olmat.css']
for f in assets:
    h.update((root / f).read_bytes())
ver = h.hexdigest()[:8]
built = datetime.datetime.now().strftime('%d.%m %H:%M')

p = root / 'index.html'
s = p.read_text(encoding='utf-8')
links = '|'.join(map(re.escape, assets))
s = re.sub(rf'({links})(\?v=[^"]*)?"', rf'\1?v={ver}"', s)
s = re.sub(r'(<span id="build">)[^<]*(</span>)', rf'\g<1>сборка {built} · {ver}\g<2>', s)
p.write_text(s, encoding='utf-8')
print(f'версия {ver}, сборка {built}')
