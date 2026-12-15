/* Contrato autocontido do módulo camap-v3-hero. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { renderHero, heroModule } from '../../../../src/modules/mod_banner_hero/mod_banner_hero.js';

export async function runHeroTests() {
  const css = await readFile(new URL('../../../../src/media/mod_banner_hero/css/hero.css', import.meta.url), 'utf8');
  const empty = renderHero();
  assert.equal(empty, '<section class="camap-v3-hero"><div class="camap-v3-hero__copy"></div><span class="camap-v3-hero__divider" aria-hidden="true"></span></section>');
  assert.doesNotMatch(empty, /placeholder|__media|Imagem institucional/);

  const order = renderHero({
    kicker: 'CAMAP-AGP',
    title: 'Bacia de Campos e Espírito Santo',
    rotatingWords: 'Águas Profundas|Atuação Offshore',
    lead: 'Gestão do ciclo de vida dos poços.',
    actionLabel: 'Nossa estrutura',
    actionUrl: 'https://petrobrasbr.sharepoint.com/teams/camap-agp/SitePages/Default.aspx#/category/estrutura?layout=list',
    actionIcon: '→',
    image: '/media/hero.jpg',
    imageAlt: 'Sonda offshore'
  });
  const positions = [
    order.indexOf('camap-v3-hero__kicker'),
    order.indexOf('camap-v3-hero__title'),
    order.indexOf('camap-v3-hero__rotating'),
    order.indexOf('camap-v3-hero__lead'),
    order.indexOf('camap-v3-hero__actions')
  ];
  assert.ok(positions.every((position) => position >= 0));
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b), 'the CTA follows the four text lines');
  assert.match(order, /href="https:\/\/petrobrasbr\.sharepoint\.com\/teams\/camap-agp\/SitePages\/Default\.aspx#\/category\/estrutura\?layout=list"/);
  assert.match(order, /Nossa estrutura<span aria-hidden="true">→<\/span>/);
  assert.match(order, /<img class="camap-v3-hero__image" src="\/media\/hero\.jpg" alt="Sonda offshore">/);

  const jsonWords = renderHero({ rotatingWords: '["Águas Profundas","Atuação Offshore"]' });
  assert.match(jsonWords, /data-camap-v3-hero-words="\[&quot;Águas Profundas&quot;,&quot;Atuação Offshore&quot;\]"/, 'rotation accepts a JSON array string');
  assert.match(jsonWords, /data-camap-v3-hero-word>Águas Profundas<\/span>/);
  const arrayWords = renderHero({ rotatingWords: ['A', 'A', 'B'] });
  assert.match(arrayWords, /data-camap-v3-hero-words="\[&quot;A&quot;,&quot;A&quot;,&quot;B&quot;\]"/, 'rotation accepts arrays and keeps duplicate values');
  const emptyWords = renderHero({ rotatingWords: ['  ', '', ' Só palavra ', null] });
  assert.match(emptyWords, /<span class="camap-v3-hero__rotating-word">Só palavra<\/span>/, 'empty rotation values are trimmed and discarded');
  assert.doesNotMatch(emptyWords, /data-camap-v3-hero-words|rotating-wrap/);
  const escapedWords = renderHero({ rotatingWords: ['<img src=x onerror="x">', 'x'] });
  assert.doesNotMatch(escapedWords, /<img src=x/);
  assert.match(escapedWords, /&lt;img src=x onerror=&quot;x&quot;&gt;/, 'rotation text and serialized attribute are escaped');

  const actionWithoutIcon = renderHero({ actionLabel: 'Ir', actionUrl: 'https://example.com/path#section' });
  assert.match(actionWithoutIcon, /href="https:\/\/example\.com\/path#section">Ir<span aria-hidden="true">→<\/span><\/a>/, 'an omitted icon uses the module default');
  const actionWithEmptyIcon = renderHero({ actionLabel: 'Ir', actionUrl: 'https://example.com/path#section', actionIcon: '' });
  assert.match(actionWithEmptyIcon, /href="https:\/\/example\.com\/path#section">Ir<\/a>/, 'an explicitly empty panel value removes the icon');
  assert.doesNotMatch(actionWithEmptyIcon, /<span aria-hidden="true">/);
  const escapedIcon = renderHero({ actionLabel: 'Ir', actionUrl: 'https://example.com', actionIcon: '<&"' });
  assert.match(escapedIcon, /<span aria-hidden="true">&lt;&amp;&quot;<\/span>/);
  assert.match(renderHero({ actionLabel: 'Ir', actionUrl: 'https://example.com', actionIcon: '  ' }), /href="https:\/\/example\.com">Ir<\/a>/, 'a whitespace-only icon is omitted');
  const unsafeAction = renderHero({ actionLabel: 'Ir', actionUrl: 'javascript:alert(1)' });
  assert.doesNotMatch(unsafeAction, /javascript:|camap-v3-hero__actions/);
  assert.doesNotMatch(renderHero({ actionLabel: '   ', actionUrl: 'https://example.com' }), /camap-v3-hero__actions/, 'a blank trimmed label omits the CTA');
  const maliciousAction = renderHero({
    actionLabel: '<img src=x onerror="alert(1)">',
    actionUrl: 'https://example.com/?q="x"&next=ok'
  });
  assert.match(maliciousAction, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/, 'action label is escaped');
  assert.match(maliciousAction, /href="https:\/\/example\.com\/\?q=&quot;x&quot;&amp;next=ok"/, 'URL attribute quotes and ampersands are escaped');
  assert.doesNotMatch(maliciousAction, /<img| href="[^"]*" onmouseover=/, 'untrusted action values cannot create markup or attributes');

  const unsafeImageAndEmpty = renderHero({ image: '', actionLabel: '', actionUrl: '' });
  assert.doesNotMatch(unsafeImageAndEmpty, /__media|placeholder|Imagem institucional/);
  assert.doesNotMatch(renderHero({ image: 'javascript:alert(1)' }), /__media|placeholder|javascript:/);

  assert.equal(heroModule.name, 'mod_banner_hero');
  assert.equal(typeof heroModule.render, 'function');
  assert.equal(heroModule.settings.position, 'hero');
  assert.equal(heroModule.settings.actionIcon, '→');
  assert.equal(heroModule.settingsSchema.actionIcon, 'string');
  const manifest = JSON.parse(await readFile(new URL('./manifest.original.json', import.meta.url), 'utf8'));
  assert.equal(manifest.key, 'camap-v3-hero');
  assert.equal(manifest.type, 'Module');
  assert.equal(manifest.entryPointUrl, './module.js');
  assert.equal(manifest.version, '0.4.0');
  assert.deepEqual(manifest.params.map((param) => param.name).sort(), Object.keys(heroModule.settingsSchema).sort());
  assert.deepEqual(manifest.params.find((param) => param.name === 'actionIcon'), {
    name: 'actionIcon', type: 'text', label: 'Ícone do botão (opcional)', default: '→'
  });

  assert.match(css, /\.camap-v3-hero\s*\{[^}]*padding:\s*clamp\(38px,6vw,77px\)\s+clamp\(24px,5vw,72px\)\s*;/, 'root padding keeps x and scales y by 1.2');
  assert.match(css, /\.camap-v3-hero\s*\{[^}]*display:\s*flex[^}]*flex-direction:\s*column[^}]*justify-content:\s*center/, 'root centers the copy vertically in the taller hero');
  assert.match(css, /\.camap-v3-hero\s*\{[^}]*min-height:\s*clamp\(336px,32vw,504px\)/, 'root min-height scales by 1.2');
  assert.match(css, /\.camap-v3-hero \.camap-v3-hero__copy\s*\{[^}]*max-width:41rem/, 'copy column scales by 1.2 so the title wraps at the same points');
  assert.match(css, /\.camap-v3-hero \.camap-v3-hero__title\s*\{[^}]*font-size:\s*clamp\(32px,4vw,48px\)/);
  assert.match(css, /\.camap-v3-hero \.camap-v3-hero__rotating-word\s*\{[^}]*font-size:\s*clamp\(32px,4vw,48px\)/);
  const heroTitleRule = css.match(/\.camap-v3-hero \.camap-v3-hero__title\s*\{([^}]*)\}/)?.[1] ?? '';
  const heroRotatingWordRule = css.match(/\.camap-v3-hero \.camap-v3-hero__rotating-word\s*\{([^}]*)\}/)?.[1] ?? '';
  const heroTitleSize = heroTitleRule.match(/font-size:\s*([^;]+);/)?.[1]?.trim();
  const heroRotatingWordSize = heroRotatingWordRule.match(/font-size:\s*([^;]+);/)?.[1]?.trim();
  const categoryCardsCss = await readFile(new URL('../../../../src/media/mod_category_cards/css/category-cards.css', import.meta.url), 'utf8');
  const cardsHeadingSize = categoryCardsCss.match(/\.camap-v3-category-cards__heading\s*\{([^}]*)\}/)?.[1]?.match(/font-size:\s*([^;]+);/)?.[1]?.trim();
  assert.equal(heroTitleSize, cardsHeadingSize, 'hero title font-size matches the home section headings');
  assert.equal(heroRotatingWordSize, cardsHeadingSize, 'hero rotating word font-size matches the home section headings');
  assert.match(css, /\.camap-v3-hero\s*\{[^}]*font-family:\s*var\(--camap-font-body,'DM Sans',Arial,sans-serif\)/);
  assert.match(css, /\.camap-v3-hero \.camap-v3-hero__lead\s*\{[^}]*font-family:\s*var\(--camap-font-body,'DM Sans',Arial,sans-serif\)/);
  for (const selector of ['__kicker', '__title', '__rotating-word']) {
    const rule = css.match(new RegExp(`\\.camap-v3-hero \\.camap-v3-hero${selector}[^\\{]*\\{([^}]*)\\}`))?.[1] ?? '';
    assert.match(rule, /font-family:\s*var\(--camap-font-display,Manrope,Arial,sans-serif\)/, `${selector} uses display font token`);
  }
  assert.match(css, /\.camap-v3-hero \.camap-v3-hero__title\s*\{[^}]*letter-spacing:-\.035em/);
  assert.match(css, /\.camap-v3-hero \.camap-v3-hero__rotating-word\s*\{[^}]*letter-spacing:-\.035em/);
  assert.match(css, /\.camap-v3-hero \.camap-v3-hero__media\s*\{[^}]*z-index:0/);
  assert.match(css, /\.camap-v3-hero::before\s*\{[^}]*z-index:1[^}]*linear-gradient\(90deg,rgba\(0,45,64,\.97\) 0%,rgba\(0,61,79,\.82\) 39%,rgba\(0,38,54,\.05\) 72%\),linear-gradient\(0deg,rgba\(0,31,43,\.5\),rgba\(0,0,0,0\) 50%\)/);
  assert.match(css, /\.camap-v3-hero \.camap-v3-hero__copy\s*\{[^}]*z-index:2/);
  assert.match(css, /\.camap-v3-hero \.camap-v3-hero__kicker\s*\{[^}]*color:#fff/);
  assert.match(css, /\.camap-v3-hero \.camap-v3-hero__title\s*\{[^}]*color:#fff/);
  assert.match(css, /\.camap-v3-hero \.camap-v3-hero__rotating-word\s*\{[^}]*color:var\(--camap-yellow,#f9c623\)/);
  assert.match(css, /\.camap-v3-hero \.camap-v3-hero__lead\s*\{[^}]*color:#fff/);
  assert.match(css, /\.camap-v3-hero \.camap-v3-hero__action\s*\{[^}]*gap:10px[^}]*padding:8px 14px[^}]*font-size:var\(--mj-button-font-size,\.8125rem\)[^}]*font-weight:var\(--mj-button-font-weight,700\)[^}]*line-height:18px/);
  assert.match(css, /\.camap-v3-hero \.camap-v3-hero__actions\{margin:28px 0 0\}/);
  assert.match(css, /@media\(max-width:920px\)\{\s*\.camap-v3-hero\{min-height:clamp\(320px,58vw,460px\);padding:32px 24px\}/);
  assert.doesNotMatch(css, /!important|\.camap-v3-hero\.camap-v3-hero/);

  console.log('camap-v3-hero: renderer/manifesto, rotação JSON/array/duplicatas/vazios/escape, label/URL seguros, actionIcon, ausência de placeholder e contratos essenciais do CSS próprio.');
}
