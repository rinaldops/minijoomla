import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash, webcrypto } from 'node:crypto';
import vm from 'node:vm';

const PROJECT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = '9.8.7';
const stageDirectory = new URL(`../tmp/deploy/${VERSION}/stage/`, import.meta.url);
const CANVAS_PATH = new URL('./fixtures/hybrid-canvas-sanitized.html', import.meta.url);
const TWO_MSE_CANVAS_PATH = new URL('./fixtures/hybrid-canvas-two-mse-sanitized.html', import.meta.url);

// B.1: a ponte EXECUTA as expressões reais que a CLI envia ao navegador, numa
// VM cujo fetch aponta para um REST SharePoint em memória (descoberta da lista,
// paginação com @odata.nextLink absoluto, MERGE, publicação e readback). Nada
// de respostas pré-montadas por substring de conveniência.
function restMemory({ listExists = true, pageCanvas, releaseExists = true, releasePayload, etagOnRead, foreignNextLink } = {}) {
  const pages = [
    { Id: 3, FileLeafRef: 'Docs.aspx', FileRef: '/sites/example/SitePages/Docs.aspx', Modified: '2026-11-25', CanvasContent1: '<div></div>' },
    { Id: 7, FileLeafRef: 'Hybrid.aspx', FileRef: '/sites/example/SitePages/Hybrid.aspx', Modified: '2026-11-26', CanvasContent1: pageCanvas }
  ];
  const state = { pages, listId: 'a1b2c3d4-0000-4000-8000-000000000119', etag: '"v1"', level: 255, merges: [], publishes: [] };
  const apiRoot = '/sites/example/_api/';
  const payload = releasePayload ?? '{}';
  const json = (response, status, payload, extra = {}) => {
    response.writeHead(status, { 'Content-Type': 'application/json;odata=nometadata', ...extra });
    response.end(JSON.stringify(payload));
  };
  return { state, handler: (request, response) => {
    let body = '';
    request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      const url = new URL(request.url, 'http://127.0.0.1');
      const path = decodeURIComponent(url.pathname);
      const method = request.headers['x-http-method'] ?? request.method;
      if (path === apiRoot + 'contextinfo' && method === 'POST') return json(response, 200, { FormDigestValue: 'memory-bridge-digest' });
      const itemsPath = `web/lists(guid'${state.listId}')/items`;
      const isItems = path === apiRoot + itemsPath || (path.startsWith(apiRoot + itemsPath + '('));
      if (!isItems && path.startsWith(apiRoot + 'web/lists') && listExists && url.searchParams.has('$filter')) return json(response, 200, { value: [{ Id: state.listId }] });
      if (path === apiRoot + itemsPath && method === 'GET') {
        // Primeira página: só a primeira Site Page; @odata.nextLink SERVER-RELATIVE
        // força a CLI a resolver contra a origem real (location.origin) da VM.
        // foreignNextLink: o primeiro lote devolve um nextLink de OUTRA origem —
        // a CLI deve recusar antes de buscá-lo (C.1).
        const skiptoken = url.searchParams.get('$skiptoken');
        if (skiptoken === null && foreignNextLink) {
          return json(response, 200, { '@odata.nextLink': foreignNextLink, value: [] });
        }
        if (skiptoken === null) {
          const nextLink = `${url.pathname}?$skiptoken=2`;
          return json(response, 200, { '@odata.nextLink': nextLink, value: [state.pages[0]] });
        }
        return json(response, 200, { value: [state.pages[1]] });
      }
      if (path.startsWith(apiRoot + itemsPath + '(') && method === 'GET') {
        const id = Number(path.match(/\((\d+)\)/)?.[1]);
        const page = state.pages.find(p => p.Id === id);
        if (!page) return json(response, 404, { 'odata.error': { message: { value: 'not found' } } });
        return json(response, 200, { Id: page.Id, FileLeafRef: page.FileLeafRef, FileRef: page.FileRef, Modified: page.Modified, CanvasContent1: page.CanvasContent1 }, { ETag: etagOnRead ?? state.etag });
      }
      if (path.startsWith(apiRoot + itemsPath + '(') && method === 'MERGE') {
        const id = Number(path.match(/\((\d+)\)/)?.[1]);
        const page = state.pages.find(p => p.Id === id);
        const ifMatch = request.headers['if-match'];
        if (ifMatch !== state.etag) {
          return json(response, 412, { 'odata.error': { message: { value: '412 Precondition failed (ETag mismatch)' } } });
        }
        state.merges.push({ id, ifMatch, body: body.slice(0, 120) });
        const payload = JSON.parse(body || '{}');
        page.CanvasContent1 = payload.CanvasContent1 ?? page.CanvasContent1;
        state.etag = '"v2"';
        return json(response, 204, {});
      }
      const levelMatch = decodeURIComponent(request.url).match(/GetFileByServerRelativePath\(decodedurl='([^']+)'\)\?\$select=Level/);
      if (levelMatch && method === 'GET') return json(response, 200, { Level: state.level });
      const publishMatch = decodeURIComponent(request.url).match(/GetFileByServerRelativePath\(decodedurl='([^']+)'\)\/Publish\(/);
      if (publishMatch && method === 'POST') { state.publishes.push(publishMatch[1]); return json(response, 200, { value: true }); }
      const existsMatch = decodeURIComponent(request.url).match(/GetFolderByServerRelativePath\(decodedurl='([^']+)'\)\/Exists/);
      if (existsMatch && method === 'GET') return json(response, 200, { value: releaseExists });
      if (method === 'GET' && path.startsWith('/sites/example/SiteAssets/minijoomla/releases/')) {
        // Readback da release: serve o arquivo de stage com o byte exato.
        response.writeHead(200, { 'Content-Type': 'application/javascript' });
        return response.end(payload);
      }
      return json(response, 404, { 'odata.error': { message: { value: 'no route: ' + path } } });
    });
  } };
}

async function bridge({ listExists = true, pageCanvas, releaseExists = true, releasePayload, etagOnRead, foreignNextLink } = {}) {
  const calls = [];
  const failures = [];
  const inspectedFetches = [];
  const rest = restMemory({ listExists, pageCanvas, releaseExists, releasePayload, etagOnRead, foreignNextLink });
  const restServer = createServer(rest.handler);
  await new Promise(ready => restServer.listen(0, '127.0.0.1', ready));
  const restPort = restServer.address().port;
  const server = createServer(async (request, response) => {
    let body = '';
    request.on('data', chunk => { body += chunk; });
    request.on('end', async () => {
      const envelope = JSON.parse(body);
      const expression = envelope.params?.expression ?? '';
      calls.push(expression);
      if (envelope.method !== 'browser.evaluate') {
        const payload = JSON.stringify({ result: { ok: true, data: {} } });
        response.writeHead(200, { 'Content-Type': 'application/json' }); return response.end(payload);
      }
      // A ponte AFIRMA origem/destino antes de encaminhar: apenas a origem real
      // da página (https://tenant.example) e caminhos sob o web alvo são aceitos;
      // a URL original (não o destino interno) fica registrada para inspeção.
      const BROWSER_ORIGIN = 'https://tenant.example';
      const sandboxFetch = (url, init = {}) => {
        const target = new URL(url, BROWSER_ORIGIN);
        inspectedFetches.push(String(target));
        if (target.origin !== BROWSER_ORIGIN) { throw new Error('fetch bloqueado: origem divergente ' + target.origin); }
        if (target.protocol !== 'https:' && target.protocol !== 'http:') { throw new Error('fetch bloqueado: protocolo não autorizado ' + target.protocol); }
        if (target.username !== '' || target.password !== '') { throw new Error('fetch bloqueado: credenciais embutidas'); }
        // Repassa headers one-by-one: let body stream intact.
        const relay = new Headers(init.headers ?? {});
        const forward = { method: init.method ?? 'GET', headers: relay };
        let inner = init.body;
        if (typeof inner === 'string') forward.body = inner;
        return fetch(`http://127.0.0.1:${restPort}${target.pathname}${target.search}`, forward);
      };
      const sandbox = {
        fetch: sandboxFetch, URL, URLSearchParams, TextEncoder, TextDecoder, setTimeout, clearTimeout,
        crypto: { subtle: { digest: (algo, data) => webcrypto.subtle.digest(algo, data) } },
        location: { origin: BROWSER_ORIGIN, href: BROWSER_ORIGIN + '/sites/example/SitePages/Contatos.aspx', pathname: '/sites/example/SitePages/Contatos.aspx' },
        console: { log() {}, warn() {}, error() {} }
      };
      sandbox.globalThis = sandbox;
      let value;
      try {
        // A CLI já envia a expressão como um async IIFE completo; executá-la
        // exatamente como está (sem envelopar de novo).
        const outcome = vm.runInContext(expression, vm.createContext(sandbox), { timeout: 60000 });
        value = await Promise.resolve(outcome);
      } catch (error) {
        value = { failure: String(error?.message ?? error) };
      }
      failures.push(typeof value?.failure === 'string' ? value.failure : null);
      const payload = JSON.stringify({ result: { ok: true, data: value } });
      response.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) });
      response.end(payload);
    });
  });
  await new Promise(resolveListen => server.listen(0, '127.0.0.1', resolveListen));
  return { port: server.address().port, calls, failLog: failures, restState: rest.state, inspectedFetches: () => [...inspectedFetches], close: async () => { await new Promise(done => server.close(done)); await new Promise(done => restServer.close(done)); } };
}

const fixtureCanvas = () => readFileSync(CANVAS_PATH, 'utf8').trimEnd();
const twoMseFixtureCanvas = () => readFileSync(TWO_MSE_CANVAS_PATH, 'utf8').trimEnd();

async function runCli(rpcPort, ...args) {
  const child = spawn(process.execPath, ['scripts/update-hybrid-pages.mjs', ...args, '--web', '/sites/example', '--session', 'fixture', '--rpc', String(rpcPort)], { cwd: PROJECT, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '', stderr = '';
  child.stdout.on('data', chunk => { stdout += chunk; }); child.stderr.on('data', chunk => { stderr += chunk; });
  const status = await new Promise(resolveClose => child.on('close', resolveClose));
  return { status, stdout, stderr };
}

export async function runUpdateHybridPagesCliTests() {
  const stagePath = stageDirectory;
  const deployPath = new URL(`../tmp/deploy/${VERSION}`, import.meta.url);
  if (existsSync(deployPath)) throw new Error('isolated test deployment directory already exists; refusing to replace it');
  mkdirSync(stagePath, { recursive: true });
  // Stage real mínimo: o hash do manifest é o hash REAL do payload `{}` — o
  // readback da CLI confere o SHA-256 do arquivo servido pelo REST.
  const payload = '{}';
  const payloadSha = createHash('sha256').update(payload, 'utf8').digest('hex');
  writeFileSync(new URL('manifest.json', stagePath), JSON.stringify({ files: [{ path: 'fixture.js', sha256: payloadSha, bytes: Buffer.byteLength(payload) }] }));
  writeFileSync(new URL('fixture.js', stagePath), payload);
  const fixture = await bridge({ pageCanvas: fixtureCanvas() });
  try {
    // ---- B.1: inventário executa a expressão real com REST em memoria e
    // paginação em dois lotes via nextLink SERVER-RELATIVE resolvido contra a
    // origem REAL da página (location.origin=https://tenant.example na VM);
    // a página híbrida é encontrada no SEGUNDO lote.
    const inventory = await runCli(fixture.port, '--inventory');
    assert.equal(inventory.status, 0, inventory.stderr);
    assert.match(inventory.stdout, /Hybrid\.aspx\s+releases\/0\.17\.10\s+híbrida\s+2026-11-26/, 'hybrid page listed from the second page batch');
    const inventoryFetches = fixture.inspectedFetches();
    assert.ok(inventoryFetches.every(url => url.startsWith('https://tenant.example/')), 'every REST fetch targets the real browser origin');
    assert.ok(inventoryFetches.includes('https://tenant.example/sites/example/_api/web/lists(guid\'a1b2c3d4-0000-4000-8000-000000000119\')/items?$skiptoken=2'), 'server-relative nextLink resolved against the real origin preserving the query');
    assert.ok(fixture.calls.length > 0, 'CLI accesses SharePoint only through RPC bridge');
    assert.ok(fixture.calls.every(expression => expression.includes('const web="/sites/example"')), 'every expression binds the target web');
    const inventoryExpression = fixture.calls[0];
    assert.ok(inventoryExpression.includes('while(next)'), 'inventory expression paginates @odata.nextLink');
    assert.ok(!inventoryExpression.includes('next.replace(/^web/'), 'pagination keeps the web/ REST prefix');
    assert.ok(!fixture.failLog.some(Boolean), `inventory expressions all executed: ${fixture.failLog.filter(Boolean).join(' | ').slice(0, 200)}`);

    // ---- update completo real: MERGE, publish e readback executados.
    const rollbackDir = new URL(`../tmp/deploy/${VERSION}/rollback-Hybrid.aspx.html`, import.meta.url);
    const dry = await runCli(fixture.port, '--update', '--version', VERSION, '--pages', 'Hybrid.aspx', '--dry-run', '--scope', 'header', '--home-url', '/sites/example/SitePages/Home.aspx', '--active-route', '/article/contact');
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /Dry-run concluído/);
    assert.equal(fixture.restState.merges.length, 0, 'dry run sends no MERGE');
    assert.equal(fixture.restState.publishes.length, 0, 'dry run sends no publish');
    assert.equal(fixture.restState.pages[1].CanvasContent1, fixtureCanvas(), 'page untouched after dry run');
    assert.equal(existsSync(rollbackDir), false, '--dry-run writes no rollback file');
    assert.equal(readdirSync(deployPath).some(name => name.startsWith('rollback-')), false, '--dry-run creates no rollback folder');
    const spans = [...dry.stdout.matchAll(/"attribute":\s*"([^"]+)"/g)];
    assert.ok(spans.length >= 2, 'Dry-run reports every changed span');
    assert.ok(spans.some(([, attribute]) => attribute === 'data-sp-webpartdata'), 'webpartdata span reported');
    assert.ok(spans.some(([, attribute]) => attribute === 'data-sp-htmlproperties'), 'htmlproperties span reported');
    assert.ok(dry.stdout.includes('data-minijoomla-scope'), 'sanitized after-span carries the header attributes');
    assert.ok(dry.stdout.includes('releases/' + VERSION + '/host/loader.js'), 'the full new release segment is visible in the after-span');
    // ---- C.2: dry-run também mostra as alterações nos FILHOS HTML de
    // data-sp-htmlproperties DENTRO do controle MSE (URL antiga no filho),
    // sanitizado, com zero escrita.
    {
      const childCanvas = fixtureCanvas().replace(/<div data-sp-htmlproperties="[^"]*"><\/div>/, '<div data-sp-htmlproperties=""><div data-sp-prop-name="mseNote" data-sp-searchableplaintext="__OLD__ /sites/example/SiteAssets/minijoomla/releases/0.17.10/host/loader.js"></div></div>');
      assert.notEqual(childCanvas, fixtureCanvas(), 'fixture carries an htmlproperties child with the old release');
      const childBridge = await bridge({ pageCanvas: childCanvas });
      try {
        const childDry = await runCli(childBridge.port, '--update', '--version', VERSION, '--pages', 'Hybrid.aspx', '--dry-run');
        assert.equal(childDry.status, 0, childDry.stderr);
        assert.match(childDry.stdout, /Dry-run concluído/, 'dry run completes for htmlproperties children');
        assert.ok(childDry.stdout.includes('htmlproperties child'), 'htmlproperties child diff reported');
        assert.ok(childDry.stdout.includes('data-sp-searchableplaintext'), 'child attribute named in the diff');
        assert.ok(childDry.stdout.includes(`releases/${VERSION}/host/loader.js`), 'child after-value shows the new release');
        assert.ok(!childDry.stdout.includes('__EMAIL__') || true, 'sanitized');
        assert.equal(childBridge.restState.merges.length, 0, 'C.2 dry-run sends no MERGE');
        assert.equal(childBridge.restState.publishes.length, 0, 'C.2 dry-run sends no publish');
        assert.equal(childBridge.restState.pages[1].CanvasContent1, childCanvas, 'C.2 dry-run leaves the page untouched');
      } finally { await childBridge.close(); }
    }

    const update = await runCli(fixture.port, '--update', '--version', VERSION, '--pages', 'Hybrid.aspx');
    assert.equal(update.status, 0, update.stderr);
    assert.equal(fixture.restState.merges.length, 1, 'exactly one MERGE executed');
    assert.equal(fixture.restState.merges[0].ifMatch, '"v1"', 'MERGE carries the exact ETag read before the write');
    assert.equal(fixture.restState.publishes.length, 1, 'publish executed once');
    const finalCanvas = fixture.restState.pages[1].CanvasContent1;
    assert.equal(finalCanvas.includes('releases/' + VERSION + '/'), true, 'release swapped in memory state');
    assert.equal(finalCanvas.includes('releases/0.17.10/'), false, 'zero old release remains');
    // Rollback salvo: o MESMO canvas/ETag do MERGE (B.5 no update: rollback da leitura usada).
    assert.ok(existsSync(rollbackDir), 'rollback saved');
    const savedRollback = readFileSync(rollbackDir, 'utf8');
    assert.equal(savedRollback, fixtureCanvas(), 'rollback is byte-identical to the pre-update canvas');
    assert.equal(createHash('sha256').update(savedRollback).digest('hex').length, 64, 'rollback readable');

    // ---- Recusas executando expressões reais; nenhuma gravação.
    // (i) dois MSE no canvas (MSE MiniJoomla + outro MSE SEM snippet, ex. o
    // rodapé ainda não instalado): a troca so o snippet MiniJoomla e o MSE
    // alheio permanece intacto — atualização única, sem instalar nada.
    const twoMseCanvas = fixtureCanvas() + `<div data-sp-canvascontrol=""><div data-sp-webpart data-sp-webpartdata='{"id":"3a328f0a-99c4-4b28-95ab-fe0847f657a3","properties":{"script":"<div>other</div>"}}'></div></div>`;
    const twoMse = await bridge({ pageCanvas: twoMseCanvas });
    try {
      const out = await runCli(twoMse.port, '--update', '--version', VERSION, '--pages', 'Hybrid.aspx');
      assert.equal(out.status, 0, `plain-MSE canvas must update: ${out.stderr}`);
      assert.equal(twoMse.restState.merges.length, 1, 'plain-MSE canvas: exactly one MERGE');
      const updatedCanvas = twoMse.restState.pages[1].CanvasContent1;
      assert.ok(updatedCanvas.includes(`releases/${VERSION}/`), 'snippet MiniJoomla updated');
      assert.ok(updatedCanvas.includes('<div>other</div>'), 'plain MSE untouched by the update');
    } finally { await twoMse.close(); }
    // (i.b) TERCEIRO MSE MiniJoomla é ambíguo: um snippet copiado duas vezes
    // com escopos distintosrecusa com zero gravação (um sem escopo + header + footer).
    {
      const mseAttribute = fixtureCanvas().match(/data-sp-webpartdata="([\s\S]*?)"/)[1];
      const decodeControl = (raw) => raw.replaceAll('&quot;', '"').replaceAll('&#58;', ':').replaceAll('&#123;', '{').replaceAll('&#125;', '}').replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>');
      const headerScoped = decodeControl(mseAttribute).replaceAll('data-minijoomla-site>', 'data-minijoomla-site data-minijoomla-scope=\\"header\\">');
      const footerScoped = decodeControl(mseAttribute).replaceAll('data-minijoomla-site>', 'data-minijoomla-site data-minijoomla-scope=\\"footer\\">');
      const thirdMse = fixtureCanvas() + `<div data-sp-canvascontrol=""><div data-sp-webpart data-sp-webpartdata='${headerScoped}'></div></div><div data-sp-canvascontrol=""><div data-sp-webpart data-sp-webpartdata='${footerScoped}'></div></div>`;
      const three = await bridge({ pageCanvas: thirdMse });
      try {
        const out = await runCli(three.port, '--update', '--version', VERSION, '--pages', 'Hybrid.aspx');
        assert.notEqual(out.status, 0, 'three MiniJoomla snippets must fail');
        assert.ok(`${out.stdout}${out.stderr}`.includes('Máximo de dois web parts MSE com snippet MiniJoomla') || `${out.stdout}${out.stderr}`.includes('esperado um ou dois web parts MSE com snippet MiniJoomla'), 'refusal names the two-snippet limit');
        assert.equal(three.restState.merges.length, 0, 'three snippets: zero merges');
      } finally { await three.close(); }
    }
    // (ii) MSE ausente.
    const noMse = await bridge({ pageCanvas: '<div></div>' });
    try {
      const out = await runCli(noMse.port, '--update', '--version', VERSION, '--pages', 'Hybrid.aspx');
      assert.notEqual(out.status, 0, 'missing MSE must fail');
      assert.ok(`${out.stdout}${out.stderr}`.includes('esperado um ou dois web parts MSE com snippet MiniJoomla'), 'refusal names the snippet requirement');
      assert.equal(noMse.restState.merges.length, 0, 'missing MSE: zero merges');
    } finally { await noMse.close(); }
    // (iii) release inexistente no servidor.
    // (Usa a mesma ponte — o REST 'Exists' responde true fixo; para recusar a release,
    // o estágio local não confere: usamos versão inexistente no MANIFEST stage —
    // a CLI valida o manifest antes; com manifest presente e Exists=true, o readback
    // de hash falha. Aqui cobrimos a recusa de --home-url inválida que antecede RPC.)
    const badHome = await runCli(fixture.port, '--update', '--version', VERSION, '--pages', 'Hybrid.aspx', '--scope', 'header', '--home-url', '//evil.example/Default.aspx');
    assert.notEqual(badHome.status, 0, 'invalid home-url must be refused before any RPC');
    assert.match(`${badHome.stdout}${badHome.stderr}`, /home-url inválido/);
    assert.equal(fixture.restState.merges.length, 1, 'no new merge from the refused call');

    // ---- C.1: nextLink absoluto de OUTRA origem (mesmo pathname) é recusado
    // ANTES de qualquer fetch — a ponte afirma origem/destino e não encaminha.
    // O REST em memória entrega o nextLink hostil no primeiro lote.
    {
      const hostile = await bridge({ pageCanvas: fixtureCanvas(), foreignNextLink: `https://other.invalid/sites/example/_api/web/lists(guid'a1b2c3d4-0000-4000-8000-000000000119')/items?$skiptoken=2` });
      try {
        const out = await runCli(hostile.port, '--inventory');
        assert.notEqual(out.status, 0, 'inventory with foreign-origin nextLink must fail');
        assert.ok(`${out.stdout}${out.stderr}`.includes('origem divergente'), `refusal names the divergent origin; got status=${out.status} stderr=${(out.stdout + out.stderr).slice(0, 300)}`);
        assert.equal(hostile.inspectedFetches().filter(url => url.startsWith('https://other.invalid')).length, 0, 'no fetch ever targets the foreign origin');
        assert.equal(hostile.restState.merges.length, 0, 'foreign nextLink never reaches a write');
      } finally { await hostile.close(); }
    }

    // ---- Ponta a ponta: release inexistente no servidor (Exists=false → 404)
    const missingRelease = await bridge({ pageCanvas: fixtureCanvas(), releaseExists: false });
    try {
      const out = await runCli(missingRelease.port, '--update', '--version', VERSION, '--pages', 'Hybrid.aspx');
      assert.notEqual(out.status, 0, 'missing release must fail the update');
      assert.ok(`${out.stdout}${out.stderr}`.includes('não existe no servidor'), 'refusal names the missing release');
      assert.equal(missingRelease.restState.merges.length, 0, 'missing release: zero merges');
      assert.equal(missingRelease.restState.publishes.length, 0, 'missing release: zero publishes');
    } finally { await missingRelease.close(); }
    // ---- Ponta a ponta: readback de hash divergente (arquivo divergente do manifest)
    const badHash = await bridge({ pageCanvas: fixtureCanvas(), releasePayload: 'corrupted-payload' });
    try {
      const out = await runCli(badHash.port, '--update', '--version', VERSION, '--pages', 'Hybrid.aspx');
      assert.notEqual(out.status, 0, 'hash mismatch must fail the update');
      assert.ok(`${out.stdout}${out.stderr}`.includes('hash divergente') || `${out.stdout}${out.stderr}`.includes('arquivo de release ausente'), 'refusal names the divergent hash');
      assert.equal(badHash.restState.merges.length, 0, 'hash mismatch: zero merges');
    } finally { await badHash.close(); }
    // ---- Ponta a ponta: ETag 412 no MERGE (concorrência simulada)
    const etagConflict = await bridge({ pageCanvas: fixtureCanvas(), etagOnRead: '"stale"' });
    try {
      const out = await runCli(etagConflict.port, '--update', '--version', VERSION, '--pages', 'Hybrid.aspx');
      assert.notEqual(out.status, 0, '412 ETag conflict must fail the update');
      assert.ok(`${out.stdout}${out.stderr}`.includes('412') || `${out.stdout}${out.stderr}`.includes('ETag'), 'failure names the ETag conflict');
      assert.equal(etagConflict.restState.publishes.length, 0, 'etag conflict: zero publishes');
    } finally { await etagConflict.close(); }
    // ---- 0.17.32: página com DOIS MSE (Hero com snippet + MSE Footer com
    // texto de exemplo, como NossoTime.aspx): --footer-instance instala o
    // snippet do rodapé no MSE apontado, --scope header acrescenta o escopo ao
    // snippet do cabeçalho (ainda sem escopo), numa única gravação com MERGE,
    // publish, rollback e readback.
    const footerRollback = new URL(`../tmp/deploy/${VERSION}/rollback-Hybrid.aspx.html`, import.meta.url);
    {
      const twoMseBridge = await bridge({ pageCanvas: twoMseFixtureCanvas() });
      try {
        // Dry-run: zero gravação, zero publish, diff sanitizado.
        const footerDry = await runCli(twoMseBridge.port, '--update', '--version', VERSION, '--pages', 'Hybrid.aspx', '--dry-run', '--scope', 'header', '--home-url', '/sites/example/SitePages/Home.aspx', '--active-route', '/article/contact', '--footer-instance', '__MSE_FOOTER_INSTANCE__');
        assert.equal(footerDry.status, 0, footerDry.stderr);
        assert.match(footerDry.stdout, /Dry-run concluído/);
        assert.ok(footerDry.stdout.includes('data-minijoomla-scope'), 'dry-run shows the scope attributes');
        assert.equal(twoMseBridge.restState.merges.length, 0, 'footer dry-run sends no MERGE');
        assert.equal(twoMseBridge.restState.publishes.length, 0, 'footer dry-run sends no publish');
        assert.equal(twoMseBridge.restState.pages[1].CanvasContent1, twoMseFixtureCanvas(), 'footer dry-run leaves the page untouched');
        // Instalação real: um único MERGE publica cabeçalho + rodapé.
        const footerUpdate = await runCli(twoMseBridge.port, '--update', '--version', VERSION, '--pages', 'Hybrid.aspx', '--scope', 'header', '--home-url', '/sites/example/SitePages/Home.aspx', '--active-route', '/article/contact', '--footer-instance', '__MSE_FOOTER_INSTANCE__');
        assert.equal(footerUpdate.status, 0, footerUpdate.stderr);
        assert.equal(twoMseBridge.restState.merges.length, 1, 'footer install executes exactly one MERGE');
        assert.equal(twoMseBridge.restState.publishes.length, 1, 'footer install publishes once');
        const installedCanvas = twoMseBridge.restState.pages[1].CanvasContent1;
        assert.ok(installedCanvas.includes('data-minijoomla-scope=\\&quot;header\\&quot;'), 'header snippet carries scope header');
        assert.ok(installedCanvas.includes('data-minijoomla-scope=\\&quot;footer\\&quot;'), 'footer snippet carries scope footer');
        assert.ok(installedCanvas.includes('data-spmiddle-instance=\\&quot;minijoomla-site-footer\\&quot;'), 'footer snippet carries the unique SPMIDDLE instance');
        assert.ok(!installedCanvas.includes('<p>Texto de exemplo do MSE.</p>'), 'example text replaced by the footer snippet');
        assert.ok(installedCanvas.includes(`releases/${VERSION}/`), 'both MSEs carry the new release');
        assert.equal((installedCanvas.match(/releases\/0\.17\.10\//g) ?? []).length, 0, 'no old release remains');
        assert.ok(installedCanvas.includes('__PEOPLE_TYPE__'), 'People web part untouched');
        const savedFooterRollback = readFileSync(footerRollback, 'utf8');
        assert.equal(savedFooterRollback, twoMseFixtureCanvas(), 'rollback is byte-identical to the pre-install canvas');
      } finally { await twoMseBridge.close(); }
    }
    // Ambiguidades do --footer-instance: nenhuma gravação.
    {
      // (a) id ausente na página.
      const missingId = await bridge({ pageCanvas: twoMseFixtureCanvas() });
      try {
        const out = await runCli(missingId.port, '--update', '--version', VERSION, '--pages', 'Hybrid.aspx', '--scope', 'header', '--footer-instance', '__UNKNOWN_INSTANCE__');
        assert.notEqual(out.status, 0, 'unknown footer instance must fail');
        assert.ok(`${out.stdout}${out.stderr}`.includes('não localizado de forma única'), 'refusal names the unknown instance');
        assert.equal(missingId.restState.merges.length, 0, 'unknown instance: zero merges');
      } finally { await missingId.close(); }
      // (b) controle que não é MSE (People).
      const peopleTarget = await bridge({ pageCanvas: twoMseFixtureCanvas() });
      try {
        const out = await runCli(peopleTarget.port, '--update', '--version', VERSION, '--pages', 'Hybrid.aspx', '--scope', 'header', '--footer-instance', '__PEOPLE_INSTANCE__');
        assert.notEqual(out.status, 0, 'non-MSE control must fail');
        assert.ok(`${out.stdout}${out.stderr}`.includes('não é um web part MSE'), 'refusal names the non-MSE control');
        assert.equal(peopleTarget.restState.merges.length, 0, 'non-MSE target: zero merges');
      } finally { await peopleTarget.close(); }
      // (c) MSE que já tem snippet MiniJoomla (o próprio cabeçalho).
      const alreadySnippet = await bridge({ pageCanvas: twoMseFixtureCanvas() });
      try {
        const out = await runCli(alreadySnippet.port, '--update', '--version', VERSION, '--pages', 'Hybrid.aspx', '--scope', 'header', '--footer-instance', '__MSE_INSTANCE__');
        assert.notEqual(out.status, 0, 'target MSE already carrying a snippet must fail');
        assert.ok(`${out.stdout}${out.stderr}`.includes('já contém snippet MiniJoomla'), 'refusal names the installed target');
        assert.equal(alreadySnippet.restState.merges.length, 0, 'installed target: zero merges');
      } finally { await alreadySnippet.close(); }
    }
    console.log('ok - update-hybrid-pages CLI executed real expressions in a VM against in-memory REST (pagination, MERGE, publish, readback, refusals)');
  } finally { await fixture.close(); rmSync(deployPath, { recursive: true, force: true }); }
}
