# CONTRATO-COMPONENTES-EXTERNOS — especificação concreta (candidata a estável)

Date: 15/12/2026. Estado: **especificação fechada antes da implementação** (etapa 2
do [PLANO-COMPONENTES-EXTERNOS.md](PLANO-COMPONENTES-EXTERNOS.md)); o pacote neutro
valida cada trecho antes de o contrato ser considerado pronto (etapa 6). Base: HEAD
`285e3b3`, pacote 0.25.0. Consumidores: matriz
[../../TD/docs/CONTRATO-DOMINIOS-MINIJOOMLA.md](../../TD/docs/CONTRATO-DOMINIOS-MINIJOOMLA.md)
(fechada como matriz consumidora; os
domínios Explore/Videoteca/Fórum são extensões futuras externas e NÃO entram no
núcleo). Este documento descreve apenas o contrato **genérico** do host.

Limites fixos do contrato (invioláveis em qualquer revisão desta frente):

- Sem PHP, sem SQL, sem executar código na descoberta/registro. O pacote desta
  implementação é JS+assets publicado em raiz imutável aprovada. **Não existe
  upload/instalador de pacote no painel**: autor prepara e publica o pacote por
  ferramentas operacionais, registra/aprova a raiz e então usa a descoberta
  para registrar a extensão. A experiência “plug and play”, inclusive upload
  pelo painel, continua sendo objetivo futuro, não capacidade entregue.
- Sem sandbox: o código instalado é confiável; autorização de dados é do
  backend/host; **o componente não tem ACL própria**.
- Transporte nunca dentro da UI do componente: dados vêm de ports/adapters
  injetados ou de serviço fornecido pelo host (§5); o núcleo não provisiona dados
  de domínio do componente.
- Instalar um pacote NUNCA exige editar tabela/rota/menu do núcleo.

## 1. Identidade, persistência e schema (C1)

Persistência continua na lista `MiniJoomlaExtensions` (uma linha por extensão):

| Campo | Uso para `Type=Component` |
| --- | --- |
| `Title/Key/Type/EntryPointUrl/Enabled/Ordering/DiscoveredFrom` | idêntico a Module/Plugin |
| `Folder` | **vazio** (não é plugin; grupo não se aplica) |
| `ParamsJson` | **parâmetros de Component moram aqui** (decisão registrada com o coordenador; não competem com `siteConfig.ComponentParamsJson`, que segue exclusivo dos componentes nativos com opções no painel) |
| `ManifestJson` | envelope `{ version, description, author, params, provides?, requires?, routes?, admin?, miniJoomla }` |

- `Key`: até 100 chars, `^[a-zA-Z0-9][a-zA-Z0-9._-]*$` (regra existente);
  reserva adicional: um componente **não** pode usar `Key` de extensão já
  registrada (índice único já garante) nem `Key` iniciada por `com_` nativo
  (`com_content`, `com_tags`… via lista reservada `NATIVE_COMPONENT_KEYS`),
  nem igual a elemento nativo (§2.3).
- `identity`: `component:site::<element>`; o instalador já recusa identidade
  instalada com outra chave. `schemaVersion` de `MiniJoomlaExtensions` sobe
  2→**3** apenas pela inclusão de `'Component'` em `Type.choices` (aditivo).
- **Instalações já provisionadas não migram sozinhas** (achado C1 da auditoria):
  - `probeExtensionTypeColumn({transport, webUrl})` (novo, em
    `infrastructure/sharepoint-installation.js`, espelha `probeModuleLayoutColumn`
    — somente leitura, coleção por GUID, fail-closed): devolve
    `{reason:'list-missing'} | {reason:'field-missing'} |
    {reason:'incompatible', issues, field} | {reason:'compatible', evidence}`.
    Os valores esperados vêm **do schema declarado atual** (`MiniJoomlaExtensions`:
    `Type` Choice, `Required:true`, `Indexed=false`, `EnforceUniqueValues=false`,
    sem `DefaultValue`), comparados com o estado REAL lido do campo — nunca
    valores presumidos; qualquer divergência de forma/propriedade ausente é issue
    concreta (fail-closed), inclusive apontando exatamente quais choices estão
    no tenant (`evidence.choices` tanto no sucesso quanto na incompatibilidade).
    Uma lista legada com `['Module','Plugin']` é
    `incompatible:{issues:['choices']}` — evidência honesta do que existe lá.
  - Escrita **fail-closed**: `createMiniJoomlaSPMiddleRepositories(..., { extensionTypeColumn })`
    só permite `type:'Component'` em create/update quando a composição passou a
    prova (`true`); sem a prova, `ValidationError` explícita: *“Componente externo
    exige a opção Component na coluna Type (schemaVersion 3). Execute o
    provisionamento/deploy; nenhum dado foi alterado.”* Module/Plugin seguem
    gravando normalmente em qualquer schema.
  - Caminho aditivo operacional (`deploy-sharepoint.mjs`): prévia (o inspect
    reporta o estado real do campo antes de qualquer MERGE), MERGE de `Choices`
    **somente após confirmação explícita do operador (`--confirm-component-type`
    ou presença do fluxo de deploy aprovado)** preservando opções e linhas
    existentes (MERGE de `Choices` nunca remove valores em uso), e **readback
    estrito** ao final (`probeExtensionTypeColumn`) que interrompe o deploy sem
    evidência compatível e **sem tocar páginas antes do probe confirmar** (mesma
    forma do R-01). A migração é operacional e reversível no sentido de que nada
    além do campo `Type.choices` é alterado; linhas/dados não são tocados.
  - `inspectList`/fingerprint do instalador: uma lista legada 2-choices passa a
    reportar `Type:choices` (compatível:false) com a policy nova — recusa
    explícita e honesta; a migração é ação operacional (deploy), nunca silenciosa.
    O `fingerprint` do recibo muda com a policy — recibo é por operação, não
    comparado com recibo antigo entre sessões.

## 2. Manifestos

### 2.1 Perfil XML `joomla-xml-v1` (caminho recomendado; raiz imutável + inventário)

Convenção de pastas (a única aceita): `components/com_<elemento>/com_<elemento>.xml`,
`<elemento>` = `^[a-z][a-z0-9_]*$, 4..40`, prefixo exigido `com_`. O descobridor
varre a base `components` (opcional, como `templates`), sem importar nenhum JS.

```xml
<?xml version="1.0" encoding="utf-8"?>
<!-- Sem PHP/SQL: os elementos scriptfile/sql continuam recusados. -->
<extension type="component" method="upgrade" xmlns:mj="urn:minijoomla:runtime:1" mj:key="exemplo.demo">
  <name>Exemplo</name>
  <version>1.0.0</version>
  <description><![CDATA[...]]></description>
  <files><filename component="com_exemplo">index.js</filename></files>
  <media destination="com_exemplo" folder="media"><filename>css/estilo.css</filename></media>
  <mj:routes>
    <mj:route path="notas" view="lista" menu="true" />
    <mj:route path="nota/:id" view="detalhe" />
  </mj:routes>
  <mj:services>
    <mj:service id="exemplo.notas" api="1" />
  </mj:services>
  <mj:admin>
    <mj:page id="painel" title="Painel do Exemplo" />
  </mj:admin>
  <config><fields name="params"><fieldset name="basic">
    <field name="saudacao" type="text" label="Saudação" default="Olá" />
  </fieldset></fields></config>
</extension>
```

Regras validadas pelo parser (fonte única de verdade, sem import):

- `type="component"` (sem `client`); `key` = `mj:key` opcional (default `element`);
  `Title ≤200`, `description ≤1000`, `author ≤200`, `version ≤40` (limites atuais).
- Entrypoint obrigatório: exatamente UM `<filename component="com_<elemento>">`
  apontando para `.m?js` (mesma regra de module/plugin); caminhos dentro do prefixo
  `components/<elemento>/`; `media` vira `media/<destination>/…` e só `.css` vira
  estilo (idêntico aos demais perfis).
- `mj:routes`: 0–**10** rotas (ausente = 0). Cada rota tem **`path` (identificador
  declarado)** e `view` (nome da função de view), distintos por construção:
  `path`: 1–8 segmentos `^[a-z0-9-]{1,40}$` ou `:param`
  (`^[a-z][a-z0-9_]{0,39}$`), SEM barra inicial; `view`:
  `^[a-z][a-z0-9_-]{0,39}$`. O **path declarado é persistido literalmente** no
  `ManifestJson` e usado para gerar URLs e itens de menu — nunca inferido do nome
  da view (bijeção garantida mesmo quando `path != view`; o pacote neutro testa
  `path=notas, view=lista`). `menu="true"` apenas em rota **sem parâmetros**
  (`menu` em rota com `:param` é erro de manifesto). `path` duplicado (mesma
  extensão) e `view` duplicado são erro.
- `mj:services` 0–10 `{id, api}` — **declaração do que o pacote fornece**;
  `mj:requires` 0–10 `{service, api, required}` — dependência **externa**
  (auto-requerimento do próprio id fornecido é erro de manifesto: usar o próprio
  serviço é interno ao pacote e nunca uma dependência). Limite 10 cada; ids
  `^[a-z][a-z0-9._-]{1,99}$`; `api` inteiro 1–99. A resolução é **em duas
  fases**: o validador coleta TODOS os descritores (provides/requires de todos os
  registros) ANTES de permitir qualquer ativação; **ciclos obrigatórios entre
  registros distintos são detectados e recusados** na pré-ativação com mensagem
  nomeando o ciclo — nunca ficam “esperando missing acidental” no registry.
  Ciclos opcionais são aceitos e resolvidos por `resolve` com estado `missing`
  dos pares ainda não ativos (§5).
- `mj:admin`: 0–10 páginas `{id, title}`; `id` `^[a-z][a-z0-9_-]{0,39}$`, title
  ≤ 100. Página declarada sem admin-page exportada = o runtime informa erro
  honesto na página (§4), nunca quebra o painel.
- Descriptor produzido: `{ key, title, type:'Component', version, identity, element,
  entryPointUrl, styles, params, routes:[{path,view,menu,segments}[]],
  services:[{id,api}], requires:[{service,api,required}], adminPages:[{id,title}],
  requiredFiles, requiredFolders, manifestJson }` — `manifestJson` persiste
  rotas/admin/serviços/dependências como **dados** (o painel e o site leem sem
  importar o pacote).
- Inventário `MANIFEST-SHA256.json` (formato `minijoomla-joomla-package-v1`
  inalterado, mapas aditivos propios): um pacote de componente usa
  `componentKeys: { com_exemplo: <key> }` (+ `componentStyles` quando há CSS).
  NENHUMA chave nova é adicionada a inventários de Module/Plugin/Template
  (preparadores legados têm `shape()` exato). `verifyApproval` passa a usar
  `switch` explícito por tipo (fim do fallthrough C2; tipo desconhecido = erro).
  Limites de inventário continuam 500 arquivos / 10 MiB — documentados como
  limite do pacote; componentes com muitos assets precisam dividir revisões.

### 2.2 Manifesto JSON (descoberta legada `<key>.manifest.json` + colado no instalador)

`extension-manifest.js` (colado) e `extension-discovery-service.js` (legada)
aceitam `type:'Component'` com os MESMOS dados da §2.1 em forma JSON:

```json
{
  "type": "Component", "key": "exemplo.demo", "title": "Exemplo", "version": "1.0.0",
  "entryPointUrl": "/SiteAssets/.../components/com_exemplo/index.js",
  "element": "com_exemplo",
  "routes": [{ "path": "notas", "view": "lista", "menu": true }, { "path": "nota/:id", "view": "detalhe" }],
  "services": [{ "id": "exemplo.notas", "api": 1 }],
  "adminPages": [{ "id": "painel", "title": "Painel do Exemplo" }],
  "params": [{ "name": "saudacao", "type": "text", "label": "Saudação", "default": "Olá" }]
}
```

Validação idêntica à §2.1 (inclusive `element` eficaz, com `key` defaulting to
`element` quando ausente no JSON legado? **não**: no JSON a `key` é obrigatória
como hoje; `element` obrigatório para Component e validado `^com_…`). Descoberta
JSON NÃO valida integridade de arquivos (sem raiz imutável) — igual a
Module/Plugin legacy; registro segue explícito, desabilitado, e o runtime valida
exports antes de ativar rotas.

## 3. Rotas, views e menu (site)

- **Prefixo canônico fixo**: toda rota pública de componente vive sob `/c/<element>/`.
  `/c` é segmento reservado do núcleo (junto de `article`, `category`, …,
  `search`, `tags`, `home`, `admin`); nenhum pacote declara rotas fora da própria
  identidade — a limitação é estrutural: colisão com rota nativa é impossível e
  colisão entre componentes cai na unicidade de `element` (checada na instalação
  por `identity` + Key única). URL final: `#/c/com_exemplo/lista`,
  `#/c/com_exemplo/detalhe/123?ordem=desc` (deep link com query canônica do
  router; `:id` viram `params` decodificados da rota, query vira `location.params`).
- Precedência: rotas nativas primeiro (a tabela estática do `router` decide);
  componentes só encaixam quando nenhuma rota nativa casa — e nenhum pacote pode
  capturar `?video=`/`?forumTopic=` em páginas alheias (aliases legados são
  opt-in do site consumidor, nunca globais).
- Item de menu: novo tipo canônico `component` com bijeção pura em
  `buildMenuPath`/`parseMenuPath`: `path = /c/<element>/<pathDeclarado>` (apenas
  rotas sem `:param` marcadas `menu="true"`); o **path declarado é persistido
  literalmente** no item — nunca reconstruído a partir do nome da view (round-trip
  estrito mesmo com `path != view`). Caminhos `custom`/legados continuam
  preservados byte a byte (R-01). `requireActiveMenuItemId`/breadcrumb/atribuição
  de módulos por item seguem funcionando por caminho; menu de componente
  desabilitado/ausente simplesmente resolve 404 honesto (não quebra trails).
- Options do tipo de menu dependem dos componentes **habilitados** (a tela lê as
  rotas declaradas do `ManifestJson` — sem importar código); item órfão
  (componente desinstalado) permanece editável como `custom` preservado.
- View layout do template (R-01): componentes ficam FORA do sistema de layouts
  de view nesta entrega (documentado; a view desenha o próprio HTML dentro de
  `component`; posição estrutural semântica).

## 4. Runtime do componente (site) e Atum (admin)

Contrato de export do entrypoint (validado pelo host ANTES de ativar qualquer
rota/página; falha = capacidade desativada com aviso, shell intacto):

```js
export default {
  views: {                   // OBRIGATÓRIO quando o manifesto declara rotas
    lista: async (ctx) => '<section>…</section>',   // devolve string (função é
    detalhe: async (ctx) => html                     // opcionalmente async)
  },
  bind: (root, ctx) => () => { /* cleanup opcional do componente */ },
  adminPages: [              // Opcional: páginas declaradas no manifesto
    { id: 'painel', render: (ctx) => html, bind: (root, ctx) => cleanup }
  ],
  services: [                // Opcional: serviços fornecidos (§5)
    { id: 'exemplo.notas', api: 1, create: (ctx) => serviceInstance }
  ]
};
```

- `ctx` de view (site): `{ config, params (valores normalizados de ParamsJson),
  route: { path, view, params }, link, menus, services (registry handle §5),
  escapeHtml, icon, formatDate? }` — host injeta; o componente não recebe
  `documentRef`/DOM global.
- Ciclo por navegação: import único por revisão (cache do loader por
  `key+entryPointUrl`; upgrade/rollback trocam `entryPointUrl`, URL é imutável
  por revisão de pacote — achado C3 resolvido pela construção das raízes por
  versão); render aguardado dentro da navegação com guard `latestNavigation`
  (latest-wins: resultado de navegação obsoleta é descartado); `bind(root, ctx)`
  após o DOM, incluso no `cleanupShell` (limpeza na próxima navegação, stop e
  desabilitação). Handler que lança/devolve não-string ⇒ conteúdo vira estado de
  erro padrão no `#main-content` com aviso, resto do shell íntegro.
- Desabilitado/removido: a tabela de rotas é reconstruída a cada navegação
  (linhas `enabled:false` fora) ⇒ rota cai em 404 canônico; `bind`/estilos do
  componente caem junto. **Nenhuma edificação de tabela segue no núcleo por pacote.**
- Atum: página administrativa declarada = rota `#/components/externos/<element>/<pageId>`
  (namespace próprio, fora das rotas do núcleo), montada no shell do Atum com
  título/breadcrumb da declaração; o app importa o entrypoint **na primeira
  visita** ao caminho (erro isolado em card `role="alert"`, sem derrubar o
  painel); `bind` via contrato `{html, bind}` existente; página de componente
  desabilitado mostra aviso honesto e não monta código. Entradas na sidebar
  “Componentes externos” são geradas dos manifestos habilitados (dados puros,
  sem import).
- Configurar/habilitar/desabilitar = formulário de parâmetros + ações da tela
  “Extensões registradas” (dados do envelope; formulários/regras do domínio são
  DA EXTENSÃO — o host não recria domínios).

## 5. Serviços de domínio (registro do host)

`createServiceRegistry({ importModule, onError, ports, hostConfig })` —
**instância por aplicação/superfície** (sem global/singleton; duas aplicações
não compartilham instâncias de serviço). O site público injeta o mesmo registry
na view e nos módulos da própria aplicação; o Atum possui registry separado.
Ports podem ser adapters stateless compartilhados pelo host, nunca estado de
sessão global.

- Registro em **duas fases**: (1) *declare* — o host lê
  provides/requires de TODOS os registros Component (dados do `ManifestJson`,
  sem importar código) e valida o grafo; (2) *activate* — só então importa
  provedores e registra seus `services[]` por `{id, api, create}`. **Ciclos
  obrigatórios são detectados na fase 1 e recusam a ativação** com mensagem
  nomeando o ciclo; nenhum estado fica esperando `missing` por acidente.
- `create(ctx)` é **assíncrono** (`async create(ctx)` ou devolvendo promise);
  resolve sob demanda. `ctx` = `{ ports (injetados da composição/consumidor),
  config (portas/limites do host), params (valores do componente provedor),
  serviceId, api }`. `resolve(serviceId, { api })` é **síncrono** e devolve
  SEMPRE snapshot de estado congelado; quando há instância pendente, o estado é
  `pending` e o consumidor usa `whenReady(serviceId, { api })` (promise que
  resolve com `ok` ou um estado final explícito; não rejeita com estados de
  negócio) — a escolha explícita
  síncrono/assíncrono está testada nas duas direções.
- Falha em `create` = estado `failed` com mensagem **pública genérica** (“Não
  foi possível iniciar o serviço.”); o erro original (código/mensagem interna)
  vai apenas para o **callback de diagnóstico privado** `onError` do host — nunca
  para a UI, sem URL/IDs/segredos. O mesmo vale para falha de import do provedor:
  diagnóstico privado, estado público genérico.
- Estados de `resolve`:

  | status | condição |
  | --- | --- |
  | `ok` | instância resolvida (cache do host: uma por registry; descartada quando o provedor é desabilitado/troca de revisão/stop) |
  | `pending` | instância em criação assíncrona |
  | `disabled` | id COM registro de provedor, mas provedor desabilitado — **fallback é proibido** |
  | `incompatible` | `api` requerida não compatível (major divergente) |
  | `failed` | `create`/import do provedor falhou (mensagem pública genérica) |
  | `missing` | id sem NENHUM registro na composição (provedor não instalado) — em host novo é estado honesto, **sem fallback local** |

  `absent-host-api` **não** é estado do registry: é a condição percebida pelo
  consumidor quando o HOST não oferece a API de serviços (host antigo, sem
  `context.services`) — nunca inferida de um `resolve` no host novo. Em host
  novo, TODOS os estados não-`ok` (inclusive `missing` de provedor ainda não
  instalado) são finais para o consumidor: sem leitura de reposição.

- **Ports de composição (R1, revisão TD)**: o host aceita/injeta, na criação do
  serviço (`ctx.ports`), ports configuradas pela COMPOSIÇÃO — nunca concedidas
  pelo manifesto (a autoridade de aprovação é do host, por fonte de dados):
  `host-adapters/modern-script-editor/host.js` recebe `componentPorts` com
  adapters callable `lists`, `files`, `rest` e, opcionalmente, `identity`;
  `createHostComponentPorts` valida os métodos mínimos e não cria transporte.
  Essa injeção precisa vir do
  código de composição do host; `host-config.json` é dado serializável e não
  instala funções. Sem uma port configurada, a capacidade correspondente fica
  indisponível explicitamente. No bootstrap MSE instalado, o proprietário da
  composição pode definir `window.MINIJOOMLA_COMPONENT_PORTS_FACTORY` antes de
  carregar `host/loader.js`. A factory assíncrona recebe somente
  `{ surface: 'site' | 'admin', webUrl, libraryPath }` e devolve um registro
  parcial com funções confiáveis:

  ```js
  window.MINIJOOMLA_COMPONENT_PORTS_FACTORY = async ({ surface, webUrl, libraryPath }) => {
    const adapters = await createApprovedAdapters({ surface, webUrl, libraryPath });
    return { lists: adapters.lists, files: adapters.files, rest: adapters.rest };
  };
  ```

  `createApprovedAdapters` acima é a implementação da composição do host, não
  uma API/fallback fornecida pelo MiniJoomla. O bootstrap chama a factory por
  montagem; cada aplicação cria seu próprio registry, sem compartilhar
  instâncias de serviço. A factory e `CONFIG.componentPorts` são fronteiras de
  código confiável, não podem ser derivadas de ManifestJson. O hook legado
  `CONFIG.componentPorts` continua aceito e tem precedência em colisões; a
  factory só preenche ports não configuradas ali. Retorno inválido, colisão ou
  falha síncrona/assíncrona gera diagnóstico genérico e não impede o mount;
  em colisão prevalece a configuração legada, e uma factory inválida/falha
  não fornece suas capacidades. Sem factory, não há
  transporte de listas/arquivos/REST inferido. Se o factory não fornecer
  identidade, o MSE ainda expõe somente o Id numérico validado de
  `/_api/web/currentuser`; isso não é autorização nem ACL.
  - `ports.lists` — cliente de listas das fontes de domínio APROVADAS pelo
    host: `read(source, query, { signal })` → `{ items, complete }` (leitura
    parcial sinalizada), `create(source, item, { signal })` → `{ id, etag? }`,
    `update(source, id, patch, { etag, signal })` → `{ etag | null }` com
    `code:'concurrency-conflict'` em 412. `delete(source, id, { etag, signal })`
    é OPCIONAL e só existe quando a composição injeta um adapter callable;
    exige uma ETag forte específica (sem `W/`, vazia ou `*`), encaminha a ETag
    exata e o `signal`, e não repete nem lê de volta automaticamente. Um 412
    continua sendo `concurrency-conflict`; falha de transporte, 5xx ou resposta
    sem resultado confiável vira `code:'write-uncertain'` com mensagem pública
    segura. Após `write-uncertain`, o consumidor deve fazer uma leitura separada
    para reconciliar; isso não prova se a operação foi aplicada nem autoriza
    replay automático. Um 404 permanece `not-found`. A camada genérica não
    possui allowlist nem autorização própria: cabe ao adapter aprovado validar
    origem/lista e identidade no backend. Fontes fora da allowlist são
    recusadas pelo adapter, não pelo manifesto.
  - `ports.files` — upload autorizado (p. ex. ForumMidia): `upload(folder,
    name, bytes, { signal, maxSize? })` → recibo `{ url, etag? }`; limites e
    cancelamento `signal` são HIDRADOS na medida do transporte real; **não se
    promete delete/cancel pós-envio nem atomicidade upload↔registro** (falha
    parcial entre upload e gravação de registro retorna estado `partial` com o
    recibo do que gravou e sem recriar o já gravado).
  - `ports.rest` — request REST cru autorizado pela composição (p. ex. POST
    SendEmail via adapter do consumidor); disponibilidade e autoridade vêm do
    host — o núcleo NÃO declara que o SPMIDDLE browser já possua port de
    upload/correio/whoAmI; ausência de port é capacidade indisponível honesta
    no estado do serviço (o host não fabrica fallback).
  - `ports.identity.getCurrentUser()` — opcional; retorna `{ id }` com um
    identificador numérico opaco validado pelo host, ou `null` quando o adapter
    configurado não identifica o usuário. O host MSE deriva a identidade de
    `/_api/web/currentuser` e expõe somente o `Id` numérico; resposta sem Id
    válido/falha de leitura deixa `ports.identity` ausente. Falha de um adapter
    de identidade configurado vira `identity-unavailable`. Isso é identidade,
    não prova de autorização nem papel de moderador. Toda permissão de
    exclusão/moderação continua pertencendo à validação do backend;
    identidade/ACL não é inferida de parâmetro de pacote ou campo de formulário.
    Sem port, a propriedade `identity` fica ausente.

  O SPMIDDLE existente oferece primitivos de DELETE condicional para itens com
  ETag, mas a composição genérica não os conecta automaticamente a uma fonte
  de domínio ou allowlist. O port acima é somente a fronteira de DI: a
  composição que a fornecer deve ligar um adapter real, preservar os erros e
  garantir que o backend valide identidade/permissão; o wrapper não demonstra
  nem substitui essa garantia. Também não há exclusão de arquivo, undo ou
  cancelamento de upload implícitos nessa API.

- Serviços **não importam o componente inteiro desabilitado**: só provedores
  habilitados entram na fase 2; uma mudança de catálogo/params/revisão invalida
  e descarta a instância quando o registry recebe a nova declaração. No site,
  isso ocorre na navegação seguinte; no Atum, na próxima renderização de rota.
- Dependências: `requires` com `required:true` bloqueiam HABILITAÇÃO (update
  `enabled:true`) com mensagem nomeando o serviço ausente/versão; **atualizar/
  desabilitar/remover um provedor avalia os dependentes ativos** — um upgrade que
  muda `api` de serviço exigido por dependente ativo é RECUSADO com os
  dependentes nomeados (nunca invalida silenciosamente); desabilitar provedor
  com dependente obrigatório ativo também é recusado com os nomes. Opcionais são
  aceitas e expõem estado por `resolve`.
- Compartilhamento real: componente e resumo da MESMA aplicação pública recebem
  a mesma instância pelo id; `render` e `bind` de módulos recebem o mesmo
  `services` registry e a mesma função `link` por navegação, incluindo as
  posições estruturais como `topbar`, `sidebar` e `footer`. O host chama
  `bind` uma vez por chave de módulo a cada renderização. A função de limpeza
  devolvida pelo módulo deve atender a todas as suas instâncias. A view do
  componente pode receber outra função `link` com roteamento equivalente.
  As instâncias de
  cada `createApplication` são isoladas entre raízes; Atum tem registry próprio
  e não compartilha objeto de serviço/sessão com a aplicação pública.
- O núcleo não cria transporte/ACL para correio, identidade ou dados de domínio.
  A composição padrão do MSE fornece `identity` quando o host retorna um ID
  válido. Ela não conecta `lists`, `files` ou `rest`. Para usar a exclusão,
  a aplicação precisa injetar um adaptador de lista para a fonte autorizada,
  exigir ETag específica e validar a permissão no backend. A identidade por
  si só não concede permissão. A integração com o tenant ainda requer validação.

## 6. Lifecycle: instalação → atualização → reversão → desinstalação

- Registro (XML): `discovery.verify` (fingerprint+inventário+hashes) →
  `installer.install` grava **habilitado:false**, comparações de Key/identidade
  e `assertAtomicKey` como hoje; NENHUM import na descoberta/registro (spy em
  teste). Descoberta JSON legada idem (sem inventário).
- Configuração: params tipados (`ParamsJson`) validador crente na validação
  existente de `normalizeParamDefinitions/Values`; `dropUnprovisionedDefaults`
  aplicado sem prejuízo.
- Habilitação: update com `enabled:true` **após** validar schema-probe (§1),
  required-deps (§5) e '/'compatibilidade de rotas com nativos já garantida
  pela construção `/c/`.
- Atualização (XML): `upgrade(id, candidate, {etag})` — `requireIdentity` (inclui manifest
  `miniJoomla`), `requireCompatibleParams` (contract equivalente aos módulos),
  snapshot `previousRevision` + recibo ETag idêntico. Componentes não têm
  instâncias de módulo; a revalidação pós-swap revalida os **params da própria
  linha** (como plugins). **204 sem ETag não é erro**: um MERGE 204 sem ETag pode
  ser SUCESSO confirmado por readback (releitura compara o gravado); 412 é
  conflito, distinto. Estado incerto (nem confirmação por ETag nem por readback)
  ⇒ reconciliação sem replay: o instalador nunca reenvia a troca às cegas; a
  reversão manual explícita permanece o desfecho documentado quando não há
  recibo verificável. Resumo/script dependente NÃO re-executa escrita de domínio
  em falha parcial (estado `error`, nunca retry).
- Rollback: idêntico ao de módulos (pacote previamente aprovado;
  `verifyRevision`).
- Desativação: rota/admin/bind/estilos caem na navegação seguinte; serviço vira
  `disabled`.
- Desinstalação (remoção do REGISTRO): avalia e BLOQUEIA com mensagem quando
  (a) outro registro habilitado tem `requires` obrigatório apontando para
  serviço que este componente `provides`; ou (b) há item de menu canônico
  `component` apontando `<element>` (conteúdo de menu é do administrador; ele
  decide remover/reassociar antes). Preserva sempre: arquivos das raízes,
  menus não-canônicos, e **todos os dados de domínio** (o núcleo nunca apaga
  listas/arquivos remotos).

## 7. Grupos de plugins (decisão divergente, ajuste separado)

Divergência manifesto(6) × manager(3) resolvida por **unificação nos 6 grupos
declarados** (`content`, `system`, `search`, `editors`, `user`, `extension`):
`plugins/manager.js` passa a aceitar os 6 como rótulo organizacional. **Sem
inventar hooks**: o conjunto de eventos reais do manager permanece exatamente o
existente e documentado no próprio arquivo — `onContentPrepare`,
`onContentAfterTitle`, `onContentBeforeDisplay`, `onContentAfterDisplay`,
`onContentBeforeSave`, `onContentAfterSave`, `onSearchPrepare`, `onAfterRoute`,
`onAppInit`, `onAppFinalize` — compartilhado por todos os grupos; nenhum nome
novo é criado por esta mudança. Nada muda para os três grupos atuais. O manifesto
pode declarar grupo que diverge do `group` do objeto exportado: vale o do
REGISTRO (persistido, como já ocorre com os três grupos), com o do export
reportado como aviso de diagnóstico. Testes: manager registra/ordena/lista
plugin `group:'editors'` (antes recusado) e o **pipeline real**
`prepareContent/collect/beforeSave/afterRoute` executa handlers de plugin do
grupo `extension`/`editors` da mesma forma que `content`; grupo desconhecido
continua recusado; divergência manifesto×export é testada ponta a ponta
(descoberta→registro→ativação). Documentado como “grupo é rótulo de
organização; eventos exclusivos de novos grupos exigem hooks reais futuros”.

## 8. Distribuição, preparadores e exemplos

- Novo `scripts/prepare-xml-component-package.js` (par de
  `prepare-xml-module-package`): gera pacote + inventário (`componentKeys`/
  `componentStyles`) + `host-config.json`; o `publish-xml-module-package.mjs`
  ganha variação para aceitar pacote de Component (validação `descriptor.type
  === 'Component'`), sem tocar o caminho de módulos.
- `stage-release`/`audit-distribution`/`release-check`: novos arquivos do
  runtime (`component-runtime.js`, `service-registry.js`) entram pela closure
  normal de imports; `installation-preflight` não muda (as composições cobrem).
- Pacote neutro de referência: `examples/component-demo/` (manifesto XML, view
  lista/detalhe, página admin, serviço em memória) + **resumo neutro** que
  consome o serviço pelo registry. O teste funcional monta `createApplication`
  e `createAdminApplication`, executa o bind administrativo e injeta ports fake;
  isso prova o contrato local, não autoriza nem certifica tenant real.

## 9. Estados/erros genéricos (valem para todas as operações de UI/serviço)

- 412/conflict: edição parcial preservada; **ETag atual só quando releitura
  verificada o fornecer** — nunca obrigatório na resposta; sem retry cego.
- `partial` (escrita multi-etapa): o que gravou NÃO é regravado; id/recibo
  preservado no resultado; `notification` (correio) é estado DISTINTO do partial
  de domínio; falha de correio não repete a escrita de conteúdo.
- 404 do backend continua mapeado para `no-access` por padrão (ocultação);
  distinção pública `not-found` somente quando o backend/host garantir que não
  vaza informação — decisão do adaptador de transporte, não do núcleo.
- Serviço/roteamento ausente: estados explícitos (§5); em host NOVO todo
  estado não-`ok` (inclusive `missing`) é final sem fallback; a detecção de
  host antigo é a AUSÊNCIA da API de serviços no contexto (`context.services`
  indefinido), nunca um valor inferido de `resolve`. Em host SEM registry
  (legado) o módulo decide o fallback local (delimitado ao legado, TD §9).

## 10. Jornada do administrador (nesta implementação)

A jornada guiada entregue por esta frente, sobre a infraestrutura existente:

1. O desenvolvedor/autor publica o pacote em uma raiz aprovada (SiteAssets) OU a
   descoberta JSON legada aponta o entryPointUrl publicado — sem executar nada.
2. Painel → “Descobrir extensões”: o componente aparece com tipo/rótulo correto;
   “Registrar” grava **desabilitado** (nenhum JS é importado nessa etapa).
3. Painel → “Extensões registradas”: formulário de parâmetros do componente
   (params tipados do manifesto); “Habilitar” valida schema-probe (§1) e
   dependências (§5) e ativa; erros são mensagens honestas com causa e sem ação
   destrutiva.
4. “Componentes externos” (sidebar Atum): páginas administrativas declaradas
   pelo pacote, montadas no shell do painel; “Opções de componentes” continua
   para os componentes nativos.
5. Menu: tipo “Componente externo” lista apenas rotas declaradas com
   `menu="true"` de componentes **habilitados**; o link gerado usa o path
   literal declarado.
6. A API de aplicação oferece atualização/reversão XML com ETag e verificação de
   pacote; **a tela Atum ainda não oferece ações de upgrade/rollback XML**. O
   operador pode configurar parâmetros, habilitar/desabilitar e administrar
   registros disponíveis. Remoção preserva arquivos e dados de domínio.

O objetivo de produto “plug and play” (inclusive entrada por upload no painel)
permanece registrado no diagnóstico e no plano; esta implementação não inclui
upload de pacote, instalação de código pelo Atum, nem UI de upgrade/rollback.

## 11. Aceite (resumo dos gates verificáveis)

1. Pacote neutro: descoberta → registrar desabilitado → configurar → habilitar →
   rota /c + deep link + item de menu **com path≠view (path=notas, view=lista)**
   → render/bind (service injetado) → admin Atum real → atualizar (nova revisão
   importa código novo; dependente ativo avaliado, upgrade com `api` divergente
   recusado) → rollback → desabilitar (404/estado) → desinstalar com dados
   preservados.
2. Sem regressões: 3 tipos existentes verdes (suítes existentes), menus
   `custom` byte a byte, `parseMenuPath` round-trip, host genérico e release
   checks.
3. Negativos: manifest/exports inválidos, auto-requerimento de serviço, ciclo
   obrigatório entre dois componentes (recusado na pré-ativação), colisão de
   rota/chave/elemento, serviço ausente/incompatível/desabilitado/falha (com
   mensagem pública genérica + diagnóstico privado), import com erro (shell
   íntegro), ETag conflitante, falha parcial sem replay, 204-sem-ETag confirmado
   por readback, schema legado (2-choices) recusa explícita + migração via
   deploy com prévia/confirmar/readback, grupos de plugin divergentes com
   pipeline real.
4. `npm run check`, `npm test` completo, `npm run test:exemplos-spfx`,
   `git diff --check`; logs em `tmp/`.

Nomes aqui são **candidatos a API estável** e só viram compromisso após os
testes reais do pacote neutro e a revisão coordenada (etapa 6/7 do plano) —
nenhum contrato é liberado antes disso.
