import {PDFDocument,rgb} from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import type {LazyBook} from './epub';
export async function ebookPdf(book:LazyBook,size:number,paper:string,progress:(s:string)=>void,start=0,end=book.sections.length,signal?:AbortSignal){
 const check=()=>{if(signal?.aborted)throw new DOMException('Conversion cancelled','AbortError');};
 const yieldUI=async()=>{await new Promise(r=>setTimeout(r,0));check();};
 progress('Loading PDF fonts…');await yieldUI();
 const pdf=await PDFDocument.create();pdf.setTitle(book.title);pdf.setAuthor(book.author);
 pdf.registerFontkit(fontkit);
 const font=async(name:string)=>{const r=await fetch(new URL('vendor/fonts/'+name,document.baseURI),{signal});if(!r.ok)throw Error('PDF fonts unavailable. Reopen the app while online to finish caching.');return pdf.embedFont(await r.arrayBuffer(),{subset:true});};
 const regular=await font('DejaVuSans.ttf'),bold=await font('DejaVuSans-Bold.ttf');
 const sets=new Map([[regular,new Set(regular.getCharacterSet())],[bold,new Set(bold.getCharacterSet())]]);
 const dims:[number,number]=paper==='A4'?[595.28,841.89]:[612,792],margin=50,bodyWidth=dims[0]-margin*2;
 let imageBytes=0, chars=0;
 let page=pdf.addPage(dims),y=dims[1]-margin;
 function newPage(){if(pdf.getPageCount()>=1500)throw Error('PDF exceeds 1,500 pages. Choose a smaller section range.');page=pdf.addPage(dims);y=dims[1]-margin;}
 function line(text:string,sz:number,font=regular){
  text=text.replace(/\u00ad/g,'').replace(/[\u2011\u2010]/g,'-').replace(/\u00a0/g,' ').replace(/[\t\r\n]/g,' ');
  if([...text].some(c=>!sets.get(font)!.has(c.codePointAt(0)!)))throw Error('This section contains characters outside the PDF font. Use HTML export and your browser’s Print / Save as PDF to preserve them.');
  const parts:string[]=[];for(const w of text.split(/\s+/)){if(font.widthOfTextAtSize(w,sz)<=bodyWidth){parts.push(w);continue;}let p='';for(const c of w){if(p&&font.widthOfTextAtSize(p+c,sz)>bodyWidth){parts.push(p);p='';}p+=c;}parts.push(p);}
  let row='';function draw(){if(!row)return;if(y-sz*1.45<margin)newPage();page.drawText(row,{x:margin,y:y-sz,size:sz,font,color:rgb(.08,.08,.08)});y-=sz*1.45;row='';}
  for(const word of parts){const candidate=row?row+' '+word:word;if(row&&font.widthOfTextAtSize(candidate,sz)>bodyWidth)draw();row=row?row+' '+word:word;}draw();y-=sz*.45;
 }
 line(book.title,22,bold);if(book.author)line(book.author,14);
 for(let i=start;i<end;i++){progress('Converting section '+(i+1)+' of '+end+'…');await yieldUI();const chapter=await book.readChapter(i);if(i>start)newPage();let block=0;for(const b of chapter.blocks){if(++block%20===0)await yieldUI();chars+=b.text.length;if(chars>4_000_000)throw Error('Choose a smaller section range for PDF conversion.');if(b.kind==='image'&&b.bytes){
  let im;try{
    // Decode locally and downsample oversized illustrations to a useful print resolution.
    const data=new Blob([new Uint8Array(b.bytes)],{type:b.mime});
    const url=URL.createObjectURL(data);
    try{const image=new Image();image.src=url;await image.decode();check();const factor=Math.min(1,1600/Math.max(image.naturalWidth,image.naturalHeight));const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.naturalWidth*factor));canvas.height=Math.max(1,Math.round(image.naturalHeight*factor));const ctx=canvas.getContext('2d');if(!ctx)throw Error('Image canvas unavailable');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);const compressed=await new Promise<Blob|null>(r=>canvas.toBlob(r,'image/jpeg',.78));canvas.width=canvas.height=1;if(!compressed)throw Error('Image compression failed');imageBytes+=compressed.size;if(imageBytes>64*1024*1024)throw Error('The output is too large. Choose a smaller section range.');im=await pdf.embedJpg(await compressed.arrayBuffer());}finally{URL.revokeObjectURL(url);}
  }catch(e){if(signal?.aborted)check();throw Error('Section '+(i+1)+': '+((e as Error).message||'Unable to convert illustration')+'. Try a smaller range or export HTML.');}
  const scale=Math.min(bodyWidth/im.width,(dims[1]-2*margin-15)/im.height,1);const width=im.width*scale,height=im.height*scale;if(y-height<margin)newPage();page.drawImage(im,{x:(dims[0]-width)/2,y:y-height,width,height});y-=height+12;
 }else if(b.kind==='heading'){if(y<margin+size*5)newPage();line(b.text,size+(b.level===1?6:3),bold);}else if(b.kind==='pre'){for(const l of b.text.split('\n'))line(l,size);}else line(b.text,size);}}
 progress('Finalizing PDF…');await yieldUI();
 pdf.getPages().forEach((p,i)=>p.drawText(String(i+1),{x:dims[0]/2-8,y:25,size:9,font:regular,color:rgb(.4,.4,.4)}));const result=await pdf.save();check();return result;
}
