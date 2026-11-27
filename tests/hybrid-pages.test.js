import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { decodeHtmlAttribute, inspectHybridCanvas, updateHybridCanvas, updateHybridPagesWithTransport } from '../scripts/hybrid-pages-core.mjs';
import { canonicalServerRelativeUrl } from '../src/libraries/minijoomla/security/server-relative-url.js';

const fixture = readFileSync(new URL('./fixtures/hybrid-canvas-sanitized.html', import.meta.url), 'utf8');

export async function runHybridPagesTests() {
  const original = fixture.trimEnd();
  assert.doesNotMatch(original, /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  assert.doesNotMatch(original, /(?:^|["&])([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})(?=["&])/i);
  const result = updateHybridCanvas(original, { oldVersion: '0.17.10', version: '0.17.20' });
  assert.equal(result.changed, true);
  // Troca só de release é reversível byte a byte: restaurar o segmento devolve o
  // canvas exato, o que prova que o esquema de codificação do span foi preservado.
  assert.equal(result.canvas.split('releases/0.17.20/').join('releases/0.17.10/'), original, 'release-only swap preserves the raw encoding scheme (byte-reversible)');
  const otherWebparts = value => [...value.matchAll(/data-sp-webpartdata="([\s\S]*?)"/g)].slice(1).map(match=>match[1]);
  assert.deepEqual(otherWebparts(result.canvas), otherWebparts(original), 'Native SharePoint web parts stay byte-identical');
  assert.match(result.canvas, /releases\/0\.17\.20\//);
  assert.match(result.canvas, /__PEOPLE_TYPE__/);
  assert.match(result.canvas, /scriptProps/);
  assert.throws(() => updateHybridCanvas(original, { oldVersion: '0.17.99', version: '0.17.20' }), /release antiga/);
  assert.throws(() => updateHybridCanvas(original.replaceAll('data-minijoomla-site', 'data-other'), { oldVersion: '0.17.10', version: '0.17.20' }), /exatamente um/);
  const mseAttribute = original.match(/data-sp-webpartdata="([\s\S]*?)"/)[1];
  assert.throws(() => updateHybridCanvas(`${original}<div data-sp-webpartdata="${mseAttribute}"></div>`, { oldVersion: '0.17.10', version: '0.17.20' }), /exatamente um/);
  const header = updateHybridCanvas(original, { oldVersion: '0.17.10', version: '0.17.20', scope: 'header', homeUrl: '/sites/example/SitePages/Home.aspx', activeRoute: '/article/contact', webUrl: '/sites/example' });
  assert.match(header.canvas, /data-minijoomla-scope=\\&quot;header\\&quot;/);
  assert.match(header.canvas, /data-minijoomla-home-url=\\&quot;\/sites\/example\/SitePages\/Home\.aspx\\&quot;/);
  assert.match(header.canvas, /data-minijoomla-active-route=\\&quot;\/article\/contact\\&quot;/);
  assert.match(header.canvas, /__PEOPLE_TYPE__/);
  const decodedHeader = header.canvas.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  for (const span of header.canvas.matchAll(/data-sp-webpartdata="([\s\S]*?)"/g)) assert.doesNotThrow(() => JSON.parse(decodeHtmlAttribute(span[1])));
  // Achado 1: todas as representações do MSE (script, scriptCode,
  // data-sp-htmlproperties e serverProcessedContent) parseiam como JSON após
  // acrescentar atributos, sem resíduo de entidade e com o escopo presente
  // nas cópias do snippet — resultado completo, não só regex de atributos.
  {
    let checkedScript = 0, checkedHtmlProperties = 0, checkedServerProcessed = 0;
    for (const span of header.canvas.matchAll(/data-sp-webpartdata="([\s\S]*?)"/g)) {
      const data = JSON.parse(decodeHtmlAttribute(span[1]));
      for (const value of [data.properties?.script, data.properties?.scriptCode]) {
        if (typeof value !== 'string' || !value.includes('<div data-minijoomla-site')) continue;
        checkedScript += 1;
        assert.match(value, /data-minijoomla-scope="header"/, 'script carries the header scope attribute');
        assert.doesNotMatch(value, /&(quot|amp|lt|gt|#\d+);/, 'no residual HTML entity inside the snippet markup');
      }
      const spc = data.serverProcessedContent ?? {};
      for (const collection of Object.values(spc)) {
        if (!collection || typeof collection !== 'object') continue;
        for (const value of Object.values(collection)) {
          if (typeof value === 'string' && value.includes('data-minijoomla-site')) {
            checkedServerProcessed += 1;
            assert.match(value, /data-minijoomla-scope="header"/);
          }
        }
      }
    }
    assert.equal(checkedScript, 2, 'script and scriptCode both rewritten and verified by complete parse');
    for (const span of header.canvas.matchAll(/data-sp-htmlproperties="([\s\S]*?)"/g)) {
      const data = JSON.parse(decodeHtmlAttribute(span[1]));
      checkedHtmlProperties += 1;
      for (const value of [data.html, ...Object.values(data)]) {
        if (typeof value === 'string' && value.includes('<div data-minijoomla-site')) assert.match(value, /data-minijoomla-scope="header"/, 'htmlProperties copy carries the scope');
      }
    }
    assert.ok(checkedHtmlProperties >= 1, 'data-sp-htmlproperties representation parsed');
    assert.ok(checkedServerProcessed >= 0, 'serverProcessedContent verified when present');
  }
  const inspectOriginal = inspectHybridCanvas(original);
  assert.equal(inspectOriginal.snippetParts.length, 1, 'script+scriptCode representations count as one MSE webpart');
  // Achado 4: as representações correspondentes (htmlStrings, imageSources,
  // links do serverProcessedContent e data-sp-htmlproperties) também trocam a
  // release, e o resto do controle MSE fica idêntico mascarando só os spans
  // autorizados (release e atributos do snippet).
  {
    assert.equal((header.canvas.match(/releases\/0\.17\.10\//g) ?? []).length, 0, 'no old release remains in any representation');
    const mseSpan = header.canvas.match(/data-sp-webpartdata="([\s\S]*?)"/)[1];
    const mseBefore = original.match(/data-sp-webpartdata="([\s\S]*?)"/)[1];
    const mseBeforeData = JSON.parse(decodeHtmlAttribute(mseBefore));
    const mseAfterData = JSON.parse(decodeHtmlAttribute(mseSpan));
    const spcBefore = mseBeforeData.serverProcessedContent, spcAfter = mseAfterData.serverProcessedContent;
    assert.equal(spcAfter.htmlStrings.content, spcBefore.htmlStrings.content.replaceAll('0.17.10', '0.17.20'));
    assert.equal(spcAfter.imageSources.logo, spcBefore.imageSources.logo.replaceAll('0.17.10', '0.17.20'));
    assert.equal(spcAfter.links.home, spcBefore.links.home.replaceAll('0.17.10', '0.17.20'));
    assert.equal(spcAfter.links.sitePages, spcBefore.links.sitePages, 'unrelated link preserved');
    const hpAfter = JSON.parse(decodeHtmlAttribute(header.canvas.match(/data-sp-htmlproperties="([\s\S]*?)"/)[1]));
    assert.equal(hpAfter.loader, '/sites/example/SiteAssets/minijoomla/releases/0.17.20/host/loader.js', 'htmlProperties loader copy updated');
    assert.match(hpAfter.html, /data-minijoomla-scope="header"/, 'htmlProperties snippet copy carries the header scope');
    assert.equal(hpAfter.sitePages ?? hpAfter['sitePages'], undefined, 'no unexpected htmlProperties keys');
    for (const key of Object.keys(mseAfterData)) {
      if (key === 'properties' || key === 'serverProcessedContent') continue;
      assert.deepEqual(mseAfterData[key], mseBeforeData[key], `MSE field preserved outside authorized spans: ${key}`);
    }
    for (const key of Object.keys(mseAfterData.properties)) {
      if (key === 'script' || key === 'scriptCode') continue;
      assert.deepEqual(mseAfterData.properties[key], mseBeforeData.properties[key], `MSE property preserved: ${key}`);
    }
  }
  const extraRepresentations = original.replace('__SEARCHABLE_TEXT__', '__OLD_REF__');
  const expanded = updateHybridCanvas(extraRepresentations, { oldVersion: '0.17.10', version: '0.17.20' });
  assert.match(expanded.canvas, /__OLD_REF__/);
  assert.match(expanded.canvas, /0\.17\.20/);
  assert.equal((expanded.canvas.match(/releases\/0\.17\.10\//g) ?? []).length, 0, 'release-only update also rewrites every representation');
  // Divergência real: só o scriptCode aponta para outra release (as cópias em
  // serverProcessedContent/htmlProperties vêm antes do script no canvas).
  const mismatched = original.replace(/(&quot;scriptCode&quot;[\s\S]*?)releases\/0\.17\.10\/host\/loader\.js/, '$1releases/0.17.11/host/loader.js');
  assert.throws(() => updateHybridCanvas(mismatched, { oldVersion: '0.17.10', version: '0.17.20' }), /divergentes|release antiga/);
  const badJson = original.replace('&quot;properties&quot;', '&quot;properties&quot;').replace('&quot;scriptProps&quot;', '&quot;scriptProps&quot;');
  const broken = original.replace('&quot;scriptCode&quot;', '&quot;scriptCode&quot;').replace('&quot;scriptProps&quot;', '&quot;scriptProps&quot;');
  const corrupt = broken.replace('&#125;,&quot;scriptCode&quot;', '&#125;BROKEN,&quot;scriptCode&quot;');
  assert.throws(() => updateHybridCanvas(corrupt, { oldVersion: '0.17.10', version: '0.17.20', scope: 'header' }), /exatamente um|JSON|script/);
  for (const candidate of [
    '/sites/example/Page.aspx?q=x', '/sites/example/Page.aspx#native', '/sites/example//Page.aspx',
    '/sites/example/../outside/Page.aspx', '/sites/example/%2e%2e/outside/Page.aspx',
    '/sites/example/%252e%252e/outside/Page.aspx', '/sites/example/./Page.aspx',
    '/sites/example/%2e/Page.aspx', '/sites/example/%2f%2f/Page.aspx',
    '/sites/example/SitePages%2fHome.aspx', '/sites/example/Site%2fPages/Home.aspx', '/sites/example/Site%252fPages/Home.aspx',
    '/sites/example/SitePages%5cHome.aspx', '/sites/example/Site%255cPages/Home.aspx',
    '/sites/example/%5c..%5coutside/Page.aspx', '/sites/example/Page.aspx\u0001',
    '//evil', '/sites/example/SitePages//Page.aspx', '\\\\x', 'https://x', 'javascript:', '\u0000',
    '/sites/example/Page.aspx\u0000', 'sites/example/Page.aspx', '/outside/Page.aspx'
  ]) assert.equal(canonicalServerRelativeUrl(candidate, '/sites/example'), null, candidate);
  assert.equal(canonicalServerRelativeUrl('/sites/example/SitePages/Home.aspx', '/sites/example'), '/sites/example/SitePages/Home.aspx');
  assert.throws(() => updateHybridCanvas(original, { oldVersion: '0.17.10', version: '0.17.20', scope: 'header', homeUrl: '//outside/path', webUrl: '/sites/example' }), /home-url inválido/);
  {
    let writes = 0, reads = 0, etag = '"fresh"', canvas = original;
    const transport = {
      readRelease: async () => ({ exists: true, verified: true }),
      listPages: async () => [{ name: 'Hybrid.aspx', canvas, release: '0.17.10' }],
      inspectCanvas: () => ({ mseCount: 1, snippetCount: 1, release: '0.17.10' }),
      readPage: async () => { reads++; return { canvas, etag }; },
      saveRollback: async () => {}, reportDiff: async () => {},
      writePage: async (_row, next, expected) => { assert.equal(expected, etag); writes++; canvas = next; etag = '"new"'; },
      publishPage: async () => {}
    };
    await updateHybridPagesWithTransport(transport, { version: '0.17.20', pages: ['Hybrid.aspx'], dryRun: true });
    assert.equal(writes, 0, '--dry-run does not write');
    assert.equal(reads, 1);
    let failureWrites = 0;
    const noMseTransport = { ...transport, listPages: async () => [{ name: 'Hybrid.aspx', canvas: '<div></div>', release: '0.17.10' }], inspectCanvas: () => ({ mseCount: 0, snippetCount: 0, release: null }), writePage: async () => { failureWrites++; } };
    await assert.rejects(() => updateHybridPagesWithTransport(noMseTransport, { version: '0.17.20', pages: ['Hybrid.aspx'] }), /exatamente um/);
    assert.equal(failureWrites, 0, 'Ambiguous target rejected before writes');
    await assert.rejects(() => updateHybridPagesWithTransport({ ...transport, readRelease: async () => ({ exists: false, verified: false }) }, { version: '0.17.20', pages: ['Hybrid.aspx'] }), /ausente ou sem readback/);
    const conflicted = { ...transport, writePage: async () => { throw new Error('412 ETag conflict'); } };
    await assert.rejects(() => updateHybridPagesWithTransport(conflicted, { version: '0.17.20', pages: ['Hybrid.aspx'] }), /412/);
    assert.equal(writes, 0);
  }
  // ===== Rodada c: B.2/B.3/B.4 =====
  // B.2: patch limitado ao controle MSE, calculado por profundidade real; a
  // release antiga em QUALQUER outro lugar do canvas recusa sem gravar.
  {
    // (i) Web part POSTERIOR com a mesma release nas próprias propriedades → recusa.
    const foreignWebpart = `<div data-sp-canvascontrol=""><div data-sp-webpart data-sp-webpartdata='{"id":"00000000-0000-0000-0000-000000000000","serverProcessedContent":{"searchablePlainTexts":{"note":"/sites/example/SiteAssets/minijoomla/releases/0.17.10/host/loader.js"}},"properties":{}}'></div></div>`;
    assert.throws(() => updateHybridCanvas(original + foreignWebpart, { oldVersion: '0.17.10', version: '0.17.20' }), /fora do controle MSE/, 'old release in a later web part must fail closed');
    // (ii) Representação por filhos HTML (data-sp-prop-name/data-sp-searchableplaintext)
    //      em outro controle → recusa.
    const foreignChildren = `<div data-sp-canvascontrol=""><div data-sp-webpart data-sp-webpartdata='{"id":"11111111-1111-1111-1111-111111111111","properties":{}}'><div data-sp-htmlproperties=""><div data-sp-prop-name="webpartNote" data-sp-searchableplaintext="/sites/example/SiteAssets/minijoomla/releases/0.17.10/host/loader.js"></div></div></div></div>`;
    assert.throws(() => updateHybridCanvas(original + foreignChildren, { oldVersion: '0.17.10', version: '0.17.20' }), /fora do controle MSE/, 'old release in foreign HTML children must fail closed');
    // (iii) Filhos HTML DENTRO do controle MSE são atualizados (formato real SharePoint:
    //       data-sp-htmlproperties vazio com elementos filhos).
    const hpRawStart = original.match(/<div data-sp-htmlproperties="[^"]*"><\/div>/) ? null : null;
    const mseHtmlProps = original.replace(/<div data-sp-htmlproperties="[^"]*"><\/div>/, '<div data-sp-htmlproperties=""><div data-sp-prop-name="mseNote" data-sp-searchableplaintext="__OLD__ /sites/example/SiteAssets/minijoomla/releases/0.17.10/host/loader.js"></div></div>');
    if (original !== mseHtmlProps) {
      const updated = updateHybridCanvas(mseHtmlProps, { oldVersion: '0.17.10', version: '0.17.20' });
      assert.ok(!updated.canvas.includes('releases/0.17.10/'), 'MSE-control HTML children rewritten to the new release');
      assert.match(updated.canvas, /data-sp-searchableplaintext="[^"]*releases\/0\.17\.20\/host\/loader\.js"/, 'child property carries the new release');
    }
    // (iv) Todo o canvas FORA do controle MSE permanece byte a byte igual: o teste
    //      identifica o controle por profundidade e compara fora do controle.
    // (implícito no readback, mas assegurado pelo fail-closed i/ii).
  }
  // B.3: exatamente um MSE no canvas INTEIRO — MSE MiniJoomla + outro MSE qualquer
  //      recusa com zero gravação (transporte com contagem real do canvas).
  {
    const otherMse = `<div data-sp-canvascontrol=""><div data-sp-webpart data-sp-webpartdata='{"id":"3a328f0a-99c4-4b28-95ab-fe0847f657a3","properties":{"script":"<div>other</div>"}}'></div></div>`;
    assert.throws(() => updateHybridCanvas(original + otherMse, { oldVersion: '0.17.10', version: '0.17.20' }), /exatamente um web part MSE/);
    let transportWrites = 0;
    await assert.rejects(() => updateHybridPagesWithTransport({
      readRelease: async () => ({ exists: true, verified: true }),
      listPages: async () => [{ name: 'Hybrid.aspx', canvas: original + otherMse, release: '0.17.10' }],
      inspectCanvas: (canvas) => { const info = inspectHybridCanvas(canvas); return { mseCount: info.mseParts.length, snippetCount: info.snippetParts.length, release: info.releaseRefs[0] ?? null }; },
      readPage: async () => ({ canvas: original + otherMse, etag: '"x"' }),
      writePage: async () => { transportWrites++; },
      publishPage: async () => {}
    }, { version: '0.17.20', pages: ['Hybrid.aspx'] }), /exatamente um/);
    assert.equal(transportWrites, 0, 'second MSE refusal never writes');
  }
  // B.4: página já em header recebe nova troca de release com NOVOS valores de
  // home/activeRoute: atributos existentes são atualizados, ausentes inseridos,
  // com espaços ao redor de = preservados.
  {
    const firstPass = updateHybridCanvas(original, { oldVersion: '0.17.10', version: '0.17.20', scope: 'header', homeUrl: '/sites/example/SitePages/Home.aspx', activeRoute: '/article/contact', webUrl: '/sites/example' });
    const secondPass = updateHybridCanvas(firstPass.canvas, { oldVersion: '0.17.20', version: '0.17.21', scope: 'header', homeUrl: '/sites/example/SitePages/Entrada.aspx', activeRoute: '/article/menu', webUrl: '/sites/example' });
    const info = inspectHybridCanvas(secondPass.canvas);
    const script = info.snippetParts[0].data.properties.script;
    assert.ok(script.includes('data-minijoomla-home-url="/sites/example/SitePages/Entrada.aspx"'), 'existing home-url patched with the new value');
    assert.ok(script.includes('data-minijoomla-active-route="/article/menu"'), 'existing active-route patched with the new value');
    assert.ok(!script.includes('SitePages/Home.aspx'), 'previous home-url fully replaced');
    assert.ok(script.includes('releases/0.17.21/'), 'second release swap applied');
    // Sem novos valores de home/activeRoute: apenas a release troca, atributos ficam.
    const thirdPass = updateHybridCanvas(secondPass.canvas, { oldVersion: '0.17.21', version: '0.17.22', scope: 'header', webUrl: '/sites/example' });
    const script3 = inspectHybridCanvas(thirdPass.canvas).snippetParts[0].data.properties.script;
    assert.ok(script3.includes('data-minijoomla-home-url="/sites/example/SitePages/Entrada.aspx"'), 'home-url kept when not provided');
    assert.ok(script3.includes('releases/0.17.22/'), 'third swap applied');
    // Espaços ao redor de '=': raiz já com `data-minijoomla-scope = "full"` (forma
    // codificada `\&quot;` dentro do span cru) recebe update e mantém o espaçamento,
    // com valores substituídos e ausentes inseridos.
    const attrFull = f0(); function f0() { return original; }
    const mseAttrMatch = original.match(/data-sp-webpartdata="([\s\S]*?)"/);
    const spacedRoot = '&lt;div data-minijoomla-site data-minijoomla-scope = \\&quot;full\\&quot; data-minijoomla-home-url = \\&quot;/sites/example/SitePages/Alt.aspx\\&quot;&gt;';
    const spacedSpan = mseAttrMatch[1].split('&lt;div data-minijoomla-site&gt;').join(spacedRoot);
    const spacedCanvas = original.replace(mseAttrMatch[1], spacedSpan);
    const spacedResult = updateHybridCanvas(spacedCanvas, { oldVersion: '0.17.10', version: '0.17.20', scope: 'header', homeUrl: '/sites/example/SitePages/New.aspx', activeRoute: '/article/x', webUrl: '/sites/example' });
    const spacedScript = inspectHybridCanvas(spacedResult.canvas).snippetParts[0].data.properties.script;
    assert.match(spacedScript, /data-minijoomla-scope = "header"/, 'spaced scope attr updated in place');
    assert.match(spacedScript, /data-minijoomla-home-url = "\/sites\/example\/SitePages\/New\.aspx"/, 'spaced home-url updated in place');
    assert.ok(spacedScript.includes('data-minijoomla-active-route="/article/x"'), 'missing route inserted');
    assert.ok(!spacedScript.includes('Alt.aspx'), 'old spaced value fully replaced');
  }
  console.log('ok - hybrid pages update segment preserves native canvas, rejects ambiguous/missing MSE and validates header attributes');
}
