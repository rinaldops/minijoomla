import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { createNativeModuleLoader, NATIVE_MODULE_KEYS, NATIVE_MODULE_STYLES, isNativeModuleKey } from '../src/libraries/minijoomla/modules/native-module-loader.js';
import { createModuleRegistry } from '../src/libraries/minijoomla/modules/registry.js';
import { createModuleStyles } from '../src/libraries/minijoomla/application/module-styles.js';
import { createApplication } from '../src/index.js';
import { loadmodulePlugin } from '../src/plugins/content/loadmodule/loadmodule.js';
import { createFakeAdapter } from '../src/libraries/minijoomla/infrastructure/fake-adapter.js';

/*
 * F1b (docs/PLANO-PADRONIZACAO-NOMES.md §4, itens 1 e 2): carregamento
 * interno sob demanda dos módulos nativos com compatibilidade integral dos
 * apelidos (F1a), e folhas de módulo nativo endereçadas pela própria
 * versão do núcleo (mecanismo de moduleStyles, sem extensions-host).
 *
 * Este arquivo prova o MECANISMO novo; as provas de equivalência de HTML
 * entre chave antiga e canônica continuam em module-keys.test.js.
 */

function documentDouble() {
  const links = [];
  return {
    body: { innerHTML: '', querySelector: () => null, querySelectorAll: () => [] }, documentElement: {}, title: '',
    head: { appendChild: (link) => links.push(link) },
    createElement: () => { const link = { setAttribute() {}, addEventListener() {}, remove() {} }; return link; },
    baseURI: 'https://site.invalid/', links
  };
}

const MENUS = [{ id: 1, title: 'Início', path: '/', ordering: 1 }];
const CATEGORIES = [{ id: 1, title: 'News', alias: 'news', parentId: null, description: '' }];
const ARTICLES = [
  { alias: 'artigo', title: 'Artigo', category: 'news', published: true, featured: false, publishUp: '2026-01-01', publishDown: null, introtext: '<p>Intro</p>', fulltext: '' }
];
const adapter = () => createFakeAdapter({ menus: MENUS, articles: ARTICLES, categories: CATEGORIES });

export async function runNativeModuleLoaderTests() {
  /* (1) Catálogo do carregador: as 41 chaves nativas (17 F1a + 9 CAMAP F2-b
   * + mod_diagram F2-c1 + 14 SPFx F2-c2), todas mod_*; o mapa de folhas da
   * release traz as 24 folhas (9 CAMAP + mod_diagram + 14 SPFx) com caminhos
   * ../ explícitos (contrato endurecido no caso (9)). */
  assert.equal(NATIVE_MODULE_KEYS.length, 41, '17 F1a + 9 CAMAP + mod_diagram + 14 SPFx F2-c2');
  assert.ok(NATIVE_MODULE_KEYS.every((key) => /^mod_[a-z0-9_]+$/.test(key)), 'todas as chaves do carregador são mod_*');
  assert.equal(new Set(NATIVE_MODULE_KEYS).size, 41, 'sem duplicatas');
  for (const key of NATIVE_MODULE_KEYS) assert.equal(isNativeModuleKey(key), true, `${key} é nativa`);
  assert.equal(isNativeModuleKey('articles-latest'), false, 'chave antiga NÃO é nativa: só a canônica é carregada sob demanda');
  assert.equal(isNativeModuleKey('camap-v3-hero'), false, 'chave antiga da família NÃO é nativa (canoniza na tabela de aliases)');
  assert.ok(NATIVE_MODULE_KEYS.includes('mod_banner_hero') && NATIVE_MODULE_KEYS.includes('mod_footer_menu'), 'as canônicas CAMAP F2-b estão no catálogo do carregador');
  assert.ok(NATIVE_MODULE_KEYS.includes('mod_diagram'), 'a canônica do Mermaid F2-c1 está no catálogo do carregador');
  assert.equal(isNativeModuleKey('mod_mj_mermaid'), false, 'a chave antiga do Mermaid NÃO é nativa (canoniza no apelido mod_mj_mermaid → mod_diagram)');
  assert.equal(isNativeModuleKey(undefined), false);
  assert.equal(Object.keys(NATIVE_MODULE_STYLES).length, 24, 'mapa de folhas da release: 9 CAMAP + mod_diagram + 14 SPFx F2-c2');
  assert.ok(Object.values(NATIVE_MODULE_STYLES).every((entry) => entry.every((path) => /^\.{1,2}\//.test(path))), 'todas as folhas da release são caminhos relativos explícitos (./ ou ../)');

  /* (2) ensureNativeRegistered importa a chave pedida e devolve o MESMO
   * objeto de src/modules: import único por chave (cache), segunda chamada
   * sem novo import, e chave desconhecida recusada sem import. */
  {
    const imported = [];
    const registry = createModuleRegistry();
    const loader = createNativeModuleLoader({ importModule: async (key) => { imported.push(key); return import(`../src/modules/${key}/${key}.js`); } });
    assert.equal(await loader.ensureNativeRegistered(registry, 'mod_footer'), true, 'mod_footer é importado e registrado sob demanda');
    assert.equal(await loader.ensureNativeRegistered(registry, 'mod_footer'), true, 'segunda chamada reaproveita o registro');
    assert.deepEqual(imported, ['mod_footer'], 'uma única importação por chave');
    assert.equal(registry.has('mod_footer'), true);
    const rendered = registry.render('mod_footer', { settings: { siteName: 'Site F1b', text: 'alo' } });
    assert.match(rendered, /Site F1b/, 'o módulo registrado é o real de src/modules');
    assert.equal(await loader.ensureNativeRegistered(registry, 'chave-que-nao-existe'), false, 'chave não nativa é recusada sem import');
    assert.deepEqual(imported, ['mod_footer'], 'chave não nativa não dispara import');
  }

  /* (3) canRegister negando: o host decide quem é dono antes do import. */
  {
    const imports = [];
    const registry = createModuleRegistry();
    const denied = createNativeModuleLoader({
      importModule: async (key) => { imports.push(key); return import(`../src/modules/${key}/${key}.js`); },
      canRegister: (key) => key !== 'mod_articles_featured'
    });
    assert.equal(await denied.ensureNativeRegistered(registry, 'mod_articles_featured'), false, 'posse legada nega o featured');
    assert.deepEqual(imports, [], 'negação silenciosa: nenhum import');
    assert.equal(await denied.ensureNativeRegistered(registry, 'mod_search'), true, 'as demais chaves seguem carregando');
    assert.deepEqual(imports, ['mod_search']);
  }

  /* (4) Import que falha é isolado: false, sem registro, e a chave volta a
   * poder ser tentada em outra navegação (pending limpo no finally). */
  {
    let fail = true;
    const registry = createModuleRegistry();
    const flaky = createNativeModuleLoader({ importModule: async () => { if (fail) throw new Error('boom'); return { footerModule: { name: 'mod_footer', settings: {}, render: () => 'ok' } }; }, onError: () => {} });
    assert.equal(await flaky.ensureNativeRegistered(registry, 'mod_footer'), false, 'falha de import resolve false sem lançar');
    assert.equal(registry.has('mod_footer'), false);
    fail = false;
    assert.equal(await flaky.ensureNativeRegistered(registry, 'mod_footer'), true, 'nova navegação tenta de novo e registra');
    assert.equal(registry.render('mod_footer', {}), 'ok');
  }

  /* (5) Página real: uma instância de mod_footer (sem nenhuma outra) é a
   * única que faz o núcleo importar módulos — a home sem instâncias não
   * carrega NENHUM além dos embutidos do shell (menu/breadcrumbs). */
  {
    const loaded = new Set();
    const observeImport = () => {};
    const docFooter = documentDouble();
    const appFooter = createApplication({
      autoStart: false, documentRef: docFooter, adapter: adapter(), config: { siteName: 'Site' },
      getModuleInstances: async () => [{ extensionKey: 'mod_footer', title: 'Rodapé', position: 'footer', enabled: true, ordering: 1, settingsJson: '{}' }],
      importModule: async () => { throw new Error('nenhuma extensão deve ser importada nesta página'); }
    });
    await appFooter.router.navigate('#/');
    appFooter.stop();
    assert.match(docFooter.body.innerHTML, /Rodapé — Direitos autorais|module-footer/, 'o rodapé instanciado desenha na página');
    assert.doesNotMatch(docFooter.body.innerHTML, /module-articles-latest/, 'nenhum outro módulo carregou');
    observeImport();
    loaded.add('checked');

    const docEmpty = documentDouble();
    const appEmpty = createApplication({
      autoStart: false, documentRef: docEmpty, adapter: adapter(), config: { siteName: 'Site' },
      getModuleInstances: async () => [],
      importModule: async () => { throw new Error('nenhuma extensão deve ser importada nesta página'); }
    });
    await appEmpty.router.navigate('#/');
    appEmpty.stop();
    assert.doesNotMatch(docEmpty.body.innerHTML, /module-articles-latest|module-footer/, 'sem instâncias, nenhum módulo adicional desenha');
  }

  /* (6) Alias na entrada: instância gravada com a chave antiga é canonizada
   * pelo resolveModuleEntries e carrega o módulo canônico sob demanda. */
  {
    const doc = documentDouble();
    const app = createApplication({
      autoStart: false, documentRef: doc, adapter: adapter(), config: { siteName: 'Site' },
      getModuleInstances: async () => [{ extensionKey: 'footer', title: 'Rodapé antigo', position: 'footer', enabled: true, ordering: 1, settingsJson: '{}' }],
      importModule: async () => { throw new Error('chave nativa nunca vai ao extension loader'); }
    });
    await app.router.navigate('#/');
    app.stop();
    assert.match(doc.body.innerHTML, /module-footer/, 'a instância com chave antiga footer desenha pelo módulo canônico mod_footer');
  }

  /* (7) Extensão desabilitada continua desligando o nativo sob demanda:
   * registro com a chave antiga bate no canônico (regra F1a preservada). */
  {
    const doc = documentDouble();
    const app = createApplication({
      autoStart: false, documentRef: doc, adapter: adapter(), config: { siteName: 'Site' },
      getModuleInstances: async () => [{ extensionKey: 'mod_footer', title: 'Rodapé', position: 'footer', enabled: true, ordering: 1, settingsJson: '{}' }],
      getExtensions: async () => [{ key: 'footer', type: 'Module', enabled: false }],
      importModule: async () => { throw new Error('extensão desabilitada não é importada'); }
    });
    await app.router.navigate('#/');
    app.stop();
    assert.doesNotMatch(doc.body.innerHTML, /module-footer/, 'registro desabilitado com a chave antiga desliga o nativo canônico');
  }

  /* (8) {loadmodule} no corpo de um artigo carrega o módulo citado sob
   * demanda (renderModule híbrido: registrado é síncrono, nativo ausente
   * devolve promessa que importa e desenha). */
  {
    const doc = documentDouble();
    const app = createApplication({
      autoStart: false, documentRef: doc, adapter: adapter(), config: { siteName: 'Site' },
      getModuleInstances: async () => [],
      plugins: [{
        name: 'f1b-loadmodule', group: 'content',
        events: { onContentPrepare: async (text, context) => context.renderModule ? `${text}${await context.renderModule('footer')}` : text }
      }],
      importModule: async () => { throw new Error('chave nativa nunca vai ao extension loader'); }
    });
    app.router.routes = [{ name: 'article', pattern: /^\/article\/([^/]+)$/, keys: ['alias'] }];
    await app.router.navigate('#/article/artigo');
    app.stop();
    assert.match(doc.body.innerHTML, /&copy; 2026 Site/, '{loadmodule footer} importa e desenha o módulo citado sob demanda (estado do tipo no contexto do plugin)');
  }

  /* (9) createModuleStyles com folha da própria release: o caminho relativo
   * vira URL da própria versão do núcleo; a chave com folha do HOST segue
   * sendo a autoridade (as duas fontes não se somam). */
  {
    const doc = documentDouble();
    const styles = createModuleStyles({
      moduleStyles: { 'mod-host': ['/sites/x/stylelibrary/host.css'] },
      releaseStyles: {
        'mod-release': ['../../../media/mod_footer/css/footer.css'],
        'mod-host': ['../../../media/mod_footer/css/footer.css']
      },
      documentRef: doc
    });
    styles.apply(['mod-release', 'mod-host', 'mod-outro'], []);
    const hrefs = doc.links.map((link) => link.href);
    const resolved = new URL('../../../media/mod_footer/css/footer.css', pathToFileURL(new URL('../src/libraries/minijoomla/application/module-styles.js', import.meta.url).pathname.replace(/\\\\/g, '/')).href).href;
    assert.ok(hrefs.some((href) => href.includes('media/mod_footer/css/footer.css')), 'a folha da release entra pelo endereço da própria versão');
    assert.ok(hrefs.some((href) => href.endsWith('/sites/x/stylelibrary/host.css')), 'a folha do host permanece para a chave que ele declarou');
    assert.equal(hrefs.filter((href) => href.endsWith('/sites/x/stylelibrary/host.css')).length, 1, 'chave do host não soma a folha da release');
    assert.ok(!hrefs.some((href) => href.includes('mod-outro')), 'chave sem folha não gera link');
    assert.ok(hrefs.every((href) => href.startsWith('https:') || href.startsWith('file:')), 'URLs resolvidas são absolutas');
    assert.equal(hrefs.length, 2, 'exatamente as duas folhas esperadas');

    /* Revisão F1b (validação de releaseStyles): tipos inválidos do mapa são
     * rejeitados na criação com TypeError próprio — a condição antiga
     * (`&&`) era impossível de disparar (array tem typeof 'object'), então
     * null/número/string/array passavam em silêncio ou quebravam depois com
     * erro confuso. O padrão é o MESMO dos demais parâmetros
     * (moduleStyles/moduleStyleRevisions); omitir o mapa segue válido. */
    for (const invalid of [null, 42, 'texto', ['mod.css'], true]) {
      assert.throws(() => createModuleStyles({ releaseStyles: invalid, documentRef: doc }),
        /releaseStyles deve mapear chaves para caminhos CSS\./, `releaseStyles ${JSON.stringify(invalid)} é rejeitado na criação`);
    }
    assert.doesNotThrow(() => createModuleStyles({ documentRef: doc }), 'sem releaseStyles (default {}: válida) a criação segue como antes');
    assert.doesNotThrow(() => createModuleStyles({ releaseStyles: {}, documentRef: doc }), 'releaseStyles vazio {} continua válido');
    assert.doesNotThrow(() => createModuleStyles({ releaseStyles: Object.freeze({ 'mod-x': ['../x.css'] }), documentRef: doc }), 'mapa congelado do catálogo (como NATIVE_MODULE_STYLES) continua válido');
    assert.throws(() => createModuleStyles({ releaseStyles: { 'mod-x': 'nao-e-lista' }, documentRef: doc }), /Lista de estilos da release invalida\./, 'valor da chave precisa ser lista');
    assert.throws(() => createModuleStyles({ releaseStyles: { 'mod-x': [42] }, documentRef: doc }), /Caminho CSS da release invalido\./, 'caminho não-string é rejeitado');
    assert.throws(() => createModuleStyles({ releaseStyles: { 'mod-x': ['https://outra-release/x.css'] }, documentRef: doc }), /Caminho CSS da release invalido\./, 'URL absoluta (com scheme, fora da própria release) é rejeitada — caminho relativo apenas');
    assert.throws(() => createModuleStyles({ releaseStyles: { 'mod-x': ['x.css?query=1'] }, documentRef: doc }), /Caminho CSS da release invalido\./, 'caminho com querystring é rejeitado');
    /* F2 endurecimento (lacuna residual da revisão F1b): o mapa povoado na
     * F2 tem origem de código-fonte, mas o contrato do caminho é o MESMO de
     * resource() do host — origem externa (protocolo-relativo //…), barra
     * invertida (Windows), protocolo absoluto e caminho SEM prefixo relativo
     * explícito são rejeitados; apenas ./… e ../… resolvem contra a
     * própria release (o formato anterior aceitava 'media/x.css' sem prefixo). */
    for (const bad of ['//evil/x.css', '..\\..\\evil\\x.css', '.\\x.css', 'https://evil/x.css', 'C:/evil/x.css', 'media/mod_footer/css/footer.css', '/absoluto/x.css', './%2e%2e/escape.css', './100%/wide.css']) {
      assert.throws(() => createModuleStyles({ releaseStyles: { 'mod-x': [bad] }, documentRef: doc }), /Caminho CSS da release invalido\./, `caminho ${JSON.stringify(bad)} é rejeitado (origem externa/escape/sem prefixo relativo)`);
    }
    assert.doesNotThrow(() => createModuleStyles({ releaseStyles: { 'mod-x': ['./x.css', '../../media/mod_footer/css/footer.css'] }, documentRef: doc }), 'caminhos ./ e ../ continuam válidos');
    assert.throws(() => createModuleStyles({ releaseStyles: { 'mod-x': ['./sub//x.css'] }, documentRef: doc }), /Caminho CSS da release invalido\./, 'barras duplas no meio do caminho também são rejeitadas (escape de handles)');
    assert.doesNotThrow(() => createModuleStyles({ releaseStyles: { 'mod-x': ['./x.css'] }, documentRef: doc }), 'caminho ./x.css simples segue válido');
  }

  /* (10) Compat síncrona INTEGRAL do retorno de context.renderModule
   * (regressão): o contrato do host é devolver STRING SEMPRE — nunca
   * promessa/thenable — para o plugin que concatena/push sem await.
   * Com plugin de conteúdo no ar, os 17 nativos são garantidos no registro
   * ANTES do pipeline (inclusive SEM instância e chamada DIRETA sem
   * citação); import que falha deixa a chave fora do registro e o retorno
   * é '' síncrono (retry na preparação seguinte); registro enabled:false
   * segue desligando o nativo. Aplicação SEM plugin de conteúdo não
   * pré-carrega nada (carregamento sob demanda da F1b preservado). */
  {
    const syncDraws = [];
    const directCalls = [];
    const probe = {
      name: 'f1b-sync-prova', group: 'content',
      events: { onContentPrepare: (text, context) => {
        if (!context.renderModule) return text;
        syncDraws.push(context.renderModule('footer'));
        directCalls.push(context.renderModule('search'));
        return text;
      } }
    };
    const citingArticle = [{ ...ARTICLES[0], alias: 'artigo-cita', introtext: '<p>Corpo</p><p>{loadmodule footer}</p>', fulltext: '' }];
    const doc = documentDouble();
    const app = createApplication({
      autoStart: false, documentRef: doc, adapter: createFakeAdapter({ menus: MENUS, articles: citingArticle, categories: CATEGORIES }),
      config: { siteName: 'Site' },
      getModuleInstances: async () => [],
      getExtensions: async () => [],
      plugins: [loadmodulePlugin, probe],
      importModule: async () => { throw new Error('chave nativa nunca vai ao extension loader'); }
    });
    app.router.routes = [{ name: 'article', pattern: /^\/article\/([^/]+)$/, keys: ['alias'] }];
    await app.router.navigate('#/article/artigo-cita');
    app.stop();
    assert.equal(syncDraws.length, 2, 'o probe roda na introdução e no corpo do artigo');
    assert.ok(syncDraws.every((draw) => typeof draw === 'string' && !(draw instanceof Promise)), 'chave citada SEM instância devolve string síncrona (nunca promessa)');
    assert.ok(syncDraws.every((draw) => /module-footer/.test(draw)), 'o rodapé citado desenha pelo módulo carregado antes do pipeline');
    assert.ok(directCalls.every((call) => typeof call === 'string' && !(call instanceof Promise)), 'chamada DIRETA de chave não citada também devolve string síncrona (pré-carga por plugin de conteúdo)');
    assert.match(directCalls[0], /module-search/, 'a chave direta desenha — todo nativo foi garantido antes do pipeline');
    assert.ok(NATIVE_MODULE_KEYS.every((key) => app.modules.has(key)), 'os 17 nativos ficam no registro com plugin de conteúdo no ar');
    assert.doesNotMatch(doc.body.innerHTML, /\{loadmodule /, 'o consumidor de produção substitui o placeholder');
    assert.match(doc.body.innerHTML, /&copy; 2026 Site/, 'a página final traz o módulo citado (texto sanitizado: tag footer fora da lista de sanitização)');
    assert.doesNotMatch(doc.body.innerHTML, /module-search/, 'chamada direta não anexa nada por conta própria');

    // Probe complementar no MESMO app: alias antigo sem instância também sai
    // string (nativo pré-carregado), e chave desconhecida sai '' — string,
    // nunca promessa, para qualquer entrada do consumidor.
    assert.ok(directCalls.every((call) => typeof call === 'string'), 'todas as chamadas diretas são string');
    const legacyProbeCalls = [];
    const secondApp = createApplication({
      autoStart: false, documentRef: documentDouble(), adapter: createFakeAdapter({ menus: MENUS, articles: citingArticle, categories: CATEGORIES }),
      config: { siteName: 'Site' },
      getModuleInstances: async () => [],
      getExtensions: async () => [],
      plugins: [{
        name: 'f1b-sync-alias', group: 'content',
        events: { onContentPrepare: (text, context) => {
          if (context.renderModule) {
            legacyProbeCalls.push(context.renderModule('login'));
            legacyProbeCalls.push(context.renderModule('chave-que-nao-existe'));
          }
          return text;
        } }
      }],
      importModule: async () => { throw new Error('chave nativa nunca vai ao extension loader'); }
    });
    secondApp.router.routes = [{ name: 'article', pattern: /^\/article\/([^/]+)$/, keys: ['alias'] }];
    await secondApp.router.navigate('#/article/artigo-cita');
    secondApp.stop();
    assert.ok(legacyProbeCalls[0] !== '' && typeof legacyProbeCalls[0] === 'string', 'alias antigo (login) usado por chamada direta devolve string do nativo pré-carregado (sem instância)');
    assert.match(legacyProbeCalls[0], /Entrada indisponível\./, 'o alias antigo alcança o módulo canônico (estado vazio documentado do tipo)');
    assert.equal(legacyProbeCalls[1], '', 'chave desconhecida devolve \'\' (string vazia síncrona, nunca promessa)');

    // Import que FALHA (elo 1): chave fica FORA do registro e o carregador
    // isola a falha — provado no nível do carregador, mesmo contrato do caso
    // (4). O elo 2 (chave fora do registro → renderModule devolve '' STRING)
    // é o MESMO ramo já exercitado acima pela chave desconhecida e abaixo
    // pela desligada: renderModule não distingue por que a chave está fora.
    {
      let fail = true;
      const registry = createModuleRegistry();
      const flaky = createNativeModuleLoader({ importModule: async () => { if (fail) throw new Error('boom'); return { loginModule: { name: 'mod_login', settings: {}, settingsSchema: {}, render: () => '<section>login</section>' } }; }, onError: () => {} });
      assert.equal(await flaky.ensureNativeRegistered(registry, 'mod_login'), false, 'import falho: false isolado, sem lançar');
      assert.equal(registry.has('mod_login'), false, 'a chave com import falho fica fora do registro — renderModule vê exatamente o estado da chave desconhecida: \'\' síncrono');
      fail = false;
      assert.equal(await flaky.ensureNativeRegistered(registry, 'mod_login'), true, 'retry na preparação seguinte registra a chave (contrato do carregador preservado)');
    }

    // Registro enabled:false: nada carrega e o retorno é '' SÍNCRONO — o
    // mesmo '' do núcleo anterior, nunca uma promessa.
    const blank = [];
    const disabledProbe = {
      name: 'f1b-sync-desligado', group: 'content',
      events: { onContentPrepare: (text, context) => {
        if (context.renderModule) blank.push(context.renderModule('footer'));
        return text;
      } }
    };
    const docDisabled = documentDouble();
    const appDisabled = createApplication({
      autoStart: false, documentRef: docDisabled, adapter: createFakeAdapter({ menus: MENUS, articles: citingArticle, categories: CATEGORIES }),
      config: { siteName: 'Site' },
      getModuleInstances: async () => [],
      getExtensions: async () => [{ key: 'footer', type: 'Module', enabled: false }],
      plugins: [loadmodulePlugin, disabledProbe],
      importModule: async () => { throw new Error('extensão desabilitada não é importada'); }
    });
    appDisabled.router.routes = [{ name: 'article', pattern: /^\/article\/([^/]+)$/, keys: ['alias'] }];
    await appDisabled.router.navigate('#/article/artigo-cita');
    appDisabled.stop();
    assert.ok(blank.every((draw) => draw === ''), 'registro desabilitado devolve \'\' síncrono para a chave citada');
    assert.doesNotMatch(docDisabled.body.innerHTML, /module-footer/, 'a página não desenha o módulo desligado');

    // SEM plugin de conteúdo: a home não importa NENHUM nativo além dos
    // embutidos do shell — o carregamento sob demanda da F1b intacto.
    const docLazy = documentDouble();
    const appLazy = createApplication({
      autoStart: false, documentRef: docLazy, adapter: createFakeAdapter({ menus: MENUS, articles: ARTICLES, categories: CATEGORIES }),
      config: { siteName: 'Site' },
      getModuleInstances: async () => [],
      getExtensions: async () => [],
      importModule: async () => { throw new Error('sem plugin de conteúdo, nada é importado'); }
    });
    await appLazy.router.navigate('#/');
    appLazy.stop();
    assert.deepEqual(appLazy.modules.keys().sort(), ['mod_breadcrumbs', 'mod_menu'], 'sem plugin de conteúdo só os embutidos do shell estão no registro');
  }

  /* (11) Revisão F2-b — CSS do host por chave ANTIGA segue aplicado quando a
   * instância canoniza: extensão legada `camap-v3-hero` registrada (entry
   * point próprio), instância gravada com a chave antiga e host publicando
   * moduleStyles/moduleStyleRevisions PELA CHAVE ANTIGA. O entry trafega
   * canônico (`mod_banner_hero`) — o apply resolve o apelido nos dois mapas,
   * a revisão acha o registro legado pela SUA chave e a folha do HOST segue
   * sendo a autoridade (a folha da release da mesma canônica NÃO soma). */
  {
    const doc = documentDouble();
    const legacyRecord = { key: 'camap-v3-hero', type: 'Module', enabled: true, entryPointUrl: '/extensions/camap-v3-hero/module.js' };
    const app = createApplication({
      autoStart: false, documentRef: doc, adapter: createFakeAdapter({ menus: MENUS, articles: ARTICLES, categories: CATEGORIES }),
      config: { siteName: 'Site' },
      getModuleInstances: async () => [{ extensionKey: 'camap-v3-hero', title: 'Hero legado', position: 'banner', enabled: true, ordering: 1, settingsJson: '{ "kicker": "K", "title": "T" }' }],
      getExtensions: async () => [legacyRecord],
      importModule: async () => { throw new Error('o nativo não vai ao extension loader'); },
      moduleStyles: { 'camap-v3-hero': ['/stylelibrary/camap/hero.css'] }
    });
    await app.router.navigate('#/');
    app.stop();
    const hrefs = () => doc.links.map((link) => link.href);
    assert.ok(hrefs().includes('https://site.invalid/stylelibrary/camap/hero.css'),
      'moduleStyles publicado pela CHAVE ANTIGA é aplicado à instância canonizada (mod_banner_hero)');
    assert.ok(doc.body.innerHTML.includes('camap-v3-hero'), 'o módulo migrado desenha com as classes de origem preservadas');
    assert.ok(!hrefs().some((href) => href.includes('media/mod_banner_hero/css/')),
      'com folha do HOST declarada pela chave antiga, a folha da release da canônica NÃO soma (autoridade do host intacta)');

    /* Revisões: o host publica revisions pela chave antiga; o registro
     * legado (key antiga + entryPointUrl) resolve a revisão mesmo com a
     * entry canônica. Uma SEGUNDA apply com a chave antiga direto (posse
     * como extensão) também resolve — mesmo mapa serve às duas formas. */
    const docRevisions = documentDouble();
    const revisionApp = createApplication({
      autoStart: false, documentRef: docRevisions, adapter: createFakeAdapter({ menus: MENUS, articles: ARTICLES, categories: CATEGORIES }),
      config: { siteName: 'Site' },
      getModuleInstances: async () => [{ extensionKey: 'camap-v3-hero', title: 'Hero legado', position: 'banner', enabled: true, ordering: 1, settingsJson: '{}' }],
      getExtensions: async () => [legacyRecord],
      importModule: async () => { throw new Error('o nativo não vai ao extension loader'); },
      moduleStyleRevisions: { 'camap-v3-hero': { '/extensions/camap-v3-hero/module.js': ['/stylelibrary/camap/hero-v2.css'] } }
    });
    await revisionApp.router.navigate('#/');
    revisionApp.stop();
    assert.ok(docRevisions.links.map((link) => link.href).includes('https://site.invalid/stylelibrary/camap/hero-v2.css'),
      'moduleStyleRevisions publicado pela chave antiga acha o REGISTRO legado (key + entryPointUrl antigos) e aplica a revisão');
    assert.ok(!docRevisions.links.some((link) => link.href.includes('mod_banner_hero/css/hero.css')),
      'a folha da RELEASE da canônica não soma quando o host declarou revisão (autoridade do host)');

    /* Autoridade do host sobre a release: SEM revisões, o módulo canonizado
     * com folha do host pela chave antiga continua NÃO somando a folha da
     * release; sem NENHUMA declaração do host, a folha da release da
     * canônica é aplicada normalmente (F1b item 2). */
    const docRelease = documentDouble();
    const releaseApp = createApplication({
      autoStart: false, documentRef: docRelease, adapter: createFakeAdapter({ menus: MENUS, articles: ARTICLES, categories: CATEGORIES }),
      config: { siteName: 'Site' },
      getModuleInstances: async () => [{ extensionKey: 'mod_banner_hero', title: 'Hero', position: 'banner', enabled: true, ordering: 1, settingsJson: '{}' }],
      getExtensions: async () => [],
      importModule: async () => { throw new Error('o nativo não vai ao extension loader'); }
    });
    await releaseApp.router.navigate('#/');
    releaseApp.stop();
    assert.ok(docRelease.links.some((link) => link.href.includes('media/mod_banner_hero/css/hero.css')),
      'sem declaração do host, a folha da RELEASE da canônica é aplicada pelo endereço da própria versão');

    /* idempotência das duas formas: o host que publica pelas DUAS chaves
     * (antiga + canônica) da MESMA folha não duplica o <link> (dedup);
     * nó direto do contrato (sem createApplication) para isolar o mapa. */
    const docBoth = documentDouble();
    const stylesBoth = createModuleStyles({
      moduleStyles: {
        'camap-v3-hero': ['/stylelibrary/camap/hero.css'],
        'mod_banner_hero': ['/stylelibrary/camap/hero.css']
      },
      documentRef: docBoth
    });
    stylesBoth.apply(['mod_banner_hero'], []);
    assert.equal(docBoth.links.filter((link) => link.href === 'https://site.invalid/stylelibrary/camap/hero.css').length, 1,
      'host publicando a MESMA folha pelas duas chaves gera UM link (dedup do apelido)');
    stylesBoth.apply(['camap-v3-hero'], []);
    assert.equal(docBoth.links.filter((link) => link.href === 'https://site.invalid/stylelibrary/camap/hero.css').length, 1,
      'a apply pela chave antiga direta (posse legada) usa o mesmo link unificado');
  }

  /* (12) Revisão da regressão do apelido: revisão ÓRFÃ pela chave antiga
   * (nenhum registro de extensão correspondente na página) NÃO suprime o
   * CSS da release da chave canônica; revisão com registro legado é a
   * autoridade por versão exata (aplica a folha da versão; entryPointUrl
   * não mapeado SUPRIME — fail-closed); e a posse legada pela própria
   * chave antiga (entry crua + registro legado) resolve a revisão SEM
   * cair na folha da release. */
  {
    /* Órfã: host publicou revisões pela chave antiga, mas a página não tem
     * o registro da extensão (módulo não instalado/atibuído) — a instância
     * canonizada `mod_banner_hero` deve receber a folha da RELEASE. */
    const docOrphan = documentDouble();
    const orphanApp = createApplication({
      autoStart: false, documentRef: docOrphan, adapter: createFakeAdapter({ menus: MENUS, articles: ARTICLES, categories: CATEGORIES }),
      config: { siteName: 'Site' },
      getModuleInstances: async () => [{ extensionKey: 'camap-v3-hero', title: 'Hero', position: 'banner', enabled: true, ordering: 1, settingsJson: '{}' }],
      getExtensions: async () => [],
      importModule: async () => { throw new Error('o nativo não vai ao extension loader'); },
      moduleStyleRevisions: { 'camap-v3-hero': { '/extensions/camap-v3-hero/module.js': ['/stylelibrary/camap/hero-v2.css'] } }
    });
    await orphanApp.router.navigate('#/');
    orphanApp.stop();
    assert.ok(docOrphan.links.some((link) => link.href.includes('media/mod_banner_hero/css/hero.css')),
      'revisão ÓRFÃ pela chave antiga (sem registro na página) NÃO suprime a folha da release da canônica');
    assert.ok(!docOrphan.links.some((link) => link.href.includes('stylelibrary/camap/hero-v2.css')),
      'a folha da revisão órfã não é aplicada (sem registro não há versão para servir)');

    /* Posse legada com registro: entry pela própria chave antiga (registro
     * legado presente) — a revisão VÁLIDA serve a folha da versão e o
     * host segue autoridade sobre approved/release na mesma chave. */
    const docOwned = documentDouble();
    const ownedApp = createApplication({
      autoStart: false, documentRef: docOwned, adapter: createFakeAdapter({ menus: MENUS, articles: ARTICLES, categories: CATEGORIES }),
      config: { siteName: 'Site' },
      getModuleInstances: async () => [{ extensionKey: 'camap-v3-hero', title: 'Hero legado', position: 'banner', enabled: true, ordering: 1, settingsJson: '{}' }],
      getExtensions: async () => [{ key: 'camap-v3-hero', type: 'Module', enabled: true, entryPointUrl: '/extensions/camap-v3-hero/module.js' }],
      importModule: async () => ({ default: { name: 'camap-v3-hero', settings: {}, render: () => '<div class="camap-v3-hero">legado</div>' } }),
      moduleStyleRevisions: { 'camap-v3-hero': { '/extensions/camap-v3-hero/module.js': ['/stylelibrary/camap/hero-v2.css'] } }
    });
    await ownedApp.router.navigate('#/');
    ownedApp.stop();
    assert.ok(docOwned.links.some((link) => link.href === 'https://site.invalid/stylelibrary/camap/hero-v2.css'),
      'revisão VÁLIDA pela chave antiga com registro legado serve a folha da versão exata (autoridade da revisão)');
    assert.ok(!docOwned.links.some((link) => link.href.includes('media/mod_banner_hero/css/')),
      'com revisão válida a folha da release não soma (autoridade da revisão por versão)');

    /* Fail-closed: registro presente mas entryPointUrl NÃO mapeado no mapa
     * de revisões — SUPRIME (regra de versão exata das revisões, intocada) */
    const docFailClosed = documentDouble();
    const failClosedStyles = createModuleStyles({
      moduleStyleRevisions: { 'camap-v3-hero': { '/extensions/camap-v3-hero/module.js': ['/stylelibrary/camap/hero-v2.css'] } },
      releaseStyles: { mod_banner_hero: ['../../../media/mod_banner_hero/css/hero.css'] },
      documentRef: docFailClosed
    });
    failClosedStyles.apply(['mod_banner_hero'], [{ key: 'camap-v3-hero', type: 'Module', enabled: true, entryPointUrl: '/extensions/camap-v3-hero/other.js' }]);
    assert.equal(docFailClosed.links.length, 0,
      'registro com entryPointUrl NÃO mapeado: a revisão SUPRIME o CSS (fail-closed por versão exata — nem a folha da release soma)');
  }

  console.log('native module loader: catálogo, import único por chave, posse featured, aliased instance, disabled extension, loadmodule sob demanda, compat síncrona, CSS da release e CSS do host por chave antiga');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  runNativeModuleLoaderTests().catch((error) => { console.error(error); process.exitCode = 1; });
}
