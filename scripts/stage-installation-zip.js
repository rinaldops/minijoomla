#!/usr/bin/env node
/*
 * Gera um unico arquivo .zip pronto para enviar a SiteAssets e extrair,
 * cobrindo o fluxo completo de instalacao inicial sem exigir que o usuario
 * execute scripts, crie pastas manualmente ou identifique qual arquivo vai
 * em qual lugar: node scripts/stage-installation-zip.js --version X.Y.Z
 *   [--output dist/<novo>.zip]
 *
 * Reaproveita stageGenericInstallation() (mesmo pacote testado por
 * tests/generic-installation-package.test.js: nucleo + painel + MSE host +
 * adaptador oficial SPMIDDLE, sem Videoteca/Forum nem config/dados
 * corporativos) e apenas reorganiza a saida dentro da hierarquia definitiva
 * SiteAssets/minijoomla/releases/<versao>/, adicionando um .txt na raiz do
 * zip com os dois snippets prontos (publico/administrativo) ja preenchidos
 * com essa mesma versao -- o unico texto que o usuario realmente precisa
 * copiar e colar no Modern Script Editor.
 */
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { join, relative, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stageGenericInstallation } from './stage-generic-installation.js';
import { buildZip } from './zip-writer.js';
import { writeFileSync, mkdirSync, existsSync, lstatSync } from 'node:fs';

const PROJECT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function readme(version) {
  return `MINIJOOMLA ${version} -- pacote pronto para instalacao
=======================================================

O QUE FAZER COM ESTE ARQUIVO
-----------------------------
1. Disponibilize a pasta minijoomla dentro de SiteAssets no web de destino.
   Se houver a acao "Extrair" na biblioteca, extraia o ZIP em SiteAssets.
   Caso contrario, extraia localmente e envie a pasta minijoomla inteira.
2. Em duas paginas na raiz da biblioteca SitePages desse mesmo web, use
   um Modern Script Editor por pagina. Cole os blocos publico e administrativo
   do arquivo CODIGO-PARA-COLAR-NAS-PAGINAS.txt e publique as paginas.
3. Abra a pagina administrativa com um usuario autorizado a criar listas.
   Confirme a instalacao somente quando o preflight mostrar que ela esta
   pronta. Informe o nome do site conforme a tela e confirme uma vez.
4. Confira o estado instalado no painel e depois abra a pagina publica.
   Se o instalador indicar bloqueio, progresso parcial ou outra instalacao,
   consulte o guia de recuperacao antes de alterar configuracoes ou listas.

O MiniJoomla inclui as dependencias do SPMIDDLE que usa. Uma distribuicao
independente do SPMIDDLE pode ser reutilizada pelas aplicacoes que a consomem.
O MiniJoomla generico pode ser instalado e aberto sem extensoes de aplicacao.

Guia completo: docs/INSTALACAO.md#instalação-inicial-em-um-web-sharepoint
no repositorio do MiniJoomla (https://github.com/rinaldops/minijoomla).

O QUE NAO FAZER
----------------
- Nao abra nem edite nenhum arquivo dentro da pasta "minijoomla/releases/${version}/"
  depois de extrair: essa pasta e uma versao imutavel. Para corrigir algo,
  gere e envie um novo .zip com um numero de versao diferente.
- Nao e necessario ter Node.js, git ou qualquer ferramenta de linha de
  comando instalada na maquina de quem vai extrair o zip no SharePoint --
  tudo o que esse zip contem e HTML/CSS/JavaScript estatico, pronto para
  rodar direto no navegador.
`;
}

export function instructionsTxt({ version }) {
  const base = `../SiteAssets/minijoomla/releases/${version}`;
  const publicSnippet = `<link rel="stylesheet" data-minijoomla-mse-layout href="${base}/host/spmiddle-layout/layout.css">
<div data-spmiddle-host data-spmiddle-instance="minijoomla-site" data-spmiddle-layout="FullBleed">
  <div data-minijoomla-site></div>
</div>
<script src="${base}/host/loader.js"></script>`;
  const adminSnippet = `<link rel="stylesheet" data-minijoomla-mse-layout href="${base}/host/spmiddle-layout/layout.css">
<div data-spmiddle-host data-spmiddle-instance="minijoomla-admin" data-spmiddle-layout="FullBleed">
  <div data-minijoomla-admin-root></div>
</div>
<script src="${base}/host/loader.js"></script>`;
  return `CODIGO PARA COLAR NAS PAGINAS DO SHAREPOINT -- MINIJOOMLA ${version}
====================================================================

Para paginas criadas diretamente na biblioteca SitePages, cole sem editar.
Os caminhos relativos apontam para SiteAssets do mesmo web, inclusive no
site raiz, em /sites, em /teams e em subsites.

Se as paginas estiverem em subpastas, substitua todas as ocorrencias de
"../SiteAssets" pelo caminho server-relative da biblioteca SiteAssets do
web de destino. Por exemplo, use /teams/Equipe/Subsite/SiteAssets ou
/SiteAssets na raiz. Preserve o restante de cada caminho.

Em cada pagina, adicione a webpart "Editor de scripts moderno" (Modern
Script Editor) e cole o codigo correspondente dentro dela.

--------------------------------------------------------------------
1) PAGINA PUBLICA (a pagina que qualquer visitante vai acessar)
--------------------------------------------------------------------
${publicSnippet}

--------------------------------------------------------------------
2) PAGINA ADMINISTRATIVA
--------------------------------------------------------------------
${adminSnippet}

--------------------------------------------------------------------
ATENCAO -- erro mais comum
--------------------------------------------------------------------
Os dois codigos acima sao parecidos, mas NAO SAO IGUAIS: um tem
"data-minijoomla-site" e o outro tem "data-minijoomla-admin-root". E esse
detalhe -- nao o nome do arquivo .aspx -- que decide se a pagina vira o
site publico ou o painel administrativo. Colar o codigo errado na pagina
errada resulta em uma tela em branco ou em erro ao abrir a pagina.

Depois de publicar, abra a pagina administrativa. Em uma instalacao nova,
aguarde o preflight e prossiga somente quando a tela indicar que o destino
esta pronto. Depois de confirmar, confira o painel e a pagina publica.
`;
}

async function stageInstallationZip({ version, output } = {}) {
  if (typeof output !== 'string' || !output.startsWith('dist/') || !output.endsWith('.zip')) throw new Error('--output deve ser um caminho novo em dist/ terminando em .zip');
  const zipPath = resolve(PROJECT, output);
  if (!zipPath.startsWith(resolve(PROJECT, 'dist') + '/') && !zipPath.startsWith(resolve(PROJECT, 'dist') + '\\')) throw new Error('--output deve ficar dentro de dist/');
  if (existsSync(zipPath)) throw new Error('Arquivo de saida ja existe; escolha um novo caminho.');
  await mkdir(resolve(PROJECT, 'tmp'), { recursive: true });
  const stageRoot = await mkdtemp(resolve(PROJECT, 'tmp', 'installation-zip-'));
  try {
    const staged = await stageGenericInstallation({ version, output: relative(PROJECT, join(stageRoot, 'payload')).split('\\').join('/') });
    const entries = [];
    for (const file of staged.manifest.files) {
      const data = await readFile(join(staged.output, file.path));
      // Definitive hierarchy: everything the host/SharePoint needs lives
      // under minijoomla/releases/<version>/, exactly the layout the manual
      // and deploy-sharepoint.mjs already expect -- nothing extra to create.
      entries.push({ name: `minijoomla/releases/${version}/${file.path}`, data });
    }
    entries.push({ name: 'LEIA-ME.txt', data: Buffer.from(readme(version), 'utf8') });
    entries.push({ name: 'CODIGO-PARA-COLAR-NAS-PAGINAS.txt', data: Buffer.from(instructionsTxt({ version }), 'utf8') });
    entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    const { zip, sha256 } = buildZip(entries);
    mkdirSync(dirname(zipPath), { recursive: true });
    if (lstatSync(dirname(zipPath), { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error('Destino do zip atraves de link nao permitido.');
    writeFileSync(zipPath, zip, { flag: 'wx' });
    return { output: zipPath, entries: entries.length, bytes: zip.length, sha256, manifest: staged.manifest };
  } finally {
    await rm(stageRoot, { recursive: true, force: true });
  }
}

export { stageInstallationZip };

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const option = (name, fallback) => (argv.includes(`--${name}`) ? argv[argv.indexOf(`--${name}`) + 1] : fallback);
  try {
    const version = option('version');
    if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Uso: node scripts/stage-installation-zip.js --version X.Y.Z [--output dist/<novo>.zip]');
    const output = option('output', `dist/minijoomla-${version}.zip`);
    const result = await stageInstallationZip({ version, output });
    console.log(`Pacote de instalacao pronto: ${result.output} (${result.entries} entradas, ${result.bytes} bytes, sha256 ${result.sha256}).`);
    console.log('Envie esse .zip para SiteAssets e extraia; o .txt na raiz traz os dois codigos do Modern Script Editor.');
  } catch (error) {
    console.error(`stage-installation-zip: ${error.message}`);
    process.exitCode = 1;
  }
}
