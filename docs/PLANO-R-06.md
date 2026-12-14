# Plano R-06 — fundação de registro de visitas

Situação (13/12/2026): **fase 0 parcial registrada** em `tmp/roadmap/fase0-r03-r06/journal.json`; R-06 não foi implementado nem ativado. As duas listas dedicadas foram provisionadas e receberam provas sintéticas/configuração; as listas finais de conteúdo não foram gravadas. Permanecem dependentes de duas contas de teste para validar direitos cruzados, índices/consultas de volume e prova acima de 5.000 itens, concorrência/dedupe e ensaio de volume/custo local. A MiniJoomla 0.24.1 foi publicada no `main` em `7dec3ca` e é a base mínima. A proposta patch 0.24.2 é registrada para R-03, mantendo 0.25 reservada e sem alterar a versão do pacote nesta tarefa. O plano 0.25 em `d32bd64` e a branch temporária `feat/padronizacao-nomes` (`5729559`) não são release integrada/publicada; a nova equipe ainda não foi apresentada. Publicação/readback e aceite permanecem separados.

Escopo exclusivo desta frente: fundação do runtime público e dois armazenamentos próprios, sem painel nem módulos novos. R-06 é independente de R-03 e pode ser implementado em paralelo; pontos compartilhados só entram numa integração coordenada posterior. R-01 está fechado como frente; suas referências abaixo são contexto, sem reabrir sua implementação/aceite e sem descartar verificações de regressão visual já previstas para o site. O plano 0.25 local no TimeClaude menciona reorganização de módulos sob `src/modules`/`mod_*` e aposentadoria da arquitetura híbrida; isso ainda não é base publicada ou integrada. R-06 não depende de híbridos e seus futuros consumidores seguem a arquitetura efetivamente integrada no momento da implementação. Não criar novo gate de capturas GLMAllowAll.

**Fronteira operacional aprovada e estado observado:** fase 0 provisionou e executou provas mutáveis somente nas listas dedicadas `R06-Prova-Visitantes` e `R06-Prova-Leituras` no site de produção. Nenhum conteúdo de lista final foi gravado. `AuthorId` do sistema apareceu no readback e correspondeu à sessão de teste sem ser enviado no payload. `ReadSecurity=1`/`WriteSecurity=2` foi aplicado e lido de volta nas duas listas; isto não prova permissões efetivas entre usuários, pois só uma conta de teste foi usada. Os dados e recibos permanecem preservados; sem exclusão/limpeza automática. Esta tarefa documental não executou acesso remoto, provisionamento, escrita remota, publicação nem suíte completa.

## 1. Objetivo e fronteiras

Registrar, de modo assíncrono e fail-open, visitas à página e primeiras leituras de artigos em duas listas próprias, separadas do conteúdo:

- `MiniJoomlaVisitantes`: uma linha por identidade SharePoint, com primeira/última visita, última rota canônica e contagem;
- `MiniJoomlaLeituras`: histórico por identidade e artigo, com timestamp completo.

Isso prepara dados para R-07, R-08 (somente limite descrito na seção 9), R-09 e R-10. Não entrega esses módulos nem cliques/votos/banners R-11/R-16. Nada muda no DOM, nas rotas renderizadas, no painel, no conteúdo ou no template. Nenhum REST é chamado por views/módulos consumidores: a futura porta interna de leitura, se aprovada no contrato de implementação, fica fora da view.

### Coesão com a base publicada

Se uma release 0.25 futura estiver publicada e integrada antes da implementação de R-06, confirmar o contrato real do HEAD e integrar na arquitetura vigente, incluindo módulos sob `src/modules`/chaves `mod_*` se aplicável. Esta fundação não adiciona aliases/módulos consumidores próprios e não restaura arquivos, chaves ou testes de `header`/`footer` removidos. A porta de leitura continua sendo API de núcleo; módulos R-07/R-09/R-10 seguem a convenção vigente quando implementados em frentes futuras. O plano 0.25 referido em `d32bd64` é local no TimeClaude e não é release publicada.

Pontos de integração esperados, sujeitos à confirmação local na fase de implementação: sessão do host/ponto de montagem da arquitetura vigente; schemas e mapeamentos `src/libraries/minijoomla/infrastructure/spmiddle-schemas.js` e `spmiddle-repositories.js`; composição/runtime em `src/libraries/minijoomla/` ou local equivalente se 0.25 estiver integrado. A inclusão de schemas pode fazer o provisionador existente iterar essas listas. O plano não altera o script de publicação/provisionamento para operações não cobertas pelo contrato aprovado e não pressupõe que declaração de schema aplique índice ou permissão.

## 2. Decisões já aprovadas (11/12/2026; não reabrir)

| Decisão | Contrato fixado |
| --- | --- |
| Armazenamento | Duas listas próprias, `MiniJoomlaVisitantes` e `MiniJoomlaLeituras`. |
| Visita | Um registro/atualização por **carga de página**, nenhuma por navegação hash interna. |
| Retenção | Remover leituras com mais de 12 meses por fluxo agendado do Power Automate; manter a lista de visitantes. |
| Campos de data | `UltimaVisita` e `DataLeitura`. |
| Sessão | `session: { name, id }`, sendo `id` o ID numérico SharePoint; nenhum e-mail/login no registro. |
| Timestamp | `DataLeitura` contém data e hora completas. |
| Fase 0 | Provas em listas dedicadas no site de produção, sem abrir DEV/HML e sem tocar listas de conteúdo. |
| Privacidade/governança | Sem etapa/gate novo de análise de privacidade ou governança. |
| ACL do produto | Nenhuma ACL no MiniJoomla; as permissões são nativas das listas SharePoint. Visitantes nunca recebem escrita nas listas de conteúdo. |
| Credenciais | Sem chave de API, token de aplicação ou identidade de aplicação. |

As decisões de privacidade/governança já aprovadas permanecem fechadas e não são convertidas em gate adicional. A fase 0 verifica apenas viabilidade técnica SharePoint necessária ao contrato das listas, autoria, permissões e consultas.

## 3. Identidade e autoria SharePoint

1. Para a composição pública do site, o host obtém `Id,Title` por `/_api/web/currentuser` e mantém o contrato aprovado `session: { name, id }`. Falha, ausência ou formato inválido resulta em ausência de sessão e nenhuma gravação; a página continua. Não se grava login, e-mail ou foto.
2. **Identidade autoritativa da linha:** usar `AuthorId` (campo de sistema SharePoint Created By) atribuído pelo SharePoint na criação sob a sessão autenticada. Não criar `PessoaId` como fonte de autoridade nem deduplicar/autorizar com valor de negócio fornecido pelo navegador. `session.id` permanece no contrato solicitado e deve corresponder ao `AuthorId` efetivo; a fase 0 confirma a viabilidade desse vínculo no fluxo normal. Para consultas de registros, a fonte autoritativa é `AuthorId` lido de volta; `session.name`/`Title` é apenas apresentação.
3. A fase 0 verifica criação normal, `AuthorId` numérico no readback, filtros/índices por `AuthorId`, imutabilidade perante payload comum e comportamento de segurança do item. Atualizações não enviam `Author`/`AuthorId`; `WriteSecurity=2` limita edição a itens próprios e atualizações usam item ID + ETag.
4. `SP.List.ReadSecurity` e `SP.List.WriteSecurity` são propriedades nativas de segurança de itens: `ReadSecurity=1` permite ler todos os itens de acordo com permissão da lista e `2`, somente os próprios; `WriteSecurity=1` permite editar todos, `2` somente os próprios e `4`, nenhum. Não concedem por si só `AddListItems`, `EditListItems` ou `ViewListItems`; as permissões efetivas da lista também precisam atender ao contrato. A fase 0 prova essa combinação nativa nas listas dedicadas.
5. `ArticleAlias` é dado do evento derivado da rota canônica e validado pelo runtime. A identidade do leitor sempre é `AuthorId`, não um campo de pessoa enviado pelo cliente.

## 4. Modelo de dados proposto

Schemas aditivos, sem migração ou alteração das oito listas existentes. Os tipos/nomes internos finais exigem inspeção local do gerador `defineListSchema` e confirmação de nomes/tipos no tenant antes de provisionar.

| Lista | Campo | Tipo proposto | Finalidade/limite |
| --- | --- | --- | --- |
| Visitantes | `Title` | Text | Nome de exibição observado; reabastecido na carga. Não é identidade. |
| | `AuthorId` | Campo de sistema User (ID numérico read-only) | Identidade autoritativa, atribuída pelo SharePoint; não é enviada no payload. Verificar mapeamento/consulta compatível com o client do SPMIDDLE. |
| | `PrimeiraVisita` | DateTime | Definido na criação; preservar em atualizações. |
| | `UltimaVisita` | DateTime | Hora da carga que atualiza a linha. |
| | `UltimaRota` | Text | Rota canônica, sem query arbitrária; truncamento definido/testado pelo tipo/tamanho real. |
| | `ContagemVisitas` | Number | Contagem aproximada de cargas confirmadas; sob concorrência/throttle pode subcontar. |
| Leituras | `Title` | Text | Alias para legibilidade, não chave. |
| | `AuthorId` | Campo de sistema User (ID numérico read-only) | Identidade autoritativa do leitor, não é enviada pelo cliente. |
| | `ArticleAlias` | Text | Alias canônico da rota de artigo. |
| | `DataLeitura` | DateTime | Timestamp completo da primeira leitura gravada. |

Não incluir e-mail/login nem materializar `AuthorId` como campo de negócio editável. Confirmar se o contrato de schema/repositório do SPMIDDLE permite selecionar e filtrar `AuthorId` do sistema (coluna User) sem tentar provisioná-lo; ele já pertence ao item SharePoint. Não afirmar capacidade/índice pelo schema apenas. A dedupe do par `(AuthorId, ArticleAlias)` é best-effort sob concorrência; o comportamento efetivo será medido na fase 0.

## 5. Frequência, idempotência e concorrência

### 5.1 Visita

- Disparar uma vez na primeira rota montada de cada carga `full`; hash changes não disparam novamente. Duas abas/cargas são eventos separados.
- Resolver a linha por identificador estável e índice antes de escrever; existente: reler por ID e atualizar com ETag fresco; ausente: criar. Nunca presumir que a consulta seguida de criação é atômica.
- `AuthorId` autoritativo evita chave de pessoa forjável, mas uma restrição por `AuthorId` não está declarada/assumida pelo SPMIDDLE/SharePoint. Capturar colisão/409 se ocorrer; duas abas ainda podem criar duplicata sem constraint realmente suportada. A query-before-add sozinha não resolve a corrida.
- Para incremento, reler estado/ETag e gravar `ContagemVisitas + 1`; em 412 reler e tentar novamente de forma limitada. Sem transação, sem retry de escrita garantido pelo transporte e sem atomicidade entre requests, perdas de incrementos ainda podem ocorrer. Explicitar “contagem best-effort” se não houver mecanismo adicional aprovado.

### 5.2 Leitura de artigo

- Disparar apenas para rota canônica `/article/<alias>`; nunca persistir query string. Uma leitura nova cria um registro por par e não atualiza o timestamp ao revisitar o mesmo artigo, conforme a proposta de deduplicação vitalícia.
- Busca indexada prévia de `(AuthorId, ArticleAlias)` seguida de criação não é dedupe atômico: duas abas simultâneas podem inserir duplicatas. Índice composto não deve ser confundido com índice único; declarar dois campos num mesmo índice **não prova unicidade do par**. A opção de chave sintética composta é apresentada como decisão concreta ao final do plano.
- Sem mecanismo de unicidade suportado, não declarar “exatamente uma linha por par” sob concorrência; manter best-effort e consolidar leitores distintos por `AuthorId` nas queries.

### 5.3 Dedupe e R-09 por período

Uma linha vitalícia por pessoa×artigo com `DataLeitura` da primeira leitura **não mede** leitores que voltam a ler em um período posterior à primeira leitura. Decisão aprovada para R-09 (janelas 7/30/90 dias): contar “artigos com primeira leitura registrada no período”, compatível com dedupe vitalícia e retenção aprovada; não representa todos os leitores ativos na janela. A alternativa “leitores distintos que leram durante o período, inclusive releituras” exigiria eventos de retorno ou rollup e está fora do escopo aprovado. O horizonte consultável segue limitado pela retenção de 12 meses.

## 6. Índices, consultas e volume

- Limiar de exibição de lista do SharePoint: 5.000 itens não é limite total de armazenamento nem garantia de que qualquer query indexada funcionará; é limiar operacional de consulta. Filtro/ordenação precisa ser elegível a índice e o caminho real precisa ser testado. Paginação não transforma uma query recusada pelo limiar em query válida.
- Candidatos: Visitantes `AuthorId` (sistema) e `UltimaVisita`; Leituras `(AuthorId, ArticleAlias)` para procura de par e `ArticleAlias` + `DataLeitura` para R-09 por alias/período. Verificar existência e configuração efetiva por readback. O plano não presume que o provisionador SPMIDDLE instale índice composto ou restrição unique; a consulta prévia continua best-effort sem depender de unicidade.
- Se índice composto não for aceito, testar filtros individuais, ordem de filtro e uso de cada índice no cenário acima de 5.000 itens; confirmar que queries necessárias ainda funcionam. Nunca varrer toda a lista nem filtrar somente em memória antes de carregar acima do limite.
- Operação de volume deve estimar população, cargas/dia e novos pares pessoa-artigo/dia para pico e projeção anual. Retenção de leituras por 12 meses reduz estoque, mas não garante menos de 5.000 itens: picos/popularidade podem excedê-lo. A lista de visitantes não tem retenção aprovada; volume acompanha pessoas registradas e não pode ser declarado limitado.
- Consultas públicas devem ter filtro indexado, janela máxima definida, `top`/paginação limitada e limites de páginas/itens explícitos. Não introduzir agregação REST presumida; totalizações em memória só dentro do conjunto de páginas efetivamente limitado e medido.

### Porta de consulta prevista para consumidores futuros

Uma API pura do núcleo (nome ilustrativo `visits.query`) pode expor agregados de domínio sem REST na view: `latestVisitors({ limit, since })` ordenado por `UltimaVisita`; `articleReaders({ alias, from, to, limit })` com leitores distintos segundo a semântica R-09 aprovada; e estatísticas diárias/mensais somente em janelas limitadas e paginadas. Cada operação deve mapear seus filtros/ordenação a índices efetivamente testados, validar limite de itens/páginas e não retornar query/PII. Nenhum consumidor (R-07/R-09/R-10) pode ser considerado implementado/liberado por esta fundação; contratos públicos e nomes finais dessa API são definidos na fase de implementação, sem REST na view.

## 7. Permissões SharePoint nativas

Contrato aprovado: visitantes **adicionam linhas, editam somente as próprias e leem todas** nas duas listas; nunca recebem escrita nas listas de conteúdo. Isso é comportamento a comprovar, não uma propriedade de schema. A fase 0 registra o acesso efetivo e `BasePermissions` dos papéis reais. `DeleteListItems` também deve ser inventariado; apagar registros/listas de prova não é requisito do produto nem permitido como limpeza automática, e o runtime não terá operação de exclusão. `WriteSecurity=2` não prova por si só que o papel não conceda exclusão.

- Permissões de lista e níveis de permissão (`RoleDefinition`) definem capacidades como `ViewListItems`, `AddListItems`, `EditListItems` e `DeleteListItems`. Em sites SharePoint comuns há níveis predefinidos como **Full Control, Design, Edit, Contribute, Read, Limited Access** (e outros podem existir, como Approve/Manage Hierarchy/View Only); isto não é uma allowlist universal nem prova do site alvo. Enumerar nomes, IDs e `BasePermissions` efetivos por GET. Não presumir que “Contribute” seja suficiente: normalmente inclui remoção; `WriteSecurity=2` restringe edição a itens próprios, mas não revoga automaticamente qualquer `DeleteListItems` concedido pelo papel. Não usar IDs fixos nem inventar papel padrão “Add/EditOwn”.
- `ReadSecurity=1` (todos os itens legíveis conforme permissão da lista) versus `2` (somente itens próprios); `WriteSecurity=1` (editar todos), `2` (editar próprios), `4` (sem edição) são valores documentados das propriedades da lista. Elas modulam itens; não concedem acesso à lista. A escrita/efetividade de propriedades REST, comportamento exato com herança e interação com Add/Edit/Delete precisam de prova de tenant antes de usar.
- Ler `AuthorId` criado pelo SharePoint na linha de prova e confirmar que a autoria nativa corresponde à conta de teste. A identidade é obtida do sistema; não existe campo `PessoaId` de negócio a alterar.
- Não quebrar herança nem alterar roles/permissões de listas de conteúdo. Na fase 0, qualquer configuração necessária à prova aplica-se **somente** às duas listas dedicadas; leituras de roles e configuração efetiva precedem mudanças. Listas de conteúdo permanecem intocadas.
- Se papel nativo + configurações de item não satisfizerem add/edit-own/read-all, registrar a incompatibilidade factual e não alegar que o contrato foi comprovado. Sem token de aplicação, ACL no produto ou mudança silenciosa do modelo.

### Decisões aprovadas

1. **Corrida de dedupe:** usar `(AuthorId, ArticleAlias)` com leitura prévia; aceitar duplicata concorrente possível, consolidando leitores distintos por `AuthorId` nas consultas. Não exigir chave sintética nem restrição unique.
2. **Métrica R-09:** contar artigos cuja primeira leitura registrada caiu na janela 7/30/90 dias. A alternativa “leu durante o período, inclusive releitura” exige evento/rollup diferente e está fora desta fundação.
3. **Permissões nativas:** listas com add, edit-own e read-all; fase 0 confirma `ReadSecurity`/`WriteSecurity` e `BasePermissions` dos papéis reais, incluindo eventual permissão de remoção. Não criar ACL de produto, token de aplicação nem papel customizado para esta fundação.

Estas são decisões aprovadas de semântica e caminho técnico, não gates novos de privacidade, compliance, consentimento, governança, ACL ou integridade. A fase 0 permanece limitada às verificações factuais necessárias para confirmar viabilidade técnica.

## 8. Retenção e Power Automate

Fluxo operacional agendado (não código de produto), futuro, que após implementação e configuração aprovadas removerá somente itens de `MiniJoomlaLeituras` cujo `DataLeitura` anteceda `utcNow() - 12 meses`; `MiniJoomlaVisitantes` é preservada. **A fase 0 não executa retenção nem limpeza destrutiva de listas/itens de prova.** Antes de configurar o fluxo, provar filtro indexado por data, paginação, limites de execução/conector, conta proprietária e comportamento de falha/retomada em lote. A frequência define atraso máximo além dos 12 meses e será registrada no manual. Não afirmar fluxo já configurado ou compatibilidade sem prova. Retenção reduz dados disponíveis a R-09 e não garante manter a lista abaixo do limiar.

## 9. Limites públicos

- Fail-open: falta de sessão, GET negado/indisponível, throttle, escrita negada ou falha de concorrência não interrompe navegação nem produz modal; diagnóstico eventual é aviso genérico sem rota, artigo, nome ou ID.
- Só a composição completa do site registra; os escopos híbridos `header`/`footer` antigos estão aposentados. Se a 0.25 estiver integrada, R-06 não restaura componentes, aliases nem testes desses escopos removidos. Sem gravação em navegação hash, query arbitrária, perfil copiado, dispositivo, localização ou user-agent.
- R-08: `UltimaVisita` avança em cargas de página, não em heartbeat. Aba aberta/oculta sem navegação não atualiza presença; o valor não comprova sessão ativa, visibilidade, encerramento ou “online agora”. N/M, intervalo, Page Visibility e volume pertencem à prova de conceito/decisão específica R-08 e não estão implementados nem prometidos aqui.
- Throttle: confirmar comportamento do transporte na versão da dependência usada. Até teste, falha de escrita pode resultar em perda silenciosa. Não prometer retry em POST/MERGE.
- R-01 já foi fechado; preservam-se as verificações existentes de regressão visual/DOM do site, sem introduzir captura GLMAllowAll como gate específico R-06.

## 10. Fases, gates e aceite

1. **Base e decisões fixadas:** base mínima 0.24.1 publicada no `main` (`7dec3ca`); 0.25 em `d32bd64` é referência local não publicada. Proposta R-03 0.24.2 não altera o estado/versão desta frente e mantém 0.25 reservada. Estão aprovados `AuthorId` nativo autoritativo, dedupe concorrente `(AuthorId, ArticleAlias)` best-effort sem depender de unicidade, R-09 por primeira leitura registrada no período e permissões SharePoint nativas.
2. **Fase 0 parcial registrada:** journal `tmp/roadmap/fase0-r03-r06/journal.json`. Foram provisionadas as duas listas e campos sintéticos; prova de autoria confirma `AuthorId` gerado pelo SharePoint; `ReadSecurity=1`/`WriteSecurity=2` configurado e relido nelas. Uma conta de teste apenas: teste entre contas/leitura alheia/edição própria não está comprovado. `ArticleAlias`/`DataLeitura` e `Author` estão sem índice; endpoint `/indexes` observou HTTP 404, contrato de criação de índice não suportado no caminho seguro disponível e campo de sistema Author é somente leitura. Consultas simples por igualdade responderam em um item sintético. Não foi feita prova >5.000, concorrência/dedupe ou mini-volume/custo; esses itens permanecem pendentes. Nenhuma lista final foi alterada. Preservar listas/itens/recibos.
3. **Contrato puro + fakes:** ainda não iniciado; depende de análise dos resultados e fechamento dos pontos técnicos aprovados. Schemas aditivos, mapeamentos/repositórios e serviços sem rede em seus testes; provar sem sessão, hash sem nova visita, dedupe best-effort, concorrência, ETag, falhas e escrita exclusivamente nas duas listas.
4. **Integração do site público:** estender sessão no host/ponto vigente; montar gravação assíncrona após primeira rota; rota canônica; fail-open; sem alteração do DOM. Sem adicionar módulos consumidores, restaurar híbridos, tocar painel, listas de conteúdo ou arquivos de R-03.
5. **Documentação e revisão:** atualizar em etapa coordenada contrato de sessão/porta consumidora, limites, operação de índices/permissões e fluxo de retenção. Revisão independente confere código contra decisões e recibos de fase 0; nenhuma alegação de aceite além da evidência.
6. **Verificação integrada/publicação/aceite:** ainda não iniciado; testes focados R-06 por worktree e nunca duas suítes completas concorrentes. Suíte completa somente integrada, coordenada com R-03 e publicação por uma única janela/operador. Usar base 0.24.1 ou posterior que esteja publicada e integrada; publicação conforme plano e readback, sem concorrência com outras publicações.

### Critérios de aceite do runtime (após implementação aprovada)

- Uma carga gera no máximo uma operação de visita, independentemente de mudanças hash; recarga/aba é outra carga. A identidade do item é `AuthorId` nativo, conferido com `session.id` na prova de caminho normal.
- Primeira rota `/article/<alias>` produz registro previsto; query string nunca entra; repetição segue semântica aprovada de dedupe/R-09.
- Corrida de primeira criação, ETag obsoleto e duas abas exercitam o mecanismo efetivamente aprovado; se não houver unicidade real, duplicatas simultâneas continuam best-effort e as consultas contam distintos por `AuthorId`.
- Ausência de sessão e falha de rede/permissão/throttle não quebram página nem alteram DOM. Nenhuma escrita vai a artigos, categorias, menu ou outra lista de conteúdo.
- Queries dentro da janela/limite usam índices comprovados, retornam páginas previstas com conjunto sintético acima de 5.000; throughput e volume com margem documentada. Retenção exclui apenas leituras antigas após teste da receita e preserva visitantes.
- Eventos e erros não incluem PII em console. Escopos `header`/`footer` antigos não são restaurados; manter regressão visual/DOM geral do site conforme os gates vigentes.

## 11. Arquivos, paralelização e integração

Arquivos e integração: este plano é autocontido; a organização de arquivos não constitui gate. R-06 e R-03 têm contratos e arquivos de implementação distintos; pontos compartilhados de runtime, agregadores e publicação entram somente em integração coordenada após fase 0 e implementação. As decisões deste plano não alteram por si só código, pacote, site, listas de conteúdo ou publicações. Roadmap e planos relacionados devem manter status coerente, sem duplicar evidências operacionais.

## 12. Riscos e rollback

| Risco | Limite/controle |
| --- | --- |
| Acesso/mapeamento a AuthorId de sistema | Confirmar GET, filtro, autoria e igualdade com `session.id` no fluxo normal durante fase 0; sem campo PessoaId editável. |
| Corrida create após query | Dedupe concorrente best-effort se não houver constraint única suportada; consolidar distintos por AuthorId; retry por ETag não serializa criação. |
| Contagem +1 concorrente | Releitura/ETag e retry limitado; pode perder incrementos/throttle; não vender como contador exato. |
| Limiar 5.000 | Índice validado, query real/paginação, volume medido; retenção não garante volume máximo. |
| R-09 período incompatível com leitura vitalícia | A semântica aprovada é “primeira leitura registrada no período”; eventos de retorno requerem revisão de escopo. |
| Role excessivo/sem suporte | Enumerar roles, não confiar em nome; `WriteSecurity` não substitui permissões nem prova proteção contra delete; caminho B pausa sem alterar conteúdo. |
| Retenção incompleta/erro do fluxo | Provar paginação, filtro/índice, conta, repetição e atraso do agendamento; itens excedentes afetam R-09. |
| Falha durante navegação | Execução assíncrona, fail-open, aviso genérico sem dados; subcontagem aceita somente se aprovada. |

Rollback de código: voltar à release imediatamente anterior, ainda que listas/campos aditivos permaneçam; versão anterior ignora listas novas. Parar gravação ao reativar versão anterior por procedimento padrão; não apagar itens/listas automaticamente. Retenção existente é receita independente. Reverter ou excluir estruturas de produção exige operação/decisão separada e nunca é inferido do rollback do pacote.
