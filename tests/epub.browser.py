from playwright.sync_api import sync_playwright
from pathlib import Path
import zipfile,subprocess,os
path='/tmp/office-epub-fixture.epub'
with zipfile.ZipFile(path,'w') as z:
 z.writestr('mimetype','application/epub+zip')
 z.writestr('META-INF/container.xml','<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/book.opf"/></rootfiles></container>')
 z.writestr('OEBPS/book.opf','<package xmlns="http://www.idpf.org/2007/opf" xmlns:dc="http://purl.org/dc/elements/1.1/"><metadata><dc:title>Field Notes</dc:title><dc:creator>Test Author</dc:creator></metadata><manifest><item id="b" href="b.xhtml"/><item id="a" href="a.xhtml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>')
 z.writestr('OEBPS/a.xhtml','<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>First Chapter</h1><p>Selected searchable text. Ελληνικά Русский — café.</p><script>throw Error("Never execute")</script><p>'+('A sentence for pagination. '*150)+'</p></body></html>')
 z.writestr('OEBPS/b.xhtml','<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>Second Chapter</h1><p>The final section marker.</p></body></html>')
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE'),args=['--no-sandbox'])
 context=browser.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,accept_downloads=True)
 page=context.new_page()
 page.on('pageerror',lambda e:print('PAGE ERROR',e))
 page.goto(os.environ.get('OFFICE_TEST_URL','http://127.0.0.1:8871/'))
 page.get_by_role('button',name='EPUB reader & converter').click()
 page.get_by_role('button',name='Choose EPUB').wait_for()
 page.locator('input[accept=".epub,application/epub+zip"]').set_input_files(path)
 page.get_by_role('heading',name='Field Notes').wait_for()
 assert page.locator('.epub-paper').inner_text().startswith('First Chapter')
 assert 'Never execute' not in page.locator('.epub-paper').inner_text()
 page.get_by_role('button',name='Next section').click()
 page.get_by_text('The final section marker.',exact=True).wait_for()
 assert 'The final section marker.' in page.locator('.epub-paper').inner_text()
 assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
 page.screenshot(path='/tmp/office-epub-mobile.png',full_page=True)
 page.get_by_role('button',name='Text',exact=True).click()
 page.get_by_role('heading',name='Your file is ready.').wait_for()
 with page.expect_download() as d:
  page.get_by_role('button',name='Download file').click()
 assert 'The final section marker.' in Path(d.value.path()).read_text()
 page.get_by_role('button',name='Close',exact=True).click()
 page.get_by_role('button',name='Convert to PDF').click()
 page.get_by_role('heading',name='Your PDF is ready.').wait_for(timeout=120000)
 with page.expect_download() as downloaded:
  page.get_by_role('button',name='Download PDF').click()
 assert 'Selected searchable text.' in subprocess.check_output(['pdftotext',downloaded.value.path(),'-']).decode()
 page.get_by_role('button',name='Open in Office').click()
 page.get_by_role('button',name='Export',exact=True).wait_for(timeout=60000)
 # PDF saved in the existing document store, export from IndexedDB directly for verification
 data=page.evaluate('''async()=>{let a=await indexedDB.databases();let n=a.find(x=>x.name.includes('pdf'))||a[0];return await new Promise((res,rej)=>{let r=indexedDB.open(n.name);r.onsuccess=()=>{let db=r.result;let q=db.transaction('documents').objectStore('documents').getAll();q.onsuccess=()=>res(Array.from(q.result.find(d=>d.name.includes('office-epub-fixture')).bytes));q.onerror=rej;};r.onerror=rej;});}''')
 Path('/tmp/office-epub-output.pdf').write_bytes(bytes(data))
 content=subprocess.check_output(['pdftotext','/tmp/office-epub-output.pdf','-']).decode()
 assert 'Selected searchable text.' in content and 'The final section marker.' in content
 assert 'Ελληνικά' in content and 'Русский' in content
 print('PASS: preview, spine order, sanitization, phone layout, TXT download, searchable PDF saved to Office')
 browser.close()
