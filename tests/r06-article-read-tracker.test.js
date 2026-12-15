import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArticleReadTracker } from '../src/libraries/minijoomla/application/article-read-tracker.js';

const fixedTime = '2026-12-14T12:34:56.789Z';
const descriptor = (authorId = 37, articleAlias = 'guia') => ({
  indexName: 'authorArticle', fields: ['AuthorId', 'ArticleAlias'], effective: true,
  appliedLimit: 2, filter: { AuthorId: authorId, ArticleAlias: articleAlias }
});
const result = (items = [], authorId = 37, articleAlias = 'guia') => ({ items, complete: true, truncated: false, descriptor: descriptor(authorId, articleAlias) });

export async function runR06ArticleReadTrackerTests() {
  const rows = [];
  const writes = [];
  let reads = 0;
  const port = {
    findByAuthorArticle: async ({ authorId, articleAlias, limit, filter, index }) => {
      reads++;
      assert.equal(limit, 2);
      assert.deepEqual(filter, { AuthorId: authorId, ArticleAlias: articleAlias });
      assert.equal(index.name, 'authorArticle');
      assert.deepEqual([...index.fields], ['AuthorId', 'ArticleAlias']);
      return result(rows.filter(row => row.authorId === authorId && row.articleAlias === articleAlias), authorId, articleAlias);
    },
    create: async payload => {
      writes.push(payload);
      const item = { id: rows.length + 1, ...payload, authorId: 37 };
      rows.push(item);
      return { id: item.id };
    },
    readback: async id => rows.find(row => row.id === id)
  };
  const tracker = createArticleReadTracker({ reads: port, session: { id: 37, name: 'Leitor' }, now: () => new Date(fixedTime) });

  let releaseQuery;
  const gate = new Promise(resolve => { releaseQuery = resolve; });
  const initialQuery = port.findByAuthorArticle;
  port.findByAuthorArticle = async (...args) => { await gate; return initialQuery(...args); };
  const first = tracker.record({ route: '/article/guia' });
  const concurrent = tracker.record({ route: '/article/guia' });
  releaseQuery();
  const [one, two] = await Promise.all([first, concurrent]);
  assert.equal(one.status, 'recorded');
  assert.deepEqual(two, one, 'local inflight deduplicates overlapping submissions');
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0], { title: 'guia', articleAlias: 'guia', dataLeitura: fixedTime });
  assert.ok(!Object.hasOwn(writes[0], 'authorId') && !Object.hasOwn(writes[0], 'AuthorId')
    && !Object.hasOwn(writes[0], 'PessoaId') && !Object.hasOwn(writes[0], 'Author'));

  const reread = await tracker.record({ route: '/article/guia' });
  assert.equal(reread.status, 'duplicate');
  assert.equal(writes.length, 1, 'a reread must not update timestamp or create another line');
  assert.equal(reads, 2);

  const hostile = await tracker.record({ route: '/article/guia?x=1' });
  assert.equal(hostile.reason, 'invalid-input');
  assert.equal((await tracker.record({ route: '/Article/guia' })).reason, 'invalid-input');
  assert.equal((await tracker.record({ route: '/article/%67uia' })).reason, 'invalid-input');
  assert.equal((await tracker.record({ route: `/article/${'a'.repeat(120)}` })).reason, 'invalid-input');
  assert.equal((await tracker.record({ route: '/article/guia', AuthorId: 9 })).reason, 'invalid-input');
  assert.equal(writes.length, 1);

  let generated;
  const capped = createArticleReadTracker({
    reads: { ...port, findByAuthorArticle: async ({ authorId, articleAlias }) => result([], authorId, articleAlias), create: async payload => { generated = payload; return { id: 88 }; }, readback: async () => ({ id: 88, AuthorId: 37, Title: generated.title, ArticleAlias: generated.articleAlias, DataLeitura: generated.dataLeitura }) },
    session: { id: 37, name: 'Conta' }, now: () => new Date(fixedTime)
  });
  assert.equal((await capped.record({ route: '/article/limite' })).status, 'recorded');

  let createAttempts = 0;
  const uncertain = createArticleReadTracker({ reads: {
    findByAuthorArticle: async ({ authorId, articleAlias }) => result([], authorId, articleAlias),
    create: async payload => { createAttempts++; assert.ok(!Object.keys(payload).some(key => /author|pessoa/i.test(key))); throw new Error('transport timeout after dispatch'); },
    readback: async () => { throw new Error('should not read after lost receipt'); }
  }, session: { id: 37, name: 'Leitor' }, now: () => new Date(fixedTime) });
  assert.equal((await uncertain.record({ route: '/article/incerta' })).status, 'uncertain');
  assert.equal(createAttempts, 1, 'uncertain write is not retried');

  const badIndex = createArticleReadTracker({ reads: {
    ...port,
    findByAuthorArticle: async ({ authorId, articleAlias }) => ({ ...result([], authorId, articleAlias), descriptor: { ...descriptor(authorId, articleAlias), effective: false } }),
    create: async () => { throw new Error('must fail closed'); }
  }, session: { id: 37, name: 'Leitor' } });
  assert.equal((await badIndex.record({ route: '/article/sem-indice' })).reason, 'query-unproven');

  const mismatched = createArticleReadTracker({ reads: {
    findByAuthorArticle: async ({ authorId, articleAlias }) => result([], authorId, articleAlias), create: async () => ({ id: 9 }),
    readback: async () => ({ id: 9, AuthorId: 38, ArticleAlias: 'cruzado', Title: 'X', DataLeitura: fixedTime })
  }, session: { id: 37, name: 'Leitor' }, now: () => new Date(fixedTime) });
  const receipt = await mismatched.record({ route: '/article/cruzado' });
  assert.equal(receipt.status, 'uncertain');
  assert.equal(receipt.reason, 'author-mismatch');

  let adversarialWrites = 0;
  const adversarialPort = (findByAuthorArticle) => ({
    findByAuthorArticle,
    create: async () => { adversarialWrites++; return { id: 1 }; },
    readback: async () => ({ id: 1, AuthorId: 37, Title: 'alvo', ArticleAlias: 'alvo', DataLeitura: fixedTime })
  });
  const threeItems = createArticleReadTracker({ reads: adversarialPort(async ({ authorId, articleAlias }) => result([
    { AuthorId: authorId, ArticleAlias: articleAlias },
    { AuthorId: authorId, ArticleAlias: articleAlias },
    { AuthorId: authorId, ArticleAlias: articleAlias }
  ], authorId, articleAlias)), session: { id: 37, name: 'Conta' } });
  assert.equal((await threeItems.record({ route: '/article/alvo' })).reason, 'query-unproven', 'more rows than the requested cap must not count as dedupe evidence');
  assert.equal(adversarialWrites, 0);

  const missingIndex = createArticleReadTracker({ reads: adversarialPort(async () => ({ items: [], complete: true, truncated: false })), session: { id: 37, name: 'Conta' } });
  assert.equal((await missingIndex.record({ route: '/article/alvo' })).reason, 'query-unproven');
  const missingScope = createArticleReadTracker({ reads: adversarialPort(async ({ authorId, articleAlias }) => ({
    items: [], complete: true, truncated: false,
    descriptor: { indexName: 'authorArticle', fields: ['AuthorId', 'ArticleAlias'], effective: true, appliedLimit: 2, filter: { AuthorId: authorId, ArticleAlias: 'outro' } }
  })), session: { id: 37, name: 'Conta' } });
  assert.equal((await missingScope.record({ route: '/article/alvo' })).reason, 'query-unproven');
  const incomplete = createArticleReadTracker({ reads: adversarialPort(async ({ authorId, articleAlias }) => ({
    ...result([], authorId, articleAlias), complete: false
  })), session: { id: 37, name: 'Conta' } });
  assert.equal((await incomplete.record({ route: '/article/alvo' })).reason, 'query-unproven');
  const stringSession = createArticleReadTracker({ reads: adversarialPort(async () => result()), session: { id: '37', name: 'Conta' } });
  assert.deepEqual(await stringSession.record({ route: '/article/alvo' }), { status: 'unavailable', reason: 'no-session' });
  const fractionalSession = createArticleReadTracker({ reads: adversarialPort(async () => result()), session: { id: 37.5, name: 'Conta' } });
  assert.deepEqual(await fractionalSession.record({ route: '/article/alvo' }), { status: 'unavailable', reason: 'no-session' });
}

test('article read tracker contracts and adversarial cases', runR06ArticleReadTrackerTests);
