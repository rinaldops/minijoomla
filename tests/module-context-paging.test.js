import assert from 'node:assert/strict';
import { createApplication } from '../src/index.js';

/*
 * O contexto dos módulos não pode herdar a janela de 50 artigos das listagens
 * públicas: módulos que filtram por categoria (cards, faixas de links etc.)
 * precisam do corpus inteiro, senão o artigo mais antigo de uma categoria sai
 * da janela e o cartão some da home (defeito de produção de 28/11/2026, com
 * 61 publicados e página fixa de 50). O adapter falso abaixo reflete o
 * SharePoint real: carrega tudo e só fatia a página em memória.
 */

function buildArticles({ total, categoryAlias, featured }) {
  return Array.from({ length: total }, (_, index) => ({
    id: index + 1,
    alias: `artigo-${String(index + 1).padStart(3, '0')}`,
    title: `Artigo ${String(index + 1).padStart(3, '0')} de ${categoryAlias}`,
    introtext: '',
    publishUp: new Date(Date.UTC(2026, 0, index + 1)).toISOString(),
    categoryAlias,
    featured: typeof featured === 'function' ? featured(index) : false
  })).sort((left, right) => right.publishUp.localeCompare(left.publishUp));
}

function pagedAdapter({ total, categoryAlias = 'gerencia', featured } = {}) {
  const sorted = buildArticles({ total, categoryAlias, featured });
  const calls = [];
  return {
    calls,
    adapter: {
      listMenus: async () => [],
      listTags: async () => [],
      listCategories: async () => [{ id: 7, alias: categoryAlias, title: 'Gerência' }],
      listArchive: async () => [],
      getCategory: async () => null,
      getArticle: async () => null,
      async listArticles({ page = 1, pageSize = 50, featured: onlyFeatured = false } = {}) {
        const filtered = sorted.filter((item) => (onlyFeatured ? item.featured : true));
        const number = Math.max(1, Number(page) || 1);
        const size = Math.min(50, Math.max(1, Number(pageSize) || 50));
        const start = (number - 1) * size;
        const items = filtered.slice(start, start + size);
        calls.push({ page, pageSize: size, featured: onlyFeatured });
        return { items, total: filtered.length, page: number, pageSize: size, pages: Math.ceil(filtered.length / size) };
      }
    }
  };
}

function documentDouble() {
  return { body: { innerHTML: '' }, documentElement: {}, head: { appendChild() {} }, createElement: () => ({ setAttribute() {}, addEventListener() {} }), baseURI: 'https://site.invalid/' };
}

// Probe devolve o contexto cru recebido pelo módulo, sem o `limited` dos
// módulos nativos: prova exatamente o que o host entrega.
async function renderHome(adapter, { render, instances = [instance('context-probe', '{}')] } = {}) {
  const seen = [];
  const documentRef = documentDouble();
  const app = createApplication({
    adapter, documentRef, autoStart: false, config: { homeShowComponent: false },
    getModuleInstances: async () => instances,
    getExtensions: async () => [{ key: 'context-probe', type: 'Module', enabled: true, entryPointUrl: '/fixtures/context-probe.js' }],
    importModule: async () => ({ default: { settings: {}, render: (context) => {
      seen.push({ articles: context.articles, featuredArticles: context.featuredArticles });
      return render ? render(context) : '';
    } } })
  });
  app.router.routes = [{ name: 'home', pattern: /^\/$/, keys: [] }];
  await app.router.navigate('#/');
  app.stop();
  return { html: documentRef.body.innerHTML, seen };
}

const instance = (extensionKey, settingsJson, position = 'bottom-a') =>
  ({ extensionKey, position, enabled: true, settingsJson });

export async function runModuleContextPagingTests() {
  {
    // Com 61 publicados, o mais antigo (artigo-001) está na segunda página do
    // adapter: só chega ao contexto se o host percorrer TODAS as páginas.
    const { calls, adapter } = pagedAdapter({ total: 61, categoryAlias: 'gerencia' });
    const { html, seen } = await renderHome(adapter, {
      render: () => 'PROBE-CARREGADO',
      instances: [instance('context-probe', '{}'), instance('articles', JSON.stringify({ category: 'gerencia', limit: 5, ordering: 'oldest' }), 'bottom-b')]
    });
    assert.equal(seen.length, 1);
    const { articles, featuredArticles } = seen[0];
    assert.equal(articles.length, 61, 'contexto deve carregar todos os 61 artigos, não só a primeira página de 50');
    assert.ok(articles.some((item) => item.alias === 'artigo-001'), 'o artigo mais antigo da categoria deve chegar ao contexto dos módulos');
    assert.ok(articles.every((item) => typeof item.categoryAlias === 'string'), 'withCategoryAlias continua aplicado a todos os artigos');
    const dates = articles.map((item) => item.publishUp);
    for (let index = 1; index < dates.length; index += 1) {
      assert.ok(dates[index - 1] >= dates[index], 'contexto deve chegar em publishUp decrescente');
    }
    assert.equal(featuredArticles.length, 0, 'sem destaques, lista de destaques chega vazia');
    // O módulo builtin `articles` filtra por categoryAlias: com ordering oldest,
    // o topo da lista é exatamente o artigo mais antigo da categoria.
    assert.match(html, /Artigo 005 de gerencia/);
    assert.match(html, /Artigo 001 de gerencia/, 'o módulo que filtra por categoria deve renderizar o artigo mais antigo');
    assert.ok(html.indexOf('Artigo 001 de gerencia') < html.indexOf('Artigo 005 de gerencia'), 'ordering oldest entrega o mais antigo primeiro');
    // Varredura: 2 páginas comuns (61 itens) e 1 página de destaques (vazia).
    assert.equal(calls.filter((call) => !call.featured).length, 2, 'varredura comum percorre as páginas existentes');
    assert.ok(calls.filter((call) => !call.featured).every((call) => call.pageSize === 50), 'todas as páginas do contexto mantêm pageSize 50');
    assert.equal(calls.filter((call) => call.featured).length, 1);
    console.log('ok - contexto de módulos com 61 artigos carrega todas as páginas, mantém alias de categoria e ordem publishUp decrescente');
  }
  {
    // Destaques além da primeira página: 55 destaques, com o mais antigo fora da
    // janela antiga de 50 (featured nos índices 0..54, ou seja, os mais antigos).
    const { calls, adapter } = pagedAdapter({ total: 61, categoryAlias: 'gerencia', featured: (index) => index < 55 });
    const { seen } = await renderHome(adapter);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].featuredArticles.length, 55, 'destaques devem percorrer as páginas enquanto houver mais de 50');
    assert.ok(seen[0].featuredArticles.some((item) => item.alias === 'artigo-001'), 'destaque mais antigo (abaixo do 50º) deve chegar ao contexto');
    assert.ok(calls.some((call) => call.featured && call.page === 2), 'destaques buscam a segunda página');
    console.log('ok - featuredArticles percorre as páginas quando há mais de 50 artigos em destaque');
  }
  {
    // Limite de segurança: 3.000 artigos não viram laço infinito; a varredura
    // para no teto de 40 páginas (2.000 artigos) e a página segue renderizando.
    const { calls, adapter } = pagedAdapter({ total: 3000, categoryAlias: 'gerencia' });
    const { seen, html } = await renderHome(adapter, {
      render: (context) => `PROBE-${context.articles.length}`
    });
    assert.equal(calls.filter((call) => !call.featured).length, 40, 'varredura para no teto de 40 páginas');
    assert.equal(seen[0].articles.length, 2000, 'contexto entrega no máximo 2.000 artigos (40 páginas x 50)');
    assert.match(html, /PROBE-2000/);
    assert.doesNotMatch(html, /Não foi possível carregar/);
    console.log('ok - limite de segurança interrompe a varredura em 40 páginas / 2.000 artigos sem laço infinito');
  }
  {
    // Corpus que cabe numa página: sem overhead de chamadas extras.
    const { calls, adapter } = pagedAdapter({ total: 30, categoryAlias: 'gerencia' });
    const { seen } = await renderHome(adapter);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].articles.length, 30);
    assert.equal(calls.filter((call) => !call.featured).length, 1, 'uma única chamada quando o corpus cabe em 50');
    assert.equal(calls.filter((call) => call.featured).length, 1, 'uma única chamada de destaques quando o corpus cabe em 50');
    console.log('ok - corpus que cabe numa página gera uma única chamada por lista');
  }
  {
    // Adapter sem `pages` no retorno (contrato mínimo): a página incompleta
    // encerra a varredura sem depender do metadado.
    const calls = [];
    const sorted = buildArticles({ total: 73, categoryAlias: 'gerencia' });
    const adapter = {
      listMenus: async () => [], listTags: async () => [], listCategories: async () => [],
      listArchive: async () => [], getCategory: async () => null, getArticle: async () => null,
      async listArticles({ page = 1, pageSize = 50, featured: onlyFeatured = false } = {}) {
        const filtered = sorted.filter((item) => (onlyFeatured ? item.featured : true));
        const number = Math.max(1, Number(page) || 1);
        const size = Math.min(50, Math.max(1, Number(pageSize) || 50));
        const start = (number - 1) * size;
        const items = filtered.slice(start, start + size);
        calls.push({ page: number, featured: onlyFeatured });
        return { items, total: filtered.length, page: number, pageSize: size };
      }
    };
    const { seen } = await renderHome(adapter);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].articles.length, 73, 'sem pages, a varredura segue até a página incompleta');
    assert.equal(calls.filter((call) => !call.featured).length, 2, '73 artigos = 2 páginas, encerradas pelo tamanho incompleto');
    console.log('ok - adapter sem metadata de pages termina a varredura na primeira página incompleta');
  }
}

if (process.argv[1] && process.argv[1].endsWith('module-context-paging.test.js')) {
  runModuleContextPagingTests().catch((error) => { console.error(error); process.exitCode = 1; });
}
