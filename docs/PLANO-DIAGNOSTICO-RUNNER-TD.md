# Diagnóstico do tempo de execução dos testes de integração

Em 16/12/2026, o processo isolado iniciou a suíte de deploy aos 1.186,2 s
de um limite global de 1.200 s. A suíte avulsa terminou com sucesso em
aproximadamente 370 s. Evidências em `tmp/runner-diagnostic-20261216-0836/logs`.

1. Identificar no log cada saída 3221226505 e o cenário correspondente.
   Conferir as asserções e repetir os casos negativos em cópia isolada.
   Registrar código, sinal e diagnóstico esperado sem expor dados sensíveis.
   Verificar se uma interrupção anormal poderia ser aceita como erro esperado.
2. Em cópia temporária, medir separadamente leitura, gravação, hash,
   montagem e auditoria em `stage-release.js` e `deploy-sharepoint.mjs`.
   Usar a ponte simulada, sem acesso remoto. Registrar número e volume dos
   arquivos, tempo por fase e custo da própria instrumentação.
3. Selecionar a operação mais cara e comparar a referência e uma variante
   experimental em cópias descartáveis. Alternar a ordem de execução em
   pelo menos três pares do caso representativo, sem suítes concorrentes.
   Comparar medianas e dispersão. Conferir inventários, hashes e resultados
   esperados, mantendo isolamento e verificações de colisão e ativação.
4. Relatar os dois diagnósticos, limitações e recomendação. Se a medição
   não justificar uma otimização, registrar o resultado inconclusivo.
   Remover apenas artefatos descartáveis próprios e preservar logs resumidos.
5. Antes de alterar fontes oficiais, detalhar a correção com base nos dados.
   Validar qualquer correção com casos negativos, deploy isolado, runner,
   suíte completa, verificação de diff e revisão independente. Registrar
   falhas e omissões. Manter o limite de 1.200 s nesta investigação.
