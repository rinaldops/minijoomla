# Diagnóstico de extensibilidade do MiniJoomla

Data: 15/12/2026. Referência: árvore local, `package.json` 0.25.0.
Natureza: análise técnica e referência de coordenação; nenhuma melhoria funcional
é implementada ou autorizada por este documento. Não certifica o destino remoto.

## Objetivo e conclusão

O objetivo solicitado é permitir que usuários instalem componentes, plugins,
módulos e templates externos por uma experiência simples de “plugar e usar”.
O MiniJoomla já possui parte significativa da infraestrutura de extensões JS,
mas ainda não oferece esse resultado de ponta a ponta para os quatro tipos.

O principal vazio funcional é o suporte a componentes externos. O principal
vazio de experiência é a dependência de preparação/publicação técnica dos
arquivos antes do registro e da ativação pelo painel.

Extensão externa compatível significa pacote adaptado ao contrato JavaScript do
MiniJoomla. Um ZIP Joomla/PHP não passa a funcionar automaticamente: parser de
XML e convenções de pastas não fornecem runtime PHP, SQL ou APIs do Joomla.
Os temas PHP presentes em `theme/` não constituem evidência de compatibilidade.

## Estado por tipo

| Tipo | O que existe no código | Lacuna para o objetivo |
| --- | --- | --- |
| Módulo | Descoberta JSON/XML, manifesto declarativo, parâmetros no painel, registro desabilitado, instâncias, posições/escopo, carregamento JS, `render`/`bind`, atualização e reversão XML verificadas | Arquivos precisam estar publicados; usuário ainda coordena registro, habilitação e criação/publicação da instância; não há entrada única de pacote externo que complete todo o percurso |
| Plugin | Descoberta JSON/XML, configuração/ordem, carregamento dinâmico, lifecycle, eventos, atualização/reversão XML | Grupos aceitos pelo manifesto divergem do runtime; cobertura dos grupos/eventos precisa de contrato explícito e prova ponta a ponta |
| Template | Descoberta JSON/XML, registro, catálogo, seleção, posições próprias, parâmetros, estilos/assets, layouts e runtime instalado; serviço/tela próprios de revisão/reversão | Registro inicial XML e revisão posterior são caminhos distintos; falta tornar publicação, registro, prévia, seleção e recuperação uma jornada simples; aceite remoto não foi revalidado nesta análise |
| Componente | Componentes nativos com views e rotas; opções administrativas de componentes conhecidos | Não há contrato instalável externo: tipo recusado nos manifestos/registro de extensões e rotas públicas definidas no núcleo; falta integração de descoberta, runtime, menus, administração, dados e lifecycle |

Os 41 tipos canônicos de módulo existentes não equivalem a 41 pacotes externos
instalados: há módulos incorporados ao núcleo e chaves reservadas. Preservar essa
distinção ao avaliar adoção e compatibilidade.

## Evidências no código

- `src/libraries/minijoomla/application/extension-manifest.js`: aceita somente
  `Module`, `Plugin` e `Template` no manifesto JSON.
- `src/libraries/minijoomla/application/joomla-manifest.js`: perfil XML admite
  somente `module`, `plugin` e `template`; entrypoint deve ser JS; módulos são de site.
- `src/libraries/minijoomla/application/admin-service.js`: registro de extensões
  usa os tipos `Module` e `Plugin`; templates têm catálogo próprio.
- `src/libraries/minijoomla/index.js`: imports de componentes nativos e tabela
  fixa de rotas públicas; nenhuma integração equivalente ao loader de módulos
  externos foi encontrada para componentes.
- `src/libraries/minijoomla/modules/dynamic-modules.js`: importação sob demanda
  de módulos e reconciliação de plugins com controle de revisões e lifecycle.
- `src/libraries/minijoomla/application/joomla-extension-installer.js`:
  instalação, validação de parâmetros/instâncias, atualização/reversão por
  identidade, revisão de pacote e ETag. Registro inicial não habilita a extensão.
- `src/libraries/minijoomla/application/template-runtime.js`: carregamento
  de template instalado e assets, com validação de metadados.
- `src/libraries/minijoomla/application/template-revision-service.js`:
  preparação, confirmação de revisão, releitura e rollback de template.
- `src/administrator/components/com_minijoomla/app.js`: rotas
  `/installer/migrate` e `/templates/revision` conectadas aos respectivos fluxos.
- `docs/TEMPLATES.md`, seção “Fluxo real de instalação”: publicação do pacote
  precede registro e seleção no painel.

## Achados prioritários

### 1. Componentes externos exigem uma capacidade nova

Adicionar o literal `Component` ao parser não completa o suporte. Precisamos
definir a identidade, o contrato de execução, as rotas/views, os tipos de item
de menu, as opções e páginas administrativas, os serviços de dados injetados,
os assets e a limpeza ao navegar/desabilitar/remover. Cada fronteira precisa
chegar à descoberta, persistência, painel e runtime.

Componentes não devem implementar transporte SharePoint diretamente. Persistência
e provisionamento continuam através dos adapters/ports e do SPMIDDLE quando usado.
Qualquer necessidade nova de dados deve ser alinhada com a equipe responsável.

### 2. Grupos de plugins divergem entre instalação e execução

`application/extension-manifest.js` aceita `content`, `system`, `search`,
`editors`, `user` e `extension`. O parser XML reutiliza essa lista.
`plugins/manager.js` aceita somente os três primeiros.

Ensaio em memória confirmou: o manager registra os três primeiros e recusa os
três últimos quando o objeto JS exportado declara o respectivo `group`.
O loader conserva o `group` do objeto exportado; não o substitui pelo manifesto.
Portanto, o problema não implica que todos os pacotes desses grupos falhem,
mas impede prometer suporte coerente aos seis grupos. Omitir o grupo do objeto
não estabelece suporte aos eventos e integrações que esses grupos pressupõem.

Antes da correção, planejar se os grupos adicionais serão efetivamente
implementados ou recusados antecipadamente. A decisão deve considerar plugins
existentes e não alterar silenciosamente seu comportamento.

### 3. A jornada ainda exige atuação técnica

Hoje há infraestrutura de raízes aprovadas, pacotes imutáveis, inventários e
verificação; isso deve ser reaproveitado. Entretanto, o caminho usual envolve
preparar/publicar arquivos, configurar/aprovar origem, descobrir/registrar,
habilitar e, para módulos, criar/publicar instâncias; templates exigem seleção.

É necessário planejar uma entrada simples para o pacote compatível e levar
esses passos para um fluxo guiado. Upload ZIP é uma alternativa a decidir,
não uma capacidade atual nem autorização para instalar extensões PHP.
O ZIP da distribuição/primeira instalação também não é instalador de extensões.

### 4. Compatibilidade e dependências precisam de contrato comum

Nos manifestos examinados não foi identificado um contrato comum completo de
versão da API do host, faixa de compatibilidade e dependências entre os quatro
tipos. Há versão do pacote, inventário e verificações de parâmetros, que resolvem
problemas diferentes. A análise não certifica todas as ferramentas externas.

É necessário definir como o usuário saberá, antes de ativar, que um pacote exige
outro componente/plugin, versão de API ou serviço de dados indisponível.

### 5. Ciclo de vida deve ter comportamento previsível por tipo

Atualização/reversão já existem para módulos/plugins XML e, por serviço próprio,
templates. Não convém reconstruir esses mecanismos. Devemos alinhar sua exposição
no painel e documentar limites: alterações de schema/parâmetros, arquivos,
instâncias e dados não têm todos a mesma reversibilidade.

Remover registro não equivale a apagar arquivos publicados ou dados de negócio.
Dependências e impacto devem ser avaliados antes de oferecer desinstalação
integral. Não foi estabelecido um gerenciador transacional comum de dependências.

### 6. Documentação histórica pode induzir planejamento incorreto

`docs/EXTENSOES.md` e trechos de `docs/ESTADO.md` ainda descrevem templates sem
upgrade/rollback e/ou UI de migração ausente. O código atual possui serviço/tela
de revisão de template e rota de migração conectada; testes locais passaram.
O registro inicial XML permanece register-only, o que não elimina o serviço
separado de revisão. Reconciliar esses níveis numa futura atualização documental.

O status de componentes externos “fora do perfil” descreve corretamente o código
atual; o novo objetivo do usuário passa a orientar seu planejamento futuro.

## Validação realizada

Foram executadas 15 suítes existentes pelo runner do projeto:

- `extension-migration-ui`, `installed-extension-configuration`, `extension-roots-service`;
- `installed-template-runtime`, `installed-template-administration`;
- `template-revision-service`, `template-revision-app`;
- `plugins-native-runtime`, `plugins-save-events`;
- `extension-migration-executor`, `admin-installer-confirmation`;
- `joomla-manifest`, `joomla-discovery`, `extension-discovery-service`, `dynamic-modules`.

Resultado: **15 aprovadas, zero falhas, zero skips**. Instalação/upgrade/rollback
XML estão cobertos em `joomla-discovery.test.js`. Foi feito também o ensaio dos
seis grupos no manager. Nenhum teste novo foi escrito.

Não foram executadas a suíte completa, publicação, escrita em tenant nem aceitação
por navegador/usuário. Os resultados locais não provam instalação real em ambiente
vazio, compatibilidade de pacotes arbitrários ou prontidão de distribuição.

## Coordenação das próximas demandas

O coordenador consolida contratos, dependências entre equipes e critérios de
integração. A referência existente entre equipes é `docs/ALINHAMENTO-EQUIPES.md`;
este diagnóstico não substitui seus acordos de propriedade, versões e publicação.

Sequência sugerida para desdobrar demandas, ainda sem iniciar implementação:

1. Alinhar o significado de pacote compatível, experiência desejada e API pública.
2. Planejar o contrato de componentes externos e seus impactos nas outras equipes.
3. Planejar a correção da divergência de plugins e as verificações de compatibilidade.
4. Planejar a jornada única de instalação/configuração/ativação para os quatro tipos.
5. Alinhar atualização, dependências, desativação, desinstalação e recuperação.
6. Validar pacotes de referência e consolidar documentação/aceite ponta a ponta.

Para **cada melhoria solicitada**, produzir antes de editar a implementação um
plano detalhado contendo:

1. Demanda, comportamento atual, resultado esperado e limites de escopo.
2. Evidências, pacotes consumidores e requisitos de compatibilidade retroativa.
3. Contratos de manifesto, runtime, painel e dados afetados.
4. Equipes responsáveis, arquivos sob responsabilidade, dependências e ordem de integração.
5. Passos completos de implementação, incluindo configuração, assets e documentação.
6. Necessidade de migração/provisionamento e preservação de registros existentes.
7. Tratamento de erros, concorrência, falha parcial e recuperação/reversão.
8. Testes proporcionais à alteração e cenários positivos/negativos ponta a ponta.
9. Critérios objetivos de aceite, evidências exigidas e limitações conhecidas.
10. Se houver entrega remota: destino, empacotamento, sequência de publicação,
    verificação e rollback dentro do escopo autorizado.

Critério transversal proposto: um pacote de referência de cada tipo deve poder
ser instalado, configurado, ativado, usado, atualizado, desativado e removido
pelo fluxo documentado, sem editar código do núcleo. Dependências e configuração
obrigatória devem ser explicadas antes da ativação. Etapas remotas e efeitos
destrutivos serão tratados no planejamento específico, conforme a autorização.
