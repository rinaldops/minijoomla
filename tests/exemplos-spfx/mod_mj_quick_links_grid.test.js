import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { parseJoomlaManifest } from '../../src/libraries/minijoomla/application/joomla-manifest.js';
import modMjQuickLinksGrid, { introImage, resolveGridItems, articleIconSvg } from '../../extensions/exemplos-spfx/modules/mod_mj_quick_links_grid/module.js';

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
    id: 1, title: 'Portal exemplo', alias: 'portal-exemplo', introtext: '',
    fulltext: '', categoryId: 1, categoryAlias: 'links', featured: false,
    publishUp: '2026-01-01T00:00:00Z', publishDown: null, created: '2026-01-01T00:00:00Z',
    modified: '2026-01-01T00:00:00Z', author: 'Pessoa Exemplo', authorAlias: '', language: '',
    attribsJson: {}, tags: [], ...overrides
  };
}

export function runModMjQuickLinksGridTests() {
  // 1. XML válido no parser real.
  const xmlPath = 'extensions/exemplos-spfx/modules/mod_mj_quick_links_grid/mod_mj_quick_links_grid.xml';
  const xml = readFileSync(resolve(repoRoot, xmlPath), 'utf8');
  const manifest = parseJoomlaManifest(xml, { baseUrl: '/x/', manifestPath: 'modules/mod_mj_quick_links_grid/mod_mj_quick_links_grid.xml' });
  assert.equal(manifest.key, 'mod_mj_quick_links_grid');
  assert.equal(manifest.version, '0.3.0');
  assert.ok(manifest.styles.some((style) => style.includes('quick-links-grid.css')));

  // 2. Defaults do XML = settings; schema casa.
  const byName = Object.fromEntries(manifest.params.map((param) => [param.name, param.default]));
  assert.deepEqual(byName, modMjQuickLinksGrid.settings);
  assert.equal(manifest.params.length, modMjQuickLinksGrid.settingsSchema.length);
  for (const definition of modMjQuickLinksGrid.settingsSchema) {
    assert.ok(manifest.params.find((param) => param.name === definition.name), `parâmetro ${definition.name} no XML`);
  }

  // 3. Render com dados: cartão com inicial do título; rota interna na mesma aba.
  const html = modMjQuickLinksGrid.render({
    settings: { ...modMjQuickLinksGrid.settings, categoryAlias: 'links', listTitle: 'Atalhos' },
    articles: [article({ attribsJson: { images: { image_intro: 'https://exemplo.invalid/img.png', image_intro_alt: 'Logo' } } }), article({ id: 2, alias: 'sem-imagem', title: 'Sistema interno' })]
  });
  assert.match(html, /class="mod-mj-quick-links-grid"/);
  assert.match(html, /data-mj-module="mod_mj_quick_links_grid"/);
  assert.match(html, /Atalhos/);
  assert.match(html, /<img class="mod-mj-quick-links-grid__icon" src="https:\/\/exemplo.invalid\/img.png" alt="Logo"/);
  assert.match(html, /mod-mj-quick-links-grid__icon--initial[^>]*>S</, 'inicial do título no quadrado');
  assert.match(html, /href="#\/article\/portal-exemplo"/);
  assert.match(html, /href="#\/article\/sem-imagem"/);
  assert.ok(!html.includes('target="_blank"'), 'rota interna abre na mesma aba');

  // 4. Link A com targeta _blank abre em nova aba com noopener; javascript: bloqueado.
  const external = modMjQuickLinksGrid.render({
    settings: { ...modMjQuickLinksGrid.settings, categoryAlias: 'links' },
    articles: [article({ attribsJson: { urls: { urla: 'https://exemplo.invalid/x', targeta: '_blank' } } }), article({ id: 3, alias: 'mal', title: 'Malicioso', attribsJson: { urls: { urla: 'javascript:alert(1)', targeta: '_blank' } } })]
  });
  assert.match(external, /href="https:\/\/exemplo.invalid\/x" target="_blank" rel="noopener noreferrer"/);
  assert.ok(!external.includes('javascript:'));
  assert.match(external, /href="#\/article\/mal"/, 'javascript: cai para a rota do artigo');

  // 5. Título com <script> escapa (rótulo e title do link).
  const escaped = modMjQuickLinksGrid.render({
    settings: { ...modMjQuickLinksGrid.settings, categoryAlias: 'links' },
    articles: [article({ title: '<script>alert(1)</script>' })]
  });
  assert.ok(!escaped.includes('<script>alert'));
  assert.match(escaped, /&lt;script&gt;/);

  // 6. Imagem do artigo: data: e javascript: rejeitadas; alt escapa.
  assert.equal(introImage(article({ attribsJson: { images: { image_intro: 'data:image/png;base64,xxx' } } })), '', 'data: rejeitada');
  assert.equal(introImage(article({ attribsJson: { images: { image_intro: 'javascript:alert(1)' } } })), '', 'javascript: rejeitada');
  assert.equal(introImage(article({})), '', 'sem imagem');

  // 6b. Imagem embutida no texto quando image_intro vazio; image_intro declarado vence.
  assert.equal(introImage(article({
    introtext: '<p>Texto <img src="/uploads/no-texto.jpg" alt="Foto do atalho"></p>',
    attribsJson: {}
  })).src, '/uploads/no-texto.jpg', 'primeira <img> do introtext vira ícone');
  assert.equal(introImage(article({
    introtext: '<p>Texto <img src="/uploads/no-texto.jpg" alt="Foto do atalho"></p>',
    attribsJson: {}
  })).alt, 'Foto do atalho', 'alt da <img> embutida');
  assert.equal(introImage(article({
    introtext: '', fulltext: '<p><img src="/uploads/full.jpg" alt="Do texto completo"></p>',
    attribsJson: {}
  })).src, '/uploads/full.jpg', 'introtext vazio cai no fulltext');
  assert.equal(introImage(article({
    introtext: '<p><img src="/uploads/no-texto.jpg" alt="ignorada"></p>',
    attribsJson: { images: { image_intro: '/uploads/capa.jpg', image_intro_alt: 'Capa' } }
  })).src, '/uploads/capa.jpg', 'image_intro declarado vence');
  assert.equal(introImage(article({
    introtext: '<p><img src="/uploads/no-texto.jpg" alt="ignorada"></p>',
    attribsJson: { images: { image_intro: '/uploads/capa.jpg', image_intro_alt: 'Capa' } }
  })).alt, 'Capa', 'image_intro_alt declarado vence');
  assert.equal(introImage(article({
    introtext: '<p><img src="/uploads/no-texto.jpg" alt="alt declarado"></p>',
    attribsJson: { images: { image_intro: '   ' } }
  })).alt, 'alt declarado', 'image_intro em branco: a <img> do texto prevalece');
  assert.equal(introImage(article({
    introtext: '<p><img src="/uploads/no-texto.jpg"></p>', attribsJson: {}
  })).alt, 'Portal exemplo', 'alt da <img> vazio cai no título do artigo');
  assert.equal(introImage(article({
    introtext: '<p>Sem img</p>', attribsJson: { images: {} }
  })), '', 'images sem image_intro e sem <img> ⇒ sem ícone');

  // 6c. data-src nao e lido como src; entidades ⇒ sem imagem; sem imagem em lugar nenhum.
  assert.equal(introImage(article({
    introtext: '<p><img data-src="/uploads/lazy.jpg" alt="tardio"></p>', attribsJson: {}
  })), '', 'data-src nunca vira src');
  assert.equal(introImage(article({
    introtext: '<p><img src="&#106;avascript:alert(1)" alt="x"></p>', attribsJson: {}
  })), '', 'entidade decodificada e recusada');
  assert.equal(introImage(article({ introtext: 'Somente texto.', fulltext: '', attribsJson: {} })), '', 'sem imagem ⇒ sem <img>');

  // 6d. Render usa a <img> do texto como ícone.
  const embeddedHtml = modMjQuickLinksGrid.render({
    settings: { ...modMjQuickLinksGrid.settings, categoryAlias: 'links' },
    articles: [article({ title: 'Atalho com foto', introtext: '<p><img src="/uploads/icone.jpg" alt="Ícone"></p>', attribsJson: {} })]
  });
  assert.match(embeddedHtml, /<img class="mod-mj-quick-links-grid__icon" src="\/uploads\/icone\.jpg" alt="Ícone"/, '<img> do texto vira ícone');

  // 7. Estado vazio ⇒ '' (sem alias, sem artigos, outra categoria, não publicado).
  assert.equal(modMjQuickLinksGrid.render({ settings: { ...modMjQuickLinksGrid.settings, categoryAlias: 'links' }, articles: [] }), '');
  assert.equal(modMjQuickLinksGrid.render({ settings: { ...modMjQuickLinksGrid.settings, categoryAlias: 'links' }, articles: [article({ categoryAlias: 'outra' })] }), '');
  assert.equal(modMjQuickLinksGrid.render({ settings: { ...modMjQuickLinksGrid.settings }, articles: [article()] }), '');
  const unpublished = modMjQuickLinksGrid.render({
    settings: { ...modMjQuickLinksGrid.settings, categoryAlias: 'links' },
    articles: [
      article({ id: 20, alias: 'futuro', title: 'Futuro', publishUp: '2999-01-01T00:00:00Z' }),
      article({ id: 21, alias: 'expirado', title: 'Expirado', publishDown: '2000-01-01T00:00:00Z' }),
      article({ id: 22, alias: 'lixeira', title: 'Lixeira', trashed: true })
    ]
  });
  assert.equal(unpublished, '');

  // 8. Sem listTitle não renderiza o título próprio.
  const noTitle = modMjQuickLinksGrid.render({ settings: { ...modMjQuickLinksGrid.settings, categoryAlias: 'links' }, articles: [article()] });
  assert.ok(!noTitle.includes('mod-mj-quick-links-grid__title'));

  // 9. Ordenação: ordering vence; sem ordering, title (pt-BR) e publishUp desc.
  const ordering = modMjQuickLinksGrid.render({
    settings: { ...modMjQuickLinksGrid.settings, categoryAlias: 'links' },
    articles: [article({ id: 30, alias: 'b', title: 'B', ordering: 1 }), article({ id: 31, alias: 'a', title: 'A', ordering: 2 })]
  });
  assert.ok(ordering.indexOf('>B<') < ordering.indexOf('>A<'), 'ordering asc vence');
  const titleOrder = modMjQuickLinksGrid.render({
    settings: { ...modMjQuickLinksGrid.settings, categoryAlias: 'links', orderBy: 'title' },
    articles: [article({ id: 32, alias: 'z', title: 'Z' }), article({ id: 33, alias: 'a', title: 'A' })]
  });
  assert.ok(titleOrder.indexOf('>A<') < titleOrder.indexOf('>Z<'));
  const dateOrder = modMjQuickLinksGrid.render({
    settings: { ...modMjQuickLinksGrid.settings, categoryAlias: 'links', orderBy: 'publishUp' },
    articles: [article({ id: 34, alias: 'novo', title: 'Novo', publishUp: '2026-06-01T00:00:00Z' }), article({ id: 35, alias: 'velho', title: 'Velho', publishUp: '2026-01-01T00:00:00Z' })]
  });
  assert.ok(dateOrder.indexOf('>Novo<') < dateOrder.indexOf('>Velho<'));

  // 10. resolveGridItems: função pura usada pelo render (mesma lista).
  assert.deepEqual(resolveGridItems({ categoryAlias: '' }, [article()], undefined), []);
  assert.equal(resolveGridItems({ categoryAlias: 'links' }, [article()], (alias) => `#/rota/${alias}`).length, 1);

  // 10b. articleLink do host entrega URL já finalizáda/escapada (routeLink faz escapeHtml):
  // o módulo usa direto, sem re-escapar (& não duplica).
  const withArticleLink = modMjQuickLinksGrid.render({
    settings: { ...modMjQuickLinksGrid.settings, categoryAlias: 'links' },
    articles: [article({ alias: 'com-e-comercial' })],
    articleLink: (alias) => `https://site.invalid/p?x=1&amp;art=${encodeURIComponent(alias)}`
  });
  assert.match(withArticleLink, /href="https:\/\/site\.invalid\/p\?x=1&amp;art=com-e-comercial"/);
  assert.ok(!withArticleLink.includes('&amp;amp;'), 'sem escape duplo do articleLink do host');

  // 10c. Ícone do artigo (attribsJson.icon via context.icon, contrato 0.19.0):
  // vence a imagem; wrapper aria-hidden; e não aparece nos outros cartões.
  const iconed = modMjQuickLinksGrid.render({
    settings: { ...modMjQuickLinksGrid.settings, categoryAlias: 'links' },
    articles: [
      article({ attribsJson: { icon: 'link', images: { image_intro: '/capa.jpg', image_intro_alt: 'Capa' } } }),
      article({ id: 2, alias: 'sem-icone', title: 'Sem ícone', introtext: '<p><img src="/texto.jpg" alt="Do texto"></p>', attribsJson: {} })
    ],
    icon: fakeIcon
  });
  assert.match(iconed, /<span class="mod-mj-quick-links-grid__icon mod-mj-quick-links-grid__icon--svg" aria-hidden="true"><svg/, 'ícone do artigo via context.icon com wrapper decorativo');
  assert.ok(!iconed.includes('/capa.jpg'), 'ícone do artigo vence a imagem de introdução');
  assert.match(iconed, /<img class="mod-mj-quick-links-grid__icon" src="\/texto\.jpg"/, 'sem ícone no artigo mantém a imagem de introdução');

  // 10d. context.icon ausente (host antigo) ⇒ sem SVG e sem erro, comportamento de antes.
  const noHostIcon = modMjQuickLinksGrid.render({
    settings: { ...modMjQuickLinksGrid.settings, categoryAlias: 'links' },
    articles: [article({ attribsJson: { icon: 'link' } })]
  });
  assert.ok(!noHostIcon.includes('<svg'), 'sem context.icon não há SVG');
  assert.match(noHostIcon, /mod-mj-quick-links-grid__icon--initial/, 'cai na inicial do título');

  // 10e. Nome de ícone desconhecido (context.icon devolve '') cai na imagem/inicial.
  const unknown = modMjQuickLinksGrid.render({
    settings: { ...modMjQuickLinksGrid.settings, categoryAlias: 'links' },
    articles: [article({ attribsJson: { icon: 'nao-existe' } })],
    icon: fakeIcon
  });
  assert.ok(!unknown.includes('<svg'));
  assert.match(unknown, /--initial/, 'nome desconhecido degenera na inicial');

  // 10f. showIcons (radio 1/0, padrão 1): ligado mostra; desligado oculta TODO
  // o visual (igualmente com o valor string de host antigo).
  assert.equal(modMjQuickLinksGrid.settings.showIcons, true, 'mostrar ícones vem ligado por padrão');
  const hidden = modMjQuickLinksGrid.render({
    settings: { ...modMjQuickLinksGrid.settings, categoryAlias: 'links', showIcons: false },
    articles: [article({ attribsJson: { icon: 'link', images: { image_intro: '/capa.jpg' } } })],
    icon: fakeIcon
  });
  assert.ok(!hidden.includes('__icon'), 'showIcons=0 não emite ícone/imagem/inicial');
  assert.match(hidden, /<span class="mod-mj-quick-links-grid__label">Portal exemplo<\/span>/, 'continua mostrando o rótulo');
  const hiddenLegacy = modMjQuickLinksGrid.render({
    settings: { ...modMjQuickLinksGrid.settings, categoryAlias: 'links', showIcons: '0' },
    articles: [article()],
    icon: fakeIcon
  });
  assert.ok(!hiddenLegacy.includes('__icon'), "showIcons='0' (host antigo) também oculta");
  const shownLegacy = modMjQuickLinksGrid.render({
    settings: { ...modMjQuickLinksGrid.settings, categoryAlias: 'links', showIcons: '1' },
    articles: [article()],
    icon: fakeIcon
  });
  assert.ok(shownLegacy.includes('__icon'), "showIcons='1' mostra");

  // 10g. articleIconSvg: função pura do ícone do artigo (sem contexto ⇒ '').
  assert.ok(articleIconSvg(article({ attribsJson: { icon: 'link' } }), { icon: fakeIcon }).includes('<svg'));
  assert.equal(articleIconSvg(article({ attribsJson: { icon: 'link' } }), {}), '', 'sem context.icon ⇒ sem SVG');
  assert.equal(articleIconSvg(article({ attribsJson: { icon: 'nao-existe' } }), { icon: fakeIcon }), '', 'nome fora da biblioteca ⇒ SVG vazio do host');
  assert.equal(articleIconSvg(article({ attribsJson: {} }), { icon: fakeIcon }), '', 'artigo sem ícone configurado ⇒ nada');

  // 11. CSS: sem url(/@import/!important; seletores começam pela raiz.
  const css = readFileSync(resolve(repoRoot, 'extensions/exemplos-spfx/media/mod_mj_quick_links_grid/css/quick-links-grid.css'), 'utf8');
  assert.ok(!css.includes('url(') && !css.includes('@import') && !css.includes('!important'));
  for (const line of css.split('\n')) {
    const match = /^([^@}]+)\{\s*$/.exec(line.trim());
    if (match) assert.ok(match[1].startsWith('.mod-mj-quick-links-grid'), `seletor fora da raiz: ${match[1]}`);
  }

  // 11b. CSS do tamanho uniforme: todos os cartões do tamanho do maior.
  assert.match(css, /\.mod-mj-quick-links-grid__grid \{[^}]*grid-auto-rows: 1fr;/s, 'linhas da grade iguais ao maior cartão');
  assert.match(css, /\.mod-mj-quick-links-grid__item \{[^}]*display: flex;/s, 'item flex estica o link');
  assert.match(css, /\.mod-mj-quick-links-grid__link \{[^}]*flex: 1;/s, 'link preenche o cartão inteiro');
  assert.match(css, /\.mod-mj-quick-links-grid__link \{[^}]*justify-content: flex-start;/s, '0.2.1: conteúdo alinhado pelo topo');
  assert.match(css, /\.mod-mj-quick-links-grid__label \{[^}]*overflow-wrap: anywhere;/s, 'título longo quebra linha sem cortar');
  assert.ok(!/white-space: nowrap|text-overflow/.test(css), 'nada corta o título');
  assert.ok(!/^\s*--mod-|\{\s*--mod-|:\s*--mod-[\w-]+\s*;/m.test(css.replace(/var\([^)]*\)/g, '')), 'sem declaração de custom property no CSS');

  console.log('ok - mod_mj_quick_links_grid (XML, defaults, render com imagem/inicial, Link A/nova aba, javascript: bloqueada, escape, vazio, não publicados, ordenação, ícone do artigo/host antigo, mostrar ícones, CSS uniforme)');
}

if (process.argv[1] && process.argv[1].endsWith('mod_mj_quick_links_grid.test.js')) {
  runModMjQuickLinksGridTests();
}
