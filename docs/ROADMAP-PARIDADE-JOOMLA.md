# Roadmap: o que falta do Joomla no MiniJoomla

Situação: **proposta**, com o escopo decidido pelo usuário em 11/12/2026. A ordem de execução e cada item ainda
passam por plano próprio e aprovação antes de virar código.

## 1. Base da comparação

- **Joomla:** cópia de referência em `web-devs/JOOMLA` (6.2.1). Tem 36 componentes no painel, 25 módulos de site e 23
  grupos de plugins.
- **MiniJoomla:** 0.21.0, com a Linha de colunas. Tem:
  - 11 componentes no painel: `com_categories`, `com_config`, `com_content`, `com_installer`, `com_media`,
    `com_menus`, `com_minijoomla`, `com_modules`, `com_plugins`, `com_tags` e `com_templates`;
  - 17 módulos nativos;
  - os plugins de conteúdo `emailcloak`, `loadmodule`, `pagebreak` e `pagenavigation`, mais o de dados de exemplo.
- **Equivalência** quer dizer o mesmo conceito, fluxo e resultado para quem usa, não cópia do código PHP (ver
  `docs/ESTADO.md`). O MiniJoomla roda dentro do SharePoint. Por isso algumas peças do Joomla não fazem sentido, e
  outras precisam de um desenho próprio.
- **ACL** (controle de acesso por grupos e níveis de visualização) também fica fora do roadmap, por decisão do
  usuário (seção 3).

## 2. Princípios que valem para todos os itens

1. **Um plano por item**, com decisões justificadas, antes de qualquer código, no modelo de
   `docs/PLANO-LINHA-DE-COLUNAS.md`.
2. **Tudo é configurável pelo painel.** Textos, imagens e opções não ficam fixos no código.
3. **Site e painel sempre na mesma versão do MiniJoomla.** Cada release é imutável e tem rollback documentado.
4. **Sem chaves de API nem segredos.** Dados de pessoas vêm do próprio SharePoint, como já fazem o Organograma e os
   Aniversariantes. Tarefas agendadas e leitura de fontes externas ficam com o Power Automate, usando só conectores
   padrão.
5. **Visitantes nunca ganham permissão de escrita nas listas de conteúdo.** Quando um recurso precisar gravar algo
   do visitante, a gravação vai para uma lista própria, com permissão mínima.
6. **Gates de qualidade:**
   - testes automatizados;
   - revisão independente;
   - aceite pelo DOM no site real a 1920×1080;
   - documentação: contrato em `docs/CONTRATOS.md` e manual de uso quando houver tela nova.

## 3. Fora do roadmap (decisão do usuário em 11/12/2026)

Estes itens **não serão implementados**. A coluna da direita registra como a necessidade é atendida hoje, quando é.

| Item do Joomla | Como a necessidade é atendida |
| --- | --- |
| ACL: grupos de usuários, níveis de acesso e permissões por item | Permissões do próprio SharePoint: quem acessa o site e cada página (inclusive `Administrator.aspx`) e quem lê ou edita cada lista |
| Fluxo de aprovação (`com_workflow`) | Decisão do usuário: não haverá estágios de aprovação |
| Bloqueio de edição (`com_checkin`) | O painel detecta conflito ao salvar (ETag) e não sobrescreve a edição de outra pessoa |
| Check-in global | Não se aplica: não há bloqueio de edição |
| Multilíngue (`com_languages`, associações, filtro e seletor de idioma) | O site é em pt-BR; o artigo mantém o campo "Idioma" e o atributo `lang` |
| Mensagens privadas (`com_messages`) | Teams e Outlook |
| Modelos de e-mail (`com_mails`) | Não há envio de e-mail pelo site; quando preciso, o Power Automate envia |
| Privacidade/LGPD (`com_privacy`) | Decisão do usuário. As obrigações de proteção de dados continuam valendo para o que o site gravar (ver R-06) |
| URLs amigáveis (SEF) | As rotas `#/` dentro das páginas do SharePoint são o desenho do produto |
| Registro de ações para auditoria (`com_actionlogs`) | Versões dos itens das listas e auditoria do Microsoft 365 |
| Agendador de tarefas (`com_scheduler`) | Fluxos agendados do Power Automate |
| Tours guiados (`com_guidedtours`) | Manuais em `docs/` |
| Informações do sistema (`com_admin`) | Não se aplica: o "servidor" é o SharePoint |
| Mensagens pós-instalação | Não se aplica |
| Atualizador do Joomla (`com_joomlaupdate`) | Releases imutáveis publicadas pelo `deploy-sharepoint`, com rollback |
| Limpeza de cache | Não se aplica: o cache é do SharePoint e do navegador, e cada release tem pasta própria |
| Atualização automática de extensões | Manual: registrar a raiz nova e usar "Descobrir → Atualizar" |
| API REST (webservices) | O MiniJoomla lê e grava as listas do SharePoint diretamente |

O módulo de **troca de idioma** (`mod_languages`) sai junto com o multilíngue.

## 4. Itens do roadmap

**Esforço é relativo:**
- **P:** uma rodada de programador e revisor;
- **M:** duas ou três rodadas, ou duas frentes paralelas;
- **G:** plano próprio em fases, como a Linha de colunas.

| Id | Item | Joomla | Esforço | Depende de |
| --- | --- | --- | --- | --- |
| R-01 | Sobreposição de layouts e layouts alternativos | overrides em `html/` do template | G | — |
| R-02 | Templates filhos | child templates | M | R-01 (desejável) |
| R-03 | Histórico de versões | `com_contenthistory` | M | — |
| R-04 | Campos personalizados | `com_fields` + plugins de campos | G | — |
| R-05 | Botões extras do editor | plugins `editors-xtd` | P a M | R-04 para "inserir campo" |
| R-06 | Registro de visitas (fundação) | sem equivalente direto | M | validação de governança |
| R-07 | Últimos usuários | `mod_users_latest` | P | R-06 |
| R-08 | Quem está online | `mod_whosonline` | M (com prova de conceito) | R-06 |
| R-09 | Mais lidos | `hits` + `mod_articles_popular` | P | R-06 |
| R-10 | Estatísticas | `mod_stats` | P | R-06 (para visitas) |
| R-11 | Votação nos artigos | `plg_content_vote` | P a M | R-06 (modelo de permissão) |
| R-12 | Feeds externos | `com_newsfeeds` + `mod_feed` | G | — |
| R-13 | Busca inteligente | `com_finder` + `mod_finder` + plugins de indexação | G | — |
| R-14 | Redirecionamentos | `com_redirect` | M | — |
| R-15 | Contatos | `com_contact` | M | — |
| R-16 | Banners | `com_banners` + `mod_banners` | M | R-06 (para cliques) |
| R-17 | Página externa embutida | `com_wrapper` + `mod_wrapper` | P | — |
| R-18 | Imagem aleatória | `mod_random_image` | P | — |
| R-19 | RSS do próprio site | `mod_syndicate` | M | — |
| R-20 | Acessibilidade na edição e na navegação | plugins `jooa11y` e `skipto` | P | — |
| R-21 | Metadados e schema.org na página | plugins `schemaorg` e SEO do host | P | **reavaliar o valor** |

### R-01 — Sobreposição de layouts e layouts alternativos

- **No Joomla:** o template pode trocar o HTML de qualquer componente ou módulo pondo um arquivo em `html/`. Também
  pode oferecer **layouts alternativos**, que o administrador escolhe por módulo ou por item de menu.
- **Hoje no MiniJoomla:** para mudar o HTML de um componente é preciso mexer no núcleo ou contornar com CSS no
  template.
- **Proposta:**
  - o pacote do template declara sobreposições, cada uma uma função de desenho para uma view de componente ou um
    módulo;
  - o núcleo consulta a sobreposição antes do desenho padrão;
  - layouts alternativos aparecem como opção "Layout" no formulário do módulo e no item de menu.
- **Justificativa:** é a continuação direta da Linha de colunas. O template passa a adaptar a apresentação sem nova
  versão do núcleo, e cada layout alternativo é escolhido no painel.
- **Riscos:**
  - a sobreposição recebe os mesmos dados do desenho padrão e precisa seguir o mesmo contrato de escape. Os testes
    devem provar que uma sobreposição não escapa texto do painel de forma diferente do padrão;
  - a revisão de template pelo painel não aceita mudança de parâmetros. Sobreposições novas exigem nova versão do
    template, a menos que o plano decida de outra forma.

### R-02 — Templates filhos

- **No Joomla:** um template filho herda tudo do pai e sobrescreve só CSS, parâmetros e layouts.
- **Proposta:** um pacote pequeno que referencia o template pai (chave e versão) e acrescenta CSS, sobreposições
  (R-01) e, a avaliar, posições.
- **Justificativa:** permite ajustes locais sem republicar o CAMAP-V3 inteiro, e uma variação de visual por página
  ou seção sem copiar o template.
- **Riscos:** compatibilidade quando o pai muda de versão. O filho precisa declarar a faixa de versões do pai que
  aceita.

### R-03 — Histórico de versões

- **No Joomla:** comparar versões de artigos, categorias e módulos e restaurar uma delas.
- **Proposta:**
  - usar o **controle de versões das próprias listas do SharePoint** (`/_api/…/items(id)/versions`);
  - no painel, um botão "Versões" no editor, com a lista de versões (data e autor), a comparação de campos e
    "Restaurar";
  - restaurar grava os valores antigos como **versão nova**, sem apagar histórico.
- **Pré-requisito:** confirmar que o controle de versões está ligado nas listas do MiniJoomla e qual é o limite de
  versões.
- **Justificativa:** o dado já existe no SharePoint, então custa pouco e protege contra edição errada.

### R-04 — Campos personalizados

- **No Joomla:** campos extras (texto, lista, data, URL, mídia, usuário…), organizados em grupos, por categoria, com
  valor em cada artigo, exibidos no artigo e usáveis em módulos.
- **Proposta:**
  - cadastro de campos no painel: tipo, rótulo, categorias em que vale, obrigatório e padrão;
  - os valores ficam no próprio artigo, em `attribsJson`, para não criar outra lista;
  - exibição no artigo, por padrão ou pela sobreposição de R-01, e acesso pelos módulos via contexto.
- **Justificativa:** hoje cada informação estruturada nova vira texto livre ou exige mudar o código.
- **Riscos:** mudar o tipo de um campo que já tem valores exige migração. O plano precisa definir as regras, como o
  painel já faz com os parâmetros de módulo.

### R-05 — Botões extras do editor

- **No Joomla:** botões abaixo do editor para inserir link de artigo, módulo, campo, quebra de página e "Leia mais".
- **Hoje no MiniJoomla:** o editor já tem imagens, links e "Leia mais".
- **Proposta:** seletores no TinyMCE para:
  - **link de artigo:** busca por título;
  - **módulo ou posição:** insere `{loadmodule}`/`{loadposition}` sem digitar a sintaxe;
  - **quebra de página:** `pagebreak`;
  - **campo personalizado:** depende de R-04.

### R-06 — Registro de visitas (fundação)

**Por que é uma fundação:** últimos usuários (R-07), quem está online (R-08), mais lidos (R-09), estatísticas (R-10),
votação (R-11) e cliques de banners (R-16) dependem de saber **quem visitou o quê e quando**. O Joomla tira isso do
próprio servidor. No SharePoint, o site precisa registrar.

- **Identidade:** todo visitante está autenticado no SharePoint. O site obtém o usuário atual por
  `/_api/web/currentuser` (nome, login e e-mail), sem permissão extra e sem chave de API. A foto vem pelo mesmo
  caminho já usado pelo Organograma.
- **Onde gravar:** listas próprias, separadas das listas de conteúdo:
  - **`MiniJoomlaVisitantes`:** um item por pessoa, atualizado a cada visita, com primeira visita, última visita,
    última rota e contagem;
  - **leituras de artigo:** um item por pessoa e artigo, para "mais lidos" contar leitores distintos sem disputa de
    escrita no mesmo contador.
- **Permissão:** o visitante pode **adicionar e editar só os próprios itens** nessas listas (permissão por item do
  SharePoint), nunca nas listas de conteúdo.
- **Volume:**
  - uma gravação por sessão para a visita e uma por artigo lido pela primeira vez;
  - colunas indexadas, porque as listas do SharePoint limitam consultas acima de 5.000 itens;
  - retenção com limpeza periódica por fluxo agendado do Power Automate.
- **Governança, antes de ir a produção:** registrar quem visitou e quando é tratamento de dado pessoal. Mesmo sem
  `com_privacy`, o plano deste item precisa da validação do responsável pelo site quanto a:
  - dados mínimos;
  - prazo de retenção;
  - quem pode ver, definido pelas permissões das listas no SharePoint, já que não haverá ACL no MiniJoomla;
  - aviso aos visitantes, se a política corporativa exigir.

  O Organograma e os Aniversariantes já mostram dados de pessoas vindos do SharePoint, mas não gravam comportamento
  de navegação: esse é o ponto novo.

### R-07 — Últimos usuários (particularidade definida pelo usuário)

- **No Joomla:** lista os últimos usuários **cadastrados** no site.
- **No MiniJoomla:** lista **quem passou pelo site**, porque todo visitante está autenticado no SharePoint. A lista
  sai de `MiniJoomlaVisitantes` (R-06), ordenada pela última visita.
- **Opções do módulo:**
  - quantidade;
  - período (hoje, 7 dias, 30 dias);
  - mostrar foto, cargo e área, pelos mesmos dados de pessoas do Organograma;
  - mostrar a data da visita.
- **Justificativa:** reaproveita a identidade que já existe e o padrão de dados de pessoas do Organograma.

### R-08 — Quem está online (particularidade definida pelo usuário, com prova de conceito)

- **No Joomla:** quem tem sessão ativa no site agora.
- **Opção A, presença do Microsoft Graph** (`/communications/getPresencesByUserId`):
  - exige um aplicativo registrado no Entra ID com consentimento do administrador do tenant e um token na página.
    Isso contraria o princípio 4 e depende de terceiros;
  - como o usuário observou, essa presença é o **status do Teams**, não a navegação no site.
- **Opção B, batimento do próprio site (recomendada):**
  - enquanto a aba do site está **visível** (Page Visibility API), o site atualiza "visto por último" no item do
    visitante em `MiniJoomlaVisitantes` (R-06) a cada N minutos, e para quando a aba fica oculta ou é fechada;
  - "online agora" = visto nos últimos M minutos;
  - mede exatamente o que o módulo promete: **gente navegando no site**.
- **Opção C:** B como fonte principal e A como selo extra, só se o tenant já tiver o consentimento.
- **Prova de conceito antes do plano:**
  - medir o volume de gravações com o público esperado e se o SharePoint responde com limitação (HTTP 429);
  - escolher N, de 3 a 5 min, e M, de 5 a 10 min;
  - confirmar que a gravação não atrasa a navegação.
- **Opções do módulo:** quantidade, mostrar foto e mostrar total.

### R-09 — Mais lidos

- **Proposta:** módulo "Mais lidos" com período (7, 30, 90 dias), categoria e quantidade, contando **leitores
  distintos** registrados por R-06.
- **Justificativa:** no Joomla, a contagem de acessos sai do servidor. Aqui ela só existe com R-06. O módulo já foi
  deixado de fora antes por falta desse dado (`module-helpers.js`).

### R-10 — Estatísticas

- **No Joomla:** números do site (usuários, artigos, links, acessos) e dados do servidor.
- **Proposta:** módulo com totais de artigos, categorias e visitantes (dia, mês) e artigos lidos. Os dados de
  servidor não se aplicam.

### R-11 — Votação nos artigos

- **No Joomla:** nota de 1 a 5 por artigo.
- **Proposta:** um voto por pessoa e artigo, gravado numa lista própria com o mesmo modelo de permissão de R-06; a
  média aparece no artigo e pode ordenar módulos.
- **Riscos:** como em R-06, gravar a opinião de cada pessoa exige a mesma validação de governança.

### R-12 — Feeds externos (particularidade definida pelo usuário: incorpora Notícias globais)

**Notícias globais hoje** (`mod_mj_global_news`, pacote exemplos-spfx):
- **fonte:** um endereço, que pode ser JSON no formato newsapi, RSS 2.0 ou um caminho do próprio site;
- **filtros e ajustes:** busca no texto ou só no título, categoria, país, idioma, fontes, domínios incluídos e
  excluídos, nome da fonte, textos removidos do título e mensagem para conteúdo inválido;
- **como chega ao site:** o navegador não lê RSS de outros domínios. Por isso um fluxo do Power Automate lê o feed e
  grava o JSON em `SiteAssets/minijoomla/feeds/agencia-petrobras.json` (manual em
  `CAMAP-V3/docs/FLUXO-RSS-NOTICIAS-GLOBAIS.md`).

**O que o `com_newsfeeds` tem e Notícias globais não tem:**
- **cadastro de feeds no painel:** nome, alias, URL de origem, **categorias de feeds**, ordem, publicação
  agendada, número de itens, tempo de atualização, imagem e descrição do feed;
- **páginas próprias no site:** lista de categorias de feeds, lista de feeds de uma categoria e página de um feed
  com os itens;
- **itens de menu** para essas páginas;
- **módulo de feed** com opções de exibição do canal (título, descrição, imagem) e dos itens (descrição com limite
  de palavras).

**Proposta:**
1. **Cadastro de feeds** no painel, numa lista própria. As categorias usam o `com_categories` existente, com escopo
   "feeds".
2. **Um fluxo genérico do Power Automate**, só com conectores padrão, que:
   - percorre os feeds publicados do cadastro e grava um JSON por feed em `SiteAssets/minijoomla/feeds/<alias>.json`;
   - mantém o caminho atual `agencia-petrobras.json`, para nada quebrar;
   - tem o manual atualizado.
3. **Páginas do site**: `#/newsfeeds`, `#/newsfeeds/category/<alias>` e `#/newsfeed/<alias>`, com itens de menu.
4. **Módulo nativo "Feed"**, que lê um feed do cadastro e absorve os layouts, os filtros e a limpeza de títulos de
   Notícias globais.

**Migração:**
- a instância atual de Notícias globais continua funcionando até ser trocada pelo módulo nativo;
- a retirada do módulo do pacote exemplos-spfx é decisão posterior.

**Justificativa:**
- transforma um módulo isolado num componente completo;
- cada feed novo passa a ser só um cadastro no painel, em vez de um fluxo novo.

### R-13 — Busca inteligente

- **Hoje no MiniJoomla:** busca simples por texto literal, sem índice nem ranking.
- **Opção A, Busca do SharePoint** (`/_api/search/query`):
  - os itens das listas do MiniJoomla já são indexados pelo SharePoint, que entrega ranking, destaques, variações de
    palavras em português e filtro por permissão;
  - **avaliar primeiro:**
    - se as listas não estão excluídas da busca;
    - o atraso de indexação;
    - se os campos de texto do artigo entram no índice.
- **Opção B, índice próprio:** o painel gera um índice em JSON ao publicar. Dá controle total, mas exige escrever
  ranking e radicalização.
- **Proposta:** prova curta da opção A. Se ela servir, a página de busca e o módulo "Busca inteligente" usam a Busca
  do SharePoint, com filtros por categoria, tag e data.

### R-14 — Redirecionamentos

- **No Joomla:** redireciona URLs antigas para novas e registra os links quebrados.
- **Proposta:**
  - tabela de redirecionamentos no painel, de rota antiga para rota nova, aplicada pelo roteador do site antes do
    404. Exemplo: artigo com alias trocado, ou categoria removida;
  - opção de registrar as rotas que deram 404, que exige gravação do visitante (modelo de R-06).
- **Justificativa:** o alias automático da 0.17.38 e as renomeações já quebram links salvos em favoritos e e-mails.

### R-15 — Contatos

- **No Joomla:** diretório de contatos por categoria, com página e formulário de contato.
- **Proposta:**
  - diretório com os dados de pessoas do SharePoint, como no Organograma, mais campos próprios (função no projeto,
    assuntos de que cuida);
  - o formulário grava numa lista e um fluxo do Power Automate avisa o destinatário (não há envio de e-mail pelo
    site).
- **Justificativa:** sobreposição parcial com o Organograma. O plano deve definir o que é diretório e o que é
  hierarquia.

### R-16 — Banners

- **No Joomla:** anúncios com cliente, agenda, impressões e cliques.
- **Proposta:** cadastro de banners (imagem, link, período, categoria e peso) e módulo que alterna ou sorteia.
  Impressões e cliques usam R-06.

### R-17 — Página externa embutida

- **Proposta:** módulo e item de menu que mostram uma página externa num `iframe` com altura configurável.
- **Riscos:** só funciona com sites que aceitam ser embutidos e com as políticas do tenant. O painel deve avisar
  quando o destino recusar.

### R-18 — Imagem aleatória

- **Proposta:** módulo que sorteia uma imagem de uma pasta da Mídia, com link opcional.

### R-19 — RSS do próprio site

- **No Joomla:** feed RSS dos artigos de uma página.
- **Proposta:** uma página do MiniJoomla não pode servir XML. O painel gera um arquivo RSS por categoria em
  `SiteAssets` ao publicar ou alterar artigos, e o módulo mostra o link para ele.
- **Riscos:** o arquivo só reflete o que foi publicado pelo painel. Uma alteração feita direto na lista não atualiza
  o arquivo.

### R-20 — Acessibilidade na edição e na navegação

- **Proposta:**
  - verificador de acessibilidade no editor, que aponta imagem sem texto alternativo, salto de nível de título e
    contraste, antes de salvar;
  - link "Pular para o conteúdo" no site.
- **Justificativa:** reduz a lacuna de acessibilidade registrada em `docs/ESTADO.md`.

### R-21 — Metadados e schema.org na página (reavaliar)

- **No Joomla:** metadados e dados estruturados para buscadores.
- **No contexto atual:** o site é uma intranet, e a busca do SharePoint não executa o JavaScript das páginas, então
  metadados e schema.org gerados pelo MiniJoomla têm pouco efeito.
- **Recomendação:** manter como opção de baixa prioridade, ou retirar do roadmap por decisão do usuário.

## 5. Ordem proposta e por quê

| Onda | Itens | Por quê |
| --- | --- | --- |
| 1. Layout | R-01, R-02 | Continuam a Linha de colunas: o visual passa a mudar pelo painel e pelo template, sem nova versão do núcleo |
| 2. Conteúdo | R-03, R-04, R-05 | Protegem e enriquecem o trabalho de quem edita; R-03 é barato porque o SharePoint já guarda as versões |
| 3. Visitas | R-06 (com governança), R-07, R-09, R-10; prova de conceito de R-08 | Uma fundação serve vários módulos; a governança precisa vir antes de qualquer gravação |
| 4. Feeds | R-12 | Componente maior, que absorve Notícias globais; independe das ondas anteriores e pode ser adiantado |
| 5. Busca e navegação | R-13, R-14 | A prova da Busca do SharePoint define o tamanho de R-13 |
| 6. Complementos | R-08, R-11, R-15, R-16, R-17, R-18, R-19, R-20, R-21 | Valor menor ou dependência de ondas anteriores; podem entrar antes por pedido |

Cada onda pode ser reordenada pelo usuário. A ordem acima segue "o mais simples primeiro" e o reaproveitamento
entre itens.

## 6. Manutenção deste documento

- Ao aprovar ou concluir um item, marque aqui a situação e a versão em que entrou, e aponte o plano do item.
- Itens novos de paridade com o Joomla entram na seção 4. Exclusões decididas pelo usuário entram na seção 3, com a
  data.
