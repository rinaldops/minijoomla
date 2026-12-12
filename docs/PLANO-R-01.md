# Plano R-01: sobreposição de layouts e layouts alternativos

Situação: **implementado e publicado na release 0.23.0; aceite funcional de layouts pendente**. Em 12/12/2026, as quatro páginas do site foram atualizadas e lidas de volta na mesma versão; a coluna `ModuleLayout` foi criada e confirmada como texto opcional. A suíte integrada anterior à correção final do transporte passou com 170 suítes aprovadas, 1 ignorada e 0 falhas; a correção final do deploy passou em nove execuções focadas. A home e o painel foram abertos após a publicação, com seletor Layout habilitado em uma instância de teste. Falta demonstrar os layouts no cenário isolado da seção 4 e concluir o aceite visual e das rotas. Escopo: núcleo e painel MiniJoomla; pacote de demonstração para teste, sem mudança visual automática no CAMAP-V3.

## Aditivo proposto — armazenamento seguro do layout de módulo

**Aprovado pelo usuário em 11/12/2026.** Substitui a persistência de `moduleLayout` dentro de `settingsJson` prevista na seção 2.3. A revisão demonstrou que módulos existentes podem usar esse nome como parâmetro próprio, inclusive sem declará-lo em schema; interpretá-lo ou removê-lo pode mudar o comportamento da extensão ou ocultar dados. Um marcador dentro do mesmo JSON não comprova origem, pois também pode existir em dados antigos.

- Acrescentar à lista `MiniJoomlaModuleInstances` a coluna **`ModuleLayout`**, texto opcional, sem índice nem valor padrão; mapear para `row.moduleLayout`. O runtime já preparado lê apenas esse campo para a escolha e entrega `settingsJson` integral ao módulo. Nenhum registro existente é migrado.
- Declarar a coluna no schema, verificar a versão efetiva adequada e integrar o mapeamento e painel. O seletor só será habilitado após confirmar que a coluna existe e é compatível. Quando ausente, a escolha permanece indisponível e nenhum POST/MERGE de item envia esse campo.
- Antes da publicação, inspeção somente leitura do nome interno, tipo e obrigatoriedade. Se ausente, provisionar pelo mecanismo existente e reler para confirmar tipo e propriedades; se já existir incompatível, interromper sem alterá-la. O provisionador atual verifica presença, mas não garante tipo, por isso o readback estrito é obrigatório. A operação é aditiva e pode falhar parcialmente; repetir somente após inspeção do estado. Não usar `--skip-provision` como substituto da criação necessária.
- Testar localmente criação e segunda execução idempotente, campo preexistente compatível/incompatível, concorrência e falha parcial, permissões negadas, leitura/escrita antes e depois da existência da coluna, instâncias antigas com `moduleLayout` em `settingsJson`, escolha por módulo, e pacote site-only. Testar regressão do fluxo de instalação e seus receipts.
- Rollback para 0.21.0: reativar as quatro páginas conforme seção 6. A coluna permanece na lista e seus valores não são apagados; a versão antiga não usa a escolha. Confirmar leitura e edição dos registros com a release anterior e registrar o efeito sobre receipts de instalação antes da publicação. Retirar a coluna exigiria decisão e operação separadas.

O provisionamento efetivo depende de permissões da sessão de publicação e da confirmação do estado real da lista. Nenhuma coluna foi criada em produção durante a elaboração deste aditivo.

## 1. Objetivo e justificativa

Permitir que um template registrado altere a apresentação de views e módulos sem alterar o núcleo e ofereça alternativas selecionáveis por item de menu ou instância de módulo. No Joomla, arquivos `html/` do template fazem overrides; aqui o template é um pacote JavaScript versionado e imutável no SharePoint. Usar suas funções já carregadas mantém a capacidade equivalente sem execução de PHP nem carregamento de caminhos arbitrários. O padrão existente permanece igual quando o template não declara layouts.

## 2. Desenho proposto

### 2.1 Declaração e catálogo

O entrypoint do template poderá exportar `layouts`, objeto de dados próprio com chaves de alvo e, para cada alvo, um mapa de nomes para funções síncronas. Exemplo ilustrativo:

```js
export const layouts = {
  'com_content.category': { default: renderCategoria, grade: renderGrade },
  'module:articles-latest': { default: renderUltimos, compacto: renderCompacto }
};
```

`default` substitui o desenho padrão para aquele alvo; outros nomes são alternativas. Nome: `^[a-z][a-z0-9-]{0,39}$`; alvo de view pertence à lista fechada da seção 2.2, e alvo de módulo é `module:` seguido da chave registrada do tipo. Máximo de 50 alvos e 50 layouts por alvo; rejeitar duplicatas no catálogo e propriedades herdadas/acessores. Funções só vêm do entrypoint do template já registrado e validado; dados de lista, nomes e URLs nunca são avaliados como código.

O painel precisa de um catálogo declarativo, sem executar funções para descobri-las. O manifesto do template declara `layouts` como lista `{ target, name, label }`, com os mesmos limites, nomes e alvos; rótulo texto de 1–100 caracteres, escapado na interface. Descoberta e revisão gravam esse catálogo no envelope de metadados de template já existente, preservando os outros campos. A revisão de template passa a aceitar mudanças aditivas ou remoções do catálogo, mantendo as salvaguardas de posições e parâmetros e o inventário/versionamento de arquivos. O commit da revisão atualiza catálogo e entrypoint juntos, com concorrência e rollback existentes. No carregamento, o núcleo cruza catálogo e funções: somente correspondências válidas são elegíveis; ausência ou inconsistência usa o desenho padrão e gera aviso genérico. A implementação deve confirmar e testar os limites do envelope de 64 KiB; nunca truncar dados.

### 2.2 Alvos e assinaturas

Views: `com_content.article`, `com_content.category`, `com_content.categories`, `com_content.featured`, `com_content.archive`, `com_tags.tag`, `com_tags.tags` e `com_finder.search`. Cada função recebe exatamente os mesmos argumentos posicionais que a função padrão correspondente recebe hoje, e retorna string HTML síncrona. O contrato documentará, por alvo, os nomes e formatos reais dos argumentos e as opções disponíveis; não transformará uma assinatura em outra. Preparação de conteúdo e plugins permanecem antes do desenho como hoje.

Módulos: qualquer tipo de instância nativo ou instalado no pipeline normal, com `render(context) => string` e o mesmo contexto e parâmetros do módulo original. O invólucro, título, posição, atribuição, CSS, `bind` e limpeza continuam pertencendo ao núcleo e ao módulo original; o layout alternativo deve preservar os marcadores DOM necessários a esse comportamento. Menu e breadcrumbs embutidos no shell não são instâncias: tratá-los como alvos `module:menu` e `module:breadcrumbs` apenas para override `default`, inclusive nos escopos híbridos. `layout-row` mantém a composição de posições e a proteção contra recursão; qualquer override dele deve preservar o contrato de células, ou será recusado como alvo nesta versão após teste de viabilidade antes da implementação.

Cards compartilhados não ganham alvo próprio nesta versão: uma view pode alterar seu desenho completo sem mudar implicitamente outras views. Extensões específicas continuam independentes; o template CAMAP-V3 não receberá lógica de extensões específicas.

### 2.3 Escolha e persistência

- Módulo: seletor **Layout** com “Padrão do template” e alternativas do tipo no catálogo do template ativo. `moduleLayout` no `settingsJson`; vazio ou ausente usa padrão. O núcleo retira essa chave dos parâmetros de extensão antes de chamar `render`, evitando colisão. Antes de adotar o nome, varrer XMLs e dados instalados por colisão; se houver, substituir por uma chave reservada sem destruir valores existentes.
- Item de menu: seletor **Layout** para tipos com view correspondente; persistência em `Path` canônico por `viewLayout=<nome>`, sem mudança de schema. A nova chave é distinta de `layout=list`, já usado pelo legado de categorias. Incluir round-trip para home, article, category, tag, tags, search e archive; links externos e caminhos personalizados permanecem intactos. O layout vem do item de menu correspondente, nunca de parâmetro arbitrário da URL de navegação. Quando não houver item correspondente, vale o padrão do template. O tratamento de itens duplicados segue a mesma resolução de item ativo já usada pelo site e deve ser coberto por teste.
- `articleList=blog|table` continua configurando a view de categoria. Uma alternativa recebe essa opção como a view padrão; é responsável por respeitá-la, salvo documentação explícita do próprio layout.
- O painel mostra o valor atual fora do catálogo sem descartá-lo; salvar valor novo exige que ele conste no catálogo do alvo. Valor órfão preservado pode ser removido escolhendo o padrão. Leituras malformadas não impedem a página de funcionar.

### 2.4 Resolução e falhas

Precedência por alvo: alternativa válida escolhida → `default` declarado pelo template → função original do núcleo/módulo. Valor ausente, inválido ou removido tenta `default` e depois original. Função que lança exceção ou retorna valor diferente de string é ignorada e o desenho original é usado uma vez; aviso sem dados de conteúdo. Em caso de erro no próprio desenho original, permanece o tratamento de falhas existente. Uma alternativa explicitamente escolhida que falha não chama outro código de template: volta diretamente ao original.

O resolvedor e a validação dos nomes/catálogos ficam em `src/libraries/minijoomla/` e são compartilhados por site e painel; o site nunca importa `src/administrator/`. O módulo de seleção é puro; importação e execução continuam nos pontos de runtime existentes.

### 2.5 Segurança e riscos

| Risco | Proteção e verificação |
| --- | --- |
| Texto ou URL hostil no HTML | Layouts são código confiável do pacote instalado e têm a mesma obrigação de escape/sanitização das views e módulos. Fornecer helpers existentes e testes com entradas hostis, incluindo atributos, URLs e HTML do editor. Não prometer que o núcleo consegue provar a segurança de qualquer função arbitrária. |
| Pacote em desacordo com catálogo | Cruzamento por alvo e nome no runtime, fallback e aviso; teste de revisão, rollback e readback de ambos. |
| Uma alternativa quebra `bind`, CSS ou composição | Testar comportamento e cleanup com módulo real, HTML inserido por conteúdo e Linha de colunas; manter pipeline original e bloquear suporte à linha se seu contrato não puder ser garantido. |
| Regressão de menus antigos | `viewLayout` separado de `layout=list`; teste de round-trip canônico, legado, custom e query inválida; comparação de rotas antes/depois. |
| Template trocado ou catálogo removido | Preservar escolha órfã no painel, usar fallback no site; nunca alterar automaticamente registros de conteúdo. |
| Dados corrompidos ou nomes maliciosos | Leitura tolerante, validação estrita na gravação, objetos de dados próprios, limites e fallback; nenhum código ou URL gerado a partir da escolha. |
| Rollback para 0.21.0 | Ver seção 6: remover temporariamente escolhas novas dos menus e preservar backup antes de ativar a versão antiga. |

## 3. Fases e verificações obrigatórias

1. **Ponto inicial:** concluir suítes do núcleo, exemplos e template, confirmar repositórios, destino, versões nas quatro páginas e sessão; registrar assinatura das rotas. Não iniciar implementação com pendência não entendida.
2. **Contrato comum:** normalização pura, limites, catálogos, precedência, fallback, serialização de `viewLayout`, compatibilidade do legado e verificações de colisão de `moduleLayout`. Testes unitários de dados válidos, corrompidos, propriedades herdadas e pacotes sem layouts.
3. **Runtime de template e site:** ligar catálogo e funções às oito views e aos módulos; preservar processamento de conteúdo, shell, escopos, CSS, bind e cleanup. Testar cada alvo, falhas, escolhas órfãs, Linha de colunas e pacote somente site.
4. **Painel e revisão:** descoberta, revisão atômica do catálogo com o entrypoint, formulário de menu e módulo, validação e preservação de órfãos. Testar revisão, conflito ETag, readback, rollback e pacotes antigos. Após fixado o contrato, distribuir arquivos exclusivos entre frentes; integrar alterações compartilhadas pelo coordenador.
5. **Revisão independente:** comparar legado antes/depois; testar segurança, escape, URLs, dados corrompidos, código do site sem painel, aderência entre documentação e implementação. Corrigir e reconferir achados.
6. **Integração:** executar uma única suíte completa do núcleo com frentes integradas, suítes de exemplos e template, `git diff --check`, testes de pacote e versão nova. Sem suítes completas concorrentes.
7. **Publicação e aceite:** preparar release imutável; confirmar inventário das páginas e rollback; ativar site e painel na mesma versão, atualizar páginas híbridas no lugar com dry-run e readback. Registrar assinatura das rotas antes/depois a 1920×1080. Publicação serializada no site `/teams/camap-agp`.
8. **Documentar e fechar:** atualizar contratos, extensões e manual, este plano, roadmap e estado CAMAP-V3; commits por pathspec em cada repositório e push após verificar URL efetiva SSH.

## 4. Aceite com dados reais

Na categoria `teste`, usar pacote de teste versionado e instâncias atribuídas só a essa categoria; não alterar conteúdo produtivo de outras rotas. Demonstrar uma sobreposição padrão de view, uma alternativa de categoria escolhida no item de menu e uma alternativa de módulo escolhida por instância. Medir DOM a 1920×1080, confirmar conteúdo, links, ordem, CSS e comportamento do módulo, e comparar as rotas não alteradas com a assinatura anterior. Verificar também fallback quando a escolha não existe, e funcionamento de menu/breadcrumbs nas páginas híbridas. Deixar as instâncias de teste identificadas para revisão do usuário. O aceite visual depende de inspeção de imagem; se a captura corporativa for bloqueada pelo DLP, registrar a limitação e entregar as medições ao usuário para conferência visual, sem contornar o bloqueio.

## 5. Documentação prevista

Atualizar `docs/CONTRATOS.md`, `docs/EXTENSOES.md`, `docs/TEMPLATES.md`, manual de uso de layouts, este plano, `docs/ROADMAP-PARIDADE-JOOMLA.md` e `CAMAP-V3/AGENTS.md`. Documentar assinaturas reais, limites, responsabilidade de escape, comportamento órfão, alternativas de categoria, compatibilidade, aceite e rollback. Não alterar README sem verificar a lista fixa do pacote e links.

## 6. Rollback

Antes da ativação, guardar os caminhos e `settingsJson` dos itens de teste em `tmp/`, sem credenciais nem dados pessoais. Para reverter à 0.21.0, primeiro retirar `viewLayout` dos caminhos de menu afetados pelo recurso e selecionar o padrão nas instâncias ou preservar seus valores para restauração; a 0.21.0 não reconhece o novo parâmetro canônico. Usar atualização suportada com controle de concorrência, sem MERGE direto. Reativar 0.21.0 em `Default.aspx` e `Administrator.aspx` e atualizar `NossoTime.aspx` e `SPFX.aspx` para a mesma versão, com dry-run/readback e validação das rotas. Se um template novo exigir o núcleo novo, reverter também sua revisão pelo procedimento próprio. A Linha de colunas continua suportada na 0.21.0.
