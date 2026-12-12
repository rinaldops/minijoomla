import assert from 'node:assert/strict';
import { loadXmlGroupParserPorts } from '../scripts/prepare-xml-module-group.js';

/*
 * c3 (rodada d): o validador CSS do preparador aceita Raw apenas como
 * fallback de var(), e o contexto de var() NAO pode vazar de uma validacao
 * rejeitada para a proxima. A mesma instancia de ports (mesma closure de
 * parsers reais) precisa recusar Raw fora de var mesmo logo apos uma
 * rejeicao que interrompeu o walk DENTRO de um var(); fallbacks legitimos
 * continuam aceitos em qualquer ordem. Executada com a closure aprovada
 * tmp/step2/camap-source (a mesma do preparador real); suíte opcional
 * porque exige a closure local presente.
 */
export async function runXmlModuleCssFallbackTests() {
  const ports = await loadXmlGroupParserPorts('tmp/step2/camap-source');

  // Rejeicao dentro de var interrompe o walk antes do leave do var.
  assert.throws(() => ports.validateCss('.x{color:var(--x,url(https://example.invalid))}', 'rejected-in-var.css'),
    /CSS raw\/url\(\)\/@import refused/, 'url() dentro de fallback var e recusado');

  // Com o estado antigo (pilha compartilhada sem limpeza), esta folha seria
  // ACEITA logo apos a rejeicao acima, vazando o contexto de var.
  assert.throws(() => ports.validateCss('.x{--foo:???}', 'raw-after-rejection.css'),
    /CSS raw\/url\(\)\/@import refused/, 'Raw fora de var e recusado mesmo logo apos uma rejeicao dentro de var');

  // Rejeicao continua determinica na mesma instancia.
  assert.throws(() => ports.validateCss('.x{--foo:"arbitrary raw"}', 'raw-literal.css'),
    /CSS raw\/url\(\)\/@import refused/, 'declaracao com Raw fora de var e recusada');
  // 0.22.0: porcentagem numerica no fallback (color-mix do padrao de botoes) e aceita; `%` solto, nao.
  ports.validateCss('.x .y{background:var(--mj-button-hover-bg,color-mix(in srgb,var(--mj-muted,#5f6b7a) 6%,var(--mj-surface,#ffffff)))}', 'percent-in-fallback.css');
  assert.throws(() => ports.validateCss('.x{color:var(--x,%)}', 'bare-percent.css'), /CSS raw\/url\(\)\/@import refused/, '% solto no fallback continua recusado');
  assert.throws(() => ports.validateCss('.x{color:var(--x,a %b)}', 'loose-percent.css'), /CSS raw\/url\(\)\/@import refused/, '% sem numero continua recusado');
  assert.throws(() => ports.validateCss('.x{color:var(--x,var(--y,url(https://example.invalid)))}', 'nested-rejection.css'),
    /CSS raw\/url\(\)\/@import refused/, 'rejeicao em var aninhado continua recusada');

  // Fallbacks legitimos continuam aceitos, antes E depois das rejeicoes.
  ports.validateCss('.x{color:var(--x,#fff);font-family:var(--f,Arial,sans-serif)}', 'legit-before.css');
  ports.validateCss('.x{padding:var(--s,4px 8px)}', 'legit-after.css');
  await ports.check?.();

  // A ordem nao pode alterar o resultado: validar folha boa, rejeitar dentro
  // de var, e validar Raw fora de var novamente.
  ports.validateCss('.x{color:var(--x,#fff)}', 'legit-again.css');
  assert.throws(() => ports.validateCss('.x{color:var(--x,url(https://example.invalid))}', 'rejected-again.css'));
  assert.throws(() => ports.validateCss('.x{--foo:???}', 'raw-final.css'),
    /CSS raw\/url\(\)\/@import refused/, 'ordem das validacoes nao pode criar contexto fantasma');

  console.log('ok - XML CSS fallback: var() acepto com fallback legitimo; rejeicao dentro de var nao vaza contexto para a proxima folha');
}
