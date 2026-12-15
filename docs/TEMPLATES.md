# MINIJOOMLA — TEMPLATES

## Como ler: evidência local × produção

- **Local** = ensaio offline (Node/fixtures/preview), sem rede, sem publicação; não é “ambiente DEV”.
- **Produção** = tenant corporativo real. Quando citado “validado em produção”, é evidência histórica delimitada (não autorização para repetir operações).

---

<a id="visão-geral"></a>
## Visão geral

MINIJOOMLA suporta:

1. **Templates builtin** (`default`, `cassiopeia`, `corporativo`, `criativo`; ver [Temas integrados](#temas-integrados)): registrados por `import` estático (`BUILTINS`).
2. **Templates instalados** (externos): registrados por manifesto e carregados em runtime via `import()` dinâmico, com gates de URL/mesma-origem.

<a id="escopo-de-renderização-do-cabeçalho-e-do-rodapé"></a>
### Aposentadoria dos escopos parciais — 0.25

O MiniJoomla monta somente páginas completas. O núcleo recusa `scope` diferente
de `full` antes de ler dados ou substituir o DOM. O host MSE não lê mais
`data-minijoomla-scope`, `home-url` ou `active-route` para compor páginas
híbridas. Templates não precisam declarar `supportsHeader`, `headerPositions`,
`supportsFooter` ou `footerPositions`; essas propriedades não são consumidas.
Cabeçalho e rodapé continuam regiões da página completa, com módulos e
atribuições normais. O hook opcional R06 ocorre após render/bind bem-sucedidos
e permanece desativado por padrão no host.

O bloco abaixo registra o contrato histórico anterior à 0.25; não deve ser
usado para criar ou atualizar páginas com a distribuição atual.

#### Contrato histórico dos escopos parciais

O host MSE pode definir `data-minijoomla-scope="header"` ou `"footer"` na raiz
pública para compor apenas o cabeçalho ou apenas o rodapé, por exemplo em uma
página híbrida com web parts nativas entre eles. O escopo é passado ao contexto
`renderShell` como `scope: 'header'` ou `scope: 'footer'`; templates
compatíveis devem renderizar somente a faixa pedida, incluindo as posições que
declararem para ela, e omitir componente, conteúdo, hero, paginação e a outra
faixa. O runtime carrega apenas menu, configuração e, desde 0.17.33, também
instâncias de módulo/posições nos DOIS escopos — cabeçalho resolve as
`headerPositions` e rodapé as `footerPositions`, ambos com a mesma atribuição
por item de menu do site — sem ler o hash nem consultar conteúdo. Cassiopeia
implementa os dois contratos.

Templates instalados ainda sem suporte explícito (`supportsHeader !== true`)
recebem fallback genérico de cabeçalho: marca e somente posições de cabeçalho
declaradas em `headerPositions` (limitadas às posições do manifesto), ou
somente `mod_menu` se nenhuma posição for declarada. Para declarar suporte,
exporte `supportsHeader: true` e `headerPositions: ['topbar', 'menu', 'search']`
junto com `renderShell`. Os valores de `headerPositions` são posições do próprio
template, não um pedido para renderizar conteúdo arbitrário.

Para o rodapé, exporte `supportsFooter: true` e `footerPositions` (padrão
`['footer']`, limitado às posições do manifesto do template); o render de
rodapé recebe `scope: 'footer'`, `homeUrl`, `activeRoute`, `menus: ''`,
`breadcrumbs: ''`, `content: ''`, `modules` contendo **só** as posições de
rodapé e `componentVisible: false`. Templates sem `supportsFooter` recebem o
fallback `<footer class="minijoomla-footer" data-template-scope="footer">` com
o HTML das posições de rodapé. A atribuição de módulos usa a mesma resolução
por item de menu do site, com a rota de `data-minijoomla-active-route`; sem
rota, valem só os módulos atribuídos a todas as páginas.

Desde 0.17.33 o cabeçalho segue o mesmo princípio: o render de cabeçalho
recebe `modules` contendo **só** as posições `headerPositions` com os módulos
atribuídos à página corrente (rota de `data-minijoomla-active-route` e seu item
de menu; sem rota, somente os módulos de todas as páginas). O slot `search` só
renderiza quando um módulo está atribuído a ele — igual ao site interno; o CSS
de extensão é aplicado por chave da extensão renderizada, não por posição.

`homeUrl` é fornecido no contexto (dos dois escopos) somente após validação
server-relative e de contenção no web. Se válido, links internos do menu, marca,
formulário de busca e rodapé apontam para `homeUrl#/rota`; destinos externos
permanecem inalterados. Sem URL válida o runtime registra aviso e conserva links
hash locais. `activeRoute` é opcional e controla a marcação do menu
(`aria-current`/classes) sem roteamento; o contexto de render recebe `undefined`
quando ausente ou não-string. No escopo header, `activeRoute` também resolve o
novo campo `activeItem` — o nó mais profundo marcado como corrente, no formato
`{ title, path }`, ou `undefined` — e o HTML de `breadcrumbs`: o `mod_breadcrumbs`
com `Início` (rótulo padrão do MiniJoomla, rota `/`) seguido da trilha de
ancestais até o item corrente, links em `homeUrl#/rota` e o item atual como
texto com `aria-current="page"`. Nenhum dos dois escopos muda `document.title`.
Itens de menu do tipo "URL externa" têm `path` absoluto (`https://…`): a
comparação usa a string inteira, o item fica corrente e vira o `activeItem`.
O fallback de templates sem `supportsHeader` renderiza marca e `mod_menu` (ou
posições `headerPositions` declaradas, preenchendo apenas menu) e não renderiza
módulos atribuídos (topbar/search etc.); o escopo `full` (padrão) preserva a
composição existente.

### Página inicial somente com módulos (0.17.10)

Em **Configuração global → Página inicial**, desmarque **Exibir componente na
página inicial**. O padrão é marcado (**Sim**). A home deixa de executar/renderizar
o componente de conteúdo e seu breadcrumb automático “Início”: não aparecem o
nome/descrição do site desse componente, artigos, paginação nem “Nenhum artigo
encontrado.”. Artigos, categorias, busca e demais rotas continuam normais; avisos
reais de erro e manutenção não são ocultados.

Os módulos publicados mantêm posições e atribuições. Menus, marca, rodapé e um
módulo de breadcrumbs criado explicitamente são controles separados; a opção não
apaga `siteName`, `siteDescription`, artigos ou parâmetros existentes. Cassiopeia
remove a coluna central quando não há módulos/conteúdo central e mantém um único
landmark `main`, o alvo `main-content` e o link “Pular para o conteúdo”.

A preferência persiste em `ComponentParamsJson` como
`{"home":{"showComponent":false}}`, preservando os demais namespaces e campos,
sem coluna nova ou migração de lista. Salvar **Sim** grava uma preferência capaz de
prevalecer sobre um **Não** inline. Registros sem namespace `home` preservam o
valor inline ou o padrão Sim; JSON legado ilegível mantém os defaults públicos
seguros. Valores inválidos em um namespace `home` declarado são erros de
configuração, não decisões de ocultação automática.

O runtime fornece `componentVisible` ao `renderShell` (padrão `true`; `false`
somente na home modular normal). Templates instalados devem respeitar esse sinal
e manter a região principal acessível para oferecer a mesma remoção de espaço
residual. Os quatro builtins suportam esse contrato: `default` e `cassiopeia` usam o shell do Cassiopeia;
`corporativo` e `criativo` têm shells próprios derivados dele (ver [Temas integrados](#temas-integrados)).

---

<a id="contrato-de-template-instalado-mecanismo-genérico"></a>
## Contrato de template instalado (mecanismo genérico)

### 1) Manifesto (`<key>.manifest.json`)

Forma mínima:

```json
{
  "title": "Nome amigável",
  "version": "0.1.0",
  "entryPointUrl": "./index.js",
  "positions": ["footer", "minha-posicao-custom"],
  "styles": ["./css/template.css"],
  "paramDefinitions": []
}
```

Regras essenciais:

- `title`/`version`/`entryPointUrl` obrigatórios.
- **Gates administrativos e gates de runtime não são iguais**:
  - Admin: entrypoint relativo `.js`/`.mjs` (sem esquemas absolutos); CSS pode aceitar HTTPS.
  - Runtime: entrypoint **.js** e CSS **.css** restritos à **mesma origem/protocolo do host**, sem traversal/credenciais.
- `discoveredFrom` registra proveniência; **não rebaseia URLs**.
- Runtime resolve URLs contra `documentRef.baseURI` (ou `import.meta.url`), **não contra o manifesto**.

### 2) Posições: declaração aberta com forma bem-definida

- `STRUCTURAL_TEMPLATE_POSITIONS`: lista estrutural mínima (piso).
- `isWellFormedPositionName(value)`: valida forma (`/^[a-z][a-z0-9-]{1,40}$/`).

Regras:

- Posição aceita se estrutural **ou** bem-formada.
- Lista densa 1..100; remove duplicados; não executa getters/hooks.
- `component` é metadata do template, **nunca** posição atribuível a módulo.

Consequências:

- Dropdown de posição no admin = união de posições estruturais (menos `component`) com posições declaradas por templates registrados.
- Posição órfã preexistente: permanece na edição de título; nova criação/duplicação exige catálogo atual.
- Roteamento em runtime: template instalado ativo fornece `activeTemplatePositions` a `resolveModuleEntries(...)`; builtins seguem caminho legado.

### 3) Parâmetros de estilo declarados: persistência e compatibilidade

**Persistência e compatibilidade:**

- Schema físico ainda declara `ParamDefinitionsJson` (histórico); não alegar que nunca existiu.
- Persistência atual usa envelope em `Styles`: `minijoomla-template-metadata-v1` (`{ format, styles, paramDefinitions, ... }`).
- CSS/paths legados (sem envelope) continuam legíveis.
- Desde o R-01, o mesmo envelope carrega também o **catálogo declarativo de
  layouts** (`layouts: [{ target, name, label }]` — dados puros, o painel
  nunca executa o entrypoint para montá-lo). Pacote sem `layouts` é o caso
  normal legado: catálogo `[]`, índice vazio, desenho original intacto. O
  limite de 64 KiB vale para o envelope inteiro serializado e é **recusado,
  nunca truncado**. Como desenhar com esses layouts está em
  [Manual de layouts](MANUAL-LAYOUTS.md).

Limites e hardening:

- Envelope: **64 KiB**; lista de CSS: **50** itens.
- Tipos/limites vêm do catálogo declarado (`declared-params.js`, `PARAM_TYPES`).
- Descriptors são dados; **não são sandbox para Proxy**.

PATCH:

- PATCH altera somente o estilo editado; preserva chaves futuras, strings numéricas e metadata de outros estilos.

### 4) Resolução em runtime (`template-runtime.js`)

- Builtin: `BUILTINS[key]` (import estático).
- Instalado: gate de URL + `import()` dinâmico.

Contrato do pacote instalado:

- Exportar `renderShell` (preferido) ou `default` como função.
- Assinatura: `({ config, menus, breadcrumbs, content, modules, busy }) => HTML`.
- Pode exportar `bindShell(root)` para progressive enhancement, retornando cleanup opcional.

Layouts por alvo (R-01 — comportamento confirmado no site, manual completo em
[Manual de layouts](MANUAL-LAYOUTS.md)):

- Opcionalmente exportar `layouts` como objeto de dados
  (`{ '<alvo>': { '<nome>': função síncrona } }`); só propriedades próprias
  de dados são lidas (getters nunca invocados). Nome
  `^[a-z][a-z0-9-]{0,39}$`; máximo 50 alvos/50 layouts por alvo; duplicatas
  recusadas.
- Alvos de view: os oito listados no manual (`com_content.article`,
  `com_content.category`, `com_content.categories`, `com_content.featured`,
  `com_content.archive`, `com_tags.tag`, `com_tags.tags`,
  `com_finder.search`). Cada função recebe **exatamente os mesmos argumentos
  posicionais** da view original e devolve `string` síncrona; a
  responsabilidade de escape é do layout (mesmos helpers do núcleo).
- Elegibilidade **exige** o nome no catálogo declarativo do manifesto
  (`layouts: [{ target, name, label }]`, gravado no envelope `Styles`):
  função sem declaração correspondente não substitui nada; declaração sem
  função fica fora do índice com aviso genérico. Alvos `module:<chave>` só
  com a extensão **registrada no host** — o carregamento já cruza as chaves
  registradas (`registeredModuleKeys` do template-runtime) e o site
  reconstrói o índice por navegação em silêncio após registrar extensões
  instaladas (instâncias só entram no registro durante a atribuição);
  `module:menu`/`module:breadcrumbs` aceitam só `default`;
  `module:layout-row` é recusado (§2.2 do plano).
- Falha isolada por chamada: layout que lança ou devolve não-string usa o
  desenho original naquela renderização, com aviso genérico fixo, sem dados
  de conteúdo; sem candidato, a função original é devolvida por identidade.

### 5) Ensaio offline de template instalado (`scripts/serve-local.js --extra-root`)

- `--extra-root <prefixo>=<caminho>` monta raiz estática extra **apenas para ensaio offline**.
- Mesmas regras de containment/rejeição de traversal/symlink.
- **Não existe equivalente em produção**: em produção, arquivos do pacote precisam estar publicados no site.

### 6) Fluxo real de instalação (produção)

1. Publicar MINIJOOMLA (com builtins).
2. Publicar os arquivos do pacote do template no mesmo site.
3. Registrar manifesto no painel (`/installer` ou `/templates/discover`).
4. Selecionar template ativo e editar estilos.

### 7) Revisão oficial de um template já registrado

O registro inicial continua sendo feito por manifesto. Para uma release
posterior de um template externo já registrado, o caminho oficial é o
`template-revision-service` (não a descoberta novamente e não um PATCH raw
artesanal). A revisão publica primeiro uma pasta imutável/versionada e então
atualiza seletivamente o registro existente, preservando sua identidade e a
configuração do site.

Desde o R-01, catálogo de layouts do envelope `Styles` é atualizado no MESMO
commit do entrypoint: candidato sem declaração `layouts` **retém** o catálogo
atual (comportamento legado inalterado), lista (inclusive `[]`) o substitui,
e entradas inválidas/duplicadas/fora dos limites são recusadas na preparação —
o envelope nunca é truncado. Fora essas regras do catálogo, os gates abaixo
seguem como estavam; o cruzamento catálogo×funções é refeito no carregamento
(aviso genérico em inconsistência, desenho original no lugar).

Interface pública:

```js
createTemplateRevisionService({ admin, repositories, files, webUrl })
// -> { prepare, commit, rollback }
```

`prepare({ templateId, candidate, isCurrent })` é somente leitura e exige
`templateId` inteiro. O `candidate` contém obrigatoriamente
`{ baseUrl, manifestPath, inventoryPath, inventoryHash }`; o hash do inventário
é um pin externo ao próprio arquivo. O inventário não precisa conter hash de si
mesmo: não há autorreferência circular. O serviço captura o template e a
configuração do site, incluindo `expectedETag: { template, config }`, e lê
manifesto/inventário/assets por `files` sem importar ou executar o entrypoint.
A preparação só retorna `status: 'ready'` quando:

- a key é a mesma e `positions` e `paramDefinitions` são equivalentes exatos,
  inclusive ordem e campos futuros relevantes;
- entrypoint e styles apontam para a mesma origem/base do host e para a nova
  pasta versionada, sem traversal, credenciais ou esquemas indevidos;
- o manifesto, o entrypoint, cada style e todos os demais arquivos declarados
  estão representados no inventário; cada entrada comprova `path`, `bytes` e
  `sha256`, e o digest externo `inventoryHash` confere; o inventário não
  inclui a si próprio como entrada;
- o snapshot preserva o JSON wire bruto original de `Styles`, inclusive o
  formato legacy de lista CSS, o envelope e metadata futura, e guarda os hashes
  dos assets legacy atuais, sem reserialização destrutiva;
- essa verificação é somente de integridade dos arquivos declarados: não é
  fechamento transitivo nem análise AST de imports JS/CSS.

O retorno `ready` contém `reason: 'ready'`, `plan`,
`snapshot: { template, siteConfig, assets }` e
`expectedETag: { template, config }`. `plan` e o receipt são serializáveis,
mas ficam ligados à instância/sessão do serviço e não constituem journal
durável. Qualquer alteração de identidade, slots, parâmetros, base, bytes ou
hash faz a preparação falhar antes de escrita.

`commit({ plan, confirm: true, expectedETag: { template, config }, isCurrent })`
relê o template e a configuração, revalida manifesto/inventário/bytes e só então
faz **uma** escrita de
`repositories.templates.update(id, { version, entryPointUrl, styles }, { etag: template })`.
Não altera `MiniJoomlaSiteConfig`, posições, parâmetros, enabled, key ou outras
listas. O patch preserva o metadata do envelope `Styles`; não reconstrói nem
descarta chaves futuras. Após a escrita, o readback do registro e de seu novo
ETag é obrigatório. O MERGE real do SharePoint responde 204 sem corpo e o
data-core do SPMIDDLE entrega esse ack como `null`: nesse formato o resultado só é
`committed` quando a releitura independente provar o registro é o plano (ETag
nova, campos exatos do patch, SiteConfig intacto). Timeout, erro, resposta
perdida ou ack fora de formato depois do dispatch permanece `uncertain` e não
pode ser repetido automaticamente, mesmo que um readback pareça favorável. O
retorno confirmado é
`{ status: 'committed', plan, committedAt, postUpdateETag, rollback }`.

`rollback({ rollback, confirm: true, expectedETag: { template, config }, isCurrent })`
somente pode restaurar o snapshot de uma revisão própria. Deve reler o registro,
comparar o ETag do commit (`template`), id/key e os bytes/URLs atuais; divergência
bloqueia a operação. O rollback também é um PATCH seletivo exclusivo do
registro, restaurando o wire bruto legacy de `Styles` e sem escrita de SiteConfig.
Nunca usar ETag `*`. Como não existe transação cross-list, o rollback segue a
mesma regra do commit: o ack bodyless (`null`, MERGE 204 real) só vira
`rolled-back` quando a releitura provar o snapshot restaurado; timeout, erro ou
resposta perdida depois do dispatch permanece `uncertain`, sem retry automático,
ainda que um readback posterior pareça favorável; exige leitura/decisão explícita
antes de qualquer ação.

Operações retornam resultados estruturados, sem transformar falhas em sucesso:

| Fase | Sucesso | Bloqueios sem nova escrita |
| --- | --- | --- |
| `prepare` | `ready` | `unavailable`, `validation-failed`, `concurrency-conflict` |
| `commit` | `committed` | `confirmation-required`, `validation-failed`, `concurrency-conflict`, `uncertain` |
| `rollback` | `rolled-back` | `confirmation-required`, `validation-failed`, `concurrency-conflict`, `uncertain` |


#### Retenção operacional da sessão

A sessão mantém no máximo **16 planos/recibos** em estados que ainda podem
participar de I/O (incluindo prepares pendentes e recibos de rollback utilizáveis).
O 17º prepare é `unavailable` **antes** de novas leituras ou downloads; não há
eviction para abrir espaço. Um commit bem-sucedido transforma o plano em recibo
e conserva o slot até o rollback terminar. Estados terminais, inclusive
`uncertain`, liberam o payload operacional e não podem ser reutilizados para
replay; em particular, um rollback utilizável nunca é removido por eviction.

A sessão retém no máximo **128 tokens terminais** para rejeitar replay tardio.
A eviction ocorre somente entre tokens já terminais; nunca remove um rollback
utilizável. Não existe TTL nem journal durável: a retenção é limitada à instância
/sessão viva, e perder a instância perde essa memória de forma deliberada.

`isCurrent` deve interromper antes de qualquer nova escrita. `plan` inválido,
key diferente, posições/paramDefinitions divergentes, inventário incompleto,
entrypoint/style ausente do inventário, path/bytes/sha256 divergente, digest
externo divergente, dependência ausente ou URL fora do containment são falhas
fechadas. Integridade declarada não equivale a fechamento transitivo AST. A revisão altera somente a referência de release (`version`,
`entryPointUrl`, `styles`); ativação do template, publicação e aceite LIVE
continuam passos separados do Main.

### 8) O que garante × o que não garante

Garante:

- Posições e parâmetros declarados sem editar o núcleo.
- Gates de URL/mesma-origem do runtime.
- Preservação de metadata futura no envelope.

Não garante:

- Aceite visual (precisa FIORI-AUTO por template).
- Publicação/cópia dos arquivos do pacote.
- Migração automática via UI XML sem contrato próprio.

---

<a id="cassiopeia-template-público"></a>
## Cassiopeia (template builtin público)

### Estrutura/posições/aliases (resumo)

- Posições: `topbar`, `below-top`, `menu`, `search`, `banner`, `breadcrumbs`, `top-a`, `top-b`, `main-top`, `sidebar-left`, `sidebar-right`, `main-bottom`, `bottom-a`, `bottom-b`, `footer` (+ `component`).
- Aliases: `modules.content` → `main-top`; `modules.sidebar` → `sidebar-right`.

### Parâmetros de estilo (resumo)

- Fontes (ordem): `config.templateParams`, `config.styleParams`, `config.template.params`.
- JSON inválido usa defaults e emite 1 warn com razões, **sem** logar valores.
- Principais: `brand`, `logoFile`, `siteTitle`, `siteDescription`, `colorName`, `useFontScheme`, `fluidContainer`, `stickyHeader`, `backTop`.

### `bindShell` e acessibilidade (resumo)

- Menu mobile + Escape + foco no resize + skip/back-top sem alterar hash do router.


<a id="temas-integrados"></a>
## Temas integrados (Cassiopeia, Corporativo e Criativo)

A distribuição traz três temas integrados, escolhidos em **Configuração → Template** (ou na lista de templates do
painel). Os três usam as **mesmas 15 posições** do Cassiopeia (`topbar` … `footer`), então trocar de tema não exige
reatribuir módulos. Todos implementam os escopos `header` e `footer` das páginas híbridas e o contrato de
`componentVisible`.

| Chave | Título | Origem | Visual |
| --- | --- | --- | --- |
| `cassiopeia` | Cassiopeia | base do MiniJoomla (inspirada no Cassiopeia do Joomla) | esquema **Petrobras** por padrão: cabeçalho verde `#008542` com faixa amarela `#FDC82F`, rodapé azul `#006298`, cantos retos, sem sombras; os esquemas azul e bordô continuam disponíveis em `colorName` |
| `corporativo` | Corporativo | tema próprio do MiniJoomla sobre a base Cassiopeia | cabeçalho branco de 90 px com marca, menu centralizado em maiúsculas e busca; banner com foto e título centralizado; rodapé escuro em duas faixas |
| `criativo` | Criativo | tema próprio do MiniJoomla sobre a base Cassiopeia | cabeçalho branco de 107 px com menu à direita; banner com foto e título em duas linhas alinhado à esquerda; destaque verde-limão `#A9C200`; rodapé escuro |

### Parâmetros dos temas Corporativo e Criativo

Além de marca, logotipo, título, descrição, layout fluido, cabeçalho fixo e voltar ao topo (iguais ao Cassiopeia):

- `heroShow`: mostra o banner próprio do tema em todas as páginas (`all`, padrão) ou o oculta (`none`).
- `heroImage`: imagem do banner; vazio usa a foto do tema. URL insegura volta ao padrão com aviso sanitizado.
- `heroHeight`: grande, média (420 px) ou compacta (260 px).
- Textos do banner (`heroTitle`, no Criativo também `heroHighlight`, `heroText`, `heroButtonText`) e
  `heroButtonLink`: o botão só aparece com link válido e texto. Parâmetro nunca gravado usa o texto padrão; texto
  apagado no painel omite a linha.
- `footerText`: texto do rodapé; vazio mostra "© nome do site".

Um módulo publicado na posição `banner` substitui o banner próprio do tema. O rodapé mostra o crédito
"Designed for SharePoint". As fotos de banner incluídas têm direitos não confirmados (ver
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md#banner-photos-of-the-built-in-themes)).

### Prévia local

`node scripts/serve-local.js` e abrir `examples/index.html?template=corporativo` (ou `criativo`, `cassiopeia`).

---

<a id="apresentação-pública-independente--estado-publicado"></a>
## Apresentação pública independente (CSS Cassiopeia neutro)

Estado histórico descrito: CSS neutralizado publicado no público 0.2.11.

Preservar explicitamente:

- Não é distribuição oficial do Joomla.
- Não é promessa de equivalência pixel a pixel.
- Sem fontes/ativos externos; seletores escopados.
- Rollback sempre seletivo (reler canvas/ETag → MERGE com ETag → Publish → verificação).

Aceites ainda abertos:

- zoom real 200%/400%, `forced-colors` real, leitor de tela.
- revisão visual integral (conteúdo real, textos longos, menus 3 níveis etc.).

---

<a id="lições-de-ciclo--posições"></a>
<a id="lições-de-ciclo--parâmetros"></a>
## Cuidados operacionais

As regras de posições órfãs, envelope de metadados, limites e PATCH estão no
contrato acima; não há um contrato diferente por ciclo de desenvolvimento.
Além dessas regras:

- Não relaxar CSP para fazer fixture funcionar; visualizador HTML SharePoint
  não equivale ao documento real.
- Upload parcial ou hash conferido não comprova publicação ou aceite no tenant.
- O registro manual permanece desabilitado por padrão; registrar não escolhe
  automaticamente o template ativo nem substitui estilos já salvos.
