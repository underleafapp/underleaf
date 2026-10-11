import { it, expect, vi } from 'vitest'
import { readFileSync, writeFileSync } from 'node:fs'
vi.mock('@platejs/math', async()=>{const {createSlatePlugin}=await import('platejs'); const stub=(key:string)=>createSlatePlugin({key,node:{isElement:true,isVoid:true,isInline:key==='inline_equation'}}); return {BaseEquationPlugin:stub('equation'),BaseInlineEquationPlugin:stub('inline_equation'),MathRules:{markdown:()=>[]},insertEquation:vi.fn(),insertInlineEquation:vi.fn(),getEquationHtml:()=>''}})
vi.mock('mammoth',async(importOriginal)=>{const actual=await importOriginal<any>();const convertToHtml=(input:any,opts:any)=>actual.convertToHtml(input.arrayBuffer?{buffer:Buffer.from(input.arrayBuffer)}:input,opts);return {...actual,convertToHtml,default:{...(actual.default??actual),convertToHtml}}})
import { htmlToPlateValue, wrapHtmlDocument } from '@/editor/export/html'
import { docxToPlateValue, plateToDocxBlob } from '@/editor/export/docx'
import JSZip from 'jszip'
function arrayBuffer(blob:Blob):Promise<ArrayBuffer>{return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result as ArrayBuffer);reader.onerror=reject;reader.readAsArrayBuffer(blob)})}
const dir='docs/editor-browser-audit/round-3/evidence/'
it('records real codec output for the browser fixture',async()=>{
 const doc=JSON.parse(readFileSync(dir+'fixture.json','utf8'))
 const body=readFileSync(dir+'main-body.html','utf8')
 writeFileSync(dir+'main.html',wrapHtmlDocument(body,{title:doc.title}))
 const imported=htmlToPlateValue(body)
 writeFileSync(dir+'html-import.json',JSON.stringify(imported,null,2))
 const blob=await plateToDocxBlob(doc.content,{title:doc.title})
 const bytes=await arrayBuffer(blob);writeFileSync(dir+'main.docx',Buffer.from(bytes))
 const zip=await JSZip.loadAsync(bytes);writeFileSync(dir+'word-document.xml',await zip.file('word/document.xml')!.async('string'))
 writeFileSync(dir+'word-import.json',JSON.stringify(await docxToPlateValue(bytes),null,2))
 expect(imported.length).toBeGreaterThan(0);expect(blob.size).toBeGreaterThan(0)
})
import { plateToTypst } from '@/editor/export/typst/serialize-document'
it('records nested and Word codec output',async()=>{
 const doc=JSON.parse(readFileSync(dir+'extras.json','utf8'))
 const output=plateToTypst(doc.content,{publishing:doc.publishing})
 const body=readFileSync(dir+'extras-body.html','utf8')
 writeFileSync(dir+'extras.html',wrapHtmlDocument(body,{title:doc.title,fontFamily:doc.publishing.fontFamily}))
 writeFileSync(dir+'extras-codec.typ',output.source);writeFileSync(dir+'extras-diagnostics.json',JSON.stringify(output.diagnostics,null,2))
 const blob=await plateToDocxBlob(doc.content,{title:doc.title,fontFamily:doc.publishing.fontFamily})
 const bytes=await arrayBuffer(blob);writeFileSync(dir+'extras.docx',Buffer.from(bytes))
 const zip=await JSZip.loadAsync(bytes)
 writeFileSync(dir+'extras-word.xml',await zip.file('word/document.xml')!.async('string'))
 writeFileSync(dir+'extras-word-import.json',JSON.stringify(await docxToPlateValue(bytes),null,2))
 expect(blob.size).toBeGreaterThan(0)
})
import { compileWithRealTypst } from '@/test/typst-wasm-server'
import { readHtmlNodeMetadata } from '@/editor/export/html-node-metadata'
import { htmlToPlateClipboardValue } from '@/editor/export/html'
import { CONTENT_SCHEMA } from '@/editor/document/schema'
it('records validation of the nested HTML clipboard fixture',()=>{
 const html=readFileSync(dir+'extras-body.html','utf8')
 const outcomes:Record<string,unknown>={}
 for(const [name,decode] of Object.entries({metadata:()=>readHtmlNodeMetadata(html),clipboard:()=>htmlToPlateClipboardValue(html,['r3-paste-target']),parsed:()=>htmlToPlateValue(html)})) {
  try {const value=decode();const result=CONTENT_SCHEMA.safeParse(value);outcomes[name]={value,issues:result.success?[]:result.error.issues}}
  catch(error) {outcomes[name]={error:String(error)}}
 }
 writeFileSync(dir+'clipboard-codec-proof.json',JSON.stringify(outcomes,null,2))
 expect(html).toContain('data-underleaf-node')
})
it('records PDF geometry of chart, line height, and internal links',async()=>{
 const doc=JSON.parse(readFileSync(dir+'extras.json','utf8'))
 const chart=doc.content.find((n:any)=>n.type==='barchart')
 for(const [name,value,publishing] of [
  ['a5-chart',[chart],{paperSize:'a5'}],
  ['line-height',[{id:'line-one',type:'p',lineHeight:1,children:[{text:'First baseline\nSecond baseline\nThird baseline'}]},{id:'line-two',type:'p',lineHeight:2,children:[{text:'Fourth baseline\nFifth baseline\nSixth baseline'}]}],{}],
  ['internal-link',doc.content.filter((n:any)=>n.id==='x3-21'||n.id==='x3-23'),{}],
 ] as any[]){
  const output=plateToTypst(value,{publishing});const outcome=await compileWithRealTypst(output.source)
  writeFileSync(dir+name+'.typ',output.source);writeFileSync(dir+name+'-compile.json',JSON.stringify(outcome.diagnostics,null,2))
  if(!outcome.pdf)continue
  writeFileSync(dir+name+'.pdf',outcome.pdf)
  const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs')
  const pdf=await getDocument({data:new Uint8Array(outcome.pdf),useSystemFonts:true,disableFontFace:true}).promise
  const pages=[];for(let i=1;i<=pdf.numPages;i++){const page=await pdf.getPage(i);const tc=await page.getTextContent();pages.push({view:page.view,items:tc.items,annotations:await page.getAnnotations()})}
  writeFileSync(dir+name+'-geometry.json',JSON.stringify(pages,null,2));await pdf.destroy()
 }
})
