# Handover: padronização dos nomes dos módulos do MiniJoomla (alvo 0.25.0)

Situação em **13/12/2026**: frente **suspensa por ordem do usuário** e transferida para outra equipe. Este documento
é o ponto de partida; o plano aprovado é [`PLANO-PADRONIZACAO-NOMES.md`](PLANO-PADRONIZACAO-NOMES.md).

## 1. Objetivo e decisões já tomadas

Consolidar o MiniJoomla como **produto único**:
- todo módulo com identificador `mod_*`;
- título em português, sem marca de origem nem "(teste SPFX)";
- código em `src/modules/mod_*` (estrutura do Joomla).

O usuário aprovou o plano em 13/12/2026 (seção 8 do plano):

| # | Decisão |
| --- | --- |
| 1 | Tabela de nomes e títulos das seções 3.1 a 3.3 **aprovada como está** |
| 2 | Chaves dos **17 nativos** também migram (`articles-latest` → `mod_articles_latest` etc.) |
| 3 | Consolidar módulos parecidos (notícias, links, banners) **depois**, como frente própria e com proposta ao usuário |
| 4 | No site: tirar "(teste SPFX)" de 18 títulos e traduzir 4 títulos em inglês; as instâncias de ensaio 36 a 39 e 41 **ficam** |
| 5 | **Classes CSS e `data-mj-module`** dos módulos ficam como estão nesta etapa (o template CAMAP-V3 posiciona por elas) |
| 6 | **Páginas híbridas aposentadas:** o usuário removeu `NossoTime.aspx` e `SPFX.aspx`; retirar o código dos escopos `header`/`footer` (seção 7A) |

## 2. Estado do código

| Onde | O quê |
| --- | --- |
| `main` do MiniJoomla | `d32bd64` (plano aprovado). Código igual ao da **0.24.1, que está no ar** (`7dec3ca`) |
| Branch `feat/padronizacao-nomes` | worktree `C:/PROJETOS/VSTO/web-devs/MINIJOOMLA-worktree02`, enviada ao GitHub. Commit provisório **`d4d517d`** com a F1a completa (suíte 180/180) |
| Alteração **não registrada** na worktree | `src/libraries/minijoomla/index.js:495`: volta `position === 'menu' \|\| position === 'mod_menu'` para `position === 'menu'`. É exatamente a correção da revisão (ver 3.2), mas foi gravada fora do processo, provavelmente pelo revisor, e **não foi testada** |
| Ordens, relatórios e verificador | `MINIJOOMLA-worktree02/tmp/nomes/` (fora do Git): `f1a.md`, `f1a-cont.md`, `f1a-testes.md`, `f1a-relatorio.md`, `revisao-f1a.md`, `revisao-f1a-relatorio.md`, `checar-encoding.mjs` |

### 2.1 O que a F1a já faz (commit `d4d517d`)

- **Tabela de correspondência:** `src/libraries/minijoomla/application/module-keys.js` com `LEGACY_MODULE_KEYS` (17
  pares), `canonicalModuleKey()` (idempotente; o que não for chave antiga passa intacto) e `isLegacyModuleKey()`.
- **Chaves canônicas no núcleo:**
  - `register(...)` em `index.js`;
  - `BUILTIN_MODULE_TYPES` e `NATIVE_MODULE_PACKAGES` (`module-catalog.js`);
  - `BUILTIN_MODULE_KEYS` (`extension-input.js`);
  - `SHELL_MODULE_KEYS` e `LAYOUT_ROW_KEY`.
- **Correspondência aplicada em todas as entradas de dados:**
  - instâncias (`resolveModuleEntries`);
  - painel (aceita a antiga e grava a canônica; só regrava `ExtensionKey` quando a chave muda);
  - layouts do R-01 (`module:<antiga>` resolve como a canônica; o catálogo do manifesto é **preservado como
    gravado**);
  - `{loadmodule <antiga>}`;
  - dados de exemplo (`src/plugins/sampledata/blog/data.js` grava canônicas).
- **Títulos novos:** `mod_related_items` → "Artigos — Relacionados"; `mod_footer` → "Rodapé — Direitos autorais".
- **Compatibilidade preservada:**
  - extensão gravada com chave antiga e `enabled:false` ainda desliga o nativo;
  - o legado `articles-featured` instalado mantém a posse da chave;
  - descoberta XML e manifesto declarativo recusam a chave **antiga e a canônica** de nativo.
- **Testes:**
  - novo `tests/module-keys.test.js`;
  - as asserções que conferiam a chave antiga passaram para a canônica;
  - **as fixtures de entrada com chave antiga foram mantidas de propósito**: são elas que provam a correspondência.

**Defeitos reais encontrados e corrigidos durante a F1a** (todos com teste):
1. catálogo de layouts reescrito na leitura;
2. `articles-featured` nativo registrado pela chave antiga;
3. posse de chave antiga generalizada para qualquer extensão;
4. extensão desabilitada que deixava de desligar o nativo;
5. reservas sem as chaves antigas;
6. `ExtensionKey` regravado em todo MERGE;
7. alvo de view indexado como `module:undefined`;
8. `resolveLayoutRenderer` sem canonizar.

## 3. Próximos passos imediatos

### 3.1 Fechar a F1a

1. Validar a alteração não registrada de `index.js:495` (ou refazê-la).
2. Acrescentar a regressão sugerida pela revisão: um template com `headerPositions: ['menu']` desenha o menu na
   posição `menu`, e `mod_menu` **não** é tratado como posição.
3. Rodar `node tmp/nomes/checar-encoding.mjs` (precisa dar `ok - codificação limpa`).
4. Rodar a suíte completa (`npm test`).
5. Nova revisão independente: segunda rodada sobre o achado único.
6. Commit final, por pathspec, e fast-forward do `main`. **Avisar o hash ao Time GPT** (seção 6).

### 3.2 Achado da revisão que reprovou a F1a

`src/libraries/minijoomla/index.js:495`, no fallback de cabeçalho para templates sem `supportsHeader`: o código passou
a tratar `mod_menu` como **posição**. Posições não mudam de nome: `menu`, `search`, `footer`, `breadcrumbs` e
`articles` são também nomes de posição e de rota, e só a **chave de tipo de módulo** muda.

## 4. Fases seguintes do plano (ainda não iniciadas)

| Fase | Conteúdo | Notas para quem implementar |
| --- | --- | --- |
| **F1b** | Catálogo de módulos gerado dos XML de `src/modules`; importação **sob demanda** (`import()` só quando há instância na página); CSS de módulo nativo pelo mecanismo de `moduleStyles`, com URLs da própria versão do núcleo | Reaproveitar `createExtensionLoader`/`ensureModuleRegistered` (`modules/dynamic-modules.js`). O Mermaid tem 5,3 MB: **nunca** carregar sem instância |
| **F2** | Mover os 24 módulos para `src/modules/mod_<novo>/` e `src/media/mod_<novo>/`, renomeando conforme as seções 3.2 e 3.3 do plano. Um commit por família | **SPFX:** hoje em `MINIJOOMLA/extensions/exemplos-spfx/modules/mod_mj_*/` (`module.js`, XML, `media/`). Cada `module.js` declara `name: 'mod_mj_…'`: troque só esse `name`. **CAMAP:** hoje no repositório web-devs, em `CAMAP-V3/minijoomla-template/xml-packages/mod_camap_v3_*/`. Mantenha classes CSS e `data-mj-module` (decisão 5). Acrescente as chaves de CAMAP e SPFX à tabela de correspondência (`camap-v3-hero` → `mod_banner_hero`, `mod_mj_hero` → `mod_articles_showcase` etc.) |
| **F3** | Retirar `extensions/exemplos-spfx`, `CAMAP-V3/minijoomla-template/xml-packages` e o legado `extensions/camap-v3-*`. Retirar os escopos `header`/`footer`: núcleo, `supportsHeader`/`headerPositions`/`supportsFooter`/`footerPositions` dos templates (Cassiopeia, Corporativo, Criativo e CAMAP-V3), `scripts/update-hybrid-pages.mjs` e o `data-minijoomla-scope` do adaptador MSE | Antes, confirmar no site que **nenhuma página** tem MSE com `data-minijoomla-scope`. Em 13/12 só existiam `Default.aspx` e `Administrator.aspx`, ambas sem escopo |
| **F4** | Publicar a **0.25.0** sem mexer nos dados. As 11 rotas têm de ficar iguais à referência | Ver seção 5 (opções de ativação obrigatórias) |
| **F5** | Migração de dados no site: trocar as chaves das instâncias por ETag e com releitura; depois retirar os registros de extensão e as **9 raízes** (8 CAMAP + 1 SPFX) do `extensions-host.json`; limpar os títulos (decisão 4) | Ter o **script reverso pronto e testado** antes. Remover raízes ou registros exige a autorização já dada no plano; não amplie |
| **F6** | Documentação: `EXTENSOES.md`, `MODULOS-EXEMPLOS-SPFX.md` (vira o catálogo único), `CAMAP-V3/AGENTS.md` e `ALINHAMENTO-EQUIPES.md` | — |

## 5. Operação no site (produção; não há ambiente de teste)

**Destino:** site `/teams/camap-agp`. Contém dados reais e de pessoas: **nunca** copie nomes ou conteúdos para docs ou
mensagens.

**Navegador:** ferramenta FIORI-AUTO.
- Executável: `C:/PROJETOS/VSTO/app-devs/FIORI-AUTO/fiori-agent/FioriAgent.exe`.
- Linha de execução: `--port 47533 --debug-port 9433 --user-data-dir C:\PROJETOS\VSTO\web-devs\CAMAP-V3\tmp\fiori-coordenador-claude --visible`.
- Inicie **sem** `HTTP_PROXY`/`HTTPS_PROXY` e com `NO_PROXY=127.0.0.1,localhost`.
- Abra a sessão com o RPC `browser.open`.
- Registro: `CAMAP-V3/tmp/fiori-coordenador-claude.registro.md`.
- Ele cai a cada queda de energia; religue e anote a nova sessão.

**Regras de navegação e aceite:**
- nunca usar `setViewport` nem CDP avulso;
- nunca interagir com página de login;
- nunca ler ou reenviar capturas de tela do site (DLP): o aceite é pelo DOM;
- alvo visual único: 1920×1080.

**Publicação do núcleo:** sempre do PowerShell, sem proxy. Site e painel vão sempre na mesma versão.
```
node scripts/deploy-sharepoint.mjs --version X --web /teams/camap-agp --session <sessão> --rpc 47533 \
  --public-page Default.aspx --mse-layout FullBleed --prepare-only
# mesmas opções, com --activate-existing no lugar de --prepare-only
```
- **Sem `--public-page Default.aspx`:** o script procura `MiniJoomla.aspx` e para.
- **Sem `--mse-layout FullBleed`:** o site encolhe para 1204 px (aconteceu na 0.24.0 e foi corrigido republicando).
- **Falhas transitórias de leitura** (406, "hash divergente"): espere ~45 s e repita. Elas falham antes de gravar
  páginas.
- **`update-hybrid-pages`:** não é mais usado.
- **Rollback:** `--activate-existing --version <anterior>` com as mesmas opções. Os canvas anteriores ficam em
  `tmp/deploy/<versão>/rollback-*.aspx.html`.

**Aceite pelas 11 rotas do menu** (scripts em `MINIJOOMLA/tmp/linha-colunas/`, fora do Git):
- `node tmp/linha-colunas/assinatura.mjs <sessão> <rótulo>` grava `assinatura-<rótulo>.json`, com posições e
  retângulos por rota;
- compare com a referência (`assinatura-pos-0241.json`, da 0.24.1) por `JSON.stringify(positions)` de cada rota;
- diferença só no rodapé, de +32 px por item de menu de primeiro nível novo, vem de mudança de conteúdo, não de versão;
- para outra tarefa de leitura rápida: `tmp/linha-colunas/aceite-leve-024.mjs <sessão> 47533 Default.aspx`.

## 6. Coordenação com a outra equipe (Time GPT)

- **Projetos no Orca:** "Time-Claude" (esta frente; run `run_7c103ca724be`) e "Time GPT" (run `run_e1ed1c47a61b`).
  A worktree deles é `MINIJOOMLA-worktree01`, branch `r01-layouts`: **não tocar**.
- **Frentes deles:**
  - **R-03** (histórico de versões dos artigos): implementado e revisado, suíte completa interrompida pela suspensão;
  - **R-06** (registro de visitas): parcial, desativado em produção.

  Eles também estão suspensos.
- **Protocolo combinado:**
  - avisar **antes** de cada commit no `main` (com hash e base) e antes de qualquer escrita no site (reserva de
    janela; aviso de término);
  - **uma suíte completa por vez**, entre as duas equipes;
  - a release do R-03 vai integrar o hash da 0.25.0 se esta sair antes;
  - o Time GPT não toca nos arquivos centrais desta frente (`index.js`, `registry.js`, `dynamic-modules.js`, escopos
    híbridos);
  - módulos novos deles já nascem `mod_*` em `src/modules`.
- **No checkout principal** (`MINIJOOMLA`) há arquivos não registrados **deles**: `docs/PLANO-R-03.md`, `PLANO-R-06.md`
  e `PLANO-R-21.md`. Há também `theme/` (originais em PHP trazidos pelo usuário). Commits sempre por pathspec, sem
  incluí-los.

## 7. Regras de trabalho que evitaram problemas

- **Codificação:** gravar arquivos só com ferramenta de edição ou Node (`writeFileSync(..., 'utf8')`, sem BOM).
  **Nunca** `Set-Content`/`Out-File`/`>` do PowerShell: um agente corrompeu acentos e pôs BOM em 24 arquivos por isso.
  Rode `tmp/nomes/checar-encoding.mjs` depois de cada lote.
- **Git:**
  - nunca `git stash` (pilha compartilhada entre worktrees);
  - commits por pathspec;
  - push sempre por SSH;
  - nunca ativar `extensions.worktreeConfig` no repositório web-devs;
  - worktrees saem com fim de linha CRLF em `examples/assets/demo-featured.svg`, `site-snippet.html` e
    `hybrid-canvas-sanitized.html`: é ruído, não commitar.
- **Testes:**
  - suíte completa com `npm test` (~12-20 min; 180 suítes na F1a);
  - teste isolado com `node -e "import('./tests/<arq>').then(m => m['<função>']())"`, com o nome da função em
    `tests/run-tests.js`;
  - teste novo vai registrado em `tests/run-tests.js` e `scripts/stage-contributor.js`.
- **Revisão independente obrigatória** antes de cada commit no `main`: reprovar só por defeito concreto, com arquivo,
  linha e sonda.
- **Quedas de energia frequentes:** faça commits provisórios na branch da frente (nunca no `main`) para não perder
  trabalho. Agentes em execução se perdem sem relatório.
- **Padrão de módulos:** `docs/PADRAO-MODULOS.md` e o verificador `scripts/padrao-modulos-check.mjs`. Todo módulo novo
  ou movido precisa passar na auditoria (`tests/padrao-modulos-*.test.js`).

## 8. Referências

- Plano aprovado: `docs/PLANO-PADRONIZACAO-NOMES.md`.
- Contratos: `docs/CONTRATOS.md` (menu e breadcrumbs como módulo, grupo Botões).
- Templates e temas: `docs/TEMPLATES.md`.
- Alinhamento entre equipes: `docs/ALINHAMENTO-EQUIPES.md`.
- Estado do site e lições de operação: `web-devs/CAMAP-V3/AGENTS.md`.
- Identidade visual (só para o esquema Petrobras do Cassiopeia): `web-devs/docs/IDENTIDADE-PETROBRAS.md`.
