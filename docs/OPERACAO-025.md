# MiniJoomla 0.25.0 — publicação e migração

## Consolidação Git

As alterações acumuladas e o merge de `e8f2629` foram consolidados no commit
`f5c51ff` da branch `feat/padronizacao-nomes`, integrada por fast-forward ao
`main`. Esse commit contém as fontes da 0.25.0 publicadas e sua cobertura.
O pedido posterior de controle de versão autoriza os pushes SSH e a atualização
dos agregadores; os estados de Git pendente abaixo são históricos anteriores
a essa consolidação.

As alterações locais R06 do checkout principal foram preservadas antes do
merge em `tmp/main-before-merge-025`, com comparação byte a byte. Seus serviços
e testes estão incorporados no commit; os ajustes de host/registro foram
integrados à versão validada. Plano R-21, configuração OpenCode e temas PHP
permanecem locais e não integram o commit da 0.25.0.

## Encerramento da etapa — 15/12/2026

Fase: **manutenção**. Estado: **implementação, implantação e migração concluídas;
fechamento de controle de versão e paridade integral pendentes**.
Referência operacional: release imutável 0.25.0. Não usar o HEAD provisório
como referência dos bytes publicados.

O manifest all da preparação final e o da ativação são idênticos, e os bytes
locais dos 365 arquivos foram reconferidos por SHA-256 em ambos os stages.
SHA-256 do manifest: `e802b9ba7182c2e7cf3464cd5d3773bff0c7f5afe3c141e3892c5e455e4fac5a`.
O publisher verificou separadamente os 376 arquivos finais no servidor.

## Estado verificado

- `Default.aspx` e `Administrator.aspx` referenciam **0.25.0**.
- Preparação e ativação conferiram **376/376 arquivos por hash**; as versões
  anteriores não foram sobrescritas. Canvas de rollback em `tmp/deploy/0.25.0/`.
- Instâncias: **36** registros mantidos, todos com identificador canônico;
  **18** títulos ajustados. Settings, atribuição, posição, layout, datas,
  publicação e lixeira preservados por comparação após cada MERGE com ETag.
- Extensões: **23** registros de módulos antigos reciclados, com recibos da
  lixeira; os **quatro plugins** permaneceram. Não houve exclusão definitiva.
- Configuração de raízes: **10** raízes antigas removidas (incluindo revisões
  antigas presentes no inventário atual), zero raízes remanescentes; mapas de
  CSS/revisões dos módulos incorporados removidos. Configuração validada pelo
  contrato do host e relida após PUT com ETag específico.
- CSS observado no navegador após recarga vem de `releases/0.25.0/media/mod_*`.
- Painel: rota real `#/moduleInstances` apresenta tabela, sem alerta de erro.
- R06 continua desativado por padrão. Não foram provisionadas ou ativadas suas
  listas nem certificados os cenários cross-user/índices/volume.

## Validação local

- MiniJoomla: **197 suítes aprovadas, 0 skipped, 0 failed**, incluindo os nove
  grupos comportamentais CAMAP transferidos para `tests/modules/camap`.
- Template CAMAP: **13 grupos aprovados, 0 falhas** após retirada de fontes
  antigas e adaptação dos consumidores de CSS.
- Os testes comportamentais SPFx executam as fontes canônicas: **218/218**.
- O stage all 0.25.0 tem 365 arquivos; o publisher acrescenta host/configuração
  e layout explícito FullBleed, totalizando 376 arquivos publicados.
- `audit-distribution` recusa o manifest de target all: essa CLI valida apenas
  core/contributor. Essa recusa não é aprovação de distribuição; os contratos
  de stage-release e seus hashes foram verificados pelo publisher.

## Aceite e limites

As **15 rotas atuais do menu** carregaram template, sem busy ou error-state
após espera e recarga. A home voltou à geometria de referência após recarga.
Permanece uma diferença geométrica em `#/article/nosso-time`: main-bottom e
sidebar-right-down passaram de 216 para 174 px; o rodapé deslocou-se cerca de
41 px, mantendo suas dimensões. A causa ainda não foi comprovada; não declarar
paridade integral ou aceite visual concluído.

As primeiras medições foram DOM/retângulos em navegador independente na
viewport 1912×948. Depois, a viewport foi ajustada para **1920×1080**, e as
capturas atuais da home e de Nosso Time foram efetivamente revisadas, além
da captura do painel. As três páginas apresentam o conteúdo e os controles
sem error-state; a home mantém hero/menu/missão, e Nosso Time apresenta
artigo e organograma. A comparação de altura anterior continua sem causa
definitiva: a região do organograma carrega dados de forma assíncrona, portanto
esses retângulos não constituem uma prova estável de paridade pixel a pixel.
Publicação, integridade de dados e inspeção visual atual estão verificadas;
paridade integral das 15 rotas permanece como limite explícito.

O template remoto CAMAP continua em **0.20.60**. A retirada dos caminhos
híbridos do template ocorreu somente nas fontes locais e não foi publicada
como nova versão do template remoto.

## Rollback

Todos os diários abaixo são privados e ignorados pelo Git. Não versionar
snapshots ou dados de usuários.

1. Restaurar registros de extensão pelo recibo da lixeira com
   `node tmp/nomes/retire-extension-records-025.mjs rollback`.
2. Restaurar a configuração antiga de raízes/CSS com
   `node tmp/nomes/retire-production-roots-025.mjs rollback`.
3. Restaurar chaves/títulos das instâncias com
   `node tmp/nomes/migrate-production-025.mjs rollback`.
4. Só então ativar o núcleo anterior 0.24.3, no par público/painel, FullBleed.

Os scripts conferem estado e ETags antes de escrever; resultado incerto impede
replay. O reverso das instâncias foi conferido por projeção antes de aplicar;
os comandos de rollback remoto não foram executados. Atualizar a sessão/portas
registradas se necessário; não reutilizar outra identidade de navegador.

## Estado Git

O checkout de desenvolvimento ainda contém merge local de `e8f2629` e alterações
não commitadas. `HEAD 0b08912` não representa os bytes publicados. Consolidar a
árvore e atualizar o MAIN preservando os arquivos alheios à tarefa antes de
alegar que o histórico Git corresponde à release publicada.

## Lições e continuidade

- **Runner isolado:** o orçamento de 600s era menor que o trabalho integrado
  medido. Uma execução passou em 943444ms; o orçamento completo foi ajustado
  para 1200s, mantendo negativos de 60s, integrações reais e recusas de checkout
  parcial. Não generalizar o aumento a timeouts de produto.
- **Hash de handoff:** a divergência do hook R06 era leitura do MAIN em vez da
  worktree02. Conferir caminho absoluto e hash dos bytes antes de aplicar patch;
  não substituir um baseline apenas porque outro checkout tem versão parecida.
- **Cache e assentamento:** a primeira comparação pós-ativação ainda carregava
  recursos 0.24.3. Após recarga, a home recuperou a geometria e os recursos
  passaram à 0.25.0. Confirmar release dos recursos, escopo do busy e assentamento
  dos módulos antes de julgar regressão. A diferença de Nosso Time segue sem causa
  definitiva; carregamento assíncrono é hipótese, não conclusão.
- **Retirada de fontes:** primeiro transferir comportamento, fixtures e checks
  para as fontes canônicas, depois retirar duplicatas. Manter aliases e classes
  CSS; manifests históricos em testes são referências, não pacotes instaláveis.

Pendências sob responsabilidade do mantenedor/coordenador:

1. **Paridade Nosso Time:** comparar antes/depois no mesmo alvo 1920×1080, com
   organograma e imagens assentados, usando snapshots de conteúdo iguais; fechar
   ao comprovar igualdade ou corrigir uma regressão reproduzível.
2. **Template CAMAP remoto:** preparar nova versão imutável do template com a
   retirada híbrida local, validar shell/CSS e publicar somente após revisão do
   delta; até lá o template ativo continua 0.20.60.
3. **Git:** revisar a árvore acumulada, segregar alterações alheias, criar commits
   representativos nos repositórios donos e integrar ao MAIN. Commit/push exigem
   solicitação específica; não executar limpeza/stash/reset para obter árvore limpa.
4. **R06:** manter desativado até provas de duas contas, índices e volume em
   produção; esta etapa não certifica ativação geral.

Os testes aprovados não foram repetidos apenas por atualizar documentação.
