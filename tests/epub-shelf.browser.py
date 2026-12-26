"""Saved local EPUB shelf: persistent, offline, cancel, export, chapter resume, and remove.
Run after build with Chromium and the built docs served on localhost."""
from playwright.sync_api import sync_playwright
from pathlib import Path
import os,zipfile,tempfile,hashlib
MB=1024*1024
with tempfile.TemporaryDirectory() as temp:
 source=Path(temp)/'shelf.epub'
 with zipfile.ZipFile(source,'w') as z:
  z.writestr('mimetype','application/epub+zip')
  z.writestr('META-INF/container.xml','<container><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>')
  z.writestr('book.opf','<package><metadata><title>Saved Test Book</title><creator>Test Author</creator></metadata><manifest><item id="a" href="a.xhtml"/><item id="b" href="b.xhtml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>')
  z.writestr('a.xhtml','<html><body><h1>Chapter One</h1><p>FIRST SAVED SECTION</p></body></html>')
  z.writestr('b.xhtml','<html><body><h1>Chapter Two</h1><p>SECOND SAVED SECTION</p></body></html>')
  block=b'X'*(29*MB)
  for i in range(19):z.writestr(f'assets/{i}.bin',block)
 with source.open("rb") as f:original=hashlib.file_digest(f,"sha256").hexdigest()
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE'),args=['--no-sandbox'])
  for fallback in (False,True):
   context=browser.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,accept_downloads=True)
   page=context.new_page()
   if fallback:page.add_init_script("Object.defineProperty(navigator.storage,'getDirectory',{value:undefined})")
   page.add_init_script("""const orig=Blob.prototype.arrayBuffer;Blob.prototype.arrayBuffer=function(){if(this.size>64*1024*1024)throw Error('Whole archive read');return orig.call(this)}""")
   page.goto(os.environ.get('OFFICE_TEST_URL','http://127.0.0.1:8871/'))
   page.get_by_role('button',name='EPUB reader & converter').click()
   page.get_by_role('heading',name='Saved EPUBs').wait_for()
   page.locator('input[accept=".epub,application/epub+zip"]').set_input_files(str(source))
   page.get_by_role('heading',name='Saved Test Book').wait_for()
   page.get_by_role('button',name='Next section').click()
   page.get_by_text('SECOND SAVED SECTION',exact=True).wait_for()
   # Slow chunk writes just enough to exercise user cancellation and cleanup.
   if not fallback: 
    page.evaluate("()=>{const w=FileSystemWritableFileStream.prototype.write; FileSystemWritableFileStream.prototype.write=async function(...a){await new Promise(r=>setTimeout(r,25));return w.apply(this,a)}}")
    page.get_by_role('button',name='Keep a copy',exact=False).click()
    page.get_by_role('button',name='Cancel',exact=True).click()
    page.get_by_role('button',name='Keep a copy',exact=False).wait_for()
    page.wait_for_function("!Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Keep a copy')).disabled")
    assert page.evaluate("async()=>{const r=await navigator.storage.getDirectory();const d=await r.getDirectoryHandle('fan-guys-epubs');for await(const h of d.values())return false;return true;}")
   page.get_by_role('button',name='Keep a copy',exact=False).click()
   page.get_by_text('Saved for offline reading',exact=True).wait_for(timeout=120000)
   page.get_by_role('button',name='Back to saved books').click()
   assert page.get_by_text('Resume section 2 of 2',exact=True).is_visible()
   page.evaluate('navigator.serviceWorker.ready')
   page.wait_for_function('!!navigator.serviceWorker.controller',timeout=60000)
   context.set_offline(True)
   page.reload()
   page.get_by_role('button',name='EPUB reader & converter').click()
   page.get_by_role('button',name='Saved Test Book',exact=False).click()
   page.get_by_text('SECOND SAVED SECTION',exact=True).wait_for(timeout=120000)
   page.get_by_role('button',name='Previous section').click()
   page.get_by_text('FIRST SAVED SECTION',exact=True).wait_for()
   page.get_by_role('button',name='Back to saved books').click()
   page.get_by_text('Resume section 1 of 2',exact=True).wait_for()
   assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
   page.get_by_role('button',name='Original EPUB',exact=True).click()
   page.get_by_role('heading',name='Your file is ready.').wait_for(timeout=120000)
   with page.expect_download(timeout=120000) as d:page.get_by_role('button',name='Download file').click()
   with open(d.value.path(),'rb') as f:assert hashlib.file_digest(f,'sha256').hexdigest()==original
   page.get_by_role('button',name='Close',exact=True).click()
   page.once('dialog',lambda dialog:dialog.accept())
   page.get_by_role('button',name='Remove copy').click()
   page.get_by_text('No saved books yet.',exact=False).wait_for(timeout=120000)
   with source.open('rb') as f:assert hashlib.file_digest(f,'sha256').hexdigest()==original
   print(f'PASS: {source.stat().st_size/MB:.1f} MiB shelf save, offline resume, byte-identical export, removal; backend {"chunk fallback" if fallback else "OPFS"}')
   context.close()
  browser.close()
