import { useState } from 'react';
import { archivedCategoryIds } from '../../engine/budget.ts';
import { t } from '../../i18n/i18n.ts';
import { useBudgetStore } from '../../store/budgetStore.ts';
import { useAction } from '../errors/useAction.ts';
import { Dialog } from '../../components/Dialog.tsx';
import { Form } from '../../components/Form.tsx';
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
 * and last "New category …", which makes one on the spot and selects it.
 */
export function CategorySelect({ value, onChange, emptyLabel, ariaLabel, id, className = '' }: Props) {
  const state = useBudgetStore((s) => s.state);
  const [creating, setCreating] = useState(false);
  const archivedSelected = value && archivedCategoryIds(state).has(value) ? state.categories.find((c) => c.id === value) : undefined;
  return (
    <>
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
      {creating && (
        <NewCategoryDialog
          onClose={() => setCreating(false)}
          onCreated={(categoryId) => {
            setCreating(false);
            onChange(categoryId);
          }}
        />
      )}
    </>
  );
}

const NEW_GROUP = '__group__';

/** Name and group of a new category; a new group can be named here too. */
function NewCategoryDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (categoryId: string) => void }) {
  const allGroups = useBudgetStore((s) => s.state.groups);
  const groups = allGroups.filter((g) => !g.archived);
  const createCategory = useBudgetStore((s) => s.createCategory);
  const [name, setName] = useState('');
  const [groupId, setGroupId] = useState(groups[0]?.id ?? NEW_GROUP);
  const [groupName, setGroupName] = useState('');
  const { run, error, setError } = useAction();

  const submit = () => {
    if (!name.trim()) return setError(t('budget.errorCategoryName'));
    if (groupId === NEW_GROUP && !groupName.trim()) return setError(t('catPick.errorGroup'));
    let made = '';
    void run(async () => {
      made = await createCategory(groupId === NEW_GROUP ? { name, newGroup: groupName } : { name, groupId });
    }).then((ok) => ok && onCreated(made));
  };

  const field = 'mt-1 block w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-sm';
  return (
    <Dialog title={t('catPick.title')} onClose={onClose}>
      <Form onSubmit={submit} className="space-y-3">
        <label className="block text-xs font-medium text-slate-600">
          {t('budget.categoryName')}
          <input {...NO_AUTOFILL} autoFocus value={name} onChange={(e) => setName(e.target.value)} className={field} />
        </label>
        <label className="block text-xs font-medium text-slate-600">
          {t('catPick.group')}
          <select value={groupId} onChange={(e) => setGroupId(e.target.value)} className={field}>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>{g.name}</option>
            ))}
            <option value={NEW_GROUP}>{t('catPick.newGroup')}</option>
          </select>
        </label>
        {groupId === NEW_GROUP && (
          <label className="block text-xs font-medium text-slate-600">
            {t('budget.groupName')}
            <input {...NO_AUTOFILL} value={groupName} onChange={(e) => setGroupName(e.target.value)} className={field} />
          </label>
        )}
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex gap-3 pt-1">
          <button type="submit" className="rounded bg-sky-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-sky-700">{t('budget.createCategory')}</button>
          <button type="button" onClick={onClose} className="text-sm text-slate-600 hover:underline">{t('common.cancel')}</button>
        </div>
      </Form>
    </Dialog>
  );
}
