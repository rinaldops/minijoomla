# Plano — contexto bind e capacidades de dados para componentes externos

Data: 16/12/2026. Demanda: mensagens TD `msg_b4abac5f8b16` e
`msg_cf5885b4df88`, após integração real com contrato local de componentes.

## Objetivo e limites

Disponibilizar ao `bind` de módulos os mesmos serviços e gerador de links que
o host fornece ao `render`, incluindo escopos full/header/footer, sem cache
global entre instâncias ou aplicações. Especificar e comprovar exclusão por
port de lista com ETag específica e identidade fornecida por backend confiável.
Sem ACL própria, alteração do código TD, publicação ou acesso a tenant.

## Etapas e aceite

1. Reproduzir o defeito usando `createApplication`, um componente provedor e
   duas instâncias de módulo em duas aplicações; usar também o teste TD existente
   como evidência, sem editá-lo. Mapear render/bind/cleanup nos três escopos.
2. Alterar o host para fornecer `services` e `link` no contexto de cada `bind`,
   preservando objetos e parâmetros. Conforme a revisão de 16/12, o host
   chama o bind e a limpeza por chave de módulo em cada renderização.
   O módulo gerencia o cancelamento das operações de cada instância.
   Testar navegação concorrente, desativação, falhas de serviço e isolamento.
3. Inventariar capacidades já expostas por SPMIDDLE e `ports` do host, incluindo
   assinatura real, ETags, erros, disponibilidade, identidade e permissões.
   Documentar claramente diferenças entre capacidades existentes e injetáveis.
4. Projetar contrato mínimo de delete de lista com ETag específica, recusa de
   curinga e escrita incerta sem repetição automática. Definir readback como
   operação separada e tratamento explícito de 404/412. Serviços TD recebem
   a capacidade autorizada pela composição; manifesto não confere autorização.
5. Projetar port de identidade derivada do backend/host, com dados mínimos,
   indisponibilidade/falha explícita e autorização de moderação no backend.
   Não inferir proprietário a partir de parâmetros editáveis; caso backend não
   forneça capacidade verificável, manter operação indisponível honestamente.
6. Implementar apenas adaptações genéricas compatíveis e testes reais de host,
   Atum e ports simuladas, com registros de ETag obsoleta, erro e ausência.
   Encaminhar requisitos que realmente exijam mudança no SPMIDDLE ao coordenador.
7. Executar suítes focadas, regressões necessárias, sintaxe e diff-check;
   por alterar contrato público, executar suíte completa e revisão independente.
   Atualizar contrato e exemplo neutro sem prometer teste em tenant.
8. Informar TD das assinaturas efetivas, critérios/resultado e alterações de
   contrato antes de liberar uso; não reservar versão ou publicar remotamente.

Critério final: contexto real `render`/`bind` consistente nos três escopos,
sem compartilhamento indevido; delete e identidade comprovados ou limitação
específica comunicada, nunca substituição silenciosa. Teste apenas unitário de
helper não substitui a composição pública real.

## Registro de execução desta rodada

- `src/libraries/minijoomla/index.js`: módulo recebe em `bind` a mesma
  referência `services` e o mesmo `routeLink` que recebeu em `render`.
  Regressão usa `createApplication` real com instâncias em `topbar`, `sidebar`
  e `footer`, duas aplicações concorrentes, componente/serviço, navegação e
  cleanup por aplicação.
- `host-adapters/modern-script-editor/host.js`: `createHostComponentPorts`
  preserva delete como capacidade opcional; a port wrapper exige ETag forte
  exata, encaminha `signal`, não repete escrita e converte resposta incerta em
  `write-uncertain`. Identidade MSE só expõe `id` numérico próprio validado da
  resposta `currentuser`; ausência/falha de leitura deixa a port ausente.
- A aplicação pública e o Atum recebem a port composta no runtime real. Testes
  exercitam serviço de exemplo via `createApplication`, bind real do formulário
  Atum, recibo de upload/gravação parcial, identidade mínima e capacidade de
  delete disponível; sem delete, o exemplo declara `unavailable`.
- `docs/CONTRATO-COMPONENTES-EXTERNOS.md` e o exemplo definem ETag, conflito,
  incerteza/readback separado, identidade e ausência explícita. Acesso à lista,
  allowlist, identidade e autorização continuam no adapter/backend aprovado;
  o wrapper não as cria nem prova ACL. SPMIDDLE tem primitivo condicional
  existente, mas ele não é automaticamente conectado ao adapter; o repositório
  SPMIDDLE não foi alterado.
- Nenhum arquivo TD/SPMIDDLE foi editado, nenhuma alteração remota ou publicação
  foi feita. Modelo usado: `gpt-6-luna`.
- Validação focada (`external-components` e `host-multi-root`) e
  `npm run check` passaram; `git diff --check` também passou. O grupo
  `standalone-examples.test.js` passou dentro da suíte completa.
- `npm test` concluiu com **198 pass, 0 skip, 1 fail**: apenas
  `runner.test.js` falhou porque o filho standalone atingiu o timeout fixo de
  1.200 s (`ETIMEDOUT`). O log integral está em
  `tmp/componentes-correcao/td-bind-ports-npm-test.log`.
- A repetição isolada de `runner.test.js`, mantendo a cobertura e o limite
  padrão, reproduziu `ETIMEDOUT` em 1.200.057 ms; log em
  `tmp/componentes-correcao/td-bind-ports-runner-isolated.log`. O último
  checkpoint concluído foi `installed-template-positions.test.js`; a próxima
  suíte declarada sem checkpoint de conclusão é `deploy-pages-scope.test.js`.
  Como o runner não emite checkpoint de início por suíte, a etapa exata do
  timeout permanece inconclusiva. No log anterior
  `tmp/componentes-correcao/a1-xml-npm-test-after-dependency-fix.log`, o filho
  concluiu em 676.253 ms, incluindo `deploy-pages-scope.test.js` em 174.385 ms;
  os checkpoints de contributor desta execução demoraram até 284.835 ms
  contra 160.334 ms no anterior. Nenhuma alteração foi feita no runner; a
  falha e a limitação de diagnóstico foram reportadas separadamente.

## Nova demanda — composição explícita de adapters no bootstrap instalado

### Objetivo e limites

Ligar a interface genérica de ports já aceita pelo runtime dos componentes ao
bootstrap instalado do Modern Script Editor, nas superfícies pública e Atum.
O ponto de extensão deve ser código/fábrica confiável injetada explicitamente
em runtime; `installation.json`, `host-config` e ManifestJson permanecem dados
serializáveis e não podem conceder funções, fontes ou permissões. Sem provedor,
os adapters `lists`, `files` e `rest` continuam ausentes; `identity` só é
fornecida quando a leitura de usuário do SharePoint entrega um ID numérico
válido. Não adicionar nomes, endpoints ou políticas específicas de TD ao
núcleo; não editar SPMIDDLE/TD, não implantar nem acessar tenant.

### Ordem de implementação

1. **Fixar a fronteira genérica.** Reutilizar os contratos documentados em
   `docs/CONTRATO-COMPONENTES-EXTERNOS.md` §5 e o validador de
   `host-adapters/modern-script-editor/host.js`; definir uma única fábrica
   confiável de ports, sem aceitar funções serializadas, URLs de módulos
   vindas de registros ou campos fornecidos por componentes. A fábrica recebe
   somente contexto mínimo e imutável (`surface`, `webUrl`, `libraryPath` e
   configuração explícita de ports); valida objeto, chaves conhecidas e
   métodos exigidos por `lists/files/rest/identity`.
2. **Conectar os dois mounts reais.** `host.js` chama a fábrica uma vez por
   montagem de `mountSite` e `mountAdmin`, preserva o hook legado
   `CONFIG.componentPorts`, injeta a composição resultante em
   `mountMiniJoomlaSite` → `createMiniJoomlaSiteApplication` →
   `createMiniJoomlaSharePointApp` → `createApplication` e em
   `createMiniJoomlaAdminApp` → `createAdminApplication`. Cada aplicação
   mantém registry próprio; não introduzir singleton nem compartilhar estado
   mutável implicitamente entre raízes/superfícies.
3. **Falha segura e disponibilidade explícita.** Provedor ausente não inventa
   transporte nem fallback; chave desconhecida, factory malformada ou
   rejeição/lançamento não deve vazar detalhe nem derrubar shell/navegação.
   Emitir diagnóstico público genérico, manter somente capacidades
   independentes ainda válidas (em especial identity validada do host) e
   deixar os serviços sem a capacidade ausente em estado explícito.
4. **Provar no pacote de instalação real.** Estender
   `scripts/test-generic-installation-host.js` /
   `tests/generic-installation-host.test.js` para montar a release copiada,
   com adapters simulados de `lists`, `files`, `rest` e `identity`. Verificar
   chamadas no site e Atum, contexto por superfície, identidade mínima,
   isolamento de duas montagens, ausência de cada port, chaves/métodos
   inválidos e falhas síncronas/assíncronas, sem rede fora da fixture nem
   mutação de tenant. Estender `scripts/stage-generic-installation.js` e
   `tests/generic-installation-package.test.js` para incluir/verificar cada
   módulo de host que a release passe a importar e seus hashes.
5. **Documentar consumo e não-promessas.** Atualizar §5 de
   `docs/CONTRATO-COMPONENTES-EXTERNOS.md` e o guia
   `docs/INSTALACAO.md` com a forma confiável de registrar a factory, sua
   configuração serializável permitida, ausência por padrão e limites de
   autorização/backend. Não declarar que a identidade prova ACL ou que
   SPMIDDLE fornece capacidades não conectadas.
6. **Validar e gerar candidato somente local.** Executar as suítes focadas
   `generic-installation-host`, `generic-installation-package`,
   `generic-installation-host-assertions` e, se diretamente afetada,
   `external-components`; executar `npm run check` e `git diff --check`. Não
   executar `npm test` completo, benchmarks ou deploy. Gerar um candidato novo
   pela entrada oficial `scripts/stage-installation-zip.js` em `dist/` com
   versão/output exclusivos; calcular e registrar caminho, SHA256 e evidências
   do manifesto, sem publicação.

### Critérios de aceite

- O pacote copiado oficial contém o bootstrap/factory exatos que os snippets
  público e administrativo carregam; o teste percorre o mount real de ambas
  as superfícies e mostra que `ctx.ports` recebe as quatro interfaces
  simuladas aprovadas.
- Factory é chamada por montagem com contexto explícito; ports inválidas ou
  falhas não chegam ao runtime; ausência não cria adapter; identidade é
  somente `{id}` validado. Serviços/estado não atravessam aplicações.
- Manifesto/hashes do candidato local correspondem aos bytes do pacote;
  limites (sem suite completa, tenant, publicação e SPMIDDLE/TD) são relatados.
