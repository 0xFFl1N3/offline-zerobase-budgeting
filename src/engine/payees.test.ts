import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fillFromPayee, importSuggestion, payeeKey, payeeMemory, rememberedCategory, suggestPayees } from './payees.ts';
import type { BudgetState, Transaction } from './types.ts';

let n = 0;
const tx = (payee: string, date: string, amount: number, categoryId: string | null, extra: Partial<Transaction> = {}): Transaction => ({
  id: `t${++n}`, accountId: 'a', date, payee, categoryId, memo: '', amount, transferAccountId: null, ...extra,
});
const state = (transactions: Transaction[]): BudgetState => ({
  accounts: [{ id: 'a', name: 'Checking', type: 'checking', openingBalance: 0, sortOrder: 0, closed: false }],
  groups: [{ id: 'g', name: 'G', sortOrder: 0, archived: false }],
  categories: [
    { id: 'groc', groupId: 'g', name: 'Groceries', sortOrder: 0, archived: false },
    { id: 'eat', groupId: 'g', name: 'Eating out', sortOrder: 1, archived: false },
    { id: 'old', groupId: 'g', name: 'Old', sortOrder: 2, archived: true },
  ],
  goals: [], monthlyBudgets: [], recurring: [], transactions,
});

test('payees are the same regardless of case and spacing', () => {
  assert.equal(payeeKey('  REWE   Markt '), payeeKey('rewe markt'));
});

test('the memory keeps the last category, kind, spelling and how often a payee was used', () => {
  const m = payeeMemory(state([
    tx('rewe', '2026-01-02', -1000, 'eat'),
    tx('REWE', '2026-03-01', -2000, 'groc'),
    tx('Rewe', '2026-02-01', -500, 'eat'),
    tx('Employer', '2026-03-28', 260000, null),
  ]));
  assert.deepEqual(m.get('rewe'), { name: 'REWE', count: 3, lastDate: '2026-03-01', kind: 'outflow', categoryFor: { outflow: 'groc', inflow: null }, recent: { outflow: ['groc', 'eat', 'eat'], inflow: [] } });
  assert.equal(m.get('employer')!.kind, 'inflow');
});

test('plain transfers and empty payees are not remembered; debt payments are; a split keeps the earlier category', () => {
  const m = payeeMemory(state([
    tx('Savings', '2026-01-28', -30000, null, { transferAccountId: 'b' }),
    tx('TV financing', '2026-01-15', -5000, 'tv', { transferAccountId: 'debt' }),
    tx('  ', '2026-01-03', -100, 'groc'),
    tx('Amazon', '2026-01-10', -2000, 'eat'),
    tx('Amazon', '2026-01-24', -5000, null, { splits: [{ categoryId: 'groc', amount: -2000 }, { categoryId: 'eat', amount: -3000 }] }),
  ]));
  assert.deepEqual([...m.keys()].sort(), ['amazon', 'tv financing']);
  assert.equal(m.get('amazon')!.categoryFor.outflow, 'eat');
  assert.equal(m.get('tv financing')!.categoryFor.outflow, 'tv');
});

test('purchases and refunds remember their categories separately', () => {
  const m = payeeMemory(state([tx('REWE', '2026-01-02', -1000, 'groc'), tx('REWE', '2026-01-05', 250, 'eat')]));
  assert.deepEqual(m.get('rewe')!.categoryFor, { outflow: 'groc', inflow: 'eat' });
  assert.equal(m.get('rewe')!.kind, 'inflow');
});

test('an archived category is skipped for the one used before it; a missing one is not offered', () => {
  const s = state([tx('A', '2026-01-01', -1, 'eat'), tx('A', '2026-02-01', -1, 'old'), tx('B', '2026-01-01', -1, 'deleted'), tx('C', '2026-01-01', -1, 'groc')]);
  const m = payeeMemory(s);
  assert.equal(rememberedCategory(s, m.get('a')), 'eat');
  assert.equal(rememberedCategory(s, m.get('b')), null);
  assert.equal(rememberedCategory(s, m.get('c')), 'groc');
});

test('suggestions: starting with the text first, then containing it, most used first', () => {
  const m = payeeMemory(state([
    tx('Aldi Süd', '2026-01-01', -1, 'groc'),
    tx('REWE', '2026-01-02', -1, 'groc'), tx('REWE', '2026-01-09', -1, 'groc'),
    tx('Reformhaus', '2026-01-03', -1, 'groc'),
    tx('Café Klatsch', '2026-01-04', -1, 'eat'),
  ]));
  assert.deepEqual(suggestPayees(m, 're').map((p) => p.name), ['REWE', 'Reformhaus']);
  assert.deepEqual(suggestPayees(m, 'a').map((p) => p.name), ['Aldi Süd', 'Café Klatsch', 'Reformhaus']);
  assert.deepEqual(suggestPayees(m, ''), []);
  assert.deepEqual(suggestPayees(m, 'rewe'), [], 'nothing to suggest when the name is complete');
  assert.equal(suggestPayees(m, 'e', 2).length, 2);
});

test('choosing a payee fills the category and kind from last time, but never over a chosen category', () => {
  const s = state([tx('REWE', '2026-01-02', -1000, 'groc'), tx('Employer', '2026-01-28', 260000, null), tx('Old shop', '2026-01-03', -100, 'old')]);
  const m = payeeMemory(s);
  const empty = { kind: 'outflow' as const, categoryId: null, split: false };
  assert.deepEqual(fillFromPayee(s, empty, m.get('rewe')!), { categoryId: 'groc' });
  assert.deepEqual(fillFromPayee(s, empty, m.get('employer')!), { kind: 'inflow' });
  assert.deepEqual(fillFromPayee(s, { ...empty, categoryId: 'eat' }, m.get('rewe')!), {}, 'a chosen category stays');
  assert.deepEqual(fillFromPayee(s, { ...empty, split: true }, m.get('rewe')!), {}, 'a split stays');
  assert.deepEqual(fillFromPayee(s, { ...empty, kind: 'transfer' }, m.get('rewe')!), {});
  assert.deepEqual(fillFromPayee(s, empty, m.get('old shop')!), {}, 'an archived category is not filled in');
});

test('the import fills in a category only when it clearly leads among the latest ten', () => {
  const days = (n: number, cat: string, payee = 'REWE') => Array.from({ length: n }, (_, i) => tx(payee, `2026-0${1 + Math.floor(i / 28)}-${String(1 + (i % 28)).padStart(2, '0')}`, -1000, cat));
  const suggest = (list: ReturnType<typeof tx>[], payee = 'REWE') => importSuggestion(payeeMemory(state(list)), payee, -1);

  assert.deepEqual(suggest([]), { categoryId: null, sureness: 'none', counts: [] }, 'a new payee');
  assert.equal(suggest(days(3, 'groc')).sureness, 'clear');

  // 9 shopping trips and one birthday: still groceries, but marked as having had another category.
  const rewe = [...days(9, 'groc'), tx('REWE', '2026-01-15', -4000, 'gifts')];
  assert.deepEqual(suggest(rewe), { categoryId: 'groc', sureness: 'mostly', counts: [{ categoryId: 'groc', count: 9 }, { categoryId: 'gifts', count: 1 }] });

  // Amazon, sometimes household, sometimes books: nothing filled in.
  const amazon = [...days(3, 'eat', 'Amazon'), ...days(2, 'books', 'Amazon')];
  const a = suggest(amazon, 'Amazon');
  assert.deepEqual([a.categoryId, a.sureness, a.counts.map((c) => c.count)], [null, 'mixed', [3, 2]]);

  assert.equal(suggest([tx('Shop', '2026-01-01', -1, 'a'), tx('Shop', '2026-01-02', -1, 'b')], 'Shop').sureness, 'mixed', 'two that differ');
  // Only the latest ten count: an old one-off drops out.
  const later = [tx('REWE', '2025-01-01', -4000, 'gifts'), ...days(10, 'groc')];
  assert.equal(suggest(later).sureness, 'clear');
});
