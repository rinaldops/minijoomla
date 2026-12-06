import { canonicalServerRelativeUrl } from '../src/libraries/minijoomla/security/server-relative-url.js';

export const MSE_ID='3a328f0a-99c4-4b28-95ab-fe0847f657a3';
const VERSION_RE=/releases\/(\d+\.\d+\.\d+)\//g;
export function decodeHtmlAttribute(value){return value.replace(/&(#x[\da-f]+|#\d+|quot|amp|lt|gt|apos);/gi,(full,token)=>{const name=token.toLowerCase();if(name==='quot')return'"';if(name==='amp')return'&';if(name==='lt')return'<';if(name==='gt')return'>';if(name==='apos')return"'";const n=name.startsWith('#x')?parseInt(name.slice(2),16): parseInt(name.slice(1),10);return n>0&&n<=0x10ffff?String.fromCodePoint(n):full;});}
const escapeAttr=value=>value.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
// Codifica JSON-texto no esquema de entidades do canvas, na ordem real do
// SharePoint: `&` primeiro (as entidades injetadas não são re-escapadas),
// depois as delimitadoras e o dois-pontos. Duas-pontos viram `&#58;` somente
// quando o esquema do span original usa a entidade; `:` cru permanece cru.
// As aspas NÃO recebem barra: `JSON.stringify` já escapou as internas (`\"`),
// e a codificação HTML as converte em `\&quot;` naturalmente.
export const encodeHtmlEntities=(jsonText,colonEntity)=>jsonText.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll(':',colonEntity?'&#58;':':');
// Esquema de entidades detectado do próprio span bruto: `&#58;` presente
// significa dois-pontos em entidade; `:` cru permanece cru.
const rawSchemeBytes=raw=>({colonEntity:raw.includes('&#58;')});

function attributeSpans(markup,name){const out=[];const regex=new RegExp(`\\b${name}\\s*=\\s*(["'])([\\s\\S]*?)\\1`,'gi');for(const m of markup.matchAll(regex)){const valueStart=m.index+m[0].indexOf(m[2]);out.push({start:m.index,valueStart,valueEnd:valueStart+m[2].length,raw:m[2]});}return out;}
const parseAttribute=span=>{try{return JSON.parse(decodeHtmlAttribute(span.raw));}catch{return null;}};
const scriptProps=data=>['script','scriptCode'].map(key=>[key,data?.properties?.[key]]).filter(([,value])=>typeof value==='string');
const releaseVersions=value=>[...value.matchAll(new RegExp(VERSION_RE.source,'g'))].map(m=>m[1]);
const normalizeReleases=value=>value.replace(new RegExp(VERSION_RE.source,'g'),'releases/__VERSION__/');

export function inspectHybridCanvas(canvas){const webParts=attributeSpans(canvas,'data-sp-webpartdata').map(span=>({span,data:parseAttribute(span)}));const mseParts=webParts.filter(part=>part.data?.id===MSE_ID);const snippetParts=mseParts.filter(({data})=>scriptProps(data).some(([,text])=>text.includes('data-minijoomla-site')));const releaseRefs=[...new Set(mseParts.flatMap(({data})=>scriptProps(data).flatMap(([,text])=>releaseVersions(text))))];return{webParts,mseParts,snippetParts,releaseRefs};}
export function controlDataSpans(canvas){return attributeSpans(canvas,'data-sp-controldata').map((span)=>({span,data:parseAttribute(span)})).filter(({data})=>data);}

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

const SCOPE_RE=/data-minijoomla-scope\s*=\s*"([^"]*)"/;
function allowedScope({scope,homeUrl,activeRoute,webUrl}){if(scope!==undefined&&scope!=='header'&&scope!=='footer')throw new TypeError('--scope aceita somente header ou footer.');const canonical=homeUrl===undefined?undefined:canonicalServerRelativeUrl(homeUrl,webUrl);if(homeUrl!==undefined&&!canonical)throw new TypeError('--home-url inválido ou fora de --web.');return scope===undefined?undefined:{'data-minijoomla-scope':scope,'data-minijoomla-home-url':canonical,'data-minijoomla-active-route':activeRoute};}
// Escopo corrente do snippet de um MSE MiniJoomla (null quando ausente).
export function snippetScopeOf(data){for(const[,text]of scriptProps(data)){const match=SCOPE_RE.exec(text);if(match)return match[1];}return null;}
function scopeScript(script,scopeAttrs){if(!scopeAttrs)return script;const root=/<([a-z][\w:-]*)([^>]*\bdata-minijoomla-site\b[^>]*)>/i.exec(script);if(!root)throw new Error('Raiz data-minijoomla-site ausente.');let attrs=root[2];for(const [name,value]of Object.entries(scopeAttrs)){if(value===undefined)continue;const escaped=escapeAttr(value);const pattern=new RegExp(`(\\s${name}\\s*=\\s*)(?:"[^"]*"|'[^']*'|[^\\s>]+)`,'i');attrs=pattern.test(attrs)?attrs.replace(pattern,(_,lead)=>`${lead}"${escaped}"`):`${attrs} ${name}="${escaped}"`;}return`${script.slice(0,root.index)}<${root[1]}${attrs}>${script.slice(root.index+root[0].length)}`;}

// Aspas de atributo injetadas em spans JSON (webpartdata/htmlproperties com
// valor JSON): as aspas residem DENTRO de valores de string JSON e, após o
// `JSON.stringify`, saem como `\"` + entidade HTML (`\&quot;`) — o mesmo
// esquema que o SharePoint grava para as aspas internas do snippet.
const JSON_QUOTE_BYTES='\\&quot;';
// O esquema de aspas do conteudo HTML puro (filhos data-sp-prop-name) e o do
// proprio material: entidade pura `&quot;` (o HTML ali nao e string JSON).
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
function patchRawSpan(raw,{oldVersion,version,scopeAttrs}){
  let next=raw.split(`releases/${oldVersion}/`).join(`releases/${version}/`);
  // Spans com valor JSON: as aspas injetadas/substituídas ficam dentro de
  // strings JSON e usam o esquema escapado (`\&quot;`) do próprio SharePoint.
  if(scopeAttrs)next=patchScopeAttrsInRaw(next,scopeAttrs,JSON_QUOTE_BYTES);
  return next;
}
export function updateHybridCanvas(canvas,{oldVersion,version,scope,homeUrl,activeRoute,webUrl='/',footerInstance}={}){
 if(typeof canvas!=='string')throw new TypeError('CanvasContent1 inválido.');if(!/^\d+\.\d+\.\d+$/.test(oldVersion??'')||!/^\d+\.\d+\.\d+$/.test(version??''))throw new TypeError('Versão de release inválida.');
 if(footerInstance!==undefined&&(typeof footerInstance!=='string'||!footerInstance.trim()))throw new TypeError('--footer-instance requer o id do controle MSE.');
 const scopeAttrs=allowedScope({scope,homeUrl,activeRoute,webUrl});
 const info=inspectHybridCanvas(canvas);
 // Até dois MSE MiniJoomla: um escopo header e um footer; terceiro MSE
 // MiniJoomla, escopos repetidos ou mais de um sem escopo são ambíguos.
 // Um escopo que não é header nem footer (ex.: full já gravado) equivale a
 // sem escopo: é substituível por --scope, como a 0.17.20 fazia.
 if(info.snippetParts.length>2)throw new Error(`Máximo de dois web parts MSE com snippet MiniJoomla; encontrados ${info.snippetParts.length}.`);
 const rawScopes=info.snippetParts.map(({data})=>snippetScopeOf(data));
 const scopes=rawScopes.map((value)=>value==='header'||value==='footer'?value:null);
 const scoped=scopes.filter(Boolean);
 if(new Set(scoped).size!==scoped.length)throw new Error('Escopos repetidos entre os MSE MiniJoomla; recusando.');
 if(scopes.filter((value)=>value===null).length>1)throw new Error('Mais de um MSE MiniJoomla sem data-minijoomla-scope; recusando.');
 // --scope aplica-se a exatamente um alvo: o snippet sem escopo, ou o que já
 // tem esse escopo (atualização). Alvo ausente ou ambíguo recusa.
 let scopeTarget=null;
 if(scope!==undefined){
   const unscoped=scopes.map((value,index)=>value===null?index:-1).filter((index)=>index>=0);
   const same=scopes.map((value,index)=>value===scope?index:-1).filter((index)=>index>=0);
   if(same.length>1||(same.length&&unscoped.length))throw new Error(`Alvo ambíguo para --scope ${scope}; recusando.`);
   scopeTarget=same[0]??unscoped[0]??null;
   if(scopeTarget===null)throw new Error(`Nenhum MSE MiniJoomla recebe --scope ${scope}.`);
 }
 // Cada snippet valida o próprio script/scriptCode e concorda com uma release antiga única.
 if(!info.snippetParts.length)throw new Error('Nenhum web part MSE com snippet MiniJoomla no canvas.');
 const perProps=info.snippetParts.map((part)=>scriptProps(part.data));
 perProps.forEach((props)=>{if(props.length!==2||normalizeReleases(props[0][1])!==normalizeReleases(props[1][1]))throw new Error('As propriedades script/scriptCode são ausentes ou divergentes.');});
 const versions=[...new Set(perProps.flatMap((props)=>props.flatMap(([,value])=>releaseVersions(value))))];
 if(versions.length!==1||versions[0]!==oldVersion)throw new Error('script/scriptCode devem concordar com exatamente uma release antiga.');
 // Regioes dos controles MSE (varredura de profundidade real).
 const controlRegionOf=(part)=>{
   const ccAttr=canvas.lastIndexOf('data-sp-canvascontrol',part.span.start);
   const controlStart=ccAttr>=0?canvas.lastIndexOf('<div',ccAttr):canvas.lastIndexOf('<div',part.span.start);
   if(controlStart<0)return null;
   const region=controlRegion(canvas,controlStart);
   return region?{controlStart,end:region[1]}:null;
 };
 const targets=info.snippetParts.map((part)=>({part,region:controlRegionOf(part)}));
 if(targets.some(({region})=>!region))throw new Error('Limite do controle MSE não encontrado.');
 // Controle alvo do --footer-instance: região isolada e verificada antes de
 // qualquer patch; é MSE puro, ainda sem snippet MiniJoomla.
 let footerRegion=null;
 if(footerInstance!==undefined){
   const matches=controlDataSpans(canvas).filter(({data})=>data.id===footerInstance);
   if(matches.length!==1)throw new Error(`Controle com data-sp-controldata id ${footerInstance}: não localizado de forma única.`);
   const ccAttr=canvas.lastIndexOf('data-sp-canvascontrol',matches[0].span.start);
   const controlStart=ccAttr>=0?canvas.lastIndexOf('<div',ccAttr):null;
   if(controlStart===null)throw new Error('Limite do controle do rodapé não encontrado.');
   const region=controlRegion(canvas,controlStart);
   if(!region)throw new Error('Limite do controle do rodapé não encontrado.');
   footerRegion={controlStart,end:region[1]};
   const inner=canvas.slice(footerRegion.controlStart,footerRegion.end);
   const innerInfo=inspectHybridCanvas(inner);
   if(innerInfo.mseParts.length!==1)throw new Error(`Controle ${footerInstance} não é um web part MSE.`);
   if(innerInfo.snippetParts.length)throw new Error(`Controle ${footerInstance} já contém snippet MiniJoomla.`);
   // Formato htmlproperties por filhos (data-sp-prop-name): o controle alvo
   // não é atualizado neste caminho — recusar antes de qualquer gravação.
   const footerChildren=htmlPropertiesChildren(inner);
   if(footerChildren&&footerChildren.trim()!=='')throw new Error(`Controle ${footerInstance} usa data-sp-htmlproperties por filhos (data-sp-prop-name); recusando sem gravar.`);
   // A instalação do rodapé exige exatamente um snippet preexistente (a origem
   // do cabeçalho) e o resultado final tem exatamente dois snippets com
   // escopos header e footer: o snippet preexistente precisa já ter escopo
   // header ou receber --scope header nesta mesma gravação.
   if(info.snippetParts.length!==1)throw new Error('--footer-instance exige exatamente um snippet MiniJoomla preexistente (origem do cabeçalho); recusando.');
   if(scope!==undefined&&scope!=='header')throw new Error('--footer-instance exige --scope header para o snippet preexistente; recusando.');
   if(scope===undefined&&scopes[0]!=='header')throw new Error('O snippet MiniJoomla preexistente não tem escopo header; use --scope header na mesma gravação; recusando.');
 }
 const orderedTargets=[...targets].sort((left,right)=>right.part.span.start-left.part.span.start)
 // B.2 fail-closed: a release antiga so pode existir dentro dos controles MSE
 // que serão tocados (snippets + alvo do rodapé).
 const touchedRegions=[...orderedTargets.map(({region})=>region),...(footerRegion?[footerRegion]:[])]
   .sort((left,right)=>right.controlStart-left.controlStart);
 const outsideCanvas=touchedRegions.reduce((acc,region)=>acc.slice(0,region.controlStart)+acc.slice(region.end),canvas);
 const outsideOld=(outsideCanvas.split(`releases/${oldVersion}/`).length-1);
 if(outsideOld>0)throw new Error(`Referências à release ${oldVersion} fora dos controles MSE (${outsideOld}); recusando para preservar web parts nativas.`);
 // Resultado esperado em objetos decodificados (readback semantico por MSE).
 const nextDatas=info.snippetParts.map((part,index)=>{
   const nextData=JSON.parse(JSON.stringify(part.data));
   const attrs=index===scopeTarget?scopeAttrs:undefined;
   for(const[key,value]of scriptProps(part.data))nextData.properties[key]=scopeScript(value.replaceAll(`releases/${oldVersion}/`,`releases/${version}/`),attrs);
   for(const collection of Object.keys(nextData.serverProcessedContent??{})){const values=nextData.serverProcessedContent[collection];if(!values||typeof values!=='object')continue;for(const[key,value]of Object.entries(values)){if(typeof value!=='string')continue;const changed=value.replaceAll(`releases/${oldVersion}/`,`releases/${version}/`);values[key]=attrs&&changed.includes('data-minijoomla-site')?scopeScript(changed,attrs):changed;}}
   return nextData;
 });
 // Patch cirurgico de tras para a frente: so os spans DENTRO dos controles MSE.
 let nextCanvas=canvas;
 for(let index=0;index<orderedTargets.length;index+=1){
   const snippetIndex=targets.indexOf(orderedTargets[index]);
   const{part,region}=orderedTargets[index];
   const inner=nextCanvas.slice(region.controlStart,region.end);
   const attrs=snippetIndex===scopeTarget?scopeAttrs:undefined;
   const localSpan={...part.span,valueStart:part.span.valueStart-region.controlStart,valueEnd:part.span.valueEnd-region.controlStart};
   let updatedInner=inner.slice(0,localSpan.valueStart)+patchRawSpan(inner.slice(localSpan.valueStart,localSpan.valueEnd),{oldVersion,version,scopeAttrs:attrs})+inner.slice(localSpan.valueEnd);
   const htmlProps=attributeSpans(updatedInner,'data-sp-htmlproperties');
   for(let i=htmlProps.length-1;i>=0;i--){
     const span=htmlProps[i];
     const elemStart=updatedInner.indexOf('>',span.valueStart)+1;
     const elemEnd=(()=>{let depth=1,at=elemStart;while(depth>0){const open=updatedInner.indexOf('<div',at);const close=updatedInner.indexOf('</div>',at);if(close<0)throw new Error('data-sp-htmlproperties sem fechamento.');if(open>=0&&open<close){depth++;at=open+4;}else{depth--;at=close+6;}}return at;})();
     const children=updatedInner.slice(elemStart,elemEnd-6);
     const rawValue=span.raw;
     let patchedRaw=null,patchedChildren=null;
     if(rawValue.trim()!=='')patchedRaw=patchRawSpan(rawValue,{oldVersion,version,scopeAttrs:attrs});
     if(children.trim()!=='')patchedChildren=patchScopeAttrsInRaw(children.replaceAll(`releases/${oldVersion}/`,`releases/${version}/`),attrs,rawQuoteBytes(children));
     if(patchedRaw!==null&&patchedRaw!==rawValue)updatedInner=updatedInner.slice(0,span.valueStart)+patchedRaw+updatedInner.slice(span.valueEnd);
     const elemStartAfter=updatedInner.indexOf('>',span.valueStart)+1;
     if(patchedChildren!==null&&patchedChildren!==children)updatedInner=updatedInner.slice(0,elemStartAfter)+patchedChildren+updatedInner.slice(elemStartAfter+children.length);
   }
   nextCanvas=nextCanvas.slice(0,region.controlStart)+updatedInner+nextCanvas.slice(region.end);
   const nextRegion=controlRegion(nextCanvas,region.controlStart);
   if(!nextRegion||nextRegion[0]!==region.controlStart)throw new Error('Controle MSE deslocado após o patch.');
 }
 // Instalação do rodapé: MSE apontado por --footer-instance, que ainda não tem
 // snippet MiniJoomla; o snippet do cabeçalho (release nova + escopo aplicado) é
 // a origem, com data-minijoomla-scope="footer" e instância própria do SPMIDDLE.
 if(footerInstance!==undefined)nextCanvas=installFooterSnippet(nextCanvas,{footerInstance,headerData:nextDatas[headerSourceIndex(info.snippetParts,scopes,scopeTarget)],version});
 // Readback completo: JSON valido, MSE MiniJoomla coerentes, release unica, bytes fora intactos.
 const finalInfo=inspectHybridCanvas(nextCanvas);
 // Máximo de dois web parts MSE com snippet MiniJoomla vale também no canvas
 // final: o rodapé instalado transforma o alvo em snippet; a instalação exige
 // um snippet único de origem, então o resultado final é exatamente dois.
 const expectedSnippets=info.snippetParts.length+(footerInstance!==undefined?1:0);
 if(expectedSnippets>2)throw new Error(`Máximo de dois web parts MSE com snippet MiniJoomla; encontrados ${expectedSnippets}.`);
 if(finalInfo.snippetParts.length!==expectedSnippets||finalInfo.snippetParts.length>2)throw new Error('MSE final não passou readback local.');
 // Escopos finais: os de antes do patch, com o alvo de --scope atualizado, mais
 // o footer instalado — sem repetição e sem valores desconhecidos.
 const expectedScopes=info.snippetParts.map((_,index)=>index===scopeTarget&&scope?scope:scopes[index]);
 if(footerInstance!==undefined)expectedScopes.push('footer');
 if(new Set(expectedScopes).size!==expectedScopes.length)throw new Error('Escopos repetidos entre os MSE MiniJoomla; recusando.');
 const finalScopes=finalInfo.snippetParts.map(({data})=>snippetScopeOf(data));
 if([...expectedScopes].sort().join(',')!==[...finalScopes].sort().join(','))throw new Error('Escopos divergem após o patch.');
 const finalVersions=[...new Set(finalInfo.snippetParts.flatMap(({data})=>scriptProps(data).flatMap(([,value])=>releaseVersions(value))))];
 if(finalVersions.length!==1||finalVersions[0]!==version)throw new Error('MSE final não passou readback local.');
 for(const part of finalInfo.snippetParts){const props=scriptProps(part.data);if(props.length!==2||normalizeReleases(props[0][1])!==normalizeReleases(props[1][1]))throw new Error('script/scriptCode divergentes após parse final.');}
 // Na instalação do rodapé, o data-sp-htmlproperties dos controles finais
 // (cabeçalho e rodapé) tem que estar vazio e sem filhos (o formato real medido
 // em produção) OU ser JSON coerente — nunca o formato por filhos
 // data-sp-prop-name, que a instalação não sustenta.
 if(footerInstance!==undefined)for(const part of finalInfo.snippetParts){
   const region=controlRegionOfFinal(nextCanvas,part);
   const inner=nextCanvas.slice(region.controlStart,region.end);
   const children=htmlPropertiesChildren(inner);
   if(children&&children.trim()!=='')throw new Error('data-sp-htmlproperties por filhos (data-sp-prop-name) não é suportado na instalação do rodapé; recusando.');
   for(const span of attributeSpans(inner,'data-sp-htmlproperties')){
     if(span.raw.trim()==='')continue;
     const parsed=parseAttribute(span);
     if(!parsed||typeof parsed!=='object')throw new Error('data-sp-htmlproperties não é JSON válido no MSE final; recusando.');
   }
 }
 // Bytes fora dos controles alterados permanecem identicos: no canvas final os
 // controles tocados são exatamente os snippets finais (o rodapé instalado
 // torna-se um deles); no canvas original, os snippets + o alvo do rodapé.
 const finalOutside=[...finalInfo.snippetParts].sort((left,right)=>right.span.start-left.span.start)
   .map((part)=>{const ccAttr=nextCanvas.lastIndexOf('data-sp-canvascontrol',part.span.start);const controlStart=ccAttr>=0?nextCanvas.lastIndexOf('<div',ccAttr):nextCanvas.lastIndexOf('<div',part.span.start);const region=controlRegion(nextCanvas,controlStart);if(!region)throw new Error('Controle MSE deslocado após o patch.');return{controlStart,end:region[1]};})
   .reduce((acc,region)=>acc.slice(0,region.controlStart)+acc.slice(region.end),nextCanvas);
 if(finalOutside!==outsideCanvas)throw new Error('Bytes fora dos controles MSE alterados.');
 return{canvas:nextCanvas,oldVersion,version,changed:nextCanvas!==canvas};
}
// O MSE de cabeçalho e a origem do snippet do rodapé: o snippet com escopo
// header (aplicado ou já presente); sem escopos e sem --scope é o único snippet.
function headerSourceIndex(snippetParts,scopes,scopeTarget){
  if(scopeTarget!==null&&scopes[scopeTarget]===null)return scopeTarget;
  const headerIndex=scopes.findIndex((value)=>value==='header');
  if(headerIndex>=0)return headerIndex;
  const unscoped=scopes.findIndex((value)=>value===null);
  if(unscoped>=0)return unscoped;
  throw new Error('MSE de cabeçalho ausente para instalar o rodapé.');
}
// Filhos `data-sp-prop-name` de um elemento data-sp-htmlproperties: o outro
// formato real do SharePoint para espelhar propriedades. Localiza a tag
// data-sp-htmlproperties dentro do controle e devolve o markup dos filhos.
export function htmlPropertiesChildren(inner){
  const attr=new RegExp(`\\bdata-sp-htmlproperties\\s*=\\s*(["'])([\\s\\S]*?)\\1`,'i').exec(inner);
  if(!attr)return null;
  const tagStart=inner.lastIndexOf('<',attr.index);
  if(tagStart<0)return null;
  const openEnd=inner.indexOf('>',attr.index);
  if(openEnd<0)return null;
  // Varredura de profundidade do elemento que carrega o atributo: o HTML do
  // MSE usa apenas <div>; filhos data-sp-prop-name dentro do fechamento.
  let depth=1,at=openEnd+1;
  while(depth>0){
    const open=inner.indexOf('<div',at),close=inner.indexOf('</div>',at);
    if(close<0)return null;
    if(open>=0&&open<close){depth+=1;at=open+4;}
    else{depth-=1;at=close+6;}
  }
  return inner.slice(openEnd+1,at-6);
}
function controlRegionOfFinal(canvas,part){
  const ccAttr=canvas.lastIndexOf('data-sp-canvascontrol',part.span.start);
  const controlStart=ccAttr>=0?canvas.lastIndexOf('<div',ccAttr):canvas.lastIndexOf('<div',part.span.start);
  const region=controlRegion(canvas,controlStart);
  if(!region)throw new Error('Limite do controle MSE não encontrado.');
  return{controlStart,end:region[1]};
}

/*
 * Instala o snippet do rodapé no controle MSE apontado por --footer-instance
 * (id de data-sp-controldata). O snippet final é o do MSE de cabeçalho (já
 * com a release nova e os atributos aplicados) com:
 *   - data-minijoomla-scope="footer";
 *   - @instance SPMIDDLE própria: data-spmiddle-instance="minijoomla-site-footer";
 * Troca em conjunto as representações correspondentes: script, scriptCode,
 * serverProcessedContent e data-sp-htmlproperties, copiando removePadding e
 * spPageContextInfo do web part do cabeçalho. Ambiguidade (id ausente,
 * controle que não é MSE, MSE que já tem MiniJoomla) recusa sem gravar.
 */
function installFooterSnippet(canvas,{footerInstance,headerData,version}){
 const matches=controlDataSpans(canvas).filter(({data})=>data.id===footerInstance);
 if(matches.length!==1)throw new Error(`Controle com data-sp-controldata id ${footerInstance}: não localizado de forma única.`);
 const control=matches[0];
 const ccAttr=canvas.lastIndexOf('data-sp-canvascontrol',control.span.start);
 const controlStart=ccAttr>=0?canvas.lastIndexOf('<div',ccAttr):null;
 if(controlStart===null)throw new Error('Limite do controle do rodapé não encontrado.');
 const region=controlRegion(canvas,controlStart);
 if(!region)throw new Error('Limite do controle do rodapé não encontrado.');
 const inner=canvas.slice(controlStart,region[1]);
 const innerInfo=inspectHybridCanvas(inner);
 if(innerInfo.mseParts.length!==1)throw new Error(`Controle ${footerInstance} não é um web part MSE.`);
 if(innerInfo.snippetParts.length)throw new Error(`Controle ${footerInstance} já contém snippet MiniJoomla.`);
 const targetSpan=innerInfo.mseParts[0].span;
 const headerScript=(typeof headerData?.properties?.script==='string'?headerData.properties.script:null)??(typeof headerData?.properties?.scriptCode==='string'?headerData.properties.scriptCode:null);
 if(typeof headerScript!=='string')throw new Error('Snippet do cabeçalho ausente para instalar o rodapé.');
 // Escopo footer + instância SPMIDDLE própria (substituição completa dos
 // atributos existentes no snippet de origem).
 const footerScript=scopeScript(swapAttrAll(headerScript,'data-spmiddle-instance','minijoomla-site-footer'),{'data-minijoomla-scope':'footer'});
 const nextData=JSON.parse(JSON.stringify(innerInfo.mseParts[0].data));
 nextData.properties.script=footerScript;
 nextData.properties.scriptCode=footerScript;
 nextData.properties.removePadding=headerData?.properties?.removePadding;
 nextData.properties.spPageContextInfo=headerData?.properties?.spPageContextInfo;
 // serverProcessedContent: as coleções do cabeçalho (release nova) com os
 // valores que carregam o snippet trocados pelo snippet do rodapé; demais
 // valores (loader, links, imagens) vêm do cabeçalho.
 const headerServer=headerData?.serverProcessedContent??{};
 const nextServer=JSON.parse(JSON.stringify(headerServer));
 for(const values of Object.values(nextServer)){
   if(!values||typeof values!=='object')continue;
   for(const[key,value]of Object.entries(values)){
     if(typeof value==='string'&&value.includes('data-minijoomla-site'))values[key]=footerScript;
   }
 }
 nextData.serverProcessedContent=nextServer;
 // Re-codifica o span do webpartdata no esquema de entidades original.
 const encoded=encodeHtmlEntities(JSON.stringify(nextData),rawSchemeBytes(targetSpan.raw).colonEntity);
 const nextInner=inner.slice(0,targetSpan.valueStart)+encoded+inner.slice(targetSpan.valueEnd);
 // data-sp-htmlproperties do controle do rodapé: conteúdo JSON espelhando o
 // valor do cabeçalho com o snippet do rodapé; sem valor, permanece inalterado.
 let finalInner=nextInner;
 const htmlProps=attributeSpans(nextInner,'data-sp-htmlproperties');
 if(htmlProps.length){
   const span=htmlProps[htmlProps.length-1];
   const parsed=parseAttribute(span);
   if(parsed&&typeof parsed==='object'){
     const nextHtmlProps={...parsed};
     // O html do htmlproperties segue a raiz do rodapé; o loader aponta para a
     // release nova já trocada no serverProcessedContent do cabeçalho.
     nextHtmlProps.html=footerRootMarkup(footerScript);
     const loader=headerServer?.links?.home??nextHtmlProps.loader;
     if(typeof loader==='string')nextHtmlProps.loader=loader;
     finalInner=nextInner.slice(0,span.valueStart)+encodeHtmlEntities(JSON.stringify(nextHtmlProps),rawSchemeBytes(span.raw).colonEntity)+nextInner.slice(span.valueEnd);
   }
 }
 return canvas.slice(0,controlStart)+finalInner+canvas.slice(region[1]);
}
// Substitui TODAS as ocorrências de um atributo no snippet, mantendo o esquema
// de aspas da primeira ocorrência (insere quando ausente).
function swapAttrAll(markup,name,value){
 const token=new RegExp(`(\\s${name}\\s*=\\s*)(?:"[^"]*"|'[^']*')`,'i');
 if(token.test(markup))return markup.replaceAll(new RegExp(`(\\s${name}\\s*=\\s*)("[^"]*"|'[^']*')`,'gi'),(_,lead)=>`${lead}"${escapeAttr(value)}"`);
 const root=/<([a-z][\w:-]*)([^>]*\bdata-minijoomla-site\b[^>]*)>/i.exec(markup);
 if(!root)return markup;
 return`${markup.slice(0,root.index)}<${root[1]}${root[2]} ${name}="${escapeAttr(value)}">${markup.slice(root.index+root[0].length)}`;
}
// Raiz data-minijoomla-site do snippet (abertura + fechamento), para o valor
// html de data-sp-htmlproperties.
function footerRootMarkup(script){
 const root=/<([a-z][\w:-]*)([^>]*\bdata-minijoomla-site\b[^>]*)>/i.exec(script);
 if(!root)return'';
 const closeIndex=script.indexOf('</',root.index+root[0].length);
 return closeIndex<0?root[0]:script.slice(root.index,script.indexOf('>',closeIndex)+1);
}
export function classifyHybridPage({webParts=[],script=''}={}){if(webParts.length>1)return'híbrida';if(/data-minijoomla-admin-root/.test(script))return'painel';return'público';}

// Segmentos <div data-sp-canvascontrol ...> ... </div> do canvas, na ordem em que
// aparecem: o limite de cada um e o fechamento exato do div (varredura de
// profundidade em controlRegion, nunca ate o fim da string).
function canvasControlSegments(canvas) {
  const lower = canvas.toLowerCase();
  const marker = '<div data-sp-canvascontrol';
  const segments = [];
  let at = 0;
  for (;;) {
    const start = lower.indexOf(marker, at);
    if (start < 0) break;
    const region = controlRegion(canvas, start);
    if (!region) return null;
    segments.push({ start: region[0], end: region[1] });
    at = region[1];
  }
  return segments;
}

// Atributos data-sp-* de um segmento de controle: pares nome/valor cru, na
// ordem em que aparecem, com nome minusculo e sem sensibilidade de aspas.
function dataSpAttributeSpans(segment) {
  const NAMES = ['data-sp-webpartdata', 'data-sp-htmlproperties', 'data-sp-controldata', 'data-sp-prop-name', 'data-sp-searchableplaintext'];
  return NAMES.flatMap((name) => attributeSpans(segment, name).map((span) => ({ ...span, name }))).sort((left, right) => left.start - right.start);
}

const deepJsonEqual = (left, right) => left === right || (() => {
  let jsonLeft, jsonRight;
  try { jsonLeft = JSON.parse(left); jsonRight = JSON.parse(right); } catch { return false; }
  return JSON.stringify(jsonLeft) === JSON.stringify(jsonRight);
})();

// Compara um segmento TOCADO: o markup fora dos atributos data-sp-* tem que
// ser identico e cada atributo data-sp-*, decodificado, deve dar JSON
// profundamente igual — ou string igual quando nao e JSON.
function touchedSegmentMatches(expected, actual) {
  const expectedAttrs = dataSpAttributeSpans(expected);
  const actualAttrs = dataSpAttributeSpans(actual);
  if (expectedAttrs.length !== actualAttrs.length) return false;
  const withoutAttributes = (segment, spans) => {
    let out = '';
    let offset = 0;
    for (const span of spans) {
      out += segment.slice(offset, span.start);
      offset = span.valueEnd + 1;
    }
    return out + segment.slice(offset);
  };
  if (withoutAttributes(expected, expectedAttrs) !== withoutAttributes(actual, actualAttrs)) return false;
  for (let index = 0; index < expectedAttrs.length; index += 1) {
    const before = expectedAttrs[index];
    const after = actualAttrs[index];
    if (before.name !== after.name) return false;
    const decodedBefore = decodeHtmlAttribute(before.raw);
    const decodedAfter = decodeHtmlAttribute(after.raw);
    if (decodedBefore !== decodedAfter && !deepJsonEqual(decodedBefore, decodedAfter)) return false;
  }
  return true;
}

// Readback tolerante a normalizacao do SharePoint: mesmo numero de segmentos
// <div data-sp-canvascontrol; segmentos nao tocados byte a byte iguais; nos
// tocados, markup fora dos atributos data-sp-* igual e cada atributo
// decodificado com JSON profundamente igual (ou string igual quando nao e
// JSON). Qualquer outra diferenca continua sendo erro.
function hybridReadbackMatches(before, updated, readback) {
  if (typeof before !== 'string' || typeof updated !== 'string' || typeof readback !== 'string') return false;
  const beforeSegments = canvasControlSegments(before);
  const updatedSegments = canvasControlSegments(updated);
  const readbackSegments = canvasControlSegments(readback);
  if (!beforeSegments || !updatedSegments || !readbackSegments) return false;
  if (beforeSegments.length !== readbackSegments.length || updatedSegments.length !== readbackSegments.length) return false;
  const outsideOf = (canvas, segments) => {
    let out = '';
    let offset = 0;
    for (const segment of segments) {
      out += canvas.slice(offset, segment.start);
      offset = segment.end;
    }
    return out + canvas.slice(offset);
  };
  // Fora dos controles: byte a byte igual ao enviado.
  if (outsideOf(readback, readbackSegments) !== outsideOf(updated, updatedSegments)) return false;
  for (let index = 0; index < readbackSegments.length; index += 1) {
    const beforeInner = before.slice(beforeSegments[index].start, beforeSegments[index].end);
    const updatedInner = updated.slice(updatedSegments[index].start, updatedSegments[index].end);
    const readbackInner = readback.slice(readbackSegments[index].start, readbackSegments[index].end);
    // O readback sempre se compara ao ENVIADO, nunca ao anterior: uma gravacao
    // que nao pegou (readback igual ao canvas antigo no MSE tocado) e erro.
    if (readbackInner === updatedInner) continue;
    // Segmento nao tocado: so byte a byte.
    if (updatedInner === beforeInner) return false;
    // Segmento tocado: semanticamente igual ao enviado apos decodificar os
    // atributos data-sp-*.
    if (!touchedSegmentMatches(updatedInner, readbackInner)) return false;
  }
  return true;
}
export { hybridReadbackMatches };
export async function updateHybridPagesWithTransport(transport,{version,pages,scope,homeUrl,activeRoute,webUrl='/',dryRun=false,footerInstance}={}){if(!transport||typeof transport.readRelease!=='function'||typeof transport.listPages!=='function'||typeof transport.readPage!=='function')throw new TypeError('Transporte de páginas híbridas incompleto.');if(!/^\d+\.\d+\.\d+$/.test(version??'')||!Array.isArray(pages)||!pages.length)throw new TypeError('Versão e páginas obrigatórias.');const release=await transport.readRelease(version);if(!release?.exists||release.verified!==true)throw new Error(`Release ${version} ausente ou sem readback SHA-256 aprovado.`);const rows=await transport.listPages();const selected=pages.map(name=>{const matches=rows.filter(row=>row.name===name);if(matches.length!==1)throw new Error(`Página ${name}: item não localizado de forma única.`);const row=matches[0],info=transport.inspectCanvas?transport.inspectCanvas(row.canvas):inspectHybridCanvas(row.canvas);const snippetCount=info.snippetCount??info.snippetParts?.length??0;if(snippetCount<1||snippetCount>2)throw new Error(`${name}: esperado um ou dois web parts MSE com snippet MiniJoomla; encontrados ${snippetCount}.`);return{...row,oldVersion:info.release??info.releaseRefs?.[0]??row.release};});for(const row of selected){const current=await transport.readPage(row);if(!current?.etag)throw new Error(`${row.name}: ETag ausente.`);if(!row.oldVersion)throw new Error(`${row.name}: release antiga ausente.`);const updated=updateHybridCanvas(current.canvas,{oldVersion:row.oldVersion,version,scope,homeUrl,activeRoute,webUrl,footerInstance}).canvas;if(dryRun){await transport.reportDiff?.(row.name,current.canvas,updated,current.etag);continue;}await transport.saveRollback?.(row.name,current.canvas);await transport.writePage(row,updated,current.etag);await transport.publishPage?.(row);const readback=await transport.readPage(row);if(readback.canvas!==updated&&!hybridReadbackMatches(current.canvas,updated,readback.canvas))throw new Error(`${row.name}: readback do CanvasContent1 divergente.`);}return{updated:dryRun?0:selected.length,dryRun,pages:selected.map(row=>row.name)};}