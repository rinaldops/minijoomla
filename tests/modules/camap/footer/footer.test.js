/*
 * Testes autocontidos da extensão `camap-v3-footer` — mesmo padrão de
 * autocontenção do pacote (ver ../../index.js): não depende de nada em
 * web-devs/MINIJOOMLA/.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderFooter, footerModule } from '../../../../src/modules/mod_footer_menu/mod_footer_menu.js';

const css = readFileSync(fileURLToPath(new URL('../../../../src/media/mod_footer_menu/css/footer.css', import.meta.url)), 'utf8');

/* Shape real de `context.menus`: as MESMAS linhas que alimentam o menu
 * principal (`mod_menu`), com `published`/`ordering` como o SharePoint entrega. */
const menus = [
  { id: 1, parentId: 0, title: 'Início', path: '/', published: true, ordering: 1 },
  { id: 2, parentId: 0, title: 'Institucional', path: '/category/Institucional?layout=list', published: '1', ordering: 2 },
  { id: 3, parentId: 0, title: 'Estrutura', path: '/category/estrutura?layout=list', published: true, ordering: 3 },
  { id: 4, parentId: 0, title: 'Divulgação', path: '/category/divulgacao', published: 'Publicado', ordering: 4 },
  { id: 5, parentId: 0, title: 'Contatos', path: '/article/contatos', published: true, ordering: 5 },
  /* Rascunho: NUNCA pode aparecer no rodapé, igual ao menu. */
  { id: 6, parentId: 0, title: 'Serviços', path: '/category/servicos', published: false, ordering: 6 },
  /* Filho de item publicado é submenu, não link de rodapé de primeiro nível;
   * `columnFromMenus` não achata — o rodapé lista itens de menu reais. */
  { id: 7, parentId: 3, title: 'Projetos de Poços', path: '/category/projetos-de-pocos?layout=list', published: true, ordering: 1 },
  /* Item sem destino real: descartado, o rodapé não publica link quebrado. */
  { id: 8, parentId: 0, title: 'Em breve', path: '#', published: true, ordering: 7 }
];

export async function runFooterTests() {
  // Estado vazio honesto: sem link real e sem identificação, nada é publicado.
  assert.equal(renderFooter({ menus: [] }), '');
  assert.equal(renderFooter({ menus: [{ id: 6, title: 'Serviços', path: '/category/servicos', published: false }] }), '', 'Only drafts means no real link, so nothing renders');
  assert.equal(renderFooter(), '', 'No context at all renders nothing and never throws');

  // Com menus reais, o rodapé monta e os rótulos vêm do item real, sem reescrita.
  const html = renderFooter({ menus });
  assert.match(html, /^<div class="camap-v3-footer">/);
  assert.match(html, /<ul class="camap-v3-footer__links">/);
  for (const title of ['Início', 'Institucional', 'Estrutura', 'Divulgação', 'Contatos']) {
    assert.ok(html.includes(`>${title}</a>`), `Real menu item "${title}" is listed`);
  }

  // Rascunho nunca vaza, e item sem destino real não vira link quebrado.
  assert.doesNotMatch(html, /Serviços/, 'Unpublished menu item is excluded');
  assert.doesNotMatch(html, /Em breve/, 'Item whose path is "#" is excluded');
  assert.doesNotMatch(html, /href="#"/, 'No dead link is published');

  // Submenu pertence ao menu, não ao rodapé: o filho do item 3 é apresentado
    // lá, e o rodapé listou só os 5 itens de primeiro nível publicados.
    assert.equal((html.match(/class="camap-v3-footer__item"/g) ?? []).length, 5, 'Exactly the 5 published first-level items with a real path');
    assert.doesNotMatch(html, /Projetos de Poços/, 'A child of a published item is not repeated in the footer');

    /* Órfão: pai inexistente. O próprio menu promove esse item a raiz, então o
     * rodapé também o lista — nunca diverge do que o menu mostra. */
    const orphan = [{ id: 20, parentId: 999, title: 'Avisos', path: '/category/avisos?layout=list', published: true, ordering: 1 }];
    assert.match(renderFooter({ menus: orphan }), /href="#\/category\/avisos\?layout=list">Avisos<\/a>/, 'A child whose parent is missing is promoted, as in the menu');

    /* Descendente de item NÃO publicado fica oculto, exatamente como
     * `buildMenuTree` faz (`hidden()` sobe a cadeia de ancestrais). */
    const childOfDraft = [
      ...orphan,
      { id: 6, parentId: 0, title: 'Serviços', path: '/category/servicos', published: false, ordering: 2 },
      { id: 21, parentId: 6, title: 'Feriados', path: '/category/feriados?layout=list', published: true, ordering: 3 }
    ];
    assert.doesNotMatch(renderFooter({ menus: childOfDraft }), /Feriados/, 'A descendant of an unpublished item stays hidden, as in the menu');
    assert.doesNotMatch(renderFooter({ menus: childOfDraft }), /Serviços/, 'The unpublished item itself stays hidden');

  // Ordem por `ordering` crescente, como no menu.
  assert.ok(html.indexOf('>Início</a>') < html.indexOf('>Institucional</a>'), 'Ordering is preserved');

  // `menuLimit` respeitado e truncado no teto; valor inválido cai no padrão.
  assert.equal((renderFooter({ settings: { menuLimit: '2' }, menus }).match(/class="camap-v3-footer__item"/g) ?? []).length, 2);
  assert.equal((renderFooter({ settings: { menuLimit: '99' }, menus }).match(/class="camap-v3-footer__item"/g) ?? []).length, 5, 'Limit above the real item count cannot invent links');
  assert.equal((renderFooter({ settings: { menuLimit: '0' }, menus }).match(/class="camap-v3-footer__item"/g) ?? []).length, 5, 'Invalid limit falls back to the default');

  // Identificação: nome configurado, ou o nome real do site quando vazio.
  assert.match(renderFooter({ settings: { siteName: 'CAMAP-AGP' }, menus }), /<p class="camap-v3-footer__name">CAMAP-AGP<\/p>/);
  assert.match(renderFooter({ menus, siteName: 'CAMAP-AGP' }), /<p class="camap-v3-footer__name">CAMAP-AGP<\/p>/, 'Falls back to the real site name');
  assert.match(renderFooter({ settings: { tagline: 'Gerência de Projetos' }, menus }), /<p class="camap-v3-footer__tagline">Gerência de Projetos<\/p>/);
  assert.match(renderFooter({ settings: { note: 'Todos os direitos reservados.' }, menus }), /<p class="camap-v3-footer__note">Todos os direitos reservados\.<\/p>/);

  // Só identificação (sem menu) ainda é conteúdo real: o rodapé aparece.
  const idOnly = renderFooter({ settings: { siteName: 'CAMAP-AGP', tagline: 'Projetos de Poços' } });
  assert.match(idOnly, /camap-v3-footer__identity/);
  assert.equal((idOnly.match(/camap-v3-footer__item/g) ?? []).length, 0, 'No links are invented when there are no menus');

  /* Spec 4.5: as colunas do rodapé refletem os MENUS REAIS do site. Não
     * existe mais lista manual — nenhum link pode ser inventado pelo painel. */
    const invented = JSON.stringify([{ titulo: 'Institucional', links: [{ texto: 'Quem somos?', url: '/article/quem-somos' }] }]);
    const inventedHtml = renderFooter({ settings: { columns: invented }, menus });
    assert.doesNotMatch(inventedHtml, /Quem somos\?/, 'A manual column can never publish a link that is not a real menu item');
    assert.doesNotMatch(inventedHtml, /article\/quem-somos/, 'The invented address never reaches the markup');
    assert.equal((inventedHtml.match(/class="camap-v3-footer__item"/g) ?? []).length, 5, 'Only the 5 real menu items are rendered');
    assert.equal(inventedHtml, renderFooter({ menus }), 'The removed `columns` setting is inert: output equals the pure menu render');

    // Nem um JSON hostil em `columns` produz markup: o caminho não existe mais.
  const hostile = JSON.stringify([{ titulo: 'Links', links: [
    { texto: 'Perigo', url: 'javascript:alert(1)' },
    { texto: 'Dados', url: 'data:text/html,x' },
      { texto: 'Rede', url: '//evil.example' }
  ] }]);
  const hostileHtml = renderFooter({ settings: { columns: hostile }, menus: [] });
  assert.doesNotMatch(hostileHtml, /javascript:|data:text|evil\.example/);
    assert.equal(hostileHtml, '', 'With the manual path gone, only identity/note can render');

    // Endereço do menu real que não serve ainda é saneado como nos demais módulos.
    const unsafeMenus = [{ id: 9, title: 'Suspeito', path: 'javascript:alert(1)', published: true }];
    const unsafeHtml = renderFooter({ menus: unsafeMenus });
    assert.doesNotMatch(unsafeHtml, /javascript:/);
    assert.match(unsafeHtml, /href="#"/, 'Blocked URLs collapse to "#" exactly like the other modules');

  // Marcação no rótulo real é escapada, nunca interpretada.
  assert.doesNotMatch(renderFooter({ settings: { siteName: '<img src=x onerror=1>' }, menus }), /<img/);

  /* Roteamento: o `path` do menu é relativo à raiz, mas o host navega por
   * hash. Sem o `#` o clique abandona o SPA; por isso todo link interno sai
   * como `#/...`. URL externa e rota já em hash passam intactas. */
  {
    const routed = renderFooter({ menus });
    assert.match(routed, /href="#\/category\/estrutura\?layout=list">Estrutura<\/a>/, 'Internal menu path becomes a hash route');
    assert.match(routed, /href="#\/article\/contatos">Contatos<\/a>/, 'Article path becomes a hash route');
    assert.equal((routed.match(/href="\/(?!\/)/g) ?? []).length, 0, 'No bare site-relative link leaves the SPA');

    const external = [
      { id: 30, parentId: 0, title: 'Portal', path: 'https://petrobrasbr.sharepoint.com/teams/camap-agp', published: true, ordering: 1 },
      { id: 31, parentId: 0, title: 'Escreva', path: 'mailto:camap@petrobras.com.br', published: true, ordering: 2 },
      { id: 32, parentId: 0, title: 'Ja roteado', path: '#/category/agenda?layout=list', published: true, ordering: 3 }
    ];
    const externalHtml = renderFooter({ menus: external });
    assert.match(externalHtml, /href="https:\/\/petrobrasbr\.sharepoint\.com\/teams\/camap-agp">Portal<\/a>/, 'External URL is left untouched');
    assert.match(externalHtml, /href="mailto:camap@petrobras\.com\.br">Escreva<\/a>/, 'mailto is left untouched');
    assert.equal((externalHtml.match(/#\/#\//g) ?? []).length, 0, 'An already-routed path is not double-prefixed');
    assert.match(externalHtml, /href="#\/category\/agenda\?layout=list">Ja roteado<\/a>/, 'An already-routed path keeps its single hash');
  }

  // Contrato de módulo: `name`, `settings`, `settingsSchema`, `render(context)`.
  assert.equal(footerModule.name, 'mod_footer_menu');
  assert.equal(typeof footerModule.render, 'function');
  assert.ok(Array.isArray(footerModule.settingsSchema));
  assert.equal(footerModule.settingsSchema.length, 4, 'The manual `columns` parameter was removed: only real settings remain');
  assert.ok(!footerModule.settingsSchema.some((entry) => entry.name === 'columns'), 'No schema entry may re-expose an invented-links field');
  assert.ok(!('columns' in footerModule.settings), 'No default may re-expose an invented-links field');
  assert.match(footerModule.render({ menus }), /camap-v3-footer/);
  assert.equal(footerModule.render({}), '', 'The module render honours the honest empty state too');

  /*
   * FOOTER-01 (28/11/2026) — render com os settings REAIS da instância 18
   * de produção, "CAMAP V3 — Rodapé institucional"
   * (tmp/news-01/instancias-producao.json: siteName, tagline, columns e
   * note vazios; menuLimit "8"), copiados aqui como contrato. O render
   * acontece com os menus reais do site: os links saem do
   * `context.menus`, nunca de lista manual.
   */
  const INSTANCE_18_SETTINGS = { siteName: '', tagline: '', columns: '', menuLimit: '8', note: '' };
  const instance18 = renderFooter({ settings: INSTANCE_18_SETTINGS, menus });
  assert.match(instance18, /^<div class="camap-v3-footer">/, 'instância 18 renderiza o rodapé com os menus reais');
  assert.doesNotMatch(instance18, /camap-v3-footer__name/, 'siteName vazio da instância 18 não gera elemento de nome');
  assert.doesNotMatch(instance18, /camap-v3-footer__tagline/, 'tagline vazia da instância 18 não gera elemento');
  assert.doesNotMatch(instance18, /camap-v3-footer__bottom/, 'note vazio da instância 18 não gera a faixa inferior');
  assert.equal((instance18.match(/class="camap-v3-footer__item"/g) ?? []).length, 5, 'menuLimit "8" mantém os 5 itens reais de primeiro nível');

    /* CSS proprio da extensao: paridade visual com a especificacao 4.5 e
     * ausencia de dependencia do shell. Nenhuma dessas assercoes existia antes
     * desta retomada, e cada uma falha se a folha voltar aos valores antigos. */
    const rule = (selector) => css.slice(css.indexOf(selector)).split('}')[0];

    assert.match(rule('.camap-v3-footer{'), /background:var\(--camap-footer,#002d3c\)/, 'Footer paints the spec navy background');
        assert.match(rule('.camap-v3-footer{'), /color:#fff/);

    const inner = rule('.camap-v3-footer__inner{');
    assert.match(inner, /grid-template-columns:1\.4fr \.7fr \.7fr 1\.2fr/, 'Spec 4.5 four-column grid');
    assert.match(inner, /gap:50px/, 'Spec 4.5 grid gap');
    /* FOOTER-02 (07/12/2026, decisão do usuário): faixa de 280px a 1920. Os espaços
     * diminuem (65 -> 30, links 44 -> 28 de altura mínima, intervalo 12 -> 4);
     * cada asserção falha se a folha voltar aos valores da 0.4.0. */
    assert.match(inner, /padding-block:30px/, 'FOOTER-02 block padding');
    assert.doesNotMatch(inner, /padding-block:65px/, 'FOOTER-02 drops the 65px block padding');
    assert.match(rule('.camap-v3-footer__links{'), /gap:4px/, 'FOOTER-02 link gap');
    assert.match(rule('.camap-v3-footer__item a{'), /min-height:28px/, 'FOOTER-02 link height (≥24px, WCAG 2.2 AA 2.5.8)');

    const columnTitle = rule('.camap-v3-footer__column-title{');
    assert.match(columnTitle, /font:700 12px Manrope/, 'Column titles are 700 12px Manrope');
    assert.match(columnTitle, /letter-spacing:\.1em/);
    assert.match(columnTitle, /text-transform:uppercase/);
    assert.match(columnTitle, /color:var\(--camap-teal-light,#65d1bd\)/, 'Spec 4.5 column title uses the canonical teal-light token');

    assert.match(rule('.camap-v3-footer__item a{'), /font-size:13px/);
        assert.match(css, /color:#d6e4e6/, 'Links use the spec light blue');
        assert.match(css, /color:#9bb4bb/, 'Brand and contact text use the spec muted tone');
    assert.match(css, /font-size:13px;\s*line-height:1\.6/, 'Brand text is 13px/1.6');

    const bottom = rule('.camap-v3-footer__bottom{');
    assert.match(bottom, /padding-block:18px/);
    assert.match(bottom, /border-top:1px solid rgba\(255,255,255,\.12\)/, 'Spec 4.5 hairline separator');
    assert.match(bottom, /font-size:11px/);
    assert.match(bottom, /color:#78949a/);

    assert.match(css, /@media \(max-width:960px\)/);
    assert.match(css, /@media \(max-width:720px\)/);
    assert.match(css, /grid-template-columns:1\.4fr 1fr 1fr/, 'Tablet step of spec 4.5');
    assert.match(css, /grid-template-columns:1fr 1fr/, 'Mobile step of spec 4.5');

    // Diretriz modular: nenhum seletor do shell, nenhuma dependencia de posicao,
    // e as restricoes do host (css-tree recusa url() e @import). Os comentarios
    // sao removidos antes da checagem: eles explicam justamente por que a
    // extensao NAO usa a posicao, e menciona-la em prosa nao e acoplamento.
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(rules, /__position--/, 'The extension never targets a shell position');
    assert.doesNotMatch(css, /url\(|@import/, 'Host CSS parser rejects url() and @import');
    assert.doesNotMatch(rules, /camap-v3-template/, 'The extension never depends on the template shell class');
    for (const selector of ['.camap-v3-footer{', '.camap-v3-footer a{', '.camap-v3-footer__inner{']) {
      assert.ok(css.includes(selector), `Selector rooted in the extension: ${selector}`);
    }
    assert.equal(css.charCodeAt(0), 0x2f, 'No BOM in the packaged CSS');

    // Tabela 2 da spec: nenhum token fora dela, nenhum fallback divergente.
    // A lista de tokens proibidos cobre a familia legada `--camap-v3-*` e os
    // nomes fora da tabela que a revisao apontou nesta folha.
    for (const bad of ['--camap-white', '--camap-navy,', '--camap-teal,', '--camap-font-display', '--camap-v3-']) {
      assert.equal(css.includes(bad), false, `Token fora da tabela 2 em footer.css: ${bad}`);
    }
    assert.ok(/outline:3px solid rgba\(249,198,35,\.7\)/.test(css), 'O foco visivel segue a spec 2');
    assert.ok(css.includes('outline-offset:3px'), 'O deslocamento do foco segue a spec 2');

    /*
     * FOOTER-01 — CSS próprio no padrão aprovado da home (modelo news-band
     * 0.3.0, commit 323a28a). Isolamento primeiro: nenhum seletor do shell
     * (comentário pode). A raiz ganhou o recuo clamp que alinha o conteúdo
     * em x=153; os contêineres internos (`__inner`, `__note` na faixa
     * `__bottom`) não podem ser presos na coluna de 1180px nem
     * centralizados: o conteúdo ocupa a largura toda do bloco, dentro do
     * recuo da raiz.
     */
    const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(cssNoComments, /width:min\(1180px/, 'nenhum contêiner preso na coluna de 1180px');
    assert.doesNotMatch(cssNoComments, /max-width:var\(--camap-container,1180px\)/, 'nenhum max-width de 1180px');
    assert.doesNotMatch(cssNoComments, /margin-inline:auto/, 'nenhum conteúdo centralizado: o rodapé começa em x=153 como as demais faixas');
    for (const selector of ['.camap-v3-footer__inner', '.camap-v3-footer__bottom', '.camap-v3-footer__note']) {
      const block = rule(selector);
      assert.ok(block, `a regra de ${selector} existe`);
      assert.doesNotMatch(block, /1180px|margin-inline:auto/, `${selector} sem largura máxima nem centralização`);
    }
    // O recuo da raiz: box-sizing + o MESMO clamp do news-band/hero.
    const rootRule = rule('.camap-v3-footer{');
    assert.match(rootRule, /box-sizing:border-box/, 'raiz com box-sizing:border-box');
    assert.match(rootRule, /padding-inline:clamp\(24px,5vw,72px\)/, 'raiz com o recuo clamp igual ao hero/news-band (x=153)');
    assert.match(rootRule, /padding-block:8px/, 'o padding-block original do rodapé permanece');
    assert.match(rootRule, /background:var\(--camap-footer,#002d3c\)/, 'o fundo de referência do rodapé permanece');

  // manifest.json consistente com o módulo (FOOTER-02 eleva a versão).
  const manifest = JSON.parse(readFileSync(fileURLToPath(new URL('./manifest.original.json', import.meta.url)), 'utf8'));
  assert.equal(manifest.key, 'camap-v3-footer');
  assert.equal(manifest.type, 'Module');
  assert.equal(manifest.entryPointUrl, './module.js');
  assert.equal(manifest.version, '0.5.0', 'FOOTER-02 eleva a versão da extensão');
  assert.deepEqual(
    manifest.params.map((param) => param.name).sort(),
    footerModule.settingsSchema.map((param) => param.name).sort()
  );
  // Metadados do XML: rótulos de parâmetro até 200 caracteres e descrição até 500.
  assert.ok(manifest.description.length <= 500, `descrição do manifesto até 500 caracteres (tem ${manifest.description.length})`);
  for (const param of manifest.params) {
    assert.ok(param.label.length <= 200, `rótulo do parâmetro ${param.name} até 200 caracteres (tem ${param.label.length})`);
  }
}
