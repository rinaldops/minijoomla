# MINIJOOMLA — CONTRATOS

## Como ler: evidência local × produção (sem DEV/HML)

- **Este workspace opera somente em produção.**
- **Local** = testes Node, composições com transporte fake, validação estrutural/contratual. Local **não prova** permissões/dados reais, headers completos, cache/CDN, nem acessibilidade integral.
- **Produção** = tenant corporativo real. Quando citado “validado em produção” aqui, significa **evidência histórica delimitada**, incluindo casos em que foram usadas **listas de teste dedicadas dentro do próprio tenant** (não listas finais de produção), sem implicar autorização para repetir operações.

## Host público — contrato atual 0.25

A montagem pública é sempre completa. `createApplication` aceita somente
`scope: 'full'` (ou sua omissão); os valores parciais falham antes de leitura,
mudança de DOM ou callback R06. O host não interpreta atributos de escopo,
home URL ou rota ativa das antigas páginas híbridas. Atribuições de módulos,
menus, breadcrumbs e limpeza continuam no caminho da página completa.
`onPageRendered` é um callback opcional, não aguardado, depois do DOM e bind
bem-sucedidos; falha de carga/template, navegação obsoleta ou parada não
reportam sucesso. Falhas do callback usam diagnóstico constante e não
interrompem a navegação. O registro R06 requer opt-in explícito e é inerte
por padrão; o núcleo não importa o tracker ansiosamente.

## Registro histórico: host parcial anterior à 0.25

Os contratos parciais abaixo e suas referências posteriores a três escopos
são históricos. Não fazem parte da API da distribuição 0.25.

O Modern Script Editor pode acrescentar `data-minijoomla-scope="header"` ou
`"footer"`, além de `data-minijoomla-home-url` e `data-minijoomla-active-route`,
à raiz `data-minijoomla-site`. Sem `scope`, ou com `full`, o host mantém a
montagem completa. Valor desconhecido emite `console.warn` e volta a `full`.

O host monta **toda** raiz `data-minijoomla-site` da página, cada uma uma única
vez (marcada com `data-minijoomla-mounted`), inclusive as raízes que aparecem
depois do carregamento do módulo — o SharePoint renderiza as web parts de forma
assíncrona, e a mesma janela de observação de 8 s cobre as raízes tardias. Cada
raiz recebe o próprio `prepareMseLayout` e a própria montagem, com o escopo dos
seus atributos; a falha de uma raiz não impede as outras (ela recebe o alerta
`role="alert"` e as demais continuam). A leitura das extensões instaladas é feita
uma vez por página e compartilhada por todas as raízes — inclusive as de escopo
`header`, que desde 0.17.33 resolvem os módulos atribuídos às posições de
cabeçalho. A raiz do painel
(`[data-minijoomla-admin-root]`) continua única e com o comportamento atual.

Desde 0.17.34, em cada raiz (site e painel), o host marca com
`data-interception="off"` os links `http(s)` para **outro documento**: outra
página `.aspx`, inclusive `Default.aspx#/rota` vista de uma página híbrida. Um
`MutationObserver` limitado à raiz cobre os links renderizados depois.

Sem essa marca, o SharePoint faz navegação SPA entre páginas modernas do mesmo
site. O `host.js`, já carregado, não reexecuta e as raízes da página nova ficam
sem montar, até um F5. Os links do próprio documento com hash (`#/rota`, ou o
mesmo caminho com hash) ficam sem marca e seguem o roteador por hash. Já o
mesmo caminho sem hash, como o item corrente do menu na página híbrida, recebe a
marca. Um `data-interception` explícito no link é respeitado.

Quando o `href` muda para um hash local ou é removido, a marca é retirada, mas só
se tiver sido criada pelo host e ainda tiver o valor `off`. Se o autor trocar o
valor, a marca passa a ser dele e o host não a toca mais. Um link que não dá para interpretar, como um
`href` com escape inválido, nunca aborta a montagem nem impede o processamento
dos demais.

`home-url` é opcional do ponto de vista de tolerância (sua ausência nunca bloqueia
a página), mas obrigatório para links completos ao site em uma página híbrida.
Deve ser server-relative, começar com `/`, não começar com `//`, não conter
esquema, barra invertida nem caracteres de controle, e pertencer a `webUrl`. Se válido,
links internos de menu, marca, busca e rodapé são `home-url#/rota`; links externos de
menu permanecem iguais. Se ausente/inválido, há aviso e links hash locais.

`home-url` é usado como atributo completo da página (por exemplo, URL de
`SitePages/Default.aspx`), enquanto o fragmento do MiniJoomla permanece
`#/rota`. A validação é canônica e única — `canonicalServerRelativeUrl` em
`src/libraries/minijoomla/security/server-relative-url.js`, compartilhada pelo
runtime e pela ferramenta `update-hybrid-pages.mjs` — e rejeita: query e
fragmento; barras duplicadas (inclusive `//` no início e no meio); caracteres de
controle; barra invertida (mesmo codificada como `%5c`); e segmentos `.` e
`..` literais ou codificados (`%2e`, `%2e%2e`, `%252e`, em múltiplas camadas de
decodificação). O pathname normalizado/decodificado precisa estar contido no
limite do `webUrl` da instalação. Um fragmento não vazio já existente em
`home-url` é recusado (a concatenação `homeUrl#/rota` permanece unívoca).

`active-route` não inicia o router e não lê nem modifica o hash da página; o hash
permanece pertencendo às web parts do SharePoint. Quando presente, a rota serve
para `aria-current`/classes de ativo do `mod_menu` e para os novos campos
`activeItem` e `breadcrumbs` do escopo `header` (abaixo); ausente, nenhum item é
ativo e `activeItem` é `undefined`. A rota pode ser a URL absoluta `https://…` de
um item de menu do tipo "URL externa": a comparação é da string inteira
(`menuPathKey`), o item fica corrente e vira o `activeItem`. O modo header
consulta dados necessários ao cabeçalho (menu, configuração de site/template),
sem componentes, conteúdo, módulos de conteúdo, hero, rodapé, paginação ou
leitura de conteúdo; e nunca muda `document.title`.

Desde 0.17.33, o escopo `header` renderiza **as posições de cabeçalho do template
com a mesma atribuição por item de menu do site**: lê instâncias de módulo e
extensões (leitura única, compartilhada com o resto da página), resolve
`resolveModuleEntries` com a rota e o `menuItemId` de `activeRoute` e entrega ao
template `modules` contendo as posições `headerPositions` (já limitadas ao
manifesto pelo `template-runtime`). Um módulo atribuído à posição `search` só
renderiza quando a atribuição cobre a página corrente (todas as páginas ou o item
de menu da rota); a renderização incondicional do `mod_search` foi removida —
sem atribuição, o slot de busca fica vazio, igual ao site interno. O CSS por
extensão (`moduleStyles`) é aplicado por **chave de extensão** efetivamente
renderizada, não por posição, como o escopo `footer` desde 0.17.32b.

O contrato de render de templates no escopo header é `scope: 'header'`,
`homeUrl`, `activeRoute`, `menus`, `breadcrumbs` (HTML do `mod_breadcrumbs`,
veja abaixo), `activeItem`, `content: ''`, `modules` (as posições de header
atribuídas, ex.: `search`), `busy: false` e `componentVisible: false`.
`activeItem` é o nó mais profundo marcado como corrente pela rota de
`activeRoute` — `{ title, path }` — ou `undefined`. `breadcrumbs` é o HTML do
`mod_breadcrumbs` com `Início` (rótulo padrão do MiniJoomla, rota `/`) seguido da
trilha de ancestrais do item atual até ele; os links usam `home-url#/rota` e o
item atual é texto simples com `aria-current="page"`. Templates sem
`supportsHeader: true` recebem fallback genérico: posições de header declaradas
pelo template, limitadas ao manifesto, ou somente `mod_menu`.

No escopo footer o host também não inicia o router, não lê o hash e não muda
`document.title`. A biblioteca lê configuração do site, template, menus,
instâncias de módulo e extensões necessárias para renderizar **só** as posições
de rodapé do template — nunca conteúdo, componente, hero ou cabeçalho. A
atribuição de módulos usa a mesma resolução por item de menu do site, com a
rota de `data-minijoomla-active-route`; sem rota, valem só os módulos
atribuídos a todas as páginas. O render recebe `scope: 'footer'`, `homeUrl`,
`activeRoute`, `menus: ''`, `breadcrumbs: ''`, `content: ''`, `modules`
(contendo **só** as posições de rodapé), `busy: false` e
`componentVisible: false`. O template declara `supportsFooter: true` e
`footerPositions` (padrão `['footer']`, limitado às posições do manifesto);
templates sem `supportsFooter` recebem fallback
`<footer class="minijoomla-footer" data-template-scope="footer">` com o HTML
das posições de rodapé. Links internos (`href="#/rota"`) viram
`home-url#/rota` quando `data-minijoomla-home-url` for válido, como no escopo
header. O escopo `full` não muda.

A referência e o contrato de extensão estão em [Templates](TEMPLATES.md#escopo-de-renderização-do-cabeçalho-e-do-rodapé).

---

<a id="minijoomla--contrato-v1-congelado-dos-adapters-de-conteúdo"></a>
## Contrato v1 (congelado) dos adapters de conteúdo

**Status:** congelado (Marco A do plano de integração com SPMIDDLE).

**Verificação executável (local):** `tests/adapter-contract.test.js` (`runContentAdapterContract`).

### Objetivo

- Congelar **ports e formas** consumidos por `ContentService` e UI.
- Permitir múltiplos adapters (ex.: fake e SPMIDDLE) sem mudança em componentes.
- Evolução é **aditiva**, com versão explícita + atualização da suíte de contrato.

<a id="extensão-de-consultas--06112026"></a>
### Extensão de consultas

Regras de resolução (sem mudar schema):

- **Precedência:** rota explícita válida → valor salvo → padrão.
- `listLimit` vale para listas de **categoria** e **arquivo**; `blog/home/tags` preservam o limite de `blogSettings/pageSize`.
- `orderBy` salvo aplica-se também aos blogs quando a rota não fornece ordenação.
- Defaults resolvidos do formulário **não contam como gravados**; a persistência (`componentParamsJson`) conserva a proveniência (inclusive ausência).

- `resultsLimit` e limites equivalentes seguem o mesmo princípio (rota válida → salvo → padrão); não materializar defaults de formulário como gravação.
- `metaDescription`/`metaKeywords` do artigo são **dados públicos preservados** (inclusive para related-items), mas **não constituem SEO no host** (SEO integrado ao host segue fora do escopo).

<a id="plugins-administrativos--contrato-minimo"></a>
<a id="consolidação-nativa--plugins-e-sample-data"></a>
### Plugins e evolução administrativa

O contrato de captura, registro e persistência está em
[Plugins: captura, registro e persistência](#plugins-captura-registro-e-persistência).
O runtime administrativo é opt-in e **não é sandbox**: código aprovado executa
no import. Somente grupo `content`, eventos administrativos de save e
`adminLifecycle: true` no código exportado entram nesse runtime.
Ausência deliberada do repositório de extensões mantém composição parcial sem
plugins; catálogo configurado ilegível/corrupto bloqueia save, não vira vazio.
A integração preserva `beforeSave/afterSave` legados e manager injetado.
Sample Data tem fluxo separado em [Instalação](INSTALACAO.md); XML tem
planejador puro e executor separados, com ETags/diário/gates, mas UI pendente.

<a id="regras-v1-resumo"></a>
### Regras v1 (resumo operacional)

1. **`ref` é sempre `string`**.
2. Leitura singular do **port de conteúdo** retorna **`null`** para item não encontrado. Repositórios raw e falhas de transporte não compartilham essa regra.
3. Páginas paginadas têm forma fixa: `{ items, total, page, pageSize, pages }`.
4. Listas não paginadas retornam array (`[]` quando vazio).
5. Vocabulário de erro: `NotFoundError`, `ValidationError`, `DataError`.
   - “Não encontrado” continua sendo `null`.
   - Falha de transporte deve chegar como `DataError` com `.cause` (mensagem segura).
6. Datas aceitam string ISO ou `Date`.
7. `pageSize` é limitado a **1–50**.

<a id="etags-concorrência-e-readback"></a>
### ETags, concorrência e readback

- Escritas exigem **ETag específico** (IF-MATCH); conflito 412 não altera dados.
- `MERGE` pode responder 204 sem body: **readback obrigatório** antes da próxima escrita.
- `.etag` é **não enumerável** (não contar com spread/JSON para capturá-lo).
- ETag de coleção/header **não** é ETag de cada item; não inferir.

## Componentes externos — contrato genérico (15/12/2026, candidato a estável)

**Verificação executável (local):** `tests/external-components.test.js`
(`runExternalComponentsTests`) e as suítes de regressão dos três tipos existentes.

Contrato completo e jornada do administrador em
[CONTRATO-COMPONENTES-EXTERNOS.md](CONTRATO-COMPONENTES-EXTERNOS.md). Resumo
operacional do que o código entrega:

- **Persistência**: linha em `MiniJoomlaExtensions` com `Type=Component`
  (schemaVersion 3; `probeExtensionTypeColumn` fail-closed sem a prova da
  composição `extensionTypeColumn` — Module/Plugin seguem em qualquer schema).
  Parâmetros na própria linha (`ParamsJson`); rotas/serviços/dependências/
  páginas admin são DADOS no `ManifestJson`.
- **Descoberta sem execução**: perfis XML `components/com_<elemento>/` e JSON
  legado; o inventário usa mapas próprios `componentKeys`/`componentStyles`;
  nenhum import na descoberta/registro (instalação grava desabilitada).
- **Rotas**: prefixo canônico `/c/<elemento>/<pathDeclarado>` — precedência
  nativa estrutural; `path` é o identificador (distinto da `view`; preservado
  literalmente); menus usam o tipo canônico `component` com bijeção estrita.
- **Runtime**: exports `{ views, bind?, adminPages?, services? }` validados
  antes de ativar (cache por `key+entryPointUrl` por aplicação); view/bind que
  falham viram estado de erro público genérico com o shell íntegro; o bind do
  componente entra no `cleanupShell` (navegação/stop limpam tudo).
- **Serviços de domínio**: registry POR `createApplication` (sem singleton);
  estados `ok/pending/disabled/incompatible/failed/missing` são todos finais
  e honestos em host novo; host antigo é detectado pela ausência de
  `context.services`; diagnóstico interno só via callback privado do host.
  Dependências são validadas em duas fases com ciclos obrigatórios recusados.
- **Painel**: catálogo/configuração em “Componentes externos”, páginas
  declaradas montadas no Atum na primeira visita (via `importModule` injetado),
  dependentes avaliados em habilitar/desabilitar/remover; desinstalar preserva
  arquivos, menus não-canônicos e dados de domínio.

## Histórico e restauração de artigos (R-03, 0.24.3)

- **Escopo e estado:** somente artigos existentes no painel administrativo. Histórico e comparação leem versões SharePoint; restaurar é uma atualização normal do artigo que cria versão nova. Não há snapshots próprios, recurso em páginas públicas nem suporte aqui para categorias, tags ou módulos. Release 0.24.3 e aceite funcional dedicado do item de teste 96 estão descritos em `docs/PLANO-R-03.md`; recibos sanitizados: `tmp/roadmap/r03-publicacao-recuperada/0243/FINAL.md`, `0243/journal.jsonl` e `0243/article96-final.json`.
- **REST:** metadados via `/_api/web/<lista>/items(<id>)/versions`; valores de uma versão via `.../versions(<versionId>)`. O endpoint `/fields` descreve definições de campos e não é o detalhe dos valores da versão. As duas leituras são GET-only. O adaptador pede ordenação decrescente, aceita continuação somente na mesma origem/caminho e rejeita respostas incompletas. Metadados observados incluem id, label, datas, flag atual quando retornada e `Author.LookupValue` para apresentação; não expor `LookupId` nem email.
- **Limite da evidência REST:** a forma dos metadados e o detalhe de valores de um artigo de teste foram exercitados. A cobertura e os tipos de todos os campos de artigos, paginação histórica ampla e limite efetivo de retenção não estão certificados. Uma continuação suportada no adaptador não é evidência de paginação observada no tenant.
- **Campos e semântica:** o serviço filtra pelas propriedades próprias presentes na resposta e por allowlist baseada em `MINIJOOMLA_FIELD_MAPPINGS.articles`; Id, ETag, Created/Modified e campos de sistema não entram no patch. Ausência não é `null`, vazio ou default: em comparação é estado `absent`; na restauração campo omitido permanece omitido. `null` histórico deve preservar sua semântica durante a normalização; conversão que altere valor/semântica bloqueia toda a escrita. `attribsJson` precisa ser JSON seguro de dados simples; rejeitar accessors/getters, propriedades herdadas e objetos malformados/cíclicos.
- **Autoria:** autor de versão pode aparecer como valor de apresentação (`LookupValue`) quando fornecido, sem email nem identificador de pessoa; isso não atribui autoria à restauração nem certifica o autor de uma operação específica.
- **Concorrência:** a restauração usa exatamente o ETag do snapshot mostrado na comparação/confirmação; nunca busca ETag novo para substituir o snapshot. HTTP 412 é `concurrency-conflict`, sem sobrescrever e sem retry. Após dispatch, readback independente precisa confirmar valores enviados e ETag avançado; ACK 204 sem corpo, resposta perdida, falha ou readback inconclusivo resulta em `uncertain`, sem retry automático. Resolver incerteza exige leitura/decisão explícita antes de nova mutação.
- **Aceite 0.24.3 (limite do recibo):** preflight do item 96 registrou versão 6.0/ETag `...,6`; a restauração dedicada da versão 1.0 exibiu snapshot ETag `...,7`; o texto da UI apontou nova ETag `...,8`, e GET independente encontrou a versão 8.0, valores baseline de título/alias/categoria e histórico de 1.0 a 8.0 preservado. Separadamente, probe com ETag inválida retornou 412 sem mudança. Esses recibos comprovam o caso descrito, não autoria nem uma contagem geral de writes ou erros além do que foi registrado. Não registrar autores/contadores inferidos.
- **Manual de uso:** ver [Manual do histórico de artigos](MANUAL-HISTORICO-ARTIGOS.md).

<a id="schemas-entidades-e-limites"></a>
### Schemas, entidades e limites

`schemaVersion` é metadado da declaração, **não** coluna gravada. A referência
única de verificação e provisionamento está em
[Persistência SharePoint e schemas](#persistência-sharepoint-e-schemas):
idempotência de criação não implica compatibilidade integral nem rollback.

<a id="procedimento-de-reversão-seguro"></a>
### Reversão segura

Ver [Recuperação sem destruir concorrência](#recuperação-sem-destruir-concorrência)
para snapshots privados, coordenação de escritores, ETag fresco e reversão
seletiva. Não há garantia de transação atômica nem restauração por recriação.

---

<a id="minijoomla--integração-com-spmiddle-local-e-caminho-para-remoto"></a>
## Integração com SPMIDDLE (local e caminho para produção)

### Fronteira

- UI permanece agnóstica a SPMIDDLE/REST/auth/ETag.

- Na leitura pelos adapters, falhas de transporte tornam-se `DataError` com mensagem segura e `.cause` para diagnóstico. Isso não redefine o contrato das escritas dos repositórios raw: preservar status/código original, especialmente `412`/`concurrency-conflict`. Um 404 de lista no transporte não equivale ao `null` de item inexistente no adapter.

### Marcos A→D (resumo)

- **A:** congelar contrato v1 + suíte de conformidade.
- **B:** adapter SPMIDDLE isolado + composição local com pacotes SPMIDDLE (sem rede).
- **C:** leitura remota autorizada (sem escrita editorial).
- **D:** operações mutáveis com ETag/concorrência, somente com gates explícitos.

### Produção: listas dedicadas dentro do tenant (não listas finais)

Evidência histórica de integração remota foi feita contra **SharePoint real** no tenant corporativo, porém usando **listas de teste dedicadas** (estruturalmente idênticas ao schema alvo) — isso valida a cadeia schema→transporte→repo→adapter, mas **não prova** listas finais de produção nem autoriza novas conexões.

### Limitações do tenant

- Não relaxar CSP/TLS/proxy para “fazer preview funcionar”. Para publicação e rollback, seguir a recuperação seletiva abaixo.
- **Listas por título:** `getByTitle('Site Pages')` pode retornar 404 apesar de existir; resolver por **GUID**/BaseTemplate (ex.: 119) evita armadilha.
- **Campo `Author`:** pode colidir com campo de sistema (`User`); usar internal name explícito/estratégia documentada (ex.: `Author0` textual) e não “adaptar silenciosamente”.
- Cache por URL exata (CDN/service worker) pode prender revisão antiga; versionamento/paths devem ser tratados como contrato operacional.

---

<a id="compatibilidade-com-spmiddle-020"></a>
## Compatibilidade com SPMIDDLE 0.2.0

- Conclusão histórica: **nenhum ajuste obrigatório** identificado para o painel MINIJOOMLA 0.8.0 publicado.
- Bump de versão raiz SPMIDDLE **não** substitui automaticamente módulos vendorizados no MINIJOOMLA.
- Ajuste futuro só se houver adoção explícita do layout `Contained/FullBleed`, com montagem/cleanup compatíveis e revalidação de CSP/MIME/zoom.

---

<a id="evolução-xml--contratos-e-gates-aprovados"></a>
## Evolução XML — contratos e gates

> Perfis de módulos/plugins/templates e executor estão implementados localmente;
> isso não fecha UI da migração nem aceite de cada operação no host. Templates
> agora têm revisão seletiva somente pelo contrato oficial abaixo; XML continua register-only para instalação inicial e não autoriza descoberta como upgrade.

### Revisão seletiva de template (contrato oficial)

A evolução de um template já registrado é uma operação distinta de registro XML,
publicação de arquivos e ativação do template. O serviço público é
`createTemplateRevisionService({ admin, repositories, files, webUrl })`, que
expõe `prepare`, `commit` e `rollback`. O serviço não importa entrypoints, não
executa manifesto durante o prepare e não escreve `MiniJoomlaSiteConfig`.

**Prepare (somente leitura).**

`prepare({ templateId, candidate: { baseUrl, manifestPath, inventoryPath,
inventoryHash }, isCurrent })` exige `templateId` inteiro e captura o registro
de template e a configuração do site com `expectedETag: { template, config }`.
O `inventoryHash` é um pin externo obrigatório. O inventário não precisa conter
hash de si mesmo; não há autorreferência circular. O serviço preserva snapshot
privado do JSON wire bruto original de `Styles`, incluindo lista CSS legacy,
envelope e campos/metadata futuros, além dos hashes dos assets legacy atuais.
O candidato só é elegível quando a key, `positions` e `paramDefinitions`
coincidem exatamente (inclusive ordem), as URLs ficam contidas na mesma
base/origem versionada, e manifesto, entrypoint, styles e todos os arquivos
declarados têm entrada `path`/`bytes`/`sha256` íntegra e compatível com o pin
externo.

O resultado pronto é `{ status: 'ready', reason: 'ready', plan, snapshot,
expectedETag: { template, config } }`. Plano e receipt são serializáveis, mas
ligados à instância/sessão do serviço; não são journal durável. Plano inválido,
dependência de leitura indisponível, identidade divergente, slots/parâmetros
divergentes, hash/inventário incompleto ou URL insegura resulta em retorno
estruturado bloqueado; nenhum desses casos escreve. Essa é uma verificação de
integridade dos arquivos declarados, não fechamento transitivo nem análise AST
de imports JS/CSS.

**Commit (uma escrita seletiva).**

`commit({ plan, confirm: true, expectedETag: { template, config }, isCurrent })`
revalida registro, configuração, manifesto, inventário, bytes e ETags. Depois
faz exatamente uma chamada
`repositories.templates.update(id, { version, entryPointUrl, styles }, { etag: template })`.
O PATCH mantém `id`, `key`, `enabled`, `positions` e metadata; preserva o
envelope `Styles` e suas chaves futuras, não altera SiteConfig nem outras listas.
O serviço deve fazer readback obrigatório. O MERGE real do SharePoint responde
204 sem corpo (a ETag nova só no cabeçalho) e o data-core do SPMIDDLE entrega
esse ack como `null`: nesse formato, quem certifica é a releitura independente —
ela precisa provar ETag nova, os campos exatos do patch e SiteConfig intacto para
retornar `committed`. Timeout, resposta perdida (erro), ack fora de formato ou
apontando para outro registro após dispatch é sempre `uncertain`, sem retry, mesmo
se o readback posterior parecer favorável. O retorno confirmado é
`{ status: 'committed', plan, committedAt, postUpdateETag, rollback }`.

**Rollback (snapshot próprio).**

`rollback({ rollback, confirm: true, expectedETag: { template, config }, isCurrent })`
somente restaura a revisão registrada no snapshot do próprio commit. Revalida
ETag fresco do template, id/key e bytes/URLs atuais; um concorrente, asset
substituído ou URL divergente bloqueia. Usa PATCH seletivo exclusivo do template,
restaura o wire bruto legacy de `Styles`, não escreve SiteConfig e não usa ETag
wildcard. O mesmo ack bodyless do commit (`null` do MERGE 204 real) é certificado
pela releitura; timeout, erro ou perda de resposta após dispatch é sempre
`uncertain`, sem retry. O sucesso é `status: 'rolled-back'`.

Não há transação cross-list. Timeout, erro ou perda da resposta após a escrita é
`status: 'uncertain'`; não se faz retry automático nem se presume se a escrita
ocorreu. Ack 204 sem corpo não presume nada sozinho: só a releitura que prova o
registro converte o resultado em sucesso. É necessária leitura/decisão explícita
antes de qualquer nova mutação. `isCurrent` interrompe antes da próxima escrita.

#### Retenção operacional da sessão

A implementação mantém no máximo **16 planos/recibos** ainda aptos a participar
de I/O, incluindo prepares pendentes e recibos de rollback utilizáveis. O 17º
prepare retorna `unavailable` antes de qualquer leitura ou download adicional;
não há eviction para admitir outro plano. Um commit bem-sucedido converte o
plano em recibo e conserva o slot até o rollback concluir. Estados terminais,
inclusive `uncertain`, liberam seu payload operacional e não são reutilizáveis
para replay; eviction nunca remove um rollback utilizável.

Há retenção de no máximo **128 tokens terminais** para rejeitar replay tardio.
A eviction só escolhe tokens que já são terminais, nunca um rollback utilizável.
Essa memória não tem TTL nem journal durável: pertence à instância/sessão viva
e deixa de existir quando ela é perdida.
Estados estruturados: `ready` (prepare), `committed` (commit),
`rolled-back` (rollback); bloqueios esperados são `unavailable`,
`confirmation-required`, `validation-failed`, `concurrency-conflict` e
`uncertain`. Falhas não devem ser engolidas nem convertidas em sucesso.

O serviço cobre apenas a referência persistida da release (`version`,
`entryPointUrl`, `styles`). O Main continua responsável por compor UI/runner,
publicar/ativar a release e executar aceite LIVE; a revisão local não prova
publicação nem ativação.

### Adoção de módulos externos (gates mínimos)

- Aceite individual por módulo.
- Scan sem executar JS; registro desabilitado por padrão.
- Pacote imutável, inventário fechado, upgrade/rollback com ETags/snapshots.

### Perfis implementados (plugins/templates)

- Identidade explícita e coerente com client/raiz.
- Allowlist de eventos; XML não executa JS.
- Descobrir/registrar não seleciona default nem sobrescreve estilos/configuração salva.

### Migração assistida JSON → XML

- Prévia pura (sem rede/imports/escrita) → revisão humana → executor com IF-MATCH + diário durável + retomada idempotente.
- Sem janela multi-sessão/guardas reais, não prometer migração atômica.

---

<a id="highlights--contrato-real-e-próximo-aceite-individual"></a>
## Highlights — contrato e aceite individual

A adoção e os limites por módulo estão em [Extensões](EXTENSOES.md).

### Contrato efetivo da origem

- Parâmetros: `title`, `layout` (`horizontal|vertical|auto`), `items`.
- Item: `{ title, description?, url? }` (minúsculo, exato).
- Sem imagens, fetch, carrossel nem binding: recebe lista pronta em settings.

### Gates que precisam permanecer explícitos

- **URL:** `safeUrl` exige hardening; não assumir que HTML escapado é política de destino.
- **Auto layout:** `auto` depende de `width` no contexto; instância gerenciada não fornece `width` hoje.
- **CSS:** divergência de classes na origem exige correções versionadas/pacotes imutáveis com evidência no host.
- **Estados:** `loading/empty/error` existem em chamada direta, mas não são persistidos por `state` em settings na instância gerenciada.

### Cuidados de adoção

- Fechar cada correção do módulo antes do próximo.
- Preservar ETags/snapshots; não reordenar/mexer em instâncias existentes fora do escopo do módulo.

## Conteúdo, datas e consultas

- `core/date-window.js` classifica a janela como `active`, `scheduled`, `expired` ou `invalid`. Limites `undefined`, `null` e `''` são abertos; início inclusivo e término exclusivo. Datas/clock inválidos, intervalos invertidos ou de duração zero não ativam conteúdo. Aceitar `Date` não implica parser ISO estrito; `now: null` representa epoch. Resolver um único instante por chamada: `options.now` → clock injetado → atual.
- Destaque inativo não despublica artigo. Fake exige `published === true` e `featured === true`; decoder SharePoint considera publicado somente `undefined`, `true`, `1`, `'1'`, `'Published'`, `'published'`, `'Publicado'`, `'publicado'`; destaque somente `true`, `1`, `'1'`. `null`, vazio, `'true'`, caixa/espaçamento distintos não ativam. O objeto público SharePoint não expõe `state` nem as datas de destaque.
- Indicadores administrativos devem ter texto/`visually-hidden`/`title`, não só cor, e não são controles interativos. Usar um clock por render; navegação reavalia, não existe promessa de timer periódico.
- Port `listArticles` usa busca `exact` por padrão; `ContentService` usa `all`. `all` exige todos os termos, `any` algum e `exact` frase contígua. Normalização NFC e whitespace, sem interpretar termos como regex. Aliases de rota `orderBy`, `dir`, `searchPhrases` preservam links; não viram campos arbitrários do port. Precedência rota válida → salvo → padrão, sem persistir defaults apenas apresentados no formulário.
- Menu usa `id`/`parentId`. Adapter SharePoint remove itens não publicados e seus descendentes; mantém órfãos e limita ciclos para não travar a travessia.

## Ordem dos artigos por item de menu (0.17.35)

- O formulário de item de menu de categoria (`category-blog` e `category-list`) expõe **"Ordem dos artigos"**. A escolha é gravada **somente dentro do `path` do item**, como `orderBy`, que o site público já respeita. Não há coluna nova, campo novo no registro nem mudança no SharePoint.
- Caminho canônico (`buildMenuPath`): blog → `/category/<seg>`; blog com ordem válida → `/category/<seg>?orderBy=<key>`; lista → `/category/<seg>?layout=list`; lista com ordem válida → `/category/<seg>?layout=list&orderBy=<key>`. A ordem `layout` → `orderBy` é fixa. Chaves válidas: `publishUp-desc`, `publishUp-asc`, `title-asc` (`ARTICLE_ORDER_KEYS`).
- `parseMenuPath` reconhece `/category/...` com query apenas quando ela é exatamente a canônica: `layout=list` (uma vez) e/ou `orderBy` em `ARTICLE_ORDER_KEYS` (uma vez), sem chaves extras. Todo caminho não canônico (ex.: `?orderBy=publishUp-asc&layout=list`, `?layout=list&orderBy=title-asc&x=1`, `?layout=grid`) vira `{ type: 'custom' }` e é **preservado byte a byte**.
- `articleOrder` vazio, ausente ou fora das chaves válidas gera caminho **sem** `orderBy`; os demais tipos de item de menu (artigo, tag, URL etc.) ignoram a ordem. `prepareMenuFormValues` recusa valor inválido (`ValidationError`) e nunca devolve a chave `articleOrder` — só os campos de entrada e o `path`.
- **Padrão do site:** com o campo vazio, vale o `orderBy` de "Opções dos componentes" (com_content). Links de outros lugares para a categoria — cards da home, links de subcategoria — não carregam `orderBy`; usam a ordem padrão do site. O limite é o do item de menu: um item com `?orderBy=...` continua destacado no menu, pois `menuPathKey` descarta a query (exceto `layout=list`).

## Descrição das subcategorias e campo de filtro (0.17.36)

- Nas páginas de categoria (blog e lista), cada subcategoria com **descrição visível** exibe, depois do badge, `<div class="subcategory-desc">…</div>` com o mesmo sanitizador da descrição da categoria (`sanitizeHtml`). Visível = texto que não seja espaço nem `&nbsp;` depois de tirar as tags, **ou** uma `<img>`. Sem descrição visível o `<li>` fica byte a byte como antes (link, badge e ordem não mudam). A classe `subcategory-desc` é pública — o template a estiliza — e não pode ser renomeada; um `<script>` na descrição nunca passa.
- **"Campo de filtro"** é exposto no formulário de item de menu **somente para categoria em lista** (`category-list`), com as opções "Mostrar (padrão)" e "Ocultar" (`FILTER_FIELD_KEYS = ['hide']`). A escolha é gravada **somente dentro do `path`**, nunca como campo do registro. Blog e demais tipos ignoram `filterField` e nunca o gravam.
- Caminho canônico (`buildMenuPath`): lista → `/category/<seg>?layout=list[&orderBy=<key>][&filterField=hide]`, sempre nessa ordem. `parseMenuPath` reconhece `filterField=hide` (uma vez) **só junto com `layout=list`** e só quando o caminho é exatamente o canônico; todo o resto (`filterField` antes de `orderBy`, `filterField=hide` sem `layout=list`, `filterField=x`) vira `{ type: 'custom' }`, preservado byte a byte. `toMenuFormValues` devolve `filterField` (`''` ou `'hide'`); `prepareMenuFormValues` recusa valor fora de `''`/`'hide'` com `ValidationError('Campo de filtro inválido.')` e nunca devolve a chave `filterField`.
- No site público, `layout=list` com `filterField=hide` desligava o formulário "Filtrar por título" da lista (`showFilter: false` para `renderCategory`/`renderTable`): estado vazio, tabela e paginação continuavam como hoje. Sem a opção o HTML era byte a byte o mesmo. `listParams` carregava `filterField: hide` quando ativo, de modo que os links de ordenação das colunas e a paginação preservavam a escolha; inativo, os links saíam sem a chave. O item de menu permanecia destacado: `menuPathKey` continuava descartando a query (exceto `layout=list`). **O campo de filtro desta seção foi substituído pela seção "Elementos opcionais da lista por item de menu (0.17.37)"**, que inverte o padrão (o filtro passa a ser opcional via `filterField=show`) e o legado `&filterField=hide` vira o padrão oculto.

## Elementos opcionais da lista por item de menu (0.17.37)

**Seção substituída pela "Lista de artigos e filtro da categoria pelo item de menu (0.17.39)"**: os tipos "Categoria — blog" e "Categoria — lista" viraram um só ("Categoria"), `articleList` passou a escolher Blog/Tabela/Nenhum, o filtro ficou independente da lista e a configuração deixou de vir da URL (sempre pelo item de menu). O texto abaixo descreve o comportamento da 0.17.37 e permanece como registro histórico.

- **Regra geral:** elemento opcional controlado por parâmetro de item de menu fica **oculto por padrão** — sem o parâmetro na URL nada aparece — e só é exibido quando o parâmetro está **presente e habilita** (`=show`). Quem digitar ou colar o endereço sem o parâmetro vê exatamente o padrão; o parâmetro só adiciona, nunca remove. Vale para qualquer elemento com essa natureza; a 0.17.37 aplica a regra a dois: **"Lista de artigos"** (`articleList`, tabela "Artigos da categoria" da rota de lista) e **"Campo de filtro"** (`filterField`, formulário "Filtrar por título"). Ambos são gravados **somente dentro do `path`** do item de menu, nunca como campo do registro (`ARTICLE_LIST_KEYS = ['show']`, `FILTER_FIELD_KEYS = ['show']`).
- Caminho canônico (`buildMenuPath`), sempre nessa ordem: `/category/<seg>?layout=list[&orderBy=<key>][&articleList=show][&filterField=show]`. Blog e demais tipos ignoram `articleList` e `filterField` e nunca os gravam. `parseMenuPath` reconhece cada chave (no máximo uma vez, **só com `layout=list`**) apenas quando o caminho é exatamente o canônico; o resto vira `{ type: 'custom' }`, preservado byte a byte. **Legado 0.17.36:** um caminho canônico seguido do sufixo exato `&filterField=hide` (uma vez, só em lista) é reconhecido como `category-list` com os dois campos `''` (o padrão já é oculto) e ao salvar o caminho sai canônico, sem o sufixo — ex.: `/category/estrutura?layout=list&filterField=hide` → `{ type: 'category-list', category: 'estrutura' }`, gravado como `/category/estrutura?layout=list`.
- `toMenuFormValues` devolve `articleList` e `filterField` (`''` ou `'show'`). `prepareMenuFormValues` recusa valor fora de `''`/`'show'` com `ValidationError('Lista de artigos inválida.')` / `ValidationError('Campo de filtro inválido.')` e nunca devolve essas chaves no registro — ficam só no `path`. No painel, "Lista de artigos" aparece imediatamente antes de "Campo de filtro", ambos com rótulo "Ocultar (padrão)" e visíveis/exibidos apenas em `category-list`; o "Caminho gerado" acompanha as escolhas.
- **Comportamento do site (`layout=list`):** sem `articleList=show` **não** são emitidos formulário, tabela "Artigos da categoria", paginação nem mensagem de lista vazia — título, descrição da categoria e subcategorias (`cat-children`) continuam como hoje. Com `articleList=show`, tabela e paginação saem como na 0.17.36; o formulário só sai com `filterField=show` (filtro sem lista não faz sentido). `articleList`/`filterField` vindos sem `layout=list` (blog) não têm efeito. `listParams` leva `articleList: 'show'` quando ativo e `filterField: 'show'` quando ativo, de modo que os links de ordenação das colunas e a paginação preservam as escolhas; inativos, saem sem as chaves. `filterField=hide` legado não tem efeito próprio (o padrão já é oculto) e não vai para `listParams`.
- O formulário "Filtrar por título", quando emitido, leva os campos ocultos `articleList=show` e `filterField=show` além do `layout=list` atual: o envio (`form[data-mj-route]`) monta o link com todos os campos `[name]`, e sem esses campos ocultos filtrar esconderia a tabela. O blog não muda. O item de menu continua destacado: `menuPathKey` descarta a query (exceto `layout=list`).

## Alias automático de artigos, categorias e tags (0.17.38)

- **Regra geral:** nos três domínios que têm alias (artigos, categorias e tags), o campo deixa de ser obrigatório no painel. **Alias preenchido** → gravado exatamente como veio (só aparado), sem nenhuma outra transformação, e nunca é reescrito. **Alias vazio** (ausente na criação, `''` ou só espaços) → antes de gravar, o serviço (`admin-service.js`) gera um slug único e a gravação segue normalmente. `authorAlias` (apelido do autor) e `scopeCategoryAlias` (referência de rota) **não** são alias do objeto e não mudam.
- **Geração (`aliasSlug`, estilo `stringURLSafe` do Joomla):** NFD remove os acentos, minúsculas, toda sequência fora de `[a-z0-9]` vira um único `-`, sem `-` nas pontas. Se não sobrar nada (título só com símbolos), o alias é a data e hora local `AAAA-MM-DD-HH-mm-ss` do momento da gravação. O título de partida é o que **vai ser gravado**: `title` em artigo e categoria, `name` na tag; na edição, o enviado ou, sem ele, o já gravado.
- **Unicidade:** a comparação não diferencia maiúsculas e vale contra TODOS os registros do domínio, inclusive os da lixeira; na edição, o próprio registro fica de fora. Em colisão, o alias gerado ganha sufixo `-2`, `-3`… até ficar livre ("Operações em Poços" com `operacoes-em-pocos` e `operacoes-em-pocos-2` existentes sai `operacoes-em-pocos-3`).
- **Alias preenchido duplicado:** recusa com `ValidationError('Já existe um artigo com o alias "<valor>". Informe outro ou deixe o campo vazio para gerá-lo automaticamente.')` — "uma categoria" e "uma tag" nos demais domínios — ANTES de qualquer escrita no repositório; na edição, o próprio registro não conta como duplicado. A duplicidade é case-insensitive (`Operacoes-Em-Pocos` existente bloqueia `operacoes-em-pocos`).
- **Resolução antecipada:** o alias é resolvido antes do `normalizeArticleInput`/`normalizeCategoryInput`/`normalizeTagInput` e antes do `beforeSave` dos plugins — os plugins vêem o alias final. Edição sem a chave `alias` no input (patch parcial, lote, mover etc.) não muda o alias e não roda nenhuma validação de duplicidade; "Duplicar" e os lotes seguem como antes (o `nextCopyNames` de "Duplicar" continua gerando `x-2`).
- **Painel:** em `ARTICLE_FIELDS` e `CATEGORY_FIELDS` o alias perde `required` (o rótulo perde o `*` e o navegador não bloqueia o envio) e os rótulos passam a ser `Alias (vazio = gerado a partir do título)`; na tag, `Alias (vazio = gerado a partir do nome)`. Depois de gravar, o formulário reaberto da mesma linha mostra o alias gerado (o `renderRoute` relê o registro pelo `get`, sem ajuste extra).

## Lista de artigos e filtro da categoria pelo item de menu (0.17.39)

- **Modelo.** Um único tipo de item de menu **"Categoria"** (`{ key: 'category', label: 'Categoria', target: 'category' }`) no lugar de "Categoria — blog" e "Categoria — lista". A **"Lista de artigos"** (`articleList`) escolhe o formato da lista — opções `Blog` e `Tabela` (`ARTICLE_LIST_KEYS = ['blog', 'table']`), com vazio = **Nenhum** (rótulo "Nenhum (padrão)") — e o **"Campo de filtro"** (`filterField`) é **independente da lista**: `Mostrar` (`FILTER_FIELD_KEYS = ['show']`) exibe o formulário "Filtrar por título", que filtra os títulos do blog OU da tabela; `Ocultar (padrão)` não exibe nada e não filtra. `articleList` e `filterField` são gravados **somente dentro do `path`**, nunca como campo do registro. `toMenuFormValues`/`prepareMenuFormValues` usam `menuType: 'category'`; a validação recusa `articleList` fora de `''`/`blog`/`table` (`ValidationError('Lista de artigos inválida.')`) e `filterField` fora de `''`/`show` (`ValidationError('Campo de filtro inválido.')`).
- **Caminho canônico (`buildMenuPath`)**, sempre nessa ordem e **sem `layout`**: `/category/<seg>[?orderBy=<key>][&articleList=blog|table][&filterField=show]` — ex.: `/category/x`, `/category/x?articleList=blog`, `/category/x?orderBy=title-asc&articleList=table&filterField=show`, `/category/x?filterField=show`. Os demais tipos ignoram as chaves. `parseMenuPath` reconhece a forma canônica nova **somente quando o caminho é exatamente o que `buildMenuPath` geraria**.
- **Formas legadas EXATAS** continuam lidas como `category` (ao salvar saem canônicas): 0.17.37 — `/category/x?layout=list[&orderBy=k][&articleList=show][&filterField=show]`, com `articleList=show` vindo `table` e sem ele `''`; 0.17.36 — `/category/x?layout=list[&orderBy=k]&filterField=hide` vira `articleList ''` e `filterField ''`. `/category/x` e `/category/x?orderBy=k` são a forma canônica nova, com Nenhum. **Não há leitura legada de blog**: qualquer outra forma (ex.: `articleList=show` sem `layout=list`, `articleList=x`, chaves repetidas, ordem trocada) é `{ type: 'custom' }`, preservada byte a byte.
- **Regra "segue o item de menu" (site público).** A página da categoria **segue sempre o item de menu daquela categoria**, com ou sem parâmetros no endereço — cobre os links internos sem parâmetro (subcategorias, cartões `#/category/<alias>`, migalhas, link "Categoria" do artigo) e os endereços digitados. Entre os itens **publicados** cujo `parseMenuPath` é `category` com o mesmo alias (decodificado, sem diferenciar maiúsculas), vale o que tem `path` igual ao caminho atual (`menuPathKey`: em `/category/...` só a base, sem a query); se nenhum tiver, o **primeiro por `ordering` e depois `id`**. Desse item saem `articleList` (`''`/`blog`/`table`), `filterField` (`''`/`show`) e `articleOrder`. Categoria sem item de menu fica em **Nenhum, sem filtro** (e sem ordem própria). `resolveActiveMenuItemId` não muda; `menuPathKey` passa a descartar TODA a query em `/category/...` (não apenas `layout=list`).
- **A URL não configura nada:** `layout`, `articleList`, `filterField` e `orderBy` vindos do endereço não têm efeito de configuração. Os parâmetros de **execução** continuam: `page`, `pageSize`, `sort`, `dir` (clique na coluna) e `filter` (o texto, usado apenas com o filtro ativo). **Ordem padrão:** sem `sort`/`dir`/`orderBy` na URL vale o `articleOrder` do item de menu; com eles, vale a URL. **Lista:** `blog` renderiza o blog, `table` a tabela, `''` não renderiza lista, paginação nem mensagem de vazio — título, descrição e subcategorias continuam sempre. **Filtro:** com `filterField === 'show'` sai o formulário (rótulo "Filtrar por título") depois das subcategorias e antes da lista, em qualquer formato, inclusive Nenhum; com o filtro oculto não há formulário e o `filter` da URL é ignorado (não filtra e não vai para os links).
- **Formulário e links.** O formulário não leva mais campos ocultos de configuração (`layout`, `articleList`, `filterField`): o envio pelo handler de `form[data-mj-route]` gera `#/category/x?filter=...` e a página continua seguindo o item de menu. Links de paginação e ordenação levam **só** `page`, `pageSize`, `sort`, `dir` e `filter` (este apenas com o filtro ativo). Nenhum valor vindo da URL é refletido sem escape.

## Escolha de layout de view no item de menu (R-01)

Referência de uso: [Manual de layouts](MANUAL-LAYOUTS.md). Esta seção fixa o
contrato implementado de persistência e resolução de layouts R-01. O estado do
teste/revisão integrada está documentado em
`tmp/roadmap/validacao-final-temas/REVISAO.md` (178/0/0 no topo `fd73a1c`);
após o merge `6061e06`, foram executadas três suítes seletivas dos temas
(3/0/0), não uma nova suíte completa. A validação complementar visual isolada
dos cenários A/B/C/D/E e as fronteiras do harness estão descritas no
[Plano R-01](PLANO-R-01.md) e no manual; a conclusão do aceite não é inferida
como persistência nova nem como aceite independente em Fiori/produção.

- **Persistência (`menu-path.js`/`buildMenuPath`).** A escolha do layout da view persiste no `Path` canônico do item como `viewLayout=<nome>` — chave **distinta do legado `layout=list`**, que permanece incólume (legado nunca ganha nem perde `viewLayout`). Nome válido `^[a-z][a-z0-9-]{0,39}$`; vazio/ausente/inválido é omitido no build (nunca vira parâmetro). Tipos com view: `home`, `article`, `category`, `tag`, `tags`, `search`, `archive`. Em `category` fica **por último** na ordem canônica (`orderBy, articleList, filterField, viewLayout`); nos demais é a única query aceita. Links externos (`url`) e caminhos customizados **nunca** recebem `viewLayout` e continuam preservados byte a byte.
- **Leitura (`parseMenuPath`).** Reconhece a forma **exata** que `buildMenuPath` geraria (round-trip estrito); a escolha volta no campo `viewLayout` do objeto. Query duplicada, fora da ordem canônica, com nome inválido ou com chaves extras continua `{ type: 'custom' }`, preservada byte a byte — sem perda de dados.
- **Modelo do item e seletor do painel (implementados).** `toMenuFormValues` devolve o `viewLayout` atual (`''` para custom/url/legado); `prepareMenuFormValues` **sem** a chave no envio preserva a escolha do registro com o **mesmo tipo** (trocar de tipo não carrega o layout do alvo anterior), envio explícito tem precedência, `''` remove e inválido é recusado (`ValidationError('Layout da view inválido.')`). O seletor **Layout** do formulário lista "Padrão do template" + as alternativas do catálogo do template ativo filtradas pelo alvo da view do tipo escolhido; a escolha órfã (fora do catálogo) permanece como opção visível "(atual — fora do catálogo)", nunca descartada; rótulos do catálogo são escapados, nunca HTML do pacote.
- **Site (resolução — `index.js` confirmado).** A escolha vem **exclusivamente** do item de menu correspondente publicado; `?viewLayout=` vindo da URL de navegação **não seleciona layout** (em nenhuma rota). Categoria usa a mesma resolução 0.17.39 acima (mesmo item que configura a página: publicados, mesmo alias, `samePath` pela base, desempate `ordering`/`id`); demais rotas usam o item ativo do site e **itens duplicados ambíguos não elegem**. Sem item correspondente vale o `default` do template e depois o desenho original.
- **Links derivados (decisão de 12/12/2026).** Paginação, ordenação, filtro, form (`data-mj-route`) e busca **não propagam `viewLayout`**. A seleção continua exclusivamente no item de menu correspondente, cujo `Path` canônico preserva `viewLayout`; a query de navegação, inclusive em links derivados, não escolhe layout. Por isso, o endereço derivado pode divergir do `Path` persistido, sem alterar o layout aplicado enquanto o item de menu correspondente estiver resolvido. Sem item correspondente, vale o padrão do template e depois o desenho original. A proposta anterior de propagar `viewLayout` nos links derivados foi recusada; ver [Manual de layouts](MANUAL-LAYOUTS.md).
- **Escolha por instância de módulo (`ModuleLayout` — aditivo aprovado em 11/12/2026).** A escolha vive na **coluna dedicada `ModuleLayout`** da lista `MiniJoomlaModuleInstances` (schema v3, mapeada em `row.moduleLayout`) — **nunca** em `settingsJson`: um parâmetro `moduleLayout` dentro das Configurações pertence à extensão, chega **integral** ao desenho e não é lido, exibido, interpretado nem removido pelo núcleo; pacotes que o declaram instalam/atualizam/revertem normalmente (a antiga recusa de colisão da proposta original foi **removida**). Nenhum registro existente é migrado. O site lê apenas a coluna: valor ausente/inválido/órfão recua no `default` do template e depois no desenho original; `''` volta ao padrão. No painel, o seletor **Layout** da instância é **fail-closed**: exige a prova explícita `moduleLayoutColumn: true` (readback estrito de InternalName `ModuleLayout`, tipo `Text`, `Required=false`, sem índice nem valor padrão, confirmado pela montagem — a presença da propriedade em uma linha lida **não** prova tipo/Required); a opção é um **boolean** em admin-service e repositórios (`true` apresenta a prova; `false`/omissão é o mesmo estado fail-closed). Sem a prova, o seletor fica desabilitado e o envio **não** transporta o campo, sem afetar as demais edições; sites 0.21.0 sem a coluna continuam com o desenho original e a escolha simplesmente não persiste. A coluna é provisionada de forma **aditiva e idempotente** pelo deploy, inclusive com `--skip-provision` (readback estrito e recusa de ativação sem evidência compatível).

## Comportamento de módulo no navegador: `bind` (0.18.0)

- **Contrato do módulo.** O `module.js` pode exportar, além de `render(context)`, o campo opcional `bind(root, context)` para comportamento no navegador (eventos, busca de dados, timers). O registro valida: `bind` presente e que **não** seja função ⇒ `TypeError` no padrão do módulo inválido ("Módulo inválido: `<nome>`"). Módulo sem `bind` é aceito e segue apenas com HTML estático. O `bind` **não** executa scripts/HTML: ele recebe o documento já montado e localiza as próprias instâncias por `root.querySelectorAll('[data-mj-module="<chave>"]')`.
- **Quem chama e quando.** O **host** chama `registry.bind(chave, document.body, ctx)` **uma vez por chave de módulo efetivamente renderizada** naquela renderização, sempre **depois** de inserir o HTML no documento e **antes** de devolver o controle — nos três caminhos de renderização do site: página completa do site (`activeModuleKeys`), cabecalho de páginas híbridas (escopo `header`) e rodapé (`scope: 'footer'`, `footerModuleKeys`). O `bind` do template e o `bindMenuTree` do menu continuam chamados na ordem de hoje (template/menu primeiro, depois módulos). O módulo inativo, ausente da página, ou que não exporta `bind` ⇒ **função vazia** (nenhum erro); o host nunca deixa de chamar o `bind` de outro módulo em cascata.
- **Contexto (`ctx`).** `ctx = { webUrl, link, services, articleLink, sanitizeEditorHtml, icon, timezone, siteName }`. Nos escopos `full`, `header` e `footer`, o módulo recebe em `bind` o mesmo registro de serviços e a mesma função `link` que recebeu em `render`. O registro pertence à aplicação. O módulo deve localizar todas as suas instâncias na raiz e devolver uma função de limpeza que cubra todas elas. Apenas `render` recebe `articles`. Ambos recebem `webUrl` (URL relativa ao servidor do site SharePoint, `/` fora dele).
- **`categories`/`webUrl` no render.** O contexto de `render` de módulos **sempre** entrega `categories` em todos os três escopos (`full`, `header`, `footer`). **Com o módulo `articles-categories` na página** o comportamento é o anterior: a árvore achatada `flattenCategories(await content.categoriesTree())`, com `{ id, title, alias, parentId, description, count }` (uma contagem de artigos por categoria). **Sem o `articles-categories`** (padrão desde o ajuste de desempenho): lista plana barata a partir de UMA chamada de `listCategories` do adapter (`content.categoriesFlat()` — sem contagem por categoria), com `{ id, title, alias, parentId, description }` e **sem `count`**. Em ambos os casos a falha da consulta entrega `categories: []` sem derrubar a renderização. `webUrl` também passa ao `render`, com o valor do parâmetro `webUrl` de `createApplication`.
- **Limpeza.** O módulo **deve devolver** de `bind` uma função de limpeza (remover listeners, liberar timers, abortar `fetch` pendentes), de forma **síncrona** — `bind` async devolve Promise, que o host trata como retorno inválido (noop) e a limpeza se perde em silêncio. O host guarda a função e a executa **antes da próxima renderização** do mesmo caminho (próxima navegação, próxima troca de rota), incluída na mesma limpeza do template/menu (`cleanupShell`), também acionada em navegação interrompida e no `stop()`. Retorno que não é função ⇒ função vazia (limpeza ignorada). A limpeza de um módulo que lança erro é capturada (não derruba as demais).
- **Falhas isoladas.** `bind` que lança exceção ⇒ `console.warn` **genérico** (sem dados do módulo/contexto) e função vazia; **a página permanece renderizada** e os demais módulos continuam recebendo seu `bind`. O `bind` nunca derruba a navegação, o template, o menu ou outros módulos.

## Ícones no contrato de módulo (0.19.0)

- **`context.icon(name, { size, title }) → string`.** O host expõe o `renderIcon` da biblioteca interna (**Fluent UI System Icons**, regular, 24px, MIT — curadoria de ~195 ícones com rótulos pt-BR) no `moduleContext` de `render` **em todos os três escopos** (`full`, `header`, `footer`) e no `ctx` do `bind` (site completo, cabeçalho e rodapé híbridos). O `ctx` do `bind` continua **sem** `articles` (pesado, só no render); `icon` é barato e segue em ambos.
- **Saída.** `<svg viewBox="0 0 24 24" [width/height] fill="currentColor">`; com `title` vira `role="img"` + `<title>`, sem título é decorativo (`aria-hidden="true"`) e herda a cor do texto ao redor. Nome desconhecido/ausente ⇒ `''` — nunca lança, nunca renderiza placeholder. **Segurança:** só a escolha do nome vem do usuário (`settings.icon` de parâmetro `type="icon"` ou `attribs.icon` do artigo); paths/atributos/HTML nunca.
- **Contrato fixo.** Nome = string do conjunto curado (ex.: `"document"`); valor do artigo em `attribsJson.icon`; parâmetro de módulo `type="icon"` salva o nome (validado contra a biblioteca no save; **vazio permitido** = "sem ícone"); hosts antigos não expõem `context.icon` — módulos testam `typeof context.icon === 'function'` antes de usar (render opcional). Ver `docs/EXTENSOES.md`, seção "Ícones (0.19.0)", para o lado da extensão (XML, seletor do painel e `type="color"`).

## Posicionamento do módulo (0.20.0)

**Lado a lado (0.20.1, decisão do usuário em 11/12/2026).** Com largura em % e alinhamento Padrão ou
Esquerda, o invólucro fica em linha (`display:inline-block; vertical-align:top`): módulos vizinhos com largura
em % ficam lado a lado, como colunas, enquanto couberem (50% + 50%, 33% x3), e quebram para a linha seguinte
quando não couberem. As margens laterais entram na conta: a largura é `calc(N% - (esquerda + direita)px)`, então
50% com margem direita de 20 px ocupa exatamente meia posição. Centralizado e Direita continuam em bloco, sozinhos
na linha. Sem largura, nada muda.

Parâmetros avançados de instância de módulo que posicionam o módulo dentro da
posição do template. Valem para **todos** os módulos — nativos, CAMAP-V3 e
extensões XML/JSON — porque são lidos do `settingsJson` avançado comum, e nos
**três escopos** (`full`, `header`, `footer` das páginas híbridas).

- **Parâmetros (`MODULE_ADVANCED_PARAMS`).** `moduleMarginTop`,
  `moduleMarginRight`, `moduleMarginBottom`, `moduleMarginLeft` (number, px,
  0–400, vazio = sem margem extra), `moduleAlign` (list: vazio "Padrão",
  `left` "Esquerda", `center` "Centralizado", `right` "Direita") e
  `moduleWidth` (number, %, 10–100, vazio = largura natural). Os campos de
  margem usam o prefixo `module` justamente para NÃO colidir com parâmetros
  próprios de extensões (ex.: `marginTop` da Missão/feature-band, que
  continuam funcionando e continuam sendo só delas); o invólucro do host lê
  apenas os nomes `module*`. O painel os exibe na aba **Avançado** do
  formulário de módulo, em pt-BR ("Margem superior (px)", "Alinhamento na
  posição", "Largura na posição (%)"), lidos e gravados como os avançados
  existentes (`moduleClass`/`headerTag`/`headerClass`). Os campos numéricos
  não declaram `default`: vazio é ausência (o save do painel persiste `null`
  para número vazio, como o `''` do `headerClass`); o XML gerado dos módulos
  nativos omite `default` nesses campos.
- **Sem estilo inline ⇒ HTML idêntico.** Com os sete campos vazios (ou só com
  nulos/Padrão), nenhuma marca nova é emitida — o HTML é byte a byte o das
  versões anteriores. Com qualquer valor preenchido, o invólucro
  `<div class="mj-module-box" style="…">` envolve o chrome completo do
  módulo naquela instância: o `<div class="module …">` do `moduleClass`,
  quando presente, e o título/header — o header fica DENTRO do invólucro.
- **Regra de soma (documentada e testada).** `width:N%` sempre acompanha
  `max-width:100%` e `box-sizing:border-box`. Margens superior/inferior em px
  sempre aplicam. Alinhamento por margem lateral `auto`: **centralizado** =
  `margin-left:auto;margin-right:auto` e **ignora** margens laterais em px;
  **direita** = `margin-left:auto` e mantém a margem direita em px;
  **esquerda/Padrão** mantém as margens laterais em px informadas. Ex.: 90% +
  centralizado ⇒ 5% sobrando de cada lado.
- **Segurança.** O `style` é string gerada por `moduleBoxStyle()`
  (dynamic-modules.js): só números validados (0–400 px, 10–100 %) e a
  enumeração fechada de alinhamento entram nele — nunca texto livre do painel.
  O save do painel rejeita número não numérico, fora da faixa e alinhamento
  fora da lista (`ValidationError`); o runtime tolera dados legados inválidos
  ignorando o valor (o módulo renderiza sem posicionamento, sem quebrar a
  página). Strings numéricas legadas ("40") continuam aceitas no runtime.
- **Leitura e aplicação.** `chromeAndSettings()` extrai as seis chaves junto
  com os avançados existentes e as remove de `settings` do tipo; o entry ganha
  `moduleBoxStyle` (a chave só existe quando há posicionamento).
  `registry.renderPosition()` aplica o invólucro. O `root` do `bind` continua
  sendo o elemento raiz do documento escopo (o `body`), como no contrato
  0.18.0 — o invólucro não remove a raiz `data-mj-module` do módulo, que
  continua localizável por `querySelectorAll`.
- **Templates.** O estilo é inline, vence o CSS do template; nenhum template
  embutido usa `!important` nas margens/largura de `.module`. Um template com
  regras de filho direto (`.position > .modulo-x`) deixa de casar quando um
  invólucro é inserido — o posicionamento é opt-in por instância; sem ele,
  nada muda.

## Linha de colunas e posições dinâmicas (0.21.0)

Plano, decisões do usuário e justificativas: `docs/PLANO-LINHA-DE-COLUNAS.md`. Manual do painel:
`docs/MANUAL-LINHA-DE-COLUNAS.md`. Contrato de código: `src/libraries/minijoomla/modules/layout-row.js` (funções puras,
usadas pelo site e pelo painel).

- **Tipo nativo `layout-row` ("Linha de colunas").** Parâmetros:
  - `columns` (number, 2 a 4, padrão 3);
  - `column1`..`column4` (text; valem só os N primeiros);
  - `gap` (number, px, 0 a 80, padrão 24).

  As opções avançadas comuns (margens, alinhamento, largura em %, classe) valem para a linha inteira. A linha nunca
  desenha título.
- **Nome de coluna.**
  - Formato: `^[a-z][a-z0-9-]{1,39}$`.
  - Não pode ser `sidebar`, `content`, `component`, `constructor`, `prototype` nem posição de template registrado.
  - É único no site entre todas as linhas, em qualquer estado.
  - O painel valida no salvar (`layoutRowSettingsProblems`) e responde com mensagem em português.
- **Coluna ativa numa página.** É um nome válido de uma linha que:
  - está publicada e atribuída à página (as mesmas regras de qualquer módulo);
  - está numa posição conhecida do template;
  - não está dentro de outra coluna;
  - tem nome que não colide com posição conhecida.

  Se duas linhas trouxerem o mesmo nome (só por gravação externa), a coluna fica com a primeira por `ordering` e
  depois `id`.
- **Posições dinâmicas no site** (`resolveModuleEntries`):
  - cada coluna ativa vira uma posição da página;
  - um módulo cuja posição é coluna de alguma linha existente, mas não ativa na página, **não aparece**;
  - outras posições desconhecidas mantêm o comportamento anterior e caem na `sidebar`;
  - a linha publicada numa coluna é ignorada, por proteção contra recursão.
- **Desenho em duas passadas** (`index.js`):
  1. as colunas ativas são desenhadas primeiro, em `renderedModules[nome]`, pelo mesmo laço dos demais módulos. Por
     isso o CSS de extensão (`externalStyles.apply`) e o `bind` valem para módulos publicados só em colunas, sem nenhuma
     mudança nos módulos;
  2. a linha recebe `context.layoutRowCells` (`{ nome: html }`) e `context.layoutRowColumns` (`[nome|null]`) e monta
     a grade.
- **HTML emitido**, sem espaços entre as tags:
  `<div class="mj-layout-row" data-mj-layout-row style="display:grid;grid-template-columns:repeat(N,minmax(0,1fr));column-gap:Gpx">`
  seguido de uma célula `<div class="mj-layout-row__cell" data-mj-cell="nome">…</div>` por coluna.
  - **Coluna vazia mantém o espaço** (decisão do usuário): a célula é emitida mesmo sem conteúdo.
  - A célula sem dono, com nome inválido ou de outra linha, sai como `<div class="mj-layout-row__cell"></div>`.
  - O estilo é inline e gerado só a partir de números validados. Nenhum template precisa de CSS novo, e
    `minmax(0,1fr)` impede a grade de passar da largura da posição.
- **Escopos híbridos.** Sem `layoutRowCells`, a linha devolve `''`. Nos escopos `header`/`footer` de `NossoTime.aspx`
  e `SPFX.aspx`, ela não desenha nada (limite desta versão).
- **`{loadposition nome}`.** Uma coluna ativa é uma posição como as outras: o plugin a mostra no artigo.
- **Painel.**
  - O seletor de posição lista as colunas das linhas fora da lixeira, no grupo "Linhas de colunas", com rótulo
    `Linha "Título" — coluna i de N (nome)`.
  - `validatePosition` e o lote "Mover" aceitam essas colunas, salvo para uma linha.
  - Bloqueios contra órfãos:
    - lixeira e exclusão de linha com módulos nas colunas;
    - renomear ou remover coluna com módulos.
  - Despublicar é permitido: a lista mostra "Coluna sem linha publicada".
  - Duplicar uma linha gera nomes com sufixo `-2`, `-3`….
  - **Leitura tolerante:** uma linha com `settingsJson` corrompido, o que só acontece por gravação externa, não
    publica colunas. Ela não derruba o catálogo de posições, a lista, o formulário, a pré-visualização nem a gravação
    em colunas de outras linhas (`layoutRowColumnsFromJson`), igual ao site. A gravação da própria linha continua
    estrita.
  - **Custo conhecido:** cada módulo movido em lote para uma coluna faz uma listagem das instâncias. É proporcional
    ao tamanho da lista e aceito nesta versão.
- **Rollback para a 0.20.1.** A 0.20.1 não conhece `layout-row`. Nela, os módulos das colunas cairiam na `sidebar`.
  Antes de voltar, despublique as linhas e os módulos das colunas, ou mova-os.

## Grupo "Botões" e menu como módulo (0.22.0)

Padrão para todas as equipes: `docs/PADRAO-MODULOS.md`. Plano, decisões do usuário e aceite:
`docs/PLANO-PADRONIZACAO-MODULOS.md`.

- **Grupo "Botões" na aba Avançado.** Os 11 parâmetros ficam no fim de `MODULE_ADVANCED_PARAMS`, sem `default`:
  - `moduleButtonBackground`, `moduleButtonText`, `moduleButtonHoverBackground`, `moduleButtonHoverText`,
    `moduleButtonActiveBackground`, `moduleButtonActiveText` e `moduleButtonBorderColor` (cor);
  - `moduleButtonRadius` (0 a 40 px) e `moduleButtonFontSize` (10 a 32 px);
  - `moduleButtonFontWeight` (`normal`/`bold`) e `moduleButtonTextTransform` (`none`/`uppercase`).

  `chromeAndSettings()` tira essas chaves de `settings` do tipo, e `moduleBoxStyle()` as emite no `style` de
  `div.mj-module-box`, depois das margens e da largura, como `--mj-button-bg`, `--mj-button-color`,
  `--mj-button-hover-bg`, `--mj-button-hover-color`, `--mj-button-active-bg`, `--mj-button-active-color`,
  `--mj-button-border-color`, `--mj-button-radius`, `--mj-button-font-size`, `--mj-button-font-weight` (`400`/`700`)
  e `--mj-button-text-transform`.
- **Validação.** As cores passam por `isCssColor()` (`declared-params.js`): `#rgb`, `#rrggbb`, ou `rgb()`/`rgba()`
  com canais de 0 a 255 e alfa de 0 a 1. É a mesma função no salvar do painel e na emissão. Valor inválido gravado
  por fora é ignorado. Sem nenhuma opção, o HTML é idêntico ao da 0.21.0.
- **Consumo.** Todo CSS de botão lê `var(--mj-button-…, <valor anterior>)`; módulo nunca declara variável. A regra
  genérica de botão e as do menu no template CAMAP-V3 (0.20.60) também leem.
- **Menu como módulo.** `menu` é um tipo nativo selecionável, com os parâmetros do `mod_menu`: nível inicial, nível
  final e mostrar todos os filhos.
  - A instância desenha o mesmo HTML do menu embutido em cada escopo (full: `router.link`; header das híbridas e
    "só cabeçalho": `routeLink`).
  - Se pelo menos uma instância de `menu` for desenhada na página, o shell não passa o menu embutido ao template.
    Sem instância, nada muda.
  - Em produção, a instância "Menu principal" (id 40) fica em `menu-principal`, em todas as páginas.
  - **Rollback:** desativar essa instância **antes** de voltar o núcleo para a 0.21.0.
- **Breadcrumbs como módulo (0.24.0).** `breadcrumbs` é um tipo nativo selecionável, com os parâmetros do
  `mod_breadcrumbs`: mostrar início, mostrar último item e separador. O contrato é o mesmo do menu:
  - **HTML:** a instância desenha a trilha da página atual, com o mesmo HTML do breadcrumbs embutido;
  - **escopo `full`:** recebe a mesma trilha que o shell passaria ao embutido;
  - **escopo `header`** (MSE só de cabeçalho): recebe a trilha do item de menu corrente, quando está numa posição de
    cabeçalho;
  - **substituição:** se pelo menos uma instância for desenhada, o shell não passa a trilha embutida ao template.
    Sem instância, nada muda, inclusive a omissão da trilha na home só com módulos;
  - **layouts (R-01):** `breadcrumbs` segue em `SHELL_MODULE_KEYS`, com o mesmo tratamento do menu;
  - **template CAMAP-V3:** os estilos da trilha são aplicados pela região `breadcrumbs` do template. Publique a
    instância nessa posição; numa posição comum, ela aparece sem o visual do CAMAP;
  - **rollback:** desativar as instâncias de `breadcrumbs` **antes** de voltar o núcleo para a 0.23.0.
- **Empacotador.** `prepare-xml-module-group.js` aceita `%` no fallback de `var()` só como unidade de número, como em
  `color-mix(in srgb, x 6%, y)`. `%` solto, `url()`, `@import`, comentários e escapes continuam recusados.

## Plugins: captura, registro e persistência

- `captureSaveOperation` captura handlers e parâmetros de `beforeSave` e `afterSave` antes da operação; lifecycle é serializado. Guarda síncrona é verificada antes de persistir; valor inválido ou Promise de guarda customizada é recusado. Observer recebe cópias e seu retorno não altera o snapshot; falha de observer/readback não mascara o resultado primário do save.
- `pluginManager` explicitamente injetado tem precedência, inclusive `null`. Abandonar a tela impede novos efeitos, não desfaz uma escrita iniciada. `MERGE 204/null` é resultado válido; readback não é snapshot atômico nem transação multi-sessão.
- Parâmetros consideram propriedades próprias; `undefined` aplica defaults, chaves desconhecidas (inclusive `__proto__`) são dados. Validar tanto `manifest.group` quanto `folder`; ausência/`null`/vazio pode usar fallback `content`, mas tipo inválido e whitespace não equivalem a ausência. Grupo normalizado segue `/^[a-z][a-z0-9_-]{0,39}$/`; consumidores pinados recusam nomes herdados como `constructor` e `toString`.
- Scan lê `manifestJson` UTF-8 original sem reserializar nem importar entrypoint; identidade vem do nome do arquivo. Entry inválida não é acionável. Nova gravação preserva campos desconhecidos, não promete preservar whitespace/bytes JSON. Registro nasce desabilitado, não cria instâncias nem executa backfill. Grupo de tipo de módulo e pasta de plugin são domínios distintos.
- Contador de módulos corresponde às instâncias salvas, incluindo não publicadas/lixeira; não é número de tipos/posições. Extensões registradas têm contador separado.

## Imagens e HTML de autoria

- Persistir HTML do autor exatamente; sanitização é da saída pública, não um rewrite silencioso do conteúdo salvo. Sanitização de estilo é restrita a imagem: `float` left/right/none, largura 0–4000px e margens 0–200px, no máximo duas casas decimais. Recusar porcentagens, `calc`, `var`, `!important`, eventos, URLs `data:`/`blob:`. Export `sanitizeImageMargins` mantém compatibilidade.
- Concluir `uploadImages` antes de salvar. Upload gera URL normal no destino autorizado; não liberar data URI para contornar falha do uploader. Não fazer backfill automático de artigos antigos.

## Persistência SharePoint e schemas

Infraestrutura fica em schemas/data-sources/repositórios/composição `createMiniJoomlaSharePointApp`; `createApplication` padrão usa fake. UI não deve conhecer REST, autenticação ou ETag.

| Domínio | Schema | Campos/restrições adicionais relevantes |
| --- | --- | --- |
| articles | 1 | Campos editoriais opcionais e janelas de publicação/destaque |
| categories, tags, menu | 1 | Identidades e relações dos respectivos contratos |
| extensions | 2 | `Ordering`, `Folder`, `ParamsJson`, `ManifestJson` |
| moduleInstances | 2 | `ShowTitle`, `PublishUp`, `PublishDown`, `Trashed`, `Assignment`, `AssignmentJson`, `Note` |
| siteConfig | 2 | `Offline`, `OfflineMessage`, SEO legado, `HomeView`, `HomeCategory`, `TemplateStylesJson`, `ComponentParamsJson` |
| templates | 1 | Styles, posições e entrypoint; envelope de metadados em [Templates](TEMPLATES.md) |

- Repositórios raw expõem `create`, `findById`, `findMany`, `update`, `delete`. Mapper recusa campos desconhecidos/`id`/required inválidos, mas não substitui validator de tipos, enums e relações. Patch parcial: omissão preserva, `null` limpa quando permitido.
- `siteConfig.get/save` lê/upserta a **primeira linha**, sem presumir id 1 nem impor unicidade. Não existe delete administrativo.
- Em schemas v2 sobre listas antigas, defaults omitidos podem funcionar sem coluna; novo valor não default exige coluna e falha 400 sem aplicar parcialmente o patch. SEO legado continua legível/raw; save administrativo preserva, mas recusa alteração desses campos. Isso não implementa SEO no host.
- `inspect`/`verify` são leitura. `apply` exige autorização efetiva já conferida, reinspeciona e cria somente ausentes; Choice usa `SP.FieldChoice`. Falha parcial guarda resultados para retomada; não há remoção/downgrade/rollback de schema.
- `verify().compatible` compara nomes e índices, não tipos reais, Required, Choice/defaults. `supported: false` em índices é limitação explícita. `apply` completo com itens skipped e verify false não prova compatibilidade integral.

## Recuperação sem destruir concorrência

- Antes de escrita, capturar privadamente ids, relações, valores e ETags; inventário de tipos/Choice/índices/ACL e ponteiro publicado do host. Coordenar escritores e delimitar efeito autorizado.
- Preferir restaurar consumer/ponteiro e manter colunas aditivas, ou retomar `apply` autorizado. Reverter somente campos efetivamente alterados, com ETag fresco; conflito de terceiros interrompe a reversão e requer conciliação. Exclusão/recriação de linha não restaura id, versões, auditoria e relações originais.
- Publicação/Publish não é promessa de operação atômica; preservar canvas e ETag frescos, artefatos imutáveis e rollback seletivo.

## Compatibilidade e lições aprendidas

- Um rebaseline histórico SPMIDDLE 0.2.9 regrediu o suporte JSON exigido pelo catálogo real; houve rollback para 0.2.7. A composição fake não detectou isso. A correção 0.2.10 restaurou JSON/`valueType`/`maxLength`/bounds/defaults profundos, recusando accessors/`toJSON`, e compatibilidade de URLs relativas/hash, textarea JSON e `step: any`. Ao adotar outra versão, validar o catálogo real e o conjunto vendorizado; não confiar apenas no bump de versão ou testes fake.
- Atribuição legada `All` pode virar `all`; rota sem alias de categoria pode virar `only` por rota. Rota + categoria em AND não equivale a tokens OR e não deve ser convertida automaticamente. Aplicar/restaurar conversão só no formulário até save com ETag, preservando campos desconhecidos/JSON bruto quando não transformados.
