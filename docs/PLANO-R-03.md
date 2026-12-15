# Plano R-03: histórico de versões de artigos

**Situação (14/12/2026):** R-03 está publicado como **0.24.3** (commit de correção `6333f31`) e o aceite funcional dedicado do artigo sintético 96 foi confirmado na UI Orca/Fiori com readback independente. `tmp/roadmap/r03-publicacao-recuperada/0243/FINAL.md` e `0243/journal.jsonl` registram o publisher oficial, readback/hash 293/293, ativação de `Default.aspx` e `Administrator.aspx` em FullBleed e o resultado funcional. O fechamento Git da publicação ainda depende do push pelo coordenador. Preservar 0.25 sem alterações de nome ou conteúdo do plano. **Escopo R-03:** histórico, comparação por campos e restauração de artigos existentes no painel; não muda a composição/renderização pública.

Este plano é autocontido e reúne decisões aprovadas, provas da fase 0 e o estado local de implementação. A fase 0 realizou provas mutáveis somente na lista dedicada R-03; nenhuma lista final de conteúdo foi gravada. Esta atualização documental não fez chamada remota, provisionamento, alteração de código de produto, ativação de página ou publicação.

## 1. Objetivo

No formulário de um artigo existente, permitir abrir **Versões**, consultar versões em ordem decrescente, comparar duas versões por campos e restaurar os valores de uma versão histórica como **uma gravação normal que cria nova versão**. A restauração preserva o histórico SharePoint; não apaga nem altera versões anteriores. A tela só existe no painel e continua sujeita às permissões atuais da lista.

O armazenamento é o versionamento nativo das listas de artigos do SharePoint; o produto não mantém snapshots próprios. O comportamento de payload/endpoints ainda precisa ser confirmado em lista dedicada na fase 0. Não presumir capacidade a partir de documentação ou dados locais.

## 2. Decisões aprovadas (11/12/2026)

| Tema | Decisão consolidada |
| --- | --- |
| Primeira entrega | **Artigos somente.** Categorias, tags e instâncias de módulo ficam para depois do aceite de artigos. |
| Escrita de restauração | MERGE pelo caminho normal de atualização do artigo, com normalização, plugins e ETag exato; não usar `RestoreByLabel`. |
| Persistência | Sem lista, schema ou coluna novos. |
| Comparação | Por campos: igual, diferente ou ausente. Sem diff visual de texto/HTML. |
| `VersionNote` | Nenhum recurso novo de nota por versão; a coluna editorial existente continua sendo dado editorial normal. |
| Fase de capacidade | Fase 0 autorizada em lista dedicada de teste no site de produção; nunca gravar nas listas finais de conteúdo. A lista de teste é operacional, não uma nova lista do produto. |
| Concorrência | A gravação usa exatamente o ETag do snapshot mostrado na comparação/confirmação. Não buscar um ETag novo para substituir o snapshot. Se houve edição concorrente, o 412 é conflito e não há gravação. |
| Resultado indeterminado | MERGE 204 exige readback independente; resultado inconclusivo ou resposta perdida é `uncertain`, sem retry cego/automático. |
| Publicação | Base 0.24.1+; publicação futura nas páginas de produto vigentes, sem páginas híbridas. |

## 3. Estado do código e desenho confirmado

### 3.1 Fronteiras e APIs existentes

- `createMiniJoomlaDataSources` em `src/libraries/minijoomla/infrastructure/spmiddle-data-sources.js` expõe `getTransport(domain)`. Para artigos, `dataSources.getTransport('articles')` fornece o transporte SharePoint já registrado, sem alterar schemas ou a composição pública.
- O contrato real do transporte `sharepoint-rest-browser` é `transport.request(path, { method })`. `createSharePointRestClient` resolve `webUrl`, digest em escritas e retry limitado de 429/503 **somente em GET**. O `list-client.js` demonstra os endpoints de itens e o uso de ETag em MERGE; ele não implementa versões. A porta nova deve usar o mesmo transporte e requests GET para versões.
- `createMiniJoomlaSPMiddleRepositories`/`spmiddle-repositories.js` exporta `MINIJOOMLA_FIELD_MAPPINGS`; o mapa `articles` converte `Title`, `Alias`, `Introtext`, `Fulltext`, `CategoryId`, `State`, `Featured`, datas, `Author0`, `VersionNote`, metadados, `AttribsJson` e `Tags`. `Id`, `Created` e `Modified` são informativos/read-only. Não alterar esse repositório ou seu schema para acrescentar leitura de versões.
- `admin-service.js` já oferece `articles.get(id)` e `articles.update(id, input, { etag })`. `update` exige ETag específico, chama `normalizeArticleInput`, resolve alias conforme o patch e preserva os ganchos `beforeSave`/`afterSave`. A restauração usará esse caminho; não fará MERGE REST paralelo. O patch exclui id/ETag e demais dados de sistema, inclui somente campos editáveis mapeados.
- `DataError` aceita `cause` (`src/libraries/minijoomla/core/contracts.js`); a tradução de erros SPMIDDLE demonstra `{ cause: error }`. A porta encapsula falhas de transporte nessa fronteira sem converter 404 em lista vazia.
- `template-revision-service.js` e `template-revision-page.js` fornecem precedentes úteis para estados estruturados, confirmação explícita, navegação atual (`isCurrent`) e tratamento de write/readback indeterminado. Não reutilizar o serviço ou sua UI de revisão de templates.

### 3.2 Porta de leitura de versões

Implementação local aditiva em `src/libraries/minijoomla/infrastructure/sharepoint-item-versions.js`, com `transport` injetado e identificador da lista de artigos. API implementada:

- `list(itemId, { nextLink? })` retorna metadados/página de versões e `nextLink`, em ordem decrescente;
- `fields(itemId, versionId)` retorna os valores de uma versão para mapeamento de leitura.

Ambos os métodos são GET-only. `list` consulta `items(<id>)/versions` em ordem decrescente; `fields` consulta `items(<id>)/versions(<versionId>)`. O detalhe `versions(<id>)` entrega os valores da versão; o endpoint separado `/fields` é de definições de campos, não os valores históricos. O adaptador valida IDs, origem/caminho da continuação e formato de dados; rejeita resposta incompleta e preserva a causa do erro em `DataError`. O contrato observado para metadados é `value[]` com id/rótulo/data, indicador de versão atual quando retornado e autor por `Author.LookupValue`; não expõe LookupId nem email. A forma de metadados está confirmada, mas cobertura/tipos de todos os valores editoriais e paginação volumosa não estão. Uma continuação é suportada pelo adaptador, mas não foi observada no tenant.

### 3.3 Serviço de artigos

O serviço local `src/libraries/minijoomla/application/article-history-service.js` expõe listagem, comparação e restauração confirmada. Responsabilidades implementadas:

1. Carregar o artigo com `articles.get(id)` e guardar o ETag opaco específico desse snapshot junto aos dados usados na comparação.
2. Listar versões e carregar os campos necessários, normalizados para o domínio. Apresentar versão atual do registro separadamente do histórico; não inferir que a maior `VersionId` equivale ao estado atual sem confirmação da fase 0.
3. Na restauração, receber versão escolhida, confirmação explícita e ETag do snapshot exibido. Construir patch somente com campos editáveis presentes no detalhe histórico e permitidos pelo mapa editorial. Excluir id, Created/Modified, ETag e outros campos read-only. Campos ausentes seguem a semântica definida pelos dados confirmados na fase 0; não preencher por suposição.
4. Validar o patch inteiro pelo normalizador existente antes de gravar. O detalhe histórico pode ser esparso: só mapear propriedades próprias incluídas e reconhecidas pelo mapa editorial allowlist; omissão permanece omissão e não pode ser preenchida por defaults do formulário. Preservar descritores de dados seguros, recusando accessors/getters, propriedades herdadas e estruturas JSON não planas/cíclicas ou malformadas. A equivalência entre nulo e vazio é limitada aos campos opcionais de texto, tags sem seleção e objeto JSON vazio, conforme a allowlist do serviço; não permite descartar conteúdo, substituir booleanos, preencher idioma ou introduzir datas concretas. Se a validação mudar semântica/valor ou um valor legado falhar, retornar `validation-failed` antes da gravação.
5. Chamar `articles.update(id, patch, { etag: expectedEtag })` com o ETag original da comparação. **Não** fazer `get/findById` para obter ETag fresco imediatamente antes do MERGE nem substituir o ETag do formulário. O fluxo atual pode ler a linha ao resolver alias e os hooks podem observar a gravação/readback; nenhuma dessas leituras autoriza trocar o ETag original encaminhado ao repositório.
6. Tratar 412 como `concurrency-conflict` sem sobrescrever e sem repetir. Após qualquer dispatch sem confirmação conclusiva, fazer readback observacional: só considerar `restored` se os campos gravados forem confirmados e o ETag tiver avançado em relação ao snapshot. Readback falho/divergente, resposta perdida ou ack 204 não certificável resulta em `uncertain`, sem retry automático.

Estados públicos estruturados: `listed`, `restored`, `concurrency-conflict`, `validation-failed`, `version-not-found`, `uncertain` (e erro de leitura indisponível sem mascarar causa). Nunca expor exceção REST crua à view.

### 3.4 Tela e navegação

- Rota administrativa `#/articles/<id>/versoes`, com branch explícito em `renderRoute` antes do `domainMatch` (a regex atual `^/([a-zA-Z]+)(?:/(new|\d+))?$` não casa a sub-rota). Carregador próprio no padrão de view pura + `bind`, com `documentRef`, `router`, `shell` e `isCurrent`.
- Botão **Versões** no formulário de artigo existente, ao lado das ações existentes; não aparece em `/articles/new`. Preservar parâmetros de retorno à lista.
- Histórico decrescente com versão, data/hora e autor quando fornecidos pelo endpoint; indicar atual e estados vazio/indisponível distintos. Seletores permitem comparar duas versões. A comparação usa rótulos de `ADMIN_DOMAINS.articles.fields`/`field-schemas.js`, estados igual/diferente/ausente e `<details>` para textos/JSON grandes; sem diff de HTML.
- A confirmação de restauração lista os campos que serão enviados e mostra que a gravação depende do ETag desse snapshot. Se ele ficou obsoleto, informar conflito e exigir que a pessoa volte a carregar/comparar; nenhuma atualização automática do ETag nem repetição silenciosa.
- Todo dado de versão é legado e potencialmente hostil: escapar em HTML/texto contextual e não interpolar em atributos sem escape. DOM atual só é atualizado se `isCurrent()`.
- Remover as afirmações que negam o recurso na implementação: rótulo de `versionNote`, descrição da aba Publicação e `ARTICLE_EDITOR_LIMITS`, atualizando apenas o texto necessário. Não transformar `VersionNote` em funcionalidade nova.

### 3.5 Versionamento, fase 0 e comandos somente leitura

Evidências sanitizadas da fase 0: `tmp/roadmap/fase0-r03-r06/journal.json` e cópia `journal.before-recovery.json`; fixtures em `tests/fixtures/r03/`. O histórico real do teste de publicação está em `tmp/roadmap/r03-publicacao-recuperada/0243/FINAL.md`, `0243/journal.jsonl` e `0243/article96-final.json`. Preflight antes da publicação observou no item 96 a versão 6.0/ETag `...,6`; na UI, a comparação/preparação de restauração usou snapshot ETag `...,7`, e a confirmação exibiu nova ETag `...,8`. Readback confirmou a versão 8.0 atual, os valores de título/alias/categoria do baseline, e oito versões preservadas (1.0–8.0). Essa sequência documenta o baseline lido, o ETag efetivamente informado pela UI no snapshot e o ETag posterior; não atribui autoria nem conta writes além do que os recibos registram. O 412 documentado é uma prova anterior com ETag inválida, sem alteração confirmada. Nas listas finais, observações antigas GET-only de `EnableVersioning=true`, `MajorVersionLimit=50` e `MajorWithMinorVersionsLimit=0` são snapshots, não garantia de retenção. A prova dedicada antiga com `MajorVersionLimit=3` retornou quatro e depois oito versões; isso não estabelece teto efetivo. Não alegar retenção máxima ou paginação ampla.

1. **Leitura das listas finais (concluída, GET-only):** propriedades observadas no journal; nenhuma leitura de itens nem alteração de configuração.
2. **Lista dedicada de prova (concluída nos casos observados):** payload/endpoints, tipos sintéticos Text/Boolean/Number/DateTime/Note, ETag/readback, restauração e conflito 412. A paginação do tenant não foi demonstrada e `MajorVersionLimit=3` não resultou em máximo observado; retenção efetiva permanece sem comprovação.

Os recibos sanitizados da fase 0 estão em `tmp/roadmap/fase0-r03-r06/journal.json` e `journal.before-recovery.json`. A publicação/aceite 0.24.3 tem evidência separada em `tmp/roadmap/r03-publicacao-recuperada/0243/`; não confundir essa prova no artigo de teste 96 com gravação nas listas finais ou validação de volume. Fixtures versionadas em `tests/fixtures/r03/` omitem valores pessoais. O adaptador de runtime é GET-only (`sharepoint-item-versions.js`).

### 3.6 Páginas, release e produto

As páginas híbridas `NossoTime.aspx` e `SPFX.aspx` foram aposentadas; não fazem parte do aceite, instalação, publicação, rollback ou assinatura de R-03. A release imutável 0.24.3 foi publicada pelo publisher oficial, com readback 293/293, nas páginas vigentes `Default.aspx` e `Administrator.aspx` usando FullBleed. O readback confirmou um MSE não híbrido em cada página e a versão 0.24.3 em ambas; 0.24.2 permaneceu preservada. Não usar `update-hybrid-pages` nem restaurar referências a header/footer híbrido. R-03 altera a experiência administrativa, não a composição/renderização pública.

## 4. R-06 e coordenação de arquivos

O plano R-06 (`PLANO-R-06.md`) é a frente independente de registro de visitas e também foi aprovado para sua fase 0 dedicada. Preservar seus arquivos/limites exclusivos: `src/libraries/minijoomla/infrastructure/spmiddle-schemas.js`, alterações próprias em `spmiddle-repositories.js`, `src/libraries/minijoomla/index.js`, `host-adapters/modern-script-editor/host.js` e `scripts/deploy-sharepoint.mjs`; não inserir R-03 nesses arquivos. R-03 não cria lista/esquema de produto nem modifica runtime público.

| Área | Coordenação prevista |
| --- | --- |
| `admin-service.js`, painel `app.js`, `field-schemas.js` | Pontos compartilháveis com R-01 e outras telas; alterações futuras limitadas a artigos/sub-rota/textos e integradas coordenadamente. |
| `spmiddle-repositories.js` | Não alterar; consumir `getTransport('articles')` e `MINIJOOMLA_FIELD_MAPPINGS`. R-06 tem mudanças próprias e distintas nessa área. |
| `spmiddle-schemas.js`, site/host/deploy (R-06) | Exclusivos de R-06; R-03 não os toca. |
| `tests/run-tests.js`, `scripts/stage-contributor.js` | Registro de testes/empacotamento apenas em integração coordenada; sem suítes completas concorrentes. |
| Documentação e publicação | R-03, R-06 e roadmap registram em conjunto as decisões aprovadas e o estado da fase 0; mudanças de implementação e publicação permanecem coordenadas e serializadas. |

## 5. Fases e critérios verificáveis

1. **Fase 0 — configuração e prova dedicada:** concluída somente nos casos observados; retenção máxima e paginação ampla permanecem sem comprovação.
2. **Implementação, revisão e publicação:** versão 0.24.3 commitada em `6333f31` e publicada pelo publisher oficial nas duas páginas vigentes. Readback de arquivos e páginas está descrito em `tmp/roadmap/r03-publicacao-recuperada/0243/FINAL.md`. O fechamento Git da publicação está pendente do push pelo coordenador.
3. **Aceite funcional:** confirmado na UI da versão publicada sobre o artigo de teste 96 na categoria 18. A comparação foi por campos; a restauração dedicada da versão 1.0 usou a confirmação nativa da UI e ETag de snapshot `...,7`; o readback independente encontrou ETag `...,8`, versão 8.0 atual, valores baseline de título/alias/categoria e histórico 1.0–8.0 preservado. Um probe separado de ETag inválida produziu 412 sem mudança. A evidência não estabelece autoria/contagem geral de operações, teto de retenção, paginação volumosa, nem valida todos os valores/casos possíveis de artigos reais.
4. **Testes locais:** os registros anteriores de 184/0/0 e exemplos-SPFX 218/218 descrevem o estado validado naquela execução. O ajuste corretivo de 0.24.3 também tem testes focados no commit; não transpor contagens antigas como nova suíte integral pós-publicação.

## 6. Fora do escopo e rollback

Fora do escopo: categorias, tags, módulos, menus, templates/extensões, listas/schemas/colunas de produto novos, VersionNote como recurso de versão, `RestoreByLabel`, diff visual de texto/HTML, restauração seletiva, alteração da composição/renderização pública, alteração das configurações de versionamento das listas finais, provisionamento fora da fase 0 dedicada, atualizações de páginas híbridas.

O recurso é aditivo: rollback da release remove botão/rota/serviço, mas mantém versões já armazenadas no SharePoint. Restauração equivocada é corrigida por nova restauração a partir de uma versão preservada, criando outro item no histórico. Rollback de release permanece indivisível nas páginas vigentes, nunca por arquivo/página solta.

## 7. Ambiguidades indispensáveis a fechar na fase 0

1. Quais propriedades de `EnableVersioning` e retenção são realmente retornadas para cada lista final, e quais limites se aplicam.
2. A paginação em histórico volumoso não foi demonstrada no tenant; manter o limite explícito e não inferir que o adapter ou uma resposta pequena comprovem consulta ampla.
3. A semântica observada de null/ausente limita certificação de patch completo para campos não representados; valores/tipos sintéticos não certificam toda a cobertura do artigo real. Readback 204 foi observado no item de prova, mas não como garantia causal universal.

Estas são limitações factuais que o código local e os casos atuais não resolvem. Nenhum gate ou decisão adicional é pressuposto fora delas e das aprovações já registradas.
