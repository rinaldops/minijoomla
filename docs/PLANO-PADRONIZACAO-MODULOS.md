# Plano: padronização da aparência dos módulos e menu principal como módulo

Situação: **primeira fase publicada em 12/12/2026**: MiniJoomla 0.22.0, exemplos-spfx 0.4.0, template CAMAP-V3 0.20.60,
Hero 0.4.0, Faixa de destaque 0.6.0 e Missão 0.5.0. O aceite está na seção 9. Da segunda fase (seção 6A), a trilha 1
está no ar desde 12/12/2026: exemplos-spfx 0.5.0, verificador do padrão e auditoria tipo a tipo (`main` em `f9fc69d`).
A trilha 2 (breadcrumbs como módulo) está no ar desde 13/12/2026 com o MiniJoomla 0.24.0 (`main` em `bc5aa5a`).

## 1. Objetivo

Fazer todos os módulos desenvolvidos até agora seguirem o mesmo padrão de configuração e aparência: nativos do
MiniJoomla, CAMAP-V3 e exemplos-spfx. Isso torna o produto coeso e intuitivo.

### O que o inventário mostrou (12/12/2026)

| Tema | Situação |
| --- | --- |
| Aba **Avançado** (classe, tag do título, margens, alinhamento, largura) | **Já existe para todos os módulos**: conferido no painel real em Missão (CAMAP), HTML personalizado (nativo) e Botão aprimorado (SPFX) |
| Cores e letras dos botões | Só 3 módulos SPFX têm opções, com nomes diferentes. Glossário: 10 (`letterBg`, `letterColor`, `letterHover*`, `letterActive*`, `buttonBg`, `buttonColor`). Mermaid e Hierarquia: 4 cada (`buttonBackgroundColor`, `buttonTextColor`, `buttonHover*`). Os demais módulos com botões (Aniversários, Visualizador de grupos, Hero SPFX, Notícias, Hero e Faixa de destaque CAMAP, Busca nativa) não têm nenhuma |
| Menu principal | **Não é um módulo**: o núcleo desenha o menu e o template CAMAP o pinta com cores fixas no CSS (itens verdes) |
| Margens próprias da Missão e da Faixa de destaque | **Não duplicam a aba Avançado.** São espaço interno (`padding` dentro do bloco, padrão de 72 px); levá-las para fora mudaria o visual |

## 2. Decisões do usuário (12/12/2026)

1. **O menu principal vira módulo**, como no Joomla (`mod_menu` numa posição). Sem instância publicada, o menu atual
   continua aparecendo como hoje.
2. **Grupo padrão "Botões" na aba Avançado**, com:
   - cores: fundo, texto, fundo e texto no hover;
   - letra: tamanho, peso e caixa;
   - borda: raio e cor;
   - botão ativo: fundo e texto.
3. **Opções antigas duplicadas: migrar e retirar.** Vale para as cores do Glossário, do Mermaid e da Hierarquia. As
   margens da Missão e da Faixa de destaque não são duplicatas (seção 1): ficam, reetiquetadas como "Espaço interno".
4. **Raízes de extensões:** autorizado o procedimento da vaga temporária (Cards 0.5.0) para atualizar os módulos
   CAMAP desta tarefa, removendo a raiz anterior só depois de conferir a versão registrada.

## 3. Por que este desenho

- **Uma fonte só:** as opções de botões ficam na aba Avançado, comum a todos os módulos, com os mesmos nomes. Quem
  edita aprende uma vez.
- **Variáveis CSS herdadas:**
  - o núcleo converte as opções em variáveis CSS inline no invólucro do módulo (`div.mj-module-box`), gerado só a
    partir de valores validados;
  - cada CSS de botão lê a variável com o seu padrão atual como reserva: `var(--mj-button-bg, <padrão de hoje>)`;
  - sem nenhuma opção preenchida, **nada muda**: mesmo HTML e mesmo visual;
  - um módulo novo segue o padrão só lendo as variáveis.
- **O template também lê as variáveis** na regra genérica de botão. Por isso botões sem CSS próprio, como o da
  Busca nativa, também seguem o padrão.
- **Menu como módulo** é o modelo do Joomla. Com isso, o menu ganha as mesmas abas (Parâmetros, Atribuição e
  Avançado) e o mesmo grupo "Botões", aplicado aos itens do menu. O botão ativo corresponde ao item da página atual.

## 4. Contrato comum

### 4.1 Parâmetros do grupo "Botões" (`MODULE_ADVANCED_PARAMS`, depois de `moduleWidth`)

O prefixo `module` evita colisão com parâmetros próprios de extensões. É a lição das margens da 0.20.0.

| Nome | Tipo | Faixa ou opções | Rótulo no painel |
| --- | --- | --- | --- |
| `moduleButtonBackground` | color | vazio = padrão | Botões — cor de fundo |
| `moduleButtonText` | color | | Botões — cor do texto |
| `moduleButtonHoverBackground` | color | | Botões — fundo ao passar o mouse |
| `moduleButtonHoverText` | color | | Botões — texto ao passar o mouse |
| `moduleButtonActiveBackground` | color | | Botões — fundo do botão ativo ou selecionado |
| `moduleButtonActiveText` | color | | Botões — texto do botão ativo ou selecionado |
| `moduleButtonBorderColor` | color | | Botões — cor da borda |
| `moduleButtonRadius` | number | 0 a 40 (px) | Botões — raio dos cantos (px) |
| `moduleButtonFontSize` | number | 10 a 32 (px) | Botões — tamanho da letra (px) |
| `moduleButtonFontWeight` | select | `''` Padrão, `normal` Normal, `bold` Negrito | Botões — peso da letra |
| `moduleButtonTextTransform` | select | `''` Padrão, `none` Normal, `uppercase` MAIÚSCULAS | Botões — caixa da letra |

Nenhum parâmetro declara `default`, porque vazio significa "usa o padrão do módulo ou do template".

### 4.2 Variáveis CSS emitidas no invólucro (só as preenchidas)

| Parâmetro | Variável | Valor |
| --- | --- | --- |
| moduleButtonBackground | `--mj-button-bg` | cor validada |
| moduleButtonText | `--mj-button-color` | cor validada |
| moduleButtonHoverBackground | `--mj-button-hover-bg` | cor validada |
| moduleButtonHoverText | `--mj-button-hover-color` | cor validada |
| moduleButtonActiveBackground | `--mj-button-active-bg` | cor validada |
| moduleButtonActiveText | `--mj-button-active-color` | cor validada |
| moduleButtonBorderColor | `--mj-button-border-color` | cor validada |
| moduleButtonRadius | `--mj-button-radius` | `Npx` |
| moduleButtonFontSize | `--mj-button-font-size` | `Npx` |
| moduleButtonFontWeight | `--mj-button-font-weight` | `400` ou `700` |
| moduleButtonTextTransform | `--mj-button-text-transform` | `none` ou `uppercase` |

- **Cor validada:** `#rgb`, `#rrggbb`, `rgb()` ou `rgba()`, com a mesma validação do tipo `color` (0.19.0). Texto
  livre nunca entra no `style`.
- **Invólucro:** as variáveis entram no mesmo `style` do `div.mj-module-box`, ao lado de margens e largura. Só com
  variáveis, o invólucro é um bloco comum, sem largura nem `inline-block`.

### 4.3 Como cada CSS lê as variáveis

- `background: var(--mj-button-bg, <padrão>)` e `color: var(--mj-button-color, <padrão>)`. No `:hover`:
  `var(--mj-button-hover-bg, <padrão de hover>)` e `var(--mj-button-hover-color, …)`.
- **Ativo ou selecionado** (`aria-current`, `aria-pressed="true"` ou a classe de ativo do módulo):
  `var(--mj-button-active-bg, …)` e `var(--mj-button-active-color, …)`.
- **Borda:** `border-color: var(--mj-button-border-color, …)`; **raio:** `border-radius: var(--mj-button-radius, …)`.
- **Letra:** `font-size: var(--mj-button-font-size, …)`, `font-weight: var(--mj-button-font-weight, …)` e
  `text-transform: var(--mj-button-text-transform, …)`.
- **CSS de módulo não declara variáveis**, só lê (regra existente). Toda regra de botão de módulo tem especificidade
  de pelo menos (0,2,0), para vencer `.camap-v3-template button`.

## 5. Menu principal como módulo

- **Tipo selecionável:** `menu` passa a ser um tipo nativo no painel, "Menu", com os parâmetros que o pacote
  `mod_menu` já declara: nível inicial, nível final e mostrar todos os filhos. O contrato não muda.
- **Desenho:** a instância desenha **exatamente o mesmo HTML** que o menu embutido de hoje, com os mesmos dados, link
  e item ativo, em cada escopo (site e cabeçalho das páginas híbridas). `bindMenuTree` continua ligando os submenus.
- **Substituição sem duplicar:** se a página tem pelo menos uma instância de `menu` desenhada, o núcleo **não** passa
  o menu embutido ao template (`menus: ''`). Sem instância, o comportamento é o de hoje. Isso vale no escopo `full`,
  no escopo `header` das híbridas e no modo "só cabeçalho".
- **Template CAMAP:** as regras de `menu-principal` passam a ler as variáveis da seção 4.3, com os padrões atuais:
  - item: fundo verde e texto branco;
  - hover e item atual: verde escuro;
  - raio de 7 px;
  - letra de 14 px, peso 600.

  O submenu usa as mesmas variáveis.
- **Dados de produção:** depois da ativação, crio a instância "Menu principal": tipo `menu`, posição
  `menu-principal`, atribuição a todas as páginas, sem título. **Rollback:** desativar essa instância **antes** de
  voltar o núcleo, porque a versão antiga desenharia o menu duas vezes.

## 6. Frentes, arquivos e versões

| Frente | Worktree | Arquivos (exclusivos) | Versão |
| --- | --- | --- | --- |
| A, núcleo | MINIJOOMLA-worktree02 | `module-catalog.js`, `extension-input.js`, `dynamic-modules.js`, `registry.js`, `index.js`, `src/modules/mod_menu/**`, painel do formulário se preciso, testes novos | MiniJoomla 0.22.0, ou a próxima livre |
| B, exemplos-spfx | MINIJOOMLA-worktree02 | `extensions/exemplos-spfx/**`, `tests/exemplos-spfx/**` | pacote 0.4.0 |
| C, CAMAP-V3 | web-devs-worktree01 | `CAMAP-V3/minijoomla-template/css/**`, `xml-packages/mod_camap_v3_{hero,feature_band,mission}/**`, testes do template | template 0.20.60; hero 0.4.0, feature-band 0.6.0, mission 0.5.0 |

**Frente B:**
- os módulos com botões leem as variáveis;
- Glossário, Mermaid e Hierarquia perdem os parâmetros de cor e o `style="--mod-…"` correspondente;
- os valores gravados no ar migram para `moduleButton*` antes da troca. Mapa:
  - Glossário: `letterBg` → fundo, `letterColor` → texto, `letterHoverBg`/`letterHoverColor` → hover,
    `letterActiveBg`/`letterActiveColor` → ativo. `buttonBg`/`buttonColor` (demais botões) só preenchem o fundo e o
    texto se as letras estiverem vazias;
  - Mermaid e Hierarquia: `buttonBackgroundColor` → fundo, `buttonTextColor` → texto,
    `buttonHoverBackgroundColor`/`buttonHoverTextColor` → hover.

**Frente C:**
- a regra genérica de botão e as do menu no template leem as variáveis;
- as ações do Hero e da Faixa de destaque leem as variáveis;
- as margens da Missão e da Faixa de destaque viram "Espaço interno superior (px)" etc. (só o rótulo muda, que é
  permitido).

**Sequência com o R-01.** Outro coordenador implementa o R-01 (layouts alternativos) em `MINIJOOMLA-worktree01`, nas
mesmas áreas de desenho. Antes de publicar, rebaseio esta branch no `main` atualizado e repito as suítes. A versão do
MiniJoomla será a próxima livre nesse momento.

## 6A. Segunda fase: escopo absorvido do R-21 (decisão do usuário, 12/12/2026)

O R-21 ("padrão coeso de instância de módulo") passa para esta frente. O `docs/PLANO-R-21.md`, do outro coordenador,
fica arquivado como referência. O padrão vigente para todas as equipes está em `docs/PADRAO-MODULOS.md`. Depois da
publicação da primeira fase, entram:

1. **Auditoria tipo a tipo da aba Avançado**, de ponta a ponta, em todos os tipos: os 15 nativos instanciáveis, o
   `menu`, os 9 CAMAP-V3 e os 15 do exemplos-spfx. Para cada tipo, provar por teste:
   - formulário;
   - gravação e leitura do `settingsJson`;
   - desenho com e sem `mj-module-box`;
   - desenho dentro de uma coluna de Linha de colunas.

   As lacunas encontradas viram correção.
2. **`showTitle` duplicado:** o `mod_mj_content_rollup` tem parâmetro próprio com o papel do "Mostrar título" da
   instância. Vale a mesma decisão de "migrar e retirar".
3. **Breadcrumbs como módulo**, no mesmo desenho do menu: tipo selecionável e fallback para o embutido sem instância.
4. **Critério de entrada** de módulos novos: seção 6 de `docs/PADRAO-MODULOS.md`, com teste que o aplique aos
   pacotes.

## 7. Testes e aceite

- **Núcleo:**
  - cada parâmetro, sua variável e seus limites;
  - valor inválido não emitido;
  - HTML idêntico sem opções;
  - menu por instância com HTML idêntico ao embutido em cada escopo;
  - sem duplicação;
  - fallback sem instância.
- **Módulos:** cada CSS de botão lê as variáveis, com especificidade de pelo menos (0,2,0); parâmetros retirados
  continuam aceitos como não declarados (rollback).
- **Aceite no site real a 1920:**
  1. assinatura antes e depois da ativação, com as rotas idênticas;
  2. depois, no módulo "Menu principal" e num módulo de teste com botões, preencher as opções e medir pelo DOM as
     cores e letras computadas (`getComputedStyle`) e o item ativo;
  3. limpar as opções e conferir a volta ao padrão.

## 8. Rollback

Na ordem:
1. Desativar a instância "Menu principal".
2. Voltar o núcleo para 0.21.0, nas quatro páginas juntas.
3. "Desfazer revisão" no template.
4. "Reverter versão" dos módulos atualizados.

Os parâmetros retirados continuam gravados como não declarados, então a reversão dos módulos recupera os valores.

## 9. Aceite da primeira fase (12/12/2026)

- **Publicação.** MiniJoomla 0.22.0 nas quatro páginas.
  - A primeira ativação deixou a home sem template por alguns minutos, e voltei para a 0.21.0.
  - O diagnóstico na página real mostrou que a 0.22.0 monta corretamente; a falha foi de primeiro carregamento logo
    após a troca. As ativações seguintes foram estáveis.
  - **Lição:** depois de ativar, recarregue com desvio de cache antes de concluir que quebrou.
- **Regressão.** As 11 rotas do menu ficaram idênticas (posições, módulos e medidas) depois de cada etapa:
  1. núcleo 0.22.0;
  2. instância "Menu principal" (id 40);
  3. pacote exemplos-spfx 0.4.0;
  4. Hero 0.4.0, Faixa de destaque 0.6.0 e Missão 0.5.0;
  5. template 0.20.60.
- **Migração.** As cores antigas das instâncias 28 (Hierarquia), 30 (Glossário) e 31 (Mermaid) foram copiadas para
  `moduleButtonBackground`/`moduleButtonText`, conferidas na releitura. As chaves antigas ficaram gravadas, para o
  rollback.
- **Raízes.** A vaga temporária (Cards 0.5.0) foi usada para o pacote e para os três módulos CAMAP. Cada raiz antiga
  só saiu depois de a versão nova ser conferida no registro. As raízes terminaram em 10 de 10.
- **Funcionalidade, medida pelo DOM a 1920 com opções preenchidas e depois restauradas:**

  | Medida | Com opções | Sem opções |
  | --- | --- | --- |
  | Menu: item | `#1f4e79` | verde `rgb(0,134,107)` |
  | Menu: link | branco, 16 px, 700, MAIÚSCULAS, raio 0 | branco, 14 px, 600, normal, raio 7 px |
  | Menu: item atual | `#f2c200`, texto preto | verde escuro, texto branco |
  | Botão aprimorado | `#8b0000`, 18 px | verde `rgb(11,110,79)`, 16 px |

  O raio do Botão aprimorado ficou em 4 px porque o campo próprio "Raio da borda" vence. Fica para a auditoria da
  segunda fase.
- **Qualidade:**
  - MiniJoomla `npm test` 158/158 (mais a suíte opcional, que passou isolada);
  - exemplos-spfx 216/216;
  - template 23/23;
  - revisão independente APROVADA, com o achado menor 2 corrigido e reconferido.
