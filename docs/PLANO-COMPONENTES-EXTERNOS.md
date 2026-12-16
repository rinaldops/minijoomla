# Plano de componentes externos — integração genérica

Data: 15/12/2026. Estado: planejamento inicial para alinhamento; contrato ainda
não estabilizado, nenhuma implementação iniciada e nenhuma release reservada.
Origem: demanda de coordenação TD, mensagem Orca `msg_72a4bf0eb281`,
run `run_390ee24ebd16`. Base técnica: diagnóstico local 0.25.0 em
[DIAGNOSTICO-EXTENSIBILIDADE.md](DIAGNOSTICO-EXTENSIBILIDADE.md).

## Resultado esperado

Uma extensão neutra, sem dependências de TD, deve provar o percurso completo:
descobrir sem executar JS, registrar desabilitada, configurar, habilitar,
publicar rota/item de menu, renderizar, abrir sua administração no Atum,
usar serviço injetado, atualizar, reverter, desativar e desinstalar.
Nenhuma dessas operações deve exigir editar o código do núcleo para cada pacote.

TD usará o contrato estabilizado para `td.com_explore`, `td.com_videoteca` e
`td.com_forum`. Seus domínios, aparência, conteúdo e regras permanecem externos.
Este trabalho genérico não reativa implementações antigas de Fórum/Videoteca
no núcleo, nem autoriza publicação ou migração de dados TD.

## Responsabilidades e limites de arquivos

- Coordenação MiniJoomla: contrato público, implementação genérica, adapters de
  integração do produto, schema interno, documentação, pacote neutro e testes.
  Alterações em `MINIJOOMLA/src`, `tests`, `scripts`, `host-adapters` e documentos
  de contrato exigem integração coordenada; essas pastas não são exclusivas
  perante outras equipes já trabalhando no núcleo.
- Coordenação TD: `TD/extensions`, fontes de domínio, serviços/adapters TD,
  empacotamento consumidor, testes e documentação TD. Não alterar núcleo nem
  construir fork, loader ou roteador concorrente para contornar a dependência.
- Equipe SPMIDDLE: alinhar schemas/allowlists/provisionamento e ports que
  precisarem evoluir; nenhuma mudança é presumida como necessária ou pronta.
- Outros coordenadores MiniJoomla: combinar exclusividade por arquivo antes
  da implementação, especialmente `application/admin-service.js`,
  `administrator/components/com_minijoomla/app.js`, runtime principal,
  manifestos, menus e schemas. Não ocupar worktrees já atribuídas.

## Sequência detalhada

### 1. Consolidar requisitos e contratos consumidores

1. Conferir o estado Git e os trabalhos concorrentes antes de editar código.
2. Levantar os tipos e campos persistidos, validações no SPMIDDLE, instalador,
   descoberta, preparadores, inventários, distribuição e carregamento público/admin.
3. Receber da TD a matriz de operações de cada componente e resumo, identificando
   leitura/escrita, parâmetros, rotas, serviços e lifecycle necessários.
4. Separar requisitos genéricos dos domínios TD e registrar as decisões pendentes.

Saída: mapa de impacto e tabela de capacidades acordada com consumidores.

### 2. Especificar a API antes de implementá-la

1. Definir identidade/chave, tipo `Component`, perfil/versionamento da API,
   entrypoints público/admin, metadados, assets e parâmetros.
2. Definir declarações de views, rotas e tipos de item de menu, resolução de
   parâmetros, deep links, conflitos e nomes reservados.
3. Definir renderização, binding, cleanup, cancelamento de operações obsoletas,
   tratamento de erros e comportamento ao desabilitar/remover.
4. Definir a integração com shell, navegação e formulários do Atum, sem conceder
   ao pacote controle global arbitrário do painel.
5. Definir registro/injeção de serviços por identificador e versão, configuração
   pelo host, escopo/cache e disponibilidade tanto ao componente quanto ao resumo.
   Não usar globals ou singletons de módulo para prometer compartilhamento entre
   pacotes: o host deve controlar a resolução e o ciclo de vida.
6. Definir disponibilidade/erros de serviço, dependências obrigatórias/opcionais,
   compatibilidade e validações anteriores à ativação.
7. Definir limites de confiança: o código instalado é confiável, não isolado por
   sandbox; autorização de dados permanece no backend/host. Sem ACL própria.
8. Especificar JSON/XML e dados persistidos antes de publicar exemplos consumidores.

Saída: proposta de contrato com exemplos neutros, decisões explícitas e revisão
pelas equipes consumidoras. Nomes de métodos e identificadores de API ainda não
são compromisso nesta versão do plano.

### 3. Habilitar persistência e descoberta

1. Estender tipos/validações/schema interno de forma aditiva, conforme o mapa.
2. Definir atualização de instalações existentes: prévia, compatibilidade,
   provisionamento necessário, verificação e recuperação. Não presumir que
   alterar apenas código atualize um schema já instalado.
3. Implementar parser e descoberta com inventário, hashes, identidade, limites
   de caminhos/tamanho e colisões; nenhum import na descoberta.
4. Registrar desabilitado e revalidar candidato antes da escrita; preservar ETags.
5. Manter regressões JSON/XML dos três tipos existentes e campos desconhecidos.

### 4. Integrar runtime, menus e administração

1. Implementar registro/carregamento de componentes com validação de exportações.
2. Resolver rotas declaradas sem alterar a tabela do núcleo a cada extensão.
3. Disponibilizar tipos de menu de forma coerente com a habilitação e views.
4. Aplicar parâmetros e assets por componente; descartar bindings e operações
   pendentes ao navegar/desabilitar; isolar falhas sem quebrar o shell.
5. Integrar listagem, configuração e páginas administrativas declaradas no Atum.
6. Injetar os serviços do host no público/admin e no contexto dos módulos
   consumidores, mantendo compatibilidade com módulos existentes.
7. Definir estados quando o serviço/componente estiver ausente ou desabilitado.

### 5. Completar ciclo de instalação e manutenção

1. Reutilizar raízes/pacotes imutáveis, descoberta e validações existentes.
2. Expor instalação, configuração e ativação guiadas com erros compreensíveis.
3. Implementar atualização/reversão verificando identidade, contrato, dependentes,
   parâmetros e versões; capturar snapshot e recibo verificável de cada operação.
4. Tratar falha parcial/escrita incerta e conflitos sem replay automático cego.
5. Desativar rotas/admin/bindings de forma consistente e avaliar menus/resumos
   dependentes antes de remover o registro.
6. Distinguir desinstalação de código, registro e dados. Preservar dados de domínio
   por padrão; exclusão/migração destrutiva requer plano próprio.
7. Atualizar preparadores, inventários e auditoria de distribuição para o novo tipo.

### 6. Provar com extensão neutra e revisar

1. Criar pacote neutro com rota, item de menu, parâmetros, assets, administração
   e um serviço em memória compartilhado com módulo de resumo neutro.
2. Provar instalação desabilitada, ativação, navegação direta, limpeza,
   administração e leitura/escrita via port, sem depender de tenant ou TD.
3. Testar manifestos/exports inválidos, colisões, serviço ausente, API incompatível,
   import/handler com falha, ETags obsoletos e escrita incerta.
4. Testar atualização/reversão e desinstalação com dependências e dados preservados.
5. Rodar suites focadas durante a implementação e suíte completa/checks exigidos
   antes da entrega; revisar independentemente e resolver achados.
6. Documentar contrato final, guia do autor e fluxo do administrador, com evidências.

Saída: contrato estável comprovado pelo pacote neutro, sem edição do núcleo por
pacote. Os 15 testes locais do diagnóstico não certificam esta capacidade futura.

### 7. Liberar contrato à TD e planejar release

1. Comunicar API/perfil definitivos, exemplos, limitações, dependências, checks
   executados e commit contendo a implementação integrada.
2. Somente então a TD implementa os três componentes contra a API estabilizada.
3. TD adapta seus resumos ao serviço injetado acordado, evitando fonte de dados
   divergente; a implementação atual autocontida não prova esse compartilhamento.
4. Definir a próxima versão disponível com os demais coordenadores depois de
   conferir a fila; 0.25.0 é a base local, não uma promessa da release futura.
5. Validar consumidores e separar aceite local do aceite operacional TD.
6. Publicação/instalação TD depende de destino explícito, autorização aplicável,
   plano de atualização e rollback, seguida de verificação real. O destino segue
   indefinido e não bloqueia investigação/implementação local autorizada.

## Critérios para declarar o contrato pronto

- Percurso completo neutro aprovado, incluindo administração e serviço compartilhado.
- Descoberta não executa JS; instalação não ativa silenciosamente.
- Rotas, menus e dados legados preservados; regressões dos três tipos existentes verdes.
- Dependências e incompatibilidades informadas antes de ativar.
- Atualização/reversão e conflitos possuem desfecho verificável e documentado.
- Desinstalação não apaga dados de domínio por inferência.
- Revisão independente concluída e documentação compatível com o código entregue.
- Versão/commit e pendências operacionais comunicados aos coordenadores.

## Pendências de alinhamento

### Matriz TD recebida e orientações de especificação

Em 15/12/2026, mensagem `msg_720ff3c0a224`, a TD entregou
`TD/docs/CONTRATO-DOMINIOS-MINIJOOMLA.md`, declarada revisada independentemente.
O coordenador MiniJoomla leu a matriz; suas fontes de domínio não foram
reauditadas nesta rodada. A entrega atende ao levantamento consumidor da
etapa 1.3, sem encerrar o levantamento técnico do núcleo ou estabilizar a API.

Orientações para a proposta da etapa 2, a validar com a TD e no pacote neutro:

1. **Administração:** o contrato genérico oferecerá páginas administrativas
   declaradas pelo componente dentro do Atum. As regras e formulários de Explore,
   Videoteca e Fórum pertencem à TD. O suporte do host não decide por si só
   quais operações hoje nativas serão implementadas na primeira release TD;
   a TD deve informar a cobertura necessária para seu aceite de gestão.
2. **Notificações:** preservar a possibilidade de o serviço de domínio chamar
   um adapter autorizado para o correio já existente no Fórum. Isso não exige
   criar um subsistema global de notificações no núcleo. Novas notificações de
   vídeo/tópico e agendamento permanecem demandas separadas. Falha de correio
   após gravar resposta não deve provocar repetição da escrita de conteúdo.
3. **Mídia:** arquivos são uma dependência explícita de serviço/port do host ou
   adapter, sem transporte SharePoint dentro da UI. Especificar cancelamento,
   limites, validação e falha parcial; não presumir atomicidade entre upload e
   gravação de registros. Capacidades reais do SPMIDDLE ainda precisam ser lidas.
4. **Identidade:** o host pode fornecer contexto ou port de identidade verificado
   pelo backend; configuração/manifesto não concede identidade ou permissões.
   O resumo não deve pedir identidade sem necessidade. O backend continua
   autorizando cada operação; não haverá matriz ACL própria do MiniJoomla.
5. **Rotas:** declarações devem ser limitadas à identidade da extensão, com
   detecção de colisões. A conversão de páginas/query legadas é opt-in e pertence
   à integração do site consumidor. Preservar parâmetros validados e deep links,
   sem capturar globalmente `video` ou `forumTopic` em páginas alheias. A sintaxe
   canônica e o contrato do adapter de navegação ainda precisam ser definidos.
6. **Serviços:** identificador e versão de contrato independem da versão do pacote;
   o host controla resolução, configuração, cache e invalidação. Dependências
   obrigatórias bloqueiam ativação incompatível; dependências opcionais precisam
   de estado explícito. A fachada de domínio é da TD, não API de domínio do núcleo.

Inconsistências da proposta TD a resolver antes de consumir APIs:

- A seção 6 pede degradação quando o componente é desabilitado, enquanto a seção 9
  permite fallback local sempre que faltar serviço. Distinguir host antigo sem
  API de serviços de host atual que reporta dependência desabilitada, incompatível
  ou com falha. Nesse segundo caso, o fallback não pode contornar a desativação.
- O host não pode prometer ETag atual em todo 412: a resposta pode não fornecê-la
  e a releitura pode falhar. Retornar conflito explicitamente, com ETag somente
  se disponível/verificada; preservar os dados de edição e exigir releitura e
  decisão antes de nova escrita. Nunca repetir uma escrita incerta automaticamente.
- Não equiparar automaticamente 404 a falta de permissão em todos os domínios:
  distinguir recurso ausente quando o backend permitir; respeitar ocultação
  deliberada do backend e exibir mensagem pública sem expor detalhes sensíveis.

Perguntas enviadas à TD: cobertura mínima de gestão Atum para a primeira entrega;
concordância com essas três correções; contrato real do envio de correio e
recuperação de falhas parciais; tabela de URLs legadas/aliases e precedência
quando houver hash e query. Sem inventar defaults de migração.

Retorno TD em 15/12/2026, mensagem `msg_6ff90e6eab6f`:

- As três correções acima foram aceitas. A TD atualizará a matriz e verificará
  correio e aliases nas fontes; esses detalhes factuais ainda estão pendentes.
- Cobertura mínima Atum informada: Explore com CRUD/ativo/categoria/ordem;
  Videoteca com taxonomia/vídeos/destaques/tags/acessos de mídia; Fórum com
  taxonomia/tópicos/respostas/moderação/mídia, conforme permissões nativas.
  Essa cobertura é requisito dos componentes TD, não CRUD de domínio no núcleo.
- Premissa de navegação aceita para a especificação: hash interno canônico
  explícito tem precedência; aliases de query são opt-in em páginas legadas
  reconhecidas e não sobrescrevem rota explícita. O mapeamento concreto depende
  da tabela factual ainda a entregar; não aplicar essa política globalmente ao host.
- A TD permanece aguardando a liberação da API, sem implementar contratos presumidos.

Devolutiva factual TD em 15/12/2026, mensagem `msg_cfca33a59d71`:

- A seção 11 da matriz registra o correio existente do Fórum: resposta é
  persistida, contador do tópico atualizado com ETag e só depois há tentativa
  de envio pelo adapter REST oficial. Falha de correio retorna
  `notification: { sent: false, skipped: 'send-failed' }`, sem desfazer resposta
  ou retry interno; `self-reply` e `missing-recipient` são pulos declarados.
  Sucesso no envio não certifica entrega. Falha do contador após criar resposta
  permanece um caso distinto a cobrir; não prometer atomicidade do fluxo.
- Upload parcial deve preservar recibos e dados já criados, sem repetir criação
  cujo resultado seja incerto. Não houve ensaio dessa capacidade nesta rodada.
- A seção 12 confirma páginas `ExploreMais.aspx`, `Videoteca.aspx` e `Forum.aspx`;
  Explore não tem deep link de item, Videoteca usa `video`, Fórum usa os
  parâmetros `forum*` declarados na matriz e omite defaults na geração de URLs.
- A TD confirmou novamente gestão da primeira entrega por páginas Atum declaradas
  pelo host e formulários/regras externos TD, cobrindo a fase 4. Na leitura desta
  rodada, as seções 10 e 13 da matriz ainda recomendavam gestão nativa; o remetente
  informou revisão textual em curso. Para o planejamento prevalece o esclarecimento
  explícito do coordenador: permissões/transporte nativos não substituem UI Atum.
- Preservar ocultação no tratamento público de 404; distinguir ausência somente
  com garantia do backend. Hash canônico explícito prevalece sobre aliases opt-in.

Atualização TD recebida em 15/12/2026, mensagem `msg_67286e85fc1d`:
responsabilidades e gate neutro confirmados. A equipe prepara
`TD/docs/CONTRATO-DOMINIOS-MINIJOOMLA.md`, que enviará após revisão, com
operações público/admin, rotas/deep links, lifecycle, conflito 412, erros,
resultados parciais e transição dos resumos. Identificadores propostos pela TD:
`td.explore`, `td.videoteca` e `td.forum`; ainda não são APIs aceitas pelo host.
A TD confirma que não implementará APIs presumidas nem alterará o núcleo.

Fechamento da matriz consumidora em 15/12/2026, mensagem `msg_096720311307`:
conferidos os trechos atualizados de gestão Atum e escrita parcial. A divergência
documental de gestão foi resolvida. A matriz explicita que o legado propaga erro
do contador depois de criar resposta, perdendo `answerId` no retorno; preservar
esse ID/recibo e expor resultado parcial é melhoria da futura fachada TD, não
capacidade atual. A dependência de levantamento consumidor TD está encerrada.
Permanecem sob MiniJoomla o levantamento do núcleo, a especificação, a revisão e
a implementação/prova neutra; não há bloqueio de requisitos aguardando a TD.
Nenhuma publicação foi solicitada ou realizada neste alinhamento.

Não há API estabilizada, estimativa ou número de release comprometido. Precisamos
fechar a divisão por arquivo com as frentes concorrentes, o impacto real no
SPMIDDLE e as escolhas de contrato da etapa 2. Nenhum pacote TD
de componente deve ser anunciado como compatível antes do gate neutro.

## Sequência de implementação (15/12/2026, frente funcional autorizada)

> **Revisão da especificação (mesma data):** apply das 10 correções estratégicas do
> coordenador (msg de revisão): auto-require removido dos exemplos; resolução de
> dependências em DUAS fases com detecção/recusa explícita de ciclos obrigatórios;
> `path` de rota persistido LITERALMENTE (routeId declarado; testado path=notas,
> view=lista); erros de create/import com mensagem pública genérica + diagnóstico
> privado por callback; MERGE 204 distinto de 412 com reconciliação sem replay;
> probe do Type refletindo schema/estado REAIS (evidência de choices inclusive
> na incompatibilidade) e migração do Choice com prévia/confirmar/readback; seis
> grupos de plugin aceitos como rótulo sobre os hooks REAIS existentes; libs/host
> compõem registry nas duas superfícies (site e admin), serviços não importam
> componente desabilitado; atualizar/afastar provedor avalia dependentes ativos;
> "sem upload pelo painel" rebaixado a escopo DESTA implementação (jornada
> documentada; plug-and-play segue objetivo); links de docs relativos a TD
> corrigidos (../../TD/). Revisão TD subsequente (R1/R2) incorporada ao §5:
> surface de ports (lists/files/rest) pela composição e estados missing/disabled
> distintos sem fallback em host novo; absent-host-api detectado pela ausência
> da API no contexto.

Especificação concreta fechada em [CONTRATO-COMPONENTES-EXTERNOS.md](CONTRATO-COMPONENTES-EXTERNOS.md)
ANTES de qualquer mudança de implementação. Ordem de execução (cada etapa com
testes focados antes da seguinte; sem commit nesta tarefa — diff verificável
por paths ao coordenador):

1. **Types/allowlist/persistência (C1+C2):** `extension-input.js` (reservas de
   Component), `extension-manifest.js`, `extension-discovery-service.js`,
   `joomla-manifest.js` (perfil `component`), `joomla-discovery.js` (base
   `components`, `switch` de inventário), `admin-service.js`
   (`EXTENSION_TYPES`, `normalizeExtensionInput`, remove), `sample-data-service.js`,
   `spmiddle-schemas.js`/`spmiddle-test-schemas.js` (choices+`schemaVersion:3`),
   `spmiddle-repositories.js` (fallthrough corrigido;
   `extensionTypeColumn` fail-closed), `sharepoint-installation.js`
   (`probeExtensionTypeColumn`), `deploy-sharepoint.mjs` (readback estrito),
   `plugin-group-storage`/`manager.js` (§2.7 dos grupos — itens 8 do critério).
2. **Rotas/menu/runtime (C3):** `core/router` segue; `index.js` (resolução
   `/c/<element>/...` antes do 404, views/bind/cleanup, latest-wins),
   `menu-path.js` (tipo `component` bijetivo), `com_menus/src/Model/menu-item.js`
   (`MENU_TYPES` + opções dependendo de habilitados), `component-runtime.js`
   (novo: loader/validação de exports/cache por revisão),
   `service-registry.js` (novo) e `requireComponentDependencies` no admin
   (habilitar/desabilitar/desinstalar).
3. **Admin/Atum:** `com_minijoomla/app.js` (rotas
   `#/components/externos/...`, sidebar por manifesto, formulário de params),
   `com_installer` (descoberta/registro/upgrade/rollback de Component),
   `extension-pages.js`/`extension-management.js` (catálogo/labels).
4. **Distribuição/preparadores:** `scripts/prepare-xml-component-package.js`
   (novo), `publish-xml-module-package.mjs` (variação Component),
   `stage-release.js`/`audit-distribution.js`/`test-generic-installation-host.js`
   (closure), `installation-preflight.js` (se composto), exemplos
   `examples/component-demo/` (pacote neutro + resumo consumidor do serviço).
5. **Testes integrais (critério 7 do despacho):** suíte nova
   `tests/external-components.test.js` (percurso completo + negativos acima),
   mais ajustes pontuais nas suítes existentes que agora cobrem 4 tipos
   (`joomla-manifest`, `joomla-discovery`, `admin-extensions-service`,
   `extension-discovery-service`, `sharepoint-installation`,
   `schema-migration`, `menu-path`, `dynamic-modules`…) — sempre dentro do
   arquivo correspondente, sem suíte espelho.
6. **Docs:** `CONTRATOS.md` (nova seção Component), `EXTENSOES.md`/`ESTADO.md`
   (migração desatualizada), `INSTALACAO.md` (fluxo guiado do administrador),
   `PADRAO-MODULOS.md` (critérios de entrada 4 tipos) — atualizar apenas o que
   o código novo torna verdadeiro.

Arquivos intocáveis por esta frente: `docs/PLANO-R-21.md`, `opencode.json`,
`theme/*` (preexistentes), `../../TD/**`, `../../SPMIDDLE/**` (contratos
externos; alteração de ports/schema SPMIDDLE, se exigida, é reportada ao
coordenador com o contrato preciso, não aplicada aqui).

## Remediação da revisão independente (15/12/2026)

Esta seção precede qualquer alteração funcional da rodada de correção. A
implementação deve fechar os achados confirmados B1–B5, A1–A5 e M4 pelo
caminho real do host; contagens agregadas das suítes existentes não são
critérios de aceite. A ordem abaixo respeita dependências entre persistência,
composição, runtime e interfaces:

1. **Centralizar as invariantes de Component e o guard de schema.**
   Alterar `src/libraries/minijoomla/application/admin-service.js`,
   `application/admin-extensions-service.js`,
   `application/joomla-extension-installer.js`,
   `application/service-registry.js` e
   `infrastructure/spmiddle-repositories.js`. Toda operação de Component
   (create/update, inclusive `paramsJson` e `manifestJson`, upgrade, rollback,
   enable/disable e delete) deve validar a linha Component própria, preservar
   o ETag submetido, identidade/elemento/serviços/versões/colisões e bloquear
   dependentes ativos incompatíveis antes de qualquer escrita. A política não
   usa `moduleInstances` para Component e mantém inalterados os guards de
   Module/Plugin. Linha Component existente também exige prova de schema mesmo
   quando `type` não está no patch; `mapWrite` sozinho não é prova do tenant.
   Para troca de revisão, revalidar após escrita com o recibo da própria
   operação, tratar MERGE 204/readback e resultado incerto sem replay nem
   reversão com ETag de terceiro. Regressões: `tests/external-components.test.js`
   e suítes de installer/admin/repositories devem provar api1→api2 bloqueado
   com consumidor ativo sem writes nem mudança de `enabled`, rollback
   incompatível igualmente bloqueado, troca compatível bem-sucedida e conflito
   ETag/204 incerto honesto.
2. **Compor registry, parâmetros, ports e lifecycle por superfície.**
   Alterar `src/libraries/minijoomla/index.js`,
   `modules/component-runtime.js`, `application/service-registry.js`,
   `composition/createMiniJoomlaSharePointApp.js`,
   `composition/createMiniJoomlaAdminApp.js`, `host-adapters/modern-script-editor/host.js`,
   `src/administrator/components/com_minijoomla/app.js` e
   `examples/component-demo/`. Cada aplicação pública/admin cria seu próprio
   registry e o recebe via composição com `services`, `ports`, `config`,
   parâmetros normalizados, route/query e link nos contexts de render/bind.
   O adapter do host fornece/aprova ports; views/UI não criam transporte
   SharePoint. Provider recebe params/defaults tipados do seu próprio registro;
   export, id/api/instância devem validar, instância `undefined` é falha e
   `discard`/`stop` chamam o cleanup documentado uma vez. Invalidar gerações
   em alterações de params/revisão/habilitação, discard e stop; resultado
   in-flight obsoleto nunca é entregue como `ok`, e recurso tardio é descartado
   uma vez. IDs removidos e ausentes mantêm estados distintos e documentados;
   observadores de diagnóstico não propagam exceções. Testes no runtime real
   devem cobrir corrida de fábrica/import, conflito de providers em runtime,
   lifecycle e isolamento entre aplicações.
3. **Corrigir administração de parâmetros e operações e menu órfão.**
   Alterar `src/administrator/components/com_minijoomla/extension-pages.js`,
   `render-form.js`, `field-schemas.js`, `src/administrator/components/com_menus/src/Model/menu-item.js`
   e `application/menu-path.js`. Vincular o formulário pelo contrato real
   `data-admin-form`, ler campos reais e fornecer `fields` à leitura; gerar
   controles/defaults de todos os tipos suportados (`select`, checkbox,
   number, textarea/editor e JSON conforme definições), normalizar via
   `normalizeParamValues` e preservar params desconhecidos. Submit ausente ou
   vazio não apaga configuração; cancelamento, inválido e 412 preservam
   edição/ETag. Tipo/path do menu usa nomes consistentes; item órfão ou
   desabilitado continua editável preservando `path` e settings desconhecidos
   byte a byte; abrir/salvar sem alteração de tipo jamais converte em home.
   Regressões devem montar, bindar, submeter e reabrir os formulários reais de
   parâmetros e menu, cobrindo path distinto de view, ativo e órfão.
4. **Aplicar estilos e resolver colisões sem first-wins.**
   Alterar `src/libraries/minijoomla/index.js`,
   `application/joomla-manifest.js`, `application/joomla-discovery.js`,
   `application/extension-manifest.js`, `application/joomla-extension-installer.js`
   e pipeline do instalador, preservando styles em manifesto JSON/XML e em
   upgrade/rollback. Styles do Component são carregados e descartados com
   ownership por aplicação/revisão; URL usa origem aprovada sem escapar dela,
   e limpeza não remove CSS de Module/Template/outra aplicação. Colisões de
   `service id` são recusadas na validação administrativa antes de escrever;
   runtime em catálogo já corrompido expõe conflito/failed determinístico,
   independente da ordem, e disable de provider duplicado não apaga provider
   ativo. Regressões DOM verificam navegação, disable, stop, revisão e erro de
   import; testes de permutação e enable cobrem providers duplicados e
   consumidores.
5. **Implementar migração de Type com gate operacional estrito.**
   Alterar `scripts/deploy-sharepoint.mjs` e testes de deploy com ports/fakes.
   Prévia é somente leitura; mudança de Choices exige flag de confirmação
   explícita específica `--confirm-component-type`, preserva opções existentes
   e não executa tenant nesta tarefa. Após alteração, `probeExtensionTypeColumn`
   com readback estrito precisa confirmar antes de qualquer upload/publicação
   de páginas/snippets. Instalação nova e tenant legado têm gates testados no
   fluxo/CLI real; provisionamento genérico não muda Choices de Component
   silenciosamente. O gate ModuleLayout e o funcionamento de Module/Plugin,
   painel e módulos existentes não podem regredir.
6. **Validar preparo/publicação de pacote neutro e ajustar documentação factual.**
   Alterar `scripts/prepare-xml-component-package.js`,
   `scripts/publish-xml-module-package.mjs`, `examples/component-demo/`,
   `docs/CONTRATO-COMPONENTES-EXTERNOS.md`, `docs/INSTALACAO.md` e guias do
   autor/admin, sem afirmar capacidade não entregue. Corrigir o comando para
   usar source-root no layout exigido e executar preparador/publisher reais
   contra `tmp/step2/camap-source` com exemplo e dependências aprovadas, sem
   download. Os testes devem exercer essa entrada real e o fluxo de host, não
   assertions de texto-fonte.
7. **Fechar isolamento de falha no shell e executar gates por responsabilidade.**
   Alterar `src/libraries/minijoomla/index.js` para chamar cleanup de
   componente uma única vez, isolar cleanup/callback diagnóstico que lança,
   tratar bind inválido/async de forma segura e manter mensagens públicas
   genéricas. Testes em `createApplication`/DOM provam navegação subsequente e
   `stop()` sem rejeição. Agrupar regressões reais em
   `tests/external-components.test.js`, suítes de Atum/forms, installer,
   repository/discovery, deploy/preparador e stylesheet DOM; executar primeiro
   as focadas e ao final `npm run check`, `npm test`,
   `npm run test:exemplos-spfx`, `npm run release:check` e `git diff --check`.
   Logs finais ficam em `tmp/componentes-correcao/`.

**Aceite da remediação:** todos B1–B5, A1–A5 e M4 têm regressão funcional no
caminho real, inclusive erros, ETags, incerteza e lifecycle; pacote neutro
prova upload + escrita parcial com recibo usando ports fornecidas pelo host e
app pública/admin reais; migração Type não toca tenant e tem prévia/confirm/readback
provados por fake; checks finais passam. A revisão independente será feita
depois da entrega pelo coordenador/revisor, não é autoaprovada pelo executor.
Qualquer gate não implementado ou teste bloqueado deve constar como falha e
limite explícito, nunca substituído por contagem antiga.

### Remediação pós-correção — A1-XML (15/12/2026)

A revisão independente `tmp/componentes-revisao/REVISAO-POS-CORRECAO.md` e o
repro `tmp/componentes-revisao/repro-a1-final-pos.mjs` confirmaram que o
descriptor XML contém `styles`, mas `parseJoomlaManifest(...).manifestJson`
os perde; portanto o caminho discovery → verify → install → registro → runtime
aplica zero CSS para o perfil XML recomendado. Este gate é distinto do teste
JSON legado com `miniJoomla.styles` montado manualmente e precisa ser fechado
antes de declarar A1 completo.

Ordem de trabalho e arquivos previstos:

1. Preservar os estilos declarados na representação persistida criada pelo
   parser XML em `src/libraries/minijoomla/application/joomla-manifest.js`,
   usando o envelope Component já consumido pelo runtime, sem alterar o
   formato dos envelopes Module, Plugin ou Template.
2. Confirmar no caminho de discovery/verify e no instalador (`application/
   joomla-discovery.js`, `application/joomla-extension-installer.js`,
   `application/extension-manifest.js`) que a validação continua comparando
   estilos aprovados e que upgrade/rollback preservam os estilos da própria
   revisão, sem confiar em URL fornecida fora da raiz aprovada.
3. Ajustar `src/libraries/minijoomla/modules/component-runtime.js` apenas se
   necessário para ler o envelope canônico; manter a origem aprovada,
   contenção/validação CSS, ownership da aplicação e limpeza existentes.
4. Acrescentar regressão funcional em `tests/external-components.test.js` ou
   suíte dedicada: descobrir e verificar pacote XML real, instalar e reler a
   linha persistida, montar `createApplication`, navegar/renderizar e conferir
   o `<link>` CSS; atualizar e reverter revisão, desabilitar e parar a app,
   provando remoção/reaplicação; rejeitar bytes de CSS modificados e URL que
   escape a raiz confiável. Não vale criar `manifestJson` ou inventário
   manualmente como substituto do parser/installer XML.
5. Executar repro independente `repro-a1-final-pos.mjs`, as suítes focadas de
   manifesto/descoberta/installer/runtime/componentes externos, `npm run check`
   e `git diff --check`; gravar logs em `tmp/componentes-correcao/`. Não fazer
   publicação/commit nem executar tenant. Não tocar nem reconstruir `theme/**`;
   a recuperação dos diretórios informados como ausentes é responsabilidade
   separada e a revisão independente continuará com o coordenador.

Critério de aceite: o envelope lido após instalação XML contém os mesmos
estilos server-relative que o descriptor validado; o runtime público usa esses
estilos somente na revisão aprovada e os remove ao navegar, desabilitar, parar
ou reverter, restaurando somente os da revisão ativa. Bytes adulterados ou
URLs fora da raiz confiável falham antes de aceitação; módulos, plugins,
templates, JSON legado e demais gates permanecem compatíveis. Se qualquer
passo ou teste falhar, A1-XML permanece aberto e o relatório final declara
explicitamente a limitação.
