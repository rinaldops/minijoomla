/*
 * Testes autocontidos da extensão `camap-v3-news-band` — mesmo padrão de
 * autocontenção do pacote `camap-v3` (ver ../../index.js): não depende de
 * nada em web-devs/MINIJOOMLA/.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { renderNewsBand, newsBandModule } from '../../../../src/modules/mod_news_band/mod_news_band.js';

/* Shape real de `context.featuredArticles`: o host entrega as linhas da lista
 * já resolvidas (snake_case no artigo, `attribsJson` como string JSON). */
const featured = [
  { Id: 2, Title: 'CAMAP-AGP fortalece integração com equipes em Vitória', Alias: 'integração  equipes  Vitória', Featured: true, Introtext: '<p>Encontros &amp; visitas t&eacute;cnicas.</p>', attribsJson: '{}' },
  { Id: 19, Title: 'Turno 100% feminino marca instalação do TH', Alias: 'Turno-100%-feminino', Featured: true, Introtext: 'Sem marcação nenhuma', attribsJson: '{}' },
  { Id: 21, Title: 'Workshop de Lições Aprendidas fortalece a DHSV Reach-i', Alias: 'Lições- Aprendidas-DHSV', Featured: true, Introtext: '<p>Resumo</p>'.repeat(30), attribsJson: '{}' }
];

export async function runNewsBandTests() {
  // Sem destaques: a faixa inteira sai da composição — sem moldura vazia,
  // sem texto de exemplo.
  assert.equal(renderNewsBand({ settings: { heading: 'Notícias' }, featuredArticles: [] }), '');
  assert.equal(renderNewsBand(), '', 'No context at all renders nothing and never throws');

  const html = renderNewsBand({ settings: { eyebrow: 'CAMAP-AGP', heading: 'Notícias' }, featuredArticles: featured });
  assert.match(html, /^<section class="camap-v3-news-band">/);
  assert.match(html, /<span class="camap-v3-news-band__eyebrow">CAMAP-AGP<\/span>/);
  assert.match(html, /<h2 class="camap-v3-news-band__heading">Notícias<\/h2>/);
  assert.equal((html.match(/<article class="camap-v3-news-band__card/g) ?? []).length, 3, 'Every real featured article becomes one card');

    // Hierarquia: só o PRIMEIRO card é o destaque largo; os secundários ficam
  // empilhados. Exatamente uma marcação `--lead`, e ela é a do primeiro artigo.
  assert.equal((html.match(/camap-v3-news-band__card--lead/g) ?? []).length, 1, 'Exactly one lead card');
  assert.match(html, /<article class="camap-v3-news-band__card camap-v3-news-band__card--lead">/, 'The first card carries the lead modifier');
  assert.ok(html.indexOf('camap-v3-news-band__card--lead') < html.indexOf('Turno 100% feminino'), 'The lead is the first featured article');

  // Texto vem do artigo real, e não é reescrito nem padronizado.
  assert.match(html, /CAMAP-AGP fortalece integração com equipes em Vitória/);
  assert.match(html, /Turno 100% feminino marca instalação do TH/);

  // Entidades decodificadas e marcação removida no resumo.
  assert.match(html, /Encontros &amp; visitas técnicas\./, 'Entities are decoded once, then re-escaped for HTML');
  assert.doesNotMatch(html, /<strong>|&amp;amp;|&lt;p&gt;/);

  // Sem `image_intro` real não se inventa foto: nenhuma área de mídia é
    // reservada (nem `<img>`, nem bloco neutro, nem coluna) — o texto ocupa o
    // card inteiro.
  assert.equal((html.match(/<img /g) ?? []).length, 0, 'No featured article has image_intro, so no <img> is emitted');
    assert.equal((html.match(/camap-v3-news-band__media/g) ?? []).length, 0, 'No media area is reserved without a real image');
    assert.equal((html.match(/camap-v3-news-band__card--media/g) ?? []).length, 0, 'No card claims a media slot without a real image');

  // Alias real tem espaços e `%` — precisa sair codificado e ainda ser um link.
  assert.match(html, /href="#\/article\/integra%C3%A7%C3%A3o%20%20equipes%20%20Vit%C3%B3ria"/);
  assert.match(html, /href="#\/article\/Turno-100%25-feminino"/);
  assert.doesNotMatch(html, /href="[^"]*\s[^"]*"/, 'No raw whitespace survives inside an href');

  // Limite: padrão 3, respeitado e truncado no teto.
  assert.equal((renderNewsBand({ settings: { limit: '2' }, featuredArticles: featured }).match(/<article class="camap-v3-news-band__card/g) ?? []).length, 2);
  assert.equal((renderNewsBand({ settings: { limit: '99' }, featuredArticles: featured }).match(/<article class="camap-v3-news-band__card/g) ?? []).length, 3, 'Limit above the real item count cannot invent cards');
  assert.equal((renderNewsBand({ settings: { limit: '0' }, featuredArticles: featured }).match(/<article class="camap-v3-news-band__card/g) ?? []).length, 3, 'Invalid limit falls back to the default');

  // Resumo longo é cortado por palavra inteira, com reticências — nunca no meio.
  const longSummary = renderNewsBand({ settings: { limit: '1', items: JSON.stringify([{ title: 'T', alias: 'a', summary: '<p>Resumo</p>'.repeat(30) }]) } });
  assert.match(longSummary, /…<\/p>/);
  assert.doesNotMatch(longSummary, /Resum…</, 'Never clips mid-word');

  // Itens manuais (JSON) vencem os destaques do host e aceitam imagem real.
  const manual = renderNewsBand({
    settings: { items: JSON.stringify([{ title: 'Item manual', alias: 'manual-1', summary: 'Curto', image: '/teams/camap-agp/foto.jpg', imageAlt: 'Foto' }]) },
    featuredArticles: featured
  });
  assert.equal((manual.match(/<article class="camap-v3-news-band__card/g) ?? []).length, 1);
  assert.match(manual, /<img class="camap-v3-news-band__image" src="\/teams\/camap-agp\/foto\.jpg" alt="Foto"/);
    assert.match(manual, /camap-v3-news-band__card--media/, 'A real image earns the media modifier that sizes the column');
  assert.doesNotMatch(manual, /fortalece integração/);

  // item sem título é descartado; URL perigosa não vira link.
  const filtered = renderNewsBand({ settings: { items: JSON.stringify([{ summary: 'sem título' }, { title: 'Ok', alias: 'ok' }]) }, featuredArticles: featured });
  assert.equal((filtered.match(/<article class="camap-v3-news-band__card/g) ?? []).length, 1);
  for (const hostile of ['javascript:alert(1)', 'data:text/html,x', 'vbscript:x']) {
    assert.doesNotMatch(renderNewsBand({ settings: { items: JSON.stringify([{ title: 'X', url: hostile }]) } }), /javascript:|data:|vbscript:/);
  }

    // Mesma implementação forte de URL do host: barra invertida, protocolo fora
    // da allowlist e userinfo não passam; nenhum artigo real fica sem link.
    for (const hostile of ['/\\evil.example/x.png', 'ftp://evil.example/x.png', '//evil.example/x.png',
      'https://user:pass@evil.example/x.png', 'file:///C:/Windows/win.ini', 'gopher://evil.example/x.png']) {
      const out = renderNewsBand({ settings: { items: JSON.stringify([{ title: 'X', alias: 'x', url: hostile }]) } });
      assert.doesNotMatch(out, /evil\.example|file:|gopher:/, `URL recusada: ${JSON.stringify(hostile)}`);
      assert.match(out, /href="#\/article\/x"/, 'Sem URL segura o link real do alias continua');
    }
    // Sem imagem válida não se emite <img> quebrado nem `src="#"`.
    for (const hostile of ['/\\evil.example/x.png', 'ftp://evil.example/x.png', 'javascript:alert(1)']) {
      const out = renderNewsBand({ settings: { items: JSON.stringify([{ title: 'X', alias: 'x', image: hostile }]) } });
      assert.doesNotMatch(out, /<img |src="#"/, `Imagem recusada: ${JSON.stringify(hostile)}`);
            assert.doesNotMatch(out, /camap-v3-news-band__media/, `Sem imagem real não há área de mídia: ${JSON.stringify(hostile)}`);
    }

  // Título hostil é escapado, nunca injetado.
  assert.doesNotMatch(renderNewsBand({ settings: { items: JSON.stringify([{ title: '<script>alert(1)</script>', alias: 'x' }]) } }), /<script>/);

    // Entidades nomeadas são CASE-EXATAS: `&Aacute;` é `Á`, não `á`. Normalizar a
    // busca para minúsculas corrompia maiúsculas acentuadas nos títulos e resumos.
    const cased = renderNewsBand({ settings: { items: JSON.stringify([
      { title: '&Aacute;gua &Oacute;rg&atilde;o', alias: 'a', summary: '<p>&Aacute;GUA &Ccedil;EDILHA</p>' },
      { title: '&aacute;gua', alias: 'b', summary: '<p>&ccedil;edilha e &atilde;o</p>' }
    ]) } });
    assert.match(cased, /Água Órgão/, 'Entidades maiúsculas preservam a caixa');
    assert.match(cased, /ÁGUA ÇEDILHA/, 'Caixa preservada em maiúsculas no resumo');
    assert.match(cased, /água/, 'Entidades minúsculas continuam funcionando');
    assert.doesNotMatch(cased, /&Aacute;|&ccedil;|&atilde;/, 'Nenhuma entidade nomeada sobra');

    // Aspas tipográficas: os artigos reais usam `&ldquo;`/`&rdquo;` (3 e 5
    // ocorrências medidas na lista MiniJoomlaArticles). Sem decodificar, o par
    // apareceria literal no resumo publicado.
    const aspas = renderNewsBand({ settings: { items: JSON.stringify([
      { title: '&ldquo;Poços&rdquo; &lsquo;teste&rsquo;', alias: 'q', summary: '<p>&ldquo;aspas&rdquo; &#8230; a&#8211;b&#8212;c</p>' }
    ]) } });
    assert.match(aspas, /\u201CPoços\u201D/, '&ldquo;/&rdquo; viram aspas curvas no título');
    assert.match(aspas, /\u2018teste\u2019/, '&lsquo;/&rsquo; viram aspas simples curvas');
    assert.match(aspas, /\u201Caspas\u201D/, 'Aspas curvas também no resumo');
    assert.match(aspas, /\u2026/, '&hellip; vira reticências');
    assert.match(aspas, /a\u2013b\u2014c/, '&ndash;/&mdash; viram travessões distintos');
    assert.doesNotMatch(aspas, /&ldquo;|&rdquo;|&lsquo;|&rsquo;|&hellip;|&ndash;|&mdash;/, 'Nenhuma entidade tipográfica sobra');

    // Entidades numéricas: decimais/hex válidas decodificam; fora do Unicode ou
    // surrogate mantêm o texto original em vez de lançar `RangeError`.
    const numerics = renderNewsBand({ settings: { items: JSON.stringify([
      { title: 'caf&#233;', alias: 'c', summary: '<p>caf&#xE9; &#193;gua &#231;</p>' }
    ]) } });
    assert.match(numerics, /café/, 'Entidade decimal decodifica');
    assert.match(numerics, /café Água ç/, 'Entidade hexadecimal decodifica preservando a caixa');

    const invalid = renderNewsBand({ settings: { items: JSON.stringify([
      { title: 'ok', alias: 'd', summary: '<p>&#99999999; &#55296; &#0; &naoexiste;</p>' }
    ]) } });
    assert.doesNotMatch(invalid, /<script>/, 'A decodificação nunca reintroduz markup executável');

        // Imagem embutida no `introtext` (caso real da matéria destacada Id 21, que
        // tem a imagem no corpo com `AttribsJson = null`). O módulo NUNCA injeta o
        // HTML do corpo: lê `src`/`alt` e remonta a marcação sob seu controle.
        const INTRO = '<img style="float: left;" src="/teams/camap-agp/SiteAssets/minijoomla/uploads/i.jpg" alt="" width="300" height="169">Texto real.';
        const derived = renderNewsBand({ featuredArticles: [{ title: 'Workshop DHSV', alias: 'w', introtext: INTRO, attribsJson: null }] });
        assert.match(derived, /<img class="camap-v3-news-band__image" src="\/teams\/camap-agp\/SiteAssets\/minijoomla\/uploads\/i\.jpg"/, 'A imagem do corpo é derivada quando não há image_intro');
        assert.match(derived, /alt="Workshop DHSV"/, 'alt vazio do HTML real cai no título');
        assert.doesNotMatch(derived, /float: left|width="300"/, 'Nenhum atributo cru do corpo é reaproveitado');

        // `image_intro` só manda com conteúdo real: vazio/espaços é ausência, e o
        // `??` anterior escolhia a string vazia e descartava a imagem derivada.
        for (const blank of ['', '   ']) {
          const out = renderNewsBand({ featuredArticles: [{ title: 'T', alias: 'w', introtext: INTRO, attribsJson: JSON.stringify({ images: { image_intro: blank } }) }] });
          assert.match(out, /uploads\/i\.jpg/, `image_intro vazio (${JSON.stringify(blank)}) não pode descartar a imagem derivada`);
        }
        const declared = renderNewsBand({ featuredArticles: [{ title: 'T', alias: 'w', introtext: INTRO, attribsJson: JSON.stringify({ images: { image_intro: '/teams/camap-agp/SiteAssets/declarada.jpg' } }) }] });
        assert.match(declared, /declarada\.jpg/, 'image_intro real tem precedência sobre a imagem do corpo');

        // `src` é casado ancorado: `data-src` NÃO é `src` (a classe `\b` sozinha
        // aceitava, porque `-` conta como fronteira em regex).
        const lazy = renderNewsBand({ featuredArticles: [{ title: 'L', alias: 'l', introtext: '<img data-src="/teams/camap-agp/SiteAssets/preguicoso.jpg">txt', attribsJson: null }] });
        assert.doesNotMatch(lazy, /preguicoso\.jpg/, 'data-src não pode ser lido como src');
        const both = renderNewsBand({ featuredArticles: [{ title: 'B', alias: 'b', introtext: '<img data-src="/teams/camap-agp/SiteAssets/a.jpg" src="/teams/camap-agp/SiteAssets/b.jpg">txt', attribsJson: null }] });
        assert.match(both, /SiteAssets\/b\.jpg/, 'Com data-src antes de src, o src real vence');
        assert.doesNotMatch(both, /SiteAssets\/a\.jpg/);

        // Entidades em atributo são decodificadas ANTES da validação, senão
        // `&#106;avascript:` passaria como texto inofensivo contendo `&`.
        for (const hostile of ['javascript:alert(1)', '&#106;avascript:alert(1)', '&#x6A;avascript:alert(1)', 'JaVaScRiPt:alert(1)']) {
          const out = renderNewsBand({ featuredArticles: [{ title: 'X', alias: 'x', introtext: `<img src="${hostile}">txt`, attribsJson: null }] });
          assert.doesNotMatch(out, /<img /, `src hostil recusado: ${hostile}`);
        }

        // Sem imagem alguma continua sem área de mídia — nada inventado.
        const noImage = renderNewsBand({ featuredArticles: [{ title: 'Sem mídia', alias: 's', introtext: '<p>só texto</p>', attribsJson: null }] });
        assert.doesNotMatch(noImage, /<img |camap-v3-news-band__media/);

  /*
   * NEWS-01 (28/11/2026) — render com os settings REAIS da instância 16 de
   * produção, "Notícias e destaques" (tmp/news-01/instancias-producao.json:
   * eyebrow vazio, heading "Notícias e destaques", limit "3", items vazio),
   * copiados aqui como contrato. O render acontece com os destaques reais
   * do host: o card numerado vem do contador CSS, não do markup.
   */
  const INSTANCE_16_SETTINGS = { eyebrow: '', heading: 'Notícias e destaques', limit: '3', items: '' };
  const instance16 = renderNewsBand({ settings: INSTANCE_16_SETTINGS, featuredArticles: featured });
  assert.match(instance16, /^<section class="camap-v3-news-band">/, 'instância 16 renderiza a faixa com os destaques reais');
  assert.match(instance16, /<h2 class="camap-v3-news-band__heading">Notícias e destaques<\/h2>/, 'heading real da instância 16');
  assert.doesNotMatch(instance16, /camap-v3-news-band__eyebrow/, 'eyebrow vazio da instância 16 não gera elemento');
  assert.equal((instance16.match(/<article class="camap-v3-news-band__card/g) ?? []).length, 3, 'limit "3" da instância 16 mantém os três destaques reais');

  /*
   * NEWS-01 — CSS próprio no padrão aprovado da home (modelo category-cards
   * 0.3.0, commit 132569d). Isolamento primeiro: nenhum seletor do shell
   * (comentário pode). A raiz ganhou o recuo clamp que alinha o conteúdo em
   * x=153; os contêineres internos (cabeçalho, grade e estado vazio) não
   * podem ser presos na coluna de 1180px nem centralizados: o conteúdo ocupa
   * a largura toda do bloco, dentro do recuo da raiz.
   */
  const css = await readFile(new URL('../../../../src/media/mod_news_band/css/news-band.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /(?<!\.)camap-v3-template(?=[-_]|_|\.)/, 'news-band.css nunca referencia o shell');
  const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(cssNoComments, /camap-v3-template/, 'nenhum seletor de shell fora de comentários');
  assert.doesNotMatch(cssNoComments, /width:min\(1180px/, 'nenhum contêiner preso na coluna de 1180px');
  assert.doesNotMatch(cssNoComments, /max-width:1180px/, 'nenhum max-width de 1180px');
  assert.doesNotMatch(cssNoComments, /margin-inline:auto/, 'nenhum conteúdo centralizado: a faixa começa em x=153 como o hero');
  // O recuo da raiz: box-sizing + o MESMO clamp do category-cards/hero.
  const rootRule = cssNoComments.split('}').find((rule) => rule.split('{')[0].trim() === '.camap-v3-news-band');
  assert.ok(rootRule, 'a regra da raiz existe');
  assert.match(rootRule, /box-sizing:border-box/, 'raiz com box-sizing:border-box');
  assert.match(rootRule, /padding-inline:clamp\(24px,5vw,72px\)/, 'raiz com o recuo clamp igual ao hero/missão/gerências (x=153)');
  assert.match(rootRule, /padding-block:95px/, 'o padding-block original da faixa permanece');
  assert.match(rootRule, /background:var\(--camap-navy,#003b52\)/, 'o fundo navy original da faixa permanece');
  // O resto não muda: grade 1.35fr .8fr com gap de 50.
  const gridRule = cssNoComments.split('}').find((rule) => rule.split('{')[0].trim() === '.camap-v3-news-band__grid');
  assert.ok(gridRule, 'a regra da grade existe');
  assert.match(gridRule, /grid-template-columns:1\.35fr \.8fr/, 'grade segue o modelo (1.35fr .8fr)');
  assert.match(gridRule, /column-gap:50px/, 'gap de 50 do modelo mantido');
  // O cabeçalho e o estado vazio também não declaram largura própria.
  for (const selector of ['.camap-v3-news-band__head', '.camap-v3-news-band__empty']) {
    const rule = cssNoComments.split('}').find((candidate) => candidate.split('{')[0].trim() === selector);
    assert.ok(rule, `a regra de ${selector} existe`);
    assert.doesNotMatch(rule, /width:|max-width:|margin-inline:auto/, `${selector} sem largura máxima nem centralização`);
  }

  // Contrato do módulo.
  assert.equal(newsBandModule.name, 'mod_news_band');
  assert.equal(newsBandModule.settings.limit, '3');
  assert.equal(newsBandModule.render({ featuredArticles: featured }), renderNewsBand({ settings: newsBandModule.settings, featuredArticles: featured }));

  // manifest.json consistente com o módulo (NEWS-01 eleva a versão).
  const manifest = JSON.parse(await readFile(new URL('./manifest.original.json', import.meta.url), 'utf8'));
  assert.equal(manifest.key, 'camap-v3-news-band');
  assert.equal(manifest.type, 'Module');
  assert.equal(manifest.entryPointUrl, './module.js');
  assert.equal(manifest.version, '0.3.0', 'NEWS-01 eleva a versão da extensão');
  // settingsSchema é uma lista (shape legado do módulo): compara os `name`.
  assert.deepEqual(
    manifest.params.map((param) => param.name).sort(),
    newsBandModule.settingsSchema.map((param) => param.name).sort()
  );
  // Metadados do XML: rótulos de parâmetro até 200 caracteres e descrição até 500.
  assert.ok(manifest.description.length <= 500, `descrição do manifesto até 500 caracteres (tem ${manifest.description.length})`);
  for (const param of manifest.params) {
    assert.ok(param.label.length <= 200, `rótulo do parâmetro ${param.name} até 200 caracteres (tem ${param.label.length})`);
  }
}
