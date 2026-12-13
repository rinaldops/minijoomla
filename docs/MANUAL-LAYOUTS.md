# MINIJOOMLA — Manual de layouts (R-01)

> **Estado:** runtime, painel e persistência R-01 foram implementados na
> release 0.23.0. A validação integrada mais recente registrada foi no topo
> `fd73a1c` (178/0/0 no núcleo e 218/218 SPFX); após o merge de créditos em
> `6061e06`, três suítes seletivas dos temas passaram (3/0/0). Evidências em
> `tmp/roadmap/validacao-final-temas/`. A validação visual/funcional
> complementar isolada A/B/C/D/E e os markers híbridos foi concluída no Orca
> com runtime 0.23.0,
> candidato 0.1.1, snapshots clonados em memória e fetch GET-only. Não afirma
> nova persistência/aceite em produção ou validação independente do Fiori, nem
> acabamento visual final do CAMAP-V3. Cinco PNGs históricos idênticos foram
> rejeitados como prova dos cenários rotulados. Integração/fechamento Git ainda
> pendentes; este manual não declara aceite integral em produção.

O que um template registrado pode desenhar por cima das views públicas do
MINIJOOMLA e como a escolha de um layout alternativo por item de menu
persiste no `Path` canônico. O desenho das views está ligado ao site
(`src/libraries/minijoomla/index.js`); catálogo, limites e navegadores
contratuais ficam em `src/libraries/minijoomla/application/template-layouts.js`
e no envelope de metadados ([Templates](TEMPLATES.md)).

## Contrato implementado e evidências de validação

- **Oito alvos de view** (`PLANO-R-01 §2.2`): `com_content.article`,
  `com_content.category`, `com_content.categories`, `com_content.featured`,
  `com_content.archive`, `com_tags.tag`, `com_tags.tags`,
  `com_finder.search`. Cada layout recebe **exatamente os mesmos argumentos
  posicionais** da função original da view e devolve `string` HTML síncrona;
  preparação de conteúdo e plugins continuam **antes** do desenho.
- **Precedência** (`§2.4`): alternativa válida escolhida → `default`
  declarado pelo template → função original do núcleo. Função que lança ou
  devolve não-string cai no original **naquela chamada**, com aviso genérico
  fixo (sem dados de conteúdo); alternativa escolhida que falha **não**
  tenta outro código do template.
- **Escolha por item de menu** (`§2.3`): a seleção vem **exclusivamente** do
  item de menu correspondente à página; `?viewLayout=` na query da URL de
  navegação **nunca seleciona** layout. Categoria usa a resolução de item de
  menu já existente (0.17.39 — mesmo `articleList`/`orderBy`: itens publicados,
  `samePath` pela base, desempate por `ordering`/`id`); demais rotas usam o
  item ativo resolvido pelo critério do site (`resolveActiveMenuItemId`) —
  itens duplicados ambíguos **não elegem**.
- **Persistência canônica** (`§2.3`): `viewLayout=<nome>` no `Path` do item
  (round-trip estrito, chave separada do legado `layout=list`); **links
  derivados** — paginação, ordenação, filtro, formulários roteados e busca —
  **não carregam `viewLayout`**, por contrato final: a seleção continua
  vindo exclusivamente do item de menu correspondente, de modo que o desenho
  permanece correto e o `Path` canônico preserva o parâmetro; o endereço
  derivado diverge do `Path` persistido e isso é o comportamento esperado,
  não um defeito.
- **Catálogo declarativo** (`§2.1`): manifesto declara `layouts` como lista
  `{ target, name, label }`; descoberta, revisão e envelope (`Styles`)
  gravam/leem o catálogo como **dado**, sem executar o entrypoint. Pacote
  legado sem `layouts` → catálogo `[]`, índice vazio e desenho original
  intacto. No carregamento, o núcleo cruza catálogo × funções: só
  correspondências válidas nos dois lados são elegíveis (alvos
  `module:<chave>` incluídos: o template-runtime cruza as chaves registradas
  no host e o site reconstrói o índice em silêncio por navegação após
  registrar as extensões instaladas).
- **Abertura/salvamento e seletores do painel** (implementados): abrir um
  item reconhecido devolve o `viewLayout` atual; salvar **sem** enviar a
  chave preserva a escolha do registro (mesmo tipo); `viewLayout` explícito
  tem precedência, `''` remove; inválido é recusado
  (`ValidationError('Layout da view inválido.')`). O seletor **Layout** do
  formulário de item de menu lista “Padrão do template” + as alternativas do
  catálogo do template ativo filtradas pelo alvo da view do tipo escolhido;
  escolha órfã permanece visível “(atual — fora do catálogo)”, nunca
  descartada; rótulos do catálogo são **escapados** na interface, nunca HTML
  do pacote.

## Escolha por instância de módulo (aditivo aprovado em 11/12/2026 — implementado)

- **Coluna dedicada.** A escolha por instância vive na **coluna
  `ModuleLayout`** da lista `MiniJoomlaModuleInstances` (schema v3, mapeada
  em `row.moduleLayout`) — **nunca** em `settingsJson`: um parâmetro
  `moduleLayout` dentro das Configurações pertence à extensão, chega
  **integral** ao desenho e não é lido, exibido, interpretado nem removido
  pelo núcleo (pacotes que o declaram instalam/atualizam/revertem
  normalmente; a recusa de colisão da proposta original foi **removida**).
  Nenhum registro existente é migrado.
- **Runtime (implementado).** O site lê apenas a coluna: valor ausente,
  inválido ou órfão recua no `default` do template e depois no desenho
  original; `''` volta ao padrão. Instâncias de extensões instaladas elegem
  layout na primeira navegação (o índice é reconstruído em silêncio após o
  registro); invólucro, título, posição, atribuição, CSS, `bind` e limpeza
  continuam do núcleo e do módulo original.
- **Seletor da instância no painel (implementado, fail-closed).** A linha
  **Layout** da aba Módulo exige a prova explícita
  `moduleLayoutColumn: true` (readback estrito de InternalName
  `ModuleLayout`, tipo `Text`, `Required=false`, sem índice nem valor padrão,
  confirmado pela montagem; a presença da propriedade em uma linha lida **não**
  é prova). Sem a prova: seletor **desabilitado** com aviso fixo e o envio
  **não transporta** o campo — as demais edições salvam normalmente. Com a
  prova: “Padrão do template” + alternativas do catálogo do template ativo
  para `module:<chave>`; escolha órfã da coluna permanece visível “(atual —
  fora do catálogo)”; `''` remove. `settings.moduleLayout` não é lido nem
  exibido no seletor.
- **`module:menu`/`module:breadcrumbs`** aceitam apenas o override
  `default` (inclusive nos escopos híbridos); **`module:layout-row` é
  recusado** nesta versão por viabilidade (§2.2 do plano).

## Compatibilidade e responsabilidade de escape

- Layouts são **código confiável do pacote instalado** e têm a **mesma
  obrigação de escape/sanitização** das views e módulos originais
  (`escapeHtml`/`safeUrl`/`sanitizeHtml` do núcleo). O núcleo **não promete**
  provar a segurança de uma função arbitrária; entradas hostis (títulos,
  atributos, URLs, HTML do editor) chegam ao layout pelos mesmos helpers que
  a view original usa — um layout novo deve segui-los.
- Pacotes legados (sem `layouts`) e builtin (`default`/`cassiopeia`) não
  mudam nada: índice vazio devolve o desenho original **por identidade**.
- A leitura do catálogo e do export `layouts` é tolerante: getters/Proxies
  hostis nunca são executados; entrada inválida vira issue de código fixo
  (aviso genérico, sem dados de conteúdo), nunca derruba a página.
- O rótulo do catálogo trafega **bruto** (1–100 caracteres); o escape na
  interface é responsabilidade do seletor do painel (implementado: os
  seletores de item de menu e de instância de módulo escapam os rótulos).

## Histórico de contrato (decisões do coordenador)

1. **Links derivados sem `viewLayout`** — **decidido em 12/12/2026**: os
   links derivados **não propagam** `viewLayout`; a escolha continua
   **exclusivamente do item de menu** e o `Path` canônico preserva o
   parâmetro (round-trip estrito). Comportamento confirmado em `index.js`
   (paginação/`listLink`/busca/arquivo/home): o desenho permanece correto
   pela fonte do item de menu, e a divergência do endereço derivado em
   relação ao `Path` persistido é o comportamento esperado, não um defeito.
   A proposta anterior de propagar a escolha nos links derivados foi
   recusada (decisão registrada). Cobertura existente, validada por leitura
   (nenhuma verificação nova foi criada): query de navegação `?viewLayout`
   — inclusive hostil — não seleciona (`tests/r01-site-views.test.js`) e o
   round-trip do `Path` canônico com o parâmetro é garantido em
   `tests/menu-path-view-layout.test.js`; o contrato segue o comportamento
   já implementado e testado.

## Estado do aceite R-01

- O candidato de demonstração `r01demo` 0.1.1 foi validado, publicado no
  diretório imutável e revisado no registro de template #7 sem chamar
  `setDefault`; a configuração global continuou `camap-v3`. A execução
  complementar `tmp/demo-r01-aceite/aceite-definitivo/capturas/2026-12-13T12-48-04-279Z/`
  mostra cinco PNGs distintos A/B/C/D/E em 1920×1080/DPR1, com frame visível
  único, markers e assertions aprovadas; header/footer híbridos também tiveram
  composições e critérios verificados em frames próprios. A leitura visual
  confirmou a diferença entre default, grade, compacto, fallback e artigo no
  demo. Isto encerra a validação visual isolada complementar de cenários, sem
  alegar persistência ou aceite visual em Fiori/produção.
- A auditoria anterior
  `tmp/demo-r01-aceite/aceite-final-011/verificacao-capturas/causa-e-plano.md`
  constatou que os PNGs nomeados B/C/D/E/híbrido eram idênticos e mostravam a
  mesma categoria; esses arquivos foram preservados, porém rejeitados como
  evidência visual dos respectivos cenários.
- O diagnóstico em `tmp/roadmap/diagnostico-grade/README.md` explica o B
  original: menu #20 tem pai #19 em estado Draft, e a composição elimina
  filhos cuja cadeia contém ancestral não publicado. Isso é uma condição de
  elegibilidade do cenário, não defeito do seletor. Um harness/captura
  posterior usou clone temporário elegível de #20 (`parentId:null`, caminho
  canônico com `viewLayout=grade`) e recebeu query hostil
  `viewLayout=lixo`; a captura isolada do diretório `aceite-definitivo` mostra
  grade e markers esperados com #20/Path clonados em memória. A rodada é
  GET-only, usa clone do registro de menu elegível sem publicar #19, e não
  afirma escrita nem estado persistido; a leitura atual/baseline e os ETags
  vêm dos recibos remotos independentes descritos abaixo. Assim, a causa do B
  original continua sendo hierarquia Draft, não falha do seletor; a validação
  nova demonstra comportamento do runtime no cenário elegível isolado.
- Os recibos de `tmp/demo-r01-aceite/aceite-final-011/evidencias/operacao/`
  confirmam restauração do caminho de #20 para `/category/teste`, da instância
  #41 para layout vazio (readback bruto `null`) e preservação da configuração
  global. O diagnóstico ModuleLayout em
  `tmp/roadmap/diagnostico-modulelayout/diagnostico-final.md` não reproduziu
  defeito do mapper: os valores `compacto` e `null` vêm de ETags distintos
  (`...,10` e `...,11`). O adendo `adendo-origem-etag.md` identifica a via do
  token curto `"1"` no harness antigo, mas o payload bruto daquela execução
  não foi preservado.
- A comparação externa de rotas foi conferida diretamente: `assinatura-pos-incidente-20`
  vs `pad-pos-r01-011` registra 11/11 medidas iguais. Essa comparação e os
  readbacks remotos/restauração complementam a prova isolada, mas não são
  alegação de nova persistência pelos cenários clonados nem validação Fiori
  independente. A rodada visual do Orca usou stage real 0.23.0 e candidato
  0.1.1, porém snapshots em memória para listas/config, menu #20, instância #41
  e artigo #96, com zero escritas; suas imagens são específicas do harness e
  do CSS do candidato. Leitura direta de TimeClaude confirmou baseline #20
  `parentId:19`, `/category/teste` (ETag 17) e #41 vazio (ETag 16); isso foi
  leitura somente, não restauração por TimeClaude nem nova escrita.
- A execução isolada complementar concluiu PNGs distintos para default/grade/
  compacto/fallback/artigo, e composição de header/footer. O layout de
  categoria grade aparece estreito e um cartão pode quebrar palavra por causa
  do estilo do pacote demo; esse é um limite visual do candidato/harness, não
  indicação de defeito no resolvedor/runtime nem afirmação sobre o acabamento
  final do CAMAP-V3. Não houve estouro global na tela base comparada. Portanto
  aceite visual/funcional complementar isolado concluído, enquanto aceite
  integral em produção/Fiori independente e fechamento Git permanecem
  pendentes.

---
Referências: [Contratos](CONTRATOS.md) (persistência `viewLayout` no item de
menu), [Templates](TEMPLATES.md) (catálogo no manifesto/envelope),
[Extensões](EXTENSOES.md) (perfis XML e adoção).
