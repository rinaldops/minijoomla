import { createConfig } from './core/config.js';
import { Router } from './core/router.js';
import { EventBus } from './core/events.js';
import { createFakeAdapter } from './infrastructure/fake-adapter.js';
import { createContentService } from './application/content-service.js';
import { createTemplateRuntime } from './application/template-runtime.js';
import { resolveTemplateParams, resolveTemplateStyleId, BUILTIN_TEMPLATES } from './application/template-styles.js';
import { createModuleStyles } from './application/module-styles.js';
import { createModuleRegistry, menuModule } from './modules/registry.js';
import { breadcrumbsModule } from '../../modules/mod_breadcrumbs/mod_breadcrumbs.js';
import { bindMenuTree, buildMenuTree, markActive, activeMenuTrail } from '../../modules/mod_menu/tmpl/default.js';
import { selectFeaturedArticles } from '../../modules/mod_articles_featured/tmpl/default.js';
import { createNativeModuleLoader, isNativeModuleKey, NATIVE_MODULE_KEYS, NATIVE_MODULE_STYLES } from './modules/native-module-loader.js';
import { DEFAULT_IMPORT, createExtensionLoader, resolveModuleEntries, TEMPLATE_MODULE_POSITIONS } from './modules/dynamic-modules.js';
import { createComponentRuntime, createComponentStyles, componentDefinitionsFromManifest, matchComponentRoute, componentMenuEntries, COMPONENT_PUBLIC_ERROR } from './modules/component-runtime.js';
import { createServiceRegistry, SERVICE_FAILED_PUBLIC_MESSAGE } from './application/service-registry.js';
import { normalizeParamValues } from './application/declared-params.js';
import { canonicalModuleKey } from './application/module-keys.js';
import { resolveActiveMenuItemId, menuPathKey } from './application/module-assignment.js';
import { parseMenuPath } from './application/menu-path.js';
import { resolveLayoutRenderer, VIEW_LAYOUT_TARGET_BY_ROUTE, buildTemplateLayoutIndex, layoutTargetOfModuleKey } from './application/template-layouts.js';
import { createPluginManager } from './plugins/manager.js';
import { emailcloakPlugin } from '../../plugins/content/emailcloak/emailcloak.js';
import { pagebreakPlugin } from '../../plugins/content/pagebreak/pagebreak.js';
import { loadmodulePlugin } from '../../plugins/content/loadmodule/loadmodule.js';
import { pagenavigationPlugin } from '../../plugins/content/pagenavigation/pagenavigation.js';
import { renderArticle, renderArticleList } from '../../components/com_content/tmpl/article/default.js';
import { renderCategory } from '../../components/com_content/tmpl/category/default.js';
import { renderCategories } from '../../components/com_content/tmpl/categories/default.js';
import { renderTag } from '../../components/com_tags/tmpl/tag/default.js';
import { renderTagList } from '../../components/com_tags/tmpl/tags/default.js';
import { renderFeatured } from '../../components/com_content/tmpl/featured/default.js';
import { blogSettings } from '../../components/com_content/tmpl/category/blog.js';
import { renderSearch } from '../../components/com_finder/tmpl/search/default.js';
import { renderArchive } from '../../components/com_content/tmpl/archive/default.js';
import { renderShell } from '../../templates/cassiopeia/index.js';
import { escapeHtml, sanitizeEditorHtml } from './security/sanitize.js';
import { normalizePageSize, queryInteger } from './core/contracts.js';
import { canonicalServerRelativeUrl } from './security/server-relative-url.js';
import { renderIcon } from './icons/index.js';

const ROUTES = [
  { name: 'article', pattern: /^\/article\/([^/]+)$/, keys: ['alias'] },
  { name: 'category', pattern: /^\/category\/([^/]+)$/, keys: ['alias'] },
  { name: 'categories', pattern: /^\/categories$/, keys: [] },
  { name: 'tag', pattern: /^\/tag\/([^/]+)$/, keys: ['alias'] },
  { name: 'tags', pattern: /^\/tags$/, keys: [] },
  { name: 'search', pattern: /^\/search$/, keys: [] },
  { name: 'archive', pattern: /^\/archive$/, keys: [] },
  { name: 'home', pattern: /^\/$/, keys: [] }
];
// Mesmo critério do mod_menu: itens não publicados nunca configuram a página.
const RUNTIME_MENU_PUBLISHED = new Set([true, 1, '1', 'Published', 'published', 'Publicado', 'publicado']);
const isMenuItemPublishedForRuntime = (item) => item.published === undefined || RUNTIME_MENU_PUBLISHED.has(item.published);
/* F1a (§4.4): uma instância `articles-featured` pertence à extensão legada
 * registrada com essa chave; resolveModuleEntries não a canoniza. */
// Só o legado `articles-featured` (extensão instalada antes de o tipo virar
// nativo) mantém a posse da chave antiga; nas demais, o nativo canônico vence,
// como antes da F1a (o registro estático sempre prevaleceu sobre extensões).
const moduleExtensionKeys = (extensions) => (Array.isArray(extensions) ? extensions.filter((row) => row?.type === 'Module' && row.key === 'articles-featured').map((row) => row.key) : []);
// Plugins nativos são opt-in: só rodam com uma linha Plugin habilitada apontando para `native:<chave>`.
const NATIVE_PLUGINS = Object.freeze(Object.fromEntries([emailcloakPlugin, pagebreakPlugin, loadmodulePlugin, pagenavigationPlugin].map((plugin) => [`native:${plugin.name}`, plugin])));
const LOAD_ERROR = '<section class="error-state" role="alert"><h1>Não foi possível carregar</h1><p>Tente novamente mais tarde.</p></section>';
const reportComponentDiagnostic = (message) => { try { console.warn(message); } catch { /* Diagnostics cannot interrupt the host. */ } };
const cleanupOnce = (cleanup) => {
  let called = false;
  return () => {
    if (called) return;
    called = true;
    try { cleanup?.(); } catch { reportComponentDiagnostic('MINIJOOMLA: falha ao limpar um recurso de componente.'); }
  };
};

export function createApplication({
  adapter = createFakeAdapter(), config = {}, documentRef = globalThis.document,
  onPageRendered,
  autoStart = true, template, plugins: pluginDefinitions = [],
  getModuleInstances, getExtensions = async () => [], getTemplate = async () => null, importModule, moduleStyles, moduleStyleRevisions,
  componentPorts = {}, componentServiceConfig = {}, scope = 'full', webUrl = '/'
} = {}) {
  const siteConfig = createConfig(config);
  const events = new EventBus();
  const content = createContentService(adapter, siteConfig);
  // F1b: apenas os módulos embutidos do shell (menu/breadcrumbs) são
  // registrados no arranque. Os demais nativos entram por
  // import() sob demanda (native-module-loader.js) na primeira navegação
  // em que uma instância deles aparece na página.
  const modules = createModuleRegistry().register('mod_menu', menuModule).register('mod_breadcrumbs', breadcrumbsModule);
  const extensionLoader = createExtensionLoader({ importModule: (url) => NATIVE_PLUGINS[url] ?? (importModule ?? DEFAULT_IMPORT)(url) });
  /*
   * Componentes externos (CONTRATO-COMPONENTES-EXTERNOS §§4/5): runtime e
   * registry POR APLICAÇÃO (sem global). O import usa o MESMO importModule
   * do host; a chave de cache é key+entryPointUrl (revisões publicam URLs
   * distintas — upgrade/rollback não herdam o cache da revisão anterior).
   * O registry injeta os services ao contexto de view e ao bind de módulos
   * (resumo) — a MESMA instância por id, sob controle do host.
   */
  const componentRuntime = createComponentRuntime({
    importModule: (url) => (importModule ?? DEFAULT_IMPORT)(url),
    onError: ({ phase }) => reportComponentDiagnostic(`MINIJOOMLA: falha ao carregar componente (${phase}).`)
  });
  const componentStyles = createComponentStyles({
    documentRef,
    onError: () => reportComponentDiagnostic('MINIJOOMLA: estilos do componente não puderam ser aplicados.')
  });
  const componentSnapshots = new Map();
  const serviceRegistry = createServiceRegistry({
    importModule: (url) => (importModule ?? DEFAULT_IMPORT)(url),
    onError: () => reportComponentDiagnostic('MINIJOOMLA: serviço de componente não pôde ser inicializado.'),
    ports: componentPorts, hostConfig: componentServiceConfig
  });
  // Posse legada (F1a §4.4): `mod_articles_featured` só pode ser registrado
  // pelo carregador nativo quando NÃO existe extensão legada
  // `articles-featured` (featuredOwnership 'native'); com a extensão no ar,
  // a posse é dela e o carregador nega sem ruído.
  const nativeLoader = createNativeModuleLoader({
    canRegister: (key) => key !== 'mod_articles_featured' || featuredOwnership === 'native'
  });
  const templateRuntime = createTemplateRuntime({ importModule, documentRef, registeredModuleKeys: () => modules.keys() });
  if (scope !== 'full') throw new TypeError('Escopos parciais foram aposentados; use uma página completa do MiniJoomla.');
  const routeLink = (path, params) => {
    return router.link(path, params);
  };
  const externalStyles = createModuleStyles({ moduleStyles, moduleStyleRevisions, releaseStyles: NATIVE_MODULE_STYLES, documentRef });
  const templateKey = template ?? siteConfig.templateKey;
  let activeRenderer = renderShell;
  let featuredOwnership;
  let activeExtensions = [];
  let renderConfig=siteConfig;
  let cleanupShell = () => {};
  function renderPage(args) {
    try { return activeRenderer({...args,config:renderConfig}); }
    catch {
      args.renderFailed = true;
      console.warn('MINIJOOMLA: falha no template selecionado.');
      return renderShell({ ...args, content: LOAD_ERROR, componentVisible: true });
    }
  }
  const plugins = createPluginManager();
  for (const plugin of Array.isArray(pluginDefinitions) ? pluginDefinitions : []) plugins.register(plugin);
  let latestNavigation = 0;
  let started = false;
  const customHtmlEntry = siteConfig.customHtml ? [{ name: 'mod_custom', order: 40, settings: siteConfig.customHtml }] : [];

  /*
   * F1b — carregamento sob demanda de módulo nativo: uma chave nativa
   * canônica que ainda não está no registro é importada pelo
   * native-module-loader na PRIMEIRA navegação em que ela aparece (instância
   * na página ou {loadmodule} citado no corpo de um artigo). Um registro de
   * extensão com enabled:false continua DESLIGANDO o nativo (mesma regra
   * F1a do extension loader: a chave antiga e a canônica batem no mesmo
   * tipo). Chaves de extensão seguem no extension loader, sem import nativo.
   */
  const extensionRecordDisables = (extensions, key) => {
    const records = Array.isArray(extensions) ? extensions : [];
    const legacyFeaturedOwned = records.some((extension) => extension.type === 'Module' && extension.key === 'articles-featured');
    return records.some((extension) => extension.type === 'Module' && extension.enabled === false && (extension.key === key ||
      (!(legacyFeaturedOwned && (extension.key === 'articles-featured' || key === 'articles-featured')) && canonicalModuleKey(extension.key) === canonicalModuleKey(key))));
  };
  async function ensureModuleReady(extensionKey, extensions) {
    if (isNativeModuleKey(extensionKey)) {
      if (extensionRecordDisables(extensions, extensionKey)) return false;
      return nativeLoader.ensureNativeRegistered(modules, extensionKey);
    }
    return extensionLoader.ensureModuleRegistered(modules, extensionKey, extensions);
  }

  /*
   * F1b compat síncrona INTEGRAL: o contrato do host (igual ao núcleo
   * anterior à F1b) é context.renderModule devolver STRING SEMPRE —
   * consumidor de plugin concatena/push sem await, inclusive módulo
   * nativo SEM instância na página; chave cujo import falhou devolve ''
   * (a chave fica fora do registro, retry preservado na navegação
   * seguinte). Como renderModule só é observável DENTRO do pipeline de
   * onContentPrepare — que roda no fim da navegação, depois de os
   * plugins descobertos já estarem registrados —, é possível reconciliar
   * com o carregamento sob demanda: quando a aplicação tem ALGUM plugin
   * de conteúdo habilitado, os 17 nativos são garantidos no registro
   * ANTES do pipeline rodar (primeira preparação importa os ausentes;
   * chaves já registradas são no-op, o cache do carregador evita
   * reimport e a falha isolada é re-tentada na preparação seguinte).
   * Aplicação SEM plugin de conteúdo não pré-carrega nada: segue
   * importando só o que a página instancia (F1b item 1 preservado).
   */
  async function ensurePluginContractModules(extensions) {
    if (!plugins.handles('onContentPrepare')) return;
    await Promise.all(NATIVE_MODULE_KEYS.map(async (key) => {
      if (!extensionRecordDisables(extensions, key)) await nativeLoader.ensureNativeRegistered(modules, key);
    }));
  }

  /*
   * R-01 (PLANO-R-01 §2.2–§2.4, fase 3 — módulos): índice de layouts do
   * template ativo RECONSTRUÍDO em silêncio por navegação, DEPOIS de o
   * registro cobrir as extensões instaladas atribuídas à página (o índice
   * do template-runtime é construído antes do registro por instância; as
   * mesmas fontes — entrypoint + catálogo do envelope — são lidas como
   * DADO, sem nova emissão de avisos). `null` quando o template é builtin
   * ou legado sem catálogo (nenhum layout elegível).
   */
  const moduleLayoutScope = (selectedTemplate) => (selectedTemplate?.layoutModule
    ? buildTemplateLayoutIndex({
      template: selectedTemplate.layoutModule, catalog: selectedTemplate.layoutCatalog,
      registeredModuleKeys: modules.keys(), onIssue: null
    })
    : null);
  /*
   * R-01: desenhos embutidos no shell (menu/breadcrumbs) — alvo
   * `module:menu`/`module:breadcrumbs`, APENAS o override `default` do
   * template (requested sempre vazio; alternativas são recusadas no
   * catálogo para alvos embutidos). O bindMenuTree/bind contínuos e a
   * limpeza continuam do núcleo; o índice do template-runtime já é
   * elegível para alvos embutidos em qualquer escopo (inclusive híbridos).
   */
  const shellModuleDraw = (selectedTemplate, moduleKey, original) => resolveLayoutRenderer({
    index: selectedTemplate?.layoutIndex, target: layoutTargetOfModuleKey(moduleKey), requested: '', original
  });

  function flattenCategories(nodes, parentId = null) {
    return nodes.flatMap(({ category, count, children = [] }) => [{ ...category, parentId, count }, ...flattenCategories(children, category.id)]);
  }

  // 0.18.0: `categories` faz parte do contexto de módulos em todos os escopos.
  // Com `articles-categories` na página mantém a árvore com contagens
  // (comportamento anterior); nos demais casos usa a lista plana barata
  // (UM listCategories, sem countIn) de content.categoriesFlat(). O resultado
  // é resolvido uma vez por navegação e compartilhado pelos três caminhos.
  async function moduleCategories(needsCounts) {
    try {
      return needsCounts ? flattenCategories(await content.categoriesTree()) : (await content.categoriesFlat()).map(({ count, ...category }) => category);
    } catch { return []; }
  }

  /*
   * Revisão F2-c1 (Luna): chaves CITADAS por {loadmodule} cujo módulo
   * desenhou nesta navegação (o diagrama Mermaid é o primeiro nativo com
   * bind que injeta vendor/controles). O pipeline devolve STRING (contrato
   * F1b intacto); aqui o núcleo APENAS lembra o que desenhou para o bind
   * pós-navegação cobrir também a citação — só entra chave que ESTÁ no
   * registro (desenhou de fato); desligada/ausente não desenha nem liga.
   * zerado em cada navegação junto com activeModuleKeys (mesma vida útil,
   * sem `.bind` na saída de plugins nem novo contract no pipeline).
   */
  const citedModuleKeys = new Set();
  const pluginContext = (article, field, moduleContext, renderedModules) => ({
    article, field,
    /* F1a: {loadmodule <chave antiga>} equivale a {loadmodule mod_*}: o nome
     * citado no texto é canonizado antes de procurar no registro.
     * F1b compat síncrona INTEGRAL: devolve STRING SEMPRE (nunca promessa)
     * — módulo registrado desenha, chave ausente (desconhecida, desligada
     * por enabled:false/posse legada, ou com import falho e ainda fora do
     * registro) devolve ''. O contrato é o mesmo do núcleo anterior à F1b
     * para consumidores de plugin (concat/push sem await); o carregamento
     * sob demanda é garantido ANTES do pipeline por
     * ensurePluginContractModules, nunca aqui. */
    renderModule: (name) => {
      const key = name === 'articles-featured' && featuredOwnership === 'registered' ? name : canonicalModuleKey(name);
      if (!modules.has(key)) return '';
      /* Revisão F2-c1: a citação que desenhou entra no bind desta navegação
       * (o registry.bind devolve noop para módulo sem bind — o custo é zero
       * para os 26 módulos render-only). */
      citedModuleKeys.add(key);
      return modules.render(key, moduleContext);
    },
    renderPosition: (position) => renderedModules[position] ?? ''
  });
  const PLACEHOLDER = /\{(?:loadmodule|loadposition)\b[^}]*\}/g;

  // Cards das listagens: plugins de conteúdo só sobre a introdução (módulos só rodam se citados no texto).
  async function prepareCards(result, moduleContext, renderedModules, allowModuleExpansion = true) {
    if (!Array.isArray(result?.items)) return result;
    // Compat síncrona: antes do pipeline de plugins, todo nativo é garantido
    // no registro — context.renderModule devolve string sempre.
    if (allowModuleExpansion) await ensurePluginContractModules(activeExtensions);
    const items = await Promise.all(result.items.map(async (item) => {
      const context=pluginContext(item,'introtext',moduleContext,renderedModules);
      const text = await plugins.prepareContent(item.introtext, { ...context, ...(!allowModuleExpansion?{renderModule:()=>'',renderPosition:()=>''}:{}), card: true });
      return { ...item, introtext: String(text ?? '').replace(PLACEHOLDER, '') };
    }));
    return { ...result, items };
  }

  // O adapter SharePoint entrega só categoryId; o módulo articles filtra por alias.
  async function withCategoryAlias(items) {
    if (!items.some((item) => !item.categoryAlias && item.categoryId != null)) return items;
    const aliases = new Map((await adapter.listCategories()).map((row) => [String(row.id), row.alias]));
    return items.map((item) => (item.categoryAlias || item.categoryId == null ? item : { ...item, categoryAlias: aliases.get(String(item.categoryId)) }));
  }

  // Contexto de módulos exige o site inteiro (filtros por categoria enxergam além
  // dos 50 mais recentes), ao contrário das listagens públicas, que paginam.
  // Varre páginas de 50 até vir incompleta (ou `pages` acabar); o limite é só
  // rede de segurança contra adapters que sempre devolvem página cheia.
  const MODULE_CONTEXT_PAGE_SIZE = 50;
  const MODULE_CONTEXT_MAX_PAGES = 40;
  async function listAllModuleArticles({ featured = false } = {}) {
    const items = [];
    for (let page = 1; page <= MODULE_CONTEXT_MAX_PAGES; page += 1) {
      const result = await adapter.listArticles({ ...(featured ? { featured: true } : {}), pageSize: MODULE_CONTEXT_PAGE_SIZE, page });
      const pageItems = Array.isArray(result?.items) ? result.items : [];
      items.push(...pageItems);
      const lastPage = Number(result?.pages) > 0 ? Number(result?.pages) : null;
      if (pageItems.length < MODULE_CONTEXT_PAGE_SIZE) break;
      if (lastPage !== null && page >= lastPage) break;
    }
    return items.slice(0, MODULE_CONTEXT_PAGE_SIZE * MODULE_CONTEXT_MAX_PAGES);
  }

  // ponytail: varre no máximo 20 páginas de 50 (1000 artigos) da categoria; acima disso o artigo mais antigo perde anterior/próximo.
  async function categorySiblings(categoryAlias) {
    const items = [];
    for (let page = 1; page <= 20; page += 1) {
      const result = await adapter.listArticles({ category: categoryAlias, pageSize: 50, page });
      items.push(...(result?.items ?? []));
      if (page >= (Number(result?.pages) || 0)) break;
    }
    return items;
  }

  async function renderArticleBody(article, location, moduleContext, renderedModules, draw = renderArticle) {
    const link = (path, params) => router.link(path, params);
    // Compat síncrona: antes do pipeline de plugins, todo nativo é garantido
    // no registro — context.renderModule devolve string sempre.
    await ensurePluginContractModules(activeExtensions);
    const prepare = (field) => plugins.prepareContent(article[field], {
      ...pluginContext(article, field, moduleContext, renderedModules),
      page: location.params.page, pageLink: (page) => router.link(location.path, { page })
    });
    const filtered = { ...article, introtext: await prepare('introtext'), fulltext: await prepare('fulltext') };
    const siblings = plugins.has('pagenavigation') && article.categoryAlias
      ? await categorySiblings(article.categoryAlias) : [];
    const display = { article, siblings, link };
    const html = draw(filtered, {
      link, categoryLink: (alias) => link(`/category/${encodeURIComponent(alias)}`), timezone: siteConfig.timezone,
      componentParams: siteConfig.componentParams?.content, afterTitle: await plugins.contentAfterTitle(display)
    });
    return `${await plugins.contentBeforeDisplay(display)}${html}${await plugins.contentAfterDisplay(display)}`;
  }

  let lastPath;
  const router = new Router({ base: siteConfig.basePath, onNavigate: async (location) => {
    const navigationId = ++latestNavigation;
    let navigationFailed = false;
    let menus = [];
    let body = '<section class="loading-state" role="status" aria-live="polite" aria-atomic="true"><h1>Carregando…</h1></section>';
    const crumbs = [{ label: 'Início', href: router.link('/') }];
    const renderedModules = {};
    const activeModuleKeys = new Set();
    // Revisão F2-c1: a mesma vida útil de activeModuleKeys — as citações da
    // navegação anterior não valem para esta.
    citedModuleKeys.clear();
    // 0.22.0: `true` quando uma instância de `menu` desenhada nesta navegação
    // assumiu o lugar do menu embutido — o shell então não passa `menus` ao
    // template (substituição sem duplicar, fullPath e escopos híbridos).
    let menuInstanceDrawn = false;
    // 0.24.0: o mesmo contrato para `breadcrumbs` — qualquer instância
    // desenhada com HTML não vazio assume o lugar da trilha embutida.
    let breadcrumbsInstanceDrawn = false;
    let selectedTemplate;
    let similarArticles = [];
    let pendingArticle = null;
    let renderDeferred = null;
    let articleDraw = renderArticle;
    let componentVisible = true;
    let menuActivePath = location.path;
    const componentParams = siteConfig.componentParams;
    // Component externo (CONTRATO §4): bind/cleanup do componente desta
    // navegação; nulo quando a rota não é de componente.
    let componentBind = null;
    let componentMatch = null;
    let componentStylesRow = null;
    // 0.17.39: item de menu ativo compara só a base /category/<alias> (menuPathKey),
    // com ou sem parâmetros no endereço — a página segue o item de menu da categoria.
    cleanupShell();
    cleanupShell = () => {};
    if (documentRef) documentRef.body.innerHTML = renderPage({ config: siteConfig, menus: '', breadcrumbs: '', content: body, busy: true });
    try {
      await events.emit('onBeforeRender', location);
      // Escopo header precisa também das instâncias e extensões para renderizar
      // as posições de cabeçalho com a mesma atribuição por item de menu do site
      // (mesma leitura que o escopo footer faz em renderFooterOnly).
      const [menuRows, moduleInstances, extensions, templates] = await Promise.all([
        adapter.listMenus(),
        getModuleInstances ? getModuleInstances() : [],
        getExtensions(),
        getTemplate()
      ]);
      if (navigationId !== latestNavigation) return;
      menus = menuRows;
      activeExtensions = extensions;
      serviceRegistry.declare(extensions);
      const currentComponents = new Map((Array.isArray(extensions) ? extensions : [])
        .filter((row) => row?.type === 'Component')
        .map((row) => [row.key, JSON.stringify([row.enabled !== false, row.entryPointUrl, row.manifestJson, row.paramsJson])]));
      for (const [key, previous] of componentSnapshots) {
        if (currentComponents.get(key) !== previous) componentRuntime.invalidate(key);
      }
      componentSnapshots.clear();
      for (const [key, signature] of currentComponents) componentSnapshots.set(key, signature);
      {
        const legacyFeatured = Array.isArray(extensions) && extensions.some(row=>row?.key==='articles-featured'&&row.type==='Module');
        // F1b: o módulo featured deixa de ser registrado aqui em cima; o
        // carregador nativo registra `mod_articles_featured` sob demanda
        // respeitando a posse (canRegister do native-loader).
        if(featuredOwnership===undefined){featuredOwnership=legacyFeatured?'registered':'native';}
        if(featuredOwnership==='native'&&legacyFeatured)throw new TypeError('Chave nativa em conflito com extensão registrada; recarregue para preservar sua origem.');
      }
      selectedTemplate = await templateRuntime.resolve(templateKey, templates);
      if (navigationId !== latestNavigation) return;
      // Component externo (CONTRATO §3): resolução só quando NENHUMA rota
      // nativa casou (route null) — precedência nativa estrutural; um pacote
      // nunca captura /article, /search etc.nem pages alheias por query.
      componentMatch = location.route ? null : matchComponentRoute(extensions, location.path);
      renderConfig=siteConfig;
      if(!BUILTIN_TEMPLATES.includes(selectedTemplate.key)){
        const selectedConfig={...siteConfig,templateKey:selectedTemplate.key};
        const params=resolveTemplateParams(selectedConfig,selectedTemplate.definitions);
        renderConfig={...selectedConfig,templateParams:params,styleParams:params,templateStyleId:resolveTemplateStyleId(selectedConfig)};
      }
      await extensionLoader.ensurePluginsRegistered(plugins, extensions, {
        onRegister: (name) => started ? plugins.init({ config: siteConfig }, name) : undefined,
        onRemove: (name) => started ? plugins.finalize({ config: siteConfig }, name) : undefined
      });
      if (navigationId !== latestNavigation) return;
      const link = (path, params) => router.link(path, params);
      /*
       * R-01 (PLANO-R-01 §2.2/§2.3/§2.4): desenho das views com layouts do
       * template ativo. A escolha vem EXCLUSIVAMENTE do ITEM DE MENU
       * correspondente à página — nunca de parâmetro arbitrário da URL de
       * navegação (location.params é ignorado). Para category, a escolha sai
       * do mesmo item que já configura a página (critério 0.17.39); para as
       * demais rotas com view, do único item ativo resolvido pelo critério já
       * usado pelo site (resolveActiveMenuItemId — itens duplicados não
       * elegem arbitrariamente). Alternativa inválida/ausente recua no
       * `default` do template e depois no desenho original do núcleo; função
       * que lança ou devolve não-string cai no original NAQUELA chamada,
       * sem dados de conteúdo no aviso (contrato template-layouts.js).
       */
      const viewRenderer = (routeName, requested, original) => resolveLayoutRenderer({
        index: selectedTemplate?.layoutIndex, target: VIEW_LAYOUT_TARGET_BY_ROUTE[routeName], requested, original
      });
      const menuItemViewLayout = (menuType) => {
        const activeId = resolveActiveMenuItemId(menus, menuActivePath);
        if (activeId === undefined) return '';
        const item = Array.isArray(menus) ? menus.find((row) => row && row.id === activeId) : null;
        if (!item || !isMenuItemPublishedForRuntime(item)) return '';
        const parsed = parseMenuPath(item.path);
        return parsed?.type === menuType && typeof parsed.viewLayout === 'string' ? parsed.viewLayout : '';
      };
      // Main's orderBy/dir aliases share the guarded service resolver. Pagination
      // writes canonical sort/dir values, never forwards arbitrary route params.
      const sortOptions = Object.fromEntries(['sort', 'dir', 'orderBy'].filter((key) => Object.hasOwn(location.params, key)).map((key) => [key, location.params[key]]));
      const explicitOrder = Object.keys(sortOptions).length ? content.queryOptions(sortOptions) : null;
      const sortParams = explicitOrder ? { sort: explicitOrder.sort, dir: explicitOrder.direction } : {};

      // Maintenance gate: keeps the shell (menus/modules/template) but replaces
      // the main content for any route.
      if (siteConfig.offline === true) {
        body = `<section class="maintenance-state" role="alert"><h1>Site em manutenção</h1><p>${escapeHtml(siteConfig.offlineMessage || 'Voltaremos em breve.')}</p></section>`;
      } else if (location.route?.name === 'article') {
        const article = await content.article(location.params.alias);
        if (article) {
          pendingArticle = article;
          similarArticles = await content.similarArticles(location.params.alias, { limit: 5 });
          articleDraw = viewRenderer('article', menuItemViewLayout('article'), renderArticle);
        } else body = '<section class="error-state" role="alert"><h1>404</h1><p>Artigo não encontrado.</p></section>';
        crumbs.push({ label: article?.title ?? '404' });
      } else if (location.route?.name === 'category') {
        // 0.17.39: a configuração da página (lista de artigos, campo de filtro,
        // ordem padrão) vem sempre do ITEM DE MENU da categoria — nunca da URL.
        // Entre os itens publicados cujo parseMenuPath é category com o mesmo
        // alias (decodificado), vale o de path igual ao caminho atual; se
        // nenhum tiver, o primeiro por ordering e depois id. Desse item saem
        // articleList, filterField e articleOrder. Sem item: Nenhum, sem
        // filtro, sem ordem. layout/articleList/filterField/orderBy da URL não
        // configuram nada; parâmetros de execução continuam page, pageSize,
        // sort, dir e filter (o texto, só com o filtro ativo).
        const decodeAlias = (value) => { try { return decodeURIComponent(value); } catch { return null; } };
        const categoryAlias = decodeAlias(location.params.alias);
        const orderRank = (item) => { const value = item?.item?.ordering; const number = Number(value); return value === undefined || value === null || value === '' || !Number.isFinite(number) ? Number.MAX_SAFE_INTEGER : number; };
        const idRank = (item) => { const value = item?.item?.id; const number = Number(value); return value === undefined || value === null || value === '' || !Number.isFinite(number) ? Number.MAX_SAFE_INTEGER : number; };
        const categoryMenuItems = [];
        for (const item of Array.isArray(menus) ? menus : []) {
          if (!item || !isMenuItemPublishedForRuntime(item)) continue;
          const parsed = parseMenuPath(item.path);
          if (parsed?.type !== 'category' || typeof parsed.category !== 'string' || typeof categoryAlias !== 'string' || parsed.category.toLowerCase() !== categoryAlias.toLowerCase()) continue;
          categoryMenuItems.push({
            item,
            samePath: menuPathKey(item.path) === menuPathKey(location.path),
            articleList: parsed.articleList ?? '',
            filterField: parsed.filterField ?? '',
            articleOrder: parsed.articleOrder ?? '',
            viewLayout: parsed.viewLayout ?? ''
          });
        }
        // Vale o item de path igual ao caminho atual (menuPathKey compara só a
        // base /category/<alias>); entre iguais (ou sem nenhum), o primeiro
        // por ordering e depois id.
        const configEntry = categoryMenuItems
          .sort((left, right) => Number(right.samePath) - Number(left.samePath) || orderRank(left) - orderRank(right) || idRank(left) - idRank(right))[0];
        const articleList = configEntry?.articleList ?? '';
        const viewLayout = configEntry?.viewLayout ?? '';
        const showFilter = (configEntry?.filterField ?? '') === 'show';
        const filter = showFilter ? String(location.params.filter ?? '') : '';
        // Ordinal de execução: com sort/dir/orderBy na URL vale a URL; sem
        // eles, o articleOrder do item de menu decide o padrão.
        const orderOptions = Object.keys(sortOptions).length ? sortOptions : (configEntry?.articleOrder ? { orderBy: configEntry.articleOrder } : {});
        const { sort, direction } = content.queryOptions(orderOptions);
        const blog = blogSettings(componentParams?.content, siteConfig.pageSize);
        const listPageSize = queryInteger(location.params.pageSize);
        // Table keeps the list default (listLimit); blog/none use blog capacity
        // (0.17.37 semantics: listLimit nunca substitui a capacidade do blog).
        const pageSize = articleList === 'table' ? listPageSize : normalizePageSize(listPageSize, blog.pageSize);
        const vm = await content.category(categoryAlias, {
          page: location.params.page, pageSize, sort, direction,
          ...(articleList && filter ? { titleContains: filter } : {})
        });
        const categoryPath = await content.categoryPath(categoryAlias);
        const listParams = { sort, dir: direction, ...(filter ? { filter } : {}), ...(pageSize ? { pageSize } : {}) };
        const blogParams = { ...sortParams, ...(filter ? { filter } : {}), ...(pageSize ? { pageSize } : {}) };
        body = '<section class="error-state" role="alert"><h1>404</h1><p>Categoria não encontrada.</p></section>';
        if (vm) {
          const children = await content.subcategories(vm.category);
          const draw = viewRenderer('category', viewLayout, renderCategory);
          renderDeferred = async (prepare) => draw(await prepare(vm), {
            articleList, settings: blog, route: location.path, sort, direction, filter, showFilter,
            children, categoryLink: (alias) => link(`/category/${encodeURIComponent(alias)}`),
            link: (page) => router.link(location.path, { ...(articleList === 'table' ? listParams : blogParams), page }),
            listLink: (changes) => router.link(location.path, { ...listParams, ...changes }),
            articleLink: (alias) => link(`/article/${encodeURIComponent(alias)}`), timezone: siteConfig.timezone,
            componentParams: componentParams?.content
          });
        }
        crumbs.push(...(categoryPath.length
          ? categoryPath.map((category) => ({ label: category.title, href: link(`/category/${encodeURIComponent(category.alias)}`) }))
          : [{ label: '404' }]));
      } else if (location.route?.name === 'categories') {
        const draw = viewRenderer('categories', '', renderCategories);
        body = draw(await content.categoriesTree(), { categoryLink: (alias) => link(`/category/${encodeURIComponent(alias)}`) });
        crumbs.push({ label: 'Categorias' });
      } else if (location.route?.name === 'tags') {
        const draw = viewRenderer('tags', menuItemViewLayout('tags'), renderTagList);
        body = draw(await content.tags(), { tagLink: (name) => link(`/tag/${encodeURIComponent(name)}`) });
        crumbs.push({ label: 'Tags' });
      } else if (location.route?.name === 'tag') {
        const blog = blogSettings(componentParams?.content, siteConfig.pageSize);
        const pageSize = queryInteger(location.params.pageSize);
        const vm = await content.tag(location.params.alias, { ...sortOptions, page: location.params.page, pageSize: normalizePageSize(pageSize, blog.pageSize) });
        body = '<section class="error-state" role="alert"><h1>404</h1><p>Tag não encontrada.</p></section>';
        if (vm) {
          const draw = viewRenderer('tag', menuItemViewLayout('tag'), renderTag);
          renderDeferred = async (prepare) => draw(await prepare(vm), {
            settings: blog, link: (page) => router.link(location.path, { ...sortParams, page, pageSize }),
            articleLink: (alias) => link(`/article/${encodeURIComponent(alias)}`), timezone: siteConfig.timezone,
            componentParams: componentParams?.content
          });
        }
        crumbs.push({ label: 'Tags', href: link('/tags') }, { label: vm ? vm.tag : '404' });
      } else if (location.route?.name === 'search') {
        const query = await plugins.prepareSearchQuery(location.params.q ?? '', {});
        const searchOptions = content.queryOptions({ ...sortOptions, pageSize: location.params.pageSize, searchMode: location.params.searchMode ?? location.params.searchPhrases ?? location.params.searchphrase }, 'search');
        const found = await content.search(query, { page: location.params.page, ...searchOptions });
        const draw = viewRenderer('search', menuItemViewLayout('search'), renderSearch);
        renderDeferred = async (prepare) => draw(found.query, await prepare(found), {
          link: (page) => link(location.path, { ...sortParams, q: found.query, page, ...(queryInteger(location.params.pageSize) ? { pageSize: searchOptions.pageSize } : {}), ...(location.params.searchMode !== undefined || location.params.searchPhrases !== undefined || location.params.searchphrase !== undefined ? { searchMode: searchOptions.searchMode } : {}) }),
          articleLink: (alias) => link(`/article/${encodeURIComponent(alias)}`), timezone: siteConfig.timezone,
          componentParams
        });
        crumbs.push({ label: 'Busca' });
      } else if (location.route?.name === 'archive') {
        const { year, month, page } = location.params;
        const pageSize = queryInteger(location.params.pageSize);
        const archived = await content.archive({ ...sortOptions, year, month, page, pageSize });
        const months = await content.archiveMonths({ limit: 50 });
        const draw = viewRenderer('archive', menuItemViewLayout('archive'), renderArchive);
        renderDeferred = async (prepare) => draw(await prepare(archived), {
          year, month, months, link: (nextPage) => link(location.path, { ...sortParams, year, month, page: nextPage, pageSize }),
          articleLink: (alias) => link(`/article/${encodeURIComponent(alias)}`), timezone: siteConfig.timezone,
          componentParams: componentParams?.content
        });
        crumbs.push({ label: 'Arquivo' });
      } else if (location.route?.name === 'home' && siteConfig.homeShowComponent === false) {
        body = '';
        componentVisible = false;
      } else if (location.route?.name === 'home') {
        const blog = blogSettings(componentParams?.content, siteConfig.pageSize);
        const pageSize = queryInteger(location.params.pageSize);
        const result = await content.home({ ...sortOptions, page: location.params.page, pageSize: normalizePageSize(pageSize, blog.pageSize) });
        const draw = viewRenderer('home', menuItemViewLayout('home'), renderFeatured);
        renderDeferred = async (prepare) => draw(await prepare(result), {
          siteName: siteConfig.siteName, siteDescription: siteConfig.siteDescription, settings: blog,
          link: (page) => link('/', { ...sortParams, page, pageSize }),
          articleLink: (alias) => link(`/article/${encodeURIComponent(alias)}`), timezone: siteConfig.timezone,
          componentParams: componentParams?.content
        });
      } else if (componentMatch) {
        /*
         * Component externo (CONTRATO §4): precedência NATIVA garantida — este
         * ramo só roda quando NENHUMA rota nativa casou (o router devolveu
         * route:null) E um componente HABILITADO declara o encaixe exato
         * /c/<element>/<path>. O load é aguardado com guard latestNavigation
         * (resultado obsoleto descartado); view que lança/devolve não-string
         * vira estado de erro honesto, shell íntegro; bind/cleanup do
         * componente entram no cleanupShell da MESMA forma que o template.
         */
        const { row, route, params: routeParams } = componentMatch;
        const loaded = await componentRuntime.load(row);
        if (navigationId !== latestNavigation) return;
        // Params do componente = ParamsJson da própria linha (CONTRATO §4);
        // leitura tolerante: JSON inválido persistido por fora vira objeto
        // vazio (nunca derruba a navegação; o painel recusa na gravação).
        let componentParamsValues = {};
        let componentParamsValid = true;
        try {
          const stored = row.paramsJson ? JSON.parse(row.paramsJson) : {};
          componentParamsValues = normalizeParamValues(componentDefinitionsFromManifest(row).params, stored, { keepUndeclared: true });
        } catch {
          componentParamsValid = false;
          body = `<section class="error-state" role="alert"><h1>${COMPONENT_PUBLIC_ERROR}</h1><p>Os parâmetros deste componente são inválidos.</p></section>`;
        }
        if (!loaded.component || typeof loaded.component.views?.[route.view] !== 'function') {
          body = `<section class="error-state" role="alert"><h1>${COMPONENT_PUBLIC_ERROR}</h1><p>Este componente não pôde ser carregado.</p></section>`;
        } else if (componentParamsValid) {
          componentStylesRow = row;
          const routeContext = { path: location.path, view: route.view, params: { ...location.params, ...routeParams }, query: location.params };
          try {
            const viewHtml = await loaded.component.views[route.view]({
              config: renderConfig, params: componentParamsValues, route: routeContext, query: location.params,
              ports: componentPorts, link, menus, services: serviceRegistry, escapeHtml, icon: renderIcon
            });
            if (navigationId !== latestNavigation) return;
            body = typeof viewHtml === 'string' ? viewHtml : `<section class="error-state" role="alert"><h1>${COMPONENT_PUBLIC_ERROR}</h1><p>View inválida.</p></section>`;
          } catch {
            body = `<section class="error-state" role="alert"><h1>${COMPONENT_PUBLIC_ERROR}</h1><p>Este componente não pôde ser carregado.</p></section>`;
          }
          if (typeof loaded.component.bind === 'function') {
            componentBind = { bind: loaded.component.bind, context: { config: renderConfig, params: componentParamsValues, route: routeContext, query: location.params, ports: componentPorts, link, menus, services: serviceRegistry } };
          }
        }
        crumbs.push({ label: row.title ?? row.key });
      } else {
        body = '<section class="error-state" role="alert"><h1>404</h1><p>Página não encontrada.</p></section>';
        crumbs.push({ label: '404' });
      }

      const entries = resolveModuleEntries(moduleInstances, {
        route: location.route?.name,
        categoryAlias: location.route?.name === 'category' ? location.params.alias : undefined,
        menuItemId: resolveActiveMenuItemId(menus, menuActivePath)
      }, new Date(), selectedTemplate.positions, moduleExtensionKeys(extensions));
      await plugins.afterRoute(location);
      // A supplied repository is authoritative: removing its last row must remove the module too.
      if (!getModuleInstances) entries.sidebar.push(
        { name: 'mod_articles_latest', order: 10 }, { name: 'mod_articles_news', order: 12 },
        ...(location.route?.name === 'article' ? [{ name: 'mod_tags_similar', order: 15 }] : []),
        { name: 'mod_tags_popular', order: 20 }, { name: 'mod_articles_archive', order: 30 }, ...customHtmlEntry
      );
      const availability = new Map(await Promise.all(
        [...new Set(Object.values(entries).flat().map((entry) => entry.name))]
          .map(async (name) => [name, await ensureModuleReady(name, extensions)])
      ));
      activeExtensions = extensions;
      // R-01: índice de layouts por instância reconstruído APÓS as extensões
      // atribuídas estarem registradas (o resolvedor do registry usa este
      // índice; alvos de view seguem no layoutIndex do template-runtime).
      const layoutIndex = moduleLayoutScope(selectedTemplate);
      const moduleContext = {
        menus, activePath: menuActivePath,
        // Extensão exibe valor de parâmetro `editor` SOMENTE por
        // `sanitizeEditorHtml(valor)`; HTML cru de módulo nunca é
        // sanitizado pelo host (o contrato é da própria extensão).
        sanitizeEditorHtml,
        // 0.19.0 — `context.icon` (docs/CONTRATOS.md "Ícones"): renderIcon
        // da biblioteca do host; nome desconhecido ⇒ ''.
        icon: renderIcon,
        webUrl,
        // Componentes externos (CONTRATO §5): o MESMO registry injectado na
        // view do componente também alimenta módulos de resumo — a MESMA
        // instância por id, sem duplicar leitores. `declare` refresca o grafo
        // com as extensões desta navegação. Um módulo legado em host SEM
        // registry não recebe a chave (context.services indefinido = host
        // antigo pela própriaausência da API, nunca inferido de resolve).
        services: serviceRegistry,
        articles: await withCategoryAlias(await listAllModuleArticles()),
        featuredArticles: await listAllModuleArticles({ featured: true }),
        articleLink: (alias) => link(`/article/${encodeURIComponent(alias)}`), timezone: siteConfig.timezone,
        similarArticles, tags: await adapter.listTags({ popular: true }), months: await content.archiveMonths(), link: routeLink,
        // `articleLink`/`timezone`/`componentParams` (Iteração 5): mesmo
        // contrato já usado pelos call sites de `renderArticleCard()` em
        // `renderDeferred` (blog/categoria/busca/tags/arquivo) acima —
        // necessário para que `articles-featured` (novo módulo builtin)
        // respeite `componentParams.content` (ex. `showIntro`) em vez de
        // sempre mostrar introtext/imagem, como qualquer outro consumidor
        // de `renderArticleCard()`.
        articleLink: (alias) => link(`/article/${encodeURIComponent(alias)}`), timezone: siteConfig.timezone,
        componentParams: componentParams?.content,
        siteName: siteConfig.siteName, session: siteConfig.session, article: pendingArticle,
        categories: await moduleCategories(Object.values(entries).flat().some((entry) => entry.name === 'mod_articles_categories'))
      };
      // Desenho em duas passadas (Linha de colunas, 0.21.0): as posições que
      // são colunas ativas são desenhadas primeiro, para que a Linha que as
      // contém encontre o HTML pronto em renderedModules[coluna].
      const activeColumnEntries = new Set(Object.values(entries).flat().filter((entry) => entry.name === 'mod_layout_row').flatMap((entry) => entry.layoutRowCells ?? []).filter(Boolean));
      const orderedPositions = Object.entries(entries).sort(([left], [right]) => Number(activeColumnEntries.has(right)) - Number(activeColumnEntries.has(left)));
      for (const [position, positionEntries] of orderedPositions) {
        const ordered = positionEntries.filter((entry) => availability.get(entry.name)).sort((left, right) => left.order - right.order);
        const fragments = [];
        for (const entry of ordered) {
          activeModuleKeys.add(entry.name);
          let context = moduleContext;
          if (entry.name === 'mod_articles_category' && entry.settings?.category) {
            const category = await content.category(entry.settings.category, { pageSize: entry.settings.limit });
            context = { ...moduleContext, items: category?.items ?? [] };
          }
          // 0.24.0: instâncias de `breadcrumbs` desenham a trilha da página
          // atual — a MESMA (`crumbs`) que o shell passa ao embutido. O
          // override é só da instância: nenhum outro módulo vê `items` mudar.
          if (entry.name === 'mod_breadcrumbs') context = { ...moduleContext, items: crumbs };
          if(entry.name==='mod_articles_featured'&&featuredOwnership==='native'){
            const selected=selectFeaturedArticles(moduleContext.featuredArticles,entry.settings);
            const prepared=await prepareCards({items:selected},moduleContext,{},false);
            if(navigationId!==latestNavigation)return;
            context={...moduleContext,featuredArticles:prepared.items,componentParams:componentParams?.content};
          }
          if (entry.name === 'mod_layout_row') {
            const cols = entry.layoutRowCells ?? [];
            context = { ...context, layoutRowCells: Object.fromEntries(cols.filter(Boolean).map((name) => [name, renderedModules[name] ?? ''])), layoutRowColumns: cols };
          }
          const fragment = modules.renderPosition(position, [entry], context, layoutIndex ? { index: layoutIndex } : undefined);
          // 0.22.0: qualquer instância de `menu` desenhada (HTML não vazio)
          // assume o lugar do menu embutido do shell nesta página.
          if (!menuInstanceDrawn && entry.name === 'mod_menu' && fragment.trim()) menuInstanceDrawn = true;
          // 0.24.0: o mesmo contrato para `breadcrumbs` (substituição sem duplicar).
          if (!breadcrumbsInstanceDrawn && entry.name === 'mod_breadcrumbs' && fragment.trim()) breadcrumbsInstanceDrawn = true;
          fragments.push(fragment);
        }
        renderedModules[position] = fragments.join('');
      }
      // Depois dos módulos: {loadposition} reutiliza as posições já renderizadas.
      if (pendingArticle) body = await renderArticleBody(pendingArticle, location, moduleContext, renderedModules, articleDraw);
      if (renderDeferred) body = await renderDeferred((result) => prepareCards(result, moduleContext, renderedModules));
    } catch (error) {
      navigationFailed = true;
      activeModuleKeys.clear();
      citedModuleKeys.clear();
      componentVisible = true;
      body = LOAD_ERROR;
      console.warn('MINIJOOMLA: falha na navegação.', error instanceof TypeError ? 'invalid-contract' : 'load-failed');
    }
    if (navigationId !== latestNavigation) return;
    externalStyles.apply([...activeModuleKeys], activeExtensions);
    componentStyles.apply(componentStylesRow);
    if (selectedTemplate) {
      activeRenderer = selectedTemplate.render;
      templateRuntime.applyStyles(selectedTemplate);
    }
    if (documentRef) {
      if (documentRef.documentElement) documentRef.documentElement.lang = siteConfig.language;
      const title = crumbs[crumbs.length - 1].label;
      documentRef.title = title === 'Início' ? siteConfig.siteName : `${title} | ${siteConfig.siteName}`;
      const pageArgs = {
        config: siteConfig,
        // R-01: menu/breadcrumbs embutidos no shell — override `default` do
        // template quando declarado (fallback intacto para builtins).
        menus: menuInstanceDrawn ? '' : shellModuleDraw(selectedTemplate, 'mod_menu', (context) => modules.render('mod_menu', context))({ menus, link: (path) => router.link(path), activePath: menuActivePath }),
        // 0.24.0: instância de breadcrumbs desenhada assume o lugar
        // (substituição sem duplicar); sem instância, o embutido segue
        // exatamente como antes, inclusive omitido com componentVisible:false.
        breadcrumbs: componentVisible && !breadcrumbsInstanceDrawn ? shellModuleDraw(selectedTemplate, 'mod_breadcrumbs', (context) => modules.render('mod_breadcrumbs', context))({ items: crumbs }) : '',
        content: body, modules: renderedModules, busy: false, componentVisible
      };
      documentRef.body.innerHTML = renderPage(pageArgs);
      const cleanupTemplate = selectedTemplate?.bind?.(documentRef.body) ?? (() => {});
      const cleanupMenu = bindMenuTree(documentRef.body);
      // 0.18.0: `bind` por chave de módulo renderizada nesta navegação (o
      // `link` do moduleContext vive dentro do try; aqui segue o menu,
      // com o router puro, sem homeUrl). Revisão F2-c1: as chaves CITADAS
      // por {loadmodule} que desenharam entram no MESMO bind (Set evita
      // duplicar quando a chave também tem instância na página).
      const bindContext = { webUrl, link: routeLink, services: serviceRegistry, articleLink: (alias) => router.link(`/article/${encodeURIComponent(alias)}`), sanitizeEditorHtml, icon: renderIcon, timezone: siteConfig.timezone, siteName: siteConfig.siteName };
      const moduleCleanups = [...new Set([...activeModuleKeys, ...citedModuleKeys])].map((key) => modules.bind(key, documentRef.body, bindContext));
      // Component externo (CONTRATO §4): bind do componente após o DOM, com
      // a MESMA tolerância do template/menu — cleanup devolvido entra no
      // cleanupShell (próxima navegação, desabilitação ou stop limpa tudo).
      let cleanupComponent = () => {};
      if (componentBind) {
        let bindingActive = true;
        let boundCleanup = null;
        let boundCleanupCalled = false;
        const runBoundCleanup = () => {
          if (boundCleanupCalled || typeof boundCleanup !== 'function') return;
          boundCleanupCalled = true;
          cleanupOnce(boundCleanup)();
        };
        try {
          const returned = componentBind.bind(documentRef.body, componentBind.context);
          if (returned && typeof returned.then === 'function') {
            reportComponentDiagnostic('MINIJOOMLA: bind de componente deve ser síncrono.');
            void Promise.resolve(returned).then((lateCleanup) => {
              if (typeof lateCleanup !== 'function') {
                if (lateCleanup !== undefined && lateCleanup !== null) reportComponentDiagnostic('MINIJOOMLA: bind de componente retornou cleanup inválido.');
                return;
              }
              boundCleanup = lateCleanup;
              if (!bindingActive) runBoundCleanup();
            }, () => reportComponentDiagnostic('MINIJOOMLA: falha ao ligar o comportamento do componente.'));
          } else if (typeof returned === 'function') boundCleanup = returned;
          else if (returned !== undefined && returned !== null) reportComponentDiagnostic('MINIJOOMLA: bind de componente retornou cleanup inválido.');
          cleanupComponent = () => { bindingActive = false; runBoundCleanup(); };
        } catch {
          reportComponentDiagnostic('MINIJOOMLA: falha ao ligar o comportamento do componente.');
        }
      }
      cleanupShell = cleanupOnce(() => {
        cleanupOnce(cleanupMenu)();
        cleanupOnce(cleanupTemplate)();
        cleanupOnce(cleanupComponent)();
        moduleCleanups.forEach((cleanup) => cleanupOnce(cleanup)());
      });
      const searchForms = documentRef.body.querySelectorAll?.('form[role="search"]')
        ?? [documentRef.body.querySelector?.('form[role="search"]')].filter(Boolean);
      for (const form of searchForms) {
        form.addEventListener?.('submit', async (event) => {
          event?.preventDefault?.();
          const query = form.querySelector?.('[name="q"]')?.value ?? form.querySelector?.('#search-term')?.value ?? '';
          await router.navigate(router.link('/search', { q: query }));
        }, true);
      }
      // Generic router-bound forms (archive, category list filter) and the print action.
      for (const form of documentRef.body.querySelectorAll?.('form[data-mj-route]') ?? []) {
        form.addEventListener?.('submit', async (event) => {
          event?.preventDefault?.();
          const params = {};
          for (const field of form.querySelectorAll?.('[name]') ?? []) params[field.name] = field.value;
          await router.navigate(router.link(form.getAttribute('data-mj-route'), params));
        }, true);
      }
      for (const button of documentRef.body.querySelectorAll?.('[data-mj-print]') ?? []) {
        button.addEventListener?.('click', () => (documentRef.defaultView ?? globalThis).print?.());
      }
      documentRef.body.querySelector?.('#main-content')?.focus?.({ preventScroll: true });
      if (lastPath !== undefined && lastPath !== location.path) documentRef.body.querySelector?.('#site-top')?.scrollIntoView?.({ block: 'start' });
      lastPath = location.path;
      if (!navigationFailed && !pageArgs.renderFailed) {
        const warnRenderHook = () => { try { console.warn('MINIJOOMLA: falha em observador de renderização.'); } catch { /* Observer diagnostics cannot affect navigation. */ } };
        try { void Promise.resolve(onPageRendered?.({ route: location.path, session: siteConfig.session })).catch(warnRenderHook); }
        catch { warnRenderHook(); }
      }
    }
    try { await events.emit('onAfterRender', { location, body }); }
    catch { console.warn('MINIJOOMLA: falha em observador de renderização.'); }
  } });
  const application = {
    config: siteConfig, events, router, modules, plugins,
    start: () => {
      if (started) return router.handle();
      started = true;
      plugins.init({ config: siteConfig });
      return router.start(ROUTES);
    },
    stop: () => {
      latestNavigation += 1;
      extensionLoader.cancelPendingPlugins();
      componentRuntime.clear();
      serviceRegistry.stop();
      componentStyles.clear();
      externalStyles.clear();
      router.stop();
      cleanupShell();
      cleanupShell = () => {};
      if (started) { started = false; plugins.finalize({ config: siteConfig }); }
    }
  };
  if (autoStart) application.start();
  return application;
}
