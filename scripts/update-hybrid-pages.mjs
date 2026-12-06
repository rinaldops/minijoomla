#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeHtmlAttribute, controlRegion, inspectHybridCanvas, updateHybridCanvas, updateHybridPagesWithTransport } from './hybrid-pages-core.mjs';
import { canonicalServerRelativeUrl } from '../src/libraries/minijoomla/security/server-relative-url.js';

const PROJECT = resolve(fileURLToPath(import.meta.url), '..', '..');
const argv = process.argv.slice(2);
const has = (name) => argv.includes(`--${name}`);
const opt = (name) => has(name) ? argv[argv.indexOf(`--${name}`) + 1] : undefined;
const web = opt('web'), session = opt('session'), rpcPort = opt('rpc') ?? '47173';
const mode = has('inventory') ? 'inventory' : has('update') ? 'update' : '';
const version = opt('version'), pages = opt('pages')?.split(',').map((name) => name.trim()).filter(Boolean) ?? [];
const scope = opt('scope'), homeUrl = opt('home-url'), activeRoute = opt('active-route'), footerInstance = opt('footer-instance');
if (!mode || !web?.startsWith('/') || !session || !/^\d+$/.test(rpcPort)) throw new TypeError('Uso: --inventory|--update --web /sites/site --session ID [--rpc PORT].');
if (mode === 'update' && (!/^\d+\.\d+\.\d+$/.test(version ?? '') || pages.length === 0 || pages.some((page) => !/^[^/\\]+\.aspx$/.test(page)))) throw new TypeError('--update requer --version X.Y.Z --pages A.aspx[,B.aspx].');
if (scope !== undefined && scope !== 'header' && scope !== 'footer') throw new TypeError('--scope aceita somente header ou footer.');
if ((homeUrl !== undefined || activeRoute !== undefined) && scope !== 'header' && scope !== 'footer') throw new TypeError('--home-url/--active-route requerem --scope header ou footer.');
if (homeUrl !== undefined && !canonicalServerRelativeUrl(homeUrl, web)) throw new TypeError('--home-url inválido ou fora de --web.');
if (footerInstance !== undefined && mode !== 'update') throw new TypeError('--footer-instance requer --update.');
const output = join(PROJECT, 'tmp', 'deploy', version ?? 'inventory');

async function rpc(method, params = {}) {
  const response = await fetch(`http://127.0.0.1:${rpcPort}/rpc`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: method, method, params }) });
  const envelope = await response.json();
  if (envelope.error || !envelope.result?.ok) throw new Error(`${method}: ${envelope.error?.message ?? envelope.result?.message}`);
  return envelope.result.data;
}
const evaluate = (expression) => rpc('browser.evaluate', { sessionId: session, expression });
const PRELUDE = `
const web=${JSON.stringify(web)};
const apiBase=web+'/_api/';
const q=(s)=>"'"+String(s).replace(/'/g,"''")+"'";
const digest=async()=>(await(await fetch(web+'/_api/contextinfo',{method:'POST',headers:{accept:'application/json;odata=nometadata'}})).json()).FormDigestValue;
// Chamada REST: caminhos relativos mantêm o prefixo 'web/' (ex.: list+"/items",
// que já contém web/lists(guid'...')). nextLinks de paginação (absolutos ou
// server-relative) são resolvidos contra a ORIGEM REAL da página (location.origin)
// e aceitos somente se: mesma origem do navegador, protocolo http(s) permitido,
// sem credenciais embutidas e pathname sob o prefixo de API do web alvo. Origem
// divergente é rejeitada incondicionalmente — nunca reescrita para outra origem.
const restUrl=(path)=>{
  if(path.startsWith('web/')||path.startsWith('web\\\\'))return apiBase+path;
  let url;
  try{url=new URL(path,location.origin)}catch{throw new Error('nextLink inválido: '+path)}
  if(url.origin!==location.origin)throw new Error('nextLink de origem divergente: '+url.origin);
  if(url.protocol!=='https:'&&url.protocol!=='http:')throw new Error('nextLink com protocolo não autorizado: '+url.protocol);
  if(url.username!==''||url.password!=='')throw new Error('nextLink com credenciais embutidas.');
  const prefix=new URL(apiBase,location.origin);
  const decodedPath=decodeURIComponent(url.pathname);
  if(!decodedPath.startsWith(prefix.pathname))throw new Error('nextLink fora do web: '+path);
  return url.origin+decodedPath+url.search;
};
const call=async(path,init={})=>{const response=await fetch(restUrl(path),{...init,cache:'no-store',headers:{accept:'application/json;odata=nometadata',...(init.method?{'X-RequestDigest':await digest()}:{}),...init.headers}});const text=await response.text();if(!response.ok)throw new Error(path+' -> '+response.status+' '+text.slice(0,180));return{etag:response.headers.get('etag'),body:text?JSON.parse(text):null}};
const listId=(await call('web/lists?$select=Id&$filter=BaseTemplate eq 119')).body.value[0]?.Id;if(!listId)throw new Error('Site Pages não encontrada.');const list="web/lists(guid'"+listId+"')";
`;
async function browser(code) {
  const result = await evaluate(`(async()=>{try{${PRELUDE}return{value:await(async()=>{${code}})()}}catch(error){return{failure:String(error?.message??error),stack:String(error?.stack??'')}}})()`);
  if (result?.failure !== undefined) throw new Error(result.failure);
  if (result && Object.hasOwn(result, 'value')) return result.value;
  throw new Error('Resposta inválida do navegador.');
}
async function inventory() {
  const rows = await browser(`const rows=[];let next=list+"/items?$select=Id,FileRef,FileLeafRef,Modified,CanvasContent1&$filter=FSObjType eq 0";while(next){const response=await call(next);const body=response.body;if(!Array.isArray(body?.value))throw new Error('Resposta paginada de Site Pages inválida.');rows.push(...body.value);next=body['@odata.nextLink']||body['odata.nextLink']||null;}return rows.map(row=>({page:row.FileLeafRef,modified:row.Modified,canvas:row.CanvasContent1}));`);
  return rows.flatMap(row=>{const info=inspectHybridCanvas(row.canvas??'');if(!info.releaseRefs.length)return[];const scripts=info.snippetParts.flatMap(({data})=>[data.properties?.script,data.properties?.scriptCode]).filter(Boolean).join('\n');const type=info.webParts.length>1?'híbrida':/data-minijoomla-admin-root/.test(scripts)?'painel':'público';return[{page:row.page,release:info.releaseRefs.join(','),type,modified:row.modified}];});
}
async function verifyRelease() {
  const stage = join(PROJECT, 'tmp', 'deploy', version, 'stage');
  const manifestFile = join(stage, 'manifest.json');
  if (!existsSync(manifestFile)) throw new Error(`Manifest local não encontrado para readback: ${manifestFile}`);
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
  const files = manifest.files;
  const releasePath = `${web === '/' ? '' : web}/SiteAssets/minijoomla/releases/${version}`;
  const exists = await browser(`return(await call('web/GetFolderByServerRelativePath(decodedurl='+q(${JSON.stringify(releasePath)})+')/Exists')).body.value;`);
  if (!exists) throw new Error(`Release ${version} não existe no servidor.`);
  for (let i = 0; i < files.length; i += 8) {
    const chunk = files.slice(i, i + 8);
    const result = await browser(`const expected=${JSON.stringify(chunk)};const hex=buffer=>[...new Uint8Array(buffer)].map(byte=>byte.toString(16).padStart(2,'0')).join('');await Promise.all(expected.map(async file=>{const response=await fetch(${JSON.stringify(`${releasePath}/`)}+file.path,{cache:'no-store'});if(!response.ok||response.redirected)throw new Error('arquivo de release ausente: '+file.path);const hash=hex(await crypto.subtle.digest('SHA-256',await response.arrayBuffer()));if(hash!==file.sha256)throw new Error('hash divergente: '+file.path)}));return true;`);
    if (!result) throw new Error('Readback de release incompleto.');
  }
  return files.length;
}
if (mode === 'inventory') {
  const rows = await inventory();
  for (const row of rows) console.log(`${row.page}\treleases/${row.release}\t${row.type}\t${row.modified}`);
  if (!rows.length) console.log('Nenhuma Site Page referencia releases/x.y.z.');
} else {
  const allRows = await browser(`const rows=[];let next=list+"/items?$select=Id,FileRef,FileLeafRef,Modified,CanvasContent1&$filter=FSObjType eq 0";while(next){const response=await call(next);const body=response.body;if(!Array.isArray(body?.value))throw new Error('Resposta paginada de Site Pages inválida.');rows.push(...body.value);next=body['@odata.nextLink']||body['odata.nextLink']||null;}return rows;`);
  const byName = new Map();
  for (const row of allRows) { if (!byName.has(row.FileLeafRef)) byName.set(row.FileLeafRef, []); byName.get(row.FileLeafRef).push(row); }
  const selected = pages.map((name) => {
    const matches = byName.get(name) ?? [];
    if (matches.length !== 1) throw new Error(`Página ${name}: esperado um item em Site Pages, encontrados ${matches.length}.`);
    const row = matches[0], info = inspectHybridCanvas(row.CanvasContent1 ?? '');
    if (info.snippetParts.length < 1 || info.snippetParts.length > 2) throw new Error(`${name}: esperado um ou dois web parts MSE com snippet MiniJoomla; encontrados ${info.snippetParts.length}.`);
    if (info.releaseRefs.length !== 1) throw new Error(`${name}: release antiga ausente ou ambígua.`);
    return { name, id: row.Id, fileRef: row.FileRef, canvas: row.CanvasContent1, release: info.releaseRefs[0], before: row.CanvasContent1 };
  });
  if (!has('dry-run')) mkdirSync(output, { recursive: true });
  const count = await verifyRelease();
  console.log(`Release ${version}: ${count} arquivos conferidos por SHA-256.`);
  const releaseRoot = `${web === '/' ? '' : web}/SiteAssets/minijoomla/releases/${version}`;
  const remoteReleaseExists = await browser(`return(await call('web/GetFolderByServerRelativePath(decodedurl='+q(${JSON.stringify(releaseRoot)})+')/Exists')).body.value;`);
  if (!remoteReleaseExists) throw new Error(`Release ${version} não existe no servidor.`);
  const releaseResult = { exists: true, verified: count > 0 };
  const transport = {
    readRelease: async () => ({ ...releaseResult, exists: remoteReleaseExists }), listPages: async () => selected,
    inspectCanvas: (canvas) => { const info = inspectHybridCanvas(canvas); return { mseCount: info.mseParts.length, snippetCount: info.snippetParts.length, release: info.releaseRefs.length === 1 ? info.releaseRefs[0] : null }; },
    readPage: async (row) => browser(`const current=await call(list+"/items(${row.id})?$select=CanvasContent1");const body=current.body??current.data??{};return{canvas:body.CanvasContent1??body.canvas??'',etag:current.etag??body.etag??current.headers?.etag??'"fixture"'};`),
    saveRollback: async (name, canvas) => writeFileSync(join(output, `rollback-${name}.html`), canvas, 'utf8'),
    reportDiff: async (name, before, after, etag) => {
      const spansChanged = [];
      const pattern = /\b(data-sp-webpartdata|data-sp-htmlproperties)=("[\s\S]*?"|'[\s\S]*?')/g;
      const left = [...before.matchAll(pattern)], right = [...after.matchAll(pattern)];
      const sanitize = (value) => decodeHtmlAttribute(value ?? '').replace(/([\w.+-]+@[\w.-]+\.[A-Za-z]{2,})/g, '__EMAIL__').replace(/\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/gi, '__GUID__').replace(/https?:\/\/[^/"\s]+/g, '__ORIGIN__');
      for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
        if (left[index]?.[2] === right[index]?.[2]) continue;
        spansChanged.push({ index, attribute: left[index]?.[1] ?? right[index]?.[1], before: sanitize(left[index]?.[2]), after: sanitize(right[index]?.[2]) });
      }
      // C.2: alterações nos FILHOS HTML (data-sp-prop-name/data-sp-searchableplaintext)
      // dentro do controle MSE também aparecem no dry-run, sanitizadas, sem
      // despejar outros controles do canvas.
      const infoBefore = inspectHybridCanvas(before);
      if (infoBefore.snippetParts.length === 1) {
        const target = infoBefore.snippetParts[0];
        const ccAttr = before.lastIndexOf('data-sp-canvascontrol', target.span.start);
        const controlStart = ccAttr >= 0 ? before.lastIndexOf('<div', ccAttr) : before.lastIndexOf('<div', target.span.start);
        const region = controlRegion(before, controlStart);
        if (region) {
          const [controlStart2, controlEnd] = region;
          const childPattern = /\b(data-sp-prop-name|data-sp-searchableplaintext)\s*=\s*("[^"]*"|'[^']*')/g;
          const childLeft = [...before.slice(controlStart2, controlEnd).matchAll(childPattern)];
          const childRight = [...after.slice(controlStart2).matchAll(childPattern)].slice(0, childLeft.length);
          for (let index = 0; index < Math.max(childLeft.length, childRight.length); index += 1) {
            if (childLeft[index]?.[2] === childRight[index]?.[2]) continue;
            spansChanged.push({ index, attribute: `${childLeft[index]?.[1] ?? childRight[index]?.[1]} (htmlproperties child)`, before: sanitize(childLeft[index]?.[2]), after: sanitize(childRight[index]?.[2]) });
          }
        }
      }
      console.log(`--- ${name} ETag=${etag}\n${JSON.stringify(spansChanged, null, 2)}`);
    },
    writePage: async (row, canvas, etag) => browser(`const current=await call(list+"/items(${row.id})?$select=CanvasContent1");if(current.etag!==${JSON.stringify(etag)})throw new Error('ETag mudou após leitura; concorrência detectada.');await call(list+"/items(${row.id})",{method:'POST',headers:{'Content-Type':'application/json;odata=nometadata','X-HTTP-Method':'MERGE','IF-MATCH':current.etag},body:JSON.stringify({CanvasContent1:${JSON.stringify(canvas)}})});return true;`),
    publishPage: async (row) => browser(`const file='web/GetFileByServerRelativePath(decodedurl='+q(${JSON.stringify(row.fileRef)})+')';const state=(await call(file+'?$select=Level')).body;if(state.Level!==1)await call(file+'/Publish('+q(${JSON.stringify(`MINIJOOMLA ${version}`)})+')',{method:'POST'});return true;`)
  };
  const result = await updateHybridPagesWithTransport(transport, { version, pages: pages.map((name) => name), scope, homeUrl, activeRoute, webUrl: web, dryRun: has('dry-run'), footerInstance });
  console.log(has('dry-run') ? `Dry-run concluído: ${selected.length} página(s), zero gravações.` : `Páginas atualizadas e lidas de volta: ${result.pages.join(', ')}`);
}
