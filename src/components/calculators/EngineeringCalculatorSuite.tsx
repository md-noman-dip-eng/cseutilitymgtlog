import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Cable,
  CircuitBoard,
  Clock,
  Cog,
  Cpu,
  History,
  Layers,
  Lightbulb,
  Microchip,
  Search,
  ShieldCheck,
  Star,
  Sun,
  Wind,
  Zap,
} from 'lucide-react';
import type { UserProfile } from '../../data/sumsSchema';
import {
  ALL_CALCULATORS,
  CALC_CATEGORIES,
  ENGINEERING_DISCLAIMER_BN,
  ENGINEERING_DISCLAIMER_EN,
  STANDARD_PROFILES,
  getCalculatorById,
  type CalcCategoryId,
  type CalcDefinition,
  type CalcInputs,
  type CalcResult,
  type SavedCalculation,
  type StandardProfileId,
  type UnitSystem,
} from '../../lib/calculators';
import {
  addHistoryEntry,
  clearAllHistory,
  createSavedId,
  deleteHistoryEntry,
  loadLocalHistory,
  loadLocalPrefs,
  persistPrefs,
  syncHistoryFromCloud,
  syncPrefsFromCloud,
  type CalculatorPreferences,
} from '../../lib/calculators/storage';
import { useToast } from '../ToastProvider';
import { CalculatorWorkspace } from './CalculatorWorkspace';
import { CalculationHistoryPanel } from './CalculationHistoryPanel';

interface EngineeringCalculatorSuiteProps {
  bn: boolean;
  user: UserProfile;
}

type FilterMode = 'all' | 'favorites' | 'recent' | 'history' | CalcCategoryId;

function CategoryIcon({ name, className }: { name: string; className?: string }) {
  switch (name) {
    case 'Cable':
      return <Cable className={className} />;
    case 'Zap':
      return <Zap className={className} />;
    case 'Layers':
      return <Layers className={className} />;
    case 'Cpu':
      return <Cpu className={className} />;
    case 'ShieldCheck':
      return <ShieldCheck className={className} />;
    case 'Cog':
      return <Cog className={className} />;
    case 'Activity':
      return <Activity className={className} />;
    case 'Wind':
      return <Wind className={className} />;
    case 'CircuitBoard':
      return <CircuitBoard className={className} />;
    case 'Microchip':
      return <Microchip className={className} />;
    case 'Sun':
      return <Sun className={className} />;
    case 'Lightbulb':
      return <Lightbulb className={className} />;
    default:
      return <Zap className={className} />;
  }
}

export function EngineeringCalculatorSuite({ bn, user }: EngineeringCalculatorSuiteProps) {
  const { notify } = useToast();
  const uid = user.uid;

  const [prefs, setPrefs] = useState<CalculatorPreferences>(() => loadLocalPrefs(uid));
  const [history, setHistory] = useState<SavedCalculation[]>(() => loadLocalHistory(uid));
  const [cloudConnected, setCloudConnected] = useState(false);

  const [filter, setFilter] = useState<FilterMode>('all');
  const [search, setSearch] = useState('');
  const [activeCalcId, setActiveCalcId] = useState<string | null>(null);
  const [loadedInputs, setLoadedInputs] = useState<CalcInputs | undefined>(undefined);

  useEffect(() => {
    let mounted = true;
    setPrefs(loadLocalPrefs(uid));
    setHistory(loadLocalHistory(uid));

    (async () => {
      const [pRes, hRes] = await Promise.all([
        syncPrefsFromCloud(uid),
        syncHistoryFromCloud(uid),
      ]);
      if (!mounted) return;
      setPrefs(pRes.prefs);
      setHistory(hRes.history);
      setCloudConnected(pRes.cloudConnected || hRes.cloudConnected);
    })();
    return () => {
      mounted = false;
    };
  }, [uid]);

  const activeProfile = STANDARD_PROFILES[prefs.defaultStandard] ?? STANDARD_PROFILES.BNBC_2020;
  const activeCalc = activeCalcId ? getCalculatorById(activeCalcId) ?? null : null;

  const updatePrefs = (next: CalculatorPreferences) => {
    setPrefs(next);
    void persistPrefs(uid, next);
  };

  const toggleFavorite = (calcId: string) => {
    const exists = prefs.favorites.includes(calcId);
    const nextFavs = exists
      ? prefs.favorites.filter((id) => id !== calcId)
      : [calcId, ...prefs.favorites];
    updatePrefs({ ...prefs, favorites: nextFavs });
  };

  const openCalculator = (calc: CalcDefinition, initial?: CalcInputs) => {
    setActiveCalcId(calc.id);
    setLoadedInputs(initial);
    const nextRecent = [calc.id, ...prefs.recentIds.filter((id) => id !== calc.id)].slice(0, 10);
    updatePrefs({ ...prefs, recentIds: nextRecent });
  };

  const handleSaveHistory = async (
    calc: CalcDefinition,
    inputs: CalcInputs,
    result: CalcResult,
    note?: string
  ) => {
    const entry: SavedCalculation = {
      id: createSavedId(),
      calcId: calc.id,
      calcTitle: calc.titleEn,
      category: calc.category,
      standardProfile: activeProfile.id,
      inputs,
      outputs: result.outputs,
      formulaSummary: result.formulaSummary,
      status: result.status,
      note,
      createdAt: new Date().toISOString(),
    };
    const next = await addHistoryEntry(uid, entry);
    setHistory(next);
    notify('success', bn ? 'হিসাব সংরক্ষিত হয়েছে' : 'Calculation saved to history');
  };

  const handleDeleteHistory = async (id: string) => {
    const next = await deleteHistoryEntry(uid, id);
    setHistory(next);
    notify('info', bn ? 'এন্ট্রি মুছে ফেলা হয়েছে' : 'Entry removed');
  };

  const handleClearAllHistory = async () => {
    await clearAllHistory(uid);
    setHistory([]);
    notify('info', bn ? 'সব হিস্টোরি মুছে ফেলা হয়েছে' : 'History cleared');
  };

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const c of ALL_CALCULATORS) {
      counts[c.category] = (counts[c.category] ?? 0) + 1;
    }
    return counts;
  }, []);

  const visibleCalculators = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list: CalcDefinition[] = ALL_CALCULATORS;

    if (filter === 'favorites') {
      list = ALL_CALCULATORS.filter((c) => prefs.favorites.includes(c.id));
    } else if (filter === 'recent') {
      list = prefs.recentIds
        .map((id) => getCalculatorById(id))
        .filter((c): c is CalcDefinition => Boolean(c));
    } else if (filter !== 'all' && filter !== 'history') {
      list = ALL_CALCULATORS.filter((c) => c.category === filter);
    }

    if (!q) return list;
    return list.filter((calc) =>
      [
        calc.titleEn,
        calc.titleBn ?? '',
        calc.subtitleEn,
        calc.subtitleBn ?? '',
        calc.category,
        ...calc.keywords,
        ...calc.standardRefs.map((r) => r.code),
      ]
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [filter, prefs.favorites, prefs.recentIds, search]);

  if (activeCalc) {
    return (
      <CalculatorWorkspace
        calc={activeCalc}
        profile={activeProfile}
        unitSystem={prefs.defaultUnit}
        bn={bn}
        isFavorite={prefs.favorites.includes(activeCalc.id)}
        initialInputs={loadedInputs}
        userName={user.displayName}
        onBack={() => {
          setActiveCalcId(null);
          setLoadedInputs(undefined);
        }}
        onToggleFavorite={() => toggleFavorite(activeCalc.id)}
        onSaveHistory={(inputs, result, note) => {
          void handleSaveHistory(activeCalc, inputs, result, note);
        }}
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* Header & Global Standards/Unit Bar */}
      <div className="sums-glass rounded-2xl p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-semibold text-[#05402e] dark:text-[#8dc63f]">
              {bn
                ? 'অল-ইন-ওয়ান ইলেকট্রিক্যাল ও ইলেকট্রনিক্স ক্যালকুলেটর স্যুট'
                : 'All-in-One Electrical & Electronics Engineering Calculators'}
            </h2>
            <p className="text-xs opacity-75 mt-0.5">
              {bn
                ? `${CALC_CATEGORIES.length}টি ক্যাটাগরি · ${ALL_CALCULATORS.length}টি ভেরিফাইড ইঞ্জিনিয়ারিং টুল`
                : `${CALC_CATEGORIES.length} Categories · ${ALL_CALCULATORS.length} Engineering Calculation Tools`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Standard Profile Selector */}
            <label className="flex items-center gap-1.5 text-xs">
              <span className="opacity-70">{bn ? 'স্ট্যান্ডার্ড:' : 'Standard:'}</span>
              <select
                value={prefs.defaultStandard}
                onChange={(e) =>
                  updatePrefs({ ...prefs, defaultStandard: e.target.value as StandardProfileId })
                }
                className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white/85 dark:bg-[#041d17] border border-[#91b7ae]/70 focus:outline-none focus:ring-2 focus:ring-[#00994d]"
              >
                {Object.values(STANDARD_PROFILES).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>

            {/* SI / Imperial Toggle */}
            <div className="inline-flex rounded-lg border border-[#91b7ae]/70 overflow-hidden text-xs font-medium">
              {(['SI', 'IMPERIAL'] as UnitSystem[]).map((unit) => (
                <button
                  key={unit}
                  type="button"
                  onClick={() => updatePrefs({ ...prefs, defaultUnit: unit })}
                  className={`px-2.5 py-1.5 cursor-pointer transition-colors ${
                    prefs.defaultUnit === unit
                      ? 'bg-[#00994d] text-white'
                      : 'hover:bg-[#00994d]/10'
                  }`}
                >
                  {unit === 'SI' ? 'SI' : 'Imp.'}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Search Input */}
        {filter !== 'history' && (
          <div className="relative">
            <Search className="w-4 h-4 opacity-55 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                bn
                  ? 'ক্যালকুলেটর খুঁজুন (যেমন: cable, transformer, BTU, resistor, solar, earthing)...'
                  : 'Search calculators by keyword or standard (e.g. cable, IEC 60909, BTU, resistor, solar, IEEE 80)...'
              }
              className="w-full pl-9 pr-3 py-2 rounded-lg text-sm bg-white/85 dark:bg-[#041d17] border border-[#91b7ae]/70 focus:outline-none focus:ring-2 focus:ring-[#00994d]"
            />
          </div>
        )}

        <p className="text-[11px] opacity-70">{activeProfile.note}</p>
      </div>

      {/* Directory Layout: Quick Tabs + 12 Categories */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <aside className="lg:col-span-3 sums-glass rounded-2xl p-3 space-y-1">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`w-full text-left px-3 py-2 rounded-lg text-xs font-medium flex items-center justify-between cursor-pointer transition-colors ${
              filter === 'all' ? 'bg-[#00994d] text-white' : 'hover:bg-[#00994d]/10'
            }`}
          >
            <span>{bn ? 'সকল ক্যালকুলেটর' : 'All Calculators'}</span>
            <span className="font-mono opacity-80">{ALL_CALCULATORS.length}</span>
          </button>

          <button
            type="button"
            onClick={() => setFilter('favorites')}
            className={`w-full text-left px-3 py-2 rounded-lg text-xs font-medium flex items-center justify-between cursor-pointer transition-colors ${
              filter === 'favorites' ? 'bg-[#00994d] text-white' : 'hover:bg-[#00994d]/10'
            }`}
          >
            <span className="flex items-center gap-2">
              <Star className="w-3.5 h-3.5" />
              {bn ? 'প্রিয় তালিকা' : 'Favorites'}
            </span>
            <span className="font-mono opacity-80">{prefs.favorites.length}</span>
          </button>

          <button
            type="button"
            onClick={() => setFilter('recent')}
            className={`w-full text-left px-3 py-2 rounded-lg text-xs font-medium flex items-center justify-between cursor-pointer transition-colors ${
              filter === 'recent' ? 'bg-[#00994d] text-white' : 'hover:bg-[#00994d]/10'
            }`}
          >
            <span className="flex items-center gap-2">
              <Clock className="w-3.5 h-3.5" />
              {bn ? 'সাম্প্রতিক ব্যবহৃত' : 'Recently Used'}
            </span>
            <span className="font-mono opacity-80">{prefs.recentIds.length}</span>
          </button>

          <button
            type="button"
            onClick={() => setFilter('history')}
            className={`w-full text-left px-3 py-2 rounded-lg text-xs font-medium flex items-center justify-between cursor-pointer transition-colors ${
              filter === 'history' ? 'bg-[#00994d] text-white' : 'hover:bg-[#00994d]/10'
            }`}
          >
            <span className="flex items-center gap-2">
              <History className="w-3.5 h-3.5" />
              {bn ? 'হিস্টোরি' : 'Saved History'}
            </span>
            <span className="font-mono opacity-80">{history.length}</span>
          </button>

          <div className="pt-2 mt-2 border-t border-[#91b7ae]/35 space-y-1">
            <p className="text-[10px] font-semibold uppercase tracking-wider opacity-60 px-2 pb-1">
              {bn ? 'ক্যাটাগরি (A–L)' : 'Categories (A–L)'}
            </p>
            {CALC_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setFilter(cat.id)}
                className={`w-full text-left px-2.5 py-2 rounded-lg text-xs font-medium flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                  filter === cat.id ? 'bg-[#00994d] text-white' : 'hover:bg-[#00994d]/10'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <CategoryIcon name={cat.iconName} className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    {cat.code}. {bn ? cat.labelBn : cat.labelEn}
                  </span>
                </span>
                <span className="font-mono text-[11px] opacity-75 shrink-0">
                  {categoryCounts[cat.id] ?? 0}
                </span>
              </button>
            ))}
          </div>
        </aside>

        {/* Right Area: Cards Grid or History Panel */}
        <div className="lg:col-span-9 space-y-4">
          {filter === 'history' ? (
            <CalculationHistoryPanel
              history={history}
              bn={bn}
              cloudConnected={cloudConnected}
              onLoad={(item) => {
                const target = getCalculatorById(item.calcId);
                if (!target) {
                  notify('error', bn ? 'ক্যালকুলেটর পাওয়া যায়নি' : 'Calculator not found');
                  return;
                }
                openCalculator(target, item.inputs);
              }}
              onDelete={(id) => void handleDeleteHistory(id)}
              onClearAll={() => void handleClearAllHistory()}
            />
          ) : visibleCalculators.length === 0 ? (
            <div className="sums-glass rounded-2xl p-8 text-center text-sm opacity-70">
              {bn
                ? 'এই ফিল্টারে কোনো ক্যালকুলেটর পাওয়া যায়নি।'
                : 'No calculators matched your current search or filter.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
              {visibleCalculators.map((calc) => {
                const catMeta = CALC_CATEGORIES.find((c) => c.id === calc.category);
                const fav = prefs.favorites.includes(calc.id);
                return (
                  <div
                    key={calc.id}
                    className="sums-glass rounded-2xl p-4 flex flex-col justify-between gap-3 hover:border-[#00994d] transition-colors group"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-md bg-[#05402e]/8 dark:bg-[#00994d]/15 text-[#05402e] dark:text-[#8dc63f]">
                          {catMeta && <CategoryIcon name={catMeta.iconName} className="w-3 h-3" />}
                          {catMeta?.code ?? ''} · {bn ? catMeta?.labelBn : catMeta?.labelEn}
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleFavorite(calc.id)}
                          aria-label={fav ? 'Remove favorite' : 'Add favorite'}
                          className="p-1 rounded hover:bg-amber-500/15 cursor-pointer"
                        >
                          <Star
                            className={`w-3.5 h-3.5 ${
                              fav ? 'text-amber-500 fill-amber-500' : 'opacity-40 hover:opacity-90'
                            }`}
                          />
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => openCalculator(calc)}
                        className="text-left w-full cursor-pointer"
                      >
                        <h3 className="text-sm font-semibold group-hover:text-[#00994d] transition-colors leading-snug">
                          {bn && calc.titleBn ? calc.titleBn : calc.titleEn}
                        </h3>
                        <p className="text-xs opacity-70 mt-1 line-clamp-2">
                          {bn && calc.subtitleBn ? calc.subtitleBn : calc.subtitleEn}
                        </p>
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#91b7ae]/30">
                      <span className="text-[10px] font-mono opacity-65 truncate">
                        {calc.standardRefs.map((r) => r.code).slice(0, 2).join(' · ')}
                      </span>
                      <button
                        type="button"
                        onClick={() => openCalculator(calc)}
                        className="text-xs font-semibold text-[#00994d] hover:underline cursor-pointer shrink-0"
                      >
                        {bn ? 'খুলুন →' : 'Open →'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Persistent Disclaimer */}
          <div className="rounded-xl p-3 bg-[#05402e]/8 dark:bg-[#05402e]/40 border border-[#91b7ae]/40 text-[11px] opacity-80 leading-relaxed">
            <strong>{bn ? 'দাবিত্যাগ: ' : 'Disclaimer: '}</strong>
            {bn ? ENGINEERING_DISCLAIMER_BN : ENGINEERING_DISCLAIMER_EN}
          </div>
        </div>
      </div>
    </div>
  );
}
