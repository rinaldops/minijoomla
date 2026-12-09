# Módulos de exemplo SPFx portados (pacote `exemplos-spfx`)

Quinze módulos MiniJoomla com as funcionalidades dos exemplos SPFx da comunidade PnP
(`pnp/sp-dev-fx-webparts`, pasta `samples/`), para uso em qualquer site MiniJoomla. Exigem o host
**MiniJoomla 0.18.0** ou posterior (gancho `bind` de módulo e `webUrl`/`categories` no contexto; ver
[CONTRATOS.md](CONTRATOS.md)).

- Código: `extensions/exemplos-spfx/modules/mod_mj_*/` (XML + `module.js`) e
  `extensions/exemplos-spfx/media/mod_mj_*/` (CSS; o Mermaid traz também a biblioteca).
- Testes: `npm run test:exemplos-spfx` (um arquivo por módulo em `tests/exemplos-spfx/`).
- Empacotamento: um pacote XML por módulo com `scripts/prepare-xml-module-package.js`, reunidos numa única raiz
  com `scripts/prepare-xml-module-group.js` (até 16 pacotes) e publicados com
  `scripts/publish-xml-module-package.mjs`; o CSS de cada módulo é registrado em `moduleStyles` da raiz.

## Decisões de porte

- **Dados do próprio MiniJoomla:** links, notícias, glossário, vitrine e botões vêm de artigos de uma categoria ou dos
  parâmetros do módulo, editados só no painel. Não há edição na página nem listas SharePoint próprias.
- **Pessoas:** aniversários, organograma e grupos leem o SharePoint **somente leitura** (lista do site, perfis de
  usuário e grupos do site) com a sessão do próprio visitante, sem Microsoft Graph.
- **Notícias externas (Global News):** endereço https configurável no formato JSON do newsapi; **nunca** se grava
  chave de API.
- Nenhum módulo grava dados, usa `eval`, carrega script de terceiros pela rede ou guarda segredo.

## Proveniência e licenças

- Os módulos foram **reescritos** para o contrato de módulos do MiniJoomla a partir do comportamento dos exemplos
  `pnp/sp-dev-fx-webparts` (licença MIT, Copyright (c) Microsoft Corporation); nenhum componente React/SPFx é
  distribuído.
- `mod_mj_mermaid` distribui **Mermaid 12.3.0** (`media/mod_mj_mermaid/js/mermaid.min.js`, licença MIT), obtido do
  registro npm oficial; a licença acompanha o pacote em `docs/mod_mj_mermaid/LICENSE-mermaid.txt`.

## Índice

| Grupo | Módulo | Exemplo SPFx de origem |
| --- | --- | --- |
| Notícias | [`mod_mj_content_rollup`](#mod_mj_content_rollup) | `react-content-rollup` |
| Notícias | [`mod_mj_news`](#mod_mj_news) | `spfx-news` |
| Notícias | [`mod_mj_news_banner`](#mod_mj_news_banner) | `react-news-banner` |
| Links e botões | [`mod_mj_custom_links`](#mod_mj_custom_links) | `react-custom-links` |
| Links e botões | [`mod_mj_enhanced_button`](#mod_mj_enhanced_button) | `react-enhanced-button` |
| Links e botões | [`mod_mj_quick_links_grid`](#mod_mj_quick_links_grid) | `react-quick-links-grid` |
| Links e botões | [`mod_mj_quick_links_hierarchy`](#mod_mj_quick_links_hierarchy) | `react-quick-links-hierarchy` |
| Links e botões | [`mod_mj_quick_links_pro`](#mod_mj_quick_links_pro) | `react-quick-links-pro` |
| Vitrine, glossário, diagramas e notícias externas | [`mod_mj_hero`](#mod_mj_hero) | `react-hero-webpart` |
| Vitrine, glossário, diagramas e notícias externas | [`mod_mj_glossary`](#mod_mj_glossary) | `react-modern-glossary` |
| Vitrine, glossário, diagramas e notícias externas | [`mod_mj_mermaid`](#mod_mj_mermaid) | `js-mermaid-diagram` |
| Vitrine, glossário, diagramas e notícias externas | [`mod_mj_global_news`](#mod_mj_global_news) | `react-global-news-sp2019` |
| Pessoas (leitura do SharePoint) | [`mod_mj_birthdays`](#mod_mj_birthdays) | `react-modern-birthdays` |
| Pessoas (leitura do SharePoint) | [`mod_mj_org_chart`](#mod_mj_org_chart) | `react-modern-organization-chart` |
| Pessoas (leitura do SharePoint) | [`mod_mj_group_viewer`](#mod_mj_group_viewer) | `react-graph-groupviewer` |

## Notícias

### mod_mj_content_rollup

Porte do exemplo SPFx `react-content-rollup` (agregador de notícias) para módulo MiniJoomla.

#### O que faz

Lista vertical dos **artigos publicados mais recentes** do site (todas as páginas), opcionalmente filtrados por
categoria e por texto, com **4 layouts** (Card, Minimal, Bold, Compact), moldura configurável (fundo/borda) e título
próprio opcional. Cada item mostra o título (link para o artigo), o rótulo da categoria e a data de publicação
formatada em pt-BR. Quando o artigo tem **imagem** (de introdução ou a primeira `<img>` do texto), ela aparece
como miniatura no item.

#### De onde vêm os dados

- `context.articles` — todos os artigos publicados do site, entregues pelo host a cada navegação. O módulo filtra,
  ordena e limita; nada é buscado em rede e não há dados de demonstração.
- Ordenação: mais recentes primeiro (`publishUp`, desempate `created`/`id`).
- Destino de cada item: **Link A** do artigo (`attribsJson.urls.urla`) quando válido; senão a rota real do artigo
  (`context.articleLink`). URL `javascript:`/insegura é descartada por `safeUrl`.
- Imagem do item: imagem de introdução (`attribsJson.images.image_intro`) ou, quando vazia, a primeira `<img>` do
  texto do artigo (introtext; senão fulltext) — mesma regra do `camap-v3-news-band`; só a URL validada por
  `safeUrl`; sem imagem real, o item sai sem miniatura.

#### Parâmetros

| Nome | Rótulo | Default | O que faz |
| --- | --- | --- | --- |
| `title` | Título da seção | `Notícias da organização` | Título exibido; vazio oculta |
| `categoryAlias` | Alias da categoria (vazio = todas) | `` | Filtra por categoria do artigo |
| `query` | Filtrar por texto (título + resumo) | `` | Texto que filtra título + resumo, sem diferenciar maiúsculas/acentos |
| `layout` | Layout | `card` | `card`, `minimal`, `bold`, `compact` |
| `maxItems` | Quantidade máxima de itens | `6` | 1 a 15 (mesmos limites do original) |
| `showTitle` | Mostrar título da seção | `1` | Oculta o título próprio quando `0` |
| `showBorder` | Mostrar borda na moldura | `0` | Borda de 1px na moldura externa |
| `backgroundMode` | Fundo da moldura | `transparent` | `transparent`, `white`, `neutral`, `accent`, `custom` |
| `backgroundColor` | Cor personalizada | `#eef3f8` | Só com `backgroundMode=custom`; `#rgb`, `#rrggbb` ou `rgb()/rgba()`; inválida ⇒ padrão |

#### O que muda em relação ao original

- `listTitle`/`queryText` (lista do site ou busca KQL) ⇒ `categoryAlias` + `query` sobre os artigos do próprio site.
- `useDemoData` (% itens fictícios) e o botão "restaurar padrões" **não se aplicam**: os dados são reais e os
  padrões ficam no painel.
- Estados de carregamento/erro HTTP não se aplicam (`context.articles` chega pronto).
- Tema SPFx ⇒ tokens CSS com fallback neutro.

_Origem: `samples/react-content-rollup`._

### mod_mj_news

Porte do exemplo SPFx `spfx-news` (web part "News" com 6 layouts) para módulo MiniJoomla.

#### O que faz

Feed dos **artigos publicados mais recentes** do site em **6 layouts** (Destaque, Tira de filme, Grade, Lista,
Letreiro, Alvenaria) — a mesma composição do controle NewsFeed original: card com imagem 16:9, categoria, título,
resumo, autor/data e botão de compartilhar; linhas truncadas por quantidade configurável. Sem artigos ⇒ `render`
devolve `''` (a seção sai da composição).

#### De onde vêm os dados

- `context.articles` — todos os artigos publicados, entregues a cada navegação (nada é buscado em rede).
- Fonte (`source`): `all` (todos), `featured` (somente `featured`) ou `category` (aliases separados por vírgula
  em `categoryAliases`) — correspondência direta do `dataSourceMode` do original (todos / curados / escolhidos).
- Mais recentes primeiro: `publishUp` (desempate `created`/`id`), limitado a `maxNews` (1–100, padrão 10).
- Imagem = imagem de introdução (`attribsJson.images.image_intro`) ou, quando vazia, a primeira `<img>` do texto
  do artigo (introtext; senão fulltext) — mesma regra do `camap-v3-news-band`; alt = `image_intro_alt` → alt da
  `<img>` → título. Destino = Link A (nova aba) ou a rota do artigo; URLs por `safeUrl`.

#### Comportamento no navegador (`bind`)

- **Compartilhar** (`showShare`): botão por card que usa `navigator.share` quando existir (URL absoluta montada
  a partir da rota do artigo); senão copia o link para a área de transferência e confirma no próprio botão.
- **Arrastar** (`allowDrag`): leitor reordena os cards com drag-and-drop HTML5 (cards são irmãos diretos do
  contêiner em todos os layouts, então a reordenação funciona igual em cada um); a ordem é persistida em
  `localStorage` **por instância** (chave `mod_mj_news:<layout>:<drag>:<título>`, sempre em `try/catch`) e
  re-aplicada no `bind` seguinte.
- **Letreiro**: animação CSS contínua (`marqueeDirection` vertical/horizontal), pausa com hover/foco
  (`animation-play-state: paused`) e desligada quando o usuário pede movimento reduzido
  (`prefers-reduced-motion`).
- `bind` devolve função de limpeza que remove todos os listeners registrados.

#### Parâmetros

| Nome | Rótulo | Default | O que faz |
| --- | --- | --- | --- |
| `source` | Fonte | `all` | `all`, `featured` ou `category` |
| `categoryAliases` | Aliases de categoria (vírgula) | `` | Usado com fonte `category` |
| `maxNews` | Número máximo de notícias | `10` | 1 a 100 |
| `layout` | Layout | `feature` | `feature`, `filmstrip`, `grid`, `list`, `marquee`, `masonry` |
| `height` | Altura do card | `100%` | `px` (altura da linha do card) ou `%`/`vh`/`calc()` (altura do feed) |
| `headlineLines` | Linhas do título | `2` | 1 a 5 (`-webkit-line-clamp`) |
| `bodyLines` | Linhas da descrição | `2` | 0 a 4; `0` oculta o corpo |
| `marqueeDirection` | Direção do letreiro | `vertical` | `vertical` ou `horizontal` |
| `allowDrag` | Permitir reordenar arrastando | `0` | Liga drag-and-drop + persistência |
| `showAuthorDate` | Mostrar autor e data | `1` | `authorAlias` (fallback `author`) + `publishUp` curta |
| `showShare` | Mostrar botão de compartilhar | `1` | `navigator.share`/clipboard |

#### O que muda em relação ao original

- `dataSource` (Graph: todos/org/sites escolhidos) ⇒ `source` (`all`/`featured`/`category`) — o MiniJoomla não
  tem o conceito de "sites" para buscar.
- **`showViewsLikes` e `showComments` não se aplicam**: o MiniJoomla não tem contadores de visitas, curtidas
  nem comentários.
- **Atualização automática** (`refreshIntervalMinutes`/polling) **não se aplica**: os artigos chegam prontos a
  cada navegação do site; não há fetch do módulo, nem skeleton de carregamento, nem ErrorBoundary.
- **Temas do Teams** (claro/escuro/alto contraste) **não se aplicam**: módulo de site MiniJoomla; cores por
  tokens CSS com fallback neutro.
- ShareDialog em iframe do SharePoint ⇒ `navigator.share`/clipboard (contrato do pedido).
- A ordem do arraste é persistida por instância (o original não persiste; a pedido da tarefa).
 Internacionalização de 48 idiomas ⇒ textos fixos em pt-BR.

_Origem: `samples/spfx-news`._

### mod_mj_news_banner

Porte do exemplo SPFx `react-news-banner` para módulo MiniJoomla.

#### O que faz

Exibe um **banner**: imagem de destaque grande à esquerda com o título sobreposto (overlay) e uma lista de cards
à direita (data por extenso + resumo) que, ao ser clicada, troca imagem e título — o mesmo comportamento do
original. Sem artigos na categoria ⇒ `render` devolve `''` (a seção sai da composição; nada fictício).

#### De onde vêm os dados

- `context.articles` — artigos publicados da categoria `categoryAlias` (vazio = todas), **mais recentes primeiro**
  (`publishUp`, desempate `created`/`id`), limitados a `numberItems` (3–20).
- Mapeamento fixo: título = título do artigo; descrição = resumo (introtext) em texto puro (tags removidas);
  data = `publishUp`; imagem = imagem de introdução (`attribsJson.images.image_intro`) ou, quando vazia, a primeira
  `<img>` do texto do artigo (introtext; senão fulltext), com alt = `image_intro_alt` → alt da `<img>` → título;
  destino = Link A (`attribsJson.urls.urla`) ou a rota do próprio artigo.
- URL `javascript:`/insegura em imagem ou link é descartada por `safeUrl`.

#### Comportamento no navegador (`bind`)

O original troca o banner só pelo **clique nos cards laterais** — não tem rotação automática, setas ou
indicadores, e o módulo não inventa uma. Garantias do `bind`: seleção por clique; navegação por teclado com
setas dentro da lista (`role="tablist"`/`role="tab"`, foco movido junto); pausa em hover/foco; respeito a
`prefers-reduced-motion` (o CSS desliga transições/animações); funções de limpeza removem todos os listeners.

#### Parâmetros

| Nome | Rótulo | Default | O que faz |
| --- | --- | --- | --- |
| `title` | Título da seção | `Banner de notícias` | Título do módulo; vazio oculta |
| `categoryAlias` | Alias da categoria dos artigos | `` | Filtra a fonte dos artigos |
| `numberItems` | Quantidade máxima de itens | `6` | 3 a 20 (mesmos limites do original) |
| `titleLink` | Destino do título | `1` | `1` = Link A do artigo (nova aba); `0` = página do próprio artigo |

#### O que muda em relação ao original

- Seletores de site/lista/campos (`sites`, `listId`, `titleFieldName`…) ⇒ adaptados: fonte são os artigos do
  próprio site com mapeamento fixo de campos.
- `titleLink` do original (escolher a coluna URL do link do título) ⇒ adaptado para a opção Link A × rota do
  artigo do MiniJoomla.
- Placeholder "Configure your web part" e estados de erro/carregamento não se aplicam (dados chegam no contexto).
- Acessibilidade adicionada: lista lateral com `role="tablist"` e navegação por setas (o original só aceitava clique).

_Origem: `samples/react-news-banner`._

## Links e botões

### mod_mj_custom_links

Portê do exemplo SPFx `react-custom-links`: lista vertical de links com ícone,
exibida num bloco colorido com rolagem própria.

**O que faz.** Mostra os artigos publicados de uma categoria como links (ícone +
rótulo). O bloco tem cor de fundo, cor de texto, tamanho de fonte e dimensões
máximas configuráveis, aplicados por custom properties inline na raiz — nunca CSS
cru do parâmetro. O bloco tem `min-height` de 280px, paddings de 25px e rolagem
vertical quando excede a altura.

**De onde vêm os dados.** `context.articles` (artigos publicados de todo o site),
filtrados por `categoryAlias`. Rótulo = título do artigo; destino = Link A
(`attribsJson.urls.urla`, sanitizado por `safeUrl`) ou a rota `#/article/<alias>`
quando o Link A está vazio/inválido. Nova aba quando `urls.targeta` é `_blank` ou
o destino é externo (com `rel="noopener noreferrer"`).

**Parâmetros** (nome, rótulo, default):

| Nome | Rótulo | Default |
| --- | --- | --- |
| `categoryAlias` | Alias da categoria dos links | `''` |
| `title` | Título exibido no bloco (vazio oculta) | `''` |
| `orderBy` | Ordem dos links (sem ordering no artigo): `title`/`publishUp` | `title` |
| `backgroundColor` | Cor de fundo (#rgb, #rrggbb, rgb()/rgba(); inválida ⇒ padrão) | `''` |
| `color` | Cor do texto e ícones (mesma validação) | `''` |
| `fontSize` | Tamanho da fonte (8–30, passo 1) | `16` |
| `maxWidth` | Largura máxima (280–1200) | `280` |
| `maxHeight` | Altura máxima (400–800) | `400` |

**Ordem.** `ordering` do artigo tem precedência; sem ordering, `orderBy` (título
pt-BR ou data de publicação decrescente).

**Detalhes corrigidos na revisão.** (1) As custom properties
(`--mod-bg`/`--mod-fg`/`--mod-font-size`/`--mod-max-width`/`--mod-max-height`)
aparecem UMA única vez no `style` da raiz, com o valor do parâmetro válido ou o
padrão — sem duplicação (a duplicação com o default por último fazia o default
vencer em CSS e ignorar a cor do usuário). (2) `title` do `<a>` = rótulo visível
do link (igual ao original, `title={link.linkName}`).

**Mudanças em relação ao original.** (1) Os links não vêm de uma coleção editada
no painel do SPFx, e sim de artigos publicados (regra comum). (2) Seleção de ícone
por item (IconPicker Fluent) não se aplica — sem campo de metadado no artigo; usa
glifo fixo `🔗`, no tamanho `fontSize + 8` e cor `color` como o original. (3)
Placeholder "configure a web part" não se aplica: sem artigos, `render` devolve `''`
(a seção sai da composição). (4) `themeVariant` dinâmico do SharePoint não se
aplica — cores por instância e tokens `--mj-*`. (5) Cores são validadas por forma
(`#rgb`, `#rrggbb`, `rgb()`, `rgba()`), inválida ⇒ padrão (`#0b6e4f` fundo /
`#ffffff` texto). (6) RSS/README: módulo não é compatível com SharePoint 2019/2016
— irrelevante no MiniJoomla.

_Origem: `samples/react-custom-links`._

### mod_mj_enhanced_button

Portê do exemplo SPFx `react-enhanced-button`: um botão único altamente
configurável, com três campos de CSS livre agora filtrados por allowlist.

**O que faz.** Renderiza um botão (`<a>`) com rótulo, link, comportamento de
abertura, alinhamento horizontal, raio da borda, dimensões e estilos livres de
container/botão/hover. Aparência base: fundo na cor de destaque, texto branco,
`16px/600`, `padding 8px 16px`, hover com a cor de destaque escura — igual ao
original, com tokens `--mj-*`.

**De onde vêm os dados.** Nada de artigos: todos os dados vêm dos parâmetros da
instância (`context.settings`). Apenas parâmetros, como pedido.

**Parâmetros** (nome, rótulo, default):

| Nome | Rótulo | Default |
| --- | --- | --- |
| `label` | Texto do botão | `''` |
| `link` | Link (URL https:, caminho relativo ou #hash) | `''` |
| `linkBehaviour` | Comportamento: `_blank` nova aba / `_self` mesma aba | `_blank` |
| `buttonAlignment` | Alinhamento: `flex-start`/`center`/`flex-end` | `flex-start` |
| `borderRadius` | Raio: `0`/`4px`/`9999px`/`100%` | `4px` |
| `width` | Largura (px/%/em/rem; vazio ⇒ auto) | `''` |
| `height` | Altura (px/%/em/rem; vazio ⇒ auto) | `''` |
| `containerStyles` | Estilos do container (CSS livre por allowlist) | `''` |
| `buttonStyles` | Estilos do botão (CSS livre por allowlist) | `''` |
| `buttonOnHoverStyles` | Estilos do botão no hover (CSS livre por allowlist) | `''` |

**Segurança (mudança em relação ao original).** O original injetava o CSS cru
dos três campos direto num `<style>` sem validação. Aqui cada campo é analisado
em declarações `propriedade: valor;` e só passa o que estiver na allowlist
(cores, `background-color`, bordas e raio, `padding*`, `margin*`, `font-*`,
`letter-spacing`, `line-height`, `text-*`, `box-shadow`, `opacity`, `transition`,
`width`/`height`/`min-*`/`max-*`, `display`, `justify-content`, `align-items`,
`gap`, `cursor`). Valor contendo `url(`, `expression(`, `\`, `/*`, `<`, `>`, `@`,
`!important`, `javascript:` ou `behavior` descarta a declaração inteira.
`buttonStyles`/`containerStyles` aprovados viram `style` inline; o hover vira um
`<style>` escopado por id determinístico da instância
(`[data-mj-btn="<hash>"]:hover{...}`) — o hash deriva dos parâmetros, então
instâncias idênticas compartilham a regra (o original usava `useId()` aleatório).
`link` passa por `safeUrl` (https:, caminho relativo ou `#hash`); bloqueado ⇒
`href="#"` sem navegação. `rel="noopener noreferrer"` fixo como no original.

**Default de `label`.** Vazio, igual ao original (`PropertyPaneTextField` sem
default); sem rótulo, `render` devolve `''` — o original renderizava um botão
sem texto, aqui vale o estado vazio honesto da convenção.

_Origem: `samples/react-enhanced-button`._

### mod_mj_quick_links_grid

Portê do exemplo SPFx `react-quick-links-grid`: grade responsiva de cartões com
ícone + título.

**O que faz.** Exibe os artigos publicados de uma categoria como cartões em grade
fluida (`repeat(auto-fill, minmax(120px, 1fr))`, `gap: 10px`, centralizada), com
sombra leve e elevação no hover. Cada cartão mostra um visual (40×40) e o rótulo
(14px): com imagem, o `<img>`; sem imagem, a inicial do título num quadrado com a
cor de destaque (adaptada).

**De onde vêm os dados.** `context.articles`, filtrados por `categoryAlias` (só
publicados). Rótulo = título do artigo; destino = Link A
(`attribsJson.urls.urla`, por `safeUrl`) ou a rota `#/article/<alias>`; nova aba
quando `urls.targeta` é `_blank` ou o destino é externo (`rel="noopener
noreferrer"`). O "ícone" do original (nome de ícone Fluent numa coluna da lista)
vira a **imagem do artigo** (mesma regra do `camap-v3-news-band`):
`attribsJson.images.image_intro` com conteúdo vence; vazio, a primeira `<img>`
do texto do artigo (introtext; senão fulltext), lida por regex restrita (não lê
`data-src`) e rejeita `mailto/data/blob/javascript/file:` e `#`, depois
`safeUrl`; alt = `image_intro_alt` → alt da `<img>` → título.

**Parâmetros** (nome, rótulo, default):

| Nome | Rótulo | Default |
| --- | --- | --- |
| `categoryAlias` | Alias da categoria dos links | `''` |
| `listTitle` | Título da grade (vazio oculta) | `''` |
| `orderBy` | Ordem sem `ordering` no artigo: `title`/`publishUp` | `title` |

**Ordem.** `ordering` do artigo asc (equivale ao `orderField` do original v2.0);
sem ordering, `orderBy` (título pt-BR ou publicação decrescente).

**Mudanças em relação ao original.** (1) Os campos `titleField`/`urlField` do
original (nomes internos de colunas da lista) não se aplicam — rótulo é sempre o
título do artigo e destino é Link A ou rota. (2) `iconField` (nome de ícone)
vira imagem de introdução, com fallback na inicial do título ("adaptada"). (3) A
busca REST do original (com `$select`/`$orderby`) não se aplica — os dados vêm
prontos no contexto. (4) Sem artigos/publicados ⇒ `render` devolve `''` (o
original deixava o container vazio). (5) Grade fluida sem media queries (alvo
1920×1080), em vez dos breakpoints 1024/768px do original.

_Origem: `samples/react-quick-links-grid`._

### mod_mj_quick_links_hierarchy

Portê do exemplo SPFx `react-quick-links-hierarchy`: árvore recolhível de links
organizados por categorias.

**O que faz.** Exibe uma árvore: a categoria `categoryAlias` é a raiz; suas
subcategorias (`context.categories`, por `parentId`) são os nós recolhíveis
(`<details>/<summary>`, marcador ▸/▾); os artigos publicados de cada categoria
são os links-folha (🔗). Botões **"Expandir tudo"/"Recolher tudo"** ligados no
`bind`. Artigos publicados na própria categoria raiz aparecem como links diretos
acima dos nós. Glifos: 📁 para nós, 🔗 para links (o original usava ícones Fluent
`FabricFolder`/`Link`).

**De onde vêm os dados.** `context.categories` (árvore achatada com
`id/title/alias/parentId`) e `context.articles` (publicados). Rótulo = título do
artigo; destino = Link A (`attribsJson.urls.urla`, por `safeUrl`) ou a rota
`#/article/<alias>`; nova aba quando `urls.targeta` é `_blank` ou destino externo
(`rel="noopener noreferrer"`). Nó sem artigos próprios nem em descendentes é
descartado (não publica pasta vazia).

**Parâmetros** (nome, rótulo, default):

| Nome | Rótulo | Default |
| --- | --- | --- |
| `categoryAlias` | Alias da categoria raiz | `''` |
| `orderBy` | Ordem dos links sem `ordering`: `title`/`publishUp` | `title` |
| `showCount` | Mostrar contagem de links no resumo do nó (0/1) | `0` |
| `startExpanded` | Abrir a árvore expandida (0/1) — original começa recolhido | `0` |

**Ordem.** Artigos por `ordering` asc; sem ordering, `orderBy` (título pt-BR ou
publicação decrescente). Nós por título.

**bind.** `bind(root, ctx)` encontra cada instância
(`[data-mj-module="mod_mj_quick_links_hierarchy"]`) e liga o clique dos botões:
`expand` abre todos os `<details>` da instância, `collapse` fecha. Devolve a
função de limpeza (remove listeners).

**Mudanças em relação ao original.** (1) O modelo do original era uma lista
SharePoint auto-referenciada (`ParentLinkId` lookup) com CRUD na página via painel
de configuração — aqui a hierarquia vem das categorias do MiniJoomla e toda a
edição (criar categoria/artigo, trocar pai, publicar) é **no painel**
administrativo. (2) Estados carregando/erro e mensagem "No quick links
configured" não se aplicam: dados vêm prontos no contexto e sem dados ⇒
`render` devolve `''`. (3) `IsActive` do original equivale a "publicado". (4)
Botão de engrenagem (modo de edição SharePoint) não se aplica. (5)
"Expandir tudo"/"Recolher tudo" é acréscimo pedido no portê (o original só
abria/fechava nó a nó — comportamento mantido via `<details>` nativo).

_Origem: `samples/react-quick-links-hierarchy`._

### mod_mj_quick_links_pro

Portê do exemplo SPFx `react-quick-links-pro`: links rápidos com três estilos de
exibição.

**O que faz.** Exibe os artigos publicados de uma categoria como links em um dos
três estilos (parâmetro `displayStyle`):
- **`cards`** (default): grade fluida `repeat(auto-fill, minmax(240px, 1fr))` de
  cartões (raio 10px, sombra leve, hover eleva) com ícone, título (17px/600) e
  resumo;
- **`buttons`**: pílulas lado a lado (`flex-wrap`), gradiente
  `--mod-accent → --mod-accent-dark` como o `themePrimary→themeDark` do original;
- **`list`**: coluna empilhada (`max-width` 320px), borda esquerda realçada e
  deslocamento de padding no hover, como o original.

Ícone do item: **imagem do artigo** (mesma regra do `camap-v3-news-band`) —
`attribsJson.images.image_intro` com conteúdo vence; vazio, a primeira `<img>`
do texto do artigo (introtext; senão fulltext), lida por regex restrita (não lê
`data-src`) e rejeita `mailto/data/blob/javascript/file:` e `#`, depois
`safeUrl`; alt = `image_intro_alt` → alt da `<img>` → título. Sem imagem, a
inicial do título num quadrado de destaque ("adaptada" — o original usava nome
de ícone Fluent). Resumo do card: introtext em texto puro;
tooltip (`title`) = resumo, ou a URL do Link A **aceita** por `safeUrl` — nunca a
URL crua rejeitada (ex.: `javascript:`), que cai para o título do link.

**De onde vêm os dados.** `context.articles` filtrados por `categoryAlias` (só
publicados). Rótulo = título; destino = Link A (`attribsJson.urls.urla`, via
`safeUrl`) ou a rota `#/article/<alias>`; nova aba quando `urls.targeta` é
`_blank` ou destino externo (`rel="noopener noreferrer"`).

**Parâmetros** (nome, rótulo, default):

| Nome | Rótulo | Default |
| --- | --- | --- |
| `categoryAlias` | Alias da categoria dos links | `''` |
| `description` | Texto introdutório da seção (vazio oculta) | `''` |
| `displayStyle` | Estilo: `cards`/`buttons`/`list` | `cards` |
| `orderBy` | Ordem sem `ordering`: `title`/`publishUp` | `title` |

**Ordem.** `ordering` do artigo asc (equivale ao `SortOrder` do original, com
desempate por título); sem ordering, `orderBy`.

**Mudanças em relação ao original.** (1) Painel inline de CRUD (engrenagem,
escolher lista, adicionar/editar/excluir link) ⇒ **edição pelo painel** do
MiniJoomla (artigos da categoria). (2) Estados "Loading..."/"No quick links
configured" não se aplicam: dados vêm prontos no contexto; sem artigos ⇒
`render` devolve `''`. (3) Itens do original eram `div[role=button]` com
`window.open`; aqui são `<a href>` reais (acessível, mesma aba ou `target=_blank`
conforme a regra comum). (4) Dark mode `prefers-color-scheme` e breakpoint 640px
não portados (tema vem dos tokens `--mj-*`; layout fluido atende 1920×1080).
(5) `description` do web part original (não renderizado lá) vira o texto
introdutório da seção aqui.

_Origem: `samples/react-quick-links-pro`._

## Vitrine, glossário, diagramas e notícias externas

### mod_mj_hero

**O que faz:** vitrine em estilo "hero" (um item grande em destaque e itens menores ao lado, ou colagem em grade) com os artigos publicados de uma categoria — imagem de introdução como fundo, título e resumo em overlay, link para o artigo. Porta do exemplo SPFx `react-hero-webpart`.

**De onde vêm os dados:** artigos publicados do site (`context.articles`) filtrados pela categoria `categoryAlias`, mais recentes primeiro (`publishUp`, fallback `created`, decrescente). Título = título do artigo; resumo = introtext+fulltext em texto puro (truncado em 150 caracteres); imagem de introdução = `attribsJson.images.image_intro` ou, quando vazia, a primeira `<img>` do texto do artigo (introtext; senão fulltext) — mesma regra do `camap-v3-news-band` —, validada por `safeUrl` e aplicada como fundo inline; destino = Link A (`attribsJson.urls.urla`, alvo `targeta`) ou a rota real do artigo. Toda edição é no painel de artigos do MiniJoomla.

**Parâmetros** (nome, rótulo, default):

| Nome | Rótulo | Default |
| --- | --- | --- |
| `categoryAlias` | Alias da categoria dos artigos | (vazio = seção some) |
| `title` | Título | (vazio oculta) |
| `showCollage` | Mostrar em colagem (grade de itens) | 0 |
| `showAllHero` | Mostrar todos os artigos da categoria | 0 |
| `isPaginated` | Paginar a lista | 0 |
| `totalShow` | Itens por página/por vitrine | 5 |
| `hideFirstPageJump` | Esconder botão Primeira página | 0 |
| `hideLastPageJump` | Esconder botão Última página | 0 |

**O que muda em relação ao original:**
- Coleção editada no painel do SPFx (PropertyFieldCollectionData + FilePicker) ⇒ artigos da categoria ("edição pelo painel"); itens fictícios "Coming soon!" e placeholder de configuração não existem (sem artigos ⇒ seção sai da composição).
- A paginação, que no original era um controle React (`Pagination` PnP) com pageLimit fixo 5, acontece no `bind` com degradação graciosa: o render entrega todos os itens com `data-page` (a primeira página fica visível sem JS) e o bind liga os botões primeira/anterior/próxima/última com `aria-label` em pt-BR. `totalShow` torna o antigo pageLimit fixo configurável (default 5 = mesma semântica). A variante da grade (`--one`/`--three`) segue a contagem de itens da página em exibição (o original escolhia `heroOne`/`heroThree` pela fatia em tela).
- `isPaginated` existia na interface do original mas não era exposto no painel; aqui é um parâmetro real (liga/desliga a paginação, que só aparece com `showAllHero`, como no original).
- **Teto de itens (proteção que o original não tinha):** com `showAllHero` o módulo renderiza no máximo `MAX_ITEMS = 500` artigos (`module.js`, `buildHeroItems`) — trava de sanidade para categorias gigantes, garantindo página leve; o original não tinha limite.
- Datas: imagem via thumbnail do Akamai CDN não se aplica (a imagem é a do próprio artigo).
- URLs: transformação de thumbnail, `sp.setup` PnP, spinner de loading e `displayMode` SPFx não se aplicam.

_Origem: `samples/react-hero-webpart`._

### mod_mj_glossary

**O que faz:** glossário com índice A–Z, acordeões por termo, botões "Expandir tudo"/"Recolher tudo" e busca livre (sem diferenciar maiúsculas/acentos), montado a partir dos artigos publicados de uma categoria. Porta do exemplo SPFx `react-modern-glossary`.

**De onde vêm os dados:** artigos publicados (`context.articles`) da categoria `categoryAlias`. Termo = título do artigo; definição = introtext + fulltext, exibidos **somente** por `context.sanitizeEditorHtml`; letra do grupo = primeiro caractere do termo normalizado (A–Z; número/símbolo ⇒ grupo `#`, como o fallback do original); link "Ver mais" = Link A do artigo (`attribsJson.urls.urla`, validado por `safeUrl`, externo abre em nova aba com `rel="noopener noreferrer"`); rótulos = `tags` do artigo, exibidas como chips no item expandido. Publicado/Despublicado equivale a Ativo/Inativo do original (o host entrega só publicados). Toda edição é no painel de artigos.

**Parâmetros** (nome, rótulo, default):

| Nome | Rótulo | Default |
| --- | --- | --- |
| `categoryAlias` | Alias da categoria dos termos | (vazio = seção some) |
| `title` | Título | (vazio oculta) |

**Interação (`bind`):** índice A–Z ("Mostrar tudo" + letras; letras sem termo desabilitadas), filtro por letra, busca em termo + definição (normalização NFD + minúsculas), "Expandir tudo"/"Recolher tudo" alternando o rótulo, mensagem "Nenhum termo do glossário corresponde ao filtro atual." quando nada casa. Sem JS: todos os grupos e termos ficam visíveis e o acordeão nativo `<details>/<summary>` continua funcionando.

**O que muda em relação ao original:**
- Lista SharePoint (`listName`) ⇒ artigos da categoria; `AlphabetLetter` explícito por item ⇒ derivado do título (acentos normalizados, p. ex. "Árvore" no grupo A); `Status` Active/Inactive ⇒ publicado/despublicado.
- Painel "Manage Glossary Items" (adicionar/editar/excluir na web part) ⇒ não se aplica: edição é pelo painel de artigos do MiniJoomla.
- ApplicationUrl + DetailsUrl (dois campos de hyperlink) ⇒ um único Link A exibido como "Ver mais" (limitação do artigo, registrada no inventário).
- Ordem dos itens: a lista vinha na ordem do SharePoint; aqui termos ordenados por `localeCompare('pt-BR')` dentro do grupo (grupos A–Z e `#` por último).
- Busca do original era case-insensitive simples; aqui também ignora acentos (NFD).
- Acordeão React (aria-expanded/aria-controls) ⇒ acordeão nativo `<details>/<summary>` (mesma semântica, funciona sem JS).
- Max-width 980px centrado ⇒ layout fluido. Temas Fluent `[data-theme]` ⇒ tokens `--mj-*` com fallback.

_Origem: `samples/react-modern-glossary`._

### mod_mj_mermaid

**O que faz:** desenha um diagrama a partir de um texto Mermaid (`graph TD`, `sequenceDiagram`, `gantt`…) configurado no próprio módulo. Porta do exemplo SPFx `js-mermaid-diagram`. Sem JS (ou com erro de sintaxe): o código-fonte Mermaid fica visível num `<pre>`.

**De onde vêm os dados:** do parâmetro `mermaidText` (textarea) da instância do módulo — nada de artigos, listas ou rede externa; a única rede é a mídia do próprio pacote (script da biblioteca).

**Biblioteca (vendor):** `mermaid` **12.3.0** — última versão estável publicada há mais de 14 dias na data do trabalho (2026-11-03; 2026-12-01 é a 12.4.1, recente demais). Tarball obtido via `npm pack`/mirror com **SHA-512 conferido contra o registro oficial do npm** (`sha512-4113TdXeLAsMruJ…UYw==`). Do tarball, só dois arquivos entram no pacote:

| Arquivo | Caminho | SHA-256 |
| --- | --- | --- |
| `dist/mermaid.min.js` (build UMD, 1 arquivo, 5.537.838 bytes; **0** ocorrências de `import(` — sem dynamic import) | `extensions/exemplos-spfx/media/mod_mj_mermaid/js/mermaid.min.js` | `336df803d87a38b70a01e736e666c8f7601d2ce42f5e47c8fafe5d721074b9a3` |
| `LICENSE` (**MIT**, Copyright © 2014-2022 Knut Sveidqvist) | `extensions/exemplos-spfx/docs/mod_mj_mermaid/LICENSE-mermaid.txt` | `ec9fb67dcb25eccc416ed56e1aab819222c805a2a4bfe4cb19e7556bf2ffde80` |

Ajuste do coordenador: o `<media>` do XML declara **somente** `css/mermaid.css` e `js/mermaid.min.js` (o preparador de pacotes só aceita `.js`/`.css` como arquivo de runtime); a licença MIT é documentada aqui e gravada em `docs/mod_mj_mermaid/`, não declarada no manifesto.

**Parâmetros** (nome, rótulo, default):

| Nome | Rótulo | Default |
| --- | --- | --- |
| `title` | Título | (vazio oculta) |
| `mermaidText` | Definição do diagrama Mermaid | (vazio = seção some) |

**`bind`:** carrega o script **uma única vez por página** (`<script src>` com a URL de `new URL('../../media/mod_mj_mermaid/js/mermaid.min.js', import.meta.url)`, reaproveitando `globalThis.mermaid` se já existir), `mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' })` e, para cada instância, `await mermaid.render(<id único>, texto)` ⇒ insere o SVG no contêiner e oculta o `<pre>`. Erro de sintaxe ⇒ "Não foi possível desenhar o diagrama." com o código-fonte permanecendo visível. A limpeza devolvida ao host cancela desenhos pendentes; o `<script>` da biblioteca é injetado uma vez por página e permanece carregado (reuso deliberado — o cleanup só cancela o desenho pendente, não remove o script, e o `initialize` é idempotente).

**O que muda em relação ao original:**
- `import mermaid from 'mermaid'` (bundled SPFx) ⇒ script UMD servido como mídia do próprio pacote, carregado sob demanda pelo `bind` (sem CDN, sem bundler).
- `securityLevel: 'strict'` (o original usava o default `loose`) — rigor de segurança do MiniJoomla.
- Texto vazio: o original mostrava aviso vermelho "Please include the Mermaid Diagram Text"; aqui a seção simplesmente sai da composição (`render` devolve `''`).
- Erro de sintaxe: o original substituía o gráfico por "Error rendering Mermaid diagram. Please check the syntax." (fonte descartada); aqui a mensagem é em pt-BR e o código-fonte permanece visível no `<pre>`.
- Casas de estilo do scaffold SPFx (tema/teams) ⇒ CSS próprio com tokens `--mj-*`.

_Origem: `samples/js-mermaid-diagram`._

### mod_mj_global_news

**O que faz:** exibe notícias recebidas de um endereço `https:` configurável que responde no formato JSON da newsapi (`{ status, articles: [{ source: { name }, author, title, description, url, urlToImage, publishedAt }] }`) — por exemplo um proxy corporativo. Porta do exemplo SPFx `react-global-news-sp2019`, **sem chave de API** (decisão do usuário: nunca há parâmetro de chave/token; nada de segredo em código, senão "não se aplica (proibido guardar chave)").

**De onde vêm os dados:** `fetch` do próprio `bind` no endereço montado (a única rede; sem proxy de terceiros, sem CDN). A raiz nasce `hidden` e só aparece quando os itens estão montados; falha de rede, status ≠ 200, JSON inválido, `status: "error"` ou lista vazia ⇒ a seção continua oculta ("endereço sem resposta ⇒ a seção some").

**Parâmetros** (nome, rótulo, default):

| Nome | Rótulo | Default |
| --- | --- | --- |
| `endpoint` | Endereço https que responde no formato JSON newsapi | (vazio ⇒ `render` devolve `''`) |
| `title` | Título | (vazio oculta) |
| `viewOption` | Visualização (Lista/Cartões) | `list` |
| `pagesize` | Quantidade de artigos (3 a 100) | 12 |
| `query` | Palavra-chave ou frase de busca | — |
| `queryTitleOnly` | Buscar somente no título do artigo | 0 |
| `category` | Categoria (business/entertainment/general/health/science/sports/technology) | (vazio = todas) |
| `country` | País (mesmas ~54 opções do original) | ALL (não envia) |
| `language` | Idioma (mesmas 13 opções do original) | all (não envia) |
| `sources` | Fontes (ids newsapi por vírgula, até 20) | — |
| `domains` / `excludeDomains` | Domínios incluídos/excluídos (vírgula) | — |

Endereço montado: `endpoint` + `URLSearchParams` com `q` (ou `qInTitle`), `category`, `country`, `language`, `sources` (máx. 20, limite do original), `domains`, `excludeDomains`, `pageSize` — só os preenchidos ("ALL"/"all" não são enviados).

**`bind`:** uma busca por instância com `credentials: 'omit'`, `Accept: application/json` e tempo-limite de 10 s (`AbortController`); monta os itens — imagem **somente `https:`** (sem imagem ⇒ bloco neutro, sem asset externo), link do título em nova aba com `rel="noopener noreferrer"`, fonte = `source.name` (fallback `author`, fallback "—"), data em pt-BR (`Intl.DateTimeFormat`, ex.: "1 de dezembro de 2026") — e só então revela a raiz. A limpeza devolvida ao host aborta a busca pendente.

**O que muda em relação ao original:**
- **Sem apiKey** (o original exigia e usava o proxy CORS público `api.allorigins.win` + `encodeURIComponent` da URL inteira): aqui o endereço configurado é o endpoint (proxy corporativo), sem chamada à API de `sources` para popular o multi-select (lista de ids documentada no rótulo).
- Escolha de endpoint Top Headlines/All News ⇒ "adaptada": o endereço configurado já É o endpoint; os filtros preenchidos viram query params independentemente de qual endpoint o proxy sirva (a semântica de aceitação fica lá).
- Paginação do Material UI por `&page=` ⇒ "não se aplica": só a primeira página de resultados é exibida.
- Imagem default `news.jpg` do SPFx ⇒ "não se aplica": item sem imagem https mostra bloco neutro.
- `NoNews` card e Placeholder de configuração ⇒ "não se aplica": estados falho/vazio escondem a seção inteira.
- Data `moment().format("LL")` ⇒ `Intl.DateTimeFormat('pt-BR', { dateStyle: 'long' })` (mesmo formato sem dependência).
- Temas `[data-theme]`/Material ⇒ tokens `--mj-*` com fallback neutro.

_Origem: `samples/react-global-news-sp2019`._

## Pessoas (leitura do SharePoint)

### mod_mj_birthdays

#### O que faz

Mostra os próximos aniversários da equipe a partir de uma **lista do próprio site**, nos layouts **Cartões** (web part Birthdays do original) ou **Linha do tempo** (BirthdaysTimeline). Cada pessoa aparece com foto (ou iniciais), nome, cargo e apenas **dia e mês** — nunca o ano, nunca a idade. O dia de hoje recebe destaque com a mensagem própria; os demais ficam com a mensagem de "próximos".

#### De onde vêm os dados

- **No `bind`**, por SharePoint REST, apenas GET: `/_api/web/lists/getByTitle('<listTitle>')/items?$select=Id,Title,<email>,<aniversário>,<cargo>&$top=500&$orderby=<aniversário> asc` (`listItemsUrl`: aspas simples do título duplicadas e codificadas — título com apóstrofo não quebra a URL), com `Accept: application/json;odata=nometadata`, `credentials: 'same-origin'` e `AbortController` abortado na limpeza (o `AbortError` da limpeza não pinta estado de erro).
- A lista (default `Birthdays`) é a mesma estrutura do original: colunas internas `email`, `Birthday` (data), `JobTitle` — os nomes internos são parâmetros.
- O cálculo da janela ("próximos N dias", virada de ano, 29/02 em ano não bissexto → 01/03) acontece em funções puras (`parseBirthday`, `nextOccurrence`, `buildBirthdays`), testadas no Node — o original delegava parte ao filtro do Graph. A consulta traz até 500 itens e o filtro é no cliente.
- Foto: `<webUrl>/_layouts/15/userphoto.aspx?size=M&accountname=<e-mail codificado>`; sem e-mail, iniciais.
- Fora do SharePoint (`webUrl = '/'`) o `bind` não tenta buscar e a seção permanece no estado vazio.
- Falha (403/404/rede): mensagem discreta do próprio módulo ("Não foi possível carregar os aniversários agora."), sem stack trace.

#### Parâmetros

| Nome | Rótulo | Default |
| --- | --- | --- |
| `title` | Título próprio da seção (vazio oculta) | `''` |
| `layout` | Layout: `cards` (Cartões) ou `timeline` (Linha do tempo) | `cards` |
| `listTitle` | Título da lista do site | `Birthdays` |
| `fieldNameEmail` | Nome interno do campo de e-mail | `email` |
| `fieldNameBirthday` | Nome interno do campo de data de aniversário | `Birthday` |
| `fieldNameJobTitle` | Nome interno do campo de cargo | `JobTitle` |
| `numberDays` | Janela de próximos dias (1 a 60) | `30` |
| `pageSize` | Aniversariantes por página (6 a 12) | `6` |
| `gridHeight` | Altura da área dos cartões em px (400 a 800) | `600` |
| `todayBirthdaysMessage` | Mensagem dos aniversariantes de hoje | `Congratulations !` |
| `upcomingBirthdaysMessage` | Mensagem dos próximos aniversariantes | `Upcoming Birthdays` |
| `noBirthdaysMessage` | Mensagem sem aniversários | `No Upcoming Birthdays` |
| `todayBirthdaysColor` | Cor do texto da mensagem de hoje (`#rgb`, `#rrggbb`, `rgb()`, `rgba()`) | `''` (token) |
| `upcomingBirthdaysColor` | Cor do texto da mensagem de próximos | `''` (token) |
| `todayImage` | URL da imagem de fundo dos cartões de hoje | `''` (neutro) |
| `upcomingImage` | URL da imagem de fundo dos cartões de próximos | `''` (neutro) |

#### O que muda em relação ao original

- Uma web part only (`Birthdays`) tinha `pageSize`/`gridHeight`/imagens de fundo/mensagens coloridas; a outra (`BirthdaysTimeline`) só título/janela/mensagens. Aqui um módulo único com `layout`.
- A fonte mudou de "lista na raiz do tenant via Microsoft Graph" para "lista do próprio site via SharePoint REST" (não há token Graph fora do SPFx) — a lista deixa de ser um requisito do tenant e passa a ser criada no site.
- O upload de imagem de fundo (FilePicker que gravava em SiteAssets) virou parâmetro de URL validado por `safeUrl` — a imagem é publicada na mídia do site e a URL colada no painel.
- Cores de mensagem: swatch picker virou campo de texto com validação estrita (`#rgb`/`#rrggbb`/`rgb()`/`rgba()`); inválido cai no token neutro.
- Fonte "Dancing Script" era carregada de CDN (`fonts.googleapis.com`) — rede aqui permite apenas o próprio site, então o CSS usa `'Segoe Script', cursive` com fallback.
- `LivePersona`, temas do Teams, cache em `localStorage`, Azure Function de sincronização com AAD e edição inline do título não se aplicam fora do SPFx/Graph.
- A data exibida é sempre **dia de mês** ("24 de dezembro") ou "TODAY" para hoje — o original usava `do MMMM` que incluía o ordinal inglês; em pt-BR só dia/mês.

_Origem: `samples/react-modern-birthdays`._

### mod_mj_org_chart

#### O que faz

Monta o organograma do usuário atual: a cadeia de gerentes acima (mais antigo no topo), o usuário em destaque e os subordinados diretos abaixo, com o contador "Subordinados diretos (N)". Cada pessoa mostra foto (ou iniciais), nome e cargo; clicar abre a página de perfil dela.

#### De onde vêm os dados

- Perfis de usuário do SharePoint, somente leitura via REST:
  - `GET /_api/SP.UserProfiles.PeopleManager/GetMyProperties` — usuário atual (com `ExtendedManagers` e `DirectReports`);
  - para cada conta: `GET /_api/SP.UserProfiles.PeopleManager/GetPropertiesFor(accountName=@v)?@v='<conta>'` — aspas simples do valor duplicadas e o valor codificado.
- Campos usados: `DisplayName`, `Title` (cargo), `PictureUrl`/`userphoto.aspx` (foto), `PersonalUrl`/`UserUrl` (link do perfil), `ExtendedManagers`, `DirectReports`.
- Limite de **50 pessoas** (1 usuário + gerentes + subordinados), cortado nas listas de contas antes das buscas individuais. A prioridade é **gerentes primeiro**: com G gerentes e R subordinados, o organograma mostra min(G, 49) gerentes e, com o que sobra do orçamento (50 − 1 − gerentes mantidos), os primeiros subordinados da lista — por exemplo, 45 gerentes + 20 subordinados resultam em 45 gerentes e 4 subordinados.
- Fora do SharePoint (`webUrl = '/'`) não busca nada; falha/permissão negada mostra "Não foi possível montar seu organograma agora.".
- Rede: apenas GET ao próprio site, `AbortController` abortado na limpeza do `bind`; sem `localStorage`, sem canvas/base64 de fotos.

#### Parâmetros

| Nome | Rótulo | Default |
| --- | --- | --- |
| `title` | Título próprio da seção (vazio oculta) | `Meu organograma` |

#### O que muda em relação ao original

- **Presença e `refreshInterval` não se aplicam**: presença (`getPresencesByUserId`) só existe no Microsoft Graph; o parâmetro e o `setInterval` de renovação não são portados — fora do SPFx não há token Graph.
- Foto: o original convertia para base64 e guardava em `localStorage` (por id AAD); aqui o `img` aponta direto para `PictureUrl` ou `userphoto.aspx` — sem cache persistente de dado pessoal.
- A montagem da árvore (`buildTree`, `accountsToFetch`) é função pura testada com fixtures fictícias; o `bind` só busca e pinta.
- Temas Teams/dark/contrast viram tokens `--mod-*` com fallback neutro; o título editável inline no original vira parâmetro do painel.

_Origem: `samples/react-modern-organization-chart`._

### mod_mj_group_viewer

#### O que faz

Explora os **grupos do SharePoint do site atual**: campo de busca (não diferencia maiúsculas nem acentos), lista de resultados, e ao escolher um grupo mostra os detalhes (nome, descrição, proprietário, número de membros), a lista de membros (nome e e-mail) e o botão **Exportar CSV** que baixa `membros-<grupo>.csv` (UTF-8 com BOM, campos entre aspas, aspas duplicadas e prefixo `'` em valores que começam com `=`, `+`, `-` ou `@` contra injeção de fórmula).

#### De onde vêm os dados

- Grupos: `GET /_api/web/sitegroups?$select=Id,Title,Description,OwnerTitle`, carregados uma vez no `bind` e filtrados no cliente enquanto se digita (função pura `filterGroupsClientSide`).
- Membros do grupo escolhido: `GET /_api/web/sitegroups(<id>)/users?$select=Id,Title,Email,PrincipalType`, carregados sob demanda pelo botão **Ver membros**. Na seleção, a contagem fica em reticências até os membros carregarem.
- **Filtro de membros**: campo de texto que filtra a lista carregada por nome ou e-mail, sem diferenciar maiúsculas nem acentos (função pura `filterMembers`) — o "Search Members..." do ListView original.
- Apenas GET, `Accept: application/json;odata=nometadata`, `credentials: 'same-origin'`, `AbortController` abortado na limpeza.
- Fora do SharePoint (`webUrl = '/'`) não busca; falha mostra "Não foi possível carregar os grupos do site agora."

#### Parâmetros

| Nome | Rótulo | Default |
| --- | --- | --- |
| `title` | Título próprio da seção (vazio oculta) | `''` |
| `description` | Texto de apoio exibido abaixo do título (vazio oculta) | `''` |

#### O que muda em relação ao original

- **Grupos do Azure AD via Graph → grupos do site via SharePoint REST** (não há token Graph fora do SPFx). O parâmetro `aadGroupId` (dropdown de grupos AAD) não se aplica — a escolha do grupo passou a ser na própria interface, como o fluxo real do sample.
- O `Panel` modal de membros do Fluent virou uma área na própria seção (o MiniJoomla não tem Panel); a contagem de membros segue visível como o header do painel original (`<grupo> - Members (N)`).
- O `ListView` do PnP virou tabela HTML simples (grupos e membros), e o filtro de membros "Search Members..." foi portado como campo de texto (`filterMembers`, sem acento/caixa).
- CSV: `react-csv`/`CSVLink` virou Blob UTF-8 com BOM + proteção contra injeção de fórmula (`'` antes de `=`, `+`, `-`, `@`); nome do arquivo `membros-<grupo>.csv` (o original usava `<grupo>-Members.csv` — o novo nome segue a ordem da frente e o idioma do site).
- `console.log` de grupos/membros removido (dado pessoal não vai ao console).

_Origem: `samples/react-graph-groupviewer`._
