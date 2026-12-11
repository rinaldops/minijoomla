# Plano: Linha de colunas (posições dinâmicas) — MiniJoomla 0.21.0

Situação: **implementado na MiniJoomla 0.21.0** (commit `b5db909`, no ar em 11/12/2026). Plano aprovado pelo usuário
em 11/12/2026, com as quatro escolhas da fase 1 confirmadas. O aceite está na seção 10.
Escopo: núcleo MiniJoomla (site e painel). O template CAMAP-V3 e o pacote exemplos-spfx não mudam.

## 1. Objetivo

Hoje o layout de uma página MiniJoomla depende das posições que o template declara (`main-top`, `main-bottom`,
`sidebar-right-top`…). Para dividir uma área em colunas é preciso mudar o template. A revisão de template do painel
nem permite acrescentar posições: ela recusa qualquer mudança em `positions`/`paramDefinitions`.

No SharePoint, o próprio editor da página monta seções de 1, 2 ou 3 colunas, uma depois da outra, sem mexer em código.

A **Linha de colunas** traz esse recurso ao MiniJoomla. É um tipo de módulo do núcleo que, publicado numa posição do
template, divide a largura dessa posição em colunas iguais, e **cada coluna vira uma posição nova**, com o nome que o
usuário escolher. Qualquer módulo (nativo, CAMAP-V3 ou exemplos-spfx) pode então ser publicado numa coluna.

Exemplo: uma Linha de colunas na `main-bottom` com 3 colunas chamadas `cel-left`, `cel-mid` e `cel-right`, e um
Botão aprimorado em cada uma, mostra três botões lado a lado, cada um confinado a 1/3 da largura.

## 2. Decisões do usuário (11/12/2026)

| Decisão | Valor |
| --- | --- |
| Número de linhas por Linha de colunas | **1** (para reduzir a complexidade) |
| Nome das colunas | **Livre**, escolhido pelo usuário |
| Coluna sem módulo | **Mantém o espaço** (como no SharePoint) |

## 3. Por que isto sai do desenho padrão do Joomla, e por que vale a pena

- **No Joomla original**, o template define as posições e o administrador só escolhe em qual delas cada módulo
  aparece. Layouts em colunas livres vêm de "construtores de página" de terceiros (Gantry, Helix Ultimate,
  SP Page Builder, YOOtheme), não do núcleo.
- **O MiniJoomla tem uma restrição que o Joomla não tem:** o template é um pacote imutável publicado no SharePoint, e a
  revisão pelo painel não aceita posições novas. Cada mudança de layout vira uma versão de template, com publicação e
  ativação. A Linha de colunas tira essa dependência para o caso mais comum, que é dividir uma área em colunas.
- **O que se preserva do Joomla:** o conceito de posição continua o mesmo. Uma coluna é só uma posição a mais, e o
  módulo dentro dela segue as mesmas regras de publicação, atribuição por item de menu, ordem, título e opções
  avançadas. Nenhum contrato de extensão muda: nenhum módulo existente precisa ser alterado para funcionar numa
  coluna.
- **A peça é do núcleo, e não uma extensão comum,** porque precisa de três coisas que só o núcleo faz:
  1. aceitar no painel uma posição que não está no template;
  2. desenhar os módulos de uma coluna antes da linha que os contém;
  3. carregar o CSS e ligar o comportamento (`bind`) dos módulos das colunas.

## 4. Como vai funcionar (desenho técnico)

### 4.1 O tipo de módulo "Linha de colunas"

- Tipo nativo do núcleo, chave `layout-row`, rótulo "Linha de colunas", ao lado de `custom-html`, `articles-latest` etc.
- Parâmetros:
  - **Número de colunas:** 2, 3 ou 4.
  - **Nome da coluna 1, 2, 3, 4:** texto; só os N primeiros valem.
  - **Espaço entre colunas (px):** 0 a 80, padrão 24.
- As opções avançadas que já existem (margens, alinhamento, largura em %, classe CSS) valem para a linha inteira, como
  para qualquer módulo.

**Justificativa:** 2 a 4 colunas cobrem as seções do SharePoint (2 e 3 colunas) e o caso de 4 cartões lado a lado;
mais que isso fica estreito demais a 1920 px. As colunas são sempre iguais nesta versão (decisão "na dúvida, o mais
simples"). Proporções como 2/3 + 1/3 ficam para uma fase opcional (seção 9).

### 4.2 Regras do nome da coluna

- Letras minúsculas, dígitos e hífen; começa com letra; 2 a 40 caracteres (`^[a-z][a-z0-9-]{1,39}$`).
- **Único no site:** duas colunas, da mesma linha ou de linhas diferentes, não podem ter o mesmo nome.
- **Não pode repetir uma posição de template** registrado (`main-bottom`, `footer`…) nem os nomes reservados do núcleo
  (`sidebar`, `content`, `component`).

**Justificativa:** o nome é a chave que liga o módulo à coluna. Unicidade e a proibição de nomes de template evitam o
módulo aparecer no lugar errado. Os caracteres restritos permitem usar o nome com segurança em atributos HTML e
seletores CSS, sem escape.

### 4.3 Posições dinâmicas (núcleo)

- **No site:** a cada navegação, o núcleo lê as instâncias de `layout-row` publicadas e atribuídas à página e soma os
  nomes de coluna delas à lista de posições conhecidas daquela página.
- **Corrige um comportamento de hoje:** atualmente um módulo numa posição desconhecida cai na `sidebar`
  (`dynamic-modules.js:325`). Um módulo cuja coluna não está na página passa a **não ser exibido**, em vez de ir para a
  lateral.
- **No painel:** a validação de posição (`admin-service.js:1145`, "position deve ser declarada por um template
  registrado") passa a aceitar também os nomes de coluna de qualquer Linha de colunas não excluída.

### 4.4 Desenho em duas passadas

1. O núcleo desenha todas as posições comuns e as colunas, como hoje (`index.js:627-646`). O HTML de cada coluna fica
   em `renderedModules[nome-da-coluna]`.
2. Em seguida, desenha as Linhas de colunas. Cada linha recebe o HTML das suas colunas e monta a grade:

   ```html
   <div class="mj-layout-row" data-mj-layout-row style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:24px">
     <div class="mj-layout-row__cell" data-mj-cell="cel-left">…módulos…</div>
     <div class="mj-layout-row__cell" data-mj-cell="cel-mid"></div>   <!-- vazia: mantém o espaço -->
     <div class="mj-layout-row__cell" data-mj-cell="cel-right">…módulos…</div>
   </div>
   ```

- O estilo da grade vai **inline**, gerado só a partir de números validados: funciona em qualquer template, sem CSS
  novo no template. Esse é o objetivo central do recurso.
- **CSS e `bind`:** os módulos das colunas são desenhados no mesmo laço que os demais. Por isso entram
  automaticamente em `activeModuleKeys`, que carrega o CSS de cada extensão e liga o comportamento. Nenhum módulo
  precisa saber que está numa coluna.

### 4.5 Proteções

| Risco | Proteção |
| --- | --- |
| Linha dentro de coluna (recursão) | O painel recusa publicar `layout-row` em posição de coluna; o núcleo ignora, por garantia, uma linha nessa situação |
| Nome repetido ou igual a posição do template | Validação no salvar (seção 4.2), com mensagem clara |
| Módulos órfãos | O painel **impede** excluir, mandar para a lixeira ou renomear uma coluna enquanto houver módulos nela, e lista quais são; a lista de Módulos do site sinaliza "coluna sem linha publicada" |
| Atribuição cruzada | Regra documentada: o módulo de uma coluna só aparece onde a linha aparece **e** onde a atribuição dele permite |
| Escopos das páginas híbridas | Nesta versão, a Linha de colunas vale só nas páginas do site (escopo `full`). Nos escopos `header`/`footer` de `NossoTime.aspx`/`SPFX.aspx`, ela é ignorada, e isso fica documentado |
| Largura | A linha nunca passa da largura da posição em que está; publicar em posição larga (`main-bottom` sem laterais) é orientação do manual |
| Segurança | Só números e nomes validados entram em `style`/atributos; o HTML das colunas é o dos próprios módulos, sob o contrato atual |

## 5. Fases e etapas

### Fase 0 — Ponto de partida sem pendências (pré-requisito)

| # | Pendência | Ação |
| --- | --- | --- |
| 0.1 | Worktrees, commits e pushes | **Feito em 11/12:** worktrees removidas, 16 branches já integrados apagados e pushes de MINIJOOMLA, web-devs e VSTO por SSH |
| 0.2 | Arquivos locais do usuário aparecendo como pendência | **Feito:** ignorados no `.gitignore` do web-devs, mantidos no disco |
| 0.3 | O código público do site importa `parseMenuPath` de um arquivo do painel (desde a 0.17.39); o teste do pacote "somente site" falha | Mover a função para `src/libraries/minijoomla/…`, apontar as duas importações, teste verde |
| 0.4 | Suítes do template que falham por falta de apoio no ambiente (`internal-pages-css` sem a base `tmp/publish/0.20.30`; `extension-tokens` sem a sonda `css-tree`) | Recriar a base a partir do histórico do Git e instalar a sonda pelo registro npm oficial, ou tornar a dependência explícita e documentada; suíte do template inteira verde |
| 0.5 | Comentários e rótulos da Hierarquia com o alcance antigo das cores | Corrigir no código; sai junto com a próxima versão do pacote |
| 0.6 | Registro de estado do CAMAP-V3 (`AGENTS.md`) parado na 0.17.39 | Atualizar para MiniJoomla 0.20.1, template 0.20.59, exemplos-spfx 0.3.2, `SPFX.aspx` e lições de publicação |
| 0.7 | Suíte completa do MiniJoomla | Rodar `npm test` e registrar: tudo verde, exceto falha ambiental comprovada |

**Saída:** suítes verdes, registros atualizados, commits e push.

### Fase 1 — Aprovação deste plano

O usuário confirma ou ajusta as decisões deste documento antes de qualquer código. Pontos a confirmar:
- de 2 a 4 colunas;
- colunas iguais nesta versão;
- bloqueio de excluir ou renomear colunas com módulos;
- recurso fora das páginas híbridas nesta versão.

### Fase 2 — Núcleo: posições dinâmicas (Programador A)

- Ler as Linhas de colunas publicadas e montar as posições dinâmicas da página.
- Fazer posição desconhecida deixar de cair na `sidebar`.
- Aceitar as colunas na validação do painel (seção 4.3).
- **Testes:** posições da página com 0, 1 e 2 linhas; módulo em coluna sem linha publicada não aparece; nome inválido,
  repetido ou de template é recusado.

### Fase 3 — Núcleo: o tipo "Linha de colunas" e o desenho em duas passadas (Programador A)

- Tipo nativo `layout-row`, parâmetros e desenho da grade (seções 4.1 e 4.4).
- Coluna vazia mantém o espaço; proteção contra recursão.
- CSS e `bind` dos módulos das colunas.
- **Testes:** 2, 3 e 4 colunas; coluna vazia; linha com margens, largura e alinhamento; módulos empilhados numa
  coluna; botão aprimorado em cada coluna (CSS carregado e `bind` ligado); linha em coluna ignorada.

### Fase 4 — Painel (Programador B, em paralelo depois de fixado o contrato da fase 2)

- Formulário do tipo: número de colunas e nomes, com validação imediata.
- Seletor de posição de qualquer módulo: as colunas aparecem agrupadas pela linha, com rótulo como
  "Linha 'botoes' — coluna 2 de 3 (cel-mid)".
- Pré-visualização de posições (`#/templates/positions`) mostrando as colunas dentro da posição da linha.
- Bloqueios de excluir, lixeira e renomear (seção 4.5).
- Sinal "coluna sem linha publicada" na lista de Módulos do site.
- **Testes:** cada bloqueio, validação, rótulos e filtros.

### Fase 5 — Documentação (Coordenador)

Ver a seção 7.

### Fase 6 — Revisão, publicação e aceite

1. Revisão independente de cada frente, por código e por execução.
2. Prévia no site real, sem gravar nada, na rota `#/category/teste`.
3. Publicação do MiniJoomla 0.21.0 nas quatro páginas, com rollback para a 0.20.1.
4. Aceite pelo DOM a 1920 px:
   - três Botões aprimorados em três colunas, cada um em 1/3;
   - uma coluna do meio vazia mantendo o espaço;
   - dois módulos empilhados numa coluna;
   - linha com largura 90% centralizada.

### Fase 7 — Encerramento

Registros atualizados (`AGENTS.md`, memória da coordenação), commits por pathspec e push por SSH.

## 6. Testes de aceite com dados reais (lista de verificação)

| Cenário | Resultado esperado (medido pelo DOM) |
| --- | --- |
| Linha de 3 colunas na `main-bottom`, um botão por coluna | Três botões na mesma linha, cada coluna com 1/3 da largura útil (descontado o espaço entre colunas) |
| Coluna do meio sem módulo | O espaço da coluna do meio continua lá; os botões das pontas não se movem |
| Dois módulos na mesma coluna | Empilhados dentro da coluna, sem invadir a vizinha |
| Linha com largura 90% e centralizada | 5% de espaço de cada lado da linha |
| Módulo numa coluna cuja linha foi despublicada | O módulo não aparece em lugar nenhum; o painel sinaliza |
| Tentativa de excluir uma linha com módulos | Recusada, com a lista dos módulos |

## 7. Documentação prevista

| Documento | Conteúdo |
| --- | --- |
| `docs/CONTRATOS.md` — "Linha de colunas e posições dinâmicas (0.21.0)" | Regras de nome, posições dinâmicas, desenho em duas passadas, HTML gerado, escopos, proteções |
| `docs/EXTENSOES.md` | Nota de que qualquer módulo funciona numa coluna sem mudança e de que a posição recebida pode ser uma coluna |
| `docs/MANUAL-LINHA-DE-COLUNAS.md` (novo, para o usuário do painel) | Passo a passo com o exemplo dos três botões, regras de nome, o que acontece ao renomear ou excluir, limites (1 linha, 2 a 4 colunas, colunas iguais, só nas páginas do site) |
| Este plano | Passa a "Implementado", com a versão e o resumo do aceite |
| `CAMAP-V3/AGENTS.md` | Estado do site e da versão |

## 8. Esforço, riscos do projeto e rollback

- **Esforço estimado:** fase 0 numa rodada; fases 2 a 4 em duas frentes paralelas; documentação e aceite em seguida.
- **Risco principal:** o desenho em duas passadas mexe no laço central de desenho do site. Mitigação: testes do laço
  e prévia no site real antes de publicar.
- **Rollback:** voltar as quatro páginas para a 0.20.1, pelo procedimento padrão de versão única. As instâncias de
  `layout-row` ficam gravadas, mas a 0.20.1 não as conhece. Na 0.20.1, os módulos das colunas cairiam na `sidebar`,
  por isso o rollback deve ser acompanhado da despublicação das linhas, o que fica documentado no procedimento.

## 9. Fora do escopo desta versão (fases opcionais futuras)

- Proporções diferentes de colunas iguais (2/3 + 1/3, 1/4 + 3/4…).
- Linhas de colunas nas páginas híbridas.
- Mais de uma linha por instância ou linha dentro de coluna.
- Empilhamento das colunas em telas estreitas (o projeto é só para 1920×1080).

## 10. Aceite (11/12/2026)

**Publicação.** A MiniJoomla 0.21.0 foi ativada em `Default.aspx` e `Administrator.aspx`, e as páginas híbridas
`NossoTime.aspx` e `SPFX.aspx` foram atualizadas e lidas de volta (270 arquivos conferidos por SHA-256).

**Regressão, medida pelo DOM antes e depois da ativação, sem nenhuma Linha de colunas cadastrada.** As 11 rotas do
menu, incluindo `#/category/teste`, ficaram **idênticas**: mesmas posições, mesmos módulos e mesmas medidas, sem
alertas. Scripts em `tmp/linha-colunas/`.

**Funcionalidade, em `#/category/teste`, a 1920 px.**
- **Instâncias de teste**, atribuídas só a essa categoria:
  - linha "Linha de colunas (teste)", id 36, com as colunas `teste-esq`, `teste-meio` e `teste-dir`;
  - botões aprimorados 37 e 38 em `teste-esq` e 39 em `teste-dir`.
- **Largura total:**
  - linha de 1803 px, igual à `main-bottom`;
  - colunas de 585 px, ou (1803 − 2 × 24) / 3, em x = 81, 690 e 1299;
  - coluna do meio vazia mantendo o espaço;
  - dois botões empilhados na esquerda;
  - CSS do botão carregado;
  - nenhum botão fora da linha.
- **90% centralizada:** linha de 1622,7 px em x = 171,2 (5% de cada lado), com colunas de 524,9 px.
- **Linha despublicada:** a linha e os três botões não aparecem em lugar nenhum, nem na `sidebar`, e a posição
  volta à altura anterior.
- **Painel**, conferido só por leitura:
  - na lista, os módulos mostram o rótulo da coluna e "Coluna sem linha publicada" enquanto a linha está
    despublicada;
  - no formulário, o grupo "Linhas de colunas" lista as três colunas com rótulo.

**Estado deixado para a revisão do usuário:** linha publicada, com largura total, na página de teste.

**Qualidade:**
- `npm test` 157/157;
- revisão independente APROVADA, com um achado importante (leitura tolerante de linha corrompida) e dois menores,
  todos corrigidos e reconferidos pelo revisor.
