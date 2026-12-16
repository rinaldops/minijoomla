# Instalação, publicação e recuperação

Guia canônico para preparar o pacote, instalar uma instância vazia, aplicar dados
opcionais e atualizar o host SharePoint. O CMS tem transporte substituível; a
instalação SharePoint é uma composição, não uma dependência do núcleo.
Consulte [contratos](CONTRATOS.md), [extensões](EXTENSOES.md),
[templates](TEMPLATES.md), [desenvolvimento](DESENVOLVIMENTO.md) e
[estado e gates](ESTADO.md) para os assuntos complementares.

## Instalação inicial em um web SharePoint

Use o **ZIP genérico do MiniJoomla**. Ele inclui o código do SPMIDDLE que o
próprio MiniJoomla usa. Se outra aplicação já usa uma distribuição independente
do SPMIDDLE, reutilize essa release para a aplicação. As extensões de um site
específico são pacotes opcionais, instalados pelo painel depois do núcleo.

1. **Disponibilize a release.** Extraia o ZIP diretamente em `SiteAssets` do
   web de destino, se a biblioteca oferecer essa ação. Caso contrário, extraia
   localmente e envie a pasta `minijoomla` inteira para `SiteAssets`. O loader
   deve ficar em `SiteAssets/minijoomla/releases/<versão>/host/loader.js`.
   Preserve releases publicadas e a configuração operacional existente.
2. **Publique as duas páginas.** Crie uma página pública e uma administrativa
   diretamente na biblioteca `SitePages` desse web. Abra
   `CODIGO-PARA-COLAR-NAS-PAGINAS.txt` e cole o bloco correspondente em um
   Modern Script Editor por página. Nessa localização, os caminhos relativos
   funcionam sem editar a URL no snippet. Em uma subpasta de `SitePages`, use
   o ajuste indicado no próprio arquivo. Os nomes das páginas são livres.
3. **Confirme a instalação.** Abra a página administrativa com uma conta
   autorizada a criar listas. Após o preflight indicar que o destino está
   pronto (`ready`), informe o nome do site na tela e confirme uma vez. O
   instalador cuida das listas internas e da configuração. Estados de bloqueio,
   progresso parcial ou instalação existente exigem inspeção pelo procedimento
   de [recuperação](#journal-concorrência-e-recuperação).
4. **Confira o resultado.** Abra o painel e a página pública após o estado
   `installed`. A instalação inicial cria as listas internas vazias. Conteúdo,
   extensões e [Sample Data](#sample-data-joomla) são decisões posteriores.

## Página inicial modular — 0.17.10

A release **0.17.10** acrescenta **Configuração global → Página inicial →
Exibir componente na página inicial** (padrão Sim). Desmarcar remove o componente
inteiro e o breadcrumb automático “Início” somente da home. Ver o
[contrato e os controles independentes do template](TEMPLATES.md#página-inicial-somente-com-módulos-01710).
Não exige migração de listas: a preferência usa `ComponentParamsJson` e o serviço
administrativo mantém a exigência de ETag exato.

No destino previamente autorizado, as duas páginas passaram de **0.17.8** para
**0.17.10**, após upload imutável e conferência SHA-256 de 264 arquivos (263
payloads mais o manifest do estágio). A pasta **0.17.9** foi enviada, mas não
ativada: a revisão de compatibilidade exigiu uma nova versão em vez de regravá-la.
`package.json` acompanha a versão ativa. O pacote é
`dist/minijoomla-0.17.10.zip` (265 entradas, 4.306.965 bytes, SHA-256
`ba098993f75e56063ed7d574b5747650cddfdb22062495cfd6d0b835ab1a02b8`);
os 263 payloads do ZIP foram comparados byte a byte com o estágio publicado.

A validação FIORI-AUTO confirmou o campo marcado inicialmente, envio real do
formulário com Não, preservação dos campos/namespaces existentes, home sem
componente/rótulo/coluna central vazia com seis módulos, Sim restaurando a home
com componente e artigo explícito permanecendo normal. A preferência foi deixada
em **Não**, conforme o pedido. Verificações DOM em 320, 390, 768, 1366 e 1920 px
não detectaram overflow horizontal; o skip link levou foco a `main-content`.
O Enter enviado pelo RPC do FIORI-AUTO também ativou o skip link e manteve a
rota, sem confundir a âncora de foco com o roteamento hash.
Capturas foram produzidas, mas os modelos disponíveis não suportaram abri-las:
**não há aceite visual nem assistivo integral**. A primeira navegação do perfil
novo falhou na inspeção existente; recarregar completou a inspeção sem alterar
configuração ou executar instalação.
Ao concluir a validação, a sessão e o processo FIORI-AUTO próprios foram
encerrados e somente o perfil temporário dessa sessão foi removido.

**Aceite funcional do usuário (14/11/2026):** após a publicação da **0.17.10**,
o usuário confirmou “funcionou” para a home somente com módulos, incluindo a
remoção do componente e do “Início” automático. Esse aceite encerra a pendência
de confirmação funcional dessa entrega; não substitui a revisão das capturas
nem uma avaliação visual/assistiva integral. O registro do aceite é uma alteração
somente documental: mantém a release **0.17.10**, sem nova publicação, alteração
de configuração ou conteúdo.

Evidências e cópias de recuperação das páginas/configuração ficam em
`tmp/home-0.17.10/`, fora do Git. Recuperação: usar o snapshot das páginas com
ETags novos, sem sobrescrever edição concorrente, para apontar novamente para
0.17.8; a nova preferência é ignorada por essa versão. Para restaurar a
preferência na versão nova, marque Sim no formulário. Não remover listas,
conteúdo ou a configuração da instalação.

## Pré-condições e pacote

A instalação inicial permanece com **aceite real no SharePoint pendente**;
bootstrap/site e relatos históricos não encerram esse gate.
A fonte local está em `package.json`; ela não identifica automaticamente a
release remota. Este workspace opera somente em produção. Uma instalação
isolada continua sendo um destino de produção e precisa estar abrangida pela
autorização da operação. Exemplos abaixo usam `/sites/example`, nunca um tenant
corporativo embutido.

Não usar uma instância aceita ou populada como ensaio de primeira instalação.
Esse aceite exige um destino vazio específico já autorizado, sem apagar dados
ou configurar por engano o site existente para simular uma instalação nova.

O instalador recebe um ZIP pronto e não precisa de Node, Git ou CLI. O mantenedor
precisa de Node e do projeto irmão SPMIDDLE para preparar o pacote completo:

```powershell
node scripts/stage-installation-zip.js --version X.Y.Z
```

O ZIP em `dist/` inclui `LEIA-ME.txt` e
`CODIGO-PARA-COLAR-NAS-PAGINAS.txt`. A alternativa em árvore é:

```powershell
node scripts/stage-generic-installation.js --version X.Y.Z --output tmp/instalacao-nova
```

O estágio de instalação usa `all` mais host/snippets; `core` sozinho não é uma
instalação completa. A árvore contém `site/`, `administrator/`, `media/`,
`vendor/spmiddle/`, `host/` e o inventário `manifest.json`. O arquivo
`installation-entrypoints.json` usa formato `minijoomla-host-installation-v1`,
bootstrap `host/loader.js`, snippets público/administrativo e configuração
`<web>/SiteAssets/minijoomla/installation.json`; os indicadores de criação,
Sample Data, extensões automáticas e aprovação de publicação permanecem falsos. Empacotar não publica, provisiona, instala extensões,
aprova direitos de terceiros ou libera distribuição pública.

Antes de instalar, conferir:

- Site/web, biblioteca, pasta de release e as duas páginas corretas; assets
  server-relative, mesma origem e contenção dentro do web autorizado.
- Permissão de upload/edição de páginas e preflight real de `ManageLists` e
  digest. Ser membro não é uma prova universal dessas permissões.
- Pasta de release nova e imutável, sem sobrescrever arquivos publicados.
- Modern Script Editor aprovado no host e ausência de bootstrap concorrente.
- Leitura/gravação durável do journal para um destino ainda não instalado.

Copiar a árvore completa para SiteAssets. Usar a extração do ZIP somente se o
host oferecer esse recurso; caso contrário, fazer upload aprovado da árvore
completa. Não presumir que toda biblioteca possui uma ação “Extrair”. Criar
páginas `.aspx` pública e administrativa com Modern Script Editor; a raiz DOM,
não o nome da página, determina qual aplicação o loader monta.

## Host, CONFIG e layout

Exemplo público, substituindo as **duas** ocorrências de `__RELEASE_BASE__` pelo
mesmo caminho de release:

```html
<link rel="stylesheet" data-minijoomla-mse-layout href="__RELEASE_BASE__/host/spmiddle-layout/layout.css">
<div data-spmiddle-host data-spmiddle-instance="minijoomla-site" data-spmiddle-layout="FullBleed">
  <div data-minijoomla-site></div>
</div>
<script src="__RELEASE_BASE__/host/loader.js"></script>
```

A página administrativa usa o mesmo loader/release, com as mesmas duas
substituições de `__RELEASE_BASE__`:

```html
<link rel="stylesheet" data-minijoomla-mse-layout href="__RELEASE_BASE__/host/spmiddle-layout/layout.css">
<div data-spmiddle-host data-spmiddle-instance="minijoomla-admin" data-spmiddle-layout="FullBleed">
  <div data-minijoomla-admin-root></div>
</div>
<script src="__RELEASE_BASE__/host/loader.js"></script>
```

`FullBleed` e `Contained` são layouts do adaptador oficial SPMIDDLE. FullBleed
não é fullscreen, ocultação do chrome nem escape CSS `100vw`; o template
continua controlando sua própria largura. O legado sem wrapper pode ser
compatível, mas não deve conduzir a dois bootstraps. Os três assets oficiais do
adaptador devem manter bytes correspondentes à release. O loader aguarda o CSS
habilitado da mesma URL, com deadline, antes de ativar `layout.js`; CSS antigo,
outra URL ou promessa pendente não equivalem a prontidão.

O arquivo `host/host.js` (fonte `host-adapters/modern-script-editor/host.js`),
carregado pelo loader, deve conter exatamente um marcador
`/* MINIJOOMLA_CONFIG */ null` para injeção da configuração. Não usar substituição do primeiro marcador encontrado
nem fallback silencioso quando ele estiver ausente/duplicado. CONFIG deve
preservar web, biblioteca, releaseBase e o contrato de mesma origem. Em web raiz
`/`, a factory normaliza a base de transporte para `''`, evitando `//_api`.
Configuração operacional e evidências privadas não vão para Git ou exemplos.

### Ports de componentes externos no MSE

O host instalado não inventa adapters de listas, arquivos ou REST. Se a
composição aprovada precisar fornecê-los, carregue sua factory confiável na
página antes de `host/loader.js`:

```html
<script>
  window.MINIJOOMLA_COMPONENT_PORTS_FACTORY = async ({ surface, webUrl, libraryPath }) =>
    createApprovedAdapters({ surface, webUrl, libraryPath });
</script>
<script src="__RELEASE_BASE__/host/loader.js"></script>
```

`createApprovedAdapters` pertence à composição do host; valide nela a
configuração de destino, allowlist, identidade e autorização do backend. A
factory é chamada por montagem de aplicação e recebe apenas a superfície
(`site` ou `admin`), `webUrl` e `libraryPath`; devolva um objeto parcial com
`lists` (`read/create/update` e, opcionalmente, `delete`), `files.upload`,
`rest.request` e/ou `identity.getCurrentUser`. Os métodos e fronteiras seguem
o [contrato de ports](CONTRATO-COMPONENTES-EXTERNOS.md#5-serviços-de-domínio-registro-do-host).
Não coloque funções, credenciais, tokens ou permissões em ManifestJson,
`installation.json` ou parâmetros do componente.

Sem factory, `lists`, `files` e `rest` ficam ausentes; a identidade MSE nativa
continua limitada ao Id numérico validado do usuário atual. Factory ausente,
inválida ou que falha não bloqueia a navegação e não cria fallback: o host
emite somente diagnóstico genérico e mantém a capacidade indisponível. O hook
legado de configuração `CONFIG.componentPorts` continua compatível e prevalece
se declarar a mesma capability. Esse ponto de injeção não implementa transporte
ou ACL nem implica que o SPMIDDLE possua uma operação ausente.

O painel inspeciona e instala antes de montar a administração. `onInstalled`
só é chamado depois de `installed` validado, sem intenção pendente. Falha de
mount deve produzir alerta, não uma reinstalação automática. Erro em
`onInstalled` não desfaz a instalação nem apaga seu journal. `dispose()` deve ser
idempotente e remover somente listeners, timers e recursos pertencentes à
instância; navegação ou cleanup não autorizam novas escritas.

### Carregamento de um site já instalado (0.17.8)

O bootstrap genérico continua verificando a configuração e as listas no servidor
a cada recarga. Antes de conhecer o resultado, mostra apenas **Carregando o site…**
ou **Carregando o painel…**, conforme o contêiner da página; não apresenta título,
formulários ou instruções de instalação durante essa espera. O mesmo estado
neutro permanece enquanto as dependências e a aplicação são montadas depois de
`installed`. A tela de instalação só aparece após uma inspeção que realmente
indique destino ausente, parcial, bloqueado ou indisponível.

Não há marcador local de “já instalado” nem bypass de `inspect()`, diário,
configuração ou verificação de extensões. Falha resolvida continua explícita,
sem reinstalação ou escrita automática. A mudança é de apresentação: o título
de instalação era renderizado incondicionalmente antes de cada inspeção e
permanecia durante a abertura do aplicativo.

Regressões: `tests/installation-view.test.js` mantém a inspeção e o mount
pendentes para conferir o estado intermediário em ambas as páginas;
`scripts/test-generic-installation-host.js` verifica o histórico inteiro de
renders, inclusive web raiz e navegador sem diário, além de preservar a
instalação real por confirmação no fixture vazio. Os oito grupos do host
staged, a view, os módulos e a administração de extensões passaram. A sintaxe
passou para 364 arquivos; `npm test` da 0.17.8 terminou com **125 suítes
aprovadas, zero skips e zero falhas**. A revisão independente não encontrou
problemas bloqueantes. `npm run release:check` passou no escopo estrutural
local, sem conceder aprovação pública ou visual.

No site autorizado, 262 arquivos da release 0.17.8 foram publicados em pasta
nova e conferidos por SHA-256; ambas as páginas foram atualizadas com comparação
do conteúdo anterior e ETag exata. Uma nova execução transitória do host
publicado, via FIORI-AUTO, registrou os estados intermediários de site e painel:
carregamento neutro presente, tela de instalação ausente e aplicativo montado.
O título salvo do módulo `articles` continuou correto. Listas e conteúdo não
foram alterados; capturas ficaram em `tmp/`, mas não puderam ser revisadas por
este modelo. Esta conferência funcional não equivale a aceite visual integral
nem a novo aceite de instalação inicial.

## Pacotes XML de extensões — preparar, publicar, registrar, migrar/instalar, atualizar

### Importar extensão pelo Atum

Para um ZIP MiniJoomla com um módulo ou componente XML e seu inventário
`MANIFEST-SHA256.json`, abra **Componentes → Importar extensão** no painel Atum,
selecione o ZIP original e clique em **Importar e instalar**. O painel valida
os arquivos antes de enviá-los, confirma o conteúdo em uma pasta imutável de
`SiteAssets`, registra a raiz e instala a extensão desabilitada. Esse fluxo
requer as permissões de gravação do SharePoint e uma release do host que
ofereça a opção de importação.

Depois de instalar, habilite a extensão no catálogo e configure suas instâncias
ou rotas conforme necessário. Recarregue as páginas para que leiam as novas
raízes. Uma revisão diferente de uma extensão instalada segue o fluxo de
atualização. A opção **Descobrir extensões** continua disponível para pastas
publicadas separadamente e raízes aprovadas.

O ciclo de um módulo XML é separado da release do MiniJoomla: preparar o pacote
em `tmp/` com `prepare-xml-module-package.js`, conferir o plano/hash, publicar a
árvore imutável com `publish-xml-module-package.mjs`, registrar o
`host-config.json` em `Administrator.aspx#/installer/roots` e então descobrir e
instalar um módulo novo ou migrar o registro JSON legado em
`Administrator.aspx#/installer/migrate`. Uma revisão XML posterior usa o fluxo
de atualização por ETag em Extensões; a mesma chave/ID e as instâncias existentes
são preservadas. Para migrar, a prévia deve incluir todas as instâncias,
inclusive desabilitadas e na lixeira, e exige confirmação explícita. Parâmetros
novos com default são materializados e gravados nas instâncias migradas — a
prévia declara exatamente isso antes da confirmação.

Preparação aceita `--source-root` absoluto fora do repositório; plano e saída
continuam sob `MINIJOOMLA/tmp`. A closure offline de parsers reais é obrigatória
(`--deps`), montada em `tmp/step2/camap-source` a partir do feed npm corporativo
(`https://jfrog.petrobras.dev.br/artifactory/api/npm/npm-group-all`) com as
versões aprovadas es-module-lexer@1.7.0, css-tree@3.1.0, mdn-data@2.12.2 e
source-map-js@1.2.2 (`node_modules/<pacote>` extraído de cada tarball oficial,
175 arquivos validados por `loadXmlGroupParserPorts`). Exemplo com placeholders:

```powershell
node scripts/prepare-xml-module-package.js --plan tmp/module-plan.json --source-root C:/source/xml-packages --output tmp/xml-module-packages-example --deps tmp/step2/camap-source
node scripts/publish-xml-module-package.mjs --package tmp/xml-module-packages-example/mod_example --web /sites/example --dry-run
node scripts/publish-xml-module-package.mjs --package tmp/xml-module-packages-example/mod_example --web /sites/example --session SESSION --rpc 47171
```

O `--web` tem de ser o web ancestral do destino calculado pelo plano e pelo
`host-config.json`; não seleciona uma base concorrente. Publicação usa criação
exclusiva. Para uma base que já exista, use somente `--verify-existing`; qualquer
arquivo faltante, extra, byte/hash ou MIME divergente recusa a conferência sem
sobrescrever. O recibo só é gravado após readback no-store de todos os assets.
Cole o `host-config.json` na tela de raízes e aprove com confirmação; reabra a
descoberta depois da releitura. Para uma revisão registrada, faça a atualização
separada por ETag depois de verificar o pacote imutável e todas as instâncias.

### Pacotes XML de componentes externos (15/12/2026)

O ciclo é o MESMO acima, com o preparador/publicador pares para o perfil
component (`components/com_<nome>/`); o inventário usa os mapas próprios
`componentKeys`/`componentStyles` (nunca os de módulo):

```powershell
New-Item -ItemType Directory -Force tmp\component-source\com_exemplo\components\com_exemplo, tmp\component-source\com_exemplo\media\com_exemplo | Out-Null
Copy-Item examples\component-demo\components\com_exemplo\* tmp\component-source\com_exemplo\components\com_exemplo\ -Recurse
Copy-Item examples\component-demo\media\com_exemplo\* tmp\component-source\com_exemplo\media\com_exemplo\ -Recurse
@'
{"format":"minijoomla-xml-component-package-plan-v1","packages":[{"component":"com_exemplo","key":"exemplo.demo","version":"1.0.0","base":"/sites/example/SiteAssets/minijoomla/extensions/component/1.0.0","sourceRef":"examples/component-demo"}]}
'@ | Set-Content -Encoding utf8 tmp\component-plan.json
$sourceRoot = (Resolve-Path tmp\component-source).Path
node scripts/prepare-xml-component-package.js --plan tmp/component-plan.json --source-root $sourceRoot --output tmp/xml-component-packages-example --deps tmp/step2/camap-source
node scripts/publish-xml-module-package.mjs --package tmp/xml-component-packages-example/com_exemplo --web /sites/example --dry-run
```

O preparador exige esta árvore exata: `<source-root>/com_exemplo/components/com_exemplo/com_exemplo.xml`,
entrypoint `index.js` e `<source-root>/com_exemplo/media/com_exemplo/`. Ele não
aceita `examples/component-demo` diretamente como source-root. O exemplo acima
monta a estrutura em `tmp` e usa apenas a closure já preparada; não baixa
dependências. O publicador `--dry-run` só valida a proposta, sem publicar.

Depois de publicar e aprovar a raiz, a jornada do administrador (detalhada no
[CONTRATO-COMPONENTES-EXTERNOS.md](CONTRATO-COMPONENTES-EXTERNOS.md) §10) é:
Descobrir extensões → Registrar (desabilitado) → configurar/habilitar em
Extensões registradas (o painel valida schema e dependências) → usar as páginas
declaradas em "Componentes externos" e o tipo de item de menu "Componente
externo". A gravação de `Type=Component` exige a opção na coluna do site
(schemaVersion 3): em sites legados o painel recusa com mensagem clara e o
deploy executa a migração com prévia/confirmação/readback.

**Rollback por etapa:** pacote publicado permanece imutável e não é apagado;
retire somente sua raiz da descoberta preservando pin e mapas. Migração usa
**Reverter migração** enquanto o journal existir — o Reverter independe da
descoberta/verificação do pacote alvo (asset adulterado/removido, raiz oculta,
descoberta incompleta ou até a descoberta falhando por timeout não o escondem),
restaura snapshot com ETags
do executor e recusa `blocked`, `instance-changed`, `extension-changed` ou
operação pendente — nunca force; o motivo do bloqueio permanece na tela com
`role="alert"`. Para componentes XML, as operações `upgrade(id, candidate, { etag })` e
`rollback(id, { etag })` existem no serviço de aplicação e revalidam a revisão
e parâmetros; a tela Atum ainda não expõe ações de upgrade/rollback. A
configuração de parâmetros, habilitação/desabilitação e administração declarada
estão disponíveis no painel. Se a raiz já estiver registrada, preserve-a para
rollback; não substitua `extensions-host.json` inteiro por cópia antiga.
Journal por chave fica em
`<libraryPath>/extension-migrations/<key>.json`, com ETag forte, If-Match e
readback. Uma escrita parcial exige inspeção do journal/registro antes de retomar.

## Engine e plano de instalação

A engine pura é
`src/libraries/minijoomla/application/installation-service.js`. Ela recebe
port, `journalStore`, locks e preflight confiáveis. `inspect` é somente leitura;
`install` exige `confirm: true`, plano/token da última inspeção **da mesma
instância** e rechecagem das pré-condições. O token identifica uma serialização
operacional: não é credencial, autorização, lock distribuído nem segredo que
deva ser registrado em log público.

API da engine (dependências confiáveis da composição):

```js
const installation = createInstallationService({ port, journalStore, locks, preflight });
const inspection = await installation.inspect({ isCurrent });
const result = await installation.install({
  confirm: true, plan: inspection.plan,
  settings: { siteName: 'Meu site', siteDescription: '', timezone: 'UTC', language: 'pt-BR', pageSize: 10 },
  isCurrent, onProgress, onStage
});
// Reinício é outra ação explícita, com plano fresco; não é retry de pending.
// await installation.reset({ confirm: true, planToken: inspection.plan.token, isCurrent });
```

O envelope de inspeção inclui `status/reason/message/canResume/receiptPending`,
`summary/plan` quando validáveis e `configuration` somente se comprovada.
O plano contém `token/lists/domains/remainingDomains`; `settings` validados
pré-preenchem retomada sem substituir ajustes de uma operação parcial.
`onProgress` acompanha recibos; `onStage` acompanha estágios sem certificar writes.

Estados operacionais:

| Estado | Significado / ação |
| --- | --- |
| `ready` | Destino comprovadamente vazio, dependências e diário utilizáveis; exigir confirmação explícita. |
| `installed` | Recursos/configuração reconhecidos e verificados; não provisionar novamente. |
| `partial` | Há progresso durável; avaliar recibos e recuperação, não repetir o plano inteiro. |
| `blocked` | Recursos alheios, schema/configuração incompatível, destino ocupado ou pendência não conciliada; preservar dados. |
| `unavailable` | Inspeção, permissões, transporte ou diário não permitem concluir com segurança. |

`receiptPending` é intenção cuja conclusão é incerta, não prova de ausência.
Um instalado pode ser reconhecido em modo somente leitura e sem diário. Para
um destino novo, journal gravável é obrigatório. Corrupção, quota ou erro de
leitura não são “arquivo ausente” e não permitem fabricar configuração padrão.

Settings: `siteName` até 200 caracteres; `siteDescription` até 2000 na engine e
infraestrutura, mas **500 na UI atual** (`src/installation/template.js`);
`timezone` validada por Intl, padrão UTC; `language` até 35, padrão `pt-BR`;
`pageSize` inteiro 1–50, padrão 10. Essa diferença de limite é comportamento
atual, não justificativa para modificar o produto nesta curadoria.

Descritores são JSON simples, limitado, sem funções, getters ou hooks
executáveis. Essa validação não constitui sandbox contra objetos Proxy hostis.
Port, store e callbacks são dependências confiáveis da composição.

## Recursos, configuração e zero linhas

Instalação inicial cria **oito listas vazias e o arquivo operacional**, sem
artigos, módulos, extensões, template ou linha em `siteConfig`. Dados
exemplificativos são um fluxo posterior e separado.

| Domínio | Título padrão |
| --- | --- |
| `categories` | `MiniJoomlaCategories` |
| `tags` | `MiniJoomlaTags` |
| `articles` | `MiniJoomlaArticles` |
| `menu` | `MiniJoomlaMenu` |
| `extensions` | `MiniJoomlaExtensions` |
| `templates` | `MiniJoomlaTemplates` |
| `moduleInstances` | `MiniJoomlaModuleInstances` |
| `siteConfig` | `MiniJoomlaSiteConfig` |

A inspeção deve encontrar exatamente um recurso de cada domínio, IDs únicos,
`itemCount` coerente e schema real: nomes internos, tipos, required, choices,
default, índice, unicidade e fingerprint lido do backend. Um nome parecido não
permite adotar lista existente. Caminhos do port devem ser seguros,
server-relative e contidos no web.

`port.inspect()` fornece os oito relatórios completos, mais
`configuration/configurationETag/configurationExists`; `id` é string para lista
existente e null para ausente, `empty === (itemCount === 0)`. Fingerprint estável
até 512 caracteres é obrigatório até na ausência; lista compatível não tem
issues. Envelopes reduzidos/paginados ou domínios duplicados bloqueiam.

`port.provisionList(domain, { expectedAbsent: true, isCurrent })` usa `expectedAbsent` atômico e readback estrito, sem seed/adoption.
`port.verifyList(domain, id)` é somente leitura e comprova IDs, fingerprint, schema e estado vazio.
`port.writeConfiguration(configuration, { expectedAbsent: true, isCurrent })` é write-once com ausência esperada atômica, ETag forte e
readback de igualdade. ETag válido é quoted/forte; não usar wildcard, ETag fraco
ou fabricado. Falha de leitura não equivale a ausência.

O arquivo de formato `minijoomla-installation-v1` tem schema exato:
`webUrl/libraryPath`, `lists` com oito `{listId}`, `initialSite`,
`joomlaDiscoveryRoots/moduleStyles/moduleStyleRevisions` vazios e `state: installed`.
Chaves desconhecidas nesse schema inicial bloqueiam, sem reparar o arquivo.
O arquivo contém os oito IDs. Defaults lógicos
iniciais incluem Cassiopeia, featured, `homeCategory: ''`, `offline: false`,
roots/maps/styles vazios. Eles não são linhas provisionadas: a primeira
salvaguarda explícita da configuração materializa os ajustes. Em save parcial,
propriedade ausente não é override e `''` explícita deve ser preservada.
Configuração persistida e seu ETag têm precedência sobre defaults em memória.
`initialSite` chega tanto ao mount público quanto ao administrativo; defaults
não mudam `siteConfig.get()` null nem criam registros no mount. Salvar conteúdo
próprio pode bloquear Sample Data intencionalmente: aplicar exemplos antes.
Autoria editorial usa `Author0`, não `Author` de sistema; reaproveitar `Title`
nativo, não inventar `Title0`.

## Journal, concorrência e recuperação

O journal de formato `minijoomla-installation-journal-v1` contém
`webUrl/libraryPath/settings/receipts/pending/configurationReceipt`; recibos
identificam `domain/id/fingerprint`, pending identifica `kind: list` com domínio
ou `kind: configuration`, e o recibo final retém `{etag, configuration}`.
O store usa `read()/write(data)`, não aliases get/set; null é ausência, undefined
não é ausência.

A engine limita o diário canônico a 10 mil caracteres; o store suporta até
256 KiB e exige leitura de volta durável e exata. A ordem é **intenção antes da
escrita; recibo depois da verificação**. Se a escrita/remount falhar, conservar
informação suficiente para reconciliação, não limpar por conveniência.

Retomar só é seguro quando existe um **prefixo de listas próprias vazias
comprovado por recibos** e o sufixo está comprovadamente ausente. Uma intenção
pending incerta nunca deve ser repetida automaticamente. Reinspecionar e
reconciliar estado real; não interpretar timeout como ausência.

Reset é explícito, com plano novo. Pode remover apenas listas próprias vazias,
comprovadas por ID/schema/ETag, ou limpar o diário de destino totalmente vazio.
Não remove configuração instalada, conteúdo, listas alheias, assets ou páginas.
Limpeza do diário usa comparação e readback; falhas conservam o journal.
**Excluir itens para driblar retenção legal é proibido.** Teardown completo é
outra operação, com autorização, backups e análise das políticas de retenção;
não é alternativa automática quando o reset seguro bloqueia.

Locks compartilhados só coordenam o mesmo objeto/realm; Web Locks coordenam
abas da mesma origem, não clientes globais/distribuídos. `isCurrent` deve ser
checado antes/depois de awaits e primitivas, inclusive digest. Navegação impede
continuação obsoleta, mas não desfaz escrita já enviada ao transporte.

A UI exibe dez etapas apenas quando comprovadas. Preflight indeterminado,
controle de tempo e cleanup não podem produzir progresso fictício ou chamar o
resultado de instalado antes da leitura final.

Armadilhas SharePoint reutilizáveis:

- Criação OData usa metadata verbose. Um 400 em tentativa `nometadata` pode
  deixar conclusão incerta; não repetir criação sem reconciliação.
- `SP.Field` sem ETag tem exceção estreita para inicializar lista nova própria
  e vazia, seguida de readback. Não generalizar essa exceção para wildcard em
  atualização de recursos instalados.
- Recibo de reciclagem não é backup completo: schemas, anexos, relações e
  assets precisam de estratégia própria.

## Sample Data Joomla

Sample Data é opcional, confirmado separadamente e não pertence ao install.
A fonte Joomla está fixada no commit
`52559589cb6a02c9e2fc48270f92b3aff7b8b7a0`: `Blog.php`, INI en-GB, base MySQL e
JPEG Cassiopeia/banners. Conferir reprodução sem rede:

```powershell
node scripts/generate-joomla-sampledata.js --check
```

O plano contém 40 registros: 11 artigos, quatro categorias, quatro tags, oito
menus, quatro plugins, um template, sete módulos e uma configuração; são 12
JPEG. Criar IDs reais no destino, nunca impor os IDs Joomla. Preservar relações
Blog/Help/Joomla/Typography, a quarta tag filha da terceira e
SampleLayouts → CategoryList/Articles.

Cassiopeia Blog usa quatro leading, quatro intro e zero links. Módulos:
latest/older/archive/tags/related/search/banner. Menu e breadcrumb pertencem ao
shell, sem duplicação. Plugins emailcloak/loadmodule/pagebreak/pagenavigation
mantêm ordem. Styles vazios conservam CSS nativo; rotas PHP são traduzidas para
hash. Isso não implementa execução PHP, ACL ou usuários Joomla.

Mídia deve ser conferida por bytes/SHA-256/MIME/tamanho com cap de streaming,
e preservar créditos NASA/GPL e avisos. Reprodutibilidade não certifica direitos
ou marca; consulte [proveniência](PROVENIENCIA.md).

Fluxo: `mod_sampledata` → plugin blog translator →
`application/sample-data-service`, rota `#/sampledata`. Estados
`ready/installed/blocked/partial/pending/unavailable`: exigir confirmação;
`installed` desabilita aplicação sem adotar recursos; `blocked` preserva
personalização. O journal privado é segregado por origem/site/pacote, até
512 KiB, com readback. Corrupção/quota/indisponibilidade bloqueiam sem apagá-lo.
API não oferece replay de pending, delete, overwrite ou rollback automático.
Web Locks não garantem exclusão global.

`Folder` é reservado no SharePoint: manifests usam `group` em `ManifestJson`.
O erro histórico 400 após progresso parcial não autoriza replay integral do
plano. Conferir IDs, valores, ETags e instantes das datas; criar somente ausentes
com recibos conciliados. `CONFIG.sampleData` preserva releaseBase/mediaBase,
assets anteriores e assinaturas em upgrade, sem defaults corporativos.

Fixtures devem usar o mesmo realm e o campo `images:image_intro`; corrigir
fixtures em vez de afrouxar guards. Timeout lazy não é aceite. Quarenta registros
em memória ou confirmação dupla não são prova de aplicação no tenant. Gates
de migração, executor e acessibilidade permanecem separados.

## Atualização operacional e publicação

### Publicação de páginas completas — 0.25

As páginas híbridas e os scripts `update-hybrid-pages.mjs` e
`hybrid-pages-core.mjs` foram aposentados. Antes de atualizar um site antigo,
inventarie todas as Site Pages e confirme que nenhum MSE atual depende dos
escopos `header`/`footer`. A publicação continua com preparação, releitura,
ETags e rollback do par público/painel. Não aplicar o publisher de páginas
completas a um canvas com web parts nativas que precisem ser preservadas.
Uma página adicional ainda referenciando release antiga exige avaliação de
seu canvas e destino; não há atualização híbrida automática.

O procedimento seguinte é mantido como histórico de versões anteriores e
seus comandos não estão disponíveis na distribuição atual.

#### Histórico: páginas híbridas antes da 0.25

Páginas que combinam o MSE do MINIJOOMLA com web parts nativas do SharePoint
devem acompanhar a mesma release do site e painel, sem `deploy-sharepoint.mjs`
(que substitui o canvas público). A ferramenta `scripts/update-hybrid-pages.mjs`
usa a sessão já autenticada do FIORI-AUTO por RPC; não lê nem persiste cookies:

```powershell
node scripts/update-hybrid-pages.mjs --inventory --web /sites/example --session <id> --rpc 47173
node scripts/update-hybrid-pages.mjs --update --version 0.17.32 --pages Hybrid.aspx --web /sites/example --session <id> --rpc 47173 --dry-run
node scripts/update-hybrid-pages.mjs --update --version 0.17.32 --pages Hybrid.aspx,Directory.aspx --web /sites/example --session <id> --rpc 47173 --scope header --home-url /sites/example/SitePages/Home.aspx --active-route /article/contact
node scripts/update-hybrid-pages.mjs --update --version 0.17.32 --pages NossoTime.aspx --web /sites/example --session <id> --rpc 47173 --scope header --home-url /sites/example/SitePages/NossoTime.aspx --active-route /article/nosso-time --footer-instance <id-do-controle-MSE>
```

`--inventory` é somente leitura e lista página, releases referenciadas, tipo e
Modified. Atualização valida release contra os hashes locais do stage em
`tmp/deploy/<versão>/stage`, admite **até dois** MSE MiniJoomla na mesma página —
um com `data-minijoomla-scope="header"` e outro com `"footer"` — e troca a
release nos dois, preservando o escopo e os atributos de cada um. `--scope`
aceita `header` ou `footer` e aplica-se a exatamente um alvo (o snippet sem
escopo, ou o que já tem esse escopo); alvo ausente, duplicado ou ambíguo recusa
sem gravar. Captura rollback em `tmp/deploy/<versão>/rollback-<página>.html`,
grava com If-Match/ETag, publica quando necessário e faz readback. Desde
0.17.33 o readback é tolerante à normalização que o SharePoint aplica ao
gravar: dentro dos atributos `data-sp-*` dos MSE tocados, `:` vira `&#58;`
(inclusive dentro de strings), `{` vira `&#123;` e `}` vira `&#125;` — aceitos
porque cada atributo decodificado dá JSON profundamente igual (ou string igual
quando não é JSON) e o markup fora dos atributos é idêntico. O readback é
sempre comparado ao canvas **enviado**, nunca ao anterior. Seguem sendo erro:
número diferente de segmentos de controle, byte alterado em segmento não
tocado, markup fora de `data-sp-*` diferente, qualquer valor alterado num
atributo e MSE tocado que continua com o valor anterior, seja porque a gravação
não pegou ou porque pegou só em parte. `--dry-run`
exibe todos os spans alterados (`data-sp-webpartdata` e
`data-sp-htmlproperties`, sanitizados) e não grava, não publica e não cria
rollback, mantendo o esquema de codificação original do canvas intacto.
Inventário e atualização paginam as respostas do REST de Site Pages
(`@odata.nextLink`), não ficando na primeira página. As representações
correspondentes do MSE (script/scriptCode, coleções de `serverProcessedContent`
e `data-sp-htmlproperties`) são trocadas em conjunto, e o resto do controle MSE
permanece byte a byte igual. Se a pré-condição for ambígua, não há gravação. O
deploy alerta, após ativar, sobre outras páginas que ainda apontam para releases
antigas e sugere o comando `update-hybrid-pages.mjs`; o publisher nunca publica
página híbrida, com preflight das duas páginas antes de qualquer escrita e
revalidação do snapshot/ETag do preflight no MERGE.

A opção `--footer-instance <id>` instala o snippet do rodapé num MSE que ainda
não tem MiniJoomla (por exemplo, o MSE que veio com o texto de exemplo do
próprio editor). `<id>` é o `id` de `data-sp-controldata` do controle MSE. O
snippet instalado é igual ao do MSE de cabeçalho, com a release pedida,
`data-minijoomla-scope="footer"`, os mesmos `home-url` e `active-route` e a
instância SPMIDDLE própria `data-spmiddle-instance="minijoomla-site-footer"`;
`removePadding` e `spPageContextInfo` são copiados do web part do cabeçalho e as
representações correspondentes (`script`, `scriptCode`,
`serverProcessedContent`, `data-sp-htmlproperties`) são trocadas em conjunto.
Quando o MSE de cabeçalho ainda não tem `data-minijoomla-scope`, `--scope
header` o acrescenta na **mesma gravação** da instalação do rodapé. Ambiguidade —
id ausente, controle que não é MSE, MSE que já tem snippet MiniJoomla, terceiro
MSE MiniJoomla ou escopos repetidos — significa nenhuma gravação.

A opção `--mse-layout FullBleed|Contained` do script de deploy é explícita;
omiti-la preserva o caminho legado, sem migração silenciosa de layout.

Preparar atualização com configuração privada atual, sem refazer instalação:

```powershell
node scripts/stage-operational-upgrade.js --version X.Y.Z --output tmp/upgrade-novo --configuration tmp/config-operacional-private.json
```

Entrada: JSON UTF-8 regular, no máximo 256 KiB, com checks de contenção/links;
output deve estar ausente. Checks estáticos não prometem proteção TOCTOU contra
atacante local. Input/output operacionais permanecem privados, fora de Git e
da distribuição. O builder não publica, provisiona ou aplica seed.

Preservar CONFIG integral, inclusive campos desconhecidos, `discover: false`,
ordem e duplicação intencional de CSS, pins/revisões/roots e mediaBase. A injeção
usa `JSON.parse` de string escapada, preservando propriedade própria
`__proto__`, não literal de objeto executável.

Runbook de publicação, apenas para destino/efeitos já autorizados:

1. Ler Canvas/CONFIG e inventário frescos; identificar a webpart MSE exata e
   registrar o par coerente loader/configuração que permitirá recuperação.
2. Upload de **nova release**, sem overwrite. Conferir cada payload por bytes,
   SHA-256 e MIME independentes. Se interromper, enviar somente ausentes
   comprovados; não ativar árvore parcial.
3. Fazer preview somente leitura. Preview não é autorização para Publish.
4. Com ETag fresco, alterar somente `script`/`scriptCode` da MSE identificada;
   preservar outras webparts e propriedades. SharePoint pode normalizar texto:
   comparar DOM, atributos e JSON semanticamente, não apenas string bruta.
5. Publicar e verificar cada página conforme o fluxo autorizado. MERGE com
   ETag não prova Publish atômico nem transação entre as duas páginas.
6. Conferir loader/CONFIG/assets reais, contagens e erros do backend. Uma
   chamada `browser.evaluate` com `ok: true`, promessa rejeitada ou dados vazios
   não comprova sucesso: retornar erros/contagens/hashes explicitamente.

Toda abertura/inspeção de navegador corporativo, inclusive local, usa uma
instância própria de FIORI-AUTO e o fluxo browser_probe/RPC do workspace. Não
substituir por Playwright/Selenium direto ou CDP avulso.

## Rollback e limites de aceite

Rollback do host restaura um **par coerente** loader/CONFIG/assets ainda
disponíveis. Não apagar releases. Snapshot antigo não autoriza restaurar
globalmente o Canvas e sobrescrever alterações alheias: reinspecionar,
identificar a MSE e proteger a alteração com ETag fresco.

Recuperação de dados, configuração persistida e extensões é uma frente distinta,
com IDs e ETags atuais. Trocar o loader não reverte mutações do backend nem
constitui rollback integral de todos os domínios. Recibos/journals não são
backup completo nem autorização futura para delete.

Antes de anunciar aceite: verificar instalação realmente vazia, reentrada,
preflight, progresso verdadeiro, pending sem replay, configuração persistida,
releases imutáveis, MIME, host/layout, permissões, acessibilidade e recuperação
no destino abrangido. Testes locais e relatos antigos de publicação não provam
aceite remoto atual. As lacunas permanecem em [VALIDACAO](DESENVOLVIMENTO.md#validacao) e
[ESTADO](ESTADO.md), sem recriar um relatório por release/ciclo.
