# Padrão de módulos do MiniJoomla

Situação: **vigente a partir de 12/12/2026**, por decisão do usuário. Vale para **todas as equipes e frentes**: núcleo,
nativos, CAMAP-V3, exemplos-spfx e qualquer módulo novo. A implementação está em andamento na frente de padronização
(`docs/PLANO-PADRONIZACAO-MODULOS.md`, branch `feat/padronizacao-modulos`). Até ela ser publicada, este documento é o
alvo a seguir em qualquer código novo.

## 1. Decisões do usuário (12/12/2026)

1. Todos os módulos convergem para o mesmo padrão de configuração e aparência. O objetivo é um produto completo,
   coeso, estruturalmente equalizado e intuitivo.
2. O **menu principal vira módulo** (`menu`, como o `mod_menu` do Joomla). Sem instância publicada, o menu
   embutido continua aparecendo como hoje.
3. A aba **Avançado** ganha o grupo padrão **"Botões"**, com:
   - cores: fundo, texto, fundo e texto no hover;
   - letra: tamanho, peso e caixa;
   - borda: raio e cor;
   - botão ativo: fundo e texto.
4. As opções próprias que **duplicam** o padrão são **migradas e retiradas**. Exemplos: as cores de botão do
   Glossário, do Mermaid e da Hierarquia.
5. **O R-21 ("padrão coeso de instância de módulo") foi absorvido pela frente de padronização.** O
   `docs/PLANO-R-21.md` fica arquivado como referência, e a auditoria tipo a tipo que ele propunha entra no plano da
   padronização.

## 2. O que toda instância de módulo tem

| Onde | O quê |
| --- | --- |
| Aba **Módulo** | título, mostrar título, posição (inclusive colunas de Linhas de colunas), ordem, estado, início e fim da publicação, nota |
| Aba **Parâmetros** | só o que é **próprio** do módulo; nada que repita a aba Avançado |
| Aba **Atribuição de menu** | itens de menu, tipos de página e categorias |
| Aba **Avançado** | classe CSS do módulo; tag e classe do título; margens (px); alinhamento; largura (%); **grupo Botões** |

**Título:** existe um controle só, o "Mostrar título" da instância. Parâmetro próprio com o mesmo papel (ex.:
`showTitle` dentro de um módulo) é duplicata: entra na migração.

## 3. Nomes reservados e o que não pode existir em parâmetros próprios

- **O prefixo `module` é reservado ao núcleo:** `moduleClass`, `moduleMargin*`, `moduleAlign`, `moduleWidth` e
  `moduleButton*`. Parâmetro de módulo nunca começa com `module`.
- **Proibido em parâmetros próprios:** margens externas, alinhamento ou largura na posição, e cores, letra ou borda
  de botões. Tudo isso já existe na aba Avançado.
- **Espaço interno não é duplicata:** `padding` dentro do bloco, como na Missão e na Faixa de destaque, é permitido,
  com rótulo "Espaço interno … (px)".

## 4. Grupo "Botões": parâmetros e variáveis CSS

O núcleo emite as variáveis no invólucro do módulo (`div.mj-module-box`), só as preenchidas e só com valores
validados. Cor aceita `#rgb`, `#rrggbb`, `rgb()` ou `rgba()`.

| Parâmetro (Avançado) | Variável CSS |
| --- | --- |
| `moduleButtonBackground` | `--mj-button-bg` |
| `moduleButtonText` | `--mj-button-color` |
| `moduleButtonHoverBackground` | `--mj-button-hover-bg` |
| `moduleButtonHoverText` | `--mj-button-hover-color` |
| `moduleButtonActiveBackground` | `--mj-button-active-bg` |
| `moduleButtonActiveText` | `--mj-button-active-color` |
| `moduleButtonBorderColor` | `--mj-button-border-color` |
| `moduleButtonRadius` (0 a 40) | `--mj-button-radius` (`Npx`) |
| `moduleButtonFontSize` (10 a 32) | `--mj-button-font-size` (`Npx`) |
| `moduleButtonFontWeight` (`normal`/`bold`) | `--mj-button-font-weight` (`400`/`700`) |
| `moduleButtonTextTransform` (`none`/`uppercase`) | `--mj-button-text-transform` |

## 5. Regras de CSS para quem escreve módulo ou template

1. Todo botão, ou link ou `summary` com cara de botão, **lê** as variáveis com o valor de hoje como reserva:
   `background: var(--mj-button-bg, <padrão>)`, e assim para texto, hover, ativo, borda, raio e letra. Sem opção
   preenchida, o visual tem de ser idêntico ao anterior.
1a. **Borda por estado:** em repouso, a cor da borda lê `--mj-button-border-color`. O grupo não tem variável própria
   de borda para hover e ativo. No `:hover`, a borda acompanha `--mj-button-hover-color`; no ativo, uma das
   `--mj-button-active-*`. É a prática já publicada na fase 1 (Aniversários, Glossário, Hero, Mermaid, Notícias e
   Hierarquia), e o verificador `scripts/padrao-modulos-check.mjs` aplica a mesma regra.
2. **Estado ativo** por `aria-current`, `aria-pressed="true"` ou classe de ativo do módulo, lendo
   `--mj-button-active-*`.
3. **CSS de módulo nunca declara variável** (`--x: …`), só lê.
4. Regra de botão de módulo tem especificidade de **pelo menos (0,2,0)**, prefixada pela classe raiz do módulo, para
   vencer `.camap-v3-template button`.
5. O CSS do módulo fica no pacote do módulo, **nunca** no template. O template só estiliza o shell e as posições, e o
   menu, que é estrutura do site.
6. **Seletores não dependem de filho direto da posição** (`.posição > .módulo`), porque entre os dois pode haver o
   invólucro `mj-module-box`, a grade e a célula de uma Linha de colunas.

**Folhas de template** (ex.: Cassiopeia, CAMAP-V3) seguem as mesmas regras de botão, auditadas pelo verificador em
modo `template`, com três exceções documentadas:
- o template pode declarar as próprias variáveis;
- regras dentro de `@media (forced-colors…)` e `@media print` usam cores de sistema ou de impressão, por
  acessibilidade;
- variantes **semânticas** escolhidas pelo autor (`.btn-secondary`, `.btn-success`, `.btn-info`, `.btn-warning`,
  `.btn-danger`, `.btn-light`, `.btn-dark`, `.btn-link`) mantêm **só as cores** do significado (fundo, texto e borda);
  raio e letra delas continuam lendo as variáveis.

## 6. Critério de entrada de um módulo novo ou de versão nova

- [ ] Nenhum parâmetro próprio repete a aba Avançado (seção 3), e nenhum nome começa com `module`.
- [ ] Botões seguem a seção 5, provado por teste: variável lida, padrão igual ao anterior, especificidade ≥ (0,2,0),
  nenhuma variável declarada.
- [ ] Renderiza correto com e sem `mj-module-box` (margens, largura e Botões preenchidos) e dentro de uma coluna de
  Linha de colunas.
- [ ] Mudança de parâmetro existente: nunca mudar `default`, `type`, `options`, `min`/`max` ou `maxLength`, porque
  isso bloqueia o "Atualizar". Pode mudar rótulo, acrescentar parâmetro ou retirar parâmetro (o valor antigo fica
  guardado como não declarado). Retirada de duplicata vem com migração dos valores gravados.
- [ ] Alvo 1920×1080; aceite pelo DOM no site real.

## 7. Coordenação entre equipes

- **Donos:**
  - **frente de padronização (coordenador Claude):** botões, menu como módulo, breadcrumbs, `showTitle` duplicado,
    auditoria da aba Avançado por tipo (ex-R-21) e migração das opções duplicadas;
  - **coordenador ChatGPT:** R-01, R-03, R-06 e as demais ondas do roadmap.
- **Arquivos do núcleo** que a padronização altera: `module-catalog.js`, `extension-input.js`, `dynamic-modules.js`,
  `registry.js`, `index.js`, `src/modules/mod_menu/**` e `com_modules/tmpl/module/edit.js`. Quem tocar nesses
  arquivos em outra frente avisa o outro coordenador, e quem integrar depois faz o rebase e roda as suítes
  completas.
- **Versão única do MiniJoomla:** as publicações saem em sequência, sempre do `main` atualizado. Antes de publicar,
  confira o `package.json` do `main` e use a próxima versão livre. Nunca publique de branch sem rebase.
- **Run Orca compartilhada** (`run_7c103ca724be`): relatórios de trabalhadores podem chegar ao coordenador errado.
  Use títulos com prefixo da frente ("Padronizacao …", "R-01 …") e encaminhe ao dono o que não for seu.

## 7. Critérios de entrada por tipo de extensão (externos, atualizados em 15/12/2026)

Os quatro tipos têm critérios de entrada distintos; a descoberta/registro nunca executa código:

- **Módulo**: perfil `joomla-xml-v1` em `modules/mod_<nome>/`, contrato `{ default: { render, bind? } }`,
  parâmetros em `<config>`; instâncias continuam com posições/atribuições de hoje.
- **Plugin**: perfil `joomla-xml-v1` em `plugins/<group>/<nome>/`; o manager aceita os SEIS grupos do
  manifesto (`content`, `system`, `search`, `editors`, `user`, `extension`) como rótulo organizacional
  compartilhando os MESMOS eventos reais do manager — nenhum hook novo por esta mudança.
- **Template**: `templates/<nome>/templateDetails.xml` + `index.js` `renderShell`; registro inicial XML é
  **register-only**; revisão/reversão seguem no serviço próprio (`template-revision-service`), que não é
  substituído pelo registro.
- **Componente externo** (NOVO): `components/com_<nome>/` com `<filename component="com_<nome>">` entrypoint;
  rotas/views/menu/serviços/adminPages declarados em DADOS no manifesto (namespace `mj:`); rotas públicas sob
  `/c/<element>/`; menu tipo `component` com path literal; export `{ views, bind?, adminPages?, services? }`
  validado antes de ativar; dependências verificadas em duas fases com ciclos obrigatórios recusados;
  Type=Component exige schemaVersion 3 (prova `probeExtensionTypeColumn`) e a migração do Choice é operacional
  (deploy com prévia/confirmar/readback). Contrato completo em
  [CONTRATO-COMPONENTES-EXTERNOS.md](CONTRATO-COMPONENTES-EXTERNOS.md).
