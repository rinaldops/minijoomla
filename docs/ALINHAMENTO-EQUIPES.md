# Alinhamento entre as equipes do MiniJoomla

Documento de coordenação entre o **Time-Claude** (padronização de módulos; coordenador Claude) e o **Time GPT**
(roadmap: R-01, R-03, R-06 e seguintes; coordenador ChatGPT). Nomes definidos pelo usuário em 12/12/2026.
Atualizado em 12/12/2026. Os dois coordenadores mantêm este
arquivo; quem muda uma regra registra aqui a data e o motivo.

## 1. O que o Time-Claude entregou (padronização) (primeira fase, no ar em 12/12/2026)

| Peça | Versão | Commit | Conteúdo |
| --- | --- | --- | --- |
| MiniJoomla | **0.22.0** | `642f464`, docs em `397e18f` | grupo "Botões" na aba Avançado (variáveis `--mj-button-*`); tipo `menu` selecionável e instância substituindo o menu embutido; `isCssColor()` compartilhado; empacotador aceita `%` numérico em fallback de `var()` |
| Template CAMAP-V3 | 0.20.60 | web-devs `f0096fc` | botão genérico e menu leem `--mj-button-*`; seletores do menu independentes do invólucro |
| exemplos-spfx | 0.4.0 | `17f6a18` | botões leem as variáveis; Glossário, Mermaid e Hierarquia sem cores próprias |
| Módulos CAMAP | Hero 0.4.0, Faixa 0.6.0, Missão 0.5.0 | web-devs `f0096fc` | ações leem as variáveis; margens próprias passaram a se chamar "Espaço interno" |

**Dados de produção:**
- instância "Menu principal" (id 40, `menu-principal`, todas as páginas);
- cores antigas das instâncias 28, 30 e 31 migradas para `moduleButton*`;
- raízes em 10 de 10.

**Rollback do núcleo:** desativar a instância 40 **antes** de voltar para a 0.21.0.

**Documentos:**
- `docs/PADRAO-MODULOS.md`: o padrão vigente para todas as equipes;
- `docs/PLANO-PADRONIZACAO-MODULOS.md`: plano e aceite;
- `docs/CONTRATOS.md`: seção "Grupo Botões e menu como módulo (0.22.0)".

## 2. Diretrizes que valem para as duas equipes

1. **O padrão de módulos é obrigatório** (`docs/PADRAO-MODULOS.md`):
   - o prefixo `module` é reservado ao núcleo;
   - parâmetros próprios não repetem a aba Avançado;
   - todo botão lê `var(--mj-button-…, <valor anterior>)`, com especificidade de pelo menos (0,2,0) e sem declarar
     variável;
   - seletores não dependem de filho direto da posição;
   - todo módulo novo passa pelo critério de entrada da seção 6 do padrão.
2. **Layouts alternativos (R-01) e o padrão:**
   - um layout alternativo de módulo ou de componente desenha **dentro** do invólucro que o núcleo já monta;
   - o `div.mj-module-box`, com margens, largura e variáveis `--mj-button-*`, continua vindo do
     `registry.renderPosition`;
   - o layout não recria nem remove o invólucro, não emite `style` com variáveis e lê as variáveis em todo botão;
   - o menu desenhado por instância (`menu`) também pode ter layout alternativo, mas o HTML padrão tem de continuar
     idêntico ao do menu embutido.
3. **Versão única do MiniJoomla.**
   - **Ordem combinada:**
     - **0.23.0 = R-01** (já na branch `r01-layouts`, sincronizada com `397e18f`);
     - **0.24.0 = segunda fase da padronização** (parte do núcleo);
     - versões seguintes na ordem de chegada.
   - Publicar sempre do `main` atualizado. Quem publica avisa o outro coordenador **antes** de ativar e manda a
     versão e o commit **depois**.
4. **Antes de publicar:**
   - rebase sobre o `main`;
   - suíte completa (`npm test`, mais de 10 min, timeout de 60 min) e `npm run test:exemplos-spfx`;
   - revisão independente;
   - assinatura das rotas antes e depois (`tmp/linha-colunas/assinatura.mjs`).

   **Depois de ativar:** recarregar com desvio de cache antes de concluir que quebrou (lição de 12/12).
5. **Commits:**
   - sempre por pathspec;
   - nunca versionar arquivos não commitados da outra equipe;
   - no checkout principal `web-devs/MINIJOOMLA`, só fast-forward (`git merge --ff-only origin/main`).
6. **Orca:**
   - a run `run_7c103ca724be` é compartilhada, e relatórios podem chegar ao coordenador errado;
   - prefixos de título: **"Padronizacao …"** e **"R-xx …"**;
   - quem receber relatório da outra frente repassa ao dono.
7. **Worktrees:**
   - a `MINIJOOMLA-worktree01` é do Time GPT;
   - a padronização usa a `MINIJOOMLA-worktree02`, recriada para a segunda fase;
   - nunca mexer na worktree da outra frente.
8. **Finais de linha:**
   - worktrees novas saem com CRLF onde o checkout principal tem LF;
   - normalize **comparando os bytes** com o checkout principal e preserve os arquivos que nele são CRLF (ex.:
     `docs/licenses/GPL-2.0.txt`, cujo hash é conferido nos testes);
   - nunca ative `extensions.worktreeConfig` no web-devs, porque ele é submódulo e a configuração quebra a worktree.

## 3. O que o Time-Claude fará daqui por diante (segunda fase)

### Trilha 1: agora, sem tocar o núcleo

**Situação: concluída e no ar em 12/12/2026** (`main` em `f9fc69d`).
- **exemplos-spfx 0.5.0** publicado: os 15 módulos estão registrados na 0.5.0, a raiz 0.4.0 saiu e há 10 de 10 raízes.
  A assinatura das 11 rotas ficou idêntica antes e depois.
- **Verificador comum:** `scripts/padrao-modulos-check.mjs` (`checkModuleStandard`), com auditorias por renderização em
  `tests/padrao-modulos-{nativos,spfx,camap}.test.js`. Módulo novo das duas equipes deve passar por ele.
- **Cassiopeia lendo `--mj-button-*`:** a mudança está no `main`, mas só chega ao site com a próxima versão do núcleo
  (0.24.0, trilha 2).

**Arquivos:**
- `extensions/exemplos-spfx/**` e `tests/exemplos-spfx/**`;
- testes novos de auditoria em `tests/padrao-modulos-*.test.js`, registrados em `tests/run-tests.js` e
  `scripts/stage-contributor.js`, só acrescentando linhas.

**Trabalho:**
- **Auditoria tipo a tipo:** prova, por teste, que cada tipo de módulo cumpre o padrão. São 15 nativos mais `menu`,
  9 CAMAP e 15 do exemplos-spfx. Para cada um:
  - formulário com a aba Avançado;
  - gravação e leitura do `settingsJson`;
  - desenho com e sem `mj-module-box`;
  - desenho dentro de uma coluna de Linha de colunas;
  - botões lendo as variáveis.
- **`mod_mj_content_rollup`:** o `showTitle` próprio duplica o "Mostrar título" da instância. Migrar e retirar.
- **`mod_mj_enhanced_button`:** o `borderRadius` próprio duplica `moduleButtonRadius`. Migrar e retirar.
  `width`, `height` e `buttonAlignment` são do próprio botão, não da posição, e ficam; a auditoria documenta.
- **`mod_mj_custom_links`:** classificar as cores `--mod-*` (cartão de conteúdo, não botão) e documentar.
- **Publicação:** exemplos-spfx **0.5.0**, independe da versão do núcleo.

### Trilha 2: depois de o R-01 (0.23.0) entrar no `main`

**Situação: concluída e no ar em 13/12/2026 com o MiniJoomla 0.24.0** (`main` em `bc5aa5a`).
- **Breadcrumbs como módulo:** contrato em `docs/CONTRATOS.md`. No CAMAP-V3, a instância vai na posição
  `breadcrumbs`; o template não mudou.
- **A mesma versão levou:** os temas integrados Corporativo e Criativo, o esquema Petrobras do Cassiopeia e o
  Cassiopeia lendo `--mj-button-*`.
- **Publicação:** sem `update-hybrid-pages`, porque o usuário removeu as páginas híbridas. A ativação no camap-agp
  exige `--public-page Default.aspx --mse-layout FullBleed`.

**Arquivos:**
- `module-catalog.js`, `extension-input.js` e `index.js`;
- `src/modules/mod_breadcrumbs/**`;
- `com_modules/tmpl/module/edit.js`, se preciso;
- CSS da trilha de navegação no template CAMAP-V3 (web-devs).

**Trabalho:**
- **Breadcrumbs como módulo**, no mesmo desenho do menu: tipo selecionável, HTML idêntico ao embutido e
  substituição sem duplicar.
- **Publicação:** MiniJoomla **0.24.0**, mais o template, se os seletores da trilha precisarem ficar independentes
  do invólucro.

## 4. Como manter o merge fácil

- **R-01 (0.23.0):** publique primeiro. A padronização só começa a trilha 2 depois do merge do R-01 no `main` e
  rebaseia sobre ele.
- **Arquivos centrais** (`index.js`, `registry.js`, `dynamic-modules.js`, `com_modules/tmpl/module/edit.js` e
  `module-catalog.js`): enquanto o R-01 não estiver no `main`, a padronização **não** altera esses arquivos. Depois,
  quem alterar avisa antes.
- **Listas compartilhadas** (`tests/run-tests.js` e `scripts/stage-contributor.js`): as duas equipes só
  **acrescentam** linhas, no fim do bloco respectivo, para evitar conflito.
- **Documentos compartilhados** (`docs/CONTRATOS.md`, `docs/EXTENSOES.md` e `docs/ROADMAP-PARIDADE-JOOMLA.md`): cada
  equipe edita só as próprias seções, novas e ao fim do arquivo ou na seção do próprio item.
- **Testes de terceiros:** se uma mudança do Time GPT quebrar um teste da padronização (`menu-module`,
  `module-button-style`, `padrao-modulos-*`), ou o contrário, o dono do teste é avisado antes de alterar a
  expectativa.
