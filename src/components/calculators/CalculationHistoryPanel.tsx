import { useMemo, useState } from 'react';
import { Download, ExternalLink, Search, Trash2 } from 'lucide-react';
import { type SavedCalculation } from '../../lib/calculators/types';
import { exportHistoryCsv } from '../../lib/calculators/pdfExport';
import { useToast } from '../ToastProvider';

interface CalculationHistoryPanelProps {
  history: SavedCalculation[];
  bn: boolean;
  cloudConnected: boolean;
  onLoad: (item: SavedCalculation) => void;
  onDelete: (id: string) => void;
  onClearAll: () => void;
}

export function CalculationHistoryPanel({
  history,
  bn,
  cloudConnected,
  onLoad,
  onDelete,
  onClearAll,
}: CalculationHistoryPanelProps) {
  const { notify } = useToast();
  const [query, setQuery] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return history;
    return history.filter((item) =>
      [item.calcTitle, item.category, item.standardProfile, item.note ?? '', item.formulaSummary]
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [history, query]);

  const handleExport = () => {
    if (filtered.length === 0) return;
    exportHistoryCsv(filtered);
    notify('success', bn ? 'হিস্টোরি CSV ডাউনলোড হয়েছে' : 'History CSV exported');
  };

  return (
    <div className="sums-glass rounded-2xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">
            {bn ? 'সংরক্ষিত ক্যালকুলেশন হিস্টোরি' : 'Saved Calculation History'}
          </h2>
          <p className="text-xs opacity-70 mt-0.5">
            {cloudConnected
              ? bn ? 'ক্লাউড সিঙ্ক সক্রিয় (Supabase)' : 'Synced to cloud storage (Supabase)'
              : bn ? 'স্থানীয় ব্রাউজারে সংরক্ষিত (localStorage)' : 'Stored locally in this browser (optional migration 004 enables cloud sync)'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExport}
            disabled={filtered.length === 0}
            className="px-3 py-1.5 rounded-lg border border-[#91b7ae]/70 hover:bg-[#00994d]/10 disabled:opacity-40 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            {bn ? 'CSV এক্সপোর্ট' : 'Export CSV'}
          </button>

          {history.length > 0 && !confirmClear && (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="px-3 py-1.5 rounded-lg border border-red-500/40 text-red-700 dark:text-red-300 hover:bg-red-500/10 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {bn ? 'সব মুছুন' : 'Clear All'}
            </button>
          )}
          {confirmClear && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onClearAll();
                  setConfirmClear(false);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-red-600 text-white text-xs font-medium cursor-pointer"
              >
                {bn ? 'নিশ্চিত মুছুন' : 'Confirm Clear'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="px-2.5 py-1.5 rounded-lg border border-[#91b7ae]/70 text-xs cursor-pointer"
              >
                {bn ? 'বাতিল' : 'Cancel'}
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="relative">
        <Search className="w-4 h-4 opacity-55 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={bn ? 'হিস্টোরি খুঁজুন...' : 'Search saved calculations by title, note or standard...'}
          className="w-full pl-9 pr-3 py-2 rounded-lg text-sm bg-white/80 dark:bg-[#041d17] border border-[#91b7ae]/70 focus:outline-none focus:ring-2 focus:ring-[#00994d]"
        />
      </div>

      {filtered.length === 0 ? (
        <p className="text-sm opacity-65 text-center py-8">
          {bn
            ? 'এখনো কোনো হিসাব সংরক্ষণ করা হয়নি। যেকোনো ক্যালকুলেটরে "Save" চাপুন।'
            : 'No saved calculations yet. Open any calculator and click "Save" to record results here.'}
        </p>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((item) => {
            const primary = item.outputs.filter((o) => o.primary).slice(0, 2);
            return (
              <div
                key={item.id}
                className="rounded-xl p-3.5 bg-white/55 dark:bg-white/5 border border-[#91b7ae]/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold truncate">{item.calcTitle}</h3>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#05402e] text-[#8dc63f]">
                      {item.standardProfile.replace('_', ' ')}
                    </span>
                    {item.note && (
                      <span className="text-xs opacity-75 italic">“{item.note}”</span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-3 text-xs font-mono">
                    {primary.map((o) => (
                      <span key={o.labelEn} className="text-[#05402e] dark:text-[#8dc63f]">
                        {o.labelEn}: <strong>{o.value}</strong>
                        {o.unit ? ` ${o.unit}` : ''}
                      </span>
                    ))}
                  </div>
                  <p className="text-[11px] opacity-60">
                    {new Date(item.createdAt).toLocaleString()}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onLoad(item)}
                    className="px-2.5 py-1.5 rounded-lg bg-[#00994d] hover:bg-[#007d3e] text-white text-xs font-medium flex items-center gap-1 cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    {bn ? 'খুলুন' : 'Load'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(item.id)}
                    className="p-1.5 rounded-lg border border-[#91b7ae]/60 hover:bg-red-500/15 hover:text-red-600 hover:border-red-500/40 cursor-pointer"
                    aria-label={bn ? 'মুছুন' : 'Delete entry'}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
