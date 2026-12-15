# Manual: histórico de versões de artigos

O histórico fica no painel administrativo e está disponível ao editar um artigo existente. Ele consulta o versionamento do SharePoint; não altera o artigo até que uma restauração seja confirmada.

## Consultar e comparar

1. No painel, abra **Artigos** e edite o artigo desejado.
2. Escolha **Versões** para ver o histórico em ordem decrescente. A versão marcada como atual representa o estado lido do item. Data e nome de autor só aparecem quando o SharePoint os fornece; o nome é um rótulo de apresentação.
3. Selecione duas versões e use **Comparar**. Os campos são apresentados como iguais, diferentes ou ausentes. **Ausente** significa que o detalhe consultado não forneceu aquele campo; não significa que o valor seja vazio ou igual.

## Restaurar uma versão

1. Na lista de versões, selecione a versão desejada e escolha **Preparar restauração**.
2. Revise a versão e os campos que serão enviados. A confirmação usa o ETag do artigo lido para essa comparação; uma edição concorrente pode invalidar esse snapshot.
3. Escolha **Confirmar restauração** e confirme o aviso do navegador. O painel grava pelo fluxo normal de atualização do artigo. Se confirmada, a restauração cria uma nova versão; as versões anteriores permanecem no histórico.
4. Confira o resultado e, se necessário, volte ao histórico para verificar a versão atual e os valores do artigo.

## Conflito ou resultado incerto

- Se o artigo mudou desde a comparação, o painel informa conflito (HTTP 412) e não substitui a edição concorrente. Reabra o histórico, compare novamente e prepare outra restauração se ainda for apropriado.
- Se a gravação foi enviada, mas o painel não conseguiu confirmar o resultado por readback, o estado é incerto. Não repita imediatamente: recarregue o artigo/histórico e confira o estado atual antes de decidir qualquer nova gravação.
- Se a versão ou seus campos não puderem ser lidos ou validados, a restauração é bloqueada. Não tente contornar a validação; solicite revisão do responsável pelo painel.

O recurso cobre histórico, comparação e restauração de artigos no painel. Ele não muda a página pública do site e não oferece neste fluxo restauração de categorias, tags ou módulos. A cobertura de campos depende dos valores realmente presentes no detalhe histórico; campo ausente não é preenchido por suposição.
