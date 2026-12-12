import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { parseJoomlaManifest } from '../../src/libraries/minijoomla/application/joomla-manifest.js';
import modMjQuickLinksPro, { resolveProItems, introImage, articleIconName, resolveCardWidth, percentGridStyle } from '../../extensions/exemplos-spfx/modules/mod_mj_quick_links_pro/module.js';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../..');

/* Módulo falso do contrato de ícones da MiniJoomla 0.19.0 (frente C em
 * paralelo): `context.icon(nome, { size })` devolve `<svg …>` para nomes da
 * biblioteca e '' para desconhecidos — o módulo nunca monta SVG. */
const ICON_LIBRARY = new Set(['link', 'share']);
function fakeIcon(name, options = {}) {
  if (!ICON_LIBRARY.has(String(name))) return '';
  const size = Number(options.size) || 20;
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor"><path d="M4 4h16v16H4z"></path></svg>`;
}

function article(overrides = {}) {
  return {
    id: 1, title: 'Portal exemplo', alias: 'portal-exemplo', introtext: 'Resumo do <strong>portal</strong> interno',
    fulltext: '', categoryId: 1, categoryAlias: 'links', featured: false,
    publishUp: '2026-01-01T00:00:00Z', publishDown: null, created: '2026-01-01T00:00:00Z',
    modified: '2026-01-01T00:00:00Z', author: 'Pessoa Exemplo', authorAlias: '', language: '',
    attribsJson: {}, tags: [], ...overrides
  };
}

function settings(overrides = {}) {
  return { ...modMjQuickLinksPro.settings, categoryAlias: 'links', ...overrides };
}

export function runModMjQuickLinksProTests() {
  // 1. XML válido no parser real.
  const xml = readFileSync(resolve(repoRoot, 'extensions/exemplos-spfx/modules/mod_mj_quick_links_pro/mod_mj_quick_links_pro.xml'), 'utf8');
  const manifest = parseJoomlaManifest(xml, { baseUrl: '/x/', manifestPath: 'modules/mod_mj_quick_links_pro/mod_mj_quick_links_pro.xml' });
  assert.equal(manifest.key, 'mod_mj_quick_links_pro');
  assert.equal(manifest.version, '0.4.0');
  assert.ok(manifest.styles.some((style) => style.includes('quick-links-pro.css')));

  // 2. Defaults do XML = settings; schema casa.
  const byName = Object.fromEntries(manifest.params.map((param) => [param.name, param.default]));
  assert.deepEqual(byName, modMjQuickLinksPro.settings);
  assert.equal(manifest.params.length, modMjQuickLinksPro.settingsSchema.length);
  for (const definition of modMjQuickLinksPro.settingsSchema) {
    assert.ok(manifest.params.find((param) => param.name === definition.name), `parâmetro ${definition.name} no XML`);
  }

  // 3. displayStyle cards (default): card com imagem, título, resumo (texto puro do introtext) e tooltip.
  const cards = modMjQuickLinksPro.render({
    settings: settings(),
    articles: [article({ attribsJson: { images: { image_intro: 'https://exemplo.invalid/i.png', image_intro_alt: 'Alt' } } }), article({ id: 2, alias: 'sem-img', title: 'Sem imagem', introtext: '' })]
  });
  assert.match(cards, /class="mod-mj-quick-links-pro"/);
  assert.match(cards, /data-mj-module="mod_mj_quick_links_pro"/);
  assert.match(cards, /data-style="cards"/);
  assert.match(cards, /<img class="mod-mj-quick-links-pro__icon" src="https:\/\/exemplo.invalid\/i.png" alt="Alt"/);
  assert.match(cards, /mod-mj-quick-links-pro__icon--initial[^>]*>S</, 'inicial do título');
  assert.match(cards, /Resumo do portal interno/, 'resumo em texto puro (tags removidas)');
  assert.ok(!cards.includes('<strong>'), 'introtext vira texto puro');
  assert.match(cards, /title="Resumo do portal internal?"|title="Resumo do portal interno"/);

  // 3b. tooltip c/ resumo vazio usa a URL CRU do Link A (sem escape duplo).
  const tooltipUrl = modMjQuickLinksPro.render({
    settings: settings(),
    articles: [article({ introtext: '', attribsJson: { urls: { urla: 'https://exemplo.invalid/x?y=1&z=2' } } })]
  });
  assert.match(tooltipUrl, /title="https:\/\/exemplo\.invalid\/x\?y=1&amp;z=2"/);
  assert.ok(!tooltipUrl.includes('&amp;amp;'), 'tooltip sem escape duplo');

  // 3c. tooltip NUNCA mostra a URL crua rejeitada (javascript:) — cai no título.
  const hostileTooltip = modMjQuickLinksPro.render({
    settings: settings(),
    articles: [article({ introtext: '', attribsJson: { urls: { urla: 'javascript:alert(1)' } } })]
  });
  assert.ok(!hostileTooltip.includes('title="javascript:'), 'tooltip não exibe a URL hostil');
  assert.ok(!hostileTooltip.includes('javascript:'), 'nenhum javascript: no HTML');
  assert.match(hostileTooltip, /title="Portal exemplo"/, 'tooltip cai no título quando o Link A é rejeitado');

  // 4. buttons: pílula com ícone + texto; list: borda esquerda no hover (classe distinta).
  const buttons = modMjQuickLinksPro.render({ settings: settings({ displayStyle: 'buttons' }), articles: [article()] });
  assert.match(buttons, /data-style="buttons"/);
  assert.match(buttons, /mod-mj-quick-links-pro__button/);
  assert.ok(buttons.includes('mod-mj-quick-links-pro__grid--buttons'));
  assert.ok(!buttons.includes('mod-mj-quick-links-pro__grid--cards'));
  const list = modMjQuickLinksPro.render({ settings: settings({ displayStyle: 'list' }), articles: [article()] });
  assert.match(list, /data-style="list"/);
  assert.match(list, /mod-mj-quick-links-pro__list-item/);
  assert.ok(list.includes('mod-mj-quick-links-pro__grid--list'));

  // 5. displayStyle inválido cai em cards.
  const fallback = modMjQuickLinksPro.render({ settings: settings({ displayStyle: 'tabela' }), articles: [article()] });
  assert.match(fallback, /data-style="cards"/);

  // 6. Description da seção exibe como texto puro; vazio oculta.
  const withDescription = modMjQuickLinksPro.render({ settings: settings({ description: 'Seção de <em>atalhos</em>' }), articles: [article()] });
  assert.match(withDescription, /mod-mj-quick-links-pro__description">Seção de atalhos</);
  assert.ok(!withDescription.includes('<em>'));
  assert.ok(!modMjQuickLinksPro.render({ settings: settings(), articles: [article()] }).includes('mod-mj-quick-links-pro__description'));

  // 7. Link A: nova aba com targeta _blank (noopener); externo sem targeta também abre nova aba.
  const external = modMjQuickLinksPro.render({
    settings: settings(),
    articles: [article({ attribsJson: { urls: { urla: 'https://exemplo.invalid/x', targeta: '_blank' } } }), article({ id: 3, alias: 'ext2', title: 'Ext sem targeta', attribsJson: { urls: { urla: 'https://exemplo.invalid/y' } } })]
  });
  assert.match(external, /href="https:\/\/exemplo.invalid\/x" target="_blank" rel="noopener noreferrer"/);
  assert.match(external, /href="https:\/\/exemplo.invalid\/y" target="_blank" rel="noopener noreferrer"/);

  // 8. javascript: bloqueada ⇒ rota do artigo; mesma aba.
  const blocked = modMjQuickLinksPro.render({
    settings: settings(),
    articles: [article({ attribsJson: { urls: { urla: 'javascript:alert(1)', targeta: '_blank' } } })]
  });
  assert.ok(!blocked.includes('javascript:'));
  assert.match(blocked, /href="#\/article\/portal-exemplo"/);
  assert.ok(!blocked.includes('target="_blank"'));

  // 9. Título/summary com <script> escapam.
  const escaped = modMjQuickLinksPro.render({
    settings: settings(),
    articles: [article({ title: '<script>alert(1)</script>', introtext: 'Texto com <script>x</script> e "aspas"' })]
  });
  assert.ok(!escaped.includes('<script>'));
  assert.match(escaped, /&lt;script&gt;/);
  assert.ok(escaped.includes('&quot;aspas&quot;'));

  // 10. Estado vazio ⇒ '': sem alias/artigos/outra categoria/não publicado.
  assert.equal(modMjQuickLinksPro.render({ settings: settings(), articles: [] }), '');
  assert.equal(modMjQuickLinksPro.render({ settings: settings({ categoryAlias: '' }), articles: [article()] }), '');
  assert.equal(modMjQuickLinksPro.render({ settings: settings(), articles: [article({ categoryAlias: 'outra' })] }), '');
  assert.equal(modMjQuickLinksPro.render({ settings: settings(), articles: [article({ id: 30, alias: 'futuro', title: 'F', publishUp: '2999-01-01T00:00:00Z' }), article({ id: 31, alias: 'exp', title: 'E', publishDown: '2000-01-01T00:00:00Z' })] }), '');

  // 11. Ordenação: ordering vence; senão título/publishUp.
  const ordering = resolveProItems(settings(), [
    article({ id: 10, alias: 'b', title: 'B', ordering: 1 }),
    article({ id: 11, alias: 'a', title: 'A', ordering: 2 })
  ], undefined);
  assert.deepEqual(ordering.map((item) => item.title), ['B', 'A'], 'ordering vence');
  const byTitle = resolveProItems(settings(), [article({ id: 12, alias: 'z', title: 'Z' }), article({ id: 13, alias: 'a', title: 'A' })], undefined);
  assert.deepEqual(byTitle.map((item) => item.title), ['A', 'Z']);
  const byDate = resolveProItems(settings({ orderBy: 'publishUp' }), [article({ id: 14, alias: 'novo', title: 'Novo', publishUp: '2026-06-01T00:00:00Z' }), article({ id: 15, alias: 'velho', title: 'Velho', publishUp: '2026-01-01T00:00:00Z' })], undefined);
  assert.deepEqual(byDate.map((item) => item.title), ['Novo', 'Velho']);

  // 12. introImage: data:/javascript: rejeitadas.
  assert.equal(introImage(article({ attribsJson: { images: { image_intro: 'data:image/png;base64,x' } } })), '');
  assert.equal(introImage(article({ attribsJson: { images: { image_intro: 'javascript:alert(1)' } } })), '');

  // 12b. Imagem embutida no texto quando image_intro vazio; image_intro declarado vence.
  assert.equal(introImage(article({ introtext: '<p><img src="/uploads/no-texto.jpg" alt="Foto do link"></p>', attribsJson: {} })).src, '/uploads/no-texto.jpg', 'primeira <img> do introtext');
  assert.equal(introImage(article({ introtext: '<p><img src="/uploads/no-texto.jpg" alt="Foto do link"></p>', attribsJson: {} })).alt, 'Foto do link', 'alt da <img> embutida');
  assert.equal(introImage(article({ introtext: '', fulltext: '<p><img src="/uploads/full.jpg" alt="Do fulltext"></p>', attribsJson: {} })).src, '/uploads/full.jpg', 'introtext vazio cai no fulltext');
  const declaredIcon = introImage(article({ introtext: '<p><img src="/uploads/no-texto.jpg" alt="ignorada"></p>', attribsJson: { images: { image_intro: '/uploads/capa.jpg', image_intro_alt: 'Capa' } } }));
  assert.equal(declaredIcon.src, '/uploads/capa.jpg', 'image_intro declarado vence');
  assert.equal(declaredIcon.alt, 'Capa', 'image_intro_alt declarado vence');

  // 12c. data-src nao e lido; entidades ⇒ sem imagem; render usa a <img> do texto.
  assert.equal(introImage(article({ introtext: '<p><img data-src="/uploads/lazy.jpg" alt="tardio"></p>', attribsJson: {} })), '', 'data-src nunca vira src');
  assert.equal(introImage(article({ introtext: '<p><img src="&#106;avascript:alert(1)" alt="x"></p>', attribsJson: {} })), '', 'entidade decodificada e recusada');
  const embeddedIcon = modMjQuickLinksPro.render({
    settings: settings(),
    articles: [article({ title: 'Link com foto', introtext: '<p><img src="/uploads/icone.jpg" alt="Ícone"></p>', attribsJson: {} })]
  });
  assert.match(embeddedIcon, /<img class="mod-mj-quick-links-pro__icon" src="\/uploads\/icone\.jpg" alt="Ícone"/, '<img> do texto vira ícone');

  // 13. CSS: sem url(/@import/!important; seletores começam pela raiz.
  const css = readFileSync(resolve(repoRoot, 'extensions/exemplos-spfx/media/mod_mj_quick_links_pro/css/quick-links-pro.css'), 'utf8');
  assert.ok(!css.includes('url(') && !css.includes('@import') && !css.includes('!important'));
  for (const line of css.split('\n')) {
    const match = /^([^@}]+)\{\s*$/.exec(line.trim());
    if (match) assert.ok(match[1].startsWith('.mod-mj-quick-links-pro'), `seletor fora da raiz: ${match[1]}`);
  }

  // 13b. CSS do tamanho uniforme nos 3 estilos: itens do mesmo tamanho do maior.
  assert.match(css, /\.mod-mj-quick-links-pro__grid--cards \{[^}]*grid-auto-rows: 1fr;/s, 'cartões: linhas iguais ao mais alto');
  assert.match(css, /\.mod-mj-quick-links-pro__grid--buttons \{[^}]*grid-template-columns: repeat\(auto-fill, minmax\(170px, 1fr\)\);[^}]*grid-auto-rows: 1fr;/s, 'pílulas: colunas e linhas iguais');
  assert.match(css, /\.mod-mj-quick-links-pro__grid--list \{[^}]*grid-auto-rows: 1fr;/s, 'lista: mesma altura de linha');
  assert.match(css, /\.mod-mj-quick-links-pro__entry \{[^}]*display: flex;/s, '<li> flex em todos os estilos');
  assert.match(css, /\.mod-mj-quick-links-pro__card \{[^}]*flex: 1;/s, 'cartão estica');
  assert.match(css, /\.mod-mj-quick-links-pro__button \{[^}]*flex: 1;/s, 'pílula estica');
  assert.match(css, /\.mod-mj-quick-links-pro__list-item \{[^}]*flex: 1;/s, 'linha da lista estica (largura uniforme)');
  assert.ok(!/white-space: nowrap|text-overflow/.test(css), 'título/resumo sem corte');
  assert.match(css, /\.mod-mj-quick-links-pro__card-title \{[^}]*overflow-wrap: anywhere;/s, 'título do cartão quebra linha');
  assert.match(css, /\.mod-mj-quick-links-pro__text \{[^}]*overflow-wrap: anywhere;/s, 'texto da pílula quebra linha');
  assert.ok(!/^\s*--mod-|\{\s*--mod-|:\s*--mod-[\w-]+\s*;/m.test(css.replace(/var\([^)]*\)/g, '')), 'sem declaração de custom property no CSS');

  // 13c. Ícone do artigo (attribsJson.icon via context.icon) nos 3 estilos,
  // com o tamanho de cada estilo (40 cartões / 20 pílulas / 24 lista).
  const iconedArticle = article({ attribsJson: { icon: 'link', images: { image_intro: '/capa.jpg', image_intro_alt: 'Capa' } } });
  for (const [style, size] of [['cards', 40], ['buttons', 20], ['list', 24]]) {
    const seenSizes = [];
    const html = modMjQuickLinksPro.render({
      settings: settings({ displayStyle: style }),
      articles: [iconedArticle],
      icon: (name, options) => { seenSizes.push(options?.size); return fakeIcon(name, options); }
    });
    assert.match(html, /<span class="mod-mj-quick-links-pro__icon mod-mj-quick-links-pro__icon--svg" aria-hidden="true"><svg/, `estilo ${style} usa o ícone do artigo`);
    assert.deepEqual(seenSizes, [size], `estilo ${style} pede o ícone no tamanho ${size}px`);
    assert.ok(!html.includes('/capa.jpg'), `estilo ${style}: ícone do artigo vence a imagem`);
  }

  // 13d. context.icon ausente (host antigo) ⇒ sem SVG e sem erro, comportamento de antes.
  const noHostIcon = modMjQuickLinksPro.render({ settings: settings(), articles: [iconedArticle] });
  assert.ok(!noHostIcon.includes('<svg'));
  assert.match(noHostIcon, /<img class="mod-mj-quick-links-pro__icon" src="\/capa\.jpg"/, 'cai na imagem de introdução');

  // 13e. Ícone desconhecido cai na imagem/inicial.
  const unknownIcon = modMjQuickLinksPro.render({ settings: settings(), articles: [article({ attribsJson: { icon: 'nao-existe' } })], icon: fakeIcon });
  assert.ok(!unknownIcon.includes('<svg'));
  assert.match(unknownIcon, /--initial/, 'nome fora da biblioteca degenera na inicial');

  // 13f. showIcons (radio 1/0, padrão 1): desligado oculta TODO o visual em
  // todos os estilos (inclusive o wrapper do ícone do cartão).
  assert.equal(modMjQuickLinksPro.settings.showIcons, true, 'mostrar ícones ligado por padrão');
  for (const style of ['cards', 'buttons', 'list']) {
    const hidden = modMjQuickLinksPro.render({
      settings: settings({ displayStyle: style, showIcons: false }),
      articles: [iconedArticle], icon: fakeIcon
    });
    assert.ok(!hidden.includes('__icon'), `estilo ${style} sem visual`);
    assert.ok(!hidden.includes('card-icon'), `estilo ${style} sem wrapper de ícone`);
    assert.match(hidden, /Portal exemplo/, 'o título continua');
  }
  const hiddenLegacy = modMjQuickLinksPro.render({
    settings: settings({ showIcons: '0' }), articles: [article()], icon: fakeIcon
  });
  assert.ok(!hiddenLegacy.includes('__icon'), "showIcons='0' (host antigo) também oculta");
  const shownLegacy = modMjQuickLinksPro.render({
    settings: settings({ showIcons: '1' }), articles: [article()], icon: fakeIcon
  });
  assert.ok(shownLegacy.includes('__icon'), "showIcons='1' mostra");

  // 13g. articleIconName: função pura do nome do ícone do artigo.
  assert.equal(articleIconName(article({ attribsJson: { icon: 'link' } })), 'link');
  assert.equal(articleIconName(article({ attribsJson: '{"icon":"share"}' })), 'share', 'attribsJson em string também vale');
  assert.equal(articleIconName(article({ attribsJson: {} })), '', 'sem ícone');
  assert.equal(articleIconName(article({ attribsJson: { icon: '' } })), '', 'ícone vazio');

  // 13h. cardWidth: resolveCardWidth valida 5–100; vazio/não número = null
  // (comportamento atual). Hosts antigos mandam string; aceita "90%" também.
  assert.equal(resolveCardWidth(''), null, 'vazio = grade automática');
  assert.equal(resolveCardWidth(null), null);
  assert.equal(resolveCardWidth(undefined), null);
  assert.equal(resolveCardWidth('abc'), null, 'não número = automática');
  assert.equal(resolveCardWidth('30'), 30);
  assert.equal(resolveCardWidth(90), 90, 'número do painel');
  assert.equal(resolveCardWidth('90%'), 90, '"90%" aceito');
  assert.equal(resolveCardWidth('3'), 5, 'abaixo do mínimo vira 5');
  assert.equal(resolveCardWidth('150'), 100, 'acima do máximo vira 100');
  assert.equal(percentGridStyle(30, 'cards'), 'grid-template-columns:repeat(auto-fit, calc(30% - 20px));justify-content:center;', 'cartões: menos o gap 20px');
  assert.equal(percentGridStyle(50, 'buttons'), 'grid-template-columns:repeat(auto-fit, calc(50% - 12px));justify-content:center;', 'botões: menos o gap 12px');
  assert.equal(percentGridStyle(90, 'list'), 'grid-template-columns:repeat(auto-fit, calc(90% - 4px));justify-content:center;', 'lista: menos o gap 4px');
  assert.equal(percentGridStyle('', 'cards'), '', 'sem cardWidth = sem style');

  // 13i-0. Na Lista, o teto de 320px nao pode vencer a largura em % (revisao M4b): regra com as duas classes.
  { const cssList = readFileSync(new URL('../../extensions/exemplos-spfx/media/mod_mj_quick_links_pro/css/quick-links-pro.css', import.meta.url), 'utf8');
    assert.match(cssList, /\.mod-mj-quick-links-pro__grid--list\.mod-mj-quick-links-pro__grid--percent[^{]*\{[^}]*max-width:\s*none/, 'Lista com % sem teto de 320px'); }
  // 13i. cardWidth nos 3 estilos: grade com modificador __grid--percent +
  // grid-template-columns auto-fit inline no <ul>; vazio não emite nada.
  for (const style of ['cards', 'buttons', 'list']) {
    for (const width of [30, 50, 90, 100]) {
      const withWidth = modMjQuickLinksPro.render({
        settings: settings({ displayStyle: style, cardWidth: width }),
        articles: [article()]
      });
      assert.ok(withWidth.includes('mod-mj-quick-links-pro__grid--percent'), `estilo ${style}, ${width}%: modificador percent presente`);
      assert.match(withWidth, new RegExp(`grid-template-columns:repeat\\(auto-fit, calc\\(${width}% - \\d+px\\)\\);justify-content:center;`), `estilo ${style}, ${width}%: grade inline`);
      assert.ok(withWidth.includes(`mod-mj-quick-links-pro__grid--${style}`), `estilo ${style}, ${width}%: classe do estilo mantida`);
    }
    const auto = modMjQuickLinksPro.render({ settings: settings({ displayStyle: style }), articles: [article()] });
    assert.ok(!auto.includes('__grid--percent'), `estilo ${style} sem cardWidth: sem modificador`);
    assert.ok(!auto.includes('grid-template-columns:'), `estilo ${style} sem cardWidth: sem grade inline`);
    assert.ok(!/<ul[^>]*style=/.test(auto), `estilo ${style} sem cardWidth: sem style na grade`);
    const legacyStr = modMjQuickLinksPro.render({ settings: settings({ displayStyle: style, cardWidth: '50' }), articles: [article()] });
    assert.ok(legacyStr.includes('calc(50% -'), `estilo ${style}: valor em string também aplica`);
  }

  // 13j. Regra 2 do lote 4: a regra base do botão (última classe do seletor
  // = __button, sem pseudo-classe) precisa de prefixo da raiz (≥ 2 classes)
  // e das propriedades que não podem herdar o visual do template; estados
  // (:hover) e regras de filhos (__icon dentro do botão) só refinam.
  const buttonBlocks = (css.match(/^[^{]*\{[^}]*\}/gm) ?? []);
  for (const block of buttonBlocks) {
    const selector = block.slice(0, block.indexOf('{')).trim();
    const parts = selector.split(': ')[0].split(' ');
    const lastClass = (parts.at(-1) ?? '').split('.').filter(Boolean).pop() ?? '';
    if (lastClass !== 'mod-mj-quick-links-pro__button') continue;
    const classCount = selector.split('.').filter((part) => part.trim()).length;
    assert.ok(classCount >= 2, `regra de botão (${selector}) precisa de ≥ 2 classes para vencer .camap-v3-template button`);
    if (selector.includes(':') || parts.length > 1) continue;
    assert.ok(/background:/.test(block), `${selector}: background explícito`);
    assert.ok(/(^|[^-])color:/.test(block), `${selector}: color explícito`);
    assert.ok(/border(-radius)?:/.test(block), `${selector}: border explícito`);
    assert.ok(/padding/.test(block), `${selector}: padding explícito`);
    assert.ok(/min-height/.test(block), `${selector}: min-height explícito`);
    assert.ok(/font-size/.test(block), `${selector}: font explícito`);
  }
  assert.ok(css.includes('.mod-mj-quick-links-pro .mod-mj-quick-links-pro__button {'), 'pílula com prefixo da raiz (especificidade (0,2,0))');

  // 13k. Padronização 12/12: a pílula lê as variáveis padrão --mj-button-…
  // (grupo "Botões" da aba Avançado, no invólucro do módulo), com os valores
  // de HEAD como reserva; sem nenhuma opção preenchida, o visual não muda.
  assert.match(css, /\.mod-mj-quick-links-pro \.mod-mj-quick-links-pro__button \{[^}]*background: var\(--mj-button-bg, linear-gradient\(90deg, var\(--mj-accent, #0b6e4f\), var\(--mj-accent-dark, #084f39\)\)\);/s, 'fundo do botão por variável');
  assert.match(css, /\.mod-mj-quick-links-pro \.mod-mj-quick-links-pro__button \{[^}]*color: var\(--mj-button-color, #fff\);/s, 'texto do botão por variável');
  assert.match(css, /\.mod-mj-quick-links-pro \.mod-mj-quick-links-pro__button \{[^}]*border-radius: var\(--mj-button-radius, 6px\);/s, 'raio do botão por variável');
  assert.match(css, /\.mod-mj-quick-links-pro \.mod-mj-quick-links-pro__button \{[^}]*font-size: var\(--mj-button-font-size, 14px\);/s, 'letra do botão por variável');
  assert.match(css, /\.mod-mj-quick-links-pro \.mod-mj-quick-links-pro__button \{[^}]*font-weight: var\(--mj-button-font-weight, 500\);/s, 'peso do botão por variável');
  assert.match(css, /\.mod-mj-quick-links-pro \.mod-mj-quick-links-pro__button \{[^}]*text-transform: var\(--mj-button-text-transform, none\);/s, 'caixa do botão por variável');
  assert.match(css, /\.mod-mj-quick-links-pro \.mod-mj-quick-links-pro__button:hover \{[^}]*background: var\(--mj-button-hover-bg, linear-gradient\(90deg, var\(--mj-accent, #0b6e4f\), var\(--mj-accent-dark, #084f39\)\)\);/s, 'fundo do hover por variável');
  assert.match(css, /\.mod-mj-quick-links-pro \.mod-mj-quick-links-pro__button:hover \{[^}]*color: var\(--mj-button-hover-color, #fff\);/s, 'texto do hover por variável');
  assert.doesNotMatch(css, /--mj-button-[a-z-]+\s*:/, 'nenhuma custom property declarada no CSS');

  console.log('ok - mod_mj_quick_links_pro (XML, defaults, 3 estilos + fallback, description, Link A/nova aba, javascript: bloqueada, escape, vazio, ordenação, CSS uniforme nos 3 estilos, ícone do artigo/host antigo, mostrar ícones, largura em % nos 3 estilos, regra 2 dos botões)');
}

if (process.argv[1] && process.argv[1].endsWith('mod_mj_quick_links_pro.test.js')) {
  runModMjQuickLinksProTests();
}
