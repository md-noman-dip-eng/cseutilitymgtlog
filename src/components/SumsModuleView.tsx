import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Pencil, Trash2, X } from 'lucide-react';
import {
  ADMIN_ONLY_WRITE,
  SUMS_FIELDS,
  dhakaToday,
  type SumsCollection,
  type SumsRecord,
  type UserProfile,
} from '../data/sumsSchema';
import { deleteModuleRecord, saveModuleRecord } from '../lib/sumsService';
import { getFriendlyFirestoreError } from '../lib/firebase';
import { useToast } from './ToastProvider';

interface SumsModuleViewProps {
  bn: boolean;
  user: UserProfile;
  collectionName: SumsCollection;
  allData: Record<SumsCollection, SumsRecord[]>;
  onRefresh: () => Promise<void>;
}

function buildInitialValues(col: SumsCollection, source?: SumsRecord | null, allData?: Record<SumsCollection, SumsRecord[]>) {
  const vals: Record<string, unknown> = {};
  for (const f of SUMS_FIELDS[col]) {
    if (source && source[f.key] !== undefined && source[f.key] !== null) {
      vals[f.key] = source[f.key];
    } else if (f.type === 'check') {
      vals[f.key] = false;
    } else if (f.type === 'date') {
      vals[f.key] = dhakaToday();
    } else if (f.type === 'generators' && allData) {
      vals[f.key] = allData.generators[0]?.id || '';
    } else {
      vals[f.key] = '';
    }
  }
  return vals;
}

export function SumsModuleView({
  bn,
  user,
  collectionName,
  allData,
  onRefresh,
}: SumsModuleViewProps) {
  const { notify } = useToast();
  const fields = SUMS_FIELDS[collectionName];
  const rows = allData[collectionName] || [];

  const editable =
    user.role !== 'viewer' &&
    (user.role === 'admin' || !ADMIN_ONLY_WRITE.includes(collectionName));
  const deletable = user.role === 'admin';

  const [editingId, setEditingId] = useState<string | null>(null);
  const [formValues, setFormValues] = useState<Record<string, unknown>>(() =>
    buildInitialValues(collectionName, null, allData)
  );
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setEditingId(null);
    setSearch('');
    setFormValues(buildInitialValues(collectionName, null, allData));
  }, [collectionName, allData]);

  const relatedLabel = (type: string, id: unknown): string => {
    if (!id) return 'N/A';
    const key = type as SumsCollection;
    const match = allData[key]?.find((item) => item.id === id);
    if (!match) return String(id);
    return String(match.name || match.date || id);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => JSON.stringify(r).toLowerCase().includes(q));
  }, [rows, search]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    for (const f of fields) {
      if (f.type === 'generators' && !formValues[f.key]) {
        notify(
          'warning',
          bn ? 'প্রথমে মূল রেকর্ড যোগ করুন' : 'Related record required',
          bn
            ? `${f.labelBn} নির্বাচন করার আগে সেই তালিকায় অন্তত একটি রেকর্ড যোগ করুন।`
            : `Please add at least one item in ${f.type.replace('_', ' ')} first.`
        );
        return;
      }
    }
    setSaving(true);
    try {
      await saveModuleRecord(user, collectionName, formValues, editingId || undefined);
      setEditingId(null);
      setFormValues(buildInitialValues(collectionName, null, allData));
      await onRefresh();
      notify(
        'success',
        editingId ? (bn ? 'রেকর্ড আপডেট হয়েছে' : 'Record updated') : bn ? 'রেকর্ড সংরক্ষিত হয়েছে' : 'Record saved'
      );
    } catch (error) {
      const fr = getFriendlyFirestoreError(error);
      notify('error', fr.title, fr.description);
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (r: SumsRecord) => {
    setEditingId(r.id);
    setFormValues(buildInitialValues(collectionName, r, allData));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm(bn ? 'এই রেকর্ডটি মুছে ফেলবেন?' : 'Delete this record permanently?')) return;
    try {
      await deleteModuleRecord(user, collectionName, id);
      await onRefresh();
      notify('success', bn ? 'রেকর্ড মুছে ফেলা হয়েছে' : 'Record deleted');
    } catch (error) {
      const fr = getFriendlyFirestoreError(error);
      notify('error', fr.title, fr.description);
    }
  };

  return (
    <section className="sums-glass rounded-[18px] p-5 space-y-5">
      {!editable && (
        <p className="text-xs px-3 py-2 rounded-lg bg-[#db7810]/10 text-[#b85f06] dark:text-amber-300 border border-[#db7810]/25">
          {user.role === 'viewer'
            ? bn
              ? 'আপনার রোল Viewer — শুধু দেখার অনুমতি আছে।'
              : 'Viewer role: read-only access.'
            : bn
              ? 'এই সেকশনটি শুধুমাত্র Admin পরিবর্তন করতে পারবেন।'
              : 'Admin only: Operators have read-only access to master configuration.'}
        </p>
      )}

      {editable && (
        <form onSubmit={handleSubmit} className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-3">
          {fields.map((f) => {
            const label = bn ? f.labelBn : f.labelEn;
            const value = formValues[f.key];

            if (f.type === 'generators') {
              const opts = allData.generators || [];
              return (
                <label key={f.key} className="grid gap-1 text-xs font-medium">
                  <span>{label}</span>
                  <select
                    required={f.required}
                    value={String(value || '')}
                    onChange={(e) => setFormValues((p) => ({ ...p, [f.key]: e.target.value }))}
                    className="p-2.5 rounded-lg border border-[#91b7ae] bg-white/70 dark:bg-[#0b232a] text-sm"
                  >
                    {opts.length === 0 ? (
                      <option value="">{bn ? 'কোনো অপশন নেই' : 'No records yet'}</option>
                    ) : (
                      opts.map((o) => (
                        <option key={o.id} value={o.id}>
                          {String(o.name || o.date || o.id)}
                        </option>
                      ))
                    )}
                  </select>
                </label>
              );
            }

            if (f.type === 'check') {
              return (
                <label key={f.key} className="flex items-center gap-2 pt-5 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(value)}
                    onChange={(e) => setFormValues((p) => ({ ...p, [f.key]: e.target.checked }))}
                    className="w-4 h-4 accent-[#00a66d]"
                  />
                  <span>{label}</span>
                </label>
              );
            }

            return (
              <label key={f.key} className="grid gap-1 text-xs font-medium">
                <span>{label}</span>
                <input
                  type={f.type}
                  step={f.type === 'number' ? 'any' : undefined}
                  required={f.required}
                  value={value === null || value === undefined ? '' : String(value)}
                  onChange={(e) => setFormValues((p) => ({ ...p, [f.key]: e.target.value }))}
                  className="p-2.5 rounded-lg border border-[#91b7ae] bg-transparent text-sm"
                />
              </label>
            );
          })}

          <div className="flex items-end gap-2">
            <button
              type="submit"
              disabled={saving}
              className="flex-1 py-2.5 px-4 rounded-lg bg-[#00a66d] hover:bg-[#008f5d] text-white text-sm font-medium cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              {saving
                ? bn ? 'সংরক্ষণ হচ্ছে...' : 'Saving...'
                : editingId
                  ? bn ? 'আপডেট করুন' : 'Update record'
                  : bn ? 'সংরক্ষণ করুন' : 'Save record'}
            </button>
            {editingId && (
              <button
                type="button"
                onClick={() => {
                  setEditingId(null);
                  setFormValues(buildInitialValues(collectionName, null, allData));
                }}
                aria-label="Cancel edit"
                className="p-2.5 rounded-lg border border-[#91b7ae] hover:bg-red-500 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </form>
      )}

      <div className="flex items-center justify-between gap-3">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={bn ? 'খুঁজুন...' : 'Search'}
          className="w-full max-w-xs p-2.5 rounded-lg border border-[#91b7ae] bg-transparent text-sm"
        />
        <span className="text-xs opacity-70 tabular-nums whitespace-nowrap">
          {filtered.length} {bn ? 'টি রেকর্ড' : 'records'}
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr className="border-b border-[#94aaa8]/40 text-left">
              {fields.map((f) => (
                <th key={f.key} className="p-2.5 font-semibold whitespace-nowrap">
                  {bn ? f.labelBn : f.labelEn}
                </th>
              ))}
              {(editable || deletable) && (
                <th className="p-2.5 font-semibold text-right whitespace-nowrap no-print">
                  {bn ? 'অ্যাকশন' : 'Actions'}
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={fields.length + 2} className="p-6 text-center opacity-65">
                  {bn ? 'কোনো রেকর্ড পাওয়া যায়নি।' : 'No records'}
                </td>
              </tr>
            ) : (
              filtered.map((r) => (
                <tr key={r.id} className="border-b border-[#94aaa8]/25 hover:bg-[#00a66d]/5">
                  {fields.map((f) => {
                    let display = 'N/A';
                    const v = r[f.key];
                    if (f.type === 'check') {
                      display = v ? (bn ? 'হ্যাঁ' : 'Yes') : bn ? 'না' : 'No';
                    } else if (f.type === 'generators') {
                      display = relatedLabel(f.type, v);
                    } else if (v !== null && v !== undefined && v !== '') {
                      display = String(v);
                    }
                    return (
                      <td key={f.key} className="p-2.5 whitespace-nowrap tabular-nums">
                        {display}
                      </td>
                    );
                  })}
                  {(editable || deletable) && (
                    <td className="p-2.5 text-right whitespace-nowrap no-print">
                      <div className="inline-flex items-center gap-1">
                        {editable && (
                          <button
                            type="button"
                            onClick={() => handleEdit(r)}
                            aria-label="Edit record"
                            className="p-1.5 rounded-md border border-transparent hover:border-[#00a66d] hover:bg-[#00a66d] hover:text-white cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {deletable && (
                          <button
                            type="button"
                            onClick={() => void handleDelete(r.id)}
                            aria-label="Delete record"
                            className="p-1.5 rounded-md border border-transparent hover:bg-red-600 hover:text-white cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
