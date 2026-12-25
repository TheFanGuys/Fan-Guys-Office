import {strFromU8} from 'fflate';
import {openArchive,MB} from './epub-archive';
export type BookBlock={kind:'paragraph'|'heading'|'quote'|'pre'|'image';text:string;level?:number;bytes?:Uint8Array;mime?:string};
export type BookChapter={title:string;blocks:BookBlock[]};
export type EpubBook={title:string;author:string;chapters:BookChapter[]};
export type LazyBook={title:string;author:string;sections:string[];readChapter:(index:number)=>Promise<BookChapter>};
function xml(bytes:Uint8Array|undefined,label:string){if(!bytes)throw Error('Missing '+label+' in EPUB.');const source=strFromU8(bytes);const doc=new DOMParser().parseFromString(source,'application/xml');if(doc.getElementsByTagName('parsererror').length)throw Error('Invalid '+label+' XML.');return doc;}
const tags=(doc:Document|Element,name:string)=>Array.from(doc.getElementsByTagNameNS('*',name));
function path(base:string,href:string){const raw=href.split(/[?#]/)[0];if(!raw||/^[a-z][\w+.-]*:|^\/|^\\/i.test(raw))return '';let decoded:string;try{decoded=decodeURIComponent(raw);}catch{return '';}const parts=base.split('/').slice(0,-1);for(const p of decoded.split('/')){if(!p||p==='.')continue;if(p==='..'){if(!parts.length)return '';parts.pop();}else if(p.includes('\\'))return '';else parts.push(p);}return parts.join('/');}
export async function parseEpub(file:Blob):Promise<LazyBook>{
 const archive=await openArchive(file);
 const mimetype=await archive.get('mimetype');
 if(!mimetype||strFromU8(mimetype).trim()!=='application/epub+zip')throw Error('This is not an EPUB file.');
 if(archive.has('META-INF/encryption.xml')){const d=xml(await archive.get('META-INF/encryption.xml'),'encryption manifest');if(tags(d,'EncryptedData').some(el=>!['http://www.idpf.org/2008/embedding','http://ns.adobe.com/pdf/enc#RC'].includes(tags(el,'EncryptionMethod')[0]?.getAttribute('Algorithm')||'')))throw Error('The contents of this EPUB could not be decoded.');}
 const container=xml(await archive.get('META-INF/container.xml'),'container');
 const root=tags(container,'rootfile')[0]?.getAttribute('full-path');if(!root)throw Error('EPUB package path is missing.');
 const opf=xml(await archive.get(root),'package');const title=tags(opf,'title')[0]?.textContent?.trim()||'Untitled book',author=tags(opf,'creator')[0]?.textContent?.trim()||'';
 const manifest=new Map(tags(opf,'item').map(el=>[el.getAttribute('id'),el]));
 const order=tags(opf,'itemref').filter(ref=>ref.getAttribute('linear')!=='no');if(!order.length||order.length>2000)throw Error('EPUB has no usable reading order or exceeds 2,000 sections.');
 const sections=order.map(ref=>{const item=manifest.get(ref.getAttribute('idref'));if(!item)throw Error('A reading-order item is missing.');const href=path(root,item.getAttribute('href')||'');if(!href||!archive.has(href))throw Error('A reading-order file is missing.');return href;});
 const imageTypes:Record<string,string>={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',gif:'image/gif',webp:'image/webp'};
 const skip=new Set(['script','style','iframe','object','embed','audio','video','svg','math','noscript','form','input','button','link','meta','head']);
 async function readChapter(index:number):Promise<BookChapter>{
 let chars=0,imageBytes=0;
 const href=sections[index];if(!href)throw Error('Section not found.');
 const doc=xml(await archive.get(href),'chapter '+href);const body=tags(doc,'body')[0];if(!body)throw Error('EPUB chapter has no body.');
 const blocks:BookBlock[]=[];let pending='';function flush(kind:BookBlock['kind']='paragraph',level?:number){const text=(kind==='pre'?pending:pending.replace(/\s+/g,' ')).trim();pending='';if(!text)return;chars+=text.length;if(chars>4_000_000)throw Error('Book exceeds the 4 million character conversion limit.');blocks.push({kind,text,level});}
 async function walk(n:Node){if(n.nodeType===3){pending+=n.textContent||'';return;}if(n.nodeType!==1)return;const e=n as Element,k=e.localName.toLowerCase();if(skip.has(k))return;
 if(k==='img'){flush();const src=path(href,e.getAttribute('src')||'');const mime=imageTypes[src.split('.').pop()?.toLowerCase()||''];if(mime&&archive.has(src)){const bytes=await archive.get(src);if(bytes){imageBytes+=bytes.length;if(imageBytes>64*MB)throw Error('Section illustrations exceed 64 MB.');blocks.push({kind:'image',text:e.getAttribute('alt')||'Illustration',bytes,mime});}}else if(e.getAttribute('alt'))blocks.push({kind:'paragraph',text:e.getAttribute('alt')!});return;}
 if(k==='br'){pending+='\n';return;}const h=/^h([1-6])$/.exec(k);if(h){flush();for(const c of Array.from(e.childNodes))await walk(c);flush('heading',+h[1]);return;}
 const boundary=['p','div','section','article','li','blockquote','pre','tr','figure','figcaption','hr','dd','dt'].includes(k);if(boundary)flush();if(k==='li')pending+='• ';for(const c of Array.from(e.childNodes)){await walk(c);if(c.nodeType===1&&['td','th'].includes((c as Element).localName))pending+='  |  ';}if(boundary)flush(k==='blockquote'?'quote':k==='pre'?'pre':'paragraph');}
 await walk(body);flush();return {title:blocks.find(b=>b.kind==='heading')?.text||tags(doc,'title')[0]?.textContent?.trim()||'Section '+(index+1),blocks};
 }
 return {title,author,sections:sections.map((_,i)=>'Section '+(i+1)),readChapter};
}
export function bookText(book:EpubBook){return [book.title,book.author,...book.chapters.map(c=>c.blocks.map(b=>b.kind==='image'?'['+b.text+']':b.text).join('\n\n'))].filter(Boolean).join('\n\n');}
export function bookHtml(book:EpubBook,opts:{size:number;paper:string}){const esc=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));const b64=(bytes:Uint8Array)=>{let s='';for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384));return btoa(s);};
 const html=book.chapters.map((c,i)=>'<section class="chapter">'+c.blocks.map(b=>{if(b.kind==='image'&&b.bytes)return '<figure><img alt="'+esc(b.text)+'" src="data:'+b.mime+';base64,'+b64(b.bytes)+'"></figure>';const tag=b.kind==='heading'?'h'+(b.level||2):b.kind==='quote'?'blockquote':b.kind==='pre'?'pre':'p';return '<'+tag+'>'+esc(b.text)+'</'+tag+'>';}).join('')+'</section>').join('');
 return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'"><title>'+esc(book.title)+'</title><style>@page{size:'+ (opts.paper==='A4'?'A4':'letter')+';margin:18mm}body{font-family:Georgia,serif;font-size:'+opts.size+'pt;line-height:1.5;color:#161616;margin:24px auto;max-width:720px;padding:0 16px;overflow-wrap:anywhere}h1,h2,h3,h4{line-height:1.2;break-after:avoid}img{max-width:100%;max-height:85vh;object-fit:contain}figure{margin:1em 0;text-align:center;break-inside:avoid}pre{white-space:pre-wrap}section+section{break-before:page}p{orphans:3;widows:3}@media print{body{padding:0;margin:0;max-width:none}}</style></head><body><header><h1>'+esc(book.title)+'</h1><p>'+esc(book.author)+'</p></header>'+html+'</body></html>';
}
