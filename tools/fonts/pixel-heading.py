#!/usr/bin/env python3
"""Subset the FULL Cubic 11 (SIL OFL 1.1) to the glyphs the game's headings/titles can show, and rename the
family (OFL reserved-name rule: "Cubic" / 俐方體 must not be used by a modified font) to "EO Pixel Heading".
Usage: python3 tools/fonts/pixel-heading.py /path/to/Cubic_11.ttf  -> public/fonts/pixel-heading.woff2 (+ prints the char count)"""
import json, sys
from fontTools import subset
from fontTools.ttLib import TTFont

SRC = sys.argv[1]
T = json.load(open('src/content/i18n/table.json', encoding='utf8'))['strings']
cfg = open('src/config.ts', encoding='utf8').read()
KEYS = ['heroA','heroB','heroC','heroKicker','pastLives','aboutTitle','birthTitle','age','statusTitle','focusTitle','log','famTitle','peersTitle',
        'mapTitle','spendNow','familyTree','journalTitle','shareTitle','deathPage','certTitle','idTitle','deathRecTitle','deathTitle','epiTitle',
        'seeOffTitle','hobbiesTitle','visitedTitle','sameSecTitle','memTitle','fullLogTitle','rateTitle','causeTitle','recTitle','resumeTitle','setupTitle',
        'oddsTitleNow','oddsTitleYear','oddsTitleRange','oddsTableTitle','investTitle','houseTitle','loanTitle','bridgeTitle','annuityTitle',
        'spendTitle','spendInvTitle','focusNote','peersNote','mapNote','brand']
PREFIX = ('ct_', 'dec_', 'nudge_')
text = ''
for sect in ('ui', 'decisions'):
    for k, row in T[sect].items():
        if k in KEYS or k.startswith(PREFIX):
            text += ''.join(c for c in row if c)
for line in cfg.splitlines():
    if line.strip().startswith(('name:', 'nameEn:', 'title:')): text += line.split("'")[1]
text += ''.join(chr(i) for i in range(0x20, 0x7f)) + '·—–…「」『』（）、，。：；！？％＋−×÷←→↑↓▲▼▾▸★☆♥'
chars = sorted({c for c in text if ord(c) >= 0x20 and c not in '{}'})
font = TTFont(SRC)
cmap = font.getBestCmap()
have = [c for c in chars if ord(c) in cmap]
missing = [c for c in chars if ord(c) not in cmap]
opts = subset.Options(); opts.flavor = 'woff2'; opts.layout_features = ['*']; opts.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]
opts.name_languages = [0x409]; opts.notdef_outline = True; opts.hinting = False
sub = subset.Subsetter(opts); sub.populate(unicodes=[ord(c) for c in have]); sub.subset(font)
name = font['name']
FAMILY = 'EO Pixel Heading'
for rec in list(name.names):
    if rec.nameID in (1, 16): rec.string = FAMILY
    elif rec.nameID in (4, 18): rec.string = FAMILY + ' Regular'
    elif rec.nameID == 6: rec.string = 'EOPixelHeading-Regular'
    elif rec.nameID == 3: rec.string = 'EOPixelHeading-Regular;subset of Cubic 11 (SIL OFL 1.1)'
    elif rec.nameID == 17: rec.string = 'Regular'
    elif rec.nameID == 5: rec.string = 'Subset of Cubic 11, renamed'
name.names = [r for r in name.names if r.platformID != 1 or True]
font.flavor = 'woff2'
font.save('public/fonts/pixel-heading.woff2')
print('requested', len(chars), 'in font', len(have), 'missing', len(missing))
print('missing sample (non-CJK-compat, shown as fallback):', ''.join(missing)[:200])
