import sys
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY
from reportlab.lib import colors
from reportlab.platypus import (BaseDocTemplate, PageTemplate, Frame, Paragraph,
                                Spacer, PageBreak, ListFlowable, ListItem, KeepTogether)

# Builds CupangNHS-User-Manual.pdf from manual.txt. From the repository root:
#   python docs/user-manual/build_manual.py
# Needs reportlab (pip install reportlab). Optional: [manual.txt] [output.pdf]
#
# manual.txt, one block per line:
#   TITLE text      the title (may use <br/>)
#   H text          a heading (Introduction, System Requirements, Troubleshooting)
#   PART text       a part heading; starts a new page
#   S text          a numbered section heading, e.g. "S 3. Signing In"
#   P text          a paragraph
#   1. text         a numbered step; consecutive steps form one list
# Text may use <b>bold</b>; write & as &amp;.
import os
here = os.path.dirname(os.path.abspath(__file__))
src = sys.argv[1] if len(sys.argv) > 1 else os.path.join(here, 'manual.txt')
out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(here, 'CupangNHS-User-Manual.pdf')
GREEN = colors.HexColor('#14532d')

base = dict(fontName='Helvetica', fontSize=10.5, leading=15)
st = {
    'title': ParagraphStyle('t', fontName='Helvetica-Bold', fontSize=18, leading=24, alignment=TA_CENTER, textColor=GREEN, spaceAfter=4),
    'sub': ParagraphStyle('sub', fontName='Helvetica', fontSize=10, leading=14, alignment=TA_CENTER, textColor=colors.grey, spaceAfter=18),
    'part': ParagraphStyle('part', fontName='Helvetica-Bold', fontSize=15, leading=20, textColor=GREEN, spaceBefore=4, spaceAfter=10),
    'h': ParagraphStyle('h', fontName='Helvetica-Bold', fontSize=13, leading=18, textColor=GREEN, spaceBefore=12, spaceAfter=6),
    's': ParagraphStyle('s', fontName='Helvetica-Bold', fontSize=11.5, leading=16, spaceBefore=11, spaceAfter=4),
    'p': ParagraphStyle('p', alignment=TA_JUSTIFY, spaceAfter=6, **base),
    'li': ParagraphStyle('li', **base),
}

story, items, pending_head = [], [], []

def flush():
    global items
    if items:
        lst = ListFlowable([ListItem(Paragraph(t, st['li']), value=n, leftIndent=18) for n, t in items],
                           bulletType='1', bulletFormat='%s.', leftIndent=18, bulletFontName='Helvetica', bulletFontSize=10.5)
        add(lst)
        story.append(Spacer(1, 6))
        items = []

def add(flow):
    # keep a heading with the first block after it
    global pending_head
    if pending_head:
        story.append(KeepTogether(pending_head + [flow]))
        pending_head = []
    else:
        story.append(flow)

first_part = True
for raw in open(src, encoding='utf-8'):
    line = raw.rstrip('\n')
    if not line.strip():
        continue
    tag, _, text = line.partition(' ')
    if tag[:-1].isdigit() and tag.endswith('.'):
        items.append((int(tag[:-1]), text)); continue
    flush()
    if tag == 'TITLE':
        story.append(Spacer(1, 10))
        story.append(Paragraph(text, st['title']))
        story.append(Paragraph('Cupang National High School &middot; Guidance Office', st['sub']))
    elif tag == 'PART':
        story.append(PageBreak())
        pending_head.append(Paragraph(text, st['part']))
    elif tag == 'H':
        if text == 'Troubleshooting':
            story.append(PageBreak())
        pending_head.append(Paragraph(text, st['h']))
    elif tag == 'S':
        pending_head.append(Paragraph(text, st['s']))
    elif tag == 'P':
        add(Paragraph(text, st['p']))
flush()

def decorate(canvas, doc):
    canvas.saveState()
    w, h = A4
    canvas.setStrokeColor(GREEN); canvas.setLineWidth(0.6)
    canvas.line(20*mm, h - 14*mm, w - 20*mm, h - 14*mm)
    canvas.setFont('Helvetica', 8); canvas.setFillColor(colors.grey)
    canvas.drawString(20*mm, h - 12*mm, 'Cupang NHS Student Concern System')
    canvas.drawRightString(w - 20*mm, h - 12*mm, 'User Manual')
    canvas.drawCentredString(w / 2, 10*mm, f'Page {doc.page}')
    canvas.restoreState()

doc = BaseDocTemplate(out, pagesize=A4, title='Cupang NHS Student Concern System User Manual',
                      author='Cupang National High School', leftMargin=20*mm, rightMargin=20*mm,
                      topMargin=20*mm, bottomMargin=18*mm)
frame = Frame(doc.leftMargin, doc.bottomMargin, doc.width, doc.height, id='f')
doc.addPageTemplates([PageTemplate(id='p', frames=[frame], onPage=decorate)])
doc.build(story)
print('pages written to', out)
