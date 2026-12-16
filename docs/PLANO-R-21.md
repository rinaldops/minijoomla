# Plano R-21: padrão coeso de instância de módulo para todos os tipos

Situação: **proposto, aguardando aprovação final**. Escopo: auditoria e equalização do padrão de instância de
módulo em nativos, CAMAP-V3, exemplos-spfx e extensões instaladas, sem padronização visual e sem migração
automática de dados. Evidência de investigação: `tmp/roadmap/proposta-r21.md` (11/12/2026, leitura de código,
sem acesso a produção). Diretriz aprovada: princípio 6 e seção R-21 de `docs/ROADMAP-PARIDADE-JOOMLA.md`;
diretriz de contribuição em `docs/DESENVOLVIMENTO.md`.

## 1. Objetivo

Provar, tipo a tipo, que o padrão coeso de instância já declarado universal chegou de ponta a ponta — seletor do
painel, aba **Avançado**, `showTitle`, save/leitura do `settingsJson`, render com e sem posicionamento — e fixar
o critério de entrada para novos módulos, com correções onde a lacuna for encontrada (manifesto, pacote ou
núcleo, sem restrição de local). Investigação para `menu`/`breadcrumbs` satisfazerem o mesmo pedido do usuário
incluindo a aba Avançado, com alternativas documentadas e **decisão final do usuário** antes de qualquer
mudança destrutiva.

O R-21 **não cria contrato novo**: converte a universalidade declarada ("Posicionamento do módulo (0.20.0)" de
`docs/CONTRATOS.md` e "Capacidades integradas ao runtime publico" de `docs/EXTENSOES.md`) em cobertura provada
por tipo.

## 2. Escopo auditável (fatos verificados)

| Origem | Tipos | Observações |
| --- | --- | --- |
| Nativos instanciáveis | 15 (`BUILTIN_MODULE_TYPES`) | `articles-latest/category/news/featured`, `tags-similar/popular`, `articles-archive`, `custom-html`, `login`, `articles-categories`, `related-items`, `footer`, `articles`, `search`, `layout-row`; XMLs em `src/modules/mod_*/` regenerados a cada release; `layout-row` tem regras próprias (Linha de colunas, 0.21.0) respeitadas |
| Nativos embutidos do shell | 2 (`menu`, `breadcrumbs`) | Sem instância nem formulário; renderizados direto pelo `index.js` via `modules.render(...)` sem `resolveModuleEntries` — sem chrome, sem invólucro `mj-module-box`, sem aba Avançado (seção 5) |
| Template CAMAP-V3 | 9 (`xml-packages/mod_camap_v3_*`) | `feature_band`/`mission` declaram `marginTop` próprios — coexistência prevista no contrato (prefixo `module*` reservado) |
| exemplos-spfx | 15 (`mod_mj_*`) | Achados: `content_rollup` com `showTitle` homônimo (paramétrico com prefixo `param:`, sem conflito de DOM hoje); `enhanced_button` com `width`/`height`/`buttonAlignment` próprios do botão |
| Extensões registradas no tenant | a mapear | Podem estar em versões antigas dos pacotes |

Varredura feita: **nenhum** dos 33 XMLs do repositório declara nomes reservados (`module*`, `headerTag`,
`headerClass`).

## 3. Critérios de auditoria por tipo (a provar no fluxo real)

1. o tipo aparece no seletor do com_modules e a aba **Avançado** renderiza os nove campos padronizados com
   rótulos/limites atuais;
2. salvar persiste os avançados no `settingsJson` (número vazio → `null`, alinhamento padrão → vazio) e
   `showTitle` na coluna da instância, com ETag/readback e recusa de inválido como hoje;
3. reabrir devolve exatamente os valores salvos (round-trip);
4. render público: sem posicionamento ⇒ HTML idêntico ao anterior (contrato 0.20.0); preenchido ⇒ invólucro
   `mj-module-box` com a regra de soma documentada, inclusive em colunas da Linha de colunas quando aplicável;
5. o XML do módulo não redeclara nomes reservados;
6. valores legados inválidos no `settingsJson` não quebram a página.

## 4. Evidência e testes

- **Evidência obrigatória: tabela por tipo** (colunas: tipo, critérios 1–6 OK/lacuna, correção aplicada ou
  pendência), anexada ao apêndice deste plano por origem — nativos, exemplos-spfx, CAMAP-V3.
- Uma suíte por origem roda o fluxo completo por tipo: abrir formulário → preencher avançados → salvar →
  reler → render com/sem posicionamento. Hoje `tests/module-positioning.test.js` cobre o contrato genérico;
  a lacuna é a cobertura **por tipo**.
- Casos negativos: valor inválido recusado (`ValidationError`); XML com nome reservado recusado no registro;
  `settingsJson` legado com lixo nos avançados não quebra render.
- Coexistência de nomes: `marginTop` do feature_band e `showTitle` do content_rollup preservam valor próprio e
  padrão da instância de forma independente (teste explícito).
- Regressão: `module-positioning`, `layout-row-*`, `admin-module-form-view`, `admin-modules-view`,
  `modules-joomla`, `module-manifests` permanecem verdes; nenhuma asserção é afrouxada para "fazer passar".

## 5. menu/breadcrumbs — investigação dentro do plano

**Fato verificado:** os dois são módulos reais (`menuModule`/`breadcrumbsModule` com
`settings`/`settingsSchema`), mas são renderizados diretamente pelo `index.js`
(`modules.render('menu'|'breadcrumbs', …)`) a partir de contexto construído pelo shell, sem passar por
`resolveModuleEntries`/`renderPosition`; portanto não têm instância na lista, nem formulário do com_modules,
nem chrome/invólucro, nem aba Avançado.

O pedido do usuário ("todos os módulos, incluindo a aba Avançado") exige uma investigação dedicada dentro do
R-21, com as **alternativas** abaixo documentadas e apresentadas ao usuário — o plano **não escolhe** mudança
destrutiva:

| Alternativa | Como funciona | O que preserva | Custo/risco |
| --- | --- | --- | --- |
| A. Instância sintética no bootstrap | O site cria instâncias internas de `menu`/`breadcrumbs` como linhas normais da lista (seed) e o render passa pelo caminho comum (`resolveModuleEntries`+`renderPosition`) | O desenho atual das páginas híbridas precisa continuar idêntico quando as instâncias vêm sem posicionamento (HTML idêntico, contrato 0.20.0) | Maior: muda bootstrap/híbridos/instalação; seed de linhas em sites já instalados; teste amplo dos escopos header/footer |
| B. Contrato "shell" explícito | Mantém como hoje: o shell desenha e o documento declara que os dois não são instância — nunca recebem avançados; a exceção fica decidida e documentada, não silenciosa | Zero mudança de código/data | Não satisfaz a aba Avançado para eles; fica como exceção declarada ao pedido |
| C. Parâmetros de posicionamento no shell | O shell lê as *mesmas chaves* de uma fonte própria (ex.: configuração do template/site) e aplica `moduleBoxStyle` no menu/breadcrumbs | Sem lista/instância; reutiliza `moduleBoxStyle` | Configuração nova fora da lista de instância; regra de fonte a definir; parcialmente satisfaz |

A alternativa escolhida vira critério de aceite próprio e **requer confirmação do usuário** antes de qualquer
implementação (toda a investigação desta seção é leitura/relatório). Nenhuma das três é destrutiva para dados:
todas preservam o HTML atual quando não há valores preenchidos.

## 6. showTitle homônimo do content_rollup

`mod_mj_content_rollup` declara parâmetro próprio `showTitle` ("Mostrar título da seção") — mesmo vocábulo da
coluna de instância, com `name` de DOM distinto (`param:showTitle` vs `showTitle`), sem conflito comprovado
hoje. **Decisão do plano: sem renomeação e sem migração automática.** A auditoria acrescenta um teste de
coexistência (valor próprio preservado independentemente do `showTitle` da instância) e um relatório na tabela
do tipo; uma renomeação futura, se o usuário pedir, seria tratada pela frente do pacote exemplos-spfx (nova
versão do pacote, revisão de layout de campo e custo de migração avaliados lá) — fora deste plano.

## 7. Compatibilidade e preservação

- Nada migra por padrão: `settingsJson` legado legível, parâmetros desconhecidos preservados, instâncias com
  valores válidos continuam renderizando igual.
- Correção de lacuna segue os gates normais (contrato em `docs/CONTRATOS.md`, revisão independente, testes);
  onde tocar o núcleo, entra na release única do produto.
- Pacotes irmãos (exemplos-spfx, CAMAP-V3) recebem correções em versões próprias com seus gates; pacotes
  antigos instalados continuam funcionando, atualização manual por "Descobrir → Atualizar".
- Exceção ao padrão só por decisão explícita registrada; nunca aceita por omissão.

## 8. Fases (todas as auditorias por origem rodam em paralelo entre si)

| # | Frente | Conteúdo | Saída |
| --- | --- | --- | --- |
| 0 | Ponto inicial | Aprovação deste plano; suítes base verdes (rodada única serializada entre frentes); registro do estado | plano aprovado |
| 1 | Auditoria nativos | 15 tipos × critérios da seção 3; correções onde estiverem (catálogo/XML/núcleo) | tabela nativos + suíte por tipo |
| 2 | Auditoria exemplos-spfx | 15 tipos × critérios + achados da seção 6 | tabela spfx + suíte; correções → versão nova do pacote com revisão própria |
| 3 | Auditoria CAMAP-V3 | 9 tipos × critérios | tabela camap + suíte; correções → revisão de template |
| 4 | menu/breadcrumbs | Investigação da seção 5 em detalhe de implementação (sem código antes da escolha): protótipo local/fake da alternativa preferida do usuário + comparativo de HTML antes/depois | recomendação + pedido de decisão ao usuário |
| 5 | Critério de entrada | Checklist da seção 3 no fluxo de revisão de extensão/pacote (a diretriz já existe em `docs/DESENVOLVIMENTO.md`) | checklist aplicado a um pacote novo de prova |
| 6 | Tenant (leitura) | Mapear tipos registrados e amostra de instâncias legadas — leitura | relatório de exceções/versões antigas |
| 7 | Encerramento | Contratos/manuais se algo mudou; `docs/ROADMAP-PARIDADE-JOOMLA.md` marca situação/versão; commits por pathspec; push SSH | documentação em dia |

As frentes 1–6 são paralelizáveis entre si (origens/arquivos distintos), respeitadas as dependências internas
(4 produz recomendação antes de qualquer implementação para menu/breadcrumbs; 6 é leitura e pode rodar cedo).
Fases não impõem fila entre R-21 e R-01/R-03/R-06; a serialização obrigatória é apenas a já existente: uma
suíte completa por vez e publicação/aceite serializados (seção 5 do roadmap).

## 9. Coordenação com outras frentes

- **Arquivos compartilhados com R-01** (`module-catalog.js`, `extension-pages.js`, `admin-service.js`,
  `field-schemas.js` e suítes correlatas): integração coordenada quando ambas as frentes tiverem diff; nenhuma
  frente bloqueia o início da outra.
- **R-03/R-06:** sem sobreposição de arquivos; paralelismo integral.
- **Pacotes irmãos:** versões e publicações próprias; o coordenador serializa janelas de publicação entre
  pacotes.
- Nenhuma publicação de produção ocorre pelas frentes de auditoria; alteração de código vira release única do
  produto com rollback padrão.

## 10. Riscos

| Risco | Tratamento |
| --- | --- |
| Lacuna no núcleo descoberta em meio às auditorias | Correção com gates normais, registrada na tabela do tipo; release única coordenada com frentes que tocam os mesmos arquivos |
| menu/breadcrumbs: alternativa A criar seed de linhas em sites instalados | Investigação da fase 4 antecede qualquer implementação; decisão do usuário obrigatória; protótipo local/fake compara HTML antes/depois |
| Exceção sobrar silenciosa (qualquer origem) | Tabela por tipo + exceção só por decisão explícita do usuário |
| Divergência entre catálogo e pacote legado instalado no tenant | Fase 6 mapeia por leitura; atualização manual sugerida, não forçada |
| Pacotes irmãos mudarem na mesma janela | Versões independentes; coordenador serializa publicações |
| Escopo inflar para padronização visual | Fora do escopo (decisão já registrada) |

## 11. Rollback

- Correções de auditoria são, por natureza, aditivas (teste + correção pontual). O rollback é o padrão de
  release única imutável do produto: voltar `Default.aspx`/`Administrator.aspx` e páginas híbridas para a
  release anterior, sem dado a desfazer (nada migra).
- Correções em pacotes irmãos seguem o rollback do próprio pacote (versão imutável anterior), independente do
  núcleo.
- Se a alternativa escolhida para menu/breadcrumbs envolver bootstrap/instalação, o plano de implementação
  dela (pós-decisão) trará o rollback específico; nada disso é implementado por este plano.

## 12. Fora do escopo

Padronizar CSS/aparência dos módulos; ACL por módulo; novos parâmetros padronizados (entram pelo contrato com
plano próprio); renomeação com migração do `showTitle` do content_rollup (seção 6); implementação de qualquer
alternativa de menu/breadcrumbs antes da decisão do usuário.

## 13. O que este plano pede ao usuário

1. Aprovar a direção: auditoria por tipo das três origens em paralelo + critério de entrada, correção onde a
   lacuna estiver, evidência em tabela por tipo;
2. Escolher a alternativa para menu/breadcrumbs (A/B/C da seção 5) — ou pedir mais investigação antes de
   escolher;
3. Confirmar o tratamento do `showTitle` homônimo (sem renomeação/migração nesta frente, apenas teste de
   coexistência e registro).

---
*Referências: `docs/ROADMAP-PARIDADE-JOOMLA.md` (princípio 6, seção R-21), `docs/DESENVOLVIMENTO.md` (diretriz
de contribuição), `docs/CONTRATOS.md` ("Posicionamento do módulo (0.20.0)"), `docs/EXTENSOES.md`
("Capacidades integradas ao runtime publico"), `tmp/roadmap/proposta-r21.md` (investigação), inventários de
código citados na seção 2.*
