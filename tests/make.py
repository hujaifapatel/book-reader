import random, zipfile, io, os
from reportlab.platypus import BaseDocTemplate, PageTemplate, Frame, Paragraph, PageBreak
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.pagesizes import A5
from reportlab.lib.enums import TA_JUSTIFY
from PIL import Image, ImageDraw
here=os.path.dirname(os.path.abspath(__file__)); random.seed(4)
W="the river lantern keeper walked along quiet harbour stones while morning light gathered over distant hills and every window held a small patient flame that nobody remembered lighting because memory moved like water under old bridges where travellers once traded stories for bread".split()
def sent():
    s=' '.join(random.choice(W) for _ in range(random.randint(7,19))); return s[0].upper()+s[1:]+'.'
def para(): return ' '.join(sent() for _ in range(random.randint(3,7)))
class D(BaseDocTemplate):
    def afterFlowable(s,f):
        if isinstance(f,Paragraph) and f.style.name=='H':
            k='c%d'%s.seq.nextf('c') if 0 else str(id(f)); s.canv.bookmarkPage(k); s.canv.addOutlineEntry(f.getPlainText(),k,0)
def deco(c,d):
    c.setFont('Times-Roman',8); c.drawCentredString(A5[0]/2,A5[1]-30,'THE LANTERN KEEPER'); c.drawCentredString(A5[0]/2,28,str(d.page))
d=D(here+'/lantern.pdf',pagesize=A5,title='The Lantern Keeper',author='A. Tester'); fr=Frame(60,50,A5[0]-120,A5[1]-100)
d.addPageTemplates(PageTemplate(frames=[fr],onPage=deco)); B=ParagraphStyle('B',fontName='Times-Roman',fontSize=10.5,leading=14,alignment=TA_JUSTIFY,firstLineIndent=14); H=ParagraphStyle('H',fontName='Times-Bold',fontSize=18,leading=24,spaceAfter=14)
st=[]
for c in range(1,9):
    st.append(Paragraph('Chapter %d: The %s'%(c,random.choice(W).title()),H)); st+= [Paragraph(para(),B) for _ in range(14)]
    if c==3: st.append(Paragraph('The zephyrquartz was hidden beneath the third stone.',B))
    st.append(PageBreak())
d.build(st)
im=Image.new('RGB',(600,900),'#2e6f8e'); g=ImageDraw.Draw(im); g.ellipse((150,200,450,500),fill='#f0c24b'); b=io.BytesIO(); im.save(b,'JPEG')
z=zipfile.ZipFile(here+'/island.epub','w'); z.writestr('mimetype','application/epub+zip'); z.writestr('META-INF/container.xml','<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>')
n=6; it=''.join(f'<item id="c{i}" href="text/c{i}.xhtml" media-type="application/xhtml+xml"/>' for i in range(1,n+1)); sp=''.join(f'<itemref idref="c{i}"/>' for i in range(1,n+1))
z.writestr('OEBPS/content.opf',f'<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Island of &amp; Glass</dc:title><dc:creator>Mira Test</dc:creator><meta name="cover" content="cv"/></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="cv" href="img/cover.jpg" media-type="image/jpeg"/><item id="cs" href="s.css" media-type="text/css"/><item id="cp" href="text/cover.xhtml" media-type="application/xhtml+xml"/>{it}</manifest><spine><itemref idref="cp"/>{sp}</spine></package>')
z.writestr('OEBPS/img/cover.jpg',b.getvalue()); z.writestr('OEBPS/s.css','.it{font-style:italic} .ctr, p.foo{text-align:center}')
H='<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:xlink="http://www.w3.org/1999/xlink"><head><title>x</title></head><body>'
z.writestr('OEBPS/text/cover.xhtml',H+'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 900"><image width="600" height="900" xlink:href="../img/cover.jpg"/></svg></body></html>')
for i in range(1,n+1):
    ps=''.join(f'<p>{para()}</p>' for _ in range(22)); x='<script>window.HACK=1</script><img src="x" onerror="window.HACK=2"/>' if i==2 else ''
    z.writestr(f'OEBPS/text/c{i}.xhtml',H+f'<h1 id="top">Part {i}</h1><a id="self"/><p class="ctr"><span class="it">An italic line</span> and a <a href="c5.xhtml#mid">link to part five</a>.</p>{x}{ps}<h2 id="mid">Middle of {i}</h2>{ps}</body></html>')
z.writestr('OEBPS/nav.xhtml',H.replace('<html ','<html xmlns:epub="http://www.idpf.org/2007/ops" ')+'<nav epub:type="toc"><ol>'+''.join(f'<li><a href="text/c{i}.xhtml">Part {i}</a><ol><li><a href="text/c{i}.xhtml#mid">Middle of {i}</a></li></ol></li>' for i in range(1,n+1))+'</ol></nav></body></html>'); z.close()
import textwrap
open(here+'/plain.txt','w',encoding='cp1252').write('\n\n'.join('CHAPTER %s\n\n'%r+'\n\n'.join(textwrap.fill(para()+' Café.',70) for _ in range(25)) for r in ['I','II','III']))
