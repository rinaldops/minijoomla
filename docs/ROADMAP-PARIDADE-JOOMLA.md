# Roadmap: o que falta do Joomla no MiniJoomla

Situação (14/12/2026): R-01 foi integrado ao `main` (`6120bf7`) e enviado por SSH; seus estados de aceite continuam conforme o respectivo plano. A versão MiniJoomla 0.24.3, commit `6333f31`, foi publicada nas páginas vigentes; R-03 teve aceite funcional dedicado confirmado no artigo de teste 96. R-06 segue com fase 0 parcial, não implementado nem ativado. A fase 0 gravou somente listas dedicadas; o aceite R-03 gravou exclusivamente o artigo de teste 96 na categoria teste e restaurou seu baseline, preservando o histórico. Ver planos e recibos para limites; não inferir capacidades não observadas. 0.25 permanece fora desta alteração.

## 1. Base da comparação

- **Joomla:** cópia de referência em `web-devs/JOOMLA` (6.2.1). Tem 36 componentes no painel, 25 módulos de site e 23
  grupos de plugins.
- **MiniJoomla na base original desta comparação:** 0.21.0, com a Linha de colunas; a implementação R-01 foi publicada depois na 0.23.0 e integrada ao `main` (situação atual descrita no item R-01). Tem:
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
| Metadados e schema.org na página (plugins `schemaorg` e SEO do host) | Intranet: a busca do SharePoint não executa o JavaScript das páginas, então o ganho seria pequeno |

O módulo de **troca de idioma** (`mod_languages`) sai junto com o multilíngue.

## 4. Itens do roadmap

**Esforço é relativo:**
- **P:** uma rodada de programador e revisor;
- **M:** duas ou três rodadas, ou duas frentes paralelas;
- **G:** plano próprio em fases, como a Linha de colunas.

| Id | Item | Joomla | Esforço | Depende de |
| --- | --- | --- | --- | --- |
| R-01 | Sobreposição de layouts e layouts alternativos — implementado/publicado em 0.23.0, integrado ao `main` (`6120bf7`) e enviado por SSH; validação visual complementar isolada concluída; aceite integral Fiori/produção pendente | overrides em `html/` do template | G | — |
| R-02 | Templates filhos | child templates | M | R-01 (desejável) |
| R-03 | Histórico de versões — publicado em 0.24.3; aceite funcional dedicado do artigo de teste confirmado; fechamento Git pendente do push pelo coordenador; limites de retenção/paginação permanecem | `com_contenthistory` | M | — |
| R-04 | Campos personalizados | `com_fields` + plugins de campos | G | — |
| R-05 | Botões extras do editor | plugins `editors-xtd` | P a M | R-04 para "inserir campo" |
| R-06 | Registro de visitas (fundação) — fase 0 parcial; cross-user, índices e volume pendentes; não implementado/ativado | sem equivalente direto | M | — |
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

### R-01 — Sobreposição de layouts e layouts alternativos — implementação em 0.23.0, Git concluído, aceite Fiori/produção aberto

- **No Joomla:** o template pode trocar o HTML de qualquer componente ou módulo pondo um arquivo em `html/`. Também
  pode oferecer **layouts alternativos**, que o administrador escolhe por módulo ou por item de menu.
- **Antes do R-01:** para mudar o HTML de um componente era preciso mexer no núcleo ou contornar com CSS no
  template.
- **Desenho do R-01 (implementado em 0.23.0):**
  - o pacote do template declara sobreposições, cada uma uma função de desenho para uma view de componente ou um
    módulo;
  - o núcleo consulta a sobreposição antes do desenho padrão;
  - layouts alternativos aparecem como opção "Layout" no formulário do módulo e no item de menu.
- **Justificativa:** continuação direta da Linha de colunas: o template adapta a apresentação por pacote e cada layout
  alternativo pode ser escolhido no painel, sem alterar o renderer padrão.
- **Riscos:**
  - a sobreposição recebe os mesmos dados do desenho padrão e precisa seguir o mesmo contrato de escape. Os testes
    devem provar que uma sobreposição não escapa texto do painel de forma diferente do padrão;
  - a revisão de template pelo painel não aceita mudança de parâmetros. Sobreposições novas exigem nova versão do
    template, a menos que o plano decida de outra forma.

- **Estado e evidências (13/12/2026):** núcleo/painel R-01 publicados na
  0.23.0. `tmp/roadmap/validacao-final-temas/REVISAO.md` registra no topo
  `fd73a1c`/árvore `df43114` `npm test` com 178 aprovados, 0 ignorados, 0
  falhas e exemplos-spfx 218/218. Após integrar os créditos dos temas em
  `6061e06`, `CREDITOS-VALIDACAO.md` registra revisão sem alterações funcionais
  no runtime R-01 e 3 suítes de temas seletivas em 3 aprovados, 0 ignorados, 0
  falhas. Esses testes limitados pós-merge não equivalem a uma nova suíte
  completa. O candidato `r01demo` 0.1.1 foi validado/revisado sem mudar o
  template global `camap-v3`.
- **Integração Git e publicações posteriores:** R-01 foi integrado ao `main`
  (`6120bf7`) e enviado por SSH; os agregadores estão registrados em
  `b1c1be3` e `9619e72`. O MiniJoomla 0.24.0 foi publicado em 13/12/2026
  (`main` em `bc5aa5a`, documentação em `9d59ecd`); a 0.24.1 foi publicada
  depois no `main` em `7dec3ca`. O plano 0.25 em `d32bd64` permanece local no
  TimeClaude e não é release publicada. As páginas
  híbridas foram aposentadas em 13/12/2026: os recibos de header/footer abaixo
  são evidência histórica, não uma solicitação de nova publicação nem de
  `update-hybrid-pages`.
- **Validação visual/funcional isolada complementar concluída:** a execução
  Orca em `tmp/demo-r01-aceite/aceite-definitivo/capturas/2026-12-13T12-48-04-279Z/`
  produziu PNGs A/B/C/D/E distintos em 1920×1080/DPR1, com markers/assertions
  aprovados e screenshot associado ao único frame visível. Runtime veio do
  stage real 0.23.0, candidato 0.1.1; respostas de listas, catálogo/config,
  menu #20, módulo #41 e artigo #96 foram snapshots em memória com adapter
  GET-only, 40 GETs por cenário e zero escritas. Isso verifica seleção/composição
  nos clones, sem claim de persistência/readback adicional ou aceite Fiori em
  produção. Header/footer híbridos foram montados e tiveram critérios/markers
  verificados em frames separados. A captura D contém rótulo sobreposto para
  identificar o fallback de catálogo clonado.
- **Evidência funcional e visual:** os recibos iniciais A/C/D/E/híbridos
  continham verificações DOM, não prova por imagem. A forense
  `tmp/demo-r01-aceite/aceite-final-011/verificacao-capturas/causa-e-plano.md`
  confirmou que cinco PNGs históricos de B/C/D/E/híbrido tinham exatamente
  42.720 bytes e o mesmo SHA-256; mostravam uma captura de categoria e foram
  rejeitados como provas visuais dos cenários alegados. O problema foi o
  pipeline de captura não vincular o screenshot ao frame/estado DOM, não uma
  repetição de conteúdo por runtime.
- **B e baseline:** o diagnóstico `tmp/roadmap/diagnostico-grade/README.md`
  mostra que no cenário original #20 é filho de #19 Draft e por isso a
  composição filtra #20; causa de elegibilidade operacional, não defeito do
  seletor. Um novo B foi capturado com clone temporário de menu elegível
  (`parentId:null`, path com `viewLayout=grade`) e query hostil; sidecar comprova
  grade, grid, menu raiz, módulo compacto, frame visível e screenshot ligado ao
  frame. A captura foi read-only em janela com escolhas temporárias por
  contrato, depois restauradas; não representa persistência do valor. O
  harness local GET-only anterior falhou antes dos cenários, conforme seu
  `STATUS-EXECUCAO.md`; a nova execução datada acima é a captura funcional/
  visual isolada concluída com clones em memória.
  Não se alterou o template global nem #19. TimeClaude confirmou por
  leitura, sem nova escrita, o baseline #20 `parentId:19`/`/category/teste`
  (ETag 17) e #41 vazio (ETag 16). A confirmação foi leitura, não restauração
  feita pelo TimeClaude; escolhas prévias foram tratadas por recibos separados.
- **Diagnóstico ModuleLayout:** `diagnostico-modulelayout/diagnostico-final.md`
  não reproduziu defeito do mapper; distingue os valores em ETags `,10` e
  `,11`. `adendo-origem-etag.md` identifica a origem programática do token
  curto `"1"` no harness antigo, ressalvando que o payload bruto daquela
  execução não foi preservado.
- **Assinatura e limites:** a comparação externa
  `assinatura-pos-incidente-20` vs `pad-pos-r01-011` foi conferida diretamente
  e registrou 11/11 medidas iguais; a validação isolada acima cobre as imagens
  A–E do candidato. O cartão estreito e o resultado CSS do demo são propriedades
  do pacote de demonstração, não defeito de runtime nem alegação de acabamento
  estético final do CAMAP-V3. Não houve overflow global na página-base anterior.
  A validação funcional/visual complementar isolada está concluída, mas não é
  validação independente do Fiori real nem prova de gravação/persistência dos
  clones. O aceite integral em produção/Fiori segue pendente. O fechamento
  Git/integração no `main` está concluído conforme os commits indicados acima;
  recibos/readbacks remotos e a assinatura continuam como evidência
  complementar separada.
- **Contrato/rollback:** layout de módulo usa coluna `ModuleLayout`, nunca
  `settingsJson`; a versão de rollback anterior é 0.22.0 e conserva a coluna
  aditiva. Apenas rollback até 0.21.0 requer desativar antes a instância
  "Menu principal" id 40, como registrado em `docs/ALINHAMENTO-EQUIPES.md`.

### R-02 — Templates filhos

- **No Joomla:** um template filho herda tudo do pai e sobrescreve só CSS, parâmetros e layouts.
- **Proposta:** um pacote pequeno que referencia o template pai (chave e versão) e acrescenta CSS, sobreposições
  (R-01) e, a avaliar, posições.
- **Justificativa:** permite ajustes locais sem republicar o CAMAP-V3 inteiro, e uma variação de visual por página
  ou seção sem copiar o template.
- **Riscos:** compatibilidade quando o pai muda de versão. O filho precisa declarar a faixa de versões do pai que
  aceita.

### R-03 — Histórico de versões

- **Estado (14/12/2026):** 0.24.3 publicada pelo publisher oficial em `Default.aspx` e `Administrator.aspx` com FullBleed; readback 293/293 arquivos e páginas confirmou a release nas duas. O aceite na UI Orca/Fiori foi realizado no artigo de teste 96: comparação por campos, confirmação nativa da restauração dedicada da versão 1.0 com snapshot ETag `...,7`, readback independente em `...,8`, versão atual 8.0, baseline de título/alias/categoria e versões 1.0–8.0 preservadas. A ação funcional está confirmada; o fechamento Git da publicação aguarda push pelo coordenador. Este ensaio de um item não prova retenção máxima, paginação ampla nem cobertura universal dos valores de artigos. Ver [`PLANO-R-03.md`](PLANO-R-03.md) e evidências sanitizadas em `tmp/roadmap/r03-publicacao-recuperada/0243/FINAL.md`/`journal.jsonl`.

- **No Joomla:** comparar versões de artigos, categorias e módulos e restaurar uma delas.
- **Proposta:**
  - usar o **controle de versões das próprias listas do SharePoint** (`/_api/…/items(id)/versions`);
  - no painel, um botão "Versões" no editor, com a lista de versões (data e autor), a comparação de campos e
    "Restaurar";
  - restaurar grava os valores antigos como **versão nova**, sem apagar histórico.
- **Fase 0 e aceite:** a fase 0 usou a lista dedicada e não alterou as listas finais. O aceite 0.24.3 usou somente o item de teste 96 na categoria de teste; preflight/recibos e readback constam no plano R-03. Não extrapolar esse caso para volume/retention/paginação ampla.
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

- **Estado (13/12/2026):** fase 0 parcial nas duas listas dedicadas `R06-Prova-Visitantes`/`R06-Prova-Leituras`, conforme `tmp/roadmap/fase0-r03-r06/journal.json`; `AuthorId` sintético conferido e `ReadSecurity=1`/`WriteSecurity=2` relido nelas. Teste com duas contas, efetividade cross-user, índices, concorrência e volume >5.000/custo permanecem pendentes. Não implementado nem ativado; listas finais de conteúdo intocadas. Ver [`PLANO-R-06.md`](PLANO-R-06.md).

**Por que é uma fundação:** últimos usuários (R-07), quem está online (R-08), mais lidos (R-09), estatísticas (R-10),
votação (R-11) e cliques de banners (R-16) dependem de saber **quem visitou o quê e quando**. O Joomla tira isso do
próprio servidor. No SharePoint, o site precisa registrar.

- **Identidade (contrato proposto, ainda sem implementação):** o host obterá `Id,Title` por
  `/_api/web/currentuser`; o registro deverá usar o `AuthorId` nativo atribuído pelo SharePoint como autoridade. Não
  persistir login, e-mail ou foto; `session.name`/`Title` será somente apresentação.
- **Onde gravar:** listas próprias, separadas das listas de conteúdo:
  - **`MiniJoomlaVisitantes`:** um item por pessoa, atualizado a cada visita, com primeira visita, última visita,
    última rota e contagem;
  - **leituras de artigo:** um item por pessoa e artigo, para "mais lidos" contar leitores distintos sem disputa de
    escrita no mesmo contador.
- **Permissão:** contrato aprovado de **adicionar, editar somente os próprios e ler todos** nas listas dedicadas,
  por permissões nativas SharePoint; a efetividade cross-user ainda não foi comprovada. Nunca conceder escrita nas listas de conteúdo.
- **Volume:**
  - contrato proposto: uma gravação por carga para a visita e uma por artigo lido pela primeira vez;
  - índices/consultas e comportamento acima de 5.000 itens continuam pendentes; a fase 0 não comprovou elegibilidade nem escala real;
  - retenção com limpeza periódica por fluxo agendado do Power Automate é proposta, não configuração existente nem garantia de limite de volume.
- **Privacidade/governança:** decisão aprovada de não criar etapa/gate adicional para esta frente; a fase 0 verifica
  somente viabilidade técnica de SharePoint, autoria, permissões e consultas.
- **Quem vê os dados:** as permissões das próprias listas no SharePoint, já que não haverá ACL no MiniJoomla.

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

## 5. Ordem proposta e por quê

| Onda | Itens | Por quê |
| --- | --- | --- |
| 1. Layout | R-01, R-02 | Continuam a Linha de colunas: o visual passa a mudar pelo painel e pelo template, sem nova versão do núcleo |
| 2. Conteúdo | R-03, R-04, R-05 | Protegem e enriquecem o trabalho de quem edita; R-03 é barato porque o SharePoint já guarda as versões |
| 3. Visitas | R-06, R-07, R-09, R-10; prova de conceito de R-08 | Uma fundação serve vários módulos |
| 4. Feeds | R-12 | Componente maior, que absorve Notícias globais; independe das ondas anteriores e pode ser adiantado |
| 5. Busca e navegação | R-13, R-14 | A prova da Busca do SharePoint define o tamanho de R-13 |
| 6. Complementos | R-08, R-11, R-15, R-16, R-17, R-18, R-19, R-20 | Valor menor ou dependência de ondas anteriores; podem entrar antes por pedido |

As ondas indicam agrupamento e precedência sugerida, não uma fila obrigatória. **R-03 e R-06 têm estados distintos registrados acima**; cada frente respeita os limites e dependências de seu plano. **Paralelize tudo o que for possível**,
inclusive planejamento, desenvolvimento e revisão de itens distintos, desde que as dependências sejam respeitadas e
uma frente não interfira na outra. Um item não precisa esperar o fechamento de outro item independente. Separe
worktrees e responsabilidades quando necessário; integre alterações compartilhadas de forma coordenada. Serialize
operações que disputem o mesmo estado, como publicação e aceite no site, e nunca execute duas suítes completas ao
mesmo tempo. Cada item continua sujeito ao seu plano aprovado e aos seus testes, revisão, aceite e rollback.

## 6. Manutenção deste documento

- Ao aprovar ou concluir um item, marque aqui a situação e a versão em que entrou, e aponte o plano do item.
- Itens novos de paridade com o Joomla entram na seção 4. Exclusões decididas pelo usuário entram na seção 3, com a
  data.
