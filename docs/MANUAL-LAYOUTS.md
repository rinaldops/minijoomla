# MINIJOOMLA — Manual de layouts (R-01)

> **Estado desta seção da documentação:** descreve **apenas comportamento
> confirmado por leitura e testes focados na worktree R-01** (branch
> `r01-layouts`), sujeito a **revisão final após as frentes de painel e
> módulos**. **Não** afirma implementação completa do PLANO-R-01, aceite
> visual ou publicação; nada aqui autoriza operação em produção.

O que um template registrado pode desenhar por cima das views públicas do
MINIJOOMLA e como a escolha de um layout alternativo por item de menu
persiste no `Path` canônico. O desenho das views está ligado ao site
(`src/libraries/minijoomla/index.js`); catálogo, limites e navegadores
contratuais ficam em `src/libraries/minijoomla/application/template-layouts.js`
e no envelope de metadados ([Templates](TEMPLATES.md)).

## O que já funciona (evidência hoje)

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
  **não carregam `viewLayout`** (o desenho permanece correto porque a fonte é
  o item de menu, mas o endereço diverge do `Path` persistido; decisão de
  contrato em aberto — ver “Pendências”).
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

## Pendências de contrato (decisão do coordenador)

1. **Links derivados sem `viewLayout`**: confirmado em `index.js`
   (paginação/`listLink`/busca/arquivo/home) — o endereço canônico diverge do
   `Path` persistido. Proposta da investigação: propagar a escolha do item
   de menu corrente nos links derivados, sem inventar layout quando não há
   item.

---
Referências: [Contratos](CONTRATOS.md) (persistência `viewLayout` no item de
menu), [Templates](TEMPLATES.md) (catálogo no manifesto/envelope),
[Extensões](EXTENSOES.md) (perfis XML e adoção).
