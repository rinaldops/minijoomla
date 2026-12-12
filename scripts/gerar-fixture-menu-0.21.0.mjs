import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inflateRawSync } from 'node:zlib';

/*
 * Gerador da referência congelada do HTML do menu embutido da 0.21.0
 * (commit 03a4449) — fase 2, trilha 1, bloqueante 2 da revisão.
 *
 * Os testes de paridade do menu (`tests/menu-module-paridade.test.js`)
 * precisam de um oráculo INDEPENDENTE do código atual: o HTML que o
 * shell da 0.21.0 desenhava pelo caminho embutido. Este gerador:
 *
 *   1. exporta o código da 0.21.0 (src + package.json) para tmp/menu-0210
 *      com `git archive 03a4449 src | tar -x -C tmp/menu-0210`; se o tar
 *      falhar no Windows, usa `--format=zip` e extrai com o próprio Node;
 *   2. renderiza, com o REGISTRO da 0.21.0 (registry.js + mod_menu.js de
 *      03a4449, importados da extração), o HTML do menu embutido para
 *      três conjuntos de dados fixos, nos dois escopos em que o shell da
 *      0.21.0 chamava `modules.render('menu', …)` no index.js dela:
 *        - full (linha 685): `link: (path) => router.link(path)`, router
 *          puro, sem homeUrl;
 *        - header (linhas 352/669): `link: (path) => routeLink(path)`,
 *          que antepõe o homeUrl canônico validado por
 *          canonicalServerRelativeUrl (linhas 97-100 da 0.21.0);
 *   3. grava um arquivo por caso/escopo em
 *      tests/fixtures/menu-embutido-0.21.0/, normalizando APENAS o ordinal
 *      sequencial da instância (`mj-menu-7` → `mj-menu-N`), que é contador
 *      global por processo e cujo valor concreto nunca é observável em
 *      produção (o embutido e a instância nunca coexistem na mesma página).
 *
 * Versionado: qualquer clone com o histórico completo reconstrói a
 * referência com `node scripts/gerar-fixture-menu-0.21.0.mjs`.
 */

const PROJECT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REFERENCIA = '03a4449'; /* 0.21.0 */
const DESTINO = join(PROJECT, 'tmp', 'menu-0210');
const FIXTURES = join(PROJECT, 'tests', 'fixtures', 'menu-embutido-0.21.0');

/* homeUrl/webUrl do escopo header híbrido, os mesmos de tests/menu-module.test.js §3:
 * routeLink da 0.21.0 antepõe o caminho canônico da página "home" em cada link. */
const HOME_URL = '/sites/local/SitePages/Default.aspx';
const WEB_URL = '/sites/local';

/* Três conjuntos fixos, os mesmos que o teste de paridade usa (menu plano,
 * hierárquico com item ativo e item de URL externa). */
export const CASOS_FIXOS = Object.freeze([
  Object.freeze({
    nome: 'plano-4-itens',
    menus: Object.freeze([
      Object.freeze({ id: 1, title: 'Início', path: '/', ordering: 1 }),
      Object.freeze({ id: 2, title: 'Serviços', path: '/servicos', ordering: 2 }),
      Object.freeze({ id: 3, title: 'Arquivos', path: '/arquivos', ordering: 3 }),
      Object.freeze({ id: 4, title: 'Contato', path: '/contato', ordering: 4 })
    ]),
    activePath: '/servicos'
  }),
  Object.freeze({
    nome: 'hierarquico-2-niveis-ativo',
    menus: Object.freeze([
      Object.freeze({ id: 1, title: 'Início', path: '/', ordering: 1 }),
      Object.freeze({ id: 2, title: 'Serviços', path: '/servicos', ordering: 2 }),
      Object.freeze({ id: 3, title: 'Consultoria', path: '/servicos/consultoria', parentId: 2, ordering: 1 }),
      Object.freeze({ id: 4, title: 'Suporte', path: '/servicos/suporte', parentId: 2, ordering: 2 }),
      Object.freeze({ id: 5, title: 'Contato', path: '/contato', ordering: 3 })
    ]),
    activePath: '/servicos/suporte'
  }),
  Object.freeze({
    nome: 'url-externa',
    menus: Object.freeze([
      Object.freeze({ id: 1, title: 'Início', path: '/', ordering: 1 }),
      Object.freeze({ id: 2, title: 'Portal externo', path: 'https://exemplo.invalid/portal', ordering: 2 }),
      Object.freeze({ id: 3, title: 'Categorias', path: '/categorias', ordering: 3 })
    ]),
    activePath: '/'
  })
]);

/* O ordinal da instância (`mj-menu-<n>`) é CONTADOR GLOBAL do módulo por
 * processo; só ele é neutralizado na referência. Os sub-ordinais
 * (`mj-menu-<n>-sub-<m>`) são determinísticos por chamada (sempre 1, 2,
 * … na ordem da árvore) e ficam com o número real após o prefixo
 * normalizado. Essa é a mesma normalização do teste de paridade. */
export function normalizarIdOrdinal(html) {
  return String(html).replace(/mj-menu-\d+-sub-/g, 'mj-menu-N-sub-');
}

function extrairZip(zip, destino) {
  const dados = readFileSync(zip);
  const fimCentral = dados.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (fimCentral < 0) throw new Error('zip-central-directory-ausente');
  const total = dados.readUInt16LE(fimCentral + 10);
  let offset = dados.readUInt32LE(fimCentral + 16);
  for (let indice = 0; indice < total; indice += 1) {
    if (dados.readUInt32LE(offset) !== 0x02014b50) throw new Error('zip-central-directory-corrompida');
    const metodo = dados.readUInt16LE(offset + 10);
    const tamanhoCompactado = dados.readUInt32LE(offset + 20);
    const tamanhoReal = dados.readUInt32LE(offset + 24);
    const tamanhoNome = dados.readUInt16LE(offset + 28);
    const tamanhoExtra = dados.readUInt16LE(offset + 30);
    const tamanhoComentario = dados.readUInt16LE(offset + 32);
    const offsetLocal = dados.readUInt32LE(offset + 42);
    const nome = dados.subarray(offset + 46, offset + 46 + tamanhoNome).toString('utf8');
    offset += 46 + tamanhoNome + tamanhoExtra + tamanhoComentario;
    if (nome.endsWith('/')) continue;
    /* O `git archive --format=zip` escreve deflate (método 8), não stored. */
    if (metodo !== 0 && metodo !== 8) throw new Error(`zip-metodo-nao-suportado:${metodo}`);
    const arquivo = join(destino, ...nome.split('/'));
    const nomeLocal = dados.readUInt16LE(offsetLocal + 26);
    const extraLocal = dados.readUInt16LE(offsetLocal + 28);
    const inicio = offsetLocal + 30 + nomeLocal + extraLocal;
    const compactado = dados.subarray(inicio, inicio + tamanhoCompactado);
    const conteudo = metodo === 8 ? inflateRawSync(compactado) : compactado;
    if (conteudo.length !== tamanhoReal) throw new Error('zip-tamanho-incompativel');
    mkdirSync(dirname(arquivo), { recursive: true });
    writeFileSync(arquivo, conteudo);
  }
}

function extrair() {
  rmSync(DESTINO, { recursive: true, force: true });
  mkdirSync(DESTINO, { recursive: true });
  const fonte = join(DESTINO, 'src', 'modules', 'mod_menu', 'mod_menu.js');
  /* 1ª tentativa: o fluxo tradicional `git archive … | tar -x -C …`.
   * O maxBuffer alto cobre o src completo da 0.21.0 (imagens inclusas). */
  const stream = execFileSync('git', ['-C', PROJECT, 'archive', REFERENCIA, 'src', 'package.json'], { maxBuffer: 128 * 1024 * 1024 });
  const tar = spawnSync('tar', ['-x', '-C', DESTINO], { input: stream });
  if (tar.status !== 0 || !existsSync(fonte)) {
    /* Fallback (tar ausente/falha no Windows): zip + extração em Node puro. */
    const zip = join(DESTINO, 'fonte-0210.zip');
    execFileSync('git', ['-C', PROJECT, 'archive', '--format=zip', '-o', zip, REFERENCIA, 'src', 'package.json']);
    extrairZip(zip, DESTINO);
    rmSync(zip, { force: true });
  }
  if (!existsSync(fonte) || !statSync(fonte).isFile()) throw new Error('extracao-0210-incompleta');
  const pkg = JSON.parse(readFileSync(join(DESTINO, 'package.json'), 'utf8'));
  if (pkg.version !== '0.21.0') throw new Error(`commit-nao-e-0.21.0:${pkg.version}`);
}

async function importar0210(caminhoRelativo) {
  return import(pathToFileURL(join(DESTINO, ...caminhoRelativo.split('/'))).href);
}

/* Reproduz o par de links que o shell da 0.21.0 passava a
 * modules.render('menu', …) em cada escopo. */
async function montarCasos() {
  const { createModuleRegistry, menuModule } = await importar0210('src/libraries/minijoomla/modules/registry.js');
  const { Router } = await importar0210('src/libraries/minijoomla/core/router.js');
  const { canonicalServerRelativeUrl } = await importar0210('src/libraries/minijoomla/security/server-relative-url.js');
  const { escapeHtml } = await importar0210('src/libraries/minijoomla/security/sanitize.js');
  const registry = createModuleRegistry().register('menu', menuModule);
  const router = new Router({ base: '' });
  const homeUrl = canonicalServerRelativeUrl(HOME_URL, WEB_URL);
  if (!homeUrl) throw new Error('home-url-invalida-no-gerador');
  const escopos = Object.freeze([
    Object.freeze({
      escopo: 'full',
      /* index.js:685 da 0.21.0: link: (path) => router.link(path). */
      link: (path) => router.link(path)
    }),
    Object.freeze({
      escopo: 'header',
      /* index.js:352/669 da 0.21.0 via routeLink (linhas 97-100): homeUrl
       * canônico escapado + hash do router. */
      link: (path) => `${escapeHtml(homeUrl)}${router.link(path)}`
    })
  ]);
  return { registry, escopos };
}

export async function gerarFixtureMenu0210() {
  extrair();
  const { registry, escopos } = await montarCasos();
  mkdirSync(FIXTURES, { recursive: true });
  const arquivos = [];
  for (const caso of CASOS_FIXOS) {
    for (const { escopo, link } of escopos) {
      const bruto = registry.render('menu', { menus: caso.menus.map((item) => ({ ...item })), link, activePath: caso.activePath });
      if (!String(bruto).trim()) throw new Error(`render-0210-vazio:${escopo}:${caso.nome}`);
      const arquivo = `${caso.nome}-${escopo}.html`;
      writeFileSync(join(FIXTURES, arquivo), normalizarIdOrdinal(bruto), 'utf8');
      arquivos.push(arquivo);
    }
  }
  return { commit: REFERENCIA, destino: DESTINO, arquivos };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  /* Apaga apenas os .html da pasta de fixtures antes de regravar: a
   * referência é regenerável e o gerador não toca em mais nada. */
  try {
    mkdirSync(FIXTURES, { recursive: true });
    for (const nome of readdirSync(FIXTURES)) if (nome.endsWith('.html')) rmSync(join(FIXTURES, nome), { force: true });
    const resultado = await gerarFixtureMenu0210();
    console.log(`Referência do menu embutido 0.21.0 (${resultado.commit}) gerada em tests/fixtures/menu-embutido-0.21.0: ${resultado.arquivos.join(', ')}`);
  } catch (error) {
    console.error(`gerar-fixture-menu-0.21.0: ${error.message}`);
    process.exitCode = 1;
  }
}
