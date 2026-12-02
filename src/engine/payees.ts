/**
 * What the app remembers about payees, worked out from the transactions (nothing is stored for it), so it is
 * right after an import, an undo or a restore.
 */
import { archivedCategoryIds } from './budget.ts';
import type { BudgetState } from './types.ts';

export interface PayeeInfo {
  /** As written the last time it was used. */
  name: string;
  /** How often it was used. */
  count: number;
  lastDate: string;
  /** Whether the last transaction was money in or out. */
  kind: 'inflow' | 'outflow';
  /**
   * The category last used for money out and for money in (a refund), from transactions with exactly one category
   * that is still active. Splits and uncategorized transactions leave it as it was.
   */
  categoryFor: { outflow: string | null; inflow: string | null };
  /** The categories of the last RECENT such transactions, newest first, for the bank import's suggestion. */
  recent: { outflow: string[]; inflow: string[] };
}

/** How many of a payee's latest categorized transactions the bank import looks at. */
export const RECENT = 10;

/** Payees are the same when they only differ in case or spacing. */
export const payeeKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLocaleLowerCase();

/**
 * Every payee, by payeeKey: used by the payee field and by the bank import. Transfers are left out, except debt
 * payments (a transfer with a category), so a payment to a debt is suggested its payment category too.
 */
export function payeeMemory(state: BudgetState): Map<string, PayeeInfo> {
  const archived = archivedCategoryIds(state);
  const memory = new Map<string, PayeeInfo & { categoryDate: { outflow: string; inflow: string } }>();
  /** Per payee and direction: every categorized transaction, to keep the latest RECENT. */
  const history = new Map<string, { outflow: { date: string; at: number; categoryId: string }[]; inflow: { date: string; at: number; categoryId: string }[] }>();
  for (const [at, t] of state.transactions.entries()) {
    if ((t.transferAccountId !== null && t.categoryId === null) || !t.payee.trim()) continue;
    const key = payeeKey(t.payee);
    const kind = t.amount > 0 ? 'inflow' : 'outflow';
    const info = memory.get(key) ?? { name: '', count: 0, lastDate: '', kind, categoryFor: { outflow: null, inflow: null }, recent: { outflow: [], inflow: [] }, categoryDate: { outflow: '', inflow: '' } };
    info.count += 1;
    // Later date wins; on the same day the later entry in the list (entered or imported later) wins.
    if (t.date >= info.lastDate) Object.assign(info, { name: t.payee.trim(), lastDate: t.date, kind });
    if (t.categoryId !== null && !t.splits?.length && !archived.has(t.categoryId) && t.date >= info.categoryDate[kind]) {
      info.categoryFor[kind] = t.categoryId;
      info.categoryDate[kind] = t.date;
    }
    if (t.categoryId !== null && !t.splits?.length && !archived.has(t.categoryId)) {
      const h = history.get(key) ?? { outflow: [], inflow: [] };
      h[kind].push({ date: t.date, at, categoryId: t.categoryId });
      history.set(key, h);
    }
    memory.set(key, info);
  }
  // Newest first: later date, and on the same day the later entry in the list.
  const latest = (list: { date: string; at: number; categoryId: string }[]) =>
    [...list].sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at).slice(0, RECENT).map((x) => x.categoryId);
  for (const [key, h] of history) {
    const info = memory.get(key)!;
    info.recent = { outflow: latest(h.outflow), inflow: latest(h.inflow) };
  }
  return new Map([...memory].map(([key, { categoryDate: _, ...info }]) => [key, info]));
}

/**
 * What the bank import fills in for a row, and how sure it is:
 * - none: the payee is new, nothing is filled in;
 * - clear: its latest transactions all had this category;
 * - mostly: at least 8 of its latest 10 (with fewer, all but one in five) had this category, the rest others;
 * - mixed: no category clearly leads, so nothing is filled in and the user chooses.
 * `counts`: how often each category came up among the latest, most used first.
 */
export interface ImportSuggestion {
  categoryId: string | null;
  sureness: 'none' | 'clear' | 'mostly' | 'mixed';
  counts: { categoryId: string; count: number }[];
}

export function importSuggestion(memory: Map<string, PayeeInfo>, payee: string, amount: number): ImportSuggestion {
  const recent = memory.get(payeeKey(payee))?.recent[amount > 0 ? 'inflow' : 'outflow'] ?? [];
  if (recent.length === 0) return { categoryId: null, sureness: 'none', counts: [] };
  const tally = new Map<string, number>();
  for (const id of recent) tally.set(id, (tally.get(id) ?? 0) + 1);
  // Most used first; on a tie, the one used most recently.
  const counts = [...tally].map(([categoryId, count]) => ({ categoryId, count })).sort((a, b) => b.count - a.count || recent.indexOf(a.categoryId) - recent.indexOf(b.categoryId));
  const top = counts[0]!;
  if (counts.length === 1) return { categoryId: top.categoryId, sureness: 'clear', counts };
  if (recent.length >= 3 && top.count >= Math.ceil(recent.length * 0.8)) return { categoryId: top.categoryId, sureness: 'mostly', counts };
  return { categoryId: null, sureness: 'mixed', counts };
}

/** The category the bank import fills in for money out (or in, for a positive amount), or null. */
export const suggestCategory = (memory: Map<string, PayeeInfo>, payee: string, amount: number): string | null =>
  importSuggestion(memory, payee, amount).categoryId;

/** The category to fill in for the payee's last kind of transaction, if it still exists. */
export function rememberedCategory(state: BudgetState, info: PayeeInfo | undefined): string | null {
  const id = info?.categoryFor[info.kind] ?? null;
  return id !== null && state.categories.some((c) => c.id === id) ? id : null;
}

/**
 * Known payees for what was typed: names starting with it first, then names containing it; within each, the most
 * used and then the most recent first. Nothing for an empty field or when the only match is what was typed.
 */
export function suggestPayees(memory: Map<string, PayeeInfo>, typed: string, limit = 6): PayeeInfo[] {
  const q = payeeKey(typed);
  if (!q) return [];
  const rank = (a: PayeeInfo, b: PayeeInfo) => b.count - a.count || b.lastDate.localeCompare(a.lastDate) || a.name.localeCompare(b.name);
  const all = [...memory.entries()];
  const starts = all.filter(([k]) => k.startsWith(q)).map(([, v]) => v).sort(rank);
  const contains = all.filter(([k]) => !k.startsWith(q) && k.includes(q)).map(([, v]) => v).sort(rank);
  const found = [...starts, ...contains].slice(0, limit);
  return found.length === 1 && payeeKey(found[0]!.name) === q ? [] : found;
}

/**
 * What choosing a known payee fills into the entry form: the kind and category from last time. Only into an empty
 * category: a category the user already chose is never replaced, and transfers and splits are left alone.
 */
export function fillFromPayee(
  state: BudgetState,
  form: { kind: 'outflow' | 'inflow' | 'transfer'; categoryId: string | null; split: boolean },
  payee: PayeeInfo,
): { kind?: 'outflow' | 'inflow'; categoryId?: string } {
  if (form.kind === 'transfer' || form.split || form.categoryId) return {};
  const categoryId = rememberedCategory(state, payee);
  return {
    ...(payee.kind !== form.kind ? { kind: payee.kind } : {}),
    ...(categoryId ? { categoryId } : {}),
  };
}
