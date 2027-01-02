import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileSpreadsheet,
  Printer,
  RotateCcw,
  Star,
  XCircle,
} from 'lucide-react';
import {
  ENGINEERING_DISCLAIMER_BN,
  ENGINEERING_DISCLAIMER_EN,
  type CalcDefinition,
  type CalcFieldDef,
  type CalcInputs,
  type CalcResult,
  type CalcStatus,
  type StandardProfileMeta,
  type UnitSystem,
} from '../../lib/calculators/types';
import { getDefaultInputs } from '../../lib/calculators';
import {
  exportCalculationPdf,
  exportSingleCalcCsv,
  formatResultForCopy,
} from '../../lib/calculators/pdfExport';
import { useToast } from '../ToastProvider';

interface CalculatorWorkspaceProps {
  calc: CalcDefinition;
  profile: StandardProfileMeta;
  unitSystem: UnitSystem;
  bn: boolean;
  isFavorite: boolean;
  initialInputs?: CalcInputs;
  userName?: string;
  onBack: () => void;
  onToggleFavorite: () => void;
  onSaveHistory: (inputs: CalcInputs, result: CalcResult, note?: string) => void;
  onCalculated?: () => void;
}

function formatDisplayNum(val: number): string {
  if (!Number.isFinite(val)) return '';
  return Number(val.toPrecision(6)).toString();
}

function statusBadgeClass(status: CalcStatus): string {
  if (status === 'danger') {
    return 'bg-red-500/12 text-red-700 dark:text-red-300 border-red-500/30';
  }
  if (status === 'warning') {
    return 'bg-amber-500/12 text-amber-800 dark:text-amber-300 border-amber-500/30';
  }
  return 'bg-[#00994d]/12 text-[#05402e] dark:text-[#8dc63f] border-[#00994d]/30';
}

function StatusIcon({ status }: { status: CalcStatus }) {
  if (status === 'danger') return <XCircle className="w-4 h-4 shrink-0" />;
  if (status === 'warning') return <AlertTriangle className="w-4 h-4 shrink-0" />;
  return <CheckCircle2 className="w-4 h-4 shrink-0" />;
}

export function CalculatorWorkspace({
  calc,
  profile,
  unitSystem,
  bn,
  isFavorite,
  initialInputs,
  userName,
  onBack,
  onToggleFavorite,
  onSaveHistory,
  onCalculated,
}: CalculatorWorkspaceProps) {
  const { notify } = useToast();
  const [inputs, setInputs] = useState<CalcInputs>(() => ({
    ...getDefaultInputs(calc),
    ...(initialInputs ?? {}),
  }));
  const [result, setResult] = useState<CalcResult>(() =>
    calc.compute({ ...getDefaultInputs(calc), ...(initialInputs ?? {}) }, profile)
  );
  const [saveNote, setSaveNote] = useState('');
  const [copied, setCopied] = useState(false);
  const [showAssumptions, setShowAssumptions] = useState(true);
  const [showSteps, setShowSteps] = useState(true);

  useEffect(() => {
    const startInputs = { ...getDefaultInputs(calc), ...(initialInputs ?? {}) };
    setInputs(startInputs);
    setResult(calc.compute(startInputs, profile));
    setSaveNote('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calc.id, initialInputs]);

  useEffect(() => {
    setResult(calc.compute(inputs, profile));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.id]);

  const setFieldValue = (field: CalcFieldDef, raw: string | boolean) => {
    if (field.type === 'checkbox') {
      setInputs((prev) => ({ ...prev, [field.key]: Boolean(raw) }));
      return;
    }
    if (field.type === 'number') {
      const str = String(raw);
      if (str.trim() === '') {
        setInputs((prev) => ({ ...prev, [field.key]: '' }));
        return;
      }
      const parsed = Number(str);
      if (!Number.isFinite(parsed)) return;
      const siVal =
        unitSystem === 'IMPERIAL' && field.fromImperial ? field.fromImperial(parsed) : parsed;
      setInputs((prev) => ({ ...prev, [field.key]: siVal }));
      return;
    }
    setInputs((prev) => ({ ...prev, [field.key]: String(raw) }));
  };

  const getFieldDisplay = (field: CalcFieldDef): string => {
    const v = inputs[field.key];
    if (v === '' || v === undefined || v === null) return '';
    if (field.type === 'number') {
      const num = Number(v);
      if (!Number.isFinite(num)) return '';
      if (unitSystem === 'IMPERIAL' && field.toImperial) {
        return formatDisplayNum(field.toImperial(num));
      }
      return String(num);
    }
    return String(v);
  };

  const handleCalculate = (e: FormEvent) => {
    e.preventDefault();
    const res = calc.compute(inputs, profile);
    setResult(res);
    onCalculated?.();
    if (res.error) {
      notify('error', bn ? 'ইনপুট যাচাই করুন' : 'Check inputs', res.error);
    }
  };

  const handleReset = () => {
    const def = getDefaultInputs(calc);
    setInputs(def);
    setResult(calc.compute(def, profile));
    setSaveNote('');
    notify('info', bn ? 'ডিফল্ট মান রিসেট হয়েছে' : 'Inputs reset to defaults');
  };

  const handleCopy = async () => {
    const text = formatResultForCopy(calc, inputs, result, profile);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      notify('success', bn ? 'ফলাফল কপি হয়েছে' : 'Result copied to clipboard');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      notify('error', bn ? 'কপি করা যায়নি' : 'Could not access clipboard');
    }
  };

  const handlePdf = () => {
    try {
      exportCalculationPdf(calc, inputs, result, profile, userName);
      notify('success', bn ? 'PDF রিপোর্ট তৈরি হয়েছে' : 'PDF report downloaded');
    } catch {
      notify('error', bn ? 'PDF তৈরিতে ত্রুটি' : 'Failed to generate PDF report');
    }
  };

  const handleCsv = () => {
    exportSingleCalcCsv(calc, inputs, result, profile);
    notify('success', bn ? 'CSV এক্সপোর্ট হয়েছে' : 'CSV exported');
  };

  const handleSave = () => {
    if (result.error) {
      notify('error', bn ? 'সঠিক হিসাব আগে করুন' : 'Fix input errors before saving');
      return;
    }
    onSaveHistory(inputs, result, saveNote.trim() || undefined);
    setSaveNote('');
  };

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="sums-glass rounded-2xl p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex items-start gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="p-2 rounded-lg border border-[#91b7ae]/70 hover:bg-[#00994d] hover:text-white hover:border-[#00994d] transition-colors cursor-pointer shrink-0"
            aria-label={bn ? 'ফিরে যান' : 'Back to directory'}
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-semibold leading-tight">
              {bn && calc.titleBn ? calc.titleBn : calc.titleEn}
            </h2>
            <p className="text-xs opacity-75 mt-0.5">
              {bn && calc.subtitleBn ? calc.subtitleBn : calc.subtitleEn}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleFavorite}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-1.5 cursor-pointer transition-colors ${
              isFavorite
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300'
                : 'border-[#91b7ae]/70 hover:border-[#00994d]'
            }`}
          >
            <Star className={`w-3.5 h-3.5 ${isFavorite ? 'fill-current' : ''}`} />
            {isFavorite ? (bn ? 'প্রিয়' : 'Favorited') : (bn ? 'প্রিয় করুন' : 'Favorite')}
          </button>
          <span className="text-[11px] font-medium px-2.5 py-1.5 rounded-lg bg-[#05402e] text-[#8dc63f]">
            {profile.id.replace('_', ' ')}
          </span>
        </div>
      </div>

      {/* Main Split Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Left: Input Form (hidden automatically in @media print) */}
        <form
          onSubmit={handleCalculate}
          className="xl:col-span-5 sums-glass rounded-2xl p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-[#91b7ae]/30 pb-2.5">
            <h3 className="text-sm font-semibold">
              {bn ? 'ইনপুট প্যারামিটার' : 'Input Parameters'}
            </h3>
            <span className="text-[11px] opacity-65 font-mono">
              {unitSystem === 'SI' ? 'SI (Metric)' : 'Imperial (US)'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-1 gap-3">
            {calc.fields.map((field) => {
              const label = bn && field.labelBn ? field.labelBn : field.labelEn;
              const unit =
                unitSystem === 'IMPERIAL' && field.imperialUnit
                  ? field.imperialUnit
                  : field.unit;

              if (field.type === 'checkbox') {
                return (
                  <label
                    key={field.key}
                    className="flex items-center gap-2.5 text-sm cursor-pointer pt-1"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(inputs[field.key])}
                      onChange={(e) => setFieldValue(field, e.target.checked)}
                      className="w-4 h-4 accent-[#00994d]"
                    />
                    <span>{label}</span>
                  </label>
                );
              }

              return (
                <div key={field.key} className="space-y-1">
                  <label
                    htmlFor={`calc-${calc.id}-${field.key}`}
                    className="block text-xs font-medium opacity-85"
                  >
                    {label}
                    {unit ? <span className="opacity-65 font-mono"> ({unit})</span> : null}
                  </label>
                  {field.type === 'select' ? (
                    <select
                      id={`calc-${calc.id}-${field.key}`}
                      value={String(inputs[field.key] ?? '')}
                      onChange={(e) => setFieldValue(field, e.target.value)}
                      className="w-full px-3 py-2 rounded-lg text-sm bg-white/80 dark:bg-[#041d17] border border-[#91b7ae]/70 focus:outline-none focus:ring-2 focus:ring-[#00994d]"
                    >
                      {(field.options ?? []).map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {bn && opt.labelBn ? opt.labelBn : opt.labelEn}
                        </option>
                      ))}
                    </select>
                  ) : field.type === 'text' ? (
                    <input
                      id={`calc-${calc.id}-${field.key}`}
                      type="text"
                      value={String(inputs[field.key] ?? '')}
                      onChange={(e) => setFieldValue(field, e.target.value)}
                      className="w-full px-3 py-2 rounded-lg text-sm font-mono bg-white/80 dark:bg-[#041d17] border border-[#91b7ae]/70 focus:outline-none focus:ring-2 focus:ring-[#00994d]"
                    />
                  ) : (
                    <input
                      id={`calc-${calc.id}-${field.key}`}
                      type="number"
                      step={field.step ?? 'any'}
                      value={getFieldDisplay(field)}
                      onChange={(e) => setFieldValue(field, e.target.value)}
                      className="w-full px-3 py-2 rounded-lg text-sm font-mono tabular-nums bg-white/80 dark:bg-[#041d17] border border-[#91b7ae]/70 focus:outline-none focus:ring-2 focus:ring-[#00994d]"
                    />
                  )}
                  {(field.helpEn || field.helpBn) && (
                    <p className="text-[11px] opacity-60">
                      {bn && field.helpBn ? field.helpBn : field.helpEn}
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap gap-2 pt-2 border-t border-[#91b7ae]/30">
            <button
              type="submit"
              className="flex-1 min-w-[140px] px-4 py-2.5 rounded-lg bg-[#00994d] hover:bg-[#007d3e] text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              {bn ? 'হিসাব করুন' : 'Calculate'}
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="px-3.5 py-2.5 rounded-lg border border-[#91b7ae]/80 hover:bg-[#00994d]/10 text-sm font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              {bn ? 'রিসেট' : 'Reset'}
            </button>
          </div>
        </form>

        {/* Right: Results & Engineering Report */}
        <div className="xl:col-span-7 space-y-4">
          {/* Print-only Report Header */}
          <div className="hidden print:block border-b-2 border-[#05402e] pb-3 mb-3">
            <h1 className="text-xl font-bold text-[#05402e]">
              CSE Electrical &amp; Electronics Engineering Report
            </h1>
            <p className="text-sm font-medium mt-1">{calc.titleEn}</p>
            <p className="text-xs opacity-75">
              Profile: {profile.label} | Generated: {new Date().toLocaleString()}
            </p>
          </div>

          {/* Print-only Inputs Summary */}
          <div className="hidden print:block sums-glass rounded-xl p-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide mb-2">Inputs</h3>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
              {calc.fields.map((f) => (
                <div key={f.key} className="flex justify-between border-b border-slate-200 py-0.5">
                  <span>{f.labelEn}</span>
                  <span className="font-mono font-medium">
                    {String(inputs[f.key] ?? '')} {f.unit ?? ''}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Export & Save Bar */}
          <div className="sums-glass rounded-2xl p-3 flex flex-wrap items-center gap-2 no-print">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="px-2.5 py-1.5 rounded-lg border border-[#91b7ae]/70 hover:bg-[#00994d]/10 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-[#00994d]" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? (bn ? 'কপি হয়েছে' : 'Copied') : (bn ? 'কপি' : 'Copy')}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="px-2.5 py-1.5 rounded-lg border border-[#91b7ae]/70 hover:bg-[#00994d]/10 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              {bn ? 'প্রিন্ট' : 'Print'}
            </button>
            <button
              type="button"
              onClick={handlePdf}
              className="px-2.5 py-1.5 rounded-lg border border-[#91b7ae]/70 hover:bg-[#00994d]/10 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              PDF
            </button>
            <button
              type="button"
              onClick={handleCsv}
              className="px-2.5 py-1.5 rounded-lg border border-[#91b7ae]/70 hover:bg-[#00994d]/10 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              CSV
            </button>
            <div className="flex-1 min-w-[180px] flex items-center gap-1.5 ml-auto">
              <input
                type="text"
                value={saveNote}
                onChange={(e) => setSaveNote(e.target.value)}
                placeholder={bn ? 'নোট (যেমন: MDB-1 ফিডার)' : 'Note (e.g. MDB-1 Feeder)'}
                className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg text-xs bg-white/80 dark:bg-[#041d17] border border-[#91b7ae]/70 focus:outline-none focus:ring-1 focus:ring-[#00994d]"
              />
              <button
                type="button"
                onClick={handleSave}
                className="px-3 py-1.5 rounded-lg bg-[#05402e] hover:bg-[#007d3e] text-[#8dc63f] hover:text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
              >
                <Bookmark className="w-3.5 h-3.5" />
                {bn ? 'সেভ করুন' : 'Save'}
              </button>
            </div>
          </div>

          {/* Error Banner */}
          {result.error ? (
            <div className="sums-glass rounded-2xl p-5 border border-red-500/40 bg-red-500/10 flex items-start gap-3">
              <XCircle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-semibold text-red-700 dark:text-red-300">
                  {bn ? 'ইনপুট ত্রুটি' : 'Invalid Input Parameters'}
                </h3>
                <p className="text-sm mt-1 opacity-90">{result.error}</p>
              </div>
            </div>
          ) : (
            <>
              {/* Resistor Visual SVG (for Resistor Color Code decoder) */}
              {result.visual?.type === 'resistor_bands' && (
                <div className="sums-glass rounded-2xl p-4 sm:p-5 text-center space-y-3">
                  <div className="max-w-md mx-auto">
                    <svg viewBox="0 0 360 92" className="w-full h-auto" role="img" aria-label="Resistor color bands">
                      <line x1="0" y1="46" x2="72" y2="46" stroke="#94a3b8" strokeWidth="8" />
                      <line x1="288" y1="46" x2="360" y2="46" stroke="#94a3b8" strokeWidth="8" />
                      <rect x="68" y="16" width="224" height="60" rx="22" fill="#e5cfa2" stroke="#b59862" strokeWidth="2.5" />
                      {result.visual.bands.map((band, idx) => {
                        const total = result.visual!.bands.length;
                        const spacing = total >= 6 ? 29 : total === 5 ? 34 : 40;
                        const startX = total >= 6 ? 94 : total === 5 ? 96 : 104;
                        const x = idx === total - 1 ? 256 : startX + idx * spacing;
                        return (
                          <g key={`${band.label}-${idx}`}>
                            <rect
                              x={x}
                              y="17"
                              width="16"
                              height="58"
                              fill={band.color}
                              stroke="rgba(0,0,0,0.2)"
                              strokeWidth="0.8"
                            />
                            <title>{`${band.label}: ${band.meaning}`}</title>
                          </g>
                        );
                      })}
                    </svg>
                  </div>
                  <div className="text-xl font-bold font-mono text-[#05402e] dark:text-[#8dc63f]">
                    {result.visual.formattedValue}{' '}
                    <span className="text-sm font-medium opacity-75">{result.visual.toleranceText}</span>
                  </div>
                  <div className="flex flex-wrap justify-center gap-2 text-[11px]">
                    {result.visual.bands.map((band, idx) => (
                      <span
                        key={`leg-${idx}`}
                        className="px-2 py-1 rounded-md border border-[#91b7ae]/50 flex items-center gap-1.5"
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-sm border border-black/20 inline-block"
                          style={{ backgroundColor: band.color }}
                        />
                        {band.label}: {band.meaning}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Primary + Secondary Results Grid */}
              <div className="sums-glass rounded-2xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">
                    {bn ? 'গণনাকৃত ফলাফল' : 'Calculated Results'}
                  </h3>
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-lg border ${statusBadgeClass(result.status)}`}
                  >
                    <StatusIcon status={result.status} />
                    {result.status === 'danger'
                      ? bn ? 'সতর্কতা / সীমা অতিক্রম' : 'Limit Exceeded'
                      : result.status === 'warning'
                        ? bn ? 'যাচাই প্রয়োজন' : 'Review Warnings'
                        : bn ? 'সন্তোষজনক' : 'Within Typical Limits'}
                  </span>
                </div>

                {/* Primary KPI outputs */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {result.outputs
                    .filter((o) => o.primary)
                    .map((out) => (
                      <div
                        key={out.labelEn}
                        className={`rounded-xl p-3.5 border ${
                          out.status
                            ? statusBadgeClass(out.status)
                            : 'bg-[#00994d]/10 border-[#00994d]/30'
                        }`}
                      >
                        <p className="text-xs opacity-80">
                          {bn && out.labelBn ? out.labelBn : out.labelEn}
                        </p>
                        <strong className="block text-xl sm:text-2xl font-mono tabular-nums mt-1 text-[#05402e] dark:text-[#8dc63f]">
                          {out.value}
                          {out.unit ? (
                            <span className="text-sm font-medium opacity-75 ml-1.5">{out.unit}</span>
                          ) : null}
                        </strong>
                      </div>
                    ))}
                </div>

                {/* Secondary detailed outputs */}
                {result.outputs.some((o) => !o.primary) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    {result.outputs
                      .filter((o) => !o.primary)
                      .map((out) => (
                        <div
                          key={out.labelEn}
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white/50 dark:bg-white/5 border border-[#91b7ae]/35 text-xs"
                        >
                          <span className="opacity-80">
                            {bn && out.labelBn ? out.labelBn : out.labelEn}
                          </span>
                          <span className="font-mono font-semibold tabular-nums text-right">
                            {out.value}
                            {out.unit ? ` ${out.unit}` : ''}
                          </span>
                        </div>
                      ))}
                  </div>
                )}

                {/* Formula summary */}
                <div className="rounded-lg bg-[#05402e]/6 dark:bg-[#00994d]/10 border border-[#91b7ae]/40 px-3 py-2.5">
                  <span className="text-[11px] uppercase tracking-wider font-semibold opacity-65 block mb-0.5">
                    {bn ? 'মূল সূত্র' : 'Formula Summary'}
                  </span>
                  <code className="text-xs sm:text-sm font-mono break-words">{result.formulaSummary}</code>
                </div>

                {/* Interpretation */}
                <p className="text-xs sm:text-sm leading-relaxed opacity-90">
                  <strong className="font-semibold text-[#05402e] dark:text-[#8dc63f]">
                    {bn ? 'ব্যাখ্যা: ' : 'Interpretation: '}
                  </strong>
                  {result.interpretation}
                </p>

                {/* Warnings */}
                {result.warnings.length > 0 && (
                  <div className="rounded-xl p-3 bg-amber-500/10 border border-amber-500/35 space-y-1">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      {bn ? 'ইঞ্জিনিয়ারিং সতর্কতা' : 'Safety & Design Warnings'}
                    </div>
                    <ul className="list-disc pl-5 text-xs space-y-0.5 text-amber-900 dark:text-amber-200">
                      {result.warnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {/* Step-by-Step Breakdown */}
              {result.steps.length > 0 && (
                <div className="sums-glass rounded-2xl p-4 sm:p-5">
                  <button
                    type="button"
                    onClick={() => setShowSteps((v) => !v)}
                    className="w-full flex items-center justify-between text-sm font-semibold cursor-pointer"
                  >
                    <span>{bn ? 'ধাপে ধাপে সমাধান' : 'Step-by-Step Breakdown'}</span>
                    {showSteps ? <ChevronUp className="w-4 h-4 no-print" /> : <ChevronDown className="w-4 h-4 no-print" />}
                  </button>
                  {showSteps && (
                    <ol className="mt-3 space-y-2.5">
                      {result.steps.map((step, idx) => (
                        <li
                          key={idx}
                          className="rounded-lg p-3 bg-white/50 dark:bg-white/5 border border-[#91b7ae]/35 text-xs space-y-1"
                        >
                          <p className="font-semibold">
                            {idx + 1}. {step.title}
                          </p>
                          <p className="font-mono opacity-80">{step.formula}</p>
                          <p className="font-mono text-[#05402e] dark:text-[#8dc63f]">
                            {step.substitution} = <strong>{step.result}</strong>
                          </p>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              )}

              {/* Assumptions, Limitations & Standard References */}
              <div className="sums-glass rounded-2xl p-4 sm:p-5 space-y-3">
                <button
                  type="button"
                  onClick={() => setShowAssumptions((v) => !v)}
                  className="w-full flex items-center justify-between text-sm font-semibold cursor-pointer"
                >
                  <span>{bn ? 'অনুমান, সীমাবদ্ধতা ও স্ট্যান্ডার্ড রেফারেন্স' : 'Assumptions, Limitations & Standard References'}</span>
                  {showAssumptions ? <ChevronUp className="w-4 h-4 no-print" /> : <ChevronDown className="w-4 h-4 no-print" />}
                </button>
                {showAssumptions && (
                  <div className="space-y-3 text-xs pt-1">
                    {result.assumptions.length > 0 && (
                      <div>
                        <h4 className="font-semibold opacity-80 mb-1">
                          {bn ? 'অনুমান (Assumptions)' : 'Assumptions'}
                        </h4>
                        <ul className="list-disc pl-5 space-y-0.5 opacity-80">
                          {result.assumptions.map((a, i) => (
                            <li key={i}>{a}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {result.limitations.length > 0 && (
                      <div>
                        <h4 className="font-semibold opacity-80 mb-1">
                          {bn ? 'সীমাবদ্ধতা (Limitations)' : 'Limitations'}
                        </h4>
                        <ul className="list-disc pl-5 space-y-0.5 opacity-80">
                          {result.limitations.map((l, i) => (
                            <li key={i}>{l}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {result.standardRefs.length > 0 && (
                      <div>
                        <h4 className="font-semibold opacity-80 mb-1.5">
                          {bn ? 'প্রযোজ্য স্ট্যান্ডার্ড' : 'Standard References'}
                        </h4>
                        <div className="space-y-1">
                          {result.standardRefs.map((ref, i) => (
                            <div key={i} className="px-2.5 py-1.5 rounded-lg bg-[#05402e]/6 dark:bg-white/5 border border-[#91b7ae]/30">
                              <strong className="font-mono">{ref.code}</strong>
                              {ref.edition ? <span className="opacity-70"> ({ref.edition})</span> : null}
                              {ref.clause ? <span className="opacity-75"> · {ref.clause}</span> : null}
                              {ref.note ? <span className="opacity-70"> — {ref.note}</span> : null}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    {result.requiresProVerification && (
                      <p className="text-[11px] font-medium text-amber-800 dark:text-amber-300">
                        {bn
                          ? 'প্রফেশনাল যাচাই প্রয়োজন: চূড়ান্ত অনুমোদনের আগে লাইসেন্সপ্রাপ্ত ইলেকট্রিক্যাল ইঞ্জিনিয়ারের মাধ্যমে যাচাই করুন।'
                          : 'Professional verification required before final design or installation.'}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Mandatory Engineering Disclaimer */}
              <div className="rounded-xl p-3 bg-[#05402e]/8 dark:bg-[#05402e]/40 border border-[#91b7ae]/40 text-[11px] opacity-85 leading-relaxed">
                <strong>{bn ? 'দাবিত্যাগ: ' : 'Disclaimer: '}</strong>
                {bn ? ENGINEERING_DISCLAIMER_BN : ENGINEERING_DISCLAIMER_EN}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
