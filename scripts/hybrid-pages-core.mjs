import { canonicalServerRelativeUrl } from '../src/libraries/minijoomla/security/server-relative-url.js';

export const MSE_ID='3a328f0a-99c4-4b28-95ab-fe0847f657a3';
const VERSION_RE=/releases\/(\d+\.\d+\.\d+)\//g;
export function decodeHtmlAttribute(value){return value.replace(/&(#x[\da-f]+|#\d+|quot|amp|lt|gt|apos);/gi,(full,token)=>{const name=token.toLowerCase();if(name==='quot')return'"';if(name==='amp')return'&';if(name==='lt')return'<';if(name==='gt')return'>';if(name==='apos')return"'";const n=name.startsWith('#x')?parseInt(name.slice(2),16): parseInt(name.slice(1),10);return n>0&&n<=0x10ffff?String.fromCodePoint(n):full;});}
const escapeAttr=value=>value.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
function attributeSpans(markup,name){const out=[];const regex=new RegExp(`\\b${name}\\s*=\\s*(["'])([\\s\\S]*?)\\1`,'gi');for(const m of markup.matchAll(regex)){const valueStart=m.index+m[0].indexOf(m[2]);out.push({start:m.index,valueStart,valueEnd:valueStart+m[2].length,raw:m[2]});}return out;}
const parseAttribute=span=>{try{return JSON.parse(decodeHtmlAttribute(span.raw));}catch{return null;}};
const scriptProps=data=>['script','scriptCode'].map(key=>[key,data?.properties?.[key]]).filter(([,value])=>typeof value==='string');
const releaseVersions=value=>[...value.matchAll(new RegExp(VERSION_RE.source,'g'))].map(m=>m[1]);
const normalizeReleases=value=>value.replace(new RegExp(VERSION_RE.source,'g'),'releases/__VERSION__/');

export function inspectHybridCanvas(canvas){const webParts=attributeSpans(canvas,'data-sp-webpartdata').map(span=>({span,data:parseAttribute(span)}));const mseParts=webParts.filter(part=>part.data?.id===MSE_ID);const snippetParts=mseParts.filter(({data})=>scriptProps(data).some(([,text])=>text.includes('data-minijoomla-site')));const releaseRefs=[...new Set(mseParts.flatMap(({data})=>scriptProps(data).flatMap(([,text])=>releaseVersions(text))))];return{webParts,mseParts,snippetParts,releaseRefs};}

// Regiao de um controle do canvas: do <div data-sp-canvascontrol... ate o
// fechamento exato desse div (varredura de profundidade; nunca todo o sufixo).
export function controlRegion(canvas,controlStart){
  const token=/<div[\s>]|<\/div>/g;token.lastIndex=controlStart;
  let depth=0,m;
  while((m=token.exec(canvas))){
    if(m[0]==='</div>'){depth-=1;if(depth===0)return[controlStart,token.lastIndex];}
    else{depth+=1;if(depth===0)throw new Error('Regiao de controle do canvas invalida.');}
  }
  return null;
}

function allowedScope({scope,homeUrl,activeRoute,webUrl}){if(scope!==undefined&&scope!=='header')throw new TypeError('--scope aceita somente header.');const canonical=homeUrl===undefined?undefined:canonicalServerRelativeUrl(homeUrl,webUrl);if(homeUrl!==undefined&&!canonical)throw new TypeError('--home-url inválido ou fora de --web.');return scope===undefined?undefined:{'data-minijoomla-scope':'header','data-minijoomla-home-url':canonical,'data-minijoomla-active-route':activeRoute};}
function scopeScript(script,scopeAttrs){if(!scopeAttrs)return script;const root=/<([a-z][\w:-]*)([^>]*\bdata-minijoomla-site\b[^>]*)>/i.exec(script);if(!root)throw new Error('Raiz data-minijoomla-site ausente.');let attrs=root[2];for(const [name,value]of Object.entries(scopeAttrs)){if(value===undefined)continue;const escaped=escapeAttr(value);const pattern=new RegExp(`(\\s${name}\\s*=\\s*)(?:"[^"]*"|'[^']*'|[^\\s>]+)`,'i');attrs=pattern.test(attrs)?attrs.replace(pattern,(_,lead)=>`${lead}"${escaped}"`):`${attrs} ${name}="${escaped}"`;}return`${script.slice(0,root.index)}<${root[1]}${attrs}>${script.slice(root.index+root[0].length)}`;}

// O esquema de aspas e do proprio material: spans do MSE webpartdata escapam as
// aspas das strings JSON (`\&quot;`); valores como htmlproperties codificam
// entidade pura (`&quot;`). Detectar pelo proprio conteudo processado.
function rawQuoteBytes(raw){
  return raw.includes('\\&quot;')?'\\&quot;':'&quot;';
}
// Substitui por completo o valor de `data-minijoomla-scope`... mantendo o esquema
// de aspas e espacos ao redor de = da ocorrencia original; insere so os ausentes.
function patchScopeAttrsInRaw(raw,scopeAttrs,quoteBytes){
  if(!scopeAttrs)return raw;
  const token='data-minijoomla-site';
  let offset=0;
  for(;;){
    const site=raw.slice(offset).search(new RegExp(`\\b${token}\\b`));
    if(site<0)break;
    const rootStart=offset+site;
    const rawClose=raw.indexOf('>',rootStart),entityClose=raw.indexOf('&gt;',rootStart);
    const close=rawClose>=0&&entityClose>=0?Math.min(rawClose,entityClose):Math.max(rawClose,entityClose);
    if(close<0)break;
    const rootRaw=raw.slice(rootStart,close);
    let nextRootRaw=rootRaw;
    for(const[name,value]of Object.entries(scopeAttrs)){
      if(value===undefined)continue;
      const valueBytes=escapeAttr(value);
      const existing=new RegExp(`(\\s${name}\\s*=\\s*)(?:"[^"]*"|'[^']*'|\\\\&quot;[\\s\\S]*?\\\\&quot;|&quot;[\\s\\S]*?&quot;|[^\\s>]+)`,'i');
      if(existing.test(nextRootRaw))nextRootRaw=nextRootRaw.replace(existing,(_,lead)=>`${lead}${quoteBytes}${valueBytes}${quoteBytes}`);
      else nextRootRaw=`${nextRootRaw} ${name}=${quoteBytes}${valueBytes}${quoteBytes}`;
    }
    if(nextRootRaw!==rootRaw)raw=raw.slice(0,rootStart)+nextRootRaw+raw.slice(close);
    offset=rootStart+nextRootRaw.length;
  }
  return raw;
}
function patchRawSpan(raw,{oldVersion,version,scopeAttrs,quoteBytesForced}){
  let next=raw.split(`releases/${oldVersion}/`).join(`releases/${version}/`);
  if(scopeAttrs)next=patchScopeAttrsInRaw(next,scopeAttrs,quoteBytesForced??rawQuoteBytes(next));
  return next;
}
export function updateHybridCanvas(canvas,{oldVersion,version,scope,homeUrl,activeRoute,webUrl='/'}={}){
 if(typeof canvas!=='string')throw new TypeError('CanvasContent1 inválido.');if(!/^\d+\.\d+\.\d+$/.test(oldVersion??'')||!/^\d+\.\d+\.\d+$/.test(version??''))throw new TypeError('Versão de release inválida.');
 const scopeAttrs=allowedScope({scope,homeUrl,activeRoute,webUrl});
 const info=inspectHybridCanvas(canvas);
 // B.3: exatamente um MSE no canvas inteiro, e exatamente um com snippet.
 if(info.mseParts.length!==1)throw new Error(`Esperado exatamente um web part MSE no canvas; encontrados ${info.mseParts.length}.`);
 if(info.snippetParts.length!==1)throw new Error(`Esperado exatamente um web part MSE com snippet MiniJoomla; encontrados ${info.snippetParts.length}.`);
 const target=info.snippetParts[0],props=scriptProps(target.data);
 if(props.length!==2||normalizeReleases(props[0][1])!==normalizeReleases(props[1][1]))throw new Error('As propriedades script/scriptCode são ausentes ou divergentes.');
 const versions=[...new Set(props.flatMap(([,value])=>releaseVersions(value)))];if(versions.length!==1||versions[0]!==oldVersion)throw new Error('script/scriptCode devem concordar com exatamente uma release antiga.');
 // B.2: o limite do controle MSE e calculado por profundidade real, a partir
 // do <div data-sp-canvascontrol que envolve o web part MSE.
 const ccAttr=canvas.lastIndexOf('data-sp-canvascontrol',target.span.start);
 const controlStart=ccAttr>=0?canvas.lastIndexOf('<div',ccAttr):canvas.lastIndexOf('<div',target.span.start);
 if(controlStart<0)throw new Error('Limite do controle MSE não encontrado.');
 const region=controlRegion(canvas,controlStart);
 if(!region)throw new Error('Limite do controle MSE não encontrado.');
 const[controlStart2,controlEnd]=region;
 const inner=canvas.slice(controlStart2,controlEnd);
 // B.2 fail-closed: a release antiga so pode existir dentro do controle MSE.
 const outside=canvas.slice(0,controlStart2)+canvas.slice(controlEnd);
 const outsideOld=(outside.split(`releases/${oldVersion}/`).length-1);
 if(outsideOld>0)throw new Error(`Referências à release ${oldVersion} fora do controle MSE (${outsideOld}); recusando para preservar web parts nativas.`);
 // Resultado esperado em objetos decodificados (readback semantico do MSE).
 const nextData=JSON.parse(JSON.stringify(target.data));
 for(const[key,value]of props)nextData.properties[key]=scopeScript(value.replaceAll(`releases/${oldVersion}/`,`releases/${version}/`),scopeAttrs);
 for(const collection of Object.keys(nextData.serverProcessedContent??{})){const values=nextData.serverProcessedContent[collection];if(!values||typeof values!=='object')continue;for(const[key,value]of Object.entries(values)){if(typeof value!=='string')continue;const changed=value.replaceAll(`releases/${oldVersion}/`,`releases/${version}/`);values[key]=scopeAttrs&&changed.includes('data-minijoomla-site')?scopeScript(changed,scopeAttrs):changed;}}
 // Patch cirurgico: so os spans DENTRO do controle MSE.
 const localSpan={...target.span,valueStart:target.span.valueStart-controlStart2,valueEnd:target.span.valueEnd-controlStart2};
 let updatedInner=inner.slice(0,localSpan.valueStart)+patchRawSpan(inner.slice(localSpan.valueStart,localSpan.valueEnd),{oldVersion,version,scopeAttrs})+inner.slice(localSpan.valueEnd);
 // Somente os data-sp-htmlproperties que pertencem AO controle MSE: com valor
 // JSON ou com filhos HTML (data-sp-prop-name/data-sp-searchableplaintext).
 const htmlProps=attributeSpans(updatedInner,'data-sp-htmlproperties');
 for(let i=htmlProps.length-1;i>=0;i--){
   const span=htmlProps[i];
   // Filhos HTML: a div htmlproperties com valor vazio mais elementos filhos
   // dentro do controle; correspondencia por <div ...> ... </div>.
   const elemStart=updatedInner.indexOf('>',span.valueStart)+1;
   const elemEnd=(()=>{let depth=1,at=elemStart;while(depth>0){const open=updatedInner.indexOf('<div',at);const close=updatedInner.indexOf('</div>',at);if(close<0)throw new Error('data-sp-htmlproperties sem fechamento.');if(open>=0&&open<close){depth++;at=open+4;}else{depth--;at=close+6;}}return at;})();
   const children=updatedInner.slice(elemStart,elemEnd-6);
   const rawValue=span.raw;
   let patchedRaw=null,patchedChildren=null;
   // Valor do atributo htmlproperties = string JSON: as aspas inseridas seguem o
   // escape JSON + entidade (`\&quot;`), como dentro do span do MSE webpartdata.
   // Filhos HTML (elementos)` usam a entidade pura (`&quot;`).
   if(rawValue.trim()!=='')patchedRaw=patchRawSpan(rawValue,{oldVersion,version,scopeAttrs,quoteBytesForced:'\\&quot;'});
   if(children.trim()!=='')patchedChildren=patchScopeAttrsInRaw(children.replaceAll(`releases/${oldVersion}/`,`releases/${version}/`),scopeAttrs,rawQuoteBytes(children));
   if(patchedRaw!==null&&patchedRaw!==rawValue)updatedInner=updatedInner.slice(0,span.valueStart)+patchedRaw+updatedInner.slice(span.valueEnd);
   const elemStartAfter=updatedInner.indexOf('>',span.valueStart)+1;
   if(patchedChildren!==null&&patchedChildren!==children)updatedInner=updatedInner.slice(0,elemStartAfter)+patchedChildren+updatedInner.slice(elemStartAfter+children.length);
 }
 const nextCanvas=canvas.slice(0,controlStart2)+updatedInner+canvas.slice(controlEnd);
 // Readback completo: JSON valido, um MSE, release unica, bytes fora intactos.
 const finalInfo=inspectHybridCanvas(nextCanvas);
 if(finalInfo.mseParts.length!==1||finalInfo.snippetParts.length!==1)throw new Error('MSE final não passou readback local.');
 if(finalInfo.releaseRefs.length!==1||finalInfo.releaseRefs[0]!==version)throw new Error('MSE final não passou readback local.');
 const finalProps=scriptProps(finalInfo.snippetParts[0].data);
 if(finalProps.length!==2||normalizeReleases(finalProps[0][1])!==normalizeReleases(finalProps[1][1]))throw new Error('script/scriptCode divergentes após parse final.');
 if(JSON.stringify(finalInfo.snippetParts[0].data)!==JSON.stringify(nextData))throw new Error('Propriedades MSE divergem do patch autorizado.');
 const nextRegion=controlRegion(nextCanvas,controlStart2);
 if(!nextRegion||nextRegion[0]!==controlStart2)throw new Error('Controle MSE deslocado após o patch.');
 if(nextCanvas.slice(0,controlStart2)+nextCanvas.slice(nextRegion[1])!==canvas.slice(0,controlStart2)+canvas.slice(controlEnd))throw new Error('Bytes fora do controle MSE alterados.');
 return{canvas:nextCanvas,oldVersion,version,changed:nextCanvas!==canvas};
}
export function classifyHybridPage({webParts=[],script=''}={}){if(webParts.length>1)return'híbrida';if(/data-minijoomla-admin-root/.test(script))return'painel';return'público';}
export async function updateHybridPagesWithTransport(transport,{version,pages,scope,homeUrl,activeRoute,webUrl='/',dryRun=false}={}){if(!transport||typeof transport.readRelease!=='function'||typeof transport.listPages!=='function'||typeof transport.readPage!=='function')throw new TypeError('Transporte de páginas híbridas incompleto.');if(!/^\d+\.\d+\.\d+$/.test(version??'')||!Array.isArray(pages)||!pages.length)throw new TypeError('Versão e páginas obrigatórias.');const release=await transport.readRelease(version);if(!release?.exists||release.verified!==true)throw new Error(`Release ${version} ausente ou sem readback SHA-256 aprovado.`);const rows=await transport.listPages();const selected=pages.map(name=>{const matches=rows.filter(row=>row.name===name);if(matches.length!==1)throw new Error(`Página ${name}: item não localizado de forma única.`);const row=matches[0],info=transport.inspectCanvas?transport.inspectCanvas(row.canvas):inspectHybridCanvas(row.canvas);if((info.mseCount??info.mseParts?.length)!==1||(info.snippetCount??info.snippetParts?.length)!==1)throw new Error(`${name}: esperado exatamente um web part MSE com snippet MiniJoomla.`);return{...row,oldVersion:info.release??info.releaseRefs?.[0]??row.release};});for(const row of selected){const current=await transport.readPage(row);if(!current?.etag)throw new Error(`${row.name}: ETag ausente.`);if(!row.oldVersion)throw new Error(`${row.name}: release antiga ausente.`);const updated=updateHybridCanvas(current.canvas,{oldVersion:row.oldVersion,version,scope,homeUrl,activeRoute,webUrl}).canvas;if(dryRun){await transport.reportDiff?.(row.name,current.canvas,updated,current.etag);continue;}await transport.saveRollback?.(row.name,current.canvas);await transport.writePage(row,updated,current.etag);await transport.publishPage?.(row);const readback=await transport.readPage(row);if(readback.canvas!==updated)throw new Error(`${row.name}: readback do CanvasContent1 divergente.`);}return{updated:dryRun?0:selected.length,dryRun,pages:selected.map(row=>row.name)};}