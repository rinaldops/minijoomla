import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkModuleFolder, checkModuleStandard } from '../scripts/padrao-modulos-check.mjs';
import { parseJoomlaManifest } from '../src/libraries/minijoomla/application/joomla-manifest.js';
import { renderModuleForm } from '../src/administrator/components/com_modules/tmpl/module/edit.js';
import { createModuleRegistry } from '../src/libraries/minijoomla/modules/registry.js';
import { migratedPaths, parseMigratedManifest } from './exemplos-spfx/migrated-helpers.js';

/*
 * Auditoria tipo a tipo do padrão de módulos (fase 2, trilha 1): os 15 módulos
 * de extensions/exemplos-spfx passam pelo verificador
 * scripts/padrao-modulos-check.mjs (regras das seções 3 e 5 de
 * docs/PADRAO-MODULOS.md: parâmetros próprios sem prefixo `module` e sem
 * duplicar margens externas/alinhamento/largura na posição ou estilo de
 * botão; CSS sem declaração de variável; regra de botão com especificidade
 * mínima (0,2,0) lendo `var(--mj-button-…)`). O teste FALHA para qualquer
 * violação fora da lista de exceções abaixo — a lista é o registro do que
 * ainda não convergiu, com o motivo e o item da fase 2 que vai tratar.
 *
 * Além do verificador (revisão, importante 3), CADA módulo prova por
 * execução, com os settings padrão do próprio module.js:
 *   (a) o XML gera a aba "Parâmetros" do formulário de instância sem
 *       nenhum campo com prefixo `module` (reservado ao núcleo, seção 3);
 *   (b) o `render` funciona dentro de div.mj-module-box (margens + grupo
 *       Botões do Avançado) e dentro de uma célula de Linha de colunas —
 *       pelo registry.renderPosition, com a mesma marcação `data-mj-cell`
 *       do tmpl do layout-row; sem opções, sem invólucro;
 *   (c) um settings com chaves `moduleButton*` não vaza para o HTML.
 *
 * Quando o settings padrão é vazio POR DESIGN (sem texto do botão, sem
 * diagrama, sem endpoint) e o módulo sai da composição de propósito, a prova
 * do desenho (b) usa o parâmetro da instância preenchido — registrado em
 * INSTANCE_SETTINGS abaixo — como numa instância real do site; o
 * comportamento vazio do padrão continua afirmado nesses casos.
 */

export async function runPadraoModulosSpfxTests() {
  const auditModule = async moduleName => {
    const paths = migratedPaths(moduleName);
    const xml = readFileSync(paths.xml, 'utf8');
    // Audit selectors against their preserved legacy root, while metadata and
    // actual behavior are checked against the canonical source below.
    const probeXml = xml.replace(/<fieldset name="advanced"[\s\S]*?<\/fieldset>/, '').replace(/(<filename module=")[^"]+"/, `$1${moduleName}"`);
    return checkModuleStandard({ manifestXml: probeXml, cssFiles: [{ name: paths.css, text: readFileSync(paths.css, 'utf8') }] });
  };

  /*
   * Exceções EXPLÍCITAS do exemplos-spfx — cada entrada é { module, rule };
   * o teste aceita exatamente essas violações e recusa qualquer outra.
   *
   * 1. mod_mj_enhanced_button — `borderRadius` (param-duplicado): o parâmetro
   *    é uma LISTA de formatos (0 reto, 4px suave, 9999px pílula, 100%
   *    círculo) que a faixa 0-40 de `moduleButtonRadius` não representa,
   *    então não é duplicata completa e fica. A fase 2 (f2b-spfx, item
   *    "mod_mj_enhanced_button" da trilha 1, docs/ALINHAMENTO-EQUIPES.md §3)
   *    já o reclassificou: rótulo "Formato dos cantos (4px segue o raio do
   *    grupo Botões, na aba Avançado)" e, com 4px, nenhum `border-radius`
   *    inline — o CSS do botão lê `var(--mj-button-radius, 4px)`. O
   *    verificador, por regra, sinaliza todo raio próprio de botão; a
   *    exceção é sancionada e documentada aqui.
   *
   * 2. mod_mj_content_rollup — o `showTitle` próprio duplicava o "Mostrar
   *    título" da instância; a fase 2 (f2b-spfx, item "mod_mj_content_rollup")
   *    JÁ o retirou do XML e do module.js (o cabeçalho agora depende só do
   *    "Título da seção" preenchido). Nenhuma exceção permanece: qualquer
   *    violação nesse módulo falha o teste, provando que a duplicata saiu e
   *    não pode voltar.
   *
   * 3. mod_mj_custom_links — as cores `--mod-*` (`backgroundColor`, `color`)
   *    são do CARTÃO DE CONTEÚDO (fundo do bloco, cor do texto e dos ícones),
   *    não de botão; o link do módulo não tem cor própria. A classificação é
   *    o item "mod_mj_custom_links" da trilha 1 da fase 2
   *    (docs/ALINHAMENTO-EQUIPES.md §3): cores de cartão seguem permitidas
   *    pelo padrão e não geram violação.
   */
  const SANCTIONED_EXCEPTIONS = [
    { module: 'mod_mj_enhanced_button', rule: 'param-duplicado' }
  ];

  const moduleDirectories = [
    'mod_mj_birthdays', 'mod_mj_custom_links', 'mod_mj_content_rollup',
    'mod_mj_enhanced_button', 'mod_mj_global_news', 'mod_mj_glossary',
    'mod_mj_group_viewer', 'mod_mj_hero', 'mod_mj_mermaid', 'mod_mj_news',
    'mod_mj_news_banner', 'mod_mj_org_chart', 'mod_mj_quick_links_grid',
    'mod_mj_quick_links_hierarchy', 'mod_mj_quick_links_pro'
  ];
  assert.equal(moduleDirectories.length, 15, 'os 15 módulos do exemplos-spfx entram na auditoria');

  const unexpected = [];
  const accepted = [];
  for (const moduleName of moduleDirectories) {
    const { violations } = await auditModule(moduleName);
    for (const violation of violations) {
      const sanctioned = SANCTIONED_EXCEPTIONS.some((exception) => exception.module === moduleName && exception.rule === violation.rule);
      if (sanctioned) accepted.push(`${moduleName} ${violation.rule}`);
      else unexpected.push(`${moduleName} ${violation.rule}: ${violation.message}`);
    }
  }
  assert.deepEqual(unexpected, [], 'violações fora da lista de exceções (docs/PADRAO-MODULOS.md, seções 3 e 5)');
  assert.deepEqual(accepted, ['mod_mj_enhanced_button param-duplicado'], 'a única exceção sancionada é a do borderRadius do Botão aprimorado');

  /* Uso como função (para as duas equipes em módulos novos): manifesto e CSS
   * em memória devolvem a mesma resposta da auditoria por pasta. */
  const probe = await checkModuleStandard({ manifestXml: PROBE_MANIFEST, cssFiles: [{ name: 'probe.css', text: PROBE_CSS }] });
  assert.deepEqual(probe.violations, [], 'probe em memória (margem com rótulo "Espaço interno" + botão lendo variável): sem violações');
  const clean = await auditModule('mod_mj_glossary');
  assert.deepEqual(clean.violations, [], 'glossário auditado por pasta: sem violações');

  /* (a)+(b)+(c) tipo a tipo, com os fixtures dos testes do próprio pacote
   * (tests/exemplos-spfx): contexto mínimo por módulo para o render
   * desenhar o HTML próprio. */
  for (const moduleName of moduleDirectories) {
    /* (a) XML ⇒ aba Parâmetros: parse real + formulário de instância. */
    const paths = migratedPaths(moduleName);
    const manifestXml = readFileSync(paths.xml, 'utf8');
    const manifest = parseMigratedManifest(moduleName, manifestXml);
    assert.equal(manifest.element, paths.canonicalKey, `${moduleName}: o XML é do módulo canônico`);
    const paramsTab = paramsTabOf(moduleFormOf(paths.canonicalKey, manifest.params));
    assert.ok(paramsTab.length > 0, `${moduleName}: a aba Parâmetros é desenhada a partir do XML`);
    assert.doesNotMatch(paramsTab, /name="param:module/, `${moduleName}: nenhum campo com prefixo "module" na aba Parâmetros`);
    assert.ok(manifest.params.every((param) => !/^module/.test(param.name)), `${moduleName}: o XML declara só parâmetros próprios (sem prefixo "module")`);

    /* (b) Render pelo registry com os settings padrão do module.js. */
    const imported = await import(pathToFileURL(paths.module).href);
    const moduleObject = imported.default;
    assert.ok(moduleObject && typeof moduleObject.render === 'function', `${moduleName}: module.js exporta o contrato de módulo`);
    const registry = createModuleRegistry().register(paths.canonicalKey, moduleObject);
    const fixture = FIXTURES[moduleName];
    const defaultEntry = { name: paths.canonicalKey, title: paths.canonicalKey, position: 'main-bottom', order: 1, settings: { ...moduleObject.settings }, showTitle: false };
    const defaultHtml = registry.renderPosition('main-bottom', [defaultEntry], fixture.context);
    if (fixture.instanceSettings) {
      /* Padrão vazio POR DESIGN (botão sem texto, diagrama sem definição,
       * endpoint ausente, categoria raiz não escolhida): o render devolve
       * '' de propósito. A prova do desenho usa o parâmetro da instância,
       * como no site real. */
      assert.equal(defaultHtml, '', `${moduleName}: com settings padrão o render devolve vazio por design (sai da composição)`);
    } else {
      assert.ok(defaultHtml.includes(`data-mj-module="${moduleName}"`), `${moduleName}: com settings padrão o render desenha o HTML próprio (sem invólucro)`);
    }
    assert.ok(!defaultHtml.includes('mj-module-box'), `${moduleName}: sem opções do Avançado não há invólucro`);
    const entry = { ...defaultEntry, settings: { ...moduleObject.settings, ...fixture.instanceSettings } };
    const boxedHtml = registry.renderPosition('main-bottom', [{ ...entry, moduleBoxStyle: BOX_STYLE }], fixture.context);
    assert.ok(boxedHtml.startsWith(`<div class="mj-module-box" style="${BOX_STYLE}">`), `${moduleName}: com margem e Botões o HTML sai dentro de div.mj-module-box com as declarações`);
    assert.ok(boxedHtml.includes(`data-mj-module="${moduleName}"`), `${moduleName}: o HTML do módulo está dentro do invólucro (seletores não dependem de filho direto da posição)`);
    const cellHtml = `<div class="mj-layout-row__cell" data-mj-cell="col-a">${registry.renderPosition('col-a', [{ ...entry, position: 'col-a', moduleBoxStyle: BOX_STYLE }], fixture.context)}</div>`;
    assert.ok(cellHtml.startsWith('<div class="mj-layout-row__cell" data-mj-cell="col-a">') && cellHtml.includes(`data-mj-module="${moduleName}"`), `${moduleName}: o HTML do módulo aparece dentro da célula da Linha de colunas`);
    assert.ok(cellHtml.includes('mj-module-box'), `${moduleName}: o invólucro acompanha o módulo dentro da célula`);

    /* (c) settings com chaves moduleButton* não vaza para o HTML. */
    const leakHtml = registry.renderPosition('main-bottom', [{ ...entry, settings: { ...entry.settings, ...MODULE_BUTTON_KEYS } }], fixture.context);
    for (const marker of LEAK_MARKERS) assert.ok(!leakHtml.includes(marker), `${moduleName}: o settings com chaves "moduleButton*" (${marker}) não vaza para o HTML`);
  }

  console.log('ok - padrao modulos spfx: 15 módulos auditados (verificador; aba Parâmetros sem prefixo "module"; render padrão dentro de div.mj-module-box e da célula; settings "moduleButton*" não vaza); 1 exceção sancionada (mod_mj_enhanced_button param-duplicado); nenhuma violação inesperada');
}

/* ------------------------- helpers das provas (a)–(c) ------------------------- */

const BOX_STYLE = 'margin-top:10px;--mj-button-bg:#0b6e4f;--mj-button-radius:7px';
const MODULE_BUTTON_KEYS = { moduleButtonBackground: '#0b6e4f', moduleButtonText: '#zzz-nao-vaza', moduleButtonRadius: 7 };
const LEAK_MARKERS = ['moduleButton', '#zzz-nao-vaza'];

function moduleFormOf(typeKey, params) {
  return renderModuleForm({
    isNew: false, typeKey, type: { key: typeKey, title: typeKey, params },
    catalog: [], positions: { template: 'cassiopeia', positions: ['main-bottom'], all: ['main-bottom', 'sidebar'], columns: [] },
    menu: [], categories: [], settings: {}, paramValues: {}, state: 'published', tokens: new Set(),
    initialDates: { publishUp: '', publishDown: '' }, values: { title: typeKey, position: 'main-bottom', ordering: 0, showTitle: true },
    legacyScope: false, legacyPlan: { convertible: false, reason: 'unsupported-kind' }, link: (path) => `#${path}`
  });
}

function paramsTabOf(html) {
  const panel = html.slice(html.indexOf('id="admin-tab-module-params-panel"'));
  return panel.slice(0, panel.indexOf('id="admin-tab-module-assignment-panel"'));
}

/* Artigo mínimo no formato dos testes do pacote (state indefinido ⇒
 * publicado, como exigem os módulos que filtram por estado). */
function article(overrides = {}) {
  return {
    id: 1, title: 'Portal exemplo', alias: 'portal-exemplo', introtext: 'Resumo', fulltext: '',
    categoryId: 1, categoryAlias: 'links', featured: false, publishUp: '2026-01-01T00:00:00Z',
    publishDown: null, created: '2026-01-01T00:00:00Z', modified: '2026-01-01T00:00:00Z',
    author: 'Pessoa Exemplo', authorAlias: 'Pessoa Exemplo', language: 'pt-BR',
    attribsJson: {}, tags: [], ...overrides
  };
}

/* Fixtures por módulo: `context` é o dado de CONTEÚDO do host (artigos,
 * categorias, links do host); `instanceSettings` só existe quando o
 * settings padrão é vazio POR DESIGN (enhanced_button sem texto, mermaid sem
 * diagrama, global_news sem endpoint, glossary/hierarquia sem categoria) e o
 * módulo sai da composição de propósito — a instância real do site tem o
 * parâmetro preenchido. Os demais desenham com o settings padrão inteiro. */
const FIXTURES = {
  mod_mj_birthdays: { context: {} },
  mod_mj_custom_links: { context: { articles: [article()] }, instanceSettings: { categoryAlias: 'links' } },
  mod_mj_content_rollup: {
    context: { articles: [article({ introtext: '<p>Intro do agregador.</p>' })], articleLink: (alias) => `#/article/${alias}`, timezone: 'America/Sao_Paulo', categories: [{ id: '1', title: 'Links', alias: 'links' }] }
  },
  mod_mj_enhanced_button: { context: { icon: () => '' }, instanceSettings: { label: 'Abrir portal', link: 'https://exemplo.invalid/' } },
  mod_mj_global_news: { context: {}, instanceSettings: { endpoint: 'https://proxy.invalid/news', title: 'Notícias' } },
  mod_mj_glossary: {
    context: { articles: [article({ title: 'API', alias: 'api', categoryAlias: 'glossario', introtext: '<p>Interface de programação.</p>' })], sanitizeEditorHtml: (html) => String(html ?? '') },
    instanceSettings: { categoryAlias: 'glossario' }
  },
  mod_mj_group_viewer: { context: {} },
  mod_mj_hero: {
    context: { articles: [article({ categoryAlias: 'destaques', introtext: '<p>Texto de introdução</p>' })], articleLink: (alias) => `#/article/${alias}` },
    instanceSettings: { categoryAlias: 'destaques' }
  },
  mod_mj_mermaid: { context: {}, instanceSettings: { mermaidText: 'graph TD\nA --> B' } },
  mod_mj_news: {
    context: { articles: [article({ categoryAlias: 'noticias' })], articleLink: (alias) => `#/article/${alias}`, timezone: 'America/Sao_Paulo', categories: [{ id: '1', title: 'Notícias', alias: 'noticias' }] }
  },
  mod_mj_news_banner: {
    context: { articles: [article({ categoryAlias: 'noticias' })], articleLink: (alias) => `#/article/${alias}`, timezone: 'America/Sao_Paulo' }
  },
  mod_mj_org_chart: { context: {} },
  mod_mj_quick_links_grid: { context: { articles: [article()] }, instanceSettings: { categoryAlias: 'links' } },
  mod_mj_quick_links_hierarchy: {
    context: {
      categories: [{ id: 1, title: 'Sistemas', alias: 'sistemas' }, { id: 2, title: 'Portais', alias: 'portais', parentId: 1 }],
      articles: [article({ categoryAlias: 'portais' })], articleLink: (alias) => `#/article/${encodeURIComponent(alias)}`
    },
    instanceSettings: { categoryAlias: 'sistemas' }
  },
  mod_mj_quick_links_pro: { context: { articles: [article({ introtext: 'Resumo do <strong>portal</strong> interno' })] }, instanceSettings: { categoryAlias: 'links' } }
};

/* ------------------------- probes de memória do verificador ------------------------- */

const PROBE_MANIFEST = `<?xml version="1.0" encoding="utf-8"?>
<extension type="module" client="site" method="upgrade">
  <name>Sonda</name><version>1.0.0</version>
  <files><filename module="mod_probe">module.js</filename></files>
  <config><fields name="params"><fieldset name="basic">
    <field name="marginTop" type="number" label="Espaço interno superior (px)" default="10" />
  </fieldset></fields></config>
</extension>`;

const PROBE_CSS = '.probe .probe__letter { background: var(--mj-button-bg, #fff); }';

if (process.argv[1] && pathToFileURL(process.argv[1] ?? '').href === import.meta.url) {
  runPadraoModulosSpfxTests().catch((error) => { console.error(error); process.exitCode = 1; });
}
