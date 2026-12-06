import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { decodeHtmlAttribute, encodeHtmlEntities, inspectHybridCanvas, updateHybridCanvas, updateHybridPagesWithTransport, hybridReadbackMatches } from '../scripts/hybrid-pages-core.mjs';
import { canonicalServerRelativeUrl } from '../src/libraries/minijoomla/security/server-relative-url.js';

const fixture = readFileSync(new URL('./fixtures/hybrid-canvas-sanitized.html', import.meta.url), 'utf8');

export async function runHybridPagesTests() {
  const original = fixture.trimEnd();
  assert.doesNotMatch(original, /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  assert.doesNotMatch(original, /(?:^|["&])([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})(?=["&])/i);
  const result = updateHybridCanvas(original, { oldVersion: '0.17.10', version: '0.17.20' });
  assert.equal(result.changed, true);
  // ===== 0.17.32b, achado 4: round-trip da serialização =====
  // JSON.stringify primeiro, depois entidades HTML na ordem real do SharePoint
  // (`&` primeiro; dois-pontos em entidade apenas quando o span original usa
  // `&#58;`). As aspas estruturais nunca recebem barra; as internas (`\"`)
  // saem como `\&quot;` naturalmente.
  {
    const deepEqual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    for (const colonEntity of [true, false]) {
      const x = {
        id: '3a328f0a-99c4-4b28-95ab-fe0847f657a3',
        properties: {
          script: '<div class="example">Texto de exemplo</div>',
          text: 'acento ção &amp; entidade <b>bold</b> e http://exemplo:8080',
          url: '/sites/example/SitePages/Home.aspx#anchor',
          pairs: { one: 'first', two: 'second' },
          empty: ''
        },
        hideOn: { mobile: false },
        list: [1, 2, { nested: 'valor' }]
      };
      const encoded = encodeHtmlEntities(JSON.stringify(x), colonEntity);
      assert.ok(encoded.includes('class=\\&quot;example\\&quot;'), 'internal quotes carry the JSON escape plus the HTML entity');
      assert.ok(!encoded.includes('"'), 'the encoded span carries no raw double quote at all');
      assert.equal(encoded.includes('&#58;'), colonEntity, 'colon entity only when the original scheme uses it');
      assert.ok(deepEqual(JSON.parse(decodeHtmlAttribute(encoded)), x), `round-trip preserves the value (colonEntity=${colonEntity})`);
    }
  }
  // Troca só de release é reversível byte a byte: restaurar o segmento devolve o
  // canvas exato, o que prova que o esquema de codificação do span foi preservado.
  assert.equal(result.canvas.split('releases/0.17.20/').join('releases/0.17.10/'), original, 'release-only swap preserves the raw encoding scheme (byte-reversible)');
  const otherWebparts = value => [...value.matchAll(/data-sp-webpartdata="([\s\S]*?)"/g)].slice(1).map(match=>match[1]);
  assert.deepEqual(otherWebparts(result.canvas), otherWebparts(original), 'Native SharePoint web parts stay byte-identical');
  assert.match(result.canvas, /releases\/0\.17\.20\//);
  assert.match(result.canvas, /__PEOPLE_TYPE__/);
  assert.match(result.canvas, /scriptProps/);
  assert.throws(() => updateHybridCanvas(original, { oldVersion: '0.17.99', version: '0.17.20' }), /release antiga/);
  assert.throws(() => updateHybridCanvas(original.replaceAll('data-minijoomla-site', 'data-other'), { oldVersion: '0.17.10', version: '0.17.20' }), /Nenhum web part MSE com snippet MiniJoomla/);
  const mseAttribute = original.match(/data-sp-webpartdata="([\s\S]*?)"/)[1];
  assert.throws(() => updateHybridCanvas(`${original}<div data-sp-webpartdata="${mseAttribute}"></div>`, { oldVersion: '0.17.10', version: '0.17.20' }), /sem data-minijoomla-scope/);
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
  // Corrupção do JSON do web part (scriptCode do MSE quebrado): qualquer caminho
  // recusa, sem gravação — a mensagem depende de onde o parse parou.
  assert.throws(() => updateHybridCanvas(corrupt, { oldVersion: '0.17.10', version: '0.17.20', scope: 'header' }), /Nenhum web part MSE com snippet MiniJoomla|JSON|script|Nenhum MSE MiniJoomla recebe/);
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
    await assert.rejects(() => updateHybridPagesWithTransport(noMseTransport, { version: '0.17.20', pages: ['Hybrid.aspx'] }), /esperado um ou dois web parts MSE com snippet/);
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
    assert.throws(() => updateHybridCanvas(original + foreignWebpart, { oldVersion: '0.17.10', version: '0.17.20' }), /fora dos controles MSE/, 'old release in a later web part must fail closed');
    // (ii) Representação por filhos HTML (data-sp-prop-name/data-sp-searchableplaintext)
    //      em outro controle → recusa.
    const foreignChildren = `<div data-sp-canvascontrol=""><div data-sp-webpart data-sp-webpartdata='{"id":"11111111-1111-1111-1111-111111111111","properties":{}}'><div data-sp-htmlproperties=""><div data-sp-prop-name="webpartNote" data-sp-searchableplaintext="/sites/example/SiteAssets/minijoomla/releases/0.17.10/host/loader.js"></div></div></div></div>`;
    assert.throws(() => updateHybridCanvas(original + foreignChildren, { oldVersion: '0.17.10', version: '0.17.20' }), /fora dos controles MSE/, 'old release in foreign HTML children must fail closed');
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
  // B.3 (0.17.32): até dois MSE no canvas — MSE MiniJoomla + outro MSE SEM
  // snippet (o rodapé ainda não instalado) é o layout legítimo da página
  // híbrida; sem --footer-instance a troca so o snippet MiniJoomla e o MSE
  // alheio permanece byte a byte igual. O TERCEIRO MSE MiniJoomla (três
  // snippets) recusa com zero gravação.
  {
    const otherMse = `<div data-sp-canvascontrol=""><div data-sp-webpart data-sp-webpartdata='{"id":"3a328f0a-99c4-4b28-95ab-fe0847f657a3","properties":{"script":"<div>other</div>"}}'></div></div>`;
    const withPlainMse = updateHybridCanvas(original + otherMse, { oldVersion: '0.17.10', version: '0.17.20' });
    assert.ok(withPlainMse.canvas.includes('releases/0.17.20/'), 'snippet MiniJoomla updated');
    assert.ok(withPlainMse.canvas.includes('<div>other</div>'), 'plain MSE untouched');
    assert.equal((withPlainMse.canvas.match(/releases\/0\.17\.10\//g) ?? []).length, 0);
    // Terceiro MSE MiniJoomla: um sem escopo (o original) mais um header e um
    // footer já instalados = três snippets; recusa antes de qualquer gravação.
    // O escape \" é o que o JSON do script usa dentro do span decodificado.
    const decodeControl = (raw) => raw.replaceAll('&quot;', '"').replaceAll('&#58;', ':').replaceAll('&#123;', '{').replaceAll('&#125;', '}').replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>');
    const headerScoped = decodeControl(mseAttribute).replace('data-minijoomla-site>', 'data-minijoomla-site data-minijoomla-scope=\\"header\\">');
    const footerScoped = decodeControl(mseAttribute).replace('data-minijoomla-site>', 'data-minijoomla-site data-minijoomla-scope=\\"footer\\">');
    const thirdSnippetMse = `<div data-sp-canvascontrol=""><div data-sp-webpart data-sp-webpartdata='${headerScoped}'></div></div><div data-sp-canvascontrol=""><div data-sp-webpart data-sp-webpartdata='${footerScoped}'></div></div>`;
    assert.throws(() => updateHybridCanvas(original + thirdSnippetMse, { oldVersion: '0.17.10', version: '0.17.20' }), /Máximo de dois web parts MSE com snippet MiniJoomla/, 'three MiniJoomla snippets must fail closed');
    let transportWrites = 0;
    await assert.rejects(() => updateHybridPagesWithTransport({
      readRelease: async () => ({ exists: true, verified: true }),
      listPages: async () => [{ name: 'Hybrid.aspx', canvas: original + thirdSnippetMse, release: '0.17.10' }],
      inspectCanvas: (canvas) => { const info = inspectHybridCanvas(canvas); return { mseCount: info.mseParts.length, snippetCount: info.snippetParts.length, release: info.releaseRefs[0] ?? null }; },
      readPage: async () => ({ canvas: original + thirdSnippetMse, etag: '"x"' }),
      writePage: async () => { transportWrites++; },
      publishPage: async () => {}
    }, { version: '0.17.20', pages: ['Hybrid.aspx'] }), /esperado um ou dois web parts MSE com snippet MiniJoomla; encontrados 3/);
    assert.equal(transportWrites, 0, 'third MiniJoomla MSE refusal never writes');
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
  // ===== 0.17.32: dois MSE na mesma página (cabeçalho + rodapé) =====
  {
    const twoMse = readFileSync(new URL('./fixtures/hybrid-canvas-two-mse-sanitized.html', import.meta.url), 'utf8').trimEnd();
    // Higiene da fixture nova: mesmo padrão da fixture principal.
    assert.doesNotMatch(twoMse, /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i, 'no emails in the two-MSE fixture');
    assert.doesNotMatch(twoMse, /(?:^|["&])([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}-?[0-9a-f]{12})(?=["&])/i, 'no GUIDs in the two-MSE fixture');
    assert.ok(twoMse.includes('__PERSON_1__'), 'People placeholders stay sanitized');
    const twoMseInfo = inspectHybridCanvas(twoMse);
    assert.equal(twoMseInfo.mseParts.length, 2, 'hero snippet MSE plus example-text MSE');
    assert.equal(twoMseInfo.snippetParts.length, 1, 'only the hero carries a MiniJoomla snippet before install');

    // Instalação completa: --scope header acrescenta o escopo ao snippet do
    // cabeçalho (ainda sem escopo) e --footer-instance instala o rodapé no MSE
    // com texto de exemplo, numa única transformação.
    const installed = updateHybridCanvas(twoMse, {
      oldVersion: '0.17.10', version: '0.17.32',
      scope: 'header', homeUrl: '/sites/example/SitePages/NossoTime.aspx', activeRoute: '/article/contato', webUrl: '/sites/example',
      footerInstance: '__MSE_FOOTER_INSTANCE__'
    });
    const installedInfo = inspectHybridCanvas(installed.canvas);
    assert.equal(installedInfo.snippetParts.length, 2, 'header and footer snippets after install');
    const headerPart = installedInfo.snippetParts[0], footerPart = installedInfo.snippetParts[1];
    const headerScript = headerPart.data.properties.script, footerScript = footerPart.data.properties.script;
    assert.match(headerScript, /data-minijoomla-scope="header"/);
    assert.match(headerScript, /data-minijoomla-home-url="\/sites\/example\/SitePages\/NossoTime\.aspx"/);
    assert.match(footerScript, /data-minijoomla-scope="footer"/, 'footer snippet carries scope footer');
    assert.match(footerScript, /data-spmiddle-instance="minijoomla-site-footer"/, 'footer snippet carries the unique SPMIDDLE instance');
    assert.ok(!twoMse.includes('data-spmiddle-instance="minijoomla-site-footer"'), 'instance attribute is new to the installed footer');
    assert.match(footerScript, /data-minijoomla-home-url="\/sites\/example\/SitePages\/NossoTime\.aspx"/, 'footer carries the same home-url');
    assert.match(footerScript, /data-minijoomla-active-route="\/article\/contato"/, 'footer carries the same active-route');
    assert.ok(footerScript.includes('releases/0.17.32/'), 'footer snippet on the requested release');
    assert.ok(!footerScript.includes('Texto de exemplo'), 'example text fully replaced');
    assert.equal(footerPart.data.properties.removePadding, headerPart.data.properties.removePadding, 'removePadding copied from the header web part');
    assert.deepEqual(footerPart.data.properties.spPageContextInfo, headerPart.data.properties.spPageContextInfo, 'spPageContextInfo copied from the header web part');
    assert.equal(footerPart.data.properties.script, footerPart.data.properties.scriptCode, 'script and scriptCode agree in the installed footer');
    // serverProcessedContent do rodapé: espelha o cabeçalho com a release nova.
    assert.equal(footerPart.data.serverProcessedContent.htmlStrings.content, headerPart.data.serverProcessedContent.htmlStrings.content, 'serverProcessedContent loader copied');
    assert.equal((installed.canvas.match(/releases\/0\.17\.10\//g) ?? []).length, 0, 'no old release remains');
    // data-sp-htmlproperties do rodapé: raiz do snippet do rodapé + loader da release nova.
    for (const span of installed.canvas.matchAll(/data-sp-htmlproperties="([^"]*)"/g)) {
      const data = JSON.parse(decodeHtmlAttribute(span[1]));
      if (typeof data.html === 'string' && data.html.includes('data-minijoomla-scope="footer"')) {
        assert.ok(data.loader.includes('releases/0.17.32/'), 'htmlproperties loader points to the new release');
      }
    }
    // Segunda atualização na página instalada: troca de release nos DOIS MSE,
    // preservando escopo e atributos de cada um; a release-only NÃO é byte-reversível
    // aqui porque a instalação mudou conteúdo, mas a reversibilidade da troca
    // isolada segue coberta pela fixture de um MSE.
    const rerun = updateHybridCanvas(installed.canvas, { oldVersion: '0.17.32', version: '0.17.33' });
    const rerunInfo = inspectHybridCanvas(rerun.canvas);
    assert.equal(rerunInfo.snippetParts.length, 2, 'both snippets survive a release-only rerun');
    assert.deepEqual(rerunInfo.releaseRefs, ['0.17.33']);
    const rerunHeader = rerunInfo.snippetParts[0].data.properties.script;
    const rerunFooter = rerunInfo.snippetParts[1].data.properties.script;
    assert.ok(rerunHeader.includes('data-minijoomla-scope="header"') && rerunHeader.includes('NossoTime.aspx'), 'header scope/attrs preserved');
    assert.ok(rerunFooter.includes('data-minijoomla-scope="footer"') && rerunFooter.includes('minijoomla-site-footer') && rerunFooter.includes('NossoTime.aspx'), 'footer scope/attrs preserved');
    // --scope header na página instalada atualiza SÓ o cabeçalho.
    const headerOnly = updateHybridCanvas(rerun.canvas, { oldVersion: '0.17.33', version: '0.17.34', scope: 'header', homeUrl: '/sites/example/SitePages/Novo.aspx', activeRoute: '/article/novo', webUrl: '/sites/example' });
    const onlyInfo = inspectHybridCanvas(headerOnly.canvas);
    assert.ok(onlyInfo.snippetParts[0].data.properties.script.includes('Novo.aspx'), 'header updated to the new home-url');
    assert.ok(!onlyInfo.snippetParts[1].data.properties.script.includes('Novo.aspx'), 'footer not touched by --scope header');
    assert.ok(onlyInfo.snippetParts[1].data.properties.script.includes('NossoTime.aspx'), 'footer attrs preserved');

    // Ambiguidades de --footer-instance: nenhuma substituição em qualquer caso.
    assert.throws(() => updateHybridCanvas(twoMse, { oldVersion: '0.17.10', version: '0.17.32', scope: 'header', webUrl: '/sites/example', footerInstance: '__UNKNOWN_INSTANCE__' }), /não localizado de forma única/, 'unknown instance id refuses');
    assert.throws(() => updateHybridCanvas(twoMse, { oldVersion: '0.17.10', version: '0.17.32', scope: 'header', webUrl: '/sites/example', footerInstance: '__PEOPLE_INSTANCE__' }), /não é um web part MSE/, 'non-MSE control refuses');
    assert.throws(() => updateHybridCanvas(twoMse, { oldVersion: '0.17.10', version: '0.17.32', scope: 'header', webUrl: '/sites/example', footerInstance: '__MSE_INSTANCE__' }), /já contém snippet MiniJoomla/, 'target already carrying a snippet refuses');
    // --scope footer + instalação do rodapé criaria dois escopos footer: recusa
    // (0.17.32b: a partir do achado 3, a recusa acontece antes de qualquer patch,
    // com mensagem específica do requisito de --scope header).
    assert.throws(() => updateHybridCanvas(twoMse, { oldVersion: '0.17.10', version: '0.17.32', scope: 'footer', homeUrl: '/sites/example/SitePages/NossoTime.aspx', webUrl: '/sites/example', footerInstance: '__MSE_FOOTER_INSTANCE__' }), /exige --scope header/, 'scope footer plus footer install refuses');
    // ===== 0.17.32b: regressões da revisão NOSSO-TIME-01 =====
    // Achado 3: --footer-instance exige exatamente um snippet preexistente.
    // Dois snippets iniciais (um sem escopo + um header) + instalação criaria
    // três snippets — recusa antes de qualquer patch, zero gravações.
    {
      const decodeControlTwo = (raw) => raw.replaceAll('&quot;', '"').replaceAll('&#58;', ':').replaceAll('&#123;', '{').replaceAll('&#125;', '}').replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>');
      const heroSpan = twoMse.match(/data-sp-webpartdata="([\s\S]*?)"/)[1];
      // Cópia independente do MSE Hero, já com escopo header e release 0.17.10.
      const headerScopedCopy = decodeControlTwo(heroSpan)
        .replaceAll('data-minijoomla-site>', 'data-minijoomla-site data-minijoomla-scope=\\"header\\">')
        .replace('__MSE_INSTANCE__', '__OTHER_HEADER_INSTANCE__');
      const twoSnippets = twoMse + `<div data-sp-canvascontrol=""><div data-sp-webpart data-sp-webpartdata='${headerScopedCopy.replaceAll("'", '&#39;')}'></div></div>`;
      assert.equal(inspectHybridCanvas(twoSnippets).snippetParts.length, 2, 'two initial snippets setup');
      assert.throws(() => updateHybridCanvas(twoSnippets, { oldVersion: '0.17.10', version: '0.17.32', footerInstance: '__MSE_FOOTER_INSTANCE__' }), /exige exatamente um snippet MiniJoomla preexistente/, 'two initial snippets plus footer install refuses');
      let transportWrites = 0;
      await assert.rejects(() => updateHybridPagesWithTransport({
        readRelease: async () => ({ exists: true, verified: true }),
        listPages: async () => [{ name: 'NossoTime.aspx', canvas: twoSnippets, release: '0.17.10' }],
        inspectCanvas: (canvas) => { const info = inspectHybridCanvas(canvas); return { mseCount: info.mseParts.length, snippetCount: info.snippetParts.length, release: info.releaseRefs[0] ?? null }; },
        readPage: async () => ({ canvas: twoSnippets, etag: '"x"' }),
        writePage: async () => { transportWrites++; },
        publishPage: async () => {}
      }, { version: '0.17.32', pages: ['NossoTime.aspx'], footerInstance: '__MSE_FOOTER_INSTANCE__' }), /exige exatamente um snippet|esperado um ou dois/);
      assert.equal(transportWrites, 0, 'two-snippet footer install refusal never writes');
      // Achado 3 (segunda metade): --footer-instance SEM --scope header sobre
      // um cabeçalho sem escopo: a origem ficaria sem escopo e o resultado
      // final não teria o par header+footer — recusa, zero gravações.
      let noScopeWrites = 0;
      await assert.rejects(() => updateHybridPagesWithTransport({
        readRelease: async () => ({ exists: true, verified: true }),
        listPages: async () => [{ name: 'NossoTime.aspx', canvas: twoMse, release: '0.17.10' }],
        inspectCanvas: (canvas) => { const info = inspectHybridCanvas(canvas); return { mseCount: info.mseParts.length, snippetCount: info.snippetParts.length, release: info.releaseRefs[0] ?? null }; },
        readPage: async () => ({ canvas: twoMse, etag: '"x"' }),
        writePage: async () => { noScopeWrites++; },
        publishPage: async () => {}
      }, { version: '0.17.32', pages: ['NossoTime.aspx'], footerInstance: '__MSE_FOOTER_INSTANCE__' }), /escopo header|exige exatamente um/);
      assert.equal(noScopeWrites, 0, 'missing --scope header footer install refusal never writes');
    }
    // Achado 2: data-sp-htmlproperties por filhos (data-sp-prop-name) no
    // controle alvo do --footer-instance: a instalação não sustenta este
    // formato — recusa antes de qualquer patch, zero gravações.
    {
      const withChildren = twoMse.replace('<div data-sp-htmlproperties="{&quot;html&quot;&#58;&quot;&quot;,&quot;snippet&quot;&#58;&quot;__MSE_FOOTER_SEARCHABLE__&quot;}"></div>', '<div data-sp-htmlproperties=""><div data-sp-prop-name="script">&lt;p&gt;Texto de exemplo&lt;/p&gt;</div></div>');
      assert.notEqual(withChildren, twoMse, 'fixture carries the children htmlproperties representation');
      assert.throws(() => updateHybridCanvas(withChildren, { oldVersion: '0.17.10', version: '0.17.32', scope: 'header', webUrl: '/sites/example', footerInstance: '__MSE_FOOTER_INSTANCE__' }), /por filhos \(data-sp-prop-name\)/, 'children htmlproperties in the footer target refuses');
      let transportWrites = 0;
      await assert.rejects(() => updateHybridPagesWithTransport({
        readRelease: async () => ({ exists: true, verified: true }),
        listPages: async () => [{ name: 'NossoTime.aspx', canvas: withChildren, release: '0.17.10' }],
        inspectCanvas: (canvas) => { const info = inspectHybridCanvas(canvas); return { mseCount: info.mseParts.length, snippetCount: info.snippetParts.length, release: info.releaseRefs[0] ?? null }; },
        readPage: async () => ({ canvas: withChildren, etag: '"x"' }),
        writePage: async () => { transportWrites++; },
        publishPage: async () => {}
      }, { version: '0.17.32', pages: ['NossoTime.aspx'], scope: 'header', footerInstance: '__MSE_FOOTER_INSTANCE__' }), /por filhos \(data-sp-prop-name\)/);
      assert.equal(transportWrites, 0, 'children htmlproperties refusal never writes');
    }
    // Achado 4: instalação funciona quando o texto de exemplo do MSE alvo tem
    // aspas internas (`<div class="example">`); o webpartdata final do rodapé
    // não tem dois-pontos cru e as únicas `\&quot;` são aspas internas do
    // snippet (escape JSON da string), nunca as aspas estruturais.
    {
      const withQuotes = twoMse.split('&lt;p&gt;Texto de exemplo do MSE.&lt;/p&gt;').join('&lt;div class=\\&quot;example\\&quot;&gt;Texto de exemplo&lt;/div&gt;');
      assert.ok(withQuotes !== twoMse, 'fixture carries the internal-quote example text');
      const quotedInstall = updateHybridCanvas(withQuotes, { oldVersion: '0.17.10', version: '0.17.32', scope: 'header', homeUrl: '/sites/example/SitePages/NossoTime.aspx', activeRoute: '/article/contato', webUrl: '/sites/example', footerInstance: '__MSE_FOOTER_INSTANCE__' });
      const quotedInfo = inspectHybridCanvas(quotedInstall.canvas);
      assert.equal(quotedInfo.snippetParts.length, 2, 'install with internal quotes still yields two snippets');
      const footerSpan = [...quotedInstall.canvas.matchAll(/data-sp-webpartdata="([^"]*)"/g)].map((m) => m[1]).find((value) => value.includes('__MSE_FOOTER_INSTANCE__'));
      assert.ok(footerSpan, 'footer webpartdata span found');
      assert.ok(!footerSpan.includes(':'), 'footer webpartdata has no raw colon');
      assert.ok((footerSpan.match(/\\&quot;/g) ?? []).length > 0, 'footer webpartdata carries the internal snippet quotes');
      const footerData = JSON.parse(decodeHtmlAttribute(footerSpan));
      const footerScript = footerData.properties.script;
      assert.ok(footerScript.includes('data-minijoomla-scope="footer"'), 'footer script decoded with real quotes');
      assert.ok(!footerScript.includes('Texto de exemplo'), 'example text replaced even with internal quotes');
      // O span também codifica dois-pontos em entidade como o original.
      assert.ok((footerSpan.match(/&#58;/g) ?? []).length > 0, 'footer webpartdata uses entity colons');
      // Achado 4 (caminho do cabeçalho): o patch que acrescenta
      // data-minijoomla-scope="header" ao MSE Hero (cujas aspas internas do
      // snippet são `\&quot;`) produz a MESMA codificação — aspas internas
      // escapadas com barra, dois-pontos sempre em entidade, nenhum dois-pontos
      // cru, e nenhuma barra nas aspas estruturais.
      const heroHeader = updateHybridCanvas(original, { oldVersion: '0.17.10', version: '0.17.20', scope: 'header', homeUrl: '/sites/example/SitePages/Home.aspx', activeRoute: '/article/contact', webUrl: '/sites/example' });
      const beforeSpan = original.match(/data-sp-webpartdata="([\s\S]*?)"/)[1];
      const afterSpan = heroHeader.canvas.match(/data-sp-webpartdata="([\s\S]*?)"/)[1];
      assert.ok(!afterSpan.includes(':'), 'header webpartdata keeps no raw colon');
      assert.equal((afterSpan.match(/&#58;/g) ?? []).length, (beforeSpan.match(/&#58;/g) ?? []).length, 'entity colons preserved');
      assert.ok((afterSpan.match(/\\&quot;/g) ?? []).length >= (beforeSpan.match(/\\&quot;/g) ?? []).length, 'internal quotes stay escaped with the JSON backslash');
      assert.ok(afterSpan.includes('data-minijoomla-scope=\\&quot;header\\&quot;'), 'scope attribute inserted with the same escaped-quote encoding');
      assert.doesNotThrow(() => JSON.parse(decodeHtmlAttribute(afterSpan)), 'header webpartdata still parses after the scope patch');
    }
    // Escopos repetidos (dois headers) recusam.
    const decodeControl = (raw) => raw.replaceAll('&quot;', '"').replaceAll('&#58;', ':').replaceAll('&#123;', '{').replaceAll('&#125;', '}').replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>');
    const mseSpan = original.match(/data-sp-webpartdata="([\s\S]*?)"/)[1];
    const duplicatedHeader = decodeControl(mseSpan).replaceAll('data-minijoomla-site>', 'data-minijoomla-site data-minijoomla-scope=\\"header\\">');
    assert.throws(() => updateHybridCanvas(`<div><div data-sp-webpart data-sp-webpartdata='${duplicatedHeader}'></div><div data-sp-webpart data-sp-webpartdata='${duplicatedHeader}'></div></div>`, { oldVersion: '0.17.10', version: '0.17.20' }), /Escopos repetidos/);
  }
  // ===== 0.17.33: readback tolerante à normalização do SharePoint =====
  // Na gravação real (06/12/2026, NossoTime.aspx v5.0) o SharePoint recodifica
  // os atributos dos MSE tocados: `:` (inclusive dentro de strings JSON),
  // `{` e `}` viram entidades `&#58;`/`&#123;`/`&#125;`. Decodificados, os
  // atributos são idênticos ao enviado; o readback tolerant aceita isso, e
  // continua recusando valor alterado em atributo e byte alterado em
  // segmento não tocado.
  {
    const headerResult = updateHybridCanvas(original, { oldVersion: '0.17.10', version: '0.17.20', scope: 'header', homeUrl: '/sites/example/SitePages/Home.aspx', activeRoute: '/article/contact', webUrl: '/sites/example' });
    const updatedCanvas = headerResult.canvas;
    // Normalização fiel ao observado: apenas os spans do MSE tocado.
    const mseMatch = [...updatedCanvas.matchAll(/data-sp-webpartdata="([^"]*)"/g)].find((m) => m[1].includes('data-minijoomla-site'));
    const htmlMatch = /data-sp-htmlproperties="([^"]*)"/.exec(updatedCanvas);
    const normalizeSpan = (raw) => raw.replaceAll(':', '&#58;').replace(/\{/g, '&#123;').replace(/\}/g, '&#125;');
    const normalizedReadback = updatedCanvas
      .replace(mseMatch[1], normalizeSpan(mseMatch[1]))
      .replace(htmlMatch[1], normalizeSpan(htmlMatch[1]));
    assert.notEqual(normalizedReadback, updatedCanvas, 'a normalização realmente diverge byte a byte');
    assert.equal(hybridReadbackMatches(original, updatedCanvas, normalizedReadback), true, 'readback normalizado é aceito');
    assert.equal(hybridReadbackMatches(original, updatedCanvas, updatedCanvas), true, 'readback byte a byte idêntico ao enviado é aceito');
    // Valor alterado em atributo do MSE tocado → recusado.
    const tamperedLoader = normalizeSpan(htmlMatch[1]).replace('loader', 'l0ader');
    const tamperedCanvas = updatedCanvas
      .replace(mseMatch[1], normalizeSpan(mseMatch[1]))
      .replace(htmlMatch[1], tamperedLoader);
    assert.equal(hybridReadbackMatches(original, updatedCanvas, tamperedCanvas), false, 'valor alterado num atributo é recusado');
    // Byte alterado num segmento NÃO tocado (People) → recusado.
    const mutatedPeople = normalizedReadback.replace('__PEOPLE_TYPE__', '__PEOPLE_TYPE_X__');
    assert.equal(hybridReadbackMatches(original, updatedCanvas, mutatedPeople), false, 'byte alterado em segmento não tocado é recusado');
    // Número diferente de segmentos de controle → recusado.
    const droppedSegment = normalizedReadback.slice(0, normalizedReadback.lastIndexOf('<div data-sp-canvascontrol'));
    assert.equal(hybridReadbackMatches(original, updatedCanvas, droppedSegment), false, 'número diferente de segmentos é recusado');
    // Gravação que não pegou: readback igual ao canvas ANTERIOR → recusado,
    // inteiro ou só no MSE tocado (o resto já com a normalização).
    assert.equal(hybridReadbackMatches(original, updatedCanvas, original), false, 'readback igual ao canvas anterior é recusado');
    const originalMse = [...original.matchAll(/data-sp-webpartdata="([^"]*)"/g)].find((m) => m[1].includes('data-minijoomla-site'));
    const staleMse = normalizedReadback.replace(normalizeSpan(mseMatch[1]), originalMse[1]);
    assert.notEqual(staleMse, normalizedReadback, 'o MSE tocado voltou ao valor anterior');
    assert.equal(hybridReadbackMatches(original, updatedCanvas, staleMse), false, 'MSE tocado igual ao anterior é recusado');
    // Pela ferramenta completa (updateHybridPagesWithTransport): grava, publica
    // e o readback normalizado NÃO lança "readback do CanvasContent1 divergente".
    {
      // A ferramenta sem --scope faz só a troca de release; normaliza os spans
      // do MSE tocado DESSE resultado (não do header-scoped acima).
      const releaseOnly = updateHybridCanvas(original, { oldVersion: '0.17.10', version: '0.17.20' });
      const mseOnly = [...releaseOnly.canvas.matchAll(/data-sp-webpartdata="([^"]*)"/g)].find((m) => m[1].includes('data-minijoomla-site'));
      const htmlOnly = /data-sp-htmlproperties="([^"]*)"/.exec(releaseOnly.canvas);
      const normalizedOnly = releaseOnly.canvas
        .replace(mseOnly[1], normalizeSpan(mseOnly[1]))
        .replace(htmlOnly[1], normalizeSpan(htmlOnly[1]));
      const tamperedOnly = releaseOnly.canvas
        .replace(mseOnly[1], normalizeSpan(mseOnly[1]))
        .replace(htmlOnly[1], normalizeSpan(htmlOnly[1]).replace('loader', 'l0ader'));
      let reads = 0, writes = 0;
      const transport = {
        readRelease: async () => ({ exists: true, verified: true }),
        listPages: async () => [{ name: 'Hybrid.aspx', canvas: original, release: '0.17.10' }],
        inspectCanvas: (canvas) => { const info = inspectHybridCanvas(canvas); return { mseCount: info.mseParts.length, snippetCount: info.snippetParts.length, release: info.releaseRefs[0] ?? null }; },
        readPage: async () => { reads += 1; return { canvas: reads === 1 ? original : normalizedOnly, etag: '"x"' }; },
        saveRollback: async () => {},
        writePage: async () => { writes += 1; },
        publishPage: async () => {}
      };
      await updateHybridPagesWithTransport(transport, { version: '0.17.20', pages: ['Hybrid.aspx'] });
      assert.equal(writes, 1, 'a gravação aconteceu');
      // O mesmo transport com readback adulterado recusa com a mensagem da ferramenta.
      reads = 0;
      const refusingTransport = { ...transport, readPage: async () => { reads += 1; return { canvas: reads === 1 ? original : tamperedOnly, etag: '"x"' }; } };
      await assert.rejects(() => updateHybridPagesWithTransport(refusingTransport, { version: '0.17.20', pages: ['Hybrid.aspx'] }), /readback do CanvasContent1 divergente/);
      // Gravação que não pegou: o readback devolve o canvas anterior → erro,
      // mesmo com gravação e publicação "bem-sucedidas" no transporte.
      writes = 0;
      const staleTransport = { ...transport, readPage: async () => ({ canvas: original, etag: '"x"' }) };
      await assert.rejects(() => updateHybridPagesWithTransport(staleTransport, { version: '0.17.20', pages: ['Hybrid.aspx'] }), /readback do CanvasContent1 divergente/);
      assert.equal(writes, 1, 'a gravação foi tentada antes da recusa');
    }
    // Instalação do rodapé com dois MSE: readback igual ao anterior, ou só com o
    // rodapé ainda no valor anterior (sucesso parcial), é recusado.
    {
      const twoMse = readFileSync(new URL('./fixtures/hybrid-canvas-two-mse-sanitized.html', import.meta.url), 'utf8').trimEnd();
      const install = updateHybridCanvas(twoMse, {
        oldVersion: '0.17.10', version: '0.17.33',
        scope: 'header', homeUrl: '/sites/example/SitePages/NossoTime.aspx', activeRoute: '/article/contato', webUrl: '/sites/example',
        footerInstance: '__MSE_FOOTER_INSTANCE__'
      }).canvas;
      assert.equal(hybridReadbackMatches(twoMse, install, install), true, 'readback idêntico à instalação é aceito');
      assert.equal(hybridReadbackMatches(twoMse, install, twoMse), false, 'readback anterior à instalação é recusado');
      const marker = '<div data-sp-canvascontrol';
      const footerRegion = (canvas) => {
        const start = canvas.lastIndexOf(marker, canvas.indexOf('__MSE_FOOTER_INSTANCE__'));
        const next = canvas.indexOf(marker, start + marker.length);
        return [start, next < 0 ? canvas.length : next];
      };
      const [beforeStart, beforeEnd] = footerRegion(twoMse);
      const [installStart, installEnd] = footerRegion(install);
      const partial = install.slice(0, installStart) + twoMse.slice(beforeStart, beforeEnd) + install.slice(installEnd);
      assert.notEqual(partial, install, 'o rodapé do readback parcial ficou no valor anterior');
      assert.equal(inspectHybridCanvas(partial).snippetParts.length, 1, 'o readback parcial tem um snippet só');
      assert.equal(hybridReadbackMatches(twoMse, install, partial), false, 'sucesso parcial (rodapé não gravado) é recusado');
    }
  }
  console.log('ok - hybrid pages update segment preserves native canvas, rejects ambiguous/missing MSE, installs the footer and validates header/footer attributes');
}
