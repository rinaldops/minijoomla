# Plano: nomes e estrutura únicos para todos os módulos do MiniJoomla e fim das páginas híbridas

Situação: **aprovado pelo usuário em 13/12/2026** (decisões na seção 8). Execução a partir da 0.24.1.

## Fechamento operacional — 15/12/2026

F1–F3 implementadas e validadas localmente, incluindo transferência dos testes
CAMAP e retirada das árvores antigas e do suporte híbrido. F4 executada:
0.25.0 no par público/painel, 376 arquivos verificados. F5 executada com ETags
e diários: 36 instâncias, 18 títulos, 23 registros reciclados e 10 raízes
antigas presentes no inventário retiradas (o diagnóstico inicial previa nove).
F6 consolidada nos documentos canônicos e no CAMAP-V3.

MiniJoomla 197/197 sem skips/falhas e template CAMAP 13/13. As 15 rotas atuais
carregaram sem erro, mas a paridade geométrica integral não foi certificada:
há diferença residual na rota Nosso Time. O template remoto continua 0.20.60;
a retirada híbrida dele está somente nas fontes locais. Commit/push e integração
final ao MAIN permanecem pendentes. Critérios de continuidade e rollback em
[OPERACAO-025.md](OPERACAO-025.md). O fechamento operacional não converte essas
pendências em aprovações implícitas.

## 1. Objetivo

O MiniJoomla passa a ser distribuído como **um único produto**, que o usuário parametriza como quiser. Para isso,
todos os módulos devem ter:

- **identificador** no padrão Joomla `mod_*`, sem marca de origem (nada de `camap-v3-` ou `mod_mj_`);
- **título** sugestivo, sem rótulos de origem ou de teste ("CAMAP V3 —", "(teste SPFX)");
- **local único**: `src/modules/mod_*/`, com a mesma estrutura de pastas dos nativos herdados do Joomla.

## 2. Diagnóstico (inventário real)

### 2.1 Três famílias, três convenções

| Família | Qtde | Onde está | Identificador gravado nas instâncias | Pasta/manifesto | Título no painel | Como chega ao site |
| --- | --- | --- | --- | --- | --- | --- |
| Nativos (herdados do Joomla) | 17 | `src/modules/mod_*/` (`mod_*.js`, `mod_*.xml`, `tmpl/`) | **kebab** (`articles-latest`, `custom-html`, `layout-row`...) | `mod_articles_latest`, `mod_custom`... | "Artigos — Mais recentes"... | dentro do núcleo |
| CAMAP V3 | 9 (8 instalados) | outro repositório: `CAMAP-V3/minijoomla-template/xml-packages/mod_camap_v3_*` | `camap-v3-hero`, `camap-v3-mission`... | `mod_camap_v3_*` | "CAMAP V3 — Hero"... | 8 raízes em `extensions-host.json` |
| Exemplos SPFx | 15 | `extensions/exemplos-spfx/modules/mod_mj_*` | `mod_mj_hero`, `mod_mj_glossary`... | `mod_mj_*` | "Hero", "Glossário"... (já amigáveis) | 1 raiz (grupo) |

Consequências:

- **Nenhuma família segue sozinha o padrão pedido:**
  - os nativos têm pasta `mod_*`, mas gravam chave kebab;
  - o CAMAP grava `camap-v3-*` e titula "CAMAP V3 —";
  - o SPFx grava `mod_mj_*`.
- **O "(teste SPFX)" não está nos tipos, está nos títulos das instâncias publicadas no site** (dado do site):
  - 18 instâncias, por exemplo "Glossário (teste SPFX)";
  - além delas, há instâncias de ensaio: 36 a 39 "Linha de colunas ... (teste)" e 41 "[R01-ACEITE]";
  - e títulos em inglês vindos dos dados de exemplo (2 "Archived Articles", 3 "Popular Tags", 4 "Similar Items",
    5 "Search").
- **Títulos repetidos ou próximos demais**, que confundem mesmo depois de tirar os prefixos:
  - **dois "Hero":** o do CAMAP é uma faixa institucional com textos próprios; o do SPFx é uma vitrine de artigos
    de uma categoria;
  - **"Rodapé" × "Rodapé institucional".**
  - **Cinco módulos de notícias:**
    - nativo "Artigos — Destaques";
    - "Faixa de notícias" (CAMAP);
    - "Feed de notícias", "Banner de notícias" e "Notícias globais" (SPFx).
  - **Cinco módulos de links:**
    - "Faixa de links úteis" (CAMAP);
    - "Links personalizados", "Links rápidos em grade", "Links rápidos em hierarquia" e "Links rápidos pro" (SPFx).
- **Descrições com rastros de origem:**
  - SPFx: "no estilo do exemplo SPFx react-…";
  - CAMAP: "desenho da seção .mission do modelo", "spec §4.3".
- **Duplicata legada:** `CAMAP-V3/minijoomla-template/extensions/camap-v3-*` (formato JSON antigo) convive com os
  `xml-packages`.

### 2.2 Dados de produção afetados (leitura de 13/12/2026)

- **27 registros na lista de extensões:** 4 plugins, 8 CAMAP e 15 SPFx.
- **36 instâncias.** As que mudam de chave:
  - 9 do CAMAP;
  - 18 do SPFx (o Botão aprimorado tem 4);
  - se os nativos também mudarem, mais 9: 2, 3, 4, 5, 6, 10, 36, 40 e 41.
- **`extensions-host.json`:** 10 de 10 raízes, sendo 8 do CAMAP, 1 do SPFx e a vaga dos Cards.
- **Mapas `moduleStyles`/`moduleStyleRevisions`:** uma entrada por chave de módulo com CSS.

### 2.3 Dependências dos nomes atuais

- **Template CAMAP-V3:** o CSS dele posiciona os módulos pelas **classes-raiz** (`.camap-v3-hero`, `.camap-v3-mission`,
  `.camap-v3-category-cards` etc., em `template.css:144-145`). Os módulos SPFx usam `.mod-mj-*` / `.mj-*`.
- **R-01 (Time GPT):** os layouts alternativos de módulo apontam para a **chave** do tipo (`module:<chave>`, em
  `template-layouts.js`). Um template com sobreposição para `articles-latest` deixa de valer se a chave mudar.
- **Núcleo:** os nativos têm os parâmetros em `module-catalog.js` (JS) e não no XML. Os XML do CAMAP e do SPFx são a
  fonte dos parâmetros deles. Hoje existem, portanto, duas fontes.
- **Testes:**
  - `tests/exemplos-spfx/*`;
  - os testes do CAMAP ficam no repositório CAMAP-V3;
  - `padrao-modulos-camap` precisa do checkout do CAMAP-V3.
- **Documentação:** `MODULOS-EXEMPLOS-SPFX.md`, a matriz CAMAP de `EXTENSOES.md` e `CAMAP-V3/AGENTS.md`.

## 3. Proposta de nomes

**Regra:**
- **identificador:** `mod_` + nome em inglês, em `snake_case`, como no Joomla;
- **título:** em português, dizendo **o que o módulo mostra**;
- **mesmo assunto:** quando há vários módulos do mesmo assunto, o título começa pelo assunto ("Notícias — …",
  "Links — …"), como os nativos já fazem ("Artigos — …").

O identificador é o que aparece no painel e nas instâncias. A classe CSS não muda nesta etapa (ver 5.2).

### 3.1 Nativos: título mantido, chave passa a ser o nome da pasta

| Chave atual | Novo identificador | Título |
| --- | --- | --- |
| `articles` | `mod_articles` | Artigos |
| `articles-latest` | `mod_articles_latest` | Artigos — Mais recentes |
| `articles-category` | `mod_articles_category` | Artigos — Categoria |
| `articles-news` | `mod_articles_news` | Artigos — Destaques |
| `articles-featured` | `mod_articles_featured` | Artigos — Destaque com imagem |
| `articles-categories` | `mod_articles_categories` | Artigos — Categorias |
| `articles-archive` | `mod_articles_archive` | Artigos — Arquivados |
| `related-items` | `mod_related_items` | Artigos — Relacionados |
| `tags-popular` / `tags-similar` | `mod_tags_popular` / `mod_tags_similar` | Tags — Populares / Similares |
| `custom-html` | `mod_custom` | HTML personalizado |
| `search` / `login` / `menu` | `mod_search` / `mod_login` / `mod_menu` | Busca / Login / Menu |
| `footer` | `mod_footer` | Rodapé — Direitos autorais |
| `layout-row` | `mod_layout_row` | Linha de colunas |
| `breadcrumbs` | `mod_breadcrumbs` | Breadcrumbs (vira tipo selecionável na trilha 2) |

### 3.2 CAMAP V3 → `src/modules`

| Atual | Novo identificador | Título |
| --- | --- | --- |
| `camap-v3-hero` | `mod_banner_hero` | Banner de destaque |
| `camap-v3-feature-band` | `mod_feature_band` | Faixa de apresentação (imagem e texto) |
| `camap-v3-mission` | `mod_quote_band` | Faixa de citação (missão, valores) |
| `camap-v3-category-cards` | `mod_category_cards` | Artigos — Cartões por categoria |
| `camap-v3-news-band` | `mod_news_band` | Notícias — Faixa de destaques |
| `camap-v3-links-band` | `mod_links_band` | Links — Faixa de links úteis |
| `camap-v3-footer` | `mod_footer_menu` | Rodapé — Institucional com menu |
| `camap-v3-page-toc` | `mod_page_toc` | Nesta página (sumário lateral) |
| `camap-v3-page-header` (não instalado) | `mod_page_header` | Cabeçalho de seção |

### 3.3 Exemplos SPFx → `src/modules`

| Atual | Novo identificador | Título |
| --- | --- | --- |
| `mod_mj_hero` | `mod_articles_showcase` | Artigos — Vitrine com imagem |
| `mod_mj_content_rollup` | `mod_content_rollup` | Artigos — Agregador com filtro |
| `mod_mj_news` | `mod_news_feed` | Notícias — Feed de artigos |
| `mod_mj_news_banner` | `mod_news_banner` | Notícias — Banner com lista lateral |
| `mod_mj_global_news` | `mod_news_external` | Notícias — Fonte externa (RSS/JSON) |
| `mod_mj_custom_links` | `mod_links_list` | Links — Lista colorida |
| `mod_mj_quick_links_grid` | `mod_links_grid` | Links — Grade de ícones |
| `mod_mj_quick_links_hierarchy` | `mod_links_tree` | Links — Árvore por categoria |
| `mod_mj_quick_links_pro` | `mod_links_styles` | Links — Cartões, botões ou lista |
| `mod_mj_enhanced_button` | `mod_button` | Botão |
| `mod_mj_glossary` | `mod_glossary` | Glossário |
| `mod_mj_mermaid` | `mod_diagram` | Diagrama (Mermaid) |
| `mod_mj_birthdays` | `mod_birthdays` | Pessoas — Aniversários |
| `mod_mj_org_chart` | `mod_org_chart` | Pessoas — Organograma |
| `mod_mj_group_viewer` | `mod_site_groups` | Pessoas — Grupos do site |

As descrições perdem as referências de origem e dizem, numa frase, o que é parametrizável. Exemplo: "Textos, imagem e
botão editáveis no painel; artigos vindos da categoria escolhida".

## 4. Estrutura-alvo (igual à do Joomla herdado)

```
src/modules/mod_<nome>/
  mod_<nome>.xml      manifesto: título, descrição, versão, parâmetros (ÚNICA fonte de parâmetros)
  mod_<nome>.js       entrada do módulo (render/bind), equivalente ao mod_<nome>.php
  tmpl/default.js     marcação (quando separável)
src/media/mod_<nome>/
  css/<nome>.css      folha própria, carregada só quando há instância na página
  js/, vendor/        bibliotecas do módulo (ex.: Mermaid), carregadas sob demanda
```

**Mudanças no núcleo para sustentar isso:**

1. **Carregamento sob demanda:**
   - o núcleo descobre os módulos de `src/modules` por um catálogo gerado no empacotamento;
   - importa cada módulo **só quando há instância dele na página** (`import()` dinâmico);
   - sem isso, todo visitante baixaria os 41 módulos e os 5,3 MB do Mermaid.
2. **CSS de módulo nativo:** o mesmo mecanismo de `moduleStyles`, mas com endereços da própria versão do núcleo.
   Não passa mais pelo `extensions-host.json`.
3. **XML como fonte única de parâmetros:** o `module-catalog.js` passa a ser gerado a partir dos XML. Isso elimina a
   duplicidade dos nativos e mantém a aba Avançado comum (`PADRAO-MODULOS.md`).
4. **Tabela de apelidos:**
   - chave antiga → nova (`camap-v3-hero` → `mod_banner_hero`, `articles-latest` → `mod_articles_latest`...);
   - aplicada ao ler instâncias, layouts (R-01), sobreposições de template, dados de exemplo e importações;
   - fica **permanente** (custo baixo), para que sites e pacotes antigos continuem funcionando.

## 5. Riscos e como tratá-los

| # | Risco | Tratamento |
| --- | --- | --- |
| 1 | **Migração de dados em produção:** 27 a 36 instâncias mudam de chave; 23 registros de extensão e 9 raízes saem | migração por ETag, com diário e releitura, na mesma janela da ativação; o núcleo novo já aceita as chaves antigas pelos apelidos, então a página nunca fica sem o módulo |
| 2 | **Rollback assimétrico:** depois de regravar as chaves, um núcleo antigo não desenha `mod_banner_hero` | ordem segura: (a) ativar o núcleo novo **sem** mexer nos dados, que funcionam pelos apelidos, e esse rollback é a troca de versão de sempre; (b) só depois regravar as chaves, com script reverso pronto e testado; (c) só por último remover raízes e registros |
| 3 | **Peso do núcleo:** +6 MB por versão no SiteAssets (as versões são imutáveis) | Mermaid como recurso compartilhado por versão de biblioteca, e não por versão do núcleo; demais módulos ~0,3 MB |
| 4 | **Fim do versionamento independente:** corrigir um módulo passa a exigir uma versão do núcleo | coerente com "produto único" e com a regra de versão única do site e do painel; o ganho operacional (sem troca de raízes) compensa |
| 5 | **Template CAMAP-V3** posiciona os módulos pelas classes `.camap-v3-*` | 1ª etapa **mantém as classes CSS** dos módulos (o identificador muda, a classe não); renomear classes, se desejado, vem depois, junto com uma versão do template |
| 6 | **R-01:** layouts e sobreposições apontam para chaves antigas | apelidos também na resolução de layouts; alinhar com o Time GPT antes de começar |
| 7 | **Confusão continua** se só os nomes mudarem: 2 banners, 5 de notícias, 5 de links | ver oportunidade 6.4 (consolidação), como decisão separada |
| 8 | **Proveniência e licenças:** o código do CAMAP vem de outro repositório (MIT do agregador); o Mermaid (MIT) entra no núcleo | registrar em `PROVENIENCIA.md` e `THIRD-PARTY-NOTICES.md`; MIT é compatível com a GPL do MiniJoomla |
| 9 | **Concorrência com o Time GPT no `main`** | começar depois do R-01 no `main` e da trilha 2; avisar cada commit |
| 10 | **Testes espalhados em dois repositórios** | os testes do CAMAP vêm para `tests/modules/`; `padrao-modulos-camap` deixa de depender do outro checkout |

## 6. Oportunidades

1. **Fim do limite de 10 raízes para módulos próprios:** as 9 raízes do CAMAP e do SPFx saem. A "vaga temporária dos
   Cards" e as trocas de raiz a cada versão deixam de existir. As raízes ficam livres para extensões de terceiros.
2. **Uma publicação só:** módulos, templates e núcleo saem juntos, testados juntos, com rollback único.
3. **Parâmetros numa fonte única (XML)**, o que responde à pergunta do usuário "o que é parametrizável?":
   - o painel mostra exatamente o que o XML declara;
   - a descrição diz o que cada módulo puxa de artigos e categorias;
   - aproveitar para auditar textos fixos que ainda existam no código.
4. **Consolidação, em etapa posterior e por decisão do usuário:**
   - **notícias:** de 5 para 2 ou 3 módulos com "estilo de exibição", como o "Links — Cartões, botões ou lista" já faz;
   - **links:** os 4 do SPFx viram 1 com estilos (lista, grade, árvore, cartões);
   - **banners:** dois módulos distintos, "Banner de destaque" (textos próprios) e "Artigos — Vitrine";
   - **sem perda de dados:** os apelidos permitem consolidar depois.
5. **Faxina de conteúdo do site:**
   - tirar "(teste SPFX)" dos 18 títulos de instância;
   - traduzir os 4 títulos em inglês dos dados de exemplo;
   - decidir o destino das instâncias de ensaio 36 a 39 e 41.
6. **Dados de exemplo da distribuição** com os nomes novos, títulos em português e sem marcas.

## 7. Plano de execução (depois do R-01 no `main` e da versão 0.24.0)

| Fase | Entrega | Validação |
| --- | --- | --- |
| F0 | **Decisões do usuário** (seção 8) e congelamento da tabela de nomes | — |
| F1 | **Núcleo:** catálogo gerado dos XML, importação sob demanda, CSS de módulo nativo e tabela de apelidos (instâncias, layouts, dados de exemplo) | testes unitários; suíte completa |
| F2 | **Mover e renomear:** 24 módulos para `src/modules` / `src/media`, um commit por família (rollback por frente). Descrições limpas; classes CSS mantidas. Testes para `tests/modules/` | auditoria do padrão de módulos; testes de cada módulo |
| F3 | **Retirar `extensions/exemplos-spfx` e `CAMAP-V3/.../xml-packages`** (e o legado `extensions/camap-v3-*`). O CAMAP-V3 passa a guardar só o template | suíte completa; revisão independente |
| F4 | **Versão do núcleo (0.25.0) ativada sem mexer nos dados.** Assinatura das 11 rotas igual à anterior | aceite pelo DOM no FIORI 1920×1080 |
| F5 | **Migração de dados:** chaves das instâncias; depois os registros de extensão e as 9 raízes. Opcional: títulos "(teste SPFX)" | releitura por ETag; assinatura igual; script reverso testado antes |
| F6 | **Documentação:** `EXTENSOES.md`, `MODULOS-EXEMPLOS-SPFX.md` (vira catálogo único de módulos), `CAMAP-V3/AGENTS.md` e `ALINHAMENTO-EQUIPES.md` | — |

**Divisão:**
- F1 e F2 em frentes paralelas, com arquivos exclusivos por família;
- Programador e Testador no GLM 5.3, Revisor no GPT-6 Luna;
- F4 e F5 com a janela do site reservada com o Time GPT.

## 7A. Aposentadoria das páginas híbridas (decisão do usuário, 13/12/2026)

Com o MiniJoomla consolidado como produto único, o conceito de página híbrida deixou de existir. Eram páginas do
SharePoint com web parts nativas entre um MSE só de cabeçalho e outro só de rodapé. Os módulos substituem as web parts
dentro das páginas comuns do MiniJoomla.

| Etapa | Situação | Responsável |
| --- | --- | --- |
| Remover `SitePages/NossoTime.aspx` e `SitePages/SPFX.aspx` | feita pelo usuário em 13/12/2026 | usuário |
| Menu "Nosso Time" aponta para um artigo com os nomes da equipe | feita pelo usuário em 13/12/2026 | usuário |
| Publicação das versões sem a etapa `update-hybrid-pages` | a partir da 0.24.0 | Time-Claude |
| Retirar do núcleo os escopos `header`/`footer` | junto com a F1 deste plano | Time-Claude |
| Retirar dos templates `supportsHeader`/`headerPositions`/`supportsFooter`/`footerPositions` (Cassiopeia, Corporativo, Criativo, CAMAP-V3) | junto com a F2; o CAMAP-V3 com versão nova do template | Time-Claude |
| Retirar `scripts/update-hybrid-pages.mjs`, o atributo `data-minijoomla-scope` do adaptador MSE e os testes correspondentes | junto com a F3 | Time-Claude |
| Documentação: tirar as páginas híbridas de `TEMPLATES.md`, `CONTRATOS.md`, `INSTALACAO.md` e `CAMAP-V3/AGENTS.md` | F6 | Time-Claude |

**Cuidados:**
- **Ordem da retirada:** só retirar o suporte do núcleo **depois** de confirmar no site que nenhuma página ainda tem
  MSE com `data-minijoomla-scope`. O `--activate-existing` lista as páginas que referenciam `releases/x.y.z`.
- **Rollback:** voltar para uma versão anterior do núcleo continua possível. As páginas removidas não voltam, mas
  também não são mais necessárias.
- **Ganho:** some uma etapa de toda publicação e um tipo de falha conhecido. A atualização das páginas logo depois
  da ativação falhava com "Failed to fetch".

## 8. Decisões do usuário (13/12/2026)

1. **Tabela de nomes (seção 3):** aprovada como está. Ajustes pontuais de título podem vir depois, pelo manifesto.
2. **Nativos:** as chaves kebab também migram para `mod_*`. A tabela de correspondência mantém as antigas funcionando.
3. **Consolidação (6.4):** depois da padronização, como frente própria e com proposta para aprovação.
4. **Instâncias do site:**
   - na janela da migração, tirar "(teste SPFX)" dos 18 títulos e traduzir os 4 títulos em inglês;
   - as instâncias de ensaio 36 a 39 e 41 ficam.
5. **Classes CSS:** mantidas nesta etapa, como recomendado (decisão padrão do coordenador, sem objeção do usuário).
6. **Páginas híbridas (7A):** aposentadas. As páginas e o menu foram feitos pelo usuário; a retirada do código segue as
   fases F1 a F3.
