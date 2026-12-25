"""Test actual 700 MiB local EPUB, not a mocked size; archive is mostly stored illustrations.
Run against built docs with OFFICE_TEST_URL and CHROMIUM_EXECUTABLE configured."""
from playwright.sync_api import sync_playwright
from pathlib import Path
import zipfile,os,struct,tempfile,subprocess
from PIL import Image
from io import BytesIO
MB=1024*1024
with tempfile.TemporaryDirectory() as temp:
 path=Path(temp)/'large.epub'
 im=Image.new('RGB',(32,32),'#c87522'); buf=BytesIO(); im.save(buf,format='PNG')
 with zipfile.ZipFile(path,'w') as z:
  z.writestr('mimetype','application/epub+zip')
  z.writestr('META-INF/container.xml','<container><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>',compress_type=zipfile.ZIP_DEFLATED)
  z.writestr('book.opf','<package><metadata><title>Large Test Book</title><creator>Synthetic Test</creator></metadata><manifest><item id="a" href="a.xhtml"/><item id="b" href="b.xhtml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>',compress_type=zipfile.ZIP_DEFLATED)
  z.writestr('a.xhtml','<html><body><h1>First section</h1><p>BEGIN LARGE BOOK</p><img src="sample.png"/></body></html>',compress_type=zipfile.ZIP_DEFLATED)
  z.writestr('b.xhtml','<html><body><h1>Second section</h1><p>END LARGE BOOK</p></body></html>',compress_type=zipfile.ZIP_DEFLATED)
  z.writestr('sample.png',buf.getvalue())
  # 699 MiB of auxiliary resources, never loaded when reading these two sections.
  block=b'\0'*(29*MB)
  for i in range(24):z.writestr(f'resources/archive-{i}.bin',block)
  z.writestr('resources/last.bin',b'\0'*(3*MB))
 assert 699*MB<path.stat().st_size<=700*MB
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE'),args=['--no-sandbox'])
  context=browser.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,accept_downloads=True)
  page=context.new_page()
  page.add_init_script("""window.maxRead=0;const orig=Blob.prototype.arrayBuffer;Blob.prototype.arrayBuffer=function(){window.maxRead=Math.max(window.maxRead,this.size);if(this.size>64*1024*1024)throw new Error('Whole archive read attempted');return orig.call(this)}""")
  page.goto(os.environ.get('OFFICE_TEST_URL','http://127.0.0.1:8871/'))
  page.get_by_role('button',name='EPUB reader & converter').click()
  page.get_by_role('button',name='Choose EPUB').wait_for()
  page.locator('input[accept=".epub,application/epub+zip"]').set_input_files(str(path),timeout=120000)
  page.get_by_role('heading',name='Large Test Book').wait_for(timeout=120000)
  page.get_by_text('BEGIN LARGE BOOK',exact=True).wait_for()
  page.get_by_role('button',name='Next section').click()
  page.get_by_text('END LARGE BOOK',exact=True).wait_for()
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  page.get_by_label('From section').select_option('2')
  page.get_by_role('button',name='Text',exact=True).click()
  page.get_by_role('heading',name='Your file is ready.').wait_for()
  with page.expect_download() as d:page.get_by_role('button',name='Download file').click()
  result=Path(d.value.path()).read_text()
  assert 'END LARGE BOOK' in result and 'BEGIN LARGE BOOK' not in result
  page.get_by_role('button',name='Close',exact=True).click()
  page.get_by_role('button',name='Convert to PDF').click()
  page.get_by_role('heading',name='Your PDF is ready.').wait_for(timeout=120000)
  page.get_by_role('button',name='Open in Office').click()
  page.get_by_role('button',name='Export',exact=True).wait_for(timeout=60000)
  data=page.evaluate("""async()=>{let a=await indexedDB.databases();let n=a.find(x=>x.name.includes('pdf'))||a[0];return await new Promise((res,rej)=>{let r=indexedDB.open(n.name);r.onsuccess=()=>{let q=r.result.transaction('documents').objectStore('documents').getAll();q.onsuccess=()=>res(Array.from(q.result.find(d=>d.name.includes('large-sections-2-2')).bytes));q.onerror=rej;};r.onerror=rej;});}""")
  pdf=Path(temp)/'range.pdf';pdf.write_bytes(bytes(data))
  content=subprocess.check_output(['pdftotext',str(pdf),'-']).decode()
  assert 'END LARGE BOOK' in content and 'BEGIN LARGE BOOK' not in content
  assert page.evaluate('window.maxRead<32*1024*1024')
  print(f'PASS: {path.stat().st_size/MB:.2f} MiB local EPUB, section preview, image, range TXT/PDF, largest Blob read {page.evaluate("window.maxRead")} bytes')
  browser.close()
