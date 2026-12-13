import assert from 'node:assert/strict';
import { createAdminApplication } from '../src/administrator/components/com_minijoomla/app.js';
import { createAdminService } from '../src/libraries/minijoomla/application/admin-service.js';
import { moduleLayoutFieldState } from '../src/administrator/components/com_minijoomla/extension-pages.js';
import { renderModuleForm } from '../src/administrator/components/com_modules/tmpl/module/edit.js';
import { extensionDocument } from './admin-extensions-app.test.js';
import { extensionFixture, memoryRepository } from './admin-extensions-service.test.js';
import { ValidationError } from '../src/libraries/minijoomla/core/contracts.js';

/*
 * R-01 aditivo + auditoria (11/12/2026): o seletor Layout da instância lê
 * UNICAMENTE row.moduleLayout (coluna independente). `settings.moduleLayout`
 * é parâmetro próprio legado da extensão: NÃO é lido, NÃO é exibido, NÃO é
 * removido — permanece em Configurações byte a byte em qualquer fluxo.
 *
 * Capacidade FAIL-CLOSED ESTRILO: seletor/gravação exigem a PROVA EXPLÍCITA
 * de readback compatível (`layoutColumnConfirmed`/`moduleLayoutColumn`), da
 * composição. A PRESENÇA da propriedade na linha lida NÃO é prova (não
 * garante tipo/Required): registro com a chave materializada segue
 * DESABILITADO sem a prova, e o submit NÃO envia o campo — as demais
 * alterações salvam normalmente (a seleção jamais contamina settings).
 */

const LAYOUTS = [
  { target: 'module:mod_articles_latest', name: 'default', label: 'Recentes <b>destacado</b>' },
  { target: 'module:mod_articles_latest', name: 'compacto', label: 'Recentes compacto' },
  { target: 'module:module-x', name: 'lista', label: 'Lista' }
];

const TEMPLATES = [{ key: 'r01tpl', isDefault: true, layouts: LAYOUTS }];

function fixture() {
  const repositories = extensionFixture();
  repositories.templates = memoryRepository();
  return repositories;
}

async function registerLayoutTemplate(repositories) {
  const service = createAdminService(repositories);
  await service.templates.create({ title: 'R-01 template', key: 'r01tpl', version: '1.0.0', entryPointUrl: '/templates/r01tpl/index.js', positions: ['footer'], styles: './x.css', paramDefinitions: [], layoutCatalog: LAYOUTS });
  return service;
}

const baseForm = {
  isNew: false, typeKey: 'articles-latest', type: { key: 'articles-latest', title: 'Artigos — Mais recentes', params: [{ name: 'limit', type: 'number', default: 5 }] },
  catalog: [], values: { title: 'Recentes', extensionKey: 'articles-latest', position: 'footer', showTitle: true, ordering: 0, moduleLayout: 'compacto' },
  positions: { template: 'r01tpl', positions: ['footer'], all: ['footer'], columns: [] }, menu: [], categories: [],
  settings: {}, paramValues: {}, state: 'published', tokens: new Set(), initialDates: { publishUp: '', publishDown: '' }, legacyScope: false, legacyPlan: { convertible: false },
  link: (path) => path
};

export async function runR01LayoutAdminModuloUiTests() {
  /* ---- 1. moduleLayoutFieldState: leitura SÓ da coluna; settings nunca consultado ---- */
  {
    const state = moduleLayoutFieldState({ extensionKey: 'articles-latest', record: { moduleLayout: 'compacto' }, layoutColumnConfirmed: true, templateCatalog: TEMPLATES });
    assert.equal(state.canWrite, true, 'prova explícita habilita');
    assert.equal(state.currentValue, 'compacto', 'valor corrente vem da COLUNA da linha');
    assert.equal(state.orphan, false);
    assert.deepEqual(state.entries.map((entry) => entry.name), ['default', 'compacto'], 'alternativas do alvo do tipo');
    // FAIL-CLOSED: presença materializada SEM prova NÃO habilita (auditoria).
    const withoutProof = moduleLayoutFieldState({ extensionKey: 'articles-latest', record: { moduleLayout: 'compacto' }, layoutColumnConfirmed: false, templateCatalog: TEMPLATES });
    assert.equal(withoutProof.canWrite, false, 'propriedade materializada na linha NÃO é prova de tipo/Required');
    assert.equal(withoutProof.currentValue, 'compacto', 'o valor da coluna segue legível para exibição desabilitada');
    // Registro SEM a coluna: igualmente desabilitado, sem colapso.
    const noColumn = moduleLayoutFieldState({ extensionKey: 'articles-latest', record: {}, templateCatalog: TEMPLATES });
    assert.equal(noColumn.canWrite, false);
    assert.equal(noColumn.currentValue, '', 'sem a chave na linha, valor corrente vazio');
    // Lixo não-string na coluna: lido como dados, nunca selecionável.
    const junk = moduleLayoutFieldState({ extensionKey: 'articles-latest', record: { moduleLayout: 42 }, layoutColumnConfirmed: true, templateCatalog: TEMPLATES });
    assert.equal(junk.currentValue, '', 'lixo não vira valor');
    assert.equal(junk.canWrite, true, 'a prova é da COLUNA (composição), não do valor da linha');
    // Órfão da COLUNA preservado no estado.
    const orphan = moduleLayoutFieldState({ extensionKey: 'articles-latest', record: { moduleLayout: 'antigo-removido' }, layoutColumnConfirmed: true, templateCatalog: TEMPLATES });
    assert.equal(orphan.orphan, true, 'valor da coluna fora do catálogo é órfão');
    assert.equal(orphan.currentValue, 'antigo-removido', 'órfão nunca eliminado do estado');
    // Sem catálogo do template: caso normal, apenas padrão.
    const noCatalog = moduleLayoutFieldState({ extensionKey: 'articles-latest', record: { moduleLayout: '' }, layoutColumnConfirmed: true, templateCatalog: [] });
    assert.deepEqual(noCatalog.entries, []);
    assert.equal(noCatalog.hasTemplateCatalog, false);
    // AUDITORIA: settings NÃO é parâmetro do contrato — mesmo objeto settings
    // hostil com moduleLayout de qualquer forma não altera o estado.
    const withSettings = moduleLayoutFieldState({ extensionKey: 'articles-latest', record: { moduleLayout: 'compacto' }, layoutColumnConfirmed: true, templateCatalog: TEMPLATES, settings: { moduleLayout: 'proprio-da-extensao' } });
    assert.equal(withSettings.currentValue, 'compacto', 'settings nunca alimenta o seletor');
    assert.equal('legacySettingsNote' in withSettings, false, 'nenhum campo de nota de settings no estado (sem exibição)');
    assert.equal(moduleLayoutFieldState.length >= 0, true);
    // Assinatura do contrato: settings não é mais um parâmetro da função.
    assert.equal(/settings/.test(moduleLayoutFieldState.toString().replace(/\s+/g, ' ').split('=>')[0]), false, 'settings não participa da assinatura de moduleLayoutFieldState');
    // Alvo por chave do tipo e filtragem por alvo.
    assert.equal(moduleLayoutFieldState({ extensionKey: '' }).target, null);
    assert.ok(moduleLayoutFieldState({ extensionKey: 'articles-latest', record: {}, templateCatalog: TEMPLATES }).entries.every((entry) => entry.name !== 'lista'), 'entradas de outro alvo não aparecem');
  }

  /* ---- 2. renderModuleForm: prova habilita; sem prova desabilita sem name ---- */
  {
    // FAIL-CLOSED (sem prova, mesmo com a propriedade na linha): desabilitado.
    const closedHtml = renderModuleForm({ ...baseForm, layoutState: moduleLayoutFieldState({ extensionKey: 'articles-latest', record: { moduleLayout: 'compacto' }, templateCatalog: TEMPLATES }) });
    assert.match(closedHtml, /id="admin-module-layout" disabled/, 'sem prova: seletor desabilitado');
    assert.match(closedHtml, /coluna ModuleLayout confirmada/, 'aviso exige confirmação explícita');
    assert.doesNotMatch(closedHtml, /name="moduleLayout"/, 'sem prova: campo sem name não trafega');
    // Com a prova: habilitado, seleção marcada, catálogo escapado.
    const openHtml = renderModuleForm({ ...baseForm, layoutState: moduleLayoutFieldState({ extensionKey: 'articles-latest', record: { moduleLayout: 'compacto' }, layoutColumnConfirmed: true, templateCatalog: TEMPLATES }) });
    assert.match(openHtml, /name="moduleLayout"/, 'com prova: campo grava a coluna');
    assert.match(openHtml, /<option value="compacto" selected>/, 'escolha da COLUNA marcada');
    assert.match(openHtml, /&lt;b&gt;destacado&lt;\/b&gt;/, 'rótulo hostil do catálogo escapado');
    assert.doesNotMatch(openHtml, /<b>destacado</, 'rótulo do catálogo nunca é HTML');
    // Órfão da coluna visível "(atual — fora do catálogo)".
    const orphanHtml = renderModuleForm({ ...baseForm, layoutState: moduleLayoutFieldState({ extensionKey: 'articles-latest', record: { moduleLayout: 'antigo' }, layoutColumnConfirmed: true, templateCatalog: TEMPLATES }) });
    assert.match(orphanHtml, /<option value="antigo" selected>antigo \(atual — fora do catálogo\)<\/option>/, 'órfão da coluna preservado como opção visível');
    // AUDITORIA: settings.moduleLayout provocativo NÃO aparece na tela em nenhum caminho.
    const legacySettingsHtml = renderModuleForm({ ...baseForm, settings: { moduleLayout: 'proprio-da-extensao' }, layoutState: moduleLayoutFieldState({ extensionKey: 'articles-latest', record: { moduleLayout: 'compacto' }, layoutColumnConfirmed: true, templateCatalog: TEMPLATES }) });
    assert.doesNotMatch(legacySettingsHtml, /proprio-da-extensao/, 'valor de settings nunca é exibido');
    assert.doesNotMatch(legacySettingsHtml, /parâmetro próprio da extensão/, 'nenhuma nota sobre settings na linha do seletor');
    // Sem estado (composição legada): linha ausente, tela igual a antes.
    assert.doesNotMatch(renderModuleForm({ ...baseForm, layoutState: null }), /admin-module-layout/, 'sem estado a linha não é renderizada (compatibilidade)');
  }

  /* ---- 3. admin-service: prova explícita via moduleLayoutColumn; coluna isolada de settings ---- */
  {
    const repositories = fixture();
    await registerLayoutTemplate(repositories);
    const service = createAdminService(repositories, { moduleLayoutColumn: true });
    assert.equal(service.moduleInstances.layoutColumn, true, 'prova exposta ao painel (moduleInstances.layoutColumn)');
    // Omitido: sem a flag (fail-closed default), nada exposto.
    const bare = createAdminService(fixture());
    assert.equal(bare.moduleInstances.layoutColumn, undefined, 'sem a prova explícita o painel não recebe capacidade');
    // `false` explícito é o MESMO estado fail-closed da omissão: a composição
    // pode encadear o resultado da checagem (`moduleLayoutColumn: probe`
    // devolve boolean) sem derrubar a montagem; só `true` apresenta a prova.
    const refused = createAdminService(fixture(), { moduleLayoutColumn: false });
    assert.equal(refused.moduleInstances?.layoutColumn, undefined, 'moduleLayoutColumn false não expõe capacidade (fail-closed)');
    // Simetria com os repositórios (createMiniJoomlaSPMiddleRepositories):
    // apenas BOOLEAN é aceito; qualquer outro valor recusado na montagem.
    for (const bad of ['yes', 1, {}, null, () => true]) {
      assert.throws(() => createAdminService(fixture(), { moduleLayoutColumn: bad }), ValidationError, `moduleLayoutColumn inválido recusado: ${JSON.stringify(bad)}`);
    }
    // Gravação da coluna independente; settings nunca contaminados.
    const created = await service.moduleInstances.create({ title: 'Recentes', extensionKey: 'articles-latest', position: 'footer', showTitle: true, moduleLayout: 'compacto', settings: { limit: 7, moduleLayout: 'proprio-em-settings' }, assignment: 'all' });
    assert.equal(created.moduleLayout, 'compacto', 'create grava a coluna');
    assert.equal(JSON.parse(created.settingsJson).moduleLayout, 'proprio-em-settings', 'parâmetro próprio permanece em settings');
    assert.equal(JSON.parse(created.settingsJson).limit, 7, 'demais settings intactos');
    // undefined preserva (órfão incluso); '' limpa; lixo recusado.
    await service.moduleInstances.update(created.id, { title: 'Recentes 2' }, { etag: (await service.moduleInstances.get(created.id)).etag });
    assert.equal((await service.moduleInstances.get(created.id)).moduleLayout, 'compacto', 'update sem o campo preserva a coluna');
    await service.moduleInstances.update(created.id, { moduleLayout: '' }, { etag: (await service.moduleInstances.get(created.id)).etag });
    assert.equal((await service.moduleInstances.get(created.id)).moduleLayout, '', "'' limpa explicitamente");
    await service.moduleInstances.update(created.id, { moduleLayout: 'antigo-removido' }, { etag: (await service.moduleInstances.get(created.id)).etag });
    const etag = (await service.moduleInstances.get(created.id)).etag;
    for (const bad of [null, 42, { a: 1 }, 'MAIÚSCULO', 'dois espaços', 'a'.repeat(41)]) {
      await assert.rejects(() => service.moduleInstances.update(created.id, { moduleLayout: bad }, { etag }), ValidationError, `moduleLayout inválido recusado: ${JSON.stringify(bad)}`);
    }
    const afterReject = await service.moduleInstances.get(created.id);
    assert.equal(afterReject.moduleLayout, 'antigo-removido', 'recusa não altera a coluna');
    assert.equal(JSON.parse(afterReject.settingsJson).moduleLayout, 'proprio-em-settings', 'recusa também não altera settings');
  }

  /* ---- 4. UI com prova: seleção grava SÓ a coluna; settings intactos byte a byte ---- */
  {
    const repositories = fixture();
    await registerLayoutTemplate(repositories);
    const service = createAdminService(repositories, { moduleLayoutColumn: true });
    const created = await service.moduleInstances.create({ title: 'Recentes da home', extensionKey: 'articles-latest', position: 'footer', showTitle: true, settings: { limit: 7, moduleLayout: 'legado-proprio' }, assignment: 'all', moduleLayout: 'compacto' });
    const fake = extensionDocument();
    const app = createAdminApplication({ adminService: service, documentRef: fake.documentRef, autoStart: false });
    await app.router.navigate(`#/moduleInstances/${created.id}`);
    const html = () => fake.documentRef.body.innerHTML;
    assert.match(html(), /name="moduleLayout"/, 'seletor habilitado com a prova explícita');
    assert.match(html(), /<option value="compacto" selected>/, 'valor da COLUNA marcado');
    assert.doesNotMatch(html(), /legado-proprio/, 'valor de settings NÃO aparece na tela (auditoria)');
    // Trocar a escolha e salvar: coluna gravada; settings intocados.
    fake.field('title').value = 'Recentes da home 2';
    fake.field('moduleLayout').value = 'default';
    await fake.find('[data-ext-form="module"]').fire('submit');
    const saved = await service.moduleInstances.get(created.id);
    assert.equal(saved.moduleLayout, 'default', 'escolha gravada na coluna');
    const savedSettings = JSON.parse(saved.settingsJson);
    assert.equal(savedSettings.moduleLayout, 'legado-proprio', 'seleção não contamina settings (parâmetro próprio intacto)');
    assert.equal(savedSettings.limit, 7, 'demais settings preservados');
    // Reabrir e voltar ao padrão: limpa a coluna, settings seguem intactos.
    await app.router.navigate(`#/moduleInstances/${created.id}`);
    assert.match(html(), /<option value="default" selected>/, 'escolha reabre marcada');
    fake.field('title').value = 'Recentes da home 2';
    fake.field('moduleLayout').value = '';
    await fake.find('[data-ext-form="module"]').fire('submit');
    const cleared = await service.moduleInstances.get(created.id);
    assert.equal(cleared.moduleLayout, '', 'voltar ao padrão limpa a coluna');
    assert.equal(JSON.parse(cleared.settingsJson).moduleLayout, 'legado-proprio', 'settings seguem intactos após limpar a coluna');
  }
  {
    // UI FAIL-CLOSED (auditoria): registro com a propriedade materializada mas
    // SEM a prova explícita — seletor desabilitado e o submit não envia o campo.
    const repositories = fixture();
    await registerLayoutTemplate(repositories);
    const service = createAdminService(repositories); // sem moduleLayoutColumn: sem prova
    const created = await service.moduleInstances.create({ title: 'Sem prova', extensionKey: 'articles-latest', position: 'footer', showTitle: true, settings: { limit: 3 }, assignment: 'all' });
    const fake = extensionDocument();
    const app = createAdminApplication({ adminService: service, documentRef: fake.documentRef, autoStart: false });
    await app.router.navigate(`#/moduleInstances/${created.id}`);
    // Linha lida com a coluna materializada não habilita nada sem a prova.
    const row = await service.moduleInstances.get(created.id);
    assert.equal('moduleLayout' in row, false, 'fixture legada não materializa a chave');
    const repositoreFindById = repositories.moduleInstances.findById.bind(repositories.moduleInstances);
    repositories.moduleInstances.findById = async (id) => {
      const current = await repositoreFindById(id);
      return current ? { ...current, moduleLayout: 'compacto' } : current; // coluna presente, SEM prova
    };
    await app.router.navigate(`#/moduleInstances/${created.id}`);
    const html = () => fake.documentRef.body.innerHTML;
    assert.match(html(), /id="admin-module-layout" disabled/, 'propriedade materializada sem prova: seletor desabilitado');
    assert.doesNotMatch(html(), /name="moduleLayout"/, 'sem prova o campo não trafega');
    assert.match(html(), /coluna ModuleLayout confirmada/, 'aviso de confirmação exigida');
    // Salvar outras alterações: normal, sem tocar na coluna. A verificação
    // lê a linha DIRETO do repositório (bypassando o stub de findById que
    // materializa a coluna para a tela) para provar que nenhum POST/MERGE
    // transportou o campo sem a prova.
    fake.field('title').value = 'Sem prova 2';
    await fake.find('[data-ext-form="module"]').fire('submit');
    const saved = await service.moduleInstances.get(created.id);
    assert.equal(saved.title, 'Sem prova 2', fake.report() || 'demais alterações salvam');
    const repositoryRow = await repositories.moduleInstances.findMany();
    const originalRow = repositoryRow.items.find((item) => item.id === created.id);
    assert.equal(Object.prototype.hasOwnProperty.call(originalRow, 'moduleLayout'), false, 'sem prova nenhum POST/MERGE transporta a coluna (linha do repositório intacta)');
  }

  /* ---- 5. template ativo: `templateKey` da MESMA resposta; o catálogo real NÃO carrega isDefault ---- */
  {
    // Formato REAL do catálogo da composição (admin-extensions-service
    // templateCatalog()): builtin primeiro, SEM `isDefault` em nenhum entry —
    // a marca pertence aos `styles`/`home` e a linhas de listagem marcadas
    // por tela (app.js). Sem `activeTemplateKey`, o seletor não adivinha o
    // template com layouts: builtin sem alternativas prevalece (vazio), e o
    // valor da coluna segue órfão VISÍVEL — nunca descartado.
    const realCatalog = [
      { key: 'default', title: 'MiniJoomla (padrão)', builtin: true, enabled: true, positions: [] },
      { key: 'cassiopeia', title: 'Cassiopeia', builtin: true, enabled: true, positions: [] },
      { key: 'r01tpl', title: 'R-01 template', builtin: false, enabled: true, positions: ['footer'], layouts: LAYOUTS }
    ];
    const stateActive = moduleLayoutFieldState({ extensionKey: 'articles-latest', record: { moduleLayout: 'compacto' }, layoutColumnConfirmed: true, templateCatalog: realCatalog, activeTemplateKey: 'r01tpl' });
    assert.deepEqual(stateActive.entries.map((entry) => entry.name), ['default', 'compacto'], 'alternativas do template ATIVO declarado por templateKey, não do primeiro builtin');
    assert.equal(stateActive.hasTemplateCatalog, true);
    assert.equal(stateActive.orphan, false, 'escolha presente no catálogo do template ativo não é órfã');
    // Chave ativa que não casa nenhum entry (template indisponível/legado):
    // nada de puxar alternativas de outro template — vazio e estável.
    const stateUnknown = moduleLayoutFieldState({ extensionKey: 'articles-latest', record: { moduleLayout: 'compacto' }, layoutColumnConfirmed: true, templateCatalog: realCatalog, activeTemplateKey: 'inexistente' });
    assert.deepEqual(stateUnknown.entries, [], 'chave ativa fora do catálogo: sem alternativas fabricadas');
    assert.equal(stateUnknown.hasTemplateCatalog, false, 'template ativo inexistente não vira catálogo presente');
    assert.equal(stateUnknown.orphan, true, 'valor da coluna preservado como órfão, nunca descartado');
    // Cortesia de compatibilidade: `isDefault` no catálogo só vale SEM chave
    // explícita — entregue por quem ainda monta tela marcada (nenhuma linha
    // da composição real carrega a marca; ver app.js).
    const markedCatalog = [{ key: 'default', builtin: true }, { key: 'r01tpl', builtin: false, isDefault: true, layouts: LAYOUTS }];
    const stateMarked = moduleLayoutFieldState({ extensionKey: 'articles-latest', record: { moduleLayout: 'compacto' }, layoutColumnConfirmed: true, templateCatalog: markedCatalog });
    assert.deepEqual(stateMarked.entries.map((entry) => entry.name), ['default', 'compacto'], 'isDefault sem chave explícita segue honrado (compatibilidade)');
    const stateKeyWins = moduleLayoutFieldState({ extensionKey: 'articles-latest', record: { moduleLayout: 'compacto' }, layoutColumnConfirmed: true, templateCatalog: markedCatalog, activeTemplateKey: 'default' });
    assert.deepEqual(stateKeyWins.entries, [], 'chave explícita PREVALECE sobre isDefault: builtin sem layouts');
    // Chave explícita vazia/não-string não é chave: cai no caminho tolerante.
    const stateEmptyKey = moduleLayoutFieldState({ extensionKey: 'articles-latest', record: { moduleLayout: 'compacto' }, layoutColumnConfirmed: true, templateCatalog: markedCatalog, activeTemplateKey: '' });
    assert.deepEqual(stateEmptyKey.entries.map((entry) => entry.name), ['default', 'compacto'], 'chave vazia não é template ativo: tolerância mantida');
    // Órfão por TROCA de template ativo: escolha de outro template segue
    // visível "(atual — fora do catálogo)" — preservação, não sumiço.
    const orphanOnSwitch = moduleLayoutFieldState({ extensionKey: 'articles-latest', record: { moduleLayout: 'compacto' }, layoutColumnConfirmed: true, templateCatalog: realCatalog, activeTemplateKey: 'cassiopeia' });
    assert.deepEqual(orphanOnSwitch.entries, [], 'template ativo sem catálogo de layouts: sem alternativas');
    assert.equal(orphanOnSwitch.orphan, true, 'escolha do template anterior segue órfã após a troca');
    const orphanHtml = renderModuleForm({ ...baseForm, layoutState: orphanOnSwitch });
    assert.match(orphanHtml, /<option value="compacto" selected>compacto \(atual — fora do catálogo\)<\/option>/, 'órfão da troca de template permanece opção visível');
  }

  /* ---- 6. composição REAL end-to-end: site com template registrado ativo mostra as alternativas dele ---- */
  {
    const repositories = fixture();
    const service = await registerLayoutTemplate(repositories);
    // siteConfig real da fixture (templateKey 'cassiopeia') → troca pelo
    // template registrado com catálogo de layouts, pelo serviço real
    // (validação "habilite antes de padrão" e ETag inclusos).
    const config = await service.siteConfig.get();
    await service.siteConfig.save({ templateKey: 'r01tpl' }, { etag: config.etag });
    const { catalog: listedCatalog, templateKey: listedKey, styles: listedStyles } = await service.templateStyles.list();
    assert.equal(listedKey, 'r01tpl', 'templateKey da resposta real aponta o site ativo');
    assert.ok(listedCatalog.some((entry) => entry.key === 'r01tpl' && Array.isArray(entry.layouts)), 'catálogo real carrega os layouts do template registrado');
    assert.ok(listedCatalog.every((entry) => !('isDefault' in entry) || entry.isDefault === undefined), 'achado: nenhum entry do catálogo real carrega isDefault');
    assert.ok(listedCatalog[0]?.key === 'default', 'builtin default é o primeiro do catálogo real — palpite por isDefault/primeiro dava ALWAYS o builtin');
    // Módulo com a coluna gravada e a prova explícita; tela pela aplicação real.
    const proven = createAdminService(repositories, { moduleLayoutColumn: true });
    const created = await proven.moduleInstances.create({ title: 'Recentes da home', extensionKey: 'articles-latest', position: 'footer', showTitle: true, assignment: 'all', moduleLayout: 'compacto' });
    const fake = extensionDocument();
    const app = createAdminApplication({ adminService: proven, documentRef: fake.documentRef, autoStart: false });
    await app.router.navigate(`#/moduleInstances/${created.id}`);
    const html = () => fake.documentRef.body.innerHTML;
    assert.match(html(), /name="moduleLayout"/, 'seletor habilitado com a prova');
    assert.match(html(), /<option value="compacto" selected>Recentes compacto<\/option>/, 'escolha da coluna marcada');
    assert.match(html(), /<option value="default">Recentes &lt;b&gt;destacado&lt;\/b&gt;<\/option>/, 'alternativa "default" do template ATIVO presente com rótulo do catálogo escapado');
    assert.doesNotMatch(html(), /<b>destacado</, 'rótulo do catálogo nunca vira HTML');
    assert.ok(!/fora do catálogo/.test(html()), 'escolha presente no catálogo do template ativo não é órfã');
    // Choose another layout from the ACTIVE template and save: column updates.
    fake.field('moduleLayout').value = 'default';
    await fake.find('[data-ext-form="module"]').fire('submit');
    const saved = await proven.moduleInstances.get(created.id);
    assert.equal(saved.moduleLayout, 'default', 'escolha do template ativo gravada na coluna');
  }

  console.log('ok - r01 layout admin módulo: seletor lê UNICAMENTE row.moduleLayout com prova explícita de readback (fail-closed estrito: presença materializada não habilita), settings.moduleLayout nunca lido/exibido/removido e seleção não contamina settings');
}

if (process.argv[1] && import.meta.url === new URL(`file:///${process.argv[1].replace(/\\/g, '/')}`).href) {
  runR01LayoutAdminModuloUiTests().catch((error) => { console.error(error); process.exitCode = 1; });
}
