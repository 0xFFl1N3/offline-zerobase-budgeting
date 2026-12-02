import { useRef, useState, type KeyboardEvent } from 'react';
import { archivedCategoryIds } from '../../engine/budget.ts';
import { t } from '../../i18n/i18n.ts';
import { useBudgetStore } from '../../store/budgetStore.ts';
import { useAction } from '../errors/useAction.ts';
import { NO_AUTOFILL } from '../../components/noAutofill.ts';

const NEW = '__new__';

interface Props {
  value: string | null;
  onChange: (categoryId: string | null) => void;
  /** The first, empty choice: "Choose a category …" or, for money in, "Income". */
  emptyLabel: string;
  ariaLabel?: string;
  id?: string;
  className?: string;
}

/**
 * Every category picker for transactions: the active categories by group, an archived one that is already selected,
 * and last "New category …". That turns the list, in place, into a name field with a group choice; ✓ (or Enter)
 * creates the category and selects it, ✕ (or Esc) brings the list back unchanged. The list stays the browser's own,
 * so phones keep their system picker.
 */
export function CategorySelect({ value, onChange, emptyLabel, ariaLabel, id, className = '' }: Props) {
  const state = useBudgetStore((s) => s.state);
  const [creating, setCreating] = useState(false);
  const archivedSelected = value && archivedCategoryIds(state).has(value) ? state.categories.find((c) => c.id === value) : undefined;
  if (creating) {
    return (
      <NewCategoryInline
        onCancel={() => setCreating(false)}
        onCreated={(categoryId) => {
          setCreating(false);
          onChange(categoryId);
        }}
      />
    );
  }
  return (
    <select
      id={id}
      aria-label={ariaLabel}
      value={value ?? ''}
      onChange={(e) => {
        if (e.target.value === NEW) setCreating(true);
        else onChange(e.target.value || null);
      }}
      className={className}
    >
      <option value="">{emptyLabel}</option>
      {archivedSelected && <option value={archivedSelected.id}>{t('label.archived', { name: archivedSelected.name })}</option>}
      {state.groups.filter((g) => !g.archived).map((g) => (
        <optgroup key={g.id} label={g.name}>
          {state.categories.filter((c) => c.groupId === g.id && !c.archived).map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </optgroup>
      ))}
      <option value={NEW}>{t('catPick.new')}</option>
    </select>
  );
}

const NEW_GROUP = '__group__';

/**
 * Name and group of a new category, in the picker's place. Not a form of its own: it often sits inside the
 * transaction form, so Enter and Esc are handled here and never submit the form around it.
 */
function NewCategoryInline({ onCancel, onCreated }: { onCancel: () => void; onCreated: (categoryId: string) => void }) {
  const allGroups = useBudgetStore((s) => s.state.groups);
  const groups = allGroups.filter((g) => !g.archived);
  const createCategory = useBudgetStore((s) => s.createCategory);
  const [name, setName] = useState('');
  const [groupId, setGroupId] = useState(groups[0]?.id ?? NEW_GROUP);
  const [groupName, setGroupName] = useState('');
  const groupField = useRef<HTMLInputElement>(null);
  const { run, error, setError } = useAction();

  const create = () => {
    if (!name.trim()) return setError(t('budget.errorCategoryName'));
    if (groupId === NEW_GROUP && !groupName.trim()) {
      groupField.current?.focus();
      return setError(t('catPick.errorGroup'));
    }
    let made = '';
    void run(async () => {
      made = await createCategory(groupId === NEW_GROUP ? { name, newGroup: groupName } : { name, groupId });
    }).then((ok) => ok && onCreated(made));
  };
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      create();
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onCancel();
    }
  };

  const field = 'min-w-0 rounded border border-slate-300 bg-white px-2 py-1 text-sm';
  return (
    <div onKeyDown={keys} className="flex min-w-56 flex-wrap items-center gap-1.5 rounded border border-sky-500 bg-sky-50 p-1.5">
      <input {...NO_AUTOFILL}
        autoFocus
        value={name}
        onChange={(e) => {
          setName(e.target.value);
          setError(null);
        }}
        placeholder={t('budget.categoryName')}
        aria-label={t('budget.categoryName')}
        enterKeyHint="done"
        className={`${field} w-full`}
      />
      <select
        aria-label={t('catPick.group')}
        value={groupId}
        onChange={(e) => {
          setGroupId(e.target.value);
          setError(null);
          if (e.target.value === NEW_GROUP) requestAnimationFrame(() => groupField.current?.focus());
        }}
        className={`${field} flex-1`}
      >
        {groups.map((g) => (
          <option key={g.id} value={g.id}>{g.name}</option>
        ))}
        <option value={NEW_GROUP}>{t('catPick.newGroup')}</option>
      </select>
      <button type="button" onClick={create} aria-label={t('budget.createCategory')} title={t('budget.createCategory')} className="rounded bg-sky-600 px-2.5 py-1.5 text-white hover:bg-sky-700">
        <svg viewBox="0 0 16 16" className="h-4 w-4" aria-hidden="true"><path d="M3 8.5 6.5 12 13 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      <button type="button" onClick={onCancel} aria-label={t('common.cancel')} title={t('common.cancel')} className="rounded px-2.5 py-1.5 text-slate-600 hover:bg-slate-200">
        <svg viewBox="0 0 16 16" className="h-4 w-4" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
      </button>
      {groupId === NEW_GROUP && (
        <input {...NO_AUTOFILL}
          ref={groupField}
          value={groupName}
          onChange={(e) => {
            setGroupName(e.target.value);
            setError(null);
          }}
          placeholder={t('budget.groupName')}
          aria-label={t('budget.groupName')}
          enterKeyHint="done"
          className={`${field} w-full`}
        />
      )}
      {error && <p className="w-full text-xs text-red-600">{error}</p>}
    </div>
  );
}
