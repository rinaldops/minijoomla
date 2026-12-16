import { Buffer } from 'node:buffer';

/** Shared authenticated FIORI-AUTO RPC bridge used by SharePoint publishers. */
export function createSharePointBrowserBridge({ web, session, rpcPort, expectedOrigin } = {}) {
  async function rpc(method, params) {
    const response = await fetch(`http://127.0.0.1:${rpcPort}/rpc`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: method, method, params }) });
    const { result, error } = await response.json();
    if (error || !result?.ok) throw new Error(`${method}: ${error?.message ?? result?.message}`);
    return result.data;
  }
  const evaluate = expression => rpc('browser.evaluate', { sessionId: session, expression });
  const prelude = `
if (${JSON.stringify(expectedOrigin ?? null)} && (location.origin !== ${JSON.stringify(expectedOrigin ?? null)} || !location.pathname.startsWith(${JSON.stringify(web + '/') }))) throw new Error('Sessao fora do destino esperado.');
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const digest = async () => (await (await fetch(${JSON.stringify(web)} + '/_api/contextinfo', { method:'POST', headers:{accept:'application/json;odata=nometadata'} })).json()).FormDigestValue;
const restUrl = (path) => {
  if (path.startsWith('web/')) return ${JSON.stringify(web)} + '/_api/' + path;
  let url;
  try { url = new URL(path, location.origin); } catch { throw new Error('nextLink inválido: ' + path); }
  // Origem divergente e inaceitável de forma incondicional: o REST serve apenas
  // o web atual, com protocolo autorizado e sem credenciais embutidas.
  if (url.origin !== location.origin) throw new Error('nextLink de origem divergente: ' + url.origin);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('nextLink com protocolo nao autorizado: ' + url.protocol);
  if (url.username !== '' || url.password !== '') throw new Error('nextLink com credenciais embutidas.');
  const prefix = ${JSON.stringify(web)} + '/_api/';
  const decodedPath = decodeURIComponent(url.pathname);
  if (!decodedPath.startsWith(prefix)) throw new Error('nextLink fora do web: ' + path);
  return url.origin + decodedPath + url.search;
};
const call = async (path, init={}) => { const response=await fetch(restUrl(path),{...init,cache:'no-store',headers:{accept:'application/json;odata=nometadata',...(init.method?{'X-RequestDigest':await digest()}:{}),...init.headers}}); if(!response.ok) throw new Error(path+' -> '+response.status+' '+(await response.text()).slice(0,300)); const text=await response.text(); return {etag:response.headers.get('etag'),body:text?JSON.parse(text):null}; };`;
  // browser.evaluate devolve ok:true/data:{} quando o valor e undefined: o erro precisa voltar como dado.
  async function browser(code) {
    const outcome = await evaluate(`(async()=>{try { ${prelude}\nreturn {value:await (async()=>{${code}\n})()}; } catch(error) { return {failure:String(error?.message??error)}; }})()`);
    if (outcome?.failure !== undefined) throw new Error(outcome.failure);
    if (outcome && Object.hasOwn(outcome, 'value')) return outcome.value;
    if (outcome && !Object.keys(outcome).length) return null;
    throw new Error('Resposta inválida do navegador.');
  }
  function bridgeFetch(url, init = {}) {
    return evaluate(`(async()=>{const r=await fetch(${JSON.stringify(url)},{method:${JSON.stringify(init.method ?? 'GET')},headers:${JSON.stringify(init.headers ?? {})},body:${init.body === undefined ? 'undefined' : JSON.stringify(init.body)},cache:'no-store'});const h={};for(const[k,v]of r.headers.entries())h[k]=v;return{status:r.status,headers:h,text:await r.text()}})()`).then(data => ({
      ok: data.status >= 200 && data.status < 300, status: data.status,
      headers: { get: name => data.headers?.[String(name).toLowerCase()] ?? null }, text: async () => data.text, json: async () => data.text ? JSON.parse(data.text) : null
    }));
  }
  return Object.freeze({ browser, bridgeFetch, callInBrowser: (code) => browser(`return await (async()=>{${code}})();`) });
}

const mimeFor = name => name.endsWith('.css') ? 'text/css' : /\.m?js$/i.test(name) ? 'application/javascript' : name.endsWith('.xml') ? 'application/xml' : name.endsWith('.json') ? 'application/json' : 'application/octet-stream';
const qPath = value => encodeURIComponent(value).replaceAll("'", '%27');

/** Inventory-file transfer, exclusive creation, strict readback, and tree listing. */
export function createSharePointPackageTransfer({ web, browser } = {}) {
  if (typeof web !== 'string' || !web.startsWith('/') || typeof browser !== 'function') throw new TypeError('Contexto de transferência SharePoint inválido.');
  // SharePoint responde 200 com Exists=false (nao 404) para a base ainda inexistente: so a base pode estar ausente.
  async function tree(base) {
    return browser(`const base=${JSON.stringify(base)}, folders=[], files=[]; let baseExists=false; const visit=async path=>{ const encoded=path.replace(/'/g,"''"); const check=await fetch(${JSON.stringify(web)}+'/_api/web/GetFolderByServerRelativePath(decodedurl='+q(encoded)+')/Exists',{headers:{accept:'application/json;odata=nometadata'},cache:'no-store'});if(check.status===404){if(path===base)return;throw new Error('Pasta interna ausente: '+path);}if(!check.ok)throw new Error('Listagem da base falhou: '+check.status);const exists=await check.json();if(exists.value!==true){if(path===base&&exists.value===false)return;throw new Error('Pasta do pacote inconsistente.');}if(path===base)baseExists=true; const pages=[];for(let skip=0;skip<10000;skip+=500){const page=(await call('web/GetFolderByServerRelativePath(decodedurl='+q(encoded)+')/Folders?$select=Name,ServerRelativeUrl&$top=500&$skip='+skip)).body.value??[];pages.push(...page);if(page.length<500)break;if(skip+500>=10000)throw new Error('Limite de paginação de pastas.');} for(const row of pages){if(row.Name==='Forms')continue;folders.push(row.ServerRelativeUrl);await visit(row.ServerRelativeUrl);} const filePages=[];for(let skip=0;skip<10000;skip+=500){const page=(await call('web/GetFolderByServerRelativePath(decodedurl='+q(encoded)+')/Files?$select=Name,ServerRelativeUrl&$top=500&$skip='+skip)).body.value??[];filePages.push(...page);if(page.length<500)break;if(skip+500>=10000)throw new Error('Limite de paginação de arquivos.');} for(const row of filePages)files.push(row.ServerRelativeUrl); }; await visit(base); return {exists:baseExists,folders,files};`);
  }
  // O REST so aceita caminhos dentro do web (SPWeb.ServerRelativeUrl): percorrer a base a partir do web, nunca de '/'.
  async function ensureFolders(base, names) {
    const folders = [...new Set(names.flatMap(name => name.split('/').slice(0, -1).map((_, index, parts) => parts.slice(0, index + 1).join('/'))))].sort();
    await browser(`const base=${JSON.stringify(base)}, names=${JSON.stringify(folders)}; const exists=async path=>{try{return (await call('web/GetFolderByServerRelativePath(decodedurl='+q(path)+')/Exists')).body.value===true;}catch(error){if(String(error.message).includes('-> 404'))return false;throw error;}}; const webRoot=${JSON.stringify(web === '/' ? '' : web)}; if(!base.startsWith(webRoot+'/'))throw new Error('Base fora do web: '+base); const segments=base.slice(webRoot.length).split('/').filter(Boolean); let current=webRoot; for(const segment of segments){const path=current+'/'+segment;if(!(await exists(path))){if(current&&!(await exists(current)))throw new Error('Pasta pai ausente: '+current);await call('web/folders/addusingpath(decodedurl='+q(path)+')',{method:'POST'});}current=path;} for(const name of names){const path=base+'/'+name;if(!(await exists(path))){const parent=path.slice(0,path.lastIndexOf('/'));if(!(await exists(parent)))throw new Error('Pasta pai de pacote ausente: '+parent);await call('web/folders/addusingpath(decodedurl='+q(path)+')',{method:'POST'});}} return true;`);
  }
  async function createBaseExclusive(base) {
    await browser(`const path=${JSON.stringify(base)}; const parent=path.slice(0,path.lastIndexOf('/')); const exists=await call('web/GetFolderByServerRelativePath(decodedurl='+q(path)+')/Exists').then(r=>r.body.value===true).catch(error=>{if(String(error.message).includes('-> 404'))return false;throw error;});if(exists)throw new Error('Pasta-base já existe; criação exclusiva recusada.');const parentExists=await call('web/GetFolderByServerRelativePath(decodedurl='+q(parent)+')/Exists').then(r=>r.body.value===true).catch(error=>{if(String(error.message).includes('-> 404'))return false;throw error;});if(!parentExists)throw new Error('Pasta pai da base ausente.');await call('web/folders/addusingpath(decodedurl='+q(path)+')',{method:'POST'});return true;`);
  }
  async function upload(base, files) {
    await ensureFolders(base, files.map(file => file.name));
    for (const file of files) {
      const base64 = Buffer.from(file.bytes).toString('base64');
      const slash = file.name.lastIndexOf('/'), folder = slash < 0 ? base : `${base}/${file.name.slice(0, slash)}`, leaf = slash < 0 ? file.name : file.name.slice(slash + 1);
      await browser(`const bytes=Uint8Array.from(atob(${JSON.stringify(base64)}),c=>c.charCodeAt(0)); await call('web/GetFolderByServerRelativePath(decodedurl='+q(${JSON.stringify(folder)})+')/Files/AddUsingPath(decodedurl='+q(${JSON.stringify(leaf)})+',overwrite=false)',{method:'POST',body:bytes,headers:{'Content-Type':${JSON.stringify(file.contentType ?? mimeFor(file.name))}}}); return true;`);
    }
  }
  async function read(base, name) {
    const path = `${base}/${name}`;
    return browser(`const response=await fetch(${JSON.stringify(path)},{cache:'no-store',credentials:'same-origin'}); if(!response.ok||response.redirected)throw new Error('Leitura do arquivo falhou: '+response.status); const bytes=new Uint8Array(await response.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));return {base64:btoa(binary),contentType:response.headers.get('content-type')||''};`);
  }
  return Object.freeze({ tree, createBaseExclusive, ensureFolders, upload, read });
}

export { mimeFor, qPath };
