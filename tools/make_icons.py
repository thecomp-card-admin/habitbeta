"""Draws icons/ (beta: orange, white Habits mark, white β badge) with headless Chrome. Usage: python3 tools/make_icons.py icons"""
import sys, os
from playwright.sync_api import sync_playwright
out = sys.argv[1]
def svg(size, maskable):
    # Glyph: the app's own Habits mark (loop arrows + check), white on iOS orange. Beta badge per build-status spec.
    g = 0.48 if maskable else 0.58          # glyph scale (maskable keeps the safe zone)
    bx, br = (0.68, 0.11) if maskable else (0.76, 0.15)
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 100 100">
<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFA41F"/><stop offset="1" stop-color="#F07800"/></linearGradient></defs>
<rect width="100" height="100" fill="url(#g)"/>
<g transform="translate({46 if maskable else 44} {46 if maskable else 44}) scale({g * 100 / 24}) translate(-12 -12)" fill="none" stroke="#fff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
<path d="M19.5 9.5A8 8 0 0 0 5.3 7.2M4.5 14.5a8 8 0 0 0 14.2 2.3"/><path d="M5 3.5v4h4M19 20.5v-4h-4"/><path d="M9.2 12.2l2 2 3.8-4"/></g>
<circle cx="{bx*100}" cy="{bx*100}" r="{br*100}" fill="#fff"/>
<text x="{bx*100}" y="{bx*100 + br*100*0.38}" text-anchor="middle" font-family="DejaVu Sans" font-weight="bold" font-size="{br*100*1.15}" fill="#F07800">β</text>
</svg>'''
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    for name, size, mask in [('icon-180.png', 180, False), ('icon-192.png', 192, False), ('icon-512.png', 512, False), ('icon-512-maskable.png', 512, True)]:
        pg = b.new_page(viewport={'width': size, 'height': size})
        pg.set_content(f'<html><body style="margin:0">{svg(size, mask)}</body></html>')
        pg.screenshot(path=os.path.join(out, name), clip={'x': 0, 'y': 0, 'width': size, 'height': size})
        pg.close()
    open(os.path.join(out, 'icon.svg'), 'w').write(svg(512, False))
    b.close()
