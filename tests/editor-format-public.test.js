import assert from 'node:assert/strict';
import { sanitizeHtml, sanitizeEditorHtml } from '../src/libraries/minijoomla/security/sanitize.js';
import { attachRichTextEditor } from '../src/administrator/components/com_minijoomla/editor.js';
import { renderArticle, renderArticleList, renderArticleCard } from '../src/components/com_content/tmpl/article/default.js';
import { renderSearch } from '../src/components/com_finder/tmpl/search/default.js';
import { renderArchive } from '../src/components/com_content/tmpl/archive/default.js';
import { renderCategory } from '../src/components/com_content/tmpl/category/default.js';
import { customHtmlModule } from '../src/modules/mod_custom/mod_custom.js';

/*
 * 0.17.31b — decisões do usuário de 03/12/2026:
 * 1. toda medida de letra é em PT, inclusive no editor;
 * 2. tudo o que é formatado no TinyMCE (tamanho, fonte, cor, alinhamento,
 *    entrelinha, recuo, negrito, itálico) precisa aparecer no site publicado —
 *    os pontos que EXIBEM conteúdo editado no editor (campos richtext e o
 *    parâmetro editor) passam a usar sanitizeEditorHtml; e "Remover
 *    formatação" (removeformat) continua disponível para voltar ao padrão.
 */

const styled = `<span style="font-size: 18pt; color: #e03e2d; font-family: 'times new roman'">vermelho</span>`;
const aligned = `<p style="text-align: center; line-height: 1.5">centralizado</p>`;
const styledSpan = '<span style="font-size: 18pt; color: #e03e2d; font-family: &#39;times new roman&#39;">vermelho</span>';
const alignedP = '<p style="text-align: center; line-height: 1.5">centralizado</p>';

const article = { title: 'Artigo com formatação', alias: 'artigo-formatado', introtext: `${styled}${aligned}`, fulltext: `<p>corpo</p>${aligned}` };
const attack = `<span style="color: url(javascript:alert(1)); position: fixed; behavior: expression(alert(1))">x</span><script>alert(1)</script>`;

export async function runEditorFormatPublicTests() {
  /* 1. Artigo: corpo, introdução e teaser preservam a formatação do editor. */
  {
    const rendered = renderArticle(article);
    assert.ok(rendered.includes(`<div class="article-intro">${styledSpan}${alignedP}</div>`), 'a introdução do artigo preserva tamanho, fonte, cor e alinhamento');
    assert.ok(rendered.includes(`<div class="article-body"><p>corpo</p>${alignedP}</div>`), 'o corpo do artigo preserva a formatação');

    const teaser = renderArticleCard(article);
    assert.ok(teaser.includes(styledSpan), 'o teaser do card preserva o span formatado');
    assert.ok(teaser.includes(alignedP), 'o teaser do card preserva o alinhamento');
    assert.ok(renderArticleList({ items: [article], page: 1, pages: 1 }).includes(styledSpan), 'a listagem preserva a formatação');
    assert.ok(renderArchive({ items: [article], page: 1, pages: 1 }, { year: 2026, month: 3 }).includes(styledSpan), 'o arquivo preserva a formatação');
    const searched = renderSearch('formatação', { items: [article], page: 1, pages: 1, total: 1 }, { highlightQuery: 'formatação' });
    assert.ok(searched.includes(styledSpan), 'a busca preserva a formatação do teaser');
    // 0.17.39: o formato da lista vem do item de menu — o blog sai com articleList=blog.
    const category = renderCategory({ category: { title: 'Cat', alias: 'cat' }, items: [article], page: 1, pages: 1 }, { articleList: 'blog' });
    assert.ok(category.includes(styledSpan), 'o blog da categoria preserva a formatação do teaser');
    console.log('ok - formatação do editor: artigo, teaser, busca, arquivo e categoria preservam tamanho, fonte, cor, alinhamento e entrelinha');
  }

  /* 2. mod_custom exibe o HTML editado no editor com sanitizeEditorHtml. */
  {
    const rendered = customHtmlModule.render({ settings: { html: `${styled}${aligned}` } });
    assert.ok(rendered.includes(styledSpan), 'mod_custom preserva o span formatado');
    assert.ok(rendered.includes(alignedP), 'mod_custom preserva o alinhamento');
    console.log('ok - formatação do editor: mod_custom preserva a formatação gravada no editor');
  }

  /* 3. Ataques continuam fora do site publicado (artigo e mod_custom). */
  {
    const sanitizedAttack = '<span>x</span>';
    const renderedArticle = renderArticle({ title: 'Ataque', alias: 'x', introtext: attack, fulltext: attack });
    assert.ok(!renderedArticle.includes('url(') && !renderedArticle.includes('expression(') && !renderedArticle.includes('position') && !renderedArticle.includes('<script>'), 'ataques caem no artigo');
    assert.ok(renderedArticle.includes(sanitizedAttack), 'sobrou só o texto do span');
    assert.equal(customHtmlModule.render({ settings: { html: attack } }).includes('url('), false, 'ataques caem no mod_custom');
    assert.equal(sanitizeEditorHtml(attack), sanitizedAttack, 'contrato do editor rejeita url(/expression(/position e remove script');
    console.log('ok - formatação do editor: url(, expression(, position e <script> continuam bloqueados');
  }

  /* 4. Conteúdo atual: sem estilo inline, a saída é idêntica à do sanitizeHtml
   * anterior (nenhuma regressão para artigos já publicados). */
  {
    const plain = '<p>Parágrafo com <strong>negrito</strong> e <em>itálico</em>.</p><p><a href="/interno">link</a></p><p>Texto.</p>';
    const rendered = renderArticle({ title: 'T', alias: 't', introtext: plain, fulltext: '' });
    assert.ok(rendered.includes(`<div class="article-intro">${plain}</div>`), 'artigo sem estilo inline sai idêntico');
    assert.ok(renderArticleCard({ title: 'T', alias: 't', introtext: plain }).includes(plain), 'card sem estilo inline sai idêntico');
    assert.equal(customHtmlModule.render({ settings: { html: plain } }).includes(plain), true, 'mod_custom sem estilo inline sai idêntico');
    assert.equal(sanitizeEditorHtml(plain), sanitizeHtml(plain), 'sem estilo inline os dois sanitizadores coincidem');
    console.log('ok - formatação do editor: conteúdo sem estilo inline continua idêntico ao comportamento anterior');
  }

  /* 5. Descrição da categoria continua com sanitizeHtml (texto simples, sem
   * formatação — campo textarea no painel, nunca editado no TinyMCE). */
  {
    const rendered = renderCategory({ category: { title: 'C', alias: 'c', description: `<p style="color: red">desc</p>` }, items: [] });
    assert.ok(rendered.includes('<div class="category-desc"><p>desc</p></div>'), 'descrição de categoria segue sem estilo inline (campo texto simples)');
    console.log('ok - formatação do editor: descrição de categoria (textarea, sem TinyMCE) segue com sanitizeHtml');
  }

  /* 6. Editor em pt e removeformat intacto. */
  {
    const previousTinymce = globalThis.tinymce;
    const previousPreInit = globalThis.tinyMCEPreInit;
    let options;
    try {
      globalThis.tinymce = { init: async (input) => { options = input; }, get: () => null };
      const handle = await attachRichTextEditor('test-editor-format', { vendorBaseUrl: '/vendor/tinymce', loadScript: async () => {} });
      // Decisão de 03/12/2026: toda medida de letra é em pt, inclusive no
      // editor — o px da 0.17.30 veio de um mal-entendido ("14px, 15px"
      // queria dizer pt).
      assert.equal(options.font_size_input_default_unit, 'pt', 'unidade padrão do tamanho digitado é pt');
      const sizes = options.font_size_formats.split(' ');
      for (const size of ['14pt', '15pt', '16pt']) assert.ok(sizes.includes(size), `lista fina inclui ${size}`);
      assert.ok(sizes.every((size) => size.endsWith('pt')), 'a lista fina usa só pt');
      assert.doesNotMatch(options.toolbar, /\bfontsize\b(?!input)/, 'sem a lista fixa de tamanhos');
      assert.match(options.toolbar, /\bfontsizeinput\b/, 'o campo de tamanho digitado permanece');
      // "Voltar ao padrão": removeformat na barra e no menu Formatar; o
      // config nunca substitui formats.removeformat — o padrão do TinyMCE 7
      // remove style/class dos elementos selecionados e desfaz b, strong,
      // em, u, span etc.
      assert.match(options.toolbar, /(^|\s)removeformat(\s|$)/, 'removeformat está na barra');
      assert.equal(options.menubar.includes('format'), true, 'menu Formatar segue presente');
      assert.equal(options.formats, undefined, 'formats não é definido: removeformat usa o padrão do TinyMCE 7');
      await handle.sync();
      handle.destroy();
    } finally {
      if (previousTinymce === undefined) delete globalThis.tinymce;
      else globalThis.tinymce = previousTinymce;
      if (previousPreInit === undefined) delete globalThis.tinyMCEPreInit;
      else globalThis.tinyMCEPreInit = previousPreInit;
    }
    console.log('ok - formatação do editor: tamanho em pt (14pt/15pt/16pt na lista), removeformat na barra e formats padrão do TinyMCE 7');
  }

  console.log('ok - editor 0.17.31b: pt no editor, formatação visível no site (artigo, teaser, busca, arquivo, categoria e mod_custom), ataques bloqueados e conteúdo atual idêntico');
}

if (process.argv[1] && import.meta.url === new URL(`file:///${process.argv[1].replace(/\\/g, '/')}`).href) {
  runEditorFormatPublicTests().catch((error) => { console.error(error); process.exitCode = 1; });
}
