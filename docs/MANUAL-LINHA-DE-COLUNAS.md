# Manual: Linha de colunas (MiniJoomla 0.21.0)

Para quem monta páginas no painel do MiniJoomla. O desenho técnico está em `docs/CONTRATOS.md` ("Linha de colunas
e posições dinâmicas") e as decisões em `docs/PLANO-LINHA-DE-COLUNAS.md`.

## O que é

A **Linha de colunas** é um módulo que divide a largura de uma posição do template em 2, 3 ou 4 colunas iguais.
Cada coluna recebe um nome escolhido por você e passa a funcionar como **uma posição nova**: qualquer módulo pode ser
publicado nela, como se publica em `main-bottom` ou `sidebar-right`.

Com ela você monta seções lado a lado, como as seções de colunas do SharePoint, sem mudar nem republicar o template.

## Exemplo: três botões lado a lado

### 1. Crie a linha

1. Abra **Módulos do site → Novo** e escolha **Linha de colunas**.
2. Na aba **Módulo**:
   - **Título:** um nome que identifique a linha no painel, por exemplo "Botões de serviços". O título não aparece no
     site.
   - **Número de colunas:** 3.
   - **Nome da coluna 1:** `servicos-esq`. **Nome da coluna 2:** `servicos-meio`. **Nome da coluna 3:** `servicos-dir`.
   - **Espaço entre colunas (px):** deixe 24, ou ajuste de 0 a 80.
   - **Posição:** uma posição larga do template, por exemplo `main-bottom`.
3. Na aba **Atribuição de menu**, escolha em que páginas a linha aparece.
4. **Salvar e fechar.**

### 2. Publique um módulo em cada coluna

1. Abra **Módulos do site → Novo** e escolha o módulo desejado, por exemplo **Botão aprimorado**.
2. Configure o botão normalmente.
3. Em **Posição**, procure o grupo **Linhas de colunas** e escolha
   `Linha "Botões de serviços" — coluna 1 de 3 (servicos-esq)`.
4. **Salvar e fechar.** Repita para as colunas 2 e 3.

Resultado: na página, os três botões aparecem na mesma faixa, cada um ocupando um terço da largura.

## Regras dos nomes

- Use letras minúsculas, dígitos e hífen, começando com letra, com 2 a 40 caracteres. Exemplos: `servicos-esq`,
  `col-1`, `destaques-a`.
- Cada nome é **único no site inteiro**: duas colunas, da mesma linha ou de linhas diferentes, não podem ter o mesmo
  nome.
- O nome não pode repetir uma posição do template (`main-bottom`, `footer`, `sidebar`…).

Se algo estiver errado, o painel recusa a gravação e explica o motivo.

## Como a linha se comporta

| Situação | O que acontece |
| --- | --- |
| Coluna sem módulo | O espaço da coluna continua reservado e as outras colunas não se movem |
| Vários módulos na mesma coluna | Ficam empilhados dentro da coluna, na ordem do campo "Ordem" |
| Linha despublicada ou fora da atribuição da página | A linha e os módulos das colunas dela não aparecem |
| Módulo da coluna com atribuição própria | Ele só aparece onde a linha aparece **e** onde a atribuição dele permite |
| Opções avançadas da linha (margens, alinhamento, largura em %) | Valem para a linha inteira; ex.: largura 90% e centralizado deixa 5% de cada lado |
| Opções avançadas de um módulo dentro da coluna | Valem dentro da coluna; largura em % é relativa à coluna |

A linha nunca ultrapassa a largura da posição em que está. Numa posição estreita, como uma lateral, as colunas ficam
estreitas também. Prefira posições largas.

## O que o painel impede, e por quê

- **Excluir ou mandar para a lixeira uma linha que tem módulos nas colunas.** Sem a linha, esses módulos ficariam sem
  lugar. O painel lista os módulos e as colunas: mova-os para outra posição ou exclua-os antes.
- **Renomear uma coluna ou reduzir o número de colunas** quando a coluna que sai tem módulos. Mesmo motivo.
- **Pôr uma Linha de colunas dentro de uma coluna.** Para manter a montagem simples, existe só um nível.

**Despublicar** a linha é permitido, porque é temporário. Enquanto ela estiver despublicada, a lista de **Módulos do
site** mostra o aviso **"Coluna sem linha publicada"** nos módulos das colunas dela.

**Duplicar** uma linha cria uma cópia desativada com os nomes das colunas terminados em `-2` (ou `-3`, `-4`…), para não
repetir nomes.

## Limites desta versão

- Uma linha só: não há várias linhas na mesma instância. Para duas faixas, crie duas Linhas de colunas.
- De 2 a 4 colunas, sempre da mesma largura.
- Funciona nas páginas do site (`Default.aspx`). Nas páginas híbridas (`NossoTime.aspx`, `SPFX.aspx`), cabeçalho e
  rodapé ignoram a Linha de colunas.

## Voltar para a versão anterior (0.20.1)

A 0.20.1 não conhece a Linha de colunas: nela, os módulos publicados nas colunas iriam para a lateral. **Antes** de
voltar as páginas para a 0.20.1, despublique as Linhas de colunas e os módulos das colunas, ou mova esses módulos para
posições do template.
