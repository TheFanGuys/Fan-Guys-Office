import {PDFDocument,StandardFonts,rgb} from 'pdf-lib';
import type {EpubBook} from './epub';
export async function ebookPdf(book:EpubBook,size:number,paper:string,progress:(s:string)=>void){
 const pdf=await PDFDocument.create();pdf.setTitle(book.title);pdf.setAuthor(book.author);
 const regular=await pdf.embedFont(StandardFonts.TimesRoman),bold=await pdf.embedFont(StandardFonts.TimesRomanBold);
 const dims:[number,number]=paper==='A4'?[595.28,841.89]:[612,792],margin=50,bodyWidth=dims[0]-margin*2;
 let page=pdf.addPage(dims),y=dims[1]-margin;
 function newPage(){if(pdf.getPageCount()>=1500)throw Error('PDF exceeds 1,500 pages. Try smaller text or use the print option.');page=pdf.addPage(dims);y=dims[1]-margin;}
 function line(text:string,sz:number,font=regular){
  text=text.replace(/\u00ad/g,'').replace(/[\u2011\u2010]/g,'-').replace(/\u00a0/g,' ').replace(/[\t\r\n]/g,' ');
  try{font.encodeText(text);}catch{throw Error('This book contains characters outside the built-in PDF font. Use Print / Save as PDF for full Unicode support.');}
  const parts:string[]=[];for(const w of text.split(/\s+/)){let p='';for(const c of w){if(p&&font.widthOfTextAtSize(p+c,sz)>bodyWidth){parts.push(p);p='';}p+=c;}parts.push(p);}
  let row='';function draw(){if(!row)return;if(y-sz*1.45<margin)newPage();page.drawText(row,{x:margin,y:y-sz,size:sz,font,color:rgb(.08,.08,.08)});y-=sz*1.45;row='';}
  for(const word of parts){const candidate=row?row+' '+word:word;if(row&&font.widthOfTextAtSize(candidate,sz)>bodyWidth)draw();row=row?row+' '+word:word;}draw();y-=sz*.45;
 }
 line(book.title,22,bold);if(book.author)line(book.author,14);
 for(let i=0;i<book.chapters.length;i++){progress('Converting section '+(i+1)+' of '+book.chapters.length+'…');await new Promise(r=>setTimeout(r,0));if(i)newPage();for(const b of book.chapters[i].blocks){if(b.kind==='image'&&b.bytes){
  let im;try{if(b.mime==='image/jpeg')im=await pdf.embedJpg(b.bytes);else if(b.mime==='image/png')im=await pdf.embedPng(b.bytes);else throw Error('Unsupported image format');}catch{throw Error('A book illustration cannot be embedded directly. Use Print / Save as PDF to keep the illustrations.');}
  const scale=Math.min(bodyWidth/im.width,(dims[1]-2*margin-15)/im.height,1);const width=im.width*scale,height=im.height*scale;if(y-height<margin)newPage();page.drawImage(im,{x:(dims[0]-width)/2,y:y-height,width,height});y-=height+12;
 }else if(b.kind==='heading'){if(y<margin+size*5)newPage();line(b.text,size+(b.level===1?6:3),bold);}else if(b.kind==='pre'){for(const l of b.text.split('\n'))line(l,size);}else line(b.text,size);}}
 pdf.getPages().forEach((p,i)=>p.drawText(String(i+1),{x:dims[0]/2-8,y:25,size:9,font:regular,color:rgb(.4,.4,.4)}));return pdf.save();
}
