import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { parseJoomlaManifest } from '../../src/libraries/minijoomla/application/joomla-manifest.js';
import modMjQuickLinksPro, { resolveProItems, introImage } from '../../extensions/exemplos-spfx/modules/mod_mj_quick_links_pro/module.js';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../..');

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
  assert.equal(manifest.version, '0.1.1');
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

  console.log('ok - mod_mj_quick_links_pro (XML, defaults, 3 estilos + fallback, description, Link A/nova aba, javascript: bloqueada, escape, vazio, ordenação, CSS)');
}

if (process.argv[1] && process.argv[1].endsWith('mod_mj_quick_links_pro.test.js')) {
  runModMjQuickLinksProTests();
}
