// Generated from src/modules/mod_*/mod_*.xml. Run node scripts/native-module-metadata.js --write.
export const GENERATED_NATIVE_TYPES = [
  {
    "key": "mod_articles_latest",
    "title": "Artigos — Mais recentes",
    "description": "Lista os artigos publicados mais recentes.",
    "params": [
      {
        "name": "limit",
        "type": "number",
        "label": "Quantidade de itens",
        "min": 1,
        "max": 50,
        "default": 5
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_articles_category",
    "title": "Artigos — Categoria",
    "description": "Lista artigos de uma categoria.",
    "params": [
      {
        "name": "limit",
        "type": "number",
        "label": "Quantidade de itens",
        "min": 1,
        "max": 50,
        "default": 5
      },
      {
        "name": "category",
        "type": "text",
        "label": "Alias da categoria",
        "default": ""
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_articles_news",
    "title": "Artigos — Destaques",
    "description": "Exibe artigos em destaque.",
    "params": [
      {
        "name": "limit",
        "type": "number",
        "label": "Quantidade de itens",
        "min": 1,
        "max": 50,
        "default": 3
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_articles_featured",
    "title": "Artigos — Destaque com imagem",
    "description": "Exibe artigos em destaque com imagem e resumo.",
    "params": [
      {
        "name": "limit",
        "type": "number",
        "label": "Quantidade de itens",
        "min": 1,
        "max": 50,
        "default": 3
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_tags_similar",
    "title": "Tags — Similares",
    "description": "Artigos relacionados pelas tags do artigo atual.",
    "params": [
      {
        "name": "limit",
        "type": "number",
        "label": "Quantidade de itens",
        "min": 1,
        "max": 50,
        "default": 5
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_tags_popular",
    "title": "Tags — Populares",
    "description": "Nuvem/lista das tags mais usadas.",
    "params": [],
    "builtin": true
  },
  {
    "key": "mod_articles_archive",
    "title": "Artigos — Arquivados",
    "description": "Lista de meses com artigos publicados.",
    "params": [
      {
        "name": "limit",
        "type": "number",
        "label": "Quantidade de itens",
        "min": 1,
        "max": 50,
        "default": 12
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_custom",
    "title": "HTML personalizado",
    "description": "Bloco de HTML sanitizado definido pelo administrador.",
    "params": [
      {
        "name": "title",
        "type": "text",
        "label": "Título exibido (se ausente, usa o título do módulo)",
        "default": ""
      },
      {
        "name": "html",
        "type": "textarea",
        "label": "Conteúdo HTML",
        "default": ""
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_login",
    "title": "Login / sessão",
    "description": "Mostra o usuário da sessão do host ou um link de entrada; nunca coleta senha.",
    "params": [
      {
        "name": "loginUrl",
        "type": "text",
        "label": "URL de entrada",
        "default": ""
      },
      {
        "name": "loginText",
        "type": "text",
        "label": "Texto do link",
        "default": "Entrar"
      },
      {
        "name": "greeting",
        "type": "text",
        "label": "Saudação",
        "default": "Olá"
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_articles_categories",
    "title": "Artigos — Categorias",
    "description": "Lista de categorias (mod_articles_categories).",
    "params": [
      {
        "name": "parent",
        "type": "text",
        "label": "ID da categoria pai (vazio = raiz)",
        "default": ""
      },
      {
        "name": "maxLevel",
        "type": "number",
        "label": "Níveis",
        "min": 1,
        "max": 10,
        "default": 1
      },
      {
        "name": "showCount",
        "type": "checkbox",
        "label": "Mostrar contagem",
        "default": false
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_related_items",
    "title": "Artigos — Relacionados",
    "description": "Artigos com tags ou palavras-chave em comum com o artigo atual.",
    "params": [
      {
        "name": "limit",
        "type": "number",
        "label": "Quantidade de itens",
        "min": 1,
        "max": 50,
        "default": 5
      },
      {
        "name": "showDate",
        "type": "checkbox",
        "label": "Mostrar data",
        "default": false
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_footer",
    "title": "Rodapé — Direitos autorais",
    "description": "Copyright com ano e nome do site.",
    "params": [
      {
        "name": "siteName",
        "type": "text",
        "label": "Nome do site",
        "default": ""
      },
      {
        "name": "text",
        "type": "text",
        "label": "Texto adicional",
        "default": ""
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_articles",
    "title": "Artigos",
    "description": "Lista genérica de artigos por categoria e ordenação.",
    "params": [
      {
        "name": "limit",
        "type": "number",
        "label": "Quantidade de itens",
        "min": 1,
        "max": 50,
        "default": 5
      },
      {
        "name": "category",
        "type": "text",
        "label": "Alias da categoria",
        "default": ""
      },
      {
        "name": "ordering",
        "type": "select",
        "label": "Ordenação",
        "options": [
          {
            "value": "recent",
            "label": "recent"
          },
          {
            "value": "oldest",
            "label": "oldest"
          },
          {
            "value": "title",
            "label": "title"
          }
        ],
        "default": "recent"
      },
      {
        "name": "showDate",
        "type": "checkbox",
        "label": "Mostrar data",
        "default": false
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_search",
    "title": "Busca",
    "description": "Formulário de busca do site.",
    "params": [
      {
        "name": "label",
        "type": "text",
        "label": "Rótulo do campo",
        "default": "Buscar"
      },
      {
        "name": "buttonText",
        "type": "text",
        "label": "Texto do botão",
        "default": "Buscar"
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_menu",
    "title": "Menu",
    "description": "Menu hierárquico do site (itens do gerenciador de menus)",
    "params": [
      {
        "name": "startLevel",
        "type": "number",
        "label": "Nível inicial",
        "min": 1,
        "default": 1
      },
      {
        "name": "endLevel",
        "type": "number",
        "label": "Nível final",
        "min": 0,
        "default": 0
      },
      {
        "name": "showAllChildren",
        "type": "checkbox",
        "label": "Mostrar todos os filhos",
        "default": true
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_breadcrumbs",
    "title": "Breadcrumbs",
    "description": "Trilha de navegação do site.",
    "params": [
      {
        "name": "showHome",
        "type": "checkbox",
        "label": "Mostrar início",
        "default": true
      },
      {
        "name": "showLast",
        "type": "checkbox",
        "label": "Mostrar último item",
        "default": true
      },
      {
        "name": "separator",
        "type": "text",
        "label": "Separador",
        "default": ""
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_layout_row",
    "title": "Linha de colunas",
    "description": "Divide a largura da posição em 2 a 4 colunas iguais; cada coluna vira uma posição nova, com o nome escolhido, onde outros módulos podem ser publicados.",
    "params": [
      {
        "name": "columns",
        "type": "number",
        "label": "Número de colunas (2 a 4)",
        "min": 2,
        "max": 4,
        "default": 3
      },
      {
        "name": "column1",
        "type": "text",
        "label": "Nome da coluna 1",
        "default": ""
      },
      {
        "name": "column2",
        "type": "text",
        "label": "Nome da coluna 2",
        "default": ""
      },
      {
        "name": "column3",
        "type": "text",
        "label": "Nome da coluna 3 (usado com 3 ou 4 colunas)",
        "default": ""
      },
      {
        "name": "column4",
        "type": "text",
        "label": "Nome da coluna 4 (usado com 4 colunas)",
        "default": ""
      },
      {
        "name": "gap",
        "type": "number",
        "label": "Espaço entre colunas (px)",
        "min": 0,
        "max": 80,
        "default": 24
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_banner_hero",
    "title": "Banner de destaque",
    "description": "Faixa de destaque institucional (kicker, título, linha rotativa, texto de apoio, imagem, CTA). Substitui o antigo mecanismo de parâmetro fixo do template — agora é um módulo instalável de verdade, com posição configurável, habilitar/desabilitar e múltiplas instâncias pelo painel.",
    "params": [
      {
        "name": "kicker",
        "type": "text",
        "label": "Linha 1 — rótulo pequeno (ex.: CAMAP-AGP)",
        "default": ""
      },
      {
        "name": "title",
        "type": "text",
        "label": "Linha 2 — título grande",
        "default": ""
      },
      {
        "name": "rotatingWords",
        "type": "text",
        "label": "Linha 3 — itens separados por | (alternam sem parar; 1 item fica estático)",
        "default": ""
      },
      {
        "name": "lead",
        "type": "textarea",
        "label": "Linha 4 — texto de apoio",
        "default": ""
      },
      {
        "name": "actionLabel",
        "type": "text",
        "label": "Texto do botão de ação",
        "default": ""
      },
      {
        "name": "actionUrl",
        "type": "url",
        "label": "URL do botão de ação",
        "default": ""
      },
      {
        "name": "actionIcon",
        "type": "text",
        "label": "Ícone do botão (opcional)",
        "default": "→"
      },
      {
        "name": "image",
        "type": "url",
        "label": "Imagem institucional",
        "default": ""
      },
      {
        "name": "imageAlt",
        "type": "text",
        "label": "Texto alternativo da imagem",
        "default": ""
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_feature_band",
    "title": "Faixa de apresentação (imagem e texto)",
    "description": "Faixa de duas colunas no desenho da seção .mission do modelo: imagem real à esquerda, rótulo, título grande, texto e link verde com seta à direita. O texto pode vir de campos próprios da instância ou do artigo publicado indicado por articleAlias; a imagem aponta para um arquivo já publicado em SiteAssets/minijoomla/uploads. A imagem preenche sempre a altura do bloco de texto, com largura (% da área interna), margens, espaço entre os blocos, altura mínima e modo de ajuste configuráveis. Sem imagem configurada a faixa renderiza só a coluna de texto, e sem nenhum conteúdo ela não é renderizada.",
    "params": [
      {
        "name": "eyebrow",
        "type": "text",
        "label": "Linha superior — rótulo pequeno",
        "default": ""
      },
      {
        "name": "title",
        "type": "text",
        "label": "Título (vazio usa o título do artigo)",
        "default": ""
      },
      {
        "name": "body",
        "type": "textarea",
        "label": "Texto (vazio usa o conteúdo do artigo)",
        "default": ""
      },
      {
        "name": "articleAlias",
        "type": "text",
        "label": "Alias do artigo real que fornece título, texto e link",
        "default": ""
      },
      {
        "name": "articleUrl",
        "type": "text",
        "label": "URL do link (opcional, sobrepõe o alias)",
        "default": ""
      },
      {
        "name": "image",
        "type": "text",
        "label": "URL da imagem real",
        "default": ""
      },
      {
        "name": "imageAlt",
        "type": "text",
        "label": "Texto alternativo da imagem",
        "default": ""
      },
      {
        "name": "actionLabel",
        "type": "text",
        "label": "Rótulo do botão de ação (vazio oculta o botão)",
        "default": ""
      },
      {
        "name": "actionIcon",
        "type": "text",
        "label": "Ícone do link (opcional, vazio oculta o ícone)",
        "default": "→"
      },
      {
        "name": "imageWidth",
        "type": "number",
        "label": "Largura da imagem (% da área interna, 20 a 80)",
        "min": 20,
        "max": 80,
        "default": 50
      },
      {
        "name": "imageFit",
        "type": "select",
        "label": "Ajuste da imagem",
        "options": [
          {
            "value": "cover",
            "label": "Preencher o bloco (pode cortar as bordas)"
          },
          {
            "value": "contain",
            "label": "Mostrar a imagem inteira (sem cortar)"
          }
        ],
        "default": "cover"
      },
      {
        "name": "marginTop",
        "type": "number",
        "label": "Espaço interno superior (px)",
        "min": 0,
        "max": 600,
        "default": 72
      },
      {
        "name": "marginRight",
        "type": "number",
        "label": "Espaço interno direito (px)",
        "min": 0,
        "max": 600,
        "default": 72
      },
      {
        "name": "marginBottom",
        "type": "number",
        "label": "Espaço interno inferior (px)",
        "min": 0,
        "max": 600,
        "default": 72
      },
      {
        "name": "marginLeft",
        "type": "number",
        "label": "Espaço interno esquerdo (px)",
        "min": 0,
        "max": 600,
        "default": 72
      },
      {
        "name": "gap",
        "type": "number",
        "label": "Espaço entre a imagem e o texto (px)",
        "min": 0,
        "max": 600,
        "default": 72
      },
      {
        "name": "minHeight",
        "type": "number",
        "label": "Altura mínima da faixa (px, 0 = altura do texto)",
        "min": 0,
        "max": 2000,
        "default": 0
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_quote_band",
    "title": "Faixa de citação (missão, valores)",
    "description": "Faixa de citação institucional (rótulo + texto formatado no editor TinyMCE do painel), com as quatro margens (superior, direita, inferior e esquerda) configuráveis uma a uma, o alinhamento do rótulo e o fundo verde-claro (o mesmo ice da faixa de Links). Módulo instalável de verdade, com posição configurável, habilitar/desabilitar e múltiplas instâncias pelo painel.",
    "params": [
      {
        "name": "label",
        "type": "text",
        "label": "Rótulo acima do texto (ex.: Nossa missão)",
        "default": ""
      },
      {
        "name": "labelAlign",
        "type": "select",
        "label": "Alinhamento do rótulo",
        "options": [
          {
            "value": "left",
            "label": "À esquerda"
          },
          {
            "value": "center",
            "label": "Centralizado"
          },
          {
            "value": "right",
            "label": "À direita"
          }
        ],
        "default": "left"
      },
      {
        "name": "quote",
        "type": "editor",
        "label": "Texto (editor)",
        "default": ""
      },
      {
        "name": "marginTop",
        "type": "number",
        "label": "Espaço interno superior (px)",
        "min": 0,
        "max": 600,
        "default": 72
      },
      {
        "name": "marginRight",
        "type": "number",
        "label": "Espaço interno direito (px)",
        "min": 0,
        "max": 600,
        "default": 72
      },
      {
        "name": "marginBottom",
        "type": "number",
        "label": "Espaço interno inferior (px)",
        "min": 0,
        "max": 600,
        "default": 0
      },
      {
        "name": "marginLeft",
        "type": "number",
        "label": "Espaço interno esquerdo (px)",
        "min": 0,
        "max": 600,
        "default": 72
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_category_cards",
    "title": "Artigos — Cartões por categoria",
    "description": "Renderiza artigos reais como cards, sem exigir HTML do editor. Modo lista (category): N artigos de 1 categoria. Modo vitrine (categories): 1 card por categoria listada, usando o artigo mais recente de cada — usado por Gerências (5 categorias) e Agenda/Avisos (2 categorias). O card exibe o texto integral do artigo, com parágrafos e listas.",
    "params": [
      {
        "name": "category",
        "type": "text",
        "label": "Modo lista — alias da categoria (ignorado se \"categorias\" abaixo estiver preenchido)",
        "default": ""
      },
      {
        "name": "categories",
        "type": "text",
        "label": "Modo vitrine — aliases das categorias separados por vírgula (1 card por categoria, com o artigo mais recente dela)",
        "default": ""
      },
      {
        "name": "highlightCategories",
        "type": "text",
        "label": "Modo vitrine — aliases que recebem destaque visual, separados por vírgula",
        "default": ""
      },
      {
        "name": "limit",
        "type": "number",
        "label": "Modo lista — quantidade máxima de cards",
        "min": 1,
        "max": 12,
        "default": 5
      },
      {
        "name": "orderField",
        "type": "select",
        "label": "Modo lista — ordenar os artigos por",
        "options": [
          {
            "value": "publishUp",
            "label": "Data de publicação"
          },
          {
            "value": "title",
            "label": "Título"
          },
          {
            "value": "id",
            "label": "ID"
          },
          {
            "value": "created",
            "label": "Data de criação"
          },
          {
            "value": "modified",
            "label": "Data de modificação"
          }
        ],
        "default": "publishUp"
      },
      {
        "name": "orderDirection",
        "type": "select",
        "label": "Modo lista — direção da ordem",
        "options": [
          {
            "value": "desc",
            "label": "Descendente (mais recente, maior ID ou Z-A primeiro)"
          },
          {
            "value": "asc",
            "label": "Ascendente (mais antigo, menor ID ou A-Z primeiro)"
          }
        ],
        "default": "desc"
      },
      {
        "name": "eyebrow",
        "type": "text",
        "label": "Rótulo acima do título (ex.: Gerências)",
        "default": ""
      },
      {
        "name": "heading",
        "type": "text",
        "label": "Título da seção (ex.: Conheça a estrutura do CAMAP-AGP)",
        "default": ""
      },
      {
        "name": "intro",
        "type": "text",
        "label": "Texto de apoio ao lado do título (opcional)",
        "default": ""
      },
      {
        "name": "numbered",
        "type": "checkbox",
        "label": "Numerar os cards (01, 02, 03...)",
        "default": false
      },
      {
        "name": "sideMargin",
        "type": "text",
        "label": "Margem lateral do bloco, igual à esquerda e à direita (ex.: 24px, 2rem, 5%). Unidade obrigatória; vazio = padrão responsivo. Não afeta o espaço entre os cards.",
        "default": ""
      },
      {
        "name": "actionIcon",
        "type": "text",
        "label": "Ícone ao fim de cada card (vazio oculta a seta)",
        "default": "→"
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_news_band",
    "title": "Notícias — Faixa de destaques",
    "description": "Faixa editorial com os artigos destacados reais (context.featuredArticles). O título, o resumo e o link vêm exclusivamente do artigo publicado — não há texto fixo, exemplo fictício nem imagem inventada. Quando o artigo destacado não tem imagem de introdução, o card não reserva área de mídia alguma: o texto ocupa o card inteiro. Com imagem real, ela é exibida e dimensionada pela classe `--media`. Sem nenhum destaque publicado, a faixa inteira não é renderizada.",
    "params": [
      {
        "name": "eyebrow",
        "type": "text",
        "label": "Linha superior — rótulo pequeno",
        "default": ""
      },
      {
        "name": "heading",
        "type": "text",
        "label": "Título da faixa",
        "default": ""
      },
      {
        "name": "limit",
        "type": "text",
        "label": "Quantidade de destaques (1 a 12)",
        "default": "3"
      },
      {
        "name": "items",
        "type": "textarea",
        "label": "Destaques manuais — JSON ou lista separada por vírgula (vazio usa os artigos destacados reais)",
        "default": ""
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_links_band",
    "title": "Links — Faixa de links úteis",
    "description": "Seção Links da Home alimentada pelos artigos publicados da categoria real configurada (categoryAlias) vindos de context.articles. Cada item é um artigo real: o rótulo é o título e o destino é a rota real do artigo. Quando o conteúdo declara exatamente uma URL externa segura, ela é o destino, com sanitização estrita — nunca se fabrica um destino. Sem artigos publicados, a seção sai da composição: estado vazio honesto. O ícone ao fim de cada link vem do actionIcon (vazio oculta).",
    "params": [
      {
        "name": "eyebrow",
        "type": "text",
        "label": "Linha superior — rótulo pequeno",
        "default": ""
      },
      {
        "name": "heading",
        "type": "text",
        "label": "Título da seção",
        "default": ""
      },
      {
        "name": "categoryAlias",
        "type": "text",
        "label": "Alias da categoria real que fornece os artigos (ex.: links)",
        "default": "links"
      },
      {
        "name": "limit",
        "type": "text",
        "label": "Quantidade máxima de itens (1 a 24)",
        "default": "6"
      },
      {
        "name": "actionIcon",
        "type": "text",
        "label": "Ícone ao fim de cada link (vazio oculta a seta)",
        "default": "↗"
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_footer_menu",
    "title": "Rodapé — Institucional com menu",
    "description": "Rodapé institucional da posição `footer`. Os links saem exclusivamente dos itens de menu reais publicados (`context.menus`) — nunca há link, rótulo ou endereço de exemplo, e não existe lista manual: a spec 4.5 exige que as colunas reflitam os menus reais do site. O endereço passa pelo mesmo saneamento dos demais módulos. Sem link real e sem identificação configurada, o rodapé inteiro não é renderizado (estado vazio honesto): a faixa escura só aparece quando há conteúdo de verdade.",
    "params": [
      {
        "name": "siteName",
        "type": "text",
        "label": "Nome do site (vazio usa o nome real do site)",
        "default": ""
      },
      {
        "name": "tagline",
        "type": "text",
        "label": "Frase de identificação sob o nome",
        "default": ""
      },
      {
        "name": "menuLimit",
        "type": "text",
        "label": "Máximo de itens de menu na coluna (1 a 12)",
        "default": "8"
      },
      {
        "name": "note",
        "type": "text",
        "label": "Linha inferior (rodapé legal)",
        "default": ""
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_page_toc",
    "title": "Nesta página (sumário lateral)",
    "description": "Coluna \"Nesta página\": lista os artigos publicados de uma categoria como sumário de navegação lateral (posição `sidebar-left-top`). Os itens vêm exclusivamente dos artigos reais da categoria configurada — nenhum rótulo fixo, nenhum item inventado. Categoria sem artigo publicado não renderiza a coluna (o host marca a posição como vazia e ela permanece oculta, sem reservar trilha). Autolimitação de rota (0.1.1): a coluna só aparece quando a rota ativa é a categoria configurada (comparação sem diferenciar maiúsculas/minúsculas), evitando que o escopo largo `route:category` do painel a exiba em outras categorias.",
    "params": [
      {
        "name": "category",
        "type": "text",
        "label": "Alias da categoria (ex.: Institucional)",
        "default": ""
      },
      {
        "name": "heading",
        "type": "text",
        "label": "Título da coluna",
        "default": "Nesta página"
      },
      {
        "name": "limit",
        "type": "text",
        "label": "Quantidade máxima de itens (1 a 20)",
        "default": "8"
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_page_header",
    "title": "Cabeçalho de seção",
    "description": "Cabeçalho de seção das páginas internas (spec §4.3): breadcrumb, nome da seção ativa e o título + texto introdutório de um artigo-manchete. Todos os textos vêm de dado real do host — o nome da seção é o item de menu ativo ou a categoria-mãe da rota; o h1 e o subtítulo vêm do artigo-manchete de alias igual ao da seção, e sem ele caem para o título e a descrição reais da categoria; sem qualquer dado o cabeçalho não renderiza. Autolimitado à rota (nunca aparece na Home, spec §4.3) e nenhum texto é inventado.",
    "params": [
      {
        "name": "headerCategory",
        "type": "text",
        "label": "Alias da categoria dos artigos-manchete (ex.: Cabecalhos)",
        "default": ""
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_diagram",
    "title": "Diagrama (Mermaid)",
    "description": "Desenha um diagrama a partir de um texto Mermaid configurado no módulo, usando a biblioteca Mermaid incluída no pacote.",
    "params": [
      {
        "name": "title",
        "type": "text",
        "label": "Título",
        "default": ""
      },
      {
        "name": "mermaidText",
        "type": "textarea",
        "label": "Definição do diagrama Mermaid",
        "default": ""
      },
      {
        "name": "chartWidth",
        "type": "number",
        "label": "Largura do desenho, em porcentagem da largura do módulo (10 a 100)",
        "min": 10,
        "max": 100,
        "default": 100
      },
      {
        "name": "zoomControls",
        "type": "checkbox",
        "label": "Mostrar controles de zoom",
        "default": true
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_articles_showcase",
    "title": "Artigos — Vitrine com imagem",
    "description": "Vitrine em estilo hero com os artigos publicados de uma categoria: imagem de introdução, resumo e link para o artigo.",
    "params": [
      {
        "name": "categoryAlias",
        "type": "text",
        "label": "Alias da categoria dos artigos",
        "default": ""
      },
      {
        "name": "title",
        "type": "text",
        "label": "Título",
        "default": ""
      },
      {
        "name": "showCollage",
        "type": "checkbox",
        "label": "Mostrar em colagem (grade de itens)",
        "default": false
      },
      {
        "name": "showAllHero",
        "type": "checkbox",
        "label": "Mostrar todos os artigos da categoria",
        "default": false
      },
      {
        "name": "isPaginated",
        "type": "checkbox",
        "label": "Paginar a lista",
        "default": false
      },
      {
        "name": "totalShow",
        "type": "number",
        "label": "Itens por página/por vitrine",
        "min": 1,
        "max": 50,
        "default": 5
      },
      {
        "name": "hideFirstPageJump",
        "type": "checkbox",
        "label": "Esconder botão Primeira página",
        "default": false
      },
      {
        "name": "hideLastPageJump",
        "type": "checkbox",
        "label": "Esconder botão Última página",
        "default": false
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_content_rollup",
    "title": "Artigos — Agregador com filtro",
    "description": "Lista os artigos publicados mais recentes do site ou de uma categoria, filtrados por texto, em quatro layouts.",
    "params": [
      {
        "name": "title",
        "type": "text",
        "label": "Título da seção",
        "default": "Notícias da organização"
      },
      {
        "name": "categoryAlias",
        "type": "text",
        "label": "Alias da categoria (vazio = todas)",
        "default": ""
      },
      {
        "name": "query",
        "type": "text",
        "label": "Filtrar por texto (título + resumo)",
        "default": ""
      },
      {
        "name": "layout",
        "type": "select",
        "label": "Layout",
        "options": [
          {
            "value": "card",
            "label": "Card"
          },
          {
            "value": "minimal",
            "label": "Minimal"
          },
          {
            "value": "bold",
            "label": "Bold"
          },
          {
            "value": "compact",
            "label": "Compact"
          }
        ],
        "default": "card"
      },
      {
        "name": "maxItems",
        "type": "number",
        "label": "Quantidade máxima de itens",
        "min": 1,
        "max": 15,
        "default": 6
      },
      {
        "name": "showBorder",
        "type": "checkbox",
        "label": "Mostrar borda na moldura",
        "default": false
      },
      {
        "name": "backgroundMode",
        "type": "select",
        "label": "Fundo da moldura",
        "options": [
          {
            "value": "transparent",
            "label": "Transparente (padrão)"
          },
          {
            "value": "white",
            "label": "Branco"
          },
          {
            "value": "neutral",
            "label": "Cinza claro"
          },
          {
            "value": "accent",
            "label": "Tom do destaque"
          },
          {
            "value": "custom",
            "label": "Cor personalizada"
          }
        ],
        "default": "transparent"
      },
      {
        "name": "backgroundColor",
        "type": "text",
        "label": "Cor personalizada (#rgb, #rrggbb ou rgb()/rgba())",
        "default": "#eef3f8"
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_news_feed",
    "title": "Notícias — Feed de artigos",
    "description": "Feed de artigos publicados do site com seis layouts, altura e linhas configuráveis, marquee e reordenação por arraste.",
    "params": [
      {
        "name": "source",
        "type": "select",
        "label": "Fonte",
        "options": [
          {
            "value": "all",
            "label": "Todos os artigos"
          },
          {
            "value": "featured",
            "label": "Somente destaques"
          },
          {
            "value": "category",
            "label": "Por categorias"
          }
        ],
        "default": "all"
      },
      {
        "name": "categoryAliases",
        "type": "text",
        "label": "Aliases de categoria (vírgula; usa com fonte Por categorias)",
        "default": ""
      },
      {
        "name": "maxNews",
        "type": "number",
        "label": "Número máximo de notícias",
        "min": 1,
        "max": 100,
        "default": 10
      },
      {
        "name": "layout",
        "type": "select",
        "label": "Layout",
        "options": [
          {
            "value": "feature",
            "label": "Destaque"
          },
          {
            "value": "filmstrip",
            "label": "Tira de filme"
          },
          {
            "value": "grid",
            "label": "Grade"
          },
          {
            "value": "list",
            "label": "Lista"
          },
          {
            "value": "marquee",
            "label": "Letreiro"
          },
          {
            "value": "masonry",
            "label": "Alvenaria"
          }
        ],
        "default": "feature"
      },
      {
        "name": "height",
        "type": "text",
        "label": "Altura do card (ex.: 320px, 80vh; % ou vazio = automática)",
        "default": "100%"
      },
      {
        "name": "headlineLines",
        "type": "number",
        "label": "Linhas do título",
        "min": 1,
        "max": 5,
        "default": 2
      },
      {
        "name": "bodyLines",
        "type": "number",
        "label": "Linhas da descrição (0 = oculta)",
        "min": 0,
        "max": 4,
        "default": 2
      },
      {
        "name": "marqueeDirection",
        "type": "select",
        "label": "Direção do letreiro",
        "options": [
          {
            "value": "vertical",
            "label": "Vertical"
          },
          {
            "value": "horizontal",
            "label": "Horizontal"
          }
        ],
        "default": "vertical"
      },
      {
        "name": "allowDrag",
        "type": "checkbox",
        "label": "Permitir reordenar arrastando",
        "default": false
      },
      {
        "name": "showAuthorDate",
        "type": "checkbox",
        "label": "Mostrar autor e data",
        "default": true
      },
      {
        "name": "showShare",
        "type": "checkbox",
        "label": "Mostrar botão de compartilhar",
        "default": true
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_news_banner",
    "title": "Notícias — Banner com lista lateral",
    "description": "Banner de destaque com imagem dos artigos mais recentes de uma categoria, com lista lateral clicável.",
    "params": [
      {
        "name": "title",
        "type": "text",
        "label": "Título da seção",
        "default": "Banner de notícias"
      },
      {
        "name": "categoryAlias",
        "type": "text",
        "label": "Alias da categoria dos artigos",
        "default": ""
      },
      {
        "name": "numberItems",
        "type": "number",
        "label": "Quantidade máxima de itens",
        "min": 3,
        "max": 20,
        "default": 6
      },
      {
        "name": "titleLink",
        "type": "checkbox",
        "label": "Destino do título (Link A do artigo)",
        "default": true
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_news_external",
    "title": "Notícias — Fonte externa (RSS/JSON)",
    "description": "Exibe notícias de um endereço https (JSON newsapi ou RSS 2.0) ou de um arquivo do próprio site gravado por um fluxo do Power Automate, com filtros opcionais por texto, categoria, país, idioma e fontes.",
    "params": [
      {
        "name": "endpoint",
        "type": "url",
        "label": "Endereço https (JSON newsapi ou RSS 2.0) ou caminho do próprio site (/site/…)",
        "default": ""
      },
      {
        "name": "title",
        "type": "text",
        "label": "Título",
        "default": ""
      },
      {
        "name": "viewOption",
        "type": "select",
        "label": "Visualização",
        "options": [
          {
            "value": "list",
            "label": "Lista"
          },
          {
            "value": "tiles",
            "label": "Cartões"
          }
        ],
        "default": "list"
      },
      {
        "name": "pagesize",
        "type": "number",
        "label": "Quantidade de artigos (3 a 100)",
        "min": 3,
        "max": 100,
        "default": 12
      },
      {
        "name": "query",
        "type": "text",
        "label": "Palavra-chave ou frase de busca",
        "default": ""
      },
      {
        "name": "queryTitleOnly",
        "type": "checkbox",
        "label": "Buscar somente no título do artigo",
        "default": false
      },
      {
        "name": "category",
        "type": "select",
        "label": "Categoria",
        "options": [
          {
            "value": "",
            "label": "Todas"
          },
          {
            "value": "business",
            "label": "business"
          },
          {
            "value": "entertainment",
            "label": "entertainment"
          },
          {
            "value": "general",
            "label": "general"
          },
          {
            "value": "health",
            "label": "health"
          },
          {
            "value": "science",
            "label": "science"
          },
          {
            "value": "sports",
            "label": "sports"
          },
          {
            "value": "technology",
            "label": "technology"
          }
        ],
        "default": ""
      },
      {
        "name": "country",
        "type": "select",
        "label": "País",
        "options": [
          {
            "value": "ALL",
            "label": "Todos os países"
          },
          {
            "value": "ae",
            "label": "Emirados Árabes Unidos"
          },
          {
            "value": "ar",
            "label": "Argentina"
          },
          {
            "value": "at",
            "label": "Áustria"
          },
          {
            "value": "au",
            "label": "Austrália"
          },
          {
            "value": "be",
            "label": "Bélgica"
          },
          {
            "value": "bg",
            "label": "Bulgária"
          },
          {
            "value": "br",
            "label": "Brasil"
          },
          {
            "value": "ca",
            "label": "Canadá"
          },
          {
            "value": "ch",
            "label": "Suíça"
          },
          {
            "value": "cn",
            "label": "China"
          },
          {
            "value": "co",
            "label": "Colômbia"
          },
          {
            "value": "cu",
            "label": "Cuba"
          },
          {
            "value": "cz",
            "label": "República Tcheca"
          },
          {
            "value": "de",
            "label": "Alemanha"
          },
          {
            "value": "eg",
            "label": "Egito"
          },
          {
            "value": "fr",
            "label": "França"
          },
          {
            "value": "gb",
            "label": "Reino Unido"
          },
          {
            "value": "gr",
            "label": "Grécia"
          },
          {
            "value": "hk",
            "label": "Hong Kong"
          },
          {
            "value": "hu",
            "label": "Hungria"
          },
          {
            "value": "id",
            "label": "Indonésia"
          },
          {
            "value": "ie",
            "label": "Irlanda"
          },
          {
            "value": "il",
            "label": "Israel"
          },
          {
            "value": "in",
            "label": "Índia"
          },
          {
            "value": "it",
            "label": "Itália"
          },
          {
            "value": "jp",
            "label": "Japão"
          },
          {
            "value": "kr",
            "label": "Coreia, República da"
          },
          {
            "value": "lt",
            "label": "Lituânia"
          },
          {
            "value": "lv",
            "label": "Letônia"
          },
          {
            "value": "ma",
            "label": "Marrocos"
          },
          {
            "value": "mx",
            "label": "México"
          },
          {
            "value": "my",
            "label": "Malásia"
          },
          {
            "value": "ng",
            "label": "Nigéria"
          },
          {
            "value": "nl",
            "label": "Países Baixos"
          },
          {
            "value": "no",
            "label": "Noruega"
          },
          {
            "value": "nz",
            "label": "Nova Zelândia"
          },
          {
            "value": "ph",
            "label": "Filipinas"
          },
          {
            "value": "pl",
            "label": "Polônia"
          },
          {
            "value": "pt",
            "label": "Portugal"
          },
          {
            "value": "ro",
            "label": "Romênia"
          },
          {
            "value": "rs",
            "label": "Sérvia"
          },
          {
            "value": "ru",
            "label": "Federação Russa"
          },
          {
            "value": "sa",
            "label": "Arábia Saudita"
          },
          {
            "value": "se",
            "label": "Suécia"
          },
          {
            "value": "sg",
            "label": "Cingapura"
          },
          {
            "value": "si",
            "label": "Eslovênia"
          },
          {
            "value": "sk",
            "label": "Eslováquia"
          },
          {
            "value": "th",
            "label": "Tailândia"
          },
          {
            "value": "tr",
            "label": "Turquia"
          },
          {
            "value": "tw",
            "label": "Taiwan"
          },
          {
            "value": "ua",
            "label": "Ucrânia"
          },
          {
            "value": "us",
            "label": "Estados Unidos"
          },
          {
            "value": "ve",
            "label": "Venezuela"
          },
          {
            "value": "za",
            "label": "África do Sul"
          }
        ],
        "default": "ALL"
      },
      {
        "name": "language",
        "type": "select",
        "label": "Idioma",
        "options": [
          {
            "value": "all",
            "label": "Todos os idiomas"
          },
          {
            "value": "ar",
            "label": "Árabe"
          },
          {
            "value": "de",
            "label": "Alemão"
          },
          {
            "value": "en",
            "label": "Inglês"
          },
          {
            "value": "es",
            "label": "Espanhol"
          },
          {
            "value": "fr",
            "label": "Francês"
          },
          {
            "value": "he",
            "label": "Hebraico"
          },
          {
            "value": "it",
            "label": "Italiano"
          },
          {
            "value": "nl",
            "label": "Holandês"
          },
          {
            "value": "no",
            "label": "Norueguês"
          },
          {
            "value": "pt",
            "label": "Português"
          },
          {
            "value": "ru",
            "label": "Russo"
          },
          {
            "value": "se",
            "label": "Sami do Norte"
          },
          {
            "value": "zh",
            "label": "Chinês"
          }
        ],
        "default": "all"
      },
      {
        "name": "sources",
        "type": "text",
        "label": "Fontes (ids newsapi separados por vírgula, até 20)",
        "default": ""
      },
      {
        "name": "domains",
        "type": "text",
        "label": "Domínios (separados por vírgula)",
        "default": ""
      },
      {
        "name": "excludeDomains",
        "type": "text",
        "label": "Domínios excluídos (separados por vírgula)",
        "default": ""
      },
      {
        "name": "sourceName",
        "type": "text",
        "label": "Nome da fonte (vazio usa o título do canal RSS)",
        "default": ""
      },
      {
        "name": "titleStrip",
        "type": "textarea",
        "label": "Textos a remover do título (um por linha; vale no início ou no fim)",
        "default": ""
      },
      {
        "name": "adminMessage",
        "type": "text",
        "label": "Mensagem quando a fonte responde com conteúdo inválido (vazio oculta)",
        "default": ""
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_links_list",
    "title": "Links — Lista colorida",
    "description": "Lista de links vindos dos artigos publicados de uma categoria, com cores, tamanho de fonte e dimensões configuráveis, no estilo do exemplo SPFx react-custom-links.",
    "params": [
      {
        "name": "categoryAlias",
        "type": "text",
        "label": "Alias da categoria dos links",
        "default": ""
      },
      {
        "name": "title",
        "type": "text",
        "label": "Título exibido no bloco (vazio oculta)",
        "default": ""
      },
      {
        "name": "orderBy",
        "type": "select",
        "label": "Ordem dos links (sem ordering no artigo)",
        "options": [
          {
            "value": "title",
            "label": "Título"
          },
          {
            "value": "publishUp",
            "label": "Data de publicação (mais recentes primeiro)"
          }
        ],
        "default": "title"
      },
      {
        "name": "backgroundColor",
        "type": "text",
        "label": "Cor de fundo (#rgb, #rrggbb, rgb() ou rgba(); inválida usa o padrão)",
        "default": ""
      },
      {
        "name": "color",
        "type": "text",
        "label": "Cor do texto e ícones (#rgb, #rrggbb, rgb() ou rgba(); inválida usa o padrão)",
        "default": ""
      },
      {
        "name": "fontSize",
        "type": "number",
        "label": "Tamanho da fonte (8 a 30)",
        "min": 8,
        "max": 30,
        "default": 16
      },
      {
        "name": "maxWidth",
        "type": "number",
        "label": "Largura máxima (280 a 1200)",
        "min": 280,
        "max": 1200,
        "default": 280
      },
      {
        "name": "maxHeight",
        "type": "number",
        "label": "Altura máxima (400 a 800)",
        "min": 400,
        "max": 800,
        "default": 400
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_links_grid",
    "title": "Links — Grade de ícones",
    "description": "Grade responsiva de ícone e título alimentada pelos artigos publicados de uma categoria, no estilo do exemplo SPFx react-quick-links-grid.",
    "params": [
      {
        "name": "categoryAlias",
        "type": "text",
        "label": "Alias da categoria dos links",
        "default": ""
      },
      {
        "name": "listTitle",
        "type": "text",
        "label": "Título da grade (vazio oculta)",
        "default": ""
      },
      {
        "name": "orderBy",
        "type": "select",
        "label": "Ordem dos links (sem ordering no artigo)",
        "options": [
          {
            "value": "title",
            "label": "Título"
          },
          {
            "value": "publishUp",
            "label": "Data de publicação (mais recentes primeiro)"
          }
        ],
        "default": "title"
      },
      {
        "name": "showIcons",
        "type": "checkbox",
        "label": "Mostrar ícones dos cartões",
        "default": true
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_links_tree",
    "title": "Links — Árvore por categoria",
    "description": "Árvore recolhível de subcategorias de uma categoria raiz, com os artigos publicados de cada categoria como links, no estilo do exemplo SPFx react-quick-links-hierarchy.",
    "params": [
      {
        "name": "categoryAlias",
        "type": "text",
        "label": "Alias da categoria raiz",
        "default": ""
      },
      {
        "name": "orderBy",
        "type": "select",
        "label": "Ordem dos links (sem ordering no artigo)",
        "options": [
          {
            "value": "title",
            "label": "Título"
          },
          {
            "value": "publishUp",
            "label": "Data de publicação (mais recentes primeiro)"
          }
        ],
        "default": "title"
      },
      {
        "name": "showCount",
        "type": "checkbox",
        "label": "Mostrar contagem de links no resumo do nó",
        "default": false
      },
      {
        "name": "startExpanded",
        "type": "checkbox",
        "label": "Abrir a árvore expandida",
        "default": false
      },
      {
        "name": "leavesOnly",
        "type": "checkbox",
        "label": "Somente último nível",
        "default": false
      },
      {
        "name": "showToggleButtons",
        "type": "checkbox",
        "label": "Mostrar botões Expandir tudo/Recolher tudo",
        "default": true
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_links_styles",
    "title": "Links — Cartões, botões ou lista",
    "description": "Links rápidos em três estilos de exibição (cartões, botões ou lista), alimentados pelos artigos publicados de uma categoria, no estilo do exemplo SPFx react-quick-links-pro.",
    "params": [
      {
        "name": "categoryAlias",
        "type": "text",
        "label": "Alias da categoria dos links",
        "default": ""
      },
      {
        "name": "description",
        "type": "textarea",
        "label": "Texto introdutório da seção (vazio oculta)",
        "default": ""
      },
      {
        "name": "displayStyle",
        "type": "select",
        "label": "Estilo de exibição",
        "options": [
          {
            "value": "cards",
            "label": "Cartões"
          },
          {
            "value": "buttons",
            "label": "Botões"
          },
          {
            "value": "list",
            "label": "Lista"
          }
        ],
        "default": "cards"
      },
      {
        "name": "orderBy",
        "type": "select",
        "label": "Ordem dos links (sem ordering no artigo)",
        "options": [
          {
            "value": "title",
            "label": "Título"
          },
          {
            "value": "publishUp",
            "label": "Data de publicação (mais recentes primeiro)"
          }
        ],
        "default": "title"
      },
      {
        "name": "showIcons",
        "type": "checkbox",
        "label": "Mostrar ícones dos itens",
        "default": true
      },
      {
        "name": "cardWidth",
        "type": "number",
        "label": "Largura de cada item em % da largura do módulo (5 a 100; vazio = automática)",
        "min": 5,
        "max": 100,
        "default": null
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_button",
    "title": "Botão",
    "description": "Botão único configurável (rótulo, link, comportamento, alinhamento, dimensões, raio e estilos livres por allowlist), no estilo do exemplo SPFx react-enhanced-button.",
    "params": [
      {
        "name": "label",
        "type": "text",
        "label": "Texto do botão",
        "default": ""
      },
      {
        "name": "link",
        "type": "text",
        "label": "Link (URL https:, caminho relativo ou #hash)",
        "default": ""
      },
      {
        "name": "linkBehaviour",
        "type": "select",
        "label": "Comportamento do link",
        "options": [
          {
            "value": "_blank",
            "label": "Abrir em nova aba"
          },
          {
            "value": "_self",
            "label": "Abrir na mesma aba"
          }
        ],
        "default": "_blank"
      },
      {
        "name": "buttonAlignment",
        "type": "select",
        "label": "Alinhamento do botão",
        "options": [
          {
            "value": "flex-start",
            "label": "Esquerda"
          },
          {
            "value": "center",
            "label": "Centro"
          },
          {
            "value": "flex-end",
            "label": "Direita"
          }
        ],
        "default": "flex-start"
      },
      {
        "name": "borderRadius",
        "type": "select",
        "label": "Formato dos cantos (4px segue o raio do grupo Botões, na aba Avançado)",
        "options": [
          {
            "value": "0",
            "label": "Nenhum"
          },
          {
            "value": "4px",
            "label": "Pequeno"
          },
          {
            "value": "9999px",
            "label": "Médio"
          },
          {
            "value": "100%",
            "label": "Cheio"
          }
        ],
        "default": "4px"
      },
      {
        "name": "width",
        "type": "text",
        "label": "Largura (px, %, em ou rem; vazio usa auto)",
        "default": ""
      },
      {
        "name": "height",
        "type": "text",
        "label": "Altura (px, %, em ou rem; vazio usa auto)",
        "default": ""
      },
      {
        "name": "icon",
        "type": "icon",
        "label": "Ícone do botão (vazio não mostra ícone)",
        "default": ""
      },
      {
        "name": "iconPosition",
        "type": "select",
        "label": "Posição do ícone em relação ao texto",
        "options": [
          {
            "value": "left",
            "label": "À esquerda"
          },
          {
            "value": "right",
            "label": "À direita"
          },
          {
            "value": "top",
            "label": "Acima"
          },
          {
            "value": "bottom",
            "label": "Abaixo"
          }
        ],
        "default": "left"
      },
      {
        "name": "iconSize",
        "type": "number",
        "label": "Tamanho do ícone em px (8 a 64)",
        "min": 8,
        "max": 64,
        "default": 20
      },
      {
        "name": "containerStyles",
        "type": "textarea",
        "label": "Estilos do container (CSS livre filtrado por allowlist)",
        "default": ""
      },
      {
        "name": "buttonStyles",
        "type": "textarea",
        "label": "Estilos do botão (CSS livre filtrado por allowlist)",
        "default": ""
      },
      {
        "name": "buttonOnHoverStyles",
        "type": "textarea",
        "label": "Estilos do botão no hover (CSS livre filtrado por allowlist)",
        "default": ""
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_glossary",
    "title": "Glossário",
    "description": "Glossário A–Z em acordeão com busca, montado a partir dos artigos publicados de uma categoria.",
    "params": [
      {
        "name": "categoryAlias",
        "type": "text",
        "label": "Alias da categoria dos termos",
        "default": ""
      },
      {
        "name": "title",
        "type": "text",
        "label": "Título",
        "default": ""
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_birthdays",
    "title": "Pessoas — Aniversários",
    "description": "Mostra os próximos aniversários da equipe lidos de uma lista do próprio site (leitura only, pelo SharePoint REST) nos layouts cartões ou linha do tempo, com dia e mês — nunca o ano.",
    "params": [
      {
        "name": "title",
        "type": "text",
        "label": "Título próprio da seção (vazio oculta)",
        "default": ""
      },
      {
        "name": "layout",
        "type": "select",
        "label": "Layout",
        "options": [
          {
            "value": "cards",
            "label": "Cartões"
          },
          {
            "value": "timeline",
            "label": "Linha do tempo"
          }
        ],
        "default": "cards"
      },
      {
        "name": "listTitle",
        "type": "text",
        "label": "Título da lista do site com os aniversários",
        "default": "Birthdays"
      },
      {
        "name": "fieldNameEmail",
        "type": "text",
        "label": "Nome interno do campo de e-mail",
        "default": "email"
      },
      {
        "name": "fieldNameBirthday",
        "type": "text",
        "label": "Nome interno do campo de data de aniversário",
        "default": "Birthday"
      },
      {
        "name": "fieldNameJobTitle",
        "type": "text",
        "label": "Nome interno do campo de cargo",
        "default": "JobTitle"
      },
      {
        "name": "numberDays",
        "type": "number",
        "label": "Janela de próximos dias (1 a 60)",
        "min": 1,
        "max": 60,
        "default": 30
      },
      {
        "name": "pageSize",
        "type": "number",
        "label": "Aniversariantes por página (6 a 12)",
        "min": 6,
        "max": 12,
        "default": 6
      },
      {
        "name": "gridHeight",
        "type": "number",
        "label": "Altura da área dos cartões, em px (400 a 800)",
        "min": 400,
        "max": 800,
        "default": 600
      },
      {
        "name": "todayBirthdaysMessage",
        "type": "text",
        "label": "Mensagem para os aniversariantes de hoje",
        "default": "Congratulations !"
      },
      {
        "name": "upcomingBirthdaysMessage",
        "type": "text",
        "label": "Mensagem para os próximos aniversariantes",
        "default": "Upcoming Birthdays"
      },
      {
        "name": "noBirthdaysMessage",
        "type": "text",
        "label": "Mensagem quando não há aniversários",
        "default": "No Upcoming Birthdays"
      },
      {
        "name": "todayBirthdaysColor",
        "type": "text",
        "label": "Cor do texto da mensagem de hoje (#rgb, #rrggbb, rgb() ou rgba())",
        "default": ""
      },
      {
        "name": "upcomingBirthdaysColor",
        "type": "text",
        "label": "Cor do texto da mensagem de próximos (#rgb, #rrggbb, rgb() ou rgba())",
        "default": ""
      },
      {
        "name": "todayImage",
        "type": "text",
        "label": "URL da imagem de fundo dos cartões de hoje (vazio usa neutro)",
        "default": ""
      },
      {
        "name": "upcomingImage",
        "type": "text",
        "label": "URL da imagem de fundo dos cartões de próximos (vazio usa neutro)",
        "default": ""
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_org_chart",
    "title": "Pessoas — Organograma",
    "description": "Monta o organograma do usuário atual (gerentes acima, você, subordinados diretos abaixo) a partir dos perfis de usuário do SharePoint, somente leitura.",
    "params": [
      {
        "name": "title",
        "type": "text",
        "label": "Título próprio da seção (vazio oculta)",
        "default": "Meu organograma"
      },
      {
        "name": "showPhotos",
        "type": "checkbox",
        "label": "Mostrar fotos",
        "default": true
      }
    ],
    "builtin": true
  },
  {
    "key": "mod_site_groups",
    "title": "Pessoas — Grupos do site",
    "description": "Busca e explora os grupos do SharePoint do site atual: detalhes do grupo escolhido, lista de membros e exportação em CSV. Somente leitura.",
    "params": [
      {
        "name": "title",
        "type": "text",
        "label": "Título próprio da seção (vazio oculta)",
        "default": ""
      },
      {
        "name": "description",
        "type": "textarea",
        "label": "Texto de apoio exibido abaixo do título (vazio oculta)",
        "default": ""
      }
    ],
    "builtin": true
  }
];
export const GENERATED_ADVANCED_PARAMS = [
  {
    "name": "moduleClass",
    "type": "text",
    "label": "Classe CSS do módulo",
    "default": ""
  },
  {
    "name": "headerTag",
    "type": "select",
    "label": "Tag do título",
    "options": [
      {
        "value": "h1",
        "label": "h1"
      },
      {
        "value": "h2",
        "label": "h2"
      },
      {
        "value": "h3",
        "label": "h3"
      },
      {
        "value": "h4",
        "label": "h4"
      },
      {
        "value": "h5",
        "label": "h5"
      },
      {
        "value": "h6",
        "label": "h6"
      },
      {
        "value": "div",
        "label": "div"
      },
      {
        "value": "span",
        "label": "span"
      },
      {
        "value": "p",
        "label": "p"
      }
    ],
    "default": "h2"
  },
  {
    "name": "headerClass",
    "type": "text",
    "label": "Classe CSS do título",
    "default": ""
  },
  {
    "name": "moduleMarginTop",
    "type": "number",
    "label": "Margem superior (px)",
    "min": 0,
    "max": 400
  },
  {
    "name": "moduleMarginRight",
    "type": "number",
    "label": "Margem direita (px)",
    "min": 0,
    "max": 400
  },
  {
    "name": "moduleMarginBottom",
    "type": "number",
    "label": "Margem inferior (px)",
    "min": 0,
    "max": 400
  },
  {
    "name": "moduleMarginLeft",
    "type": "number",
    "label": "Margem esquerda (px)",
    "min": 0,
    "max": 400
  },
  {
    "name": "moduleAlign",
    "type": "select",
    "label": "Alinhamento na posição",
    "options": [
      {
        "value": "",
        "label": "Padrão"
      },
      {
        "value": "left",
        "label": "Esquerda"
      },
      {
        "value": "center",
        "label": "Centralizado"
      },
      {
        "value": "right",
        "label": "Direita"
      }
    ]
  },
  {
    "name": "moduleWidth",
    "type": "number",
    "label": "Largura na posição (%)",
    "min": 10,
    "max": 100
  },
  {
    "name": "moduleButtonBackground",
    "type": "color",
    "label": "Botões — cor de fundo"
  },
  {
    "name": "moduleButtonText",
    "type": "color",
    "label": "Botões — cor do texto"
  },
  {
    "name": "moduleButtonHoverBackground",
    "type": "color",
    "label": "Botões — fundo ao passar o mouse"
  },
  {
    "name": "moduleButtonHoverText",
    "type": "color",
    "label": "Botões — texto ao passar o mouse"
  },
  {
    "name": "moduleButtonActiveBackground",
    "type": "color",
    "label": "Botões — fundo do botão ativo ou selecionado"
  },
  {
    "name": "moduleButtonActiveText",
    "type": "color",
    "label": "Botões — texto do botão ativo ou selecionado"
  },
  {
    "name": "moduleButtonBorderColor",
    "type": "color",
    "label": "Botões — cor da borda"
  },
  {
    "name": "moduleButtonRadius",
    "type": "number",
    "label": "Botões — raio dos cantos (px)",
    "min": 0,
    "max": 40
  },
  {
    "name": "moduleButtonFontSize",
    "type": "number",
    "label": "Botões — tamanho da letra (px)",
    "min": 10,
    "max": 32
  },
  {
    "name": "moduleButtonFontWeight",
    "type": "select",
    "label": "Botões — peso da letra",
    "options": [
      {
        "value": "",
        "label": "Padrão"
      },
      {
        "value": "normal",
        "label": "Normal"
      },
      {
        "value": "bold",
        "label": "Negrito"
      }
    ]
  },
  {
    "name": "moduleButtonTextTransform",
    "type": "select",
    "label": "Botões — caixa da letra",
    "options": [
      {
        "value": "",
        "label": "Padrão"
      },
      {
        "value": "none",
        "label": "Normal"
      },
      {
        "value": "uppercase",
        "label": "MAIÚSCULAS"
      }
    ]
  }
];
