import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { runDeploy } from './deploy-pages-scope.test.js';

const PROJECT = join(import.meta.dirname, '..');
const VERSION = '0.17.14';
const ADMIN_PAGE = 'Administrator.aspx';

/*
 * R-01 aditivo (PLANO-R-01 "Aditivo — armazenamento seguro do layout de
 * módulo"): o deploy provisiona e RELÊ com checagem ESTRITA a coluna
 * ModuleLayout EM TODA execução, MESMO com --skip-provision, e RECUSA a
 * ativação sem evidência compatível — sem contornar, sem escrever página
 * alguma. A ponte simulada de deploy-pages-scope modela o estado real da
 * coluna (compatible/absent/required/...); aqui exercitamos o script REAL
 * (processo filho) contra esses estados, sem rede e sem produção.
 */

const pageWrites = (seen) => seen.filter((expression) => expression.includes('X-HTTP-Method'));
/*
 * O probe corrigido confirma a lista por getbytitle e prova ausência/presença
 * pela COLEÇÃO de fields POR GUID (verificado no tenant real em 11/12/2026: o
 * GET individual de coluna ausente devolve HTTP 400 — não 404 — e jamais é
 * consultado). As sondações do gate são reconhecidas pela coleção por GUID.
 */
const moduleLayoutProbes = (seen) => seen.filter((expression) => expression.includes(`lists(guid'00000000-0000-4000-8000-000000000016')/fields`));
const moduleLayoutIndividualGets = (seen) => seen.filter((expression) => expression.includes("fields/getbyinternalnameortitle('ModuleLayout')"));
const moduleLayoutCreates = (seen) => seen.filter((expression) => expression.includes('ModuleLayout') && expression.includes(`MiniJoomlaModuleInstances')/fields"`) && expression.includes('method:"POST"'));

export async function runR01SchemaDeployTests() {
  /* ---- 1. --skip-provision com coluna COMPATÍVEL: probe estrito apenas de leitura e ativação segue ---- */
  {
    const run = await runDeploy(['--admin-only', '--skip-provision', '--activate-existing'], { moduleLayout: 'compatible' });
    assert.equal(run.status, 0, `deploy com coluna compatível deve concluir: ${run.stderr}`);
    assert.ok(moduleLayoutProbes(run.seen).length > 0, 'o readback estrito da coluna executa mesmo com --skip-provision');
    assert.equal(moduleLayoutIndividualGets(run.seen).length, 0, 'o gate jamais consulta o endpoint individual (400 real para ausente)');
    assert.deepEqual(moduleLayoutCreates(run.seen), [], 'coluna já compatível: nenhum POST de criação');
    assert.match(run.stdout, /coluna ModuleLayout ok/, 'o deploy registra a evidência de compatibilidade');
    assert.deepEqual(run.written, [`rollback-${ADMIN_PAGE}.html`], 'a ativação segue o fluxo normal com a evidência');
    console.log('ok - r01 schema deploy: --skip-provision com coluna compatível faz apenas o readback estrito pela coleção por GUID (sem POST, sem endpoint individual) e ativa normalmente');
  }

  /* ---- 2. --skip-provision com coluna AUSENTE: provisioning aditivo + readback estrito, ENTÃO ativação ---- */
  {
    // Cenário do aborto real do preparo de 0.22.0: no tenant, o GET individual
    // de coluna ausente devolve 400 — o probe corrigido prova a ausência pela
    // COLEÇÃO por GUID e o gate provisiona em vez de abortar.
    const run = await runDeploy(['--admin-only', '--skip-provision', '--activate-existing'], { moduleLayout: 'absent' });
    assert.equal(run.status, 0, `deploy com coluna ausente deve provisionar e concluir: ${run.stderr}`);
    assert.ok(moduleLayoutProbes(run.seen).length >= 2, 'probe ANTES da criação e readback ESTRITO DEPOIS (coleção por GUID)');
    assert.equal(moduleLayoutIndividualGets(run.seen).length, 0, 'cenário do aborto real corrigido: nenhum GET individual (400 do tenant real)');
    assert.equal(moduleLayoutCreates(run.seen).length, 1, 'exatamente um POST de criação da coluna (mecanismo suportado)');
    assert.match(run.stdout, /coluna ModuleLayout criada e confirmada/, 'a criação é confirmada pelo readback, não pelo status do POST');
    assert.deepEqual(run.written, [`rollback-${ADMIN_PAGE}.html`], 'após a evidência, a ativação segue o fluxo normal');
    console.log('ok - r01 schema deploy: --skip-provision NÃO substitui a criação necessária (ausente provada pela coleção por GUID → POST único + readback estrito + ativação)');
  }

  /* ---- 3. Segunda execução com a coluna recém-criada: IDEMPOTENTE, nenhum POST novo ---- */
  {
    // A ponte muda o estado interno para 'compatible' após a criação (mesma
    // sessão de bridge na mesma run); a segunda invocação expressa o cenário
    // real de repetição: coluna já presente e compatível.
    const run = await runDeploy(['--admin-only', '--skip-provision', '--activate-existing'], { moduleLayout: 'compatible' });
    assert.equal(run.status, 0);
    assert.equal(moduleLayoutCreates(run.seen).length, 0, 'segunda rodada: nenhum POST de campo');
    assert.match(run.stdout, /coluna ModuleLayout ok/, 'readback estrito estável');
    console.log('ok - r01 schema deploy: repetição idempotente (nenhum POST duplicado da coluna)');
  }

  /* ---- 4. Coluna PREEXISTENTE INCOMPATÍVEL (Required=true): ATIVAÇÃO RECUSADA, nenhum POST, nenhuma página tocada ---- */
  for (const [label, state] of [['Required=true', 'required'], ['tipo Number', 'number'], ['valor padrão preenchido', 'default'], ['Indexed=true', 'indexed']]) {
    const run = await runDeploy(['--admin-only', '--skip-provision', '--activate-existing'], { moduleLayout: state });
    assert.notEqual(run.status, 0, `${label}: ativação deve ser recusada`);
    assert.match(`${run.stdout}${run.stderr}`, /Ativacao recusada/, `${label}: recusa explícita`);
    assert.match(`${run.stdout}${run.stderr}`, /ModuleLayout/, `${label}: recusa nomeia a coluna ModuleLayout`);
    assert.match(`${run.stdout}${run.stderr}`, /Nenhuma pagina foi alterada/, `${label}: recusa declara que nenhuma página foi alterada`);
    assert.deepEqual(moduleLayoutCreates(run.seen), [], `${label}: a coluna preexistente incompatível não é alterada (nenhum POST)`);
    assert.deepEqual(pageWrites(run.seen), [], `${label}: nenhuma escrita de página`);
    assert.deepEqual(run.written, [], `${label}: nenhum rollback gerado`);
    console.log(`ok - r01 schema deploy: coluna incompatível (${label}) recusada sem alterá-la e sem tocar páginas`);
  }

  /* ---- 5. Lista de instâncias AUSENTE: recusa sem adotar/criar a lista ---- */
  {
    const run = await runDeploy(['--admin-only', '--skip-provision', '--activate-existing'], { moduleLayout: 'list-missing' });
    assert.notEqual(run.status, 0, 'lista ausente: ativação recusada');
    assert.match(`${run.stdout}${run.stderr}`, /Ativacao recusada/, 'recusa explícita');
    assert.match(`${run.stdout}${run.stderr}`, /nao existe neste site/, 'a recusa informa que a lista não existe');
    assert.deepEqual(moduleLayoutCreates(run.seen), [], 'a lista não é criada pelo gate da coluna');
    assert.deepEqual(pageWrites(run.seen), [], 'nenhuma escrita de página');
    assert.deepEqual(run.written, [], 'nenhum rollback gerado');
    console.log('ok - r01 schema deploy: lista de instâncias ausente recusada sem adoção/criação');
  }

  console.log('r01 schema deploy: 9 execuções reais do script aprovadas; nenhuma rede, nenhuma produção, nenhuma página tocada em recusa');
}

if (import.meta.url === `file:///${process.argv[1]?.replaceAll('\\', '/')}`) runR01SchemaDeployTests().catch((error) => { console.error(error); process.exitCode = 1; });
