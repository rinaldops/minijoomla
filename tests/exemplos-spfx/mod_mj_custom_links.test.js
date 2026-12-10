import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { parseJoomlaManifest } from '../../src/libraries/minijoomla/application/joomla-manifest.js';
import modMjCustomLinks from '../../extensions/exemplos-spfx/modules/mod_mj_custom_links/module.js';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../..');

function article(overrides = {}) {
  return {
    id: 1, title: 'Link exemplo', alias: 'link-exemplo', introtext: 'Descrição do link',
    fulltext: '', categoryId: 1, categoryAlias: 'links', featured: false,
    publishUp: '2026-01-01T00:00:00Z', publishDown: null, created: '2026-01-01T00:00:00Z',
    modified: '2026-01-01T00:00:00Z', author: 'Pessoa Exemplo', authorAlias: '', language: '',
    attribsJson: {}, tags: [], ...overrides
  };
}

export function runModMjCustomLinksTests() {
  // 1. XML válido no parser real, com a pasta/manifestPath exigidos.
  const xmlPath = 'extensions/exemplos-spfx/modules/mod_mj_custom_links/mod_mj_custom_links.xml';
  const xml = readFileSync(resolve(repoRoot, xmlPath), 'utf8');
  const manifest = parseJoomlaManifest(xml, { baseUrl: '/x/', manifestPath: 'modules/mod_mj_custom_links/mod_mj_custom_links.xml' });
  assert.equal(manifest.key, 'mod_mj_custom_links');
  assert.equal(manifest.version, '0.2.1');
  assert.ok(manifest.styles.some((style) => style.includes('custom-links.css')), 'CSS do módulo declarado no media');

  // 2. Defaults do XML = settings do módulo (mesmos nomes/valores).
  const byName = Object.fromEntries(manifest.params.map((param) => [param.name, param.default]));
  assert.deepEqual(byName, modMjCustomLinks.settings, 'defaults do XML = settings');
  assert.equal(manifest.params.length, modMjCustomLinks.settingsSchema.length, 'XML e settingsSchema têm o mesmo número de parâmetros');
  for (const definition of modMjCustomLinks.settingsSchema) {
    const xmlParam = manifest.params.find((param) => param.name === definition.name);
    assert.ok(xmlParam, `parâmetro ${definition.name} existe no XML`);
  }

  // 3. Render com dados reais: rota do artigo quando não há Link A.
  const htmlRoute = modMjCustomLinks.render({
    settings: { ...modMjCustomLinks.settings, categoryAlias: 'links' },
    articles: [article()]
  });
  assert.match(htmlRoute, /class="mod-mj-custom-links"/);
  assert.match(htmlRoute, /data-mj-module="mod_mj_custom_links"/);
  assert.match(htmlRoute, /Link exemplo/);
  assert.match(htmlRoute, /href="#\/article\/link-exemplo"/);
  assert.ok(!htmlRoute.includes('target="_blank"'), 'rota interna abre na mesma aba');

  // 4. Link A externo vira destino; urls.targeta='_blank'/externo abre em nova aba com noopener.
  const external = modMjCustomLinks.render({
    settings: { ...modMjCustomLinks.settings, categoryAlias: 'links' },
    articles: [article({ attribsJson: { urls: { urla: 'https://exemplo.invalid/pagina', urlatext: '', targeta: '_blank' } } })]
  });
  assert.match(external, /href="https:\/\/exemplo.invalid\/pagina"/);
  assert.match(external, /target="_blank" rel="noopener noreferrer"/);

  // 5. URL javascript: bloqueada ⇒ cai para a rota do artigo.
  const blocked = modMjCustomLinks.render({
    settings: { ...modMjCustomLinks.settings, categoryAlias: 'links' },
    articles: [article({ attribsJson: { urls: { urla: 'javascript:alert(1)', targeta: '_blank' } } })]
  });
  assert.ok(!blocked.includes('javascript:'));
  assert.match(blocked, /href="#\/article\/link-exemplo"/);

  // 6. Título com <script> escapa; cor/estilos aplicam por custom properties.
  const styled = modMjCustomLinks.render({
    settings: { ...modMjCustomLinks.settings, categoryAlias: 'links', title: 'Seção <script>alert(1)</script>', backgroundColor: '#123abc', color: '#eee', fontSize: '22', maxWidth: '900', maxHeight: '600' },
    articles: [article({ title: 'Link <script>alert("x")</script>' })]
  });
  assert.ok(!styled.includes('<script>'), 'título malicioso escapa');
  assert.match(styled, /&lt;script&gt;/);
  assert.match(styled, /--mod-bg: #123abc;/);
  assert.match(styled, /--mod-fg: #eee;/);
  assert.match(styled, /--mod-font-size: 22px;/);
  assert.match(styled, /--mod-max-width: 900px;/);
  assert.match(styled, /--mod-max-height: 600px;/);

  // 7. Cores inválidas caem no padrão; limites dos sliders são normalizados.
  const invalidColors = modMjCustomLinks.render({
    settings: { ...modMjCustomLinks.settings, categoryAlias: 'links', backgroundColor: 'red;', color: 'url(x)', fontSize: '500', maxWidth: '10', maxHeight: '9999' },
    articles: [article()]
  });
  assert.ok(!invalidColors.includes('--mod-bg: red;'), 'cor inválida não vira CSS');
  assert.ok(!invalidColors.includes('url('), 'color com url( é descartado');
  assert.match(invalidColors, /--mod-font-size: 30px;/, 'fontSize limitado ao máximo do slider');
  assert.match(invalidColors, /--mod-max-width: 280px;/, 'maxWidth limitado ao mínimo do slider');
  assert.match(invalidColors, /--mod-max-height: 800px;/, 'maxHeight limitado ao máximo do slider');

  // 7b. BLOQUEANTE corrigido: cada custom property aparece UMA vez com o valor
  // configurado (o default não pode vir depois e vencer em CSS).
  const duplicateCheck = modMjCustomLinks.render({
    settings: { ...modMjCustomLinks.settings, categoryAlias: 'links', backgroundColor: '#ff0000', color: '#123456', fontSize: '20', maxWidth: '600', maxHeight: '500' },
    articles: [article()]
  });
  const styleAttr = (duplicateCheck.match(/style="([^"]*)"/) ?? [])[1] ?? '';
  for (const property of ['--mod-bg', '--mod-fg', '--mod-font-size', '--mod-max-width', '--mod-max-height']) {
    const occurrences = styleAttr.split(';').filter((token) => token.trim().startsWith(property)).length;
    assert.equal(occurrences, 1, `${property} aparece exatamente uma vez`);
  }
  for (const assertion of [
    ['--mod-bg', '#ff0000'], ['--mod-fg', '#123456'], ['--mod-font-size', '20px'],
    ['--mod-max-width', '600px'], ['--mod-max-height', '500px']
  ]) {
    const [property, value] = assertion;
    const declaration = styleAttr.split(';').find((token) => token.trim().startsWith(property)) ?? '';
    assert.ok(declaration.trim() === `${property}: ${value}`, `${property} termina com o valor configurado (recebido: ${declaration.trim()})`);
  }
  assert.ok(!styleAttr.includes('--mod-bg: #0b6e4f'), 'default não aparece quando o usuário configurou');
  // Padrões SEM configuração: inválida ⇒ default em uma única ocorrência.
  const defaults = (invalidColors.match(/style="([^"]*)"/) ?? [])[1] ?? '';
  assert.ok(defaults.includes('--mod-bg: #0b6e4f') && defaults.includes('--mod-fg: #ffffff'), 'sem cor válida usa o padrão');
  for (const property of ['--mod-bg', '--mod-fg']) {
    assert.equal(defaults.split(';').filter((token) => token.trim().startsWith(property)).length, 1, `${property} único também nos defaults`);
  }

  // 8. Estado vazio ⇒ ''; artigos de outra categoria não aparecem.
  assert.equal(modMjCustomLinks.render({ settings: { ...modMjCustomLinks.settings, categoryAlias: 'links' }, articles: [] }), '');
  assert.equal(modMjCustomLinks.render({ settings: { ...modMjCustomLinks.settings, categoryAlias: 'links' }, articles: [article({ categoryAlias: 'outra' })] }), '');
  assert.equal(modMjCustomLinks.render({ settings: { ...modMjCustomLinks.settings }, articles: [article()] }), '', 'sem categoryAlias ⇒ vazio');
  assert.equal(modMjCustomLinks.render({ articles: [article({ categoryAlias: 'links' })] }), '', 'sem settings não renderiza (sem alias)');

  // 9. Publicação: futuro e expirado não aparecem; trashed não aparece.
  const windows = modMjCustomLinks.render({
    settings: { ...modMjCustomLinks.settings, categoryAlias: 'links' },
    articles: [
      article({ id: 3, alias: 'futuro', title: 'Futuro', publishUp: '2999-01-01T00:00:00Z' }),
      article({ id: 4, alias: 'expirado', title: 'Expirado', publishDown: '2000-01-01T00:00:00Z' }),
      article({ id: 5, alias: 'lixo', title: 'Na lixeira', trashed: true }),
      article({ id: 6, alias: 'valido', title: 'Válido' })
    ]
  });
  assert.ok(!windows.includes('Futuro') && !windows.includes('Expirado') && !windows.includes('Na lixeira'));
  assert.ok(windows.includes('Válido'));

  // 10. Ordenação: ordering do artigo vence; sem ordering, orderBy título pt-BR / publishUp.
  const sorting = [
    article({ id: 10, alias: 'zeta', title: 'Zeta', ordering: 1 }),
    article({ id: 11, alias: 'alfa', title: 'Alfa', ordering: 2 }),
    article({ id: 12, alias: 'beta', title: 'Beta' })
  ];
  const byOrdering = modMjCustomLinks.render({ settings: { ...modMjCustomLinks.settings, categoryAlias: 'links' }, articles: sorting });
  assert.ok(byOrdering.indexOf('Zeta') < byOrdering.indexOf('Alfa'), 'ordering vence');
  const byTitle = modMjCustomLinks.render({ settings: { ...modMjCustomLinks.settings, categoryAlias: 'links', orderBy: 'title' }, articles: [article({ id: 12, alias: 'beta', title: 'Beta' }), article({ id: 13, alias: 'alfa', title: 'Alfa' })] });
  assert.ok(byTitle.indexOf('Alfa') < byTitle.indexOf('Beta'));
  const byDate = modMjCustomLinks.render({
    settings: { ...modMjCustomLinks.settings, categoryAlias: 'links', orderBy: 'publishUp' },
    articles: [article({ id: 14, alias: 'novo', title: 'Novo', publishUp: '2026-06-01T00:00:00Z' }), article({ id: 15, alias: 'velho', title: 'Velho', publishUp: '2026-01-01T00:00:00Z' })]
  });
  assert.ok(byDate.indexOf('Novo') < byDate.indexOf('Velho'), 'publishUp decrescente');

  // 11. CSS: sem url(/@import/!important; seletores começam pela raiz.
  const css = readFileSync(resolve(repoRoot, 'extensions/exemplos-spfx/media/mod_mj_custom_links/css/custom-links.css'), 'utf8');
  assert.ok(!css.includes('url(') && !css.includes('@import') && !css.includes('!important'));
  for (const selectorLine of css.split('\n')) {
    const match = /^([^@}]+)\{\s*$/.exec(selectorLine.trim());
    if (match) assert.ok(match[1].startsWith('.mod-mj-custom-links'), `seletor fora da raiz: ${match[1]}`);
  }

  console.log('ok - mod_mj_custom_links (XML válido, defaults, render, escape, URL javascript: bloqueada, cores, limites, vazio, publicação, ordenação, CSS)');
}

if (process.argv[1] && process.argv[1].endsWith('mod_mj_custom_links.test.js')) {
  runModMjCustomLinksTests();
}
