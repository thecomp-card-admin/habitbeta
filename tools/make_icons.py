"""Draws the Reps icons with headless Chrome.
Usage: python3 tools/make_icons.py icons [beta|stable]
Mark (docs/IDENTITY.md): one loop with an arrowhead (a rep) around a check (done). White on the channel color:
stable = Reps indigo, beta = orange with a white β badge, so the two never look alike on one phone."""
import sys, os
from playwright.sync_api import sync_playwright
out = sys.argv[1]
channel = sys.argv[2] if len(sys.argv) > 2 else 'beta'
GLYPH = '<path d="M19.45 7.7A8.6 8.6 0 1 1 12 3.4"/><path d="M9.9 1.1l2.6 2.3-2.6 2.3"/><path d="M8.2 12.4l2.6 2.6 5-5.2"/>'
TOP, BOTTOM = ('#FFA41F', '#F07800') if channel == 'beta' else ('#6F6DF0', '#4644C4')
def svg(size, maskable):
    beta = channel == 'beta'
    g = 0.5 if maskable else 0.6                      # glyph scale (maskable keeps the safe zone)
    c = (47 if maskable else 45) if beta else 50.5    # glyph centre; nudged up-left when the badge sits bottom-right
    bx, br = (0.68, 0.11) if maskable else (0.76, 0.15)
    badge = (f'<circle cx="{bx*100}" cy="{bx*100}" r="{br*100}" fill="#fff"/>'
             f'<text x="{bx*100}" y="{bx*100 + br*100*0.38}" text-anchor="middle" font-family="DejaVu Sans" font-weight="bold" font-size="{br*100*1.15}" fill="{BOTTOM}">β</text>') if beta else ''
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 100 100">
<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{TOP}"/><stop offset="1" stop-color="{BOTTOM}"/></linearGradient></defs>
<rect width="100" height="100" fill="url(#g)"/>
<g transform="translate({c} {c + 1}) scale({g * 100 / 24}) translate(-12 -12)" fill="none" stroke="#fff" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">{GLYPH}</g>
{badge}</svg>'''
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    for name, size, mask in [('icon-180.png', 180, False), ('icon-192.png', 192, False), ('icon-512.png', 512, False), ('icon-512-maskable.png', 512, True)]:
        pg = b.new_page(viewport={'width': size, 'height': size})
        pg.set_content(f'<html><body style="margin:0">{svg(size, mask)}</body></html>')
        pg.screenshot(path=os.path.join(out, name), clip={'x': 0, 'y': 0, 'width': size, 'height': size})
        pg.close()
    open(os.path.join(out, 'icon.svg'), 'w').write(svg(512, False))
    b.close()
