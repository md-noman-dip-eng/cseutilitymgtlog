import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Gauge,
  History,
  Plus,
  Printer,
  RefreshCw,
  Settings2,
  Trash2,
  Zap,
} from 'lucide-react';
import type { UserProfile } from '../data/sumsSchema';
import {
  GENERATOR_PRESETS,
  MONTH_NAMES_BN,
  MONTH_NAMES_EN,
  MONTH_SHORT_EN,
  aggregatePeriodReports,
  type MonthlyGeneratorReport,
} from '../lib/generatorCalculations';
import {
  dhakaDateISO,
  dhakaTime24,
  formatBDDate,
  type DailyGeneratorLog,
} from '../lib/dailyLogbookCalculations';
import {
  DEFAULT_ENERGY_SETTINGS,
  computeEnergyRows,
  getLoadStatus,
  round2,
  summarizeEnergyPeriod,
  type ElectricityTariff,
  type ElectricityTariffInput,
  type EnergyAuditLog,
  type EnergyMeterReading,
  type EnergyMeterReadingInput,
  type EnergyMeterSettings,
  type LoadStatus,
} from '../lib/energyTransformerCalculations';
import {
  deleteElectricityTariff,
  deleteEnergyMeterReading,
  fetchDailyGeneratorLogs,
  fetchElectricityTariffs,
  fetchEnergyAuditLogs,
  fetchEnergyMeterReadings,
  fetchEnergyMeterSettings,
  fetchMonthlyGeneratorReports,
  formatTimestamp,
  saveElectricityTariff,
  saveEnergyMeterReading,
  saveEnergyMeterSettings,
} from '../lib/sumsService';
import { getFriendlyFirestoreError } from '../lib/firebase';
import { useToast } from './ToastProvider';

type SubTab = 'dashboard' | 'logbook' | 'reports' | 'transformer' | 'integration' | 'settings';

const parseOpt = (v: string): number | null => {
  if (v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const fmtNum = (n: number | null | undefined, digits = 2): string => {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return n.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
};

const fmtBDT = (n: number | null | undefined): string => {
  if (n === null || n === undefined || !Number.isFinite(n)) return 'N/A';
  return `৳ ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

const lastDayOfMonth = (year: number, month: number): string => {
  const d = new Date(year, month, 0).getDate();
  return `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

const firstDayOfMonth = (year: number, month: number): string =>
  `${year}-${String(month).padStart(2, '0')}-01`;

const PIE_COLORS = ['#00994d', '#d97706', '#0284c7', '#8dc63f', '#64748b'];

function loadStatusStyle(status: LoadStatus): string {
  switch (status) {
    case 'Overload Warning':
      return 'bg-red-600/15 text-red-700 dark:text-red-300 border-red-600/35';
    case 'High Load':
      return 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/35';
    case 'Normal Load':
      return 'bg-[#00994d]/15 text-[#05402e] dark:text-[#8dc63f] border-[#00994d]/35';
    case 'Low Load':
      return 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/35';
    default:
      return 'bg-slate-500/10 text-slate-600 dark:text-slate-300 border-slate-500/25';
  }
}

export function EnergyTransformerView({ bn, user }: { bn: boolean; user: UserProfile }) {
  const { notify } = useToast();
  const isAdmin = user.role === 'admin';
  const canWrite = user.role === 'admin' || user.role === 'operator';
  const todayISO = dhakaDateISO();
  const [curYear, curMonth] = todayISO.split('-').map(Number);

  const [tab, setTab] = useState<SubTab>('dashboard');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [readings, setReadings] = useState<EnergyMeterReading[]>([]);
  const [tariffs, setTariffs] = useState<ElectricityTariff[]>([]);
  const [settings, setSettings] = useState<EnergyMeterSettings>(DEFAULT_ENERGY_SETTINGS);
  const [auditLogs, setAuditLogs] = useState<EnergyAuditLog[]>([]);
  const [genReports, setGenReports] = useState<MonthlyGeneratorReport[]>([]);
  const [genDailyLogs, setGenDailyLogs] = useState<DailyGeneratorLog[]>([]);

  // Filters
  const [selYear, setSelYear] = useState<number>(curYear);
  const [selMonth, setSelMonth] = useState<number>(curMonth);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  // Reading Form State
  const [showEntryForm, setShowEntryForm] = useState(false);
  const [editingDate, setEditingDate] = useState<string | null>(null);
  const [formDate, setFormDate] = useState(todayISO);
  const [formTime, setFormTime] = useState(dhakaTime24());
  const [totalKwh, setTotalKwh] = useState('');
  const [peakKwh, setPeakKwh] = useState('');
  const [offPeakKwh, setOffPeakKwh] = useState('');
  const [kvah, setKvah] = useState('');
  const [kvarh, setKvarh] = useState('');
  const [powerFactor, setPowerFactor] = useState('');
  const [loadKw, setLoadKw] = useState('');
  const [meterReset, setMeterReset] = useState(false);
  const [resetNote, setResetNote] = useState('');
  const [remarks, setRemarks] = useState('');
  const [operatorName, setOperatorName] = useState(user.displayName || '');
  const [deleteTarget, setDeleteTarget] = useState<EnergyMeterReading | null>(null);

  // Tariff Form State (Admin only)
  const [editingTariffId, setEditingTariffId] = useState<string | null>(null);
  const [trfName, setTrfName] = useState('');
  const [trfStart, setTrfStart] = useState(todayISO);
  const [trfEnd, setTrfEnd] = useState('');
  const [trfPeak, setTrfPeak] = useState('');
  const [trfOff, setTrfOff] = useState('');
  const [trfFlat, setTrfFlat] = useState('');
  const [trfDemand, setTrfDemand] = useState('');
  const [trfDemandUnit, setTrfDemandUnit] = useState<'kw' | 'kva'>('kw');
  const [trfFixed, setTrfFixed] = useState('');
  const [trfMeterRent, setTrfMeterRent] = useState('');
  const [trfPfPenalty, setTrfPfPenalty] = useState('');
  const [trfVat, setTrfVat] = useState('');
  const [trfOther, setTrfOther] = useState('');
  const [deleteTariffId, setDeleteTariffId] = useState<string | null>(null);

  // Settings Form State (Admin only)
  const [cfgCap, setCfgCap] = useState('315');
  const [cfgHv, setCfgHv] = useState('11 kV');
  const [cfgLv, setCfgLv] = useState('415 V');
  const [cfgMeter, setCfgMeter] = useState('ST Energy Meter (3-Phase)');
  const [cfgTol, setCfgTol] = useState('1');
  const [cfgPf, setCfgPf] = useState('0.9');
  const [cfgLow, setCfgLow] = useState('50');
  const [cfgHigh, setCfgHigh] = useState('80');
  const [cfgNoLoad, setCfgNoLoad] = useState('');
  const [cfgFullLoad, setCfgFullLoad] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [r, t, s, aud, mGen, dGen] = await Promise.all([
        fetchEnergyMeterReadings(),
        fetchElectricityTariffs(),
        fetchEnergyMeterSettings(),
        fetchEnergyAuditLogs(),
        fetchMonthlyGeneratorReports().catch(() => [] as MonthlyGeneratorReport[]),
        fetchDailyGeneratorLogs().catch(() => [] as DailyGeneratorLog[]),
      ]);
      setReadings(r);
      setTariffs(t);
      setSettings(s);
      setAuditLogs(aud);
      setGenReports(mGen);
      setGenDailyLogs(dGen);

      setCfgCap(String(s.transformer_capacity_kva ?? 315));
      setCfgHv(s.system_voltage_hv ?? '11 kV');
      setCfgLv(s.system_voltage_lv ?? '415 V');
      setCfgMeter(s.meter_name ?? 'ST Energy Meter (3-Phase)');
      setCfgTol(String(s.tolerance_kwh ?? 1));
      setCfgPf(String(s.target_pf ?? 0.9));
      setCfgLow(String(s.load_normal_pct ?? 50));
      setCfgHigh(String(s.load_high_pct ?? 80));
      setCfgNoLoad(s.no_load_loss_kw !== null ? String(s.no_load_loss_kw) : '');
      setCfgFullLoad(s.full_load_loss_kw !== null ? String(s.full_load_loss_kw) : '');
    } catch (error) {
      const fr = getFriendlyFirestoreError(error);
      notify('error', fr.title, fr.description);
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // All computed chronological rows
  const computedRows = useMemo(
    () => computeEnergyRows(readings, tariffs, settings),
    [readings, tariffs, settings]
  );

  // Month bounds
  const monthStart = firstDayOfMonth(selYear, selMonth);
  const monthEnd = lastDayOfMonth(selYear, selMonth);
  const prevYearForMonth = selMonth === 1 ? selYear - 1 : selYear;
  const prevMonthNum = selMonth === 1 ? 12 : selMonth - 1;
  const prevMonthStart = firstDayOfMonth(prevYearForMonth, prevMonthNum);
  const prevMonthEnd = lastDayOfMonth(prevYearForMonth, prevMonthNum);

  const monthRows = useMemo(
    () => computedRows.filter((r) => r.reading.reading_date >= monthStart && r.reading.reading_date <= monthEnd),
    [computedRows, monthStart, monthEnd]
  );

  const monthSummary = useMemo(
    () => summarizeEnergyPeriod(computedRows, monthStart, monthEnd, tariffs, settings, 1),
    [computedRows, monthStart, monthEnd, tariffs, settings]
  );

  const prevMonthSummary = useMemo(
    () => summarizeEnergyPeriod(computedRows, prevMonthStart, prevMonthEnd, tariffs, settings, 1),
    [computedRows, prevMonthStart, prevMonthEnd, tariffs, settings]
  );

  const yearSummary = useMemo(
    () => summarizeEnergyPeriod(computedRows, `${selYear}-01-01`, `${selYear}-12-31`, tariffs, settings, 12),
    [computedRows, selYear, tariffs, settings]
  );

  const prevYearSummary = useMemo(
    () => summarizeEnergyPeriod(computedRows, `${selYear - 1}-01-01`, `${selYear - 1}-12-31`, tariffs, settings, 12),
    [computedRows, selYear, tariffs, settings]
  );

  // Today's reading delta
  const todayRow = useMemo(
    () => computedRows.find((r) => r.reading.reading_date === todayISO) ?? null,
    [computedRows, todayISO]
  );

  // Latest row for current transformer loading
  const latestRow = useMemo(
    () => (computedRows.length > 0 ? computedRows[computedRows.length - 1] : null),
    [computedRows]
  );

  // Generator integration for selected month & year
  const genMonthReports = useMemo(
    () => genReports.filter((r) => r.report_year === selYear && r.report_month === selMonth),
    [genReports, selYear, selMonth]
  );
  const genMonthAgg = useMemo(
    () => aggregatePeriodReports(genMonthReports),
    [genMonthReports]
  );

  const genYearAgg = useMemo(
    () => aggregatePeriodReports(genReports.filter((r) => r.report_year === selYear)),
    [genReports, selYear]
  );

  const genDailyMonthHours = useMemo(() => {
    const filtered = genDailyLogs.filter((l) => l.log_date >= monthStart && l.log_date <= monthEnd);
    return round2(filtered.reduce((s, l) => s + (l.daily_running_hours ?? 0), 0));
  }, [genDailyLogs, monthStart, monthEnd]);

  // Monthly series for current year (Charts 4, 5, 10)
  const monthlySeries = useMemo(() => {
    return Array.from({ length: 12 }, (_, idx) => {
      const m = idx + 1;
      const ms = firstDayOfMonth(selYear, m);
      const me = lastDayOfMonth(selYear, m);
      const sum = summarizeEnergyPeriod(computedRows, ms, me, tariffs, settings, 1);
      const gm = aggregatePeriodReports(genReports.filter((r) => r.report_year === selYear && r.report_month === m));
      return {
        month: MONTH_SHORT_EN[idx],
        monthBn: MONTH_NAMES_BN[idx],
        utilityKwh: sum.total_kwh ?? 0,
        peakKwh: sum.peak_kwh ?? 0,
        offPeakKwh: sum.off_peak_kwh ?? 0,
        cost: sum.estimated_bill_total ?? sum.energy_cost ?? 0,
        genKwh: round2(gm.total_kwh),
        genCost: round2(gm.total_fuel_cost),
        hasData: sum.readingCount > 0,
      };
    });
  }, [computedRows, genReports, selYear, tariffs, settings]);

  // Quarterly summary Q1–Q4
  const quarterlySeries = useMemo(() => {
    const defs = [
      { key: 'Q1', label: 'Q1 (Jan–Mar)', s: `${selYear}-01-01`, e: `${selYear}-03-31`, mStart: 1, mEnd: 3 },
      { key: 'Q2', label: 'Q2 (Apr–Jun)', s: `${selYear}-04-01`, e: `${selYear}-06-30`, mStart: 4, mEnd: 6 },
      { key: 'Q3', label: 'Q3 (Jul–Sep)', s: `${selYear}-07-01`, e: `${selYear}-09-30`, mStart: 7, mEnd: 9 },
      { key: 'Q4', label: 'Q4 (Oct–Dec)', s: `${selYear}-10-01`, e: `${selYear}-12-31`, mStart: 10, mEnd: 12 },
    ];
    return defs.map((d, i) => {
      const sum = summarizeEnergyPeriod(computedRows, d.s, d.e, tariffs, settings, 3);
      const prevSum =
        i > 0
          ? summarizeEnergyPeriod(computedRows, defs[i - 1].s, defs[i - 1].e, tariffs, settings, 3)
          : null;
      const qoqPct =
        prevSum && prevSum.total_kwh && prevSum.total_kwh > 0 && sum.total_kwh !== null
          ? round2(((sum.total_kwh - prevSum.total_kwh) / prevSum.total_kwh) * 100)
          : null;
      return {
        ...d,
        summary: sum,
        totalKwh: sum.total_kwh ?? 0,
        peakKwh: sum.peak_kwh ?? 0,
        offPeakKwh: sum.off_peak_kwh ?? 0,
        cost: sum.estimated_bill_total ?? sum.energy_cost ?? 0,
        qoqPct,
      };
    });
  }, [computedRows, selYear, tariffs, settings]);

  // Multi-year trend
  const yearlySeries = useMemo(() => {
    const years = Array.from(new Set([selYear - 2, selYear - 1, selYear, ...readings.map((r) => Number(r.reading_date.slice(0, 4)))])).sort((a, b) => a - b);
    return years.map((yr) => {
      const sum = summarizeEnergyPeriod(computedRows, `${yr}-01-01`, `${yr}-12-31`, tariffs, settings, 12);
      return {
        year: String(yr),
        totalKwh: sum.total_kwh ?? 0,
        cost: sum.estimated_bill_total ?? sum.energy_cost ?? 0,
        avgPf: sum.avg_pf ?? 0,
      };
    });
  }, [computedRows, readings, selYear, tariffs, settings]);

  // Daily chart data for selected month
  const dailyChartData = useMemo(() => {
    return monthRows
      .filter((r) => r.daily_total_kwh !== null && r.prev)
      .map((r) => ({
        dateLabel: r.reading.reading_date.slice(8, 10),
        fullDate: formatBDDate(r.reading.reading_date),
        totalKwh: r.daily_total_kwh ?? 0,
        peakKwh: r.daily_peak_kwh ?? 0,
        offPeakKwh: r.daily_off_peak_kwh ?? 0,
        loadingPct: r.transformer_loading_pct ?? null,
        pf: r.reading.power_factor ?? r.energy_pf ?? null,
      }));
  }, [monthRows]);

  // Peak vs Off-Peak doughnut data
  const peakPieData = useMemo(() => {
    const p = monthSummary.peak_kwh ?? 0;
    const o = monthSummary.off_peak_kwh ?? 0;
    if (p <= 0 && o <= 0) return [];
    return [
      { name: bn ? 'পিক (Peak)' : 'Peak kWh', value: round2(p) },
      { name: bn ? 'অফ-পিক (Off-Peak)' : 'Off-Peak kWh', value: round2(o) },
    ];
  }, [monthSummary, bn]);

  // Cost breakdown pie data
  const costPieData = useMemo(() => {
    const rows = [
      { name: bn ? 'পিক খরচ' : 'Peak Cost', value: round2(monthSummary.peak_cost ?? 0) },
      { name: bn ? 'অফ-পিক খরচ' : 'Off-Peak Cost', value: round2(monthSummary.off_peak_cost ?? 0) },
      { name: bn ? 'ফিক্সড/ডিমান্ড/ভ্যাট' : 'Fixed / Demand / VAT', value: round2(monthSummary.monthly_fixed_charges ?? 0) },
    ].filter((x) => x.value > 0);
    return rows;
  }, [monthSummary, bn]);

  // Live Entry Form Preview
  const prevReadingForForm = useMemo(() => {
    const prior = readings
      .filter((r) => r.reading_date < formDate)
      .sort((a, b) => b.reading_date.localeCompare(a.reading_date));
    return prior[0] ?? null;
  }, [readings, formDate]);

  const formPreview = useMemo(() => {
    const t = parseOpt(totalKwh);
    const p = parseOpt(peakKwh);
    const o = parseOpt(offPeakKwh);
    const tol = settings.tolerance_kwh ?? 1;
    const sumPO = p !== null && o !== null ? round2(p + o) : null;
    const deltaT = t !== null && prevReadingForForm ? round2(t - prevReadingForForm.total_kwh) : null;
    const deltaP = p !== null && prevReadingForForm ? round2(p - prevReadingForForm.peak_kwh) : null;
    const deltaO = o !== null && prevReadingForForm ? round2(o - prevReadingForForm.off_peak_kwh) : null;
    const decrease =
      (deltaT !== null && deltaT < 0) ||
      (deltaP !== null && deltaP < 0) ||
      (deltaO !== null && deltaO < 0);
    const mismatchDiff =
      t !== null && sumPO !== null ? round2(Math.abs(t - sumPO)) : null;
    const dailyMismatchDiff =
      deltaT !== null && deltaP !== null && deltaO !== null
        ? round2(Math.abs(deltaT - (deltaP + deltaO)))
        : null;
    const hasMismatch =
      (mismatchDiff !== null && mismatchDiff > tol) ||
      (dailyMismatchDiff !== null && dailyMismatchDiff > tol);
    const kv = parseOpt(kvah);
    const previewPf =
      deltaT !== null && kv !== null && prevReadingForForm?.kvah != null && kv > prevReadingForForm.kvah
        ? Math.min(1, round2(deltaT / (kv - prevReadingForForm.kvah)))
        : null;
    return { deltaT, deltaP, deltaO, decrease, hasMismatch, mismatchDiff, sumPO, previewPf };
  }, [totalKwh, peakKwh, offPeakKwh, kvah, prevReadingForForm, settings.tolerance_kwh]);

  // Filtered Logbook Rows
  const filteredLogRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...monthRows]
      .reverse()
      .filter((r) => {
        if (!q) return true;
        return (
          r.reading.reading_date.includes(q) ||
          formatBDDate(r.reading.reading_date).includes(q) ||
          (r.reading.operator_name ?? '').toLowerCase().includes(q) ||
          (r.reading.remarks ?? '').toLowerCase().includes(q)
        );
      });
  }, [monthRows, search]);

  const totalPages = Math.max(1, Math.ceil(filteredLogRows.length / pageSize));
  const pagedLogRows = useMemo(
    () => filteredLogRows.slice((page - 1) * pageSize, page * pageSize),
    [filteredLogRows, page]
  );

  // Handlers
  const clearEntryForm = () => {
    setEditingDate(null);
    setFormDate(todayISO);
    setFormTime(dhakaTime24());
    setTotalKwh('');
    setPeakKwh('');
    setOffPeakKwh('');
    setKvah('');
    setKvarh('');
    setPowerFactor('');
    setLoadKw('');
    setMeterReset(false);
    setResetNote('');
    setRemarks('');
    setOperatorName(user.displayName || '');
  };

  const openEditReading = (r: EnergyMeterReading) => {
    setEditingDate(r.reading_date);
    setFormDate(r.reading_date);
    setFormTime(r.reading_time ?? '');
    setTotalKwh(String(r.total_kwh));
    setPeakKwh(String(r.peak_kwh));
    setOffPeakKwh(String(r.off_peak_kwh));
    setKvah(r.kvah !== null ? String(r.kvah) : '');
    setKvarh(r.kvarh !== null ? String(r.kvarh) : '');
    setPowerFactor(r.power_factor !== null ? String(r.power_factor) : '');
    setLoadKw(r.load_kw !== null ? String(r.load_kw) : '');
    setMeterReset(Boolean(r.meter_reset));
    setResetNote(r.reset_note ?? '');
    setRemarks(r.remarks ?? '');
    setOperatorName(r.operator_name ?? user.displayName ?? '');
    setShowEntryForm(true);
    setTab('logbook');
  };

  const handleSaveReading = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    const t = parseOpt(totalKwh);
    const p = parseOpt(peakKwh);
    const o = parseOpt(offPeakKwh);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(formDate)) {
      notify('warning', bn ? 'সঠিক তারিখ নির্বাচন করুন' : 'Please select a valid date');
      return;
    }
    if (t === null || p === null || o === null || t < 0 || p < 0 || o < 0) {
      notify('warning', bn ? 'Total, Peak এবং Off-Peak রিডিং দিন' : 'Total, Peak and Off-Peak readings are required');
      return;
    }
    const pfVal = parseOpt(powerFactor);
    if (pfVal !== null && (pfVal < 0 || pfVal > 1)) {
      notify('warning', bn ? 'পাওয়ার ফ্যাক্টর ০ থেকে ১ এর মধ্যে হতে হবে' : 'Power Factor must be between 0 and 1');
      return;
    }
    if (formPreview.decrease && !meterReset) {
      notify(
        'error',
        bn ? 'রিডিং পূর্ববর্তী মানের চেয়ে কম' : 'Reading decreased',
        bn
          ? 'মিটার রিসেট/পরিবর্তন হয়ে থাকলে নিচে "Meter Reset" টিক দিন এবং কারণ লিখুন।'
          : 'Enable "Meter Reset / Replacement" and provide a reason before saving.'
      );
      return;
    }
    if (meterReset && !resetNote.trim()) {
      notify('warning', bn ? 'মিটার রিসেটের কারণ লিখুন' : 'Reset reason is required');
      return;
    }

    const input: EnergyMeterReadingInput = {
      reading_date: formDate,
      reading_time: formTime || null,
      total_kwh: t,
      peak_kwh: p,
      off_peak_kwh: o,
      kvah: parseOpt(kvah),
      kvarh: parseOpt(kvarh),
      power_factor: pfVal,
      load_kw: parseOpt(loadKw),
      meter_reset: meterReset,
      reset_note: meterReset ? resetNote.trim() : null,
      remarks: remarks.trim() || null,
      operator_name: operatorName.trim() || user.displayName,
    };

    setSaving(true);
    try {
      await saveEnergyMeterReading(user, input, { isEdit: Boolean(editingDate) });
      notify(
        'success',
        editingDate
          ? (bn ? 'রিডিং আপডেট হয়েছে' : 'Reading updated')
          : (bn ? 'নতুন মিটার রিডিং সংরক্ষিত হয়েছে' : 'ST Meter reading saved'),
        formPreview.hasMismatch
          ? (bn ? 'সতর্কতা: Total ও (Peak+Off-Peak) এর মধ্যে পার্থক্য আছে।' : 'Note: Total differs from Peak + Off-Peak.')
          : undefined
      );
      clearEntryForm();
      setShowEntryForm(false);
      await loadAll();
    } catch (error) {
      const msg = error instanceof Error ? error.message : '';
      if (msg.startsWith('DUPLICATE_ENERGY_READING:')) {
        notify(
          'error',
          bn ? 'এই তারিখের রিডিং ইতিমধ্যে আছে' : 'Duplicate date entry',
          bn ? 'তালিকা থেকে Edit বাটন দিয়ে আপডেট করুন।' : 'Use Edit on the existing row to update it.'
        );
      } else {
        const fr = getFriendlyFirestoreError(error);
        notify('error', fr.title, fr.description);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDeleteReading = async () => {
    if (!isAdmin || !deleteTarget) return;
    setSaving(true);
    try {
      await deleteEnergyMeterReading(user, deleteTarget);
      notify('success', bn ? 'রিডিং মুছে ফেলা হয়েছে' : 'Reading deleted');
      setDeleteTarget(null);
      await loadAll();
    } catch (error) {
      const fr = getFriendlyFirestoreError(error);
      notify('error', fr.title, fr.description);
    } finally {
      setSaving(false);
    }
  };

  const resetTariffForm = () => {
    setEditingTariffId(null);
    setTrfName('');
    setTrfStart(todayISO);
    setTrfEnd('');
    setTrfPeak('');
    setTrfOff('');
    setTrfFlat('');
    setTrfDemand('');
    setTrfDemandUnit('kw');
    setTrfFixed('');
    setTrfMeterRent('');
    setTrfPfPenalty('');
    setTrfVat('');
    setTrfOther('');
  };

  const openEditTariff = (t: ElectricityTariff) => {
    setEditingTariffId(t.id);
    setTrfName(t.name);
    setTrfStart(t.effective_start);
    setTrfEnd(t.effective_end ?? '');
    setTrfPeak(t.peak_rate !== null ? String(t.peak_rate) : '');
    setTrfOff(t.off_peak_rate !== null ? String(t.off_peak_rate) : '');
    setTrfFlat(t.flat_rate !== null ? String(t.flat_rate) : '');
    setTrfDemand(t.demand_charge !== null ? String(t.demand_charge) : '');
    setTrfDemandUnit(t.demand_unit);
    setTrfFixed(t.fixed_charge !== null ? String(t.fixed_charge) : '');
    setTrfMeterRent(t.meter_rent !== null ? String(t.meter_rent) : '');
    setTrfPfPenalty(t.pf_penalty_rate !== null ? String(t.pf_penalty_rate) : '');
    setTrfVat(t.vat_percent !== null ? String(t.vat_percent) : '');
    setTrfOther(t.other_charges !== null ? String(t.other_charges) : '');
  };

  const handleSaveTariff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    if (!trfName.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(trfStart)) {
      notify('warning', bn ? 'ট্যারিফের নাম ও শুরুর তারিখ দিন' : 'Tariff name and start date are required');
      return;
    }
    const payload: ElectricityTariffInput = {
      name: trfName.trim(),
      effective_start: trfStart,
      effective_end: trfEnd.trim() || null,
      peak_rate: parseOpt(trfPeak),
      off_peak_rate: parseOpt(trfOff),
      flat_rate: parseOpt(trfFlat),
      demand_charge: parseOpt(trfDemand),
      demand_unit: trfDemandUnit,
      fixed_charge: parseOpt(trfFixed),
      meter_rent: parseOpt(trfMeterRent),
      pf_penalty_rate: parseOpt(trfPfPenalty),
      vat_percent: parseOpt(trfVat),
      other_charges: parseOpt(trfOther),
    };
    setSaving(true);
    try {
      await saveElectricityTariff(user, payload, editingTariffId || undefined);
      notify('success', bn ? 'ট্যারিফ সংরক্ষিত হয়েছে' : 'Tariff schedule saved');
      resetTariffForm();
      await loadAll();
    } catch (error) {
      const fr = getFriendlyFirestoreError(error);
      notify('error', fr.title, fr.description);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteTariff = async (id: string) => {
    if (!isAdmin) return;
    setSaving(true);
    try {
      await deleteElectricityTariff(user, id);
      setDeleteTariffId(null);
      notify('success', bn ? 'ট্যারিফ মুছে ফেলা হয়েছে' : 'Tariff deleted');
      await loadAll();
    } catch (error) {
      const fr = getFriendlyFirestoreError(error);
      notify('error', fr.title, fr.description);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setSaving(true);
    try {
      await saveEnergyMeterSettings(user, {
        transformer_capacity_kva: Math.max(1, Number(cfgCap) || 315),
        system_voltage_hv: cfgHv.trim() || '11 kV',
        system_voltage_lv: cfgLv.trim() || '415 V',
        meter_name: cfgMeter.trim() || 'ST Energy Meter (3-Phase)',
        tolerance_kwh: parseOpt(cfgTol) ?? 1,
        target_pf: parseOpt(cfgPf) ?? 0.9,
        load_normal_pct: parseOpt(cfgLow) ?? 50,
        load_high_pct: parseOpt(cfgHigh) ?? 80,
        no_load_loss_kw: parseOpt(cfgNoLoad),
        full_load_loss_kw: parseOpt(cfgFullLoad),
      });
      notify('success', bn ? 'ট্রান্সফরমার সেটিংস আপডেট হয়েছে' : 'Transformer settings updated');
      await loadAll();
    } catch (error) {
      const fr = getFriendlyFirestoreError(error);
      notify('error', fr.title, fr.description);
    } finally {
      setSaving(false);
    }
  };

  // Exports
  const buildExportRows = () =>
    monthRows.map((r) => ({
      Date: formatBDDate(r.reading.reading_date),
      Time: r.reading.reading_time ?? '',
      'Total kWh (Cum.)': r.reading.total_kwh,
      'Peak kWh (Cum.)': r.reading.peak_kwh,
      'Off-Peak kWh (Cum.)': r.reading.off_peak_kwh,
      'kVAh (Cum.)': r.reading.kvah ?? '',
      'kVArh (Cum.)': r.reading.kvarh ?? '',
      'Daily Total kWh': r.daily_total_kwh ?? '',
      'Daily Peak kWh': r.daily_peak_kwh ?? '',
      'Daily Off-Peak kWh': r.daily_off_peak_kwh ?? '',
      'Energy PF': r.energy_pf ?? '',
      'Meter PF': r.reading.power_factor ?? '',
      'Load kW': r.reading.load_kw ?? '',
      'Transformer Load %': r.transformer_loading_pct ?? '',
      'Est. Energy Cost (BDT)': r.energy_cost ?? '',
      'Warning': [
        r.hasMismatchWarning ? `Mismatch (${r.discrepancy_kwh})` : '',
        r.hasDecreaseWarning ? 'Decreased' : '',
        r.reading.meter_reset ? 'Reset' : '',
      ].filter(Boolean).join('; '),
      Operator: r.reading.operator_name ?? '',
      Remarks: r.reading.remarks ?? '',
    }));

  const exportExcel = () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(buildExportRows());
    XLSX.utils.book_append_sheet(wb, ws, 'ST_Energy_Logbook');
    const summaryRows = [
      { Metric: 'Office Name', Value: 'CSE Utility Log Management (Chittagong Stock Exchange)' },
      { Metric: 'Transformer Capacity', Value: `${settings.transformer_capacity_kva} kVA (${settings.system_voltage_hv} / ${settings.system_voltage_lv})` },
      { Metric: 'Meter', Value: settings.meter_name ?? 'ST Energy Meter' },
      { Metric: 'Period', Value: `${MONTH_NAMES_EN[selMonth - 1]} ${selYear}` },
      { Metric: 'Total Utility kWh', Value: monthSummary.total_kwh ?? 'N/A' },
      { Metric: 'Peak kWh', Value: monthSummary.peak_kwh ?? 'N/A' },
      { Metric: 'Off-Peak kWh', Value: monthSummary.off_peak_kwh ?? 'N/A' },
      { Metric: 'Energy Cost (BDT)', Value: monthSummary.energy_cost ?? 'N/A' },
      { Metric: 'Fixed/Demand/VAT (BDT)', Value: monthSummary.monthly_fixed_charges ?? 'N/A' },
      { Metric: 'Estimated Bill Total (BDT)', Value: monthSummary.estimated_bill_total ?? 'N/A' },
      { Metric: 'Avg Rate (BDT/kWh)', Value: monthSummary.avg_rate ?? 'N/A' },
      { Metric: 'Avg PF', Value: monthSummary.avg_pf ?? 'N/A' },
      { Metric: 'Load Factor %', Value: monthSummary.load_factor_pct ?? 'N/A' },
      { Metric: 'Missing Dates Count', Value: monthSummary.missingDates.length },
      { Metric: 'Prepared By', Value: user.displayName },
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Summary');
    XLSX.writeFile(wb, `CSE_Energy_Transformer_${selYear}_${String(selMonth).padStart(2, '0')}.xlsx`);
    notify('success', bn ? 'Excel ফাইল ডাউনলোড হয়েছে' : 'Excel exported');
  };

  const exportCSV = () => {
    const ws = XLSX.utils.json_to_sheet(buildExportRows());
    const csv = XLSX.utils.sheet_to_csv(ws);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `CSE_Energy_Transformer_${selYear}_${String(selMonth).padStart(2, '0')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    notify('success', bn ? 'CSV ফাইল ডাউনলোড হয়েছে' : 'CSV exported');
  };

  const exportPDF = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    doc.setFontSize(15);
    doc.setTextColor(5, 64, 46);
    doc.text('CSE Utility Log Management — Smart Energy Meter & Transformer Report', 40, 40);
    doc.setFontSize(9.5);
    doc.setTextColor(40);
    doc.text(
      `Transformer: ${settings.transformer_capacity_kva} kVA (${settings.system_voltage_hv}/${settings.system_voltage_lv})  |  Meter: ${settings.meter_name ?? 'ST Energy Meter'}  |  Period: ${MONTH_NAMES_EN[selMonth - 1]} ${selYear}`,
      40,
      58
    );
    doc.text(
      `Total: ${fmtNum(monthSummary.total_kwh)} kWh  |  Peak: ${fmtNum(monthSummary.peak_kwh)} kWh  |  Off-Peak: ${fmtNum(monthSummary.off_peak_kwh)} kWh  |  Est. Bill: ${fmtBDT(monthSummary.estimated_bill_total)}  |  Avg PF: ${fmtNum(monthSummary.avg_pf)}`,
      40,
      74
    );

    let y = 98;
    doc.setFontSize(8);
    doc.setFillColor(5, 64, 46);
    doc.setTextColor(255);
    doc.rect(40, y - 10, 760, 16, 'F');
    const cols = [44, 108, 152, 224, 294, 368, 434, 502, 568, 632, 700];
    const headers = ['Date', 'Time', 'Total kWh', 'Peak kWh', 'Off-Peak', 'Daily kWh', 'PF', 'Load %', 'Est. Cost', 'Operator', 'Flag'];
    headers.forEach((h, i) => doc.text(h, cols[i], y + 2));
    y += 18;
    doc.setTextColor(20);

    monthRows.slice(0, 34).forEach((r) => {
      if (y > 515) {
        doc.addPage();
        y = 44;
      }
      const vals = [
        formatBDDate(r.reading.reading_date),
        r.reading.reading_time ?? '',
        fmtNum(r.reading.total_kwh),
        fmtNum(r.reading.peak_kwh),
        fmtNum(r.reading.off_peak_kwh),
        fmtNum(r.daily_total_kwh),
        fmtNum(r.reading.power_factor ?? r.energy_pf),
        r.transformer_loading_pct !== null ? `${fmtNum(r.transformer_loading_pct, 1)}%` : '—',
        r.energy_cost !== null ? fmtNum(r.energy_cost) : 'N/A',
        (r.reading.operator_name ?? '').slice(0, 12),
        r.hasMismatchWarning ? 'Mismatch' : r.hasDecreaseWarning ? 'Decrease' : r.reading.meter_reset ? 'Reset' : 'OK',
      ];
      vals.forEach((v, i) => doc.text(String(v), cols[i], y));
      y += 13;
    });

    doc.setFontSize(8.5);
    doc.setTextColor(70);
    doc.text(
      `Prepared By: ${user.displayName}          Approved By: ______________________          Date: ${formatBDDate(todayISO)}`,
      40,
      565
    );
    doc.text('Note: Estimated cost is calculated from configured tariffs and may differ from official utility bill.', 40, 578);
    doc.save(`CSE_Energy_Transformer_${selYear}_${String(selMonth).padStart(2, '0')}.pdf`);
    notify('success', bn ? 'PDF রিপোর্ট তৈরি হয়েছে' : 'PDF exported');
  };

  // Calculations for 10 KPI cards
  const totalFacilityMonthKwh =
    monthSummary.total_kwh !== null ? round2(monthSummary.total_kwh + genMonthAgg.total_kwh) : round2(genMonthAgg.total_kwh);
  const totalUtilityCost =
    (monthSummary.estimated_bill_total ?? monthSummary.energy_cost ?? 0) + genMonthAgg.total_fuel_cost;
  const currentLoadingPct = latestRow?.transformer_loading_pct ?? null;
  const currentLoadStatus = getLoadStatus(currentLoadingPct, settings);
  const momDeltaPct =
    prevMonthSummary.total_kwh && prevMonthSummary.total_kwh > 0 && monthSummary.total_kwh !== null
      ? round2(((monthSummary.total_kwh - prevMonthSummary.total_kwh) / prevMonthSummary.total_kwh) * 100)
      : null;
  const yoyDeltaPct =
    prevYearSummary.total_kwh && prevYearSummary.total_kwh > 0 && yearSummary.total_kwh !== null
      ? round2(((yearSummary.total_kwh - prevYearSummary.total_kwh) / prevYearSummary.total_kwh) * 100)
      : null;
  const hasLowPfAlert =
    monthSummary.avg_pf !== null &&
    settings.target_pf !== null &&
    monthSummary.avg_pf < settings.target_pf;

  const yearOptions = Array.from(new Set([curYear - 2, curYear - 1, curYear, curYear + 1, ...readings.map((r) => Number(r.reading_date.slice(0, 4)))])).sort((a, b) => b - a);

  const navItems: { id: SubTab; en: string; bnLabel: string; icon: React.ReactNode }[] = [
    { id: 'dashboard', en: 'Dashboard', bnLabel: 'ড্যাশবোর্ড', icon: <BarChart3 className="w-4 h-4" /> },
    { id: 'logbook', en: 'Entry & Logbook', bnLabel: 'এন্ট্রি ও লগবুক', icon: <BookOpen className="w-4 h-4" /> },
    { id: 'reports', en: 'Reports', bnLabel: 'রিপোর্ট', icon: <FileText className="w-4 h-4" /> },
    { id: 'transformer', en: 'Transformer & PF', bnLabel: 'ট্রান্সফরমার ও PF', icon: <Gauge className="w-4 h-4" /> },
    { id: 'integration', en: 'Gen Integration', bnLabel: 'জেনারেটর সমন্বয়', icon: <Zap className="w-4 h-4" /> },
    { id: 'settings', en: 'Tariffs & Settings', bnLabel: 'ট্যারিফ ও সেটিংস', icon: <Settings2 className="w-4 h-4" /> },
  ];

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="sums-glass rounded-xl p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2 py-0.5 rounded bg-[#05402e] text-[#8dc63f]">
              <Activity className="w-3.5 h-3.5" />
              {settings.transformer_capacity_kva} kVA · {settings.system_voltage_hv} / {settings.system_voltage_lv}
            </span>
            <span className="text-xs opacity-75">{settings.meter_name}</span>
          </div>
          <p className="text-xs opacity-75 mt-1">
            {bn
              ? '৩-ফেজ ST এনার্জি মিটার, ক্রমবর্ধমান রিডিং, ডাইনামিক ট্যারিফ (BDT) ও ট্রান্সফরমার পারফরম্যান্স বিশ্লেষণ'
              : '3-Phase ST Energy Meter cumulative readings, date-effective BDT tariffs & transformer analytics'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <select
            aria-label="Year"
            value={selYear}
            onChange={(e) => { setSelYear(Number(e.target.value)); setPage(1); }}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-[#91b7ae]/70 bg-white/80 dark:bg-[#05291e]/80"
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
          <select
            aria-label="Month"
            value={selMonth}
            onChange={(e) => { setSelMonth(Number(e.target.value)); setPage(1); }}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-[#91b7ae]/70 bg-white/80 dark:bg-[#05291e]/80"
          >
            {MONTH_NAMES_EN.map((m, idx) => (
              <option key={m} value={idx + 1}>{bn ? MONTH_NAMES_BN[idx] : m}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg border border-[#91b7ae]/70 hover:bg-[#00a66d] hover:text-white cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {bn ? 'রিফ্রেশ' : 'Refresh'}
          </button>
          {canWrite && (
            <button
              type="button"
              onClick={() => {
                clearEntryForm();
                setShowEntryForm(true);
                setTab('logbook');
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#00994d] text-white hover:bg-[#05402e] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {bn ? 'নতুন রিডিং' : 'New Reading'}
            </button>
          )}
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-1.5 print:hidden">
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
              tab === item.id
                ? 'bg-[#00994d] text-white border-[#00994d]'
                : 'sums-glass border-[#91b7ae]/60 hover:bg-[#00a66d]/15'
            }`}
          >
            {item.icon}
            {bn ? item.bnLabel : item.en}
          </button>
        ))}
      </div>

      {/* No Tariff Banner */}
      {!loading && tariffs.length === 0 && (
        <div className="rounded-lg px-3.5 py-2.5 border border-amber-500/40 bg-amber-500/10 text-xs flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              {bn
                ? 'কোনো বিদ্যুৎ ট্যারিফ সেট করা হয়নি। আনুমানিক বিল হিসাব করতে Admin হিসেবে "Tariffs & Settings" ট্যাবে রেট যুক্ত করুন।'
                : 'No electricity tariff configured yet. Estimated costs show N/A until Admin adds a date-effective tariff in Tariffs & Settings.'}
            </span>
          </div>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setTab('settings')}
              className="px-2.5 py-1 rounded bg-amber-600 text-white font-medium cursor-pointer"
            >
              {bn ? 'ট্যারিফ যোগ করুন' : 'Configure Tariff'}
            </button>
          )}
        </div>
      )}

      {/* TAB 1: DASHBOARD */}
      {tab === 'dashboard' && (
        <div className="space-y-4">
          {/* 10 Summary Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {[
              { label: bn ? 'আজকের ব্যবহার' : "Today's kWh", value: `${fmtNum(todayRow?.daily_total_kwh)} kWh`, sub: todayRow ? formatBDDate(todayRow.reading.reading_date) : (bn ? 'আজকের এন্ট্রি নেই' : 'No entry today') },
              { label: bn ? 'মাসিক বিদ্যুৎ' : 'Monthly kWh', value: `${fmtNum(monthSummary.total_kwh)} kWh`, sub: momDeltaPct !== null ? `${momDeltaPct >= 0 ? '+' : ''}${momDeltaPct}% MoM` : `${monthSummary.readingCount} ${bn ? 'টি রিডিং' : 'readings'}` },
              { label: bn ? 'আনুমানিক বিদ্যুৎ বিল' : 'Est. Monthly Cost', value: fmtBDT(monthSummary.estimated_bill_total ?? monthSummary.energy_cost), sub: bn ? 'অফিসিয়াল বিল নয়' : 'Estimated (not official bill)' },
              { label: bn ? 'পিক (Peak) kWh' : 'Peak kWh', value: `${fmtNum(monthSummary.peak_kwh)} kWh`, sub: monthSummary.total_kwh ? `${round2(((monthSummary.peak_kwh ?? 0) / monthSummary.total_kwh) * 100)}%` : '—' },
              { label: bn ? 'অফ-পিক kWh' : 'Off-Peak kWh', value: `${fmtNum(monthSummary.off_peak_kwh)} kWh`, sub: monthSummary.total_kwh ? `${round2(((monthSummary.off_peak_kwh ?? 0) / monthSummary.total_kwh) * 100)}%` : '—' },
              { label: bn ? 'গড় ইউনিট রেট' : 'Avg Rate', value: monthSummary.avg_rate !== null ? `৳ ${fmtNum(monthSummary.avg_rate)}/kWh` : 'N/A', sub: bn ? 'এনার্জি খরচ / kWh' : 'Energy cost / kWh' },
              { label: bn ? 'ট্রান্সফরমার লোডিং' : 'Transformer Loading', value: currentLoadingPct !== null ? `${fmtNum(currentLoadingPct, 1)}%` : 'N/A', sub: currentLoadStatus },
              { label: bn ? 'গড় পাওয়ার ফ্যাক্টর' : 'Avg Power Factor', value: fmtNum(monthSummary.avg_pf), sub: hasLowPfAlert ? (bn ? `সতর্কতা (<${settings.target_pf})` : `Low (<${settings.target_pf})`) : `${bn ? 'টার্গেট' : 'Target'}: ${settings.target_pf}` },
              { label: bn ? 'জেনারেটর kWh' : 'Generator kWh', value: `${fmtNum(genMonthAgg.total_kwh)} kWh`, sub: `${fmtNum(genMonthAgg.total_running_hours)} ${bn ? 'ঘণ্টা' : 'hrs'}` },
              { label: bn ? 'মোট ইউটিলিটি খরচ' : 'Total Utility Cost', value: totalUtilityCost > 0 ? fmtBDT(totalUtilityCost) : 'N/A', sub: bn ? 'গ্রিড + জেনারেটর ফুয়েল' : 'Utility + Gen fuel' },
            ].map((card) => (
              <div key={card.label} className="sums-glass rounded-xl p-3 flex flex-col justify-between">
                <span className="text-[11px] font-medium opacity-70">{card.label}</span>
                <span className="text-base sm:text-lg font-bold tabular-nums mt-1 text-[#05402e] dark:text-[#8dc63f]">
                  {card.value}
                </span>
                <span className="text-[11px] opacity-65 mt-0.5 truncate">{card.sub}</span>
              </div>
            ))}
          </div>

          {/* Alerts Row */}
          {(hasLowPfAlert || monthSummary.missingDates.length > 0 || currentLoadStatus === 'Overload Warning' || currentLoadStatus === 'High Load') && (
            <div className="sums-glass rounded-xl p-3 space-y-1.5 text-xs">
              {currentLoadStatus === 'Overload Warning' && (
                <p className="text-red-600 dark:text-red-400 font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4" />
                  {bn ? `ট্রান্সফরমার ওভারলোড সতর্কতা (${fmtNum(currentLoadingPct, 1)}%)!` : `Transformer Overload Warning (${fmtNum(currentLoadingPct, 1)}%)!`}
                </p>
              )}
              {hasLowPfAlert && (
                <p className="text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4" />
                  {bn
                    ? `পাওয়ার ফ্যাক্টর (${fmtNum(monthSummary.avg_pf)}) টার্গেট (${settings.target_pf}) এর নিচে — APFC প্যানেল পরীক্ষা করুন।`
                    : `Average PF (${fmtNum(monthSummary.avg_pf)}) is below target (${settings.target_pf}) — check APFC capacitor bank.`}
                </p>
              )}
              {monthSummary.missingDates.length > 0 && (
                <p className="opacity-80">
                  {bn ? 'মিসিং রিডিং তারিখ সংখ্যা:' : 'Missing dates in selected month:'}{' '}
                  <strong className="tabular-nums">{monthSummary.missingDates.length}</strong>{' '}
                  {bn ? '(কোনো আনুমানিক মান যোগ করা হয়নি)' : '(left blank — no invented values)'}
                </p>
              )}
            </div>
          )}

          {/* 11 Interactive Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* 1. Daily Consumption Bar */}
            <ChartCard title={bn ? '১. দৈনিক বিদ্যুৎ ব্যবহার (kWh)' : '1. Daily Electricity Consumption (kWh)'}>
              <BarChart data={dailyChartData}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                <XAxis dataKey="dateLabel" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="totalKwh" name="kWh" fill="#00994d" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ChartCard>

            {/* 2. Peak vs Off-Peak Bar */}
            <ChartCard title={bn ? '২. দৈনিক Peak বনাম Off-Peak (kWh)' : '2. Peak vs Off-Peak Daily (kWh)'}>
              <BarChart data={dailyChartData}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                <XAxis dataKey="dateLabel" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend />
                <Bar dataKey="peakKwh" name="Peak kWh" stackId="a" fill="#d97706" />
                <Bar dataKey="offPeakKwh" name="Off-Peak kWh" stackId="a" fill="#0284c7" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ChartCard>

            {/* 3. Peak vs Off-Peak Doughnut */}
            <ChartCard title={bn ? '৩. Peak বনাম Off-Peak অনুপাত' : '3. Peak vs Off-Peak Distribution'}>
              {peakPieData.length > 0 ? (
                <PieChart>
                  <Pie data={peakPieData} dataKey="value" nameKey="name" innerRadius={52} outerRadius={86} paddingAngle={3}>
                    {peakPieData.map((entry, idx) => (
                      <Cell key={entry.name} fill={idx === 0 ? '#d97706' : '#0284c7'} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend />
                </PieChart>
              ) : (
                <EmptyChartNote bn={bn} />
              )}
            </ChartCard>

            {/* 4. Monthly Consumption Trend Line */}
            <ChartCard title={bn ? `৪. মাসিক বিদ্যুৎ ট্রেন্ড (${selYear})` : `4. Monthly Electricity Trend (${selYear})`}>
              <LineChart data={monthlySeries}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Line type="monotone" dataKey="utilityKwh" name="Utility kWh" stroke="#00994d" strokeWidth={2.5} dot={{ r: 3 }} />
              </LineChart>
            </ChartCard>

            {/* 5. Monthly Cost Bar */}
            <ChartCard title={bn ? `৫. মাসিক আনুমানিক খরচ (BDT, ${selYear})` : `5. Monthly Estimated Cost (BDT, ${selYear})`}>
              <BarChart data={monthlySeries}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="cost" name="BDT" fill="#05402e" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ChartCard>

            {/* 6. Quarterly Comparison */}
            <ChartCard title={bn ? `৬. ত্রৈমাসিক তুলনা (Q1–Q4, ${selYear})` : `6. Quarterly Comparison (Q1–Q4, ${selYear})`}>
              <BarChart data={quarterlySeries}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                <XAxis dataKey="key" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend />
                <Bar dataKey="peakKwh" name="Peak kWh" fill="#d97706" radius={[4, 4, 0, 0]} />
                <Bar dataKey="offPeakKwh" name="Off-Peak kWh" fill="#0284c7" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ChartCard>

            {/* 7. Yearly Trend */}
            <ChartCard title={bn ? '৭. বাৎসরিক বিদ্যুৎ ট্রেন্ড' : '7. Yearly Electricity Trend'}>
              <LineChart data={yearlySeries}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                <XAxis dataKey="year" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Line type="monotone" dataKey="totalKwh" name="Total kWh" stroke="#0284c7" strokeWidth={2.5} dot={{ r: 4 }} />
              </LineChart>
            </ChartCard>

            {/* 8. Transformer Loading Trend */}
            <ChartCard title={bn ? `৮. ট্রান্সফরমার লোডিং ট্রেন্ড (${settings.transformer_capacity_kva} kVA)` : `8. Transformer Loading Trend (${settings.transformer_capacity_kva} kVA)`}>
              <LineChart data={dailyChartData.filter((d) => d.loadingPct !== null)}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                <XAxis dataKey="dateLabel" tick={{ fontSize: 11 }} />
                <YAxis domain={[0, 110]} tick={{ fontSize: 11 }} />
                <Tooltip />
                <ReferenceLine y={settings.load_high_pct ?? 80} stroke="#d97706" strokeDasharray="4 4" label="High" />
                <ReferenceLine y={100} stroke="#dc2626" strokeDasharray="4 4" label="100%" />
                <Line type="monotone" dataKey="loadingPct" name="Loading %" stroke="#05402e" strokeWidth={2.5} dot={{ r: 3 }} />
              </LineChart>
            </ChartCard>

            {/* 9. Power Factor Trend */}
            <ChartCard title={bn ? '৯. পাওয়ার ফ্যাক্টর (PF) ট্রেন্ড' : '9. Power Factor (PF) Trend'}>
              <LineChart data={dailyChartData.filter((d) => d.pf !== null)}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                <XAxis dataKey="dateLabel" tick={{ fontSize: 11 }} />
                <YAxis domain={[0.5, 1.0]} tick={{ fontSize: 11 }} />
                <Tooltip />
                <ReferenceLine y={settings.target_pf ?? 0.9} stroke="#00994d" strokeDasharray="4 4" label="Target" />
                <Line type="monotone" dataKey="pf" name="PF" stroke="#8dc63f" strokeWidth={2.5} dot={{ r: 3 }} />
              </LineChart>
            </ChartCard>

            {/* 10. Generator vs Utility Comparison */}
            <ChartCard title={bn ? `১০. জেনারেটর বনাম গ্রিড বিদ্যুৎ (${selYear})` : `10. Generator vs Utility Energy (${selYear})`}>
              <BarChart data={monthlySeries}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend />
                <Bar dataKey="utilityKwh" name="Utility (ST Meter)" fill="#00994d" radius={[4, 4, 0, 0]} />
                <Bar dataKey="genKwh" name="Generators (kWh)" fill="#d97706" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ChartCard>

            {/* 11. Electricity Cost Breakdown */}
            <div className="lg:col-span-2">
              <ChartCard title={bn ? '১১. বিদ্যুৎ খরচ বিভাজন (Peak / Off-Peak / Fixed & VAT)' : '11. Electricity Cost Breakdown'}>
                {costPieData.length > 0 ? (
                  <PieChart>
                    <Pie data={costPieData} dataKey="value" nameKey="name" innerRadius={52} outerRadius={86} paddingAngle={3}>
                      {costPieData.map((entry, idx) => (
                        <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(val) => fmtBDT(Number(val))} />
                    <Legend />
                  </PieChart>
                ) : (
                  <EmptyChartNote bn={bn} text={bn ? 'ট্যারিফ সেট করা হলে খরচের বিভাজন দেখা যাবে' : 'Add readings & a tariff schedule to display cost breakdown'} />
                )}
              </ChartCard>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: ENTRY & LOGBOOK */}
      {tab === 'logbook' && (
        <div className="space-y-4">
          {canWrite && showEntryForm && (
            <form onSubmit={(e) => void handleSaveReading(e)} className="sums-glass rounded-xl p-4 space-y-3 border border-[#00994d]/40">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold">
                  {editingDate
                    ? (bn ? `রিডিং সম্পাদনা (${formatBDDate(editingDate)})` : `Edit Reading (${formatBDDate(editingDate)})`)
                    : (bn ? 'দৈনিক ST এনার্জি মিটার এন্ট্রি' : 'Daily ST Energy Meter Entry')}
                </h2>
                {prevReadingForForm && (
                  <span className="text-xs px-2 py-1 rounded bg-[#05402e]/10 border border-[#05402e]/20 tabular-nums">
                    {bn ? 'পূর্ববর্তী রিডিং' : 'Prev'} ({formatBDDate(prevReadingForForm.reading_date)}): Total <strong>{prevReadingForForm.total_kwh}</strong> · Peak {prevReadingForForm.peak_kwh} · Off {prevReadingForForm.off_peak_kwh}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="font-medium">{bn ? 'তারিখ *' : 'Reading Date *'}</span>
                  <input
                    type="date"
                    required
                    disabled={Boolean(editingDate)}
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80 disabled:opacity-60"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium">{bn ? 'সময়' : 'Reading Time'}</span>
                  <input
                    type="time"
                    value={formTime}
                    onChange={(e) => setFormTime(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium">{bn ? 'Total kWh (ক্রমবর্ধমান) *' : 'Total kWh (Cum.) *'}</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={totalKwh}
                    onChange={(e) => setTotalKwh(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80 tabular-nums"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium">{bn ? 'Peak kWh (ক্রমবর্ধমান) *' : 'Peak kWh (Cum.) *'}</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={peakKwh}
                    onChange={(e) => setPeakKwh(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80 tabular-nums"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium">{bn ? 'Off-Peak kWh (ক্রমবর্ধমান) *' : 'Off-Peak kWh (Cum.) *'}</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={offPeakKwh}
                    onChange={(e) => setOffPeakKwh(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80 tabular-nums"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium">kVAh ({bn ? 'ঐচ্ছিক' : 'Optional'})</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={kvah}
                    onChange={(e) => setKvah(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80 tabular-nums"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium">kVArh ({bn ? 'ঐচ্ছিক' : 'Optional'})</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={kvarh}
                    onChange={(e) => setKvarh(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80 tabular-nums"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium">{bn ? 'পাওয়ার ফ্যাক্টর (0–1)' : 'Instant PF (0–1)'}</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="1"
                    value={powerFactor}
                    onChange={(e) => setPowerFactor(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80 tabular-nums"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium">{bn ? 'তাৎক্ষণিক লোড (kW)' : 'Instant Load (kW)'}</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={loadKw}
                    onChange={(e) => setLoadKw(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80 tabular-nums"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium">{bn ? 'অপারেটরের নাম' : 'Operator Name'}</span>
                  <input
                    type="text"
                    value={operatorName}
                    onChange={(e) => setOperatorName(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80"
                  />
                </label>
                <label className="space-y-1 sm:col-span-2">
                  <span className="font-medium">{bn ? 'মন্তব্য' : 'Remarks'}</span>
                  <input
                    type="text"
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80"
                  />
                </label>
              </div>

              {/* Live Calculation Preview */}
              {(formPreview.deltaT !== null || formPreview.sumPO !== null) && (
                <div className="rounded-lg p-2.5 bg-[#05402e]/5 border border-[#91b7ae]/50 text-xs flex flex-wrap items-center gap-4 tabular-nums">
                  {formPreview.deltaT !== null && (
                    <span>
                      {bn ? 'দৈনিক Total:' : 'Daily Total:'} <strong>{formPreview.deltaT} kWh</strong>
                    </span>
                  )}
                  {formPreview.deltaP !== null && (
                    <span>Peak Δ: <strong>{formPreview.deltaP}</strong></span>
                  )}
                  {formPreview.deltaO !== null && (
                    <span>Off-Peak Δ: <strong>{formPreview.deltaO}</strong></span>
                  )}
                  {formPreview.previewPf !== null && (
                    <span>{bn ? 'এনার্জি PF:' : 'Energy PF:'} <strong>{formPreview.previewPf}</strong></span>
                  )}
                  {formPreview.hasMismatch && (
                    <span className="text-amber-700 dark:text-amber-300 font-semibold flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      {bn
                        ? `সতর্কতা: Total এবং (Peak + Off-Peak) পার্থক্য ${formPreview.mismatchDiff ?? ''} kWh`
                        : `Warning: Total vs (Peak+Off-Peak) mismatch (${formPreview.mismatchDiff ?? ''} kWh)`}
                    </span>
                  )}
                  {formPreview.decrease && !meterReset && (
                    <span className="text-red-600 dark:text-red-400 font-semibold flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      {bn ? 'রিডিং পূর্বের চেয়ে কম!' : 'Reading decreased below previous!'}
                    </span>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3 text-xs">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={meterReset}
                    onChange={(e) => setMeterReset(e.target.checked)}
                  />
                  {bn ? 'মিটার রিসেট / পরিবর্তন হয়েছে' : 'Meter Reset / Replacement'}
                </label>
                {meterReset && (
                  <input
                    type="text"
                    placeholder={bn ? 'রিসেটের কারণ লিখুন *' : 'Reason for reset / replacement *'}
                    value={resetNote}
                    onChange={(e) => setResetNote(e.target.value)}
                    className="flex-1 min-w-[200px] px-2.5 py-1.5 rounded-lg border border-amber-500/60 bg-white/90 dark:bg-[#05291e]/80"
                  />
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#00994d] text-white hover:bg-[#05402e] disabled:opacity-60 cursor-pointer"
                >
                  {saving ? (bn ? 'সংরক্ষণ হচ্ছে...' : 'Saving...') : (editingDate ? (bn ? 'আপডেট করুন' : 'Update Reading') : (bn ? 'সংরক্ষণ করুন' : 'Save Reading'))}
                </button>
                <button
                  type="button"
                  onClick={clearEntryForm}
                  className="px-3 py-2 text-xs rounded-lg border border-[#91b7ae]/70 hover:bg-slate-500/10 cursor-pointer"
                >
                  {bn ? 'পরিষ্কার করুন' : 'Clear'}
                </button>
                <button
                  type="button"
                  onClick={() => { clearEntryForm(); setShowEntryForm(false); }}
                  className="px-3 py-2 text-xs rounded-lg border border-[#91b7ae]/70 hover:bg-slate-500/10 cursor-pointer"
                >
                  {bn ? 'বাতিল' : 'Cancel'}
                </button>
              </div>
            </form>
          )}

          {/* Toolbar */}
          <div className="sums-glass rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 print:hidden">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                placeholder={bn ? 'তারিখ / অপারেটর খুঁজুন...' : 'Search date, operator, remarks...'}
                className="px-3 py-1.5 text-xs rounded-lg border border-[#91b7ae]/70 bg-white/80 dark:bg-[#05291e]/80 min-w-[200px]"
              />
              {canWrite && !showEntryForm && (
                <button
                  type="button"
                  onClick={() => { clearEntryForm(); setShowEntryForm(true); }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#00994d] text-white cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {bn ? 'নতুন এন্ট্রি' : 'Add Entry'}
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button type="button" onClick={exportExcel} className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg border border-[#91b7ae]/70 hover:bg-[#00a66d] hover:text-white cursor-pointer">
                <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
              </button>
              <button type="button" onClick={exportCSV} className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg border border-[#91b7ae]/70 hover:bg-[#00a66d] hover:text-white cursor-pointer">
                <Download className="w-3.5 h-3.5" /> CSV
              </button>
              <button type="button" onClick={exportPDF} className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg border border-[#91b7ae]/70 hover:bg-[#00a66d] hover:text-white cursor-pointer">
                <FileText className="w-3.5 h-3.5" /> PDF
              </button>
              <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg border border-[#91b7ae]/70 hover:bg-[#00a66d] hover:text-white cursor-pointer">
                <Printer className="w-3.5 h-3.5" /> {bn ? 'প্রিন্ট' : 'Print'}
              </button>
            </div>
          </div>

          {/* Delete Confirm */}
          {isAdmin && deleteTarget && (
            <div className="rounded-xl p-3 border border-red-500/40 bg-red-500/10 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span>
                {bn ? `নিশ্চিতভাবে ${formatBDDate(deleteTarget.reading_date)} তারিখের রিডিং মুছে ফেলবেন?` : `Delete reading for ${formatBDDate(deleteTarget.reading_date)} permanently?`}
              </span>
              <div className="flex gap-2">
                <button type="button" onClick={() => void handleConfirmDeleteReading()} disabled={saving} className="px-3 py-1 rounded bg-red-600 text-white font-semibold cursor-pointer">
                  {bn ? 'হ্যাঁ, মুছুন' : 'Delete'}
                </button>
                <button type="button" onClick={() => setDeleteTarget(null)} className="px-3 py-1 rounded border border-[#91b7ae]/70 cursor-pointer">
                  {bn ? 'না' : 'Cancel'}
                </button>
              </div>
            </div>
          )}

          {/* Digital Logbook Table */}
          <div className="sums-glass rounded-xl overflow-hidden">
            <div className="overflow-x-auto max-h-[540px]">
              <table className="w-full text-xs text-left border-collapse min-w-[980px]">
                <thead className="sticky top-0 bg-[#05402e] text-white z-10">
                  <tr>
                    <th className="p-2.5">{bn ? 'তারিখ' : 'Date'}</th>
                    <th className="p-2.5">{bn ? 'সময়' : 'Time'}</th>
                    <th className="p-2.5 text-right">Total kWh</th>
                    <th className="p-2.5 text-right">Peak kWh</th>
                    <th className="p-2.5 text-right">Off-Peak kWh</th>
                    <th className="p-2.5 text-right">kVAh</th>
                    <th className="p-2.5 text-right">{bn ? 'দৈনিক kWh' : 'Daily kWh'}</th>
                    <th className="p-2.5 text-right">Peak Δ</th>
                    <th className="p-2.5 text-right">Off-Peak Δ</th>
                    <th className="p-2.5 text-right">{bn ? 'খরচ (BDT)' : 'Cost'}</th>
                    <th className="p-2.5">{bn ? 'অপারেটর' : 'Operator'}</th>
                    <th className="p-2.5">{bn ? 'অবস্থা' : 'Status'}</th>
                    {(canWrite || isAdmin) && <th className="p-2.5 text-right print:hidden">{bn ? 'অ্যাকশন' : 'Actions'}</th>}
                  </tr>
                </thead>
                <tbody>
                  {pagedLogRows.length === 0 ? (
                    <tr>
                      <td colSpan={13} className="p-8 text-center opacity-70">
                        {bn ? 'এই মাসে কোনো ST এনার্জি মিটার রিডিং নেই।' : 'No ST Energy Meter readings recorded for this month.'}
                      </td>
                    </tr>
                  ) : (
                    pagedLogRows.map((row) => (
                      <tr key={row.reading.id} className="border-b border-[#91b7ae]/30 hover:bg-[#00a66d]/5 tabular-nums">
                        <td className="p-2.5 font-medium whitespace-nowrap">{formatBDDate(row.reading.reading_date)}</td>
                        <td className="p-2.5 whitespace-nowrap opacity-80">{row.reading.reading_time ?? '—'}</td>
                        <td className="p-2.5 text-right">{fmtNum(row.reading.total_kwh)}</td>
                        <td className="p-2.5 text-right">{fmtNum(row.reading.peak_kwh)}</td>
                        <td className="p-2.5 text-right">{fmtNum(row.reading.off_peak_kwh)}</td>
                        <td className="p-2.5 text-right">{fmtNum(row.reading.kvah)}</td>
                        <td className="p-2.5 text-right font-semibold text-[#05402e] dark:text-[#8dc63f]">
                          {row.prev ? fmtNum(row.daily_total_kwh) : (bn ? 'শুরুর মান' : 'Base')}
                          {row.daysGap > 1 && <span className="ml-1 text-[10px] opacity-65">({row.daysGap}d)</span>}
                        </td>
                        <td className="p-2.5 text-right">{row.prev ? fmtNum(row.daily_peak_kwh) : '—'}</td>
                        <td className="p-2.5 text-right">{row.prev ? fmtNum(row.daily_off_peak_kwh) : '—'}</td>
                        <td className="p-2.5 text-right">{row.energy_cost !== null ? `৳${fmtNum(row.energy_cost)}` : 'N/A'}</td>
                        <td className="p-2.5 truncate max-w-[110px]">{row.reading.operator_name ?? '—'}</td>
                        <td className="p-2.5 whitespace-nowrap">
                          {row.hasDecreaseWarning ? (
                            <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 font-semibold">
                              <AlertTriangle className="w-3.5 h-3.5" /> {bn ? 'হ্রাস' : 'Decreased'}
                            </span>
                          ) : row.hasMismatchWarning ? (
                            <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 font-semibold" title={`Diff: ${row.discrepancy_kwh} kWh`}>
                              <AlertTriangle className="w-3.5 h-3.5" /> {bn ? 'পার্থক্য' : 'Mismatch'}
                            </span>
                          ) : row.reading.meter_reset ? (
                            <span className="text-sky-700 dark:text-sky-300 font-medium">{bn ? 'রিসেট' : 'Reset'}</span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[#00994d]">
                              <CheckCircle2 className="w-3.5 h-3.5" /> OK
                            </span>
                          )}
                        </td>
                        {(canWrite || isAdmin) && (
                          <td className="p-2.5 text-right whitespace-nowrap space-x-1.5 print:hidden">
                            {canWrite && (
                              <button type="button" onClick={() => openEditReading(row.reading)} className="px-2 py-0.5 rounded border border-[#91b7ae]/70 hover:bg-[#00a66d] hover:text-white cursor-pointer">
                                {bn ? 'এডিট' : 'Edit'}
                              </button>
                            )}
                            {isAdmin && (
                              <button type="button" onClick={() => setDeleteTarget(row.reading)} className="px-2 py-0.5 rounded border border-red-400/60 text-red-600 hover:bg-red-600 hover:text-white cursor-pointer">
                                <Trash2 className="w-3 h-3 inline" />
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            {totalPages > 1 && (
              <div className="p-2.5 flex items-center justify-between text-xs border-t border-[#91b7ae]/30 print:hidden">
                <span>
                  {bn ? `পৃষ্ঠা ${page} / ${totalPages}` : `Page ${page} of ${totalPages}`} ({filteredLogRows.length})
                </span>
                <div className="flex gap-1.5">
                  <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="px-2.5 py-1 rounded border border-[#91b7ae]/70 disabled:opacity-40 cursor-pointer">
                    Prev
                  </button>
                  <button type="button" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} className="px-2.5 py-1 rounded border border-[#91b7ae]/70 disabled:opacity-40 cursor-pointer">
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: REPORTS */}
      {tab === 'reports' && (
        <div className="space-y-4">
          {/* Monthly Report Summary */}
          <div className="sums-glass rounded-xl p-4 space-y-3">
            <h2 className="text-base font-semibold">
              {bn ? `মাসিক রিপোর্ট — ${MONTH_NAMES_BN[selMonth - 1]} ${selYear}` : `Monthly Report — ${MONTH_NAMES_EN[selMonth - 1]} ${selYear}`}
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <MetricBox label={bn ? 'শুরুর রিডিং' : 'Opening Reading'} value={monthSummary.openingReading ? `${fmtNum(monthSummary.openingReading.total_kwh)} kWh` : '—'} sub={monthSummary.openingReading ? formatBDDate(monthSummary.openingReading.reading_date) : ''} />
              <MetricBox label={bn ? 'শেষের রিডিং' : 'Closing Reading'} value={monthSummary.closingReading ? `${fmtNum(monthSummary.closingReading.total_kwh)} kWh` : '—'} sub={monthSummary.closingReading ? formatBDDate(monthSummary.closingReading.reading_date) : ''} />
              <MetricBox label={bn ? 'কর্মদিবস (রবি–বৃহঃ)' : 'Working Day kWh'} value={`${fmtNum(monthSummary.working_day_kwh)} kWh`} sub={bn ? 'বাংলাদেশ কর্মদিবস' : 'Sun–Thu'} />
              <MetricBox label={bn ? 'সাপ্তাহিক ছুটি (শুক্র–শনি)' : 'Weekend kWh'} value={`${fmtNum(monthSummary.weekend_kwh)} kWh`} sub={bn ? 'শুক্র ও শনি' : 'Fri & Sat'} />
              <MetricBox label={bn ? 'সর্বোচ্চ দিন' : 'Highest Day'} value={monthSummary.highest_day ? `${fmtNum(monthSummary.highest_day.kwh)} kWh` : '—'} sub={monthSummary.highest_day ? formatBDDate(monthSummary.highest_day.date) : ''} />
              <MetricBox label={bn ? 'সর্বনিম্ন দিন' : 'Lowest Day'} value={monthSummary.lowest_day ? `${fmtNum(monthSummary.lowest_day.kwh)} kWh` : '—'} sub={monthSummary.lowest_day ? formatBDDate(monthSummary.lowest_day.date) : ''} />
              <MetricBox label={bn ? 'পূর্ববর্তী মাসের তুলনা' : 'MoM Change'} value={momDeltaPct !== null ? `${momDeltaPct >= 0 ? '+' : ''}${momDeltaPct}%` : '—'} sub={`${MONTH_SHORT_EN[prevMonthNum - 1]}: ${fmtNum(prevMonthSummary.total_kwh)} kWh`} />
              <MetricBox label={bn ? 'বাৎসরিক তুলনা (YoY)' : 'YoY Change'} value={yoyDeltaPct !== null ? `${yoyDeltaPct >= 0 ? '+' : ''}${yoyDeltaPct}%` : '—'} sub={`${selYear - 1}: ${fmtNum(prevYearSummary.total_kwh)} kWh`} />
            </div>

            {monthSummary.missingDates.length > 0 && (
              <div className="pt-2 border-t border-[#91b7ae]/30 text-xs">
                <p className="font-semibold mb-1.5">
                  {bn ? `রিডিং না থাকা তারিখসমূহ (${monthSummary.missingDates.length} দিন):` : `Missing Reading Dates (${monthSummary.missingDates.length}):`}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {monthSummary.missingDates.map((d) => (
                    <span key={d} className="px-2 py-0.5 rounded bg-amber-500/10 border border-amber-500/30 tabular-nums text-[11px]">
                      {formatBDDate(d)}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Quarterly Report Q1–Q4 */}
          <div className="sums-glass rounded-xl p-4 overflow-x-auto">
            <h2 className="text-base font-semibold mb-3">{bn ? `ত্রৈমাসিক রিপোর্ট (Q1–Q4, ${selYear})` : `Quarterly Report (Q1–Q4, ${selYear})`}</h2>
            <table className="w-full text-xs text-left border-collapse min-w-[680px]">
              <thead className="bg-[#05402e] text-white">
                <tr>
                  <th className="p-2.5">{bn ? 'কোয়ার্টার' : 'Quarter'}</th>
                  <th className="p-2.5 text-right">Total kWh</th>
                  <th className="p-2.5 text-right">Peak kWh</th>
                  <th className="p-2.5 text-right">Off-Peak kWh</th>
                  <th className="p-2.5 text-right">{bn ? 'Peak অনুপাত' : 'Peak Ratio'}</th>
                  <th className="p-2.5 text-right">{bn ? 'আনুমানিক বিল' : 'Est. Bill (BDT)'}</th>
                  <th className="p-2.5 text-right">QoQ Δ%</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {quarterlySeries.map((q) => (
                  <tr key={q.key} className="border-b border-[#91b7ae]/30">
                    <td className="p-2.5 font-semibold">{q.label}</td>
                    <td className="p-2.5 text-right">{q.summary.total_kwh !== null ? fmtNum(q.summary.total_kwh) : '—'}</td>
                    <td className="p-2.5 text-right">{q.summary.peak_kwh !== null ? fmtNum(q.summary.peak_kwh) : '—'}</td>
                    <td className="p-2.5 text-right">{q.summary.off_peak_kwh !== null ? fmtNum(q.summary.off_peak_kwh) : '—'}</td>
                    <td className="p-2.5 text-right">
                      {q.summary.total_kwh ? `${round2(((q.summary.peak_kwh ?? 0) / q.summary.total_kwh) * 100)}%` : '—'}
                    </td>
                    <td className="p-2.5 text-right">{fmtBDT(q.summary.estimated_bill_total ?? q.summary.energy_cost)}</td>
                    <td className="p-2.5 text-right">{q.qoqPct !== null ? `${q.qoqPct >= 0 ? '+' : ''}${q.qoqPct}%` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Yearly 12-Month Breakdown */}
          <div className="sums-glass rounded-xl p-4 overflow-x-auto">
            <h2 className="text-base font-semibold mb-3">{bn ? `বাৎসরিক মাসভিত্তিক তুলনা (${selYear})` : `Yearly Monthly Comparison (${selYear})`}</h2>
            <table className="w-full text-xs text-left border-collapse min-w-[640px]">
              <thead className="bg-[#05402e] text-white">
                <tr>
                  <th className="p-2.5">{bn ? 'মাস' : 'Month'}</th>
                  <th className="p-2.5 text-right">Utility kWh</th>
                  <th className="p-2.5 text-right">Peak kWh</th>
                  <th className="p-2.5 text-right">Off-Peak kWh</th>
                  <th className="p-2.5 text-right">{bn ? 'আনুমানিক বিল (BDT)' : 'Est. Bill (BDT)'}</th>
                  <th className="p-2.5 text-right">Generator kWh</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {monthlySeries.map((m) => (
                  <tr key={m.month} className="border-b border-[#91b7ae]/30">
                    <td className="p-2.5 font-medium">{bn ? m.monthBn : m.month}</td>
                    <td className="p-2.5 text-right">{m.hasData ? fmtNum(m.utilityKwh) : '—'}</td>
                    <td className="p-2.5 text-right">{m.hasData ? fmtNum(m.peakKwh) : '—'}</td>
                    <td className="p-2.5 text-right">{m.hasData ? fmtNum(m.offPeakKwh) : '—'}</td>
                    <td className="p-2.5 text-right">{m.cost > 0 ? fmtBDT(m.cost) : 'N/A'}</td>
                    <td className="p-2.5 text-right">{m.genKwh > 0 ? fmtNum(m.genKwh) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: TRANSFORMER & POWER FACTOR */}
      {tab === 'transformer' && (
        <div className="space-y-4">
          <div className="sums-glass rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold">
                {bn ? `ট্রান্সফরমার পারফরম্যান্স (${settings.transformer_capacity_kva} kVA)` : `Transformer Performance (${settings.transformer_capacity_kva} kVA)`}
              </h2>
              <span className={`px-2.5 py-1 text-xs font-semibold rounded border ${loadStatusStyle(currentLoadStatus)}`}>
                {currentLoadStatus}
              </span>
            </div>

            {/* Loading Bar */}
            <div>
              <div className="flex justify-between text-xs mb-1 tabular-nums">
                <span>{bn ? 'বর্তমান লোডিং %' : 'Latest Loading %'}</span>
                <strong>{currentLoadingPct !== null ? `${fmtNum(currentLoadingPct, 1)}% (${fmtNum(latestRow?.apparent_kva)} / ${settings.transformer_capacity_kva} kVA)` : 'N/A'}</strong>
              </div>
              <div className="h-3 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full transition-all ${
                    currentLoadStatus === 'Overload Warning'
                      ? 'bg-red-600'
                      : currentLoadStatus === 'High Load'
                        ? 'bg-amber-500'
                        : 'bg-[#00994d]'
                  }`}
                  style={{ width: `${Math.min(100, Math.max(0, currentLoadingPct ?? 0))}%` }}
                />
              </div>
              <p className="text-[11px] opacity-70 mt-1">
                {bn
                  ? `থ্রেশহোল্ড: <${settings.load_normal_pct}% Low · ${settings.load_normal_pct}–${settings.load_high_pct}% Normal · ${settings.load_high_pct}–100% High · >100% Overload`
                  : `Thresholds: <${settings.load_normal_pct}% Low · ${settings.load_normal_pct}–${settings.load_high_pct}% Normal · ${settings.load_high_pct}–100% High · >100% Overload`}
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-2">
              <MetricBox label={bn ? 'সর্বোচ্চ লোড (kW)' : 'Max Load (kW)'} value={monthSummary.max_load_kw !== null ? `${fmtNum(monthSummary.max_load_kw)} kW` : 'N/A'} />
              <MetricBox label={bn ? 'গড় লোড (kW)' : 'Avg Load (kW)'} value={monthSummary.avg_load_kw !== null ? `${fmtNum(monthSummary.avg_load_kw)} kW` : 'N/A'} />
              <MetricBox label={bn ? 'লোড ফ্যাক্টর %' : 'Load Factor %'} value={monthSummary.load_factor_pct !== null ? `${fmtNum(monthSummary.load_factor_pct, 1)}%` : 'N/A'} />
              <MetricBox
                label={bn ? 'ট্রান্সফরমার এফিশিয়েন্সি' : 'Actual Efficiency'}
                value={monthSummary.transformer_efficiency_pct !== null ? `${fmtNum(monthSummary.transformer_efficiency_pct, 2)}%` : 'Insufficient Data'}
                sub={monthSummary.transformer_efficiency_pct === null ? (bn ? 'No-load ও Full-load loss দিন' : 'Set loss specs in Settings') : (bn ? 'লস স্পেসিফিকেশন থেকে গণনাকৃত' : 'Calculated from loss data')}
              />
            </div>
          </div>

          <div className="sums-glass rounded-xl p-4 space-y-3">
            <h2 className="text-base font-semibold">{bn ? 'পাওয়ার ফ্যাক্টর ও রিয়্যাকটিভ এনার্জি ড্যাশবোর্ড' : 'Power Factor & Reactive Energy'}</h2>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
              <MetricBox label={bn ? 'এনার্জি PF (kWh/kVAh)' : 'Energy PF (kWh/kVAh)'} value={fmtNum(monthSummary.energy_pf)} />
              <MetricBox label={bn ? 'গড় PF' : 'Avg PF'} value={fmtNum(monthSummary.avg_pf)} sub={`${bn ? 'টার্গেট' : 'Target'}: ${settings.target_pf}`} />
              <MetricBox label={bn ? 'সর্বনিম্ন PF' : 'Lowest PF'} value={fmtNum(monthSummary.lowest_pf)} />
              <MetricBox label={bn ? 'মোট kVAh (Apparent)' : 'Total kVAh'} value={monthSummary.total_kvah !== null ? `${fmtNum(monthSummary.total_kvah)} kVAh` : 'N/A'} />
              <MetricBox label={bn ? 'মোট kVArh (Reactive)' : 'Total kVArh'} value={monthSummary.total_kvarh !== null ? `${fmtNum(monthSummary.total_kvarh)} kVArh` : 'N/A'} />
            </div>
            {hasLowPfAlert && (
              <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/35 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {bn
                  ? 'কম পাওয়ার ফ্যাক্টরের কারণে পেনাল্টি ঝুঁকি আছে। APFC ক্যাপাসিটর ব্যাংক পরীক্ষা করুন।'
                  : 'Low Power Factor warning: PF penalty risk exists. Inspect APFC capacitor bank and contactor stages.'}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: GENERATOR & TRANSFORMER INTEGRATION */}
      {tab === 'integration' && (
        <div className="space-y-4">
          <div className="sums-glass rounded-xl p-4 space-y-2 text-xs">
            <h2 className="text-base font-semibold">
              {bn ? 'গ্রিড ট্রান্সফরমার ও জেনারেটর সমন্বিত বিশ্লেষণ' : 'Utility Grid & Backup Generator Integration'}
            </h2>
            <p className="opacity-75">
              {bn
                ? 'ডাবল-কাউন্টিং এড়াতে ইউটিলিটি গ্রিড মিটার (315 kVA) এবং ব্যাকআপ জেনারেটর (50/300/400 kVA) আলাদাভাবে গণনা করে যোগ করা হয়েছে।'
                : 'Sources are kept strictly separated with zero double counting: 315 kVA utility grid (ST Energy Meter) vs backup diesel generators (50/300/400 kVA).'}
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
              <MetricBox label={bn ? 'মাসিক গ্রিড বিদ্যুৎ' : 'Utility Grid (kWh)'} value={`${fmtNum(monthSummary.total_kwh)} kWh`} sub={fmtBDT(monthSummary.estimated_bill_total ?? monthSummary.energy_cost)} />
              <MetricBox label={bn ? 'মাসিক জেনারেটর বিদ্যুৎ' : 'Generators (kWh)'} value={`${fmtNum(genMonthAgg.total_kwh)} kWh`} sub={fmtBDT(genMonthAgg.total_fuel_cost)} />
              <MetricBox label={bn ? 'মোট ফ্যাসিলিটি এনার্জি' : 'Total Facility Energy'} value={`${fmtNum(totalFacilityMonthKwh)} kWh`} sub={bn ? 'গ্রিড + জেনারেটর' : 'Grid + Backup Gen'} />
              <MetricBox label={bn ? 'জেনারেটর ফুয়েল খরচ' : 'Gen Cost / kWh'} value={genMonthAgg.weighted_cost_per_kwh !== null ? `৳ ${fmtNum(genMonthAgg.weighted_cost_per_kwh)}/kWh` : 'N/A'} sub={`SFC: ${fmtNum(genMonthAgg.weighted_sfc_l_per_kwh, 3)} L/kWh`} />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            {GENERATOR_PRESETS.map((gp) => {
              const rpt = genMonthReports.find((r) => r.generator_id === gp.id);
              const agg = rpt ? aggregatePeriodReports([rpt]) : null;
              return (
                <div key={gp.id} className="sums-glass rounded-xl p-3.5 space-y-1.5">
                  <div className="font-semibold text-sm">{bn ? gp.labelBn : gp.name}</div>
                  <div className="flex justify-between"><span>{bn ? 'রানিং ঘণ্টা:' : 'Running Hrs:'}</span><strong className="tabular-nums">{agg ? fmtNum(agg.total_running_hours) : '—'}</strong></div>
                  <div className="flex justify-between"><span>{bn ? 'জ্বালানি:' : 'Fuel Used:'}</span><strong className="tabular-nums">{agg ? `${fmtNum(agg.total_fuel_consumed)} L` : '—'}</strong></div>
                  <div className="flex justify-between"><span>{bn ? 'উৎপাদিত kWh:' : 'Generated kWh:'}</span><strong className="tabular-nums">{agg ? fmtNum(agg.total_kwh) : '—'}</strong></div>
                  <div className="flex justify-between"><span>kWh / Litre:</span><strong className="tabular-nums">{agg?.weighted_kwh_per_litre !== null && agg ? fmtNum(agg.weighted_kwh_per_litre) : '—'}</strong></div>
                  <div className="flex justify-between"><span>{bn ? 'মোট ফুয়েল খরচ:' : 'Fuel Cost:'}</span><strong className="tabular-nums">{agg ? fmtBDT(agg.total_fuel_cost) : '—'}</strong></div>
                </div>
              );
            })}
          </div>

          <div className="sums-glass rounded-xl p-4 text-xs flex flex-wrap justify-between gap-3 tabular-nums">
            <span>{bn ? `বার্ষিক গ্রিড বিদ্যুৎ (${selYear}):` : `Yearly Grid (${selYear}):`} <strong>{fmtNum(yearSummary.total_kwh)} kWh</strong></span>
            <span>{bn ? `বার্ষিক জেনারেটর বিদ্যুৎ (${selYear}):` : `Yearly Generator (${selYear}):`} <strong>{fmtNum(genYearAgg.total_kwh)} kWh</strong></span>
            <span>{bn ? 'দৈনিক লগবুকে এই মাসের রানটাইম:' : 'Daily Logbook runtime this month:'} <strong>{fmtNum(genDailyMonthHours)} hrs</strong></span>
          </div>
        </div>
      )}

      {/* TAB 6: TARIFFS, SETTINGS & AUDIT LOGS */}
      {tab === 'settings' && (
        <div className="space-y-4">
          {/* Tariffs */}
          <div className="sums-glass rounded-xl p-4 space-y-3">
            <h2 className="text-base font-semibold">{bn ? 'ডাইনামিক বিদ্যুৎ ট্যারিফ শিডিউল (Admin)' : 'Date-Effective Electricity Tariffs (Admin)'}</h2>
            {isAdmin && (
              <form onSubmit={(e) => void handleSaveTariff(e)} className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs pb-3 border-b border-[#91b7ae]/30">
                <input required placeholder={bn ? 'ট্যারিফ নাম *' : 'Schedule Name *'} value={trfName} onChange={(e) => setTrfName(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80" />
                <input type="date" required value={trfStart} onChange={(e) => setTrfStart(e.target.value)} title="Effective Start" className="px-2.5 py-1.5 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80" />
                <input type="date" value={trfEnd} onChange={(e) => setTrfEnd(e.target.value)} title="Effective End (optional)" className="px-2.5 py-1.5 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80" />
                <input type="number" step="0.01" placeholder="Peak Rate (৳/kWh)" value={trfPeak} onChange={(e) => setTrfPeak(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80" />
                <input type="number" step="0.01" placeholder="Off-Peak Rate (৳/kWh)" value={trfOff} onChange={(e) => setTrfOff(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80" />
                <input type="number" step="0.01" placeholder="Flat Rate (fallback)" value={trfFlat} onChange={(e) => setTrfFlat(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80" />
                <div className="flex gap-1">
                  <input type="number" step="0.01" placeholder="Demand Charge" value={trfDemand} onChange={(e) => setTrfDemand(e.target.value)} className="w-full px-2 py-1.5 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80" />
                  <select value={trfDemandUnit} onChange={(e) => setTrfDemandUnit(e.target.value as 'kw' | 'kva')} className="px-1.5 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80">
                    <option value="kw">kW</option>
                    <option value="kva">kVA</option>
                  </select>
                </div>
                <input type="number" step="0.01" placeholder="Fixed Charge (৳)" value={trfFixed} onChange={(e) => setTrfFixed(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80" />
                <input type="number" step="0.01" placeholder="Meter Rent (৳)" value={trfMeterRent} onChange={(e) => setTrfMeterRent(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80" />
                <input type="number" step="0.01" placeholder="PF Penalty / 0.01" value={trfPfPenalty} onChange={(e) => setTrfPfPenalty(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80" />
                <input type="number" step="0.01" placeholder="VAT %" value={trfVat} onChange={(e) => setTrfVat(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80" />
                <input type="number" step="0.01" placeholder="Other Charges (৳)" value={trfOther} onChange={(e) => setTrfOther(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80" />
                <div className="col-span-2 sm:col-span-4 flex gap-2">
                  <button type="submit" disabled={saving} className="px-4 py-1.5 rounded-lg bg-[#00994d] text-white font-semibold cursor-pointer">
                    {editingTariffId ? (bn ? 'ট্যারিফ আপডেট' : 'Update Tariff') : (bn ? 'ট্যারিফ যোগ করুন' : 'Add Tariff')}
                  </button>
                  {editingTariffId && (
                    <button type="button" onClick={resetTariffForm} className="px-3 py-1.5 rounded-lg border border-[#91b7ae]/70 cursor-pointer">
                      {bn ? 'বাতিল' : 'Cancel'}
                    </button>
                  )}
                </div>
              </form>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse min-w-[660px]">
                <thead className="bg-[#05402e] text-white">
                  <tr>
                    <th className="p-2">{bn ? 'নাম' : 'Name'}</th>
                    <th className="p-2">{bn ? 'কার্যকর তারিখ' : 'Effective Dates'}</th>
                    <th className="p-2 text-right">Peak</th>
                    <th className="p-2 text-right">Off-Peak</th>
                    <th className="p-2 text-right">Demand</th>
                    <th className="p-2 text-right">Fixed/Rent</th>
                    <th className="p-2 text-right">VAT %</th>
                    {isAdmin && <th className="p-2 text-right">{bn ? 'অ্যাকশন' : 'Actions'}</th>}
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {tariffs.length === 0 ? (
                    <tr><td colSpan={8} className="p-4 text-center opacity-70">{bn ? 'কোনো ট্যারিফ সংরক্ষিত নেই।' : 'No tariffs added yet.'}</td></tr>
                  ) : (
                    tariffs.map((t) => (
                      <tr key={t.id} className="border-b border-[#91b7ae]/30">
                        <td className="p-2 font-medium">{t.name}</td>
                        <td className="p-2">{formatBDDate(t.effective_start)} → {t.effective_end ? formatBDDate(t.effective_end) : (bn ? 'চলমান' : 'Open')}</td>
                        <td className="p-2 text-right">{t.peak_rate ?? '—'}</td>
                        <td className="p-2 text-right">{t.off_peak_rate ?? '—'}</td>
                        <td className="p-2 text-right">{t.demand_charge ?? '—'} /{t.demand_unit}</td>
                        <td className="p-2 text-right">{fmtNum((t.fixed_charge ?? 0) + (t.meter_rent ?? 0))}</td>
                        <td className="p-2 text-right">{t.vat_percent ?? 0}%</td>
                        {isAdmin && (
                          <td className="p-2 text-right space-x-1.5 whitespace-nowrap">
                            <button type="button" onClick={() => openEditTariff(t)} className="px-2 py-0.5 rounded border border-[#91b7ae]/70 cursor-pointer">Edit</button>
                            {deleteTariffId === t.id ? (
                              <button type="button" onClick={() => void handleDeleteTariff(t.id)} className="px-2 py-0.5 rounded bg-red-600 text-white cursor-pointer">Confirm</button>
                            ) : (
                              <button type="button" onClick={() => setDeleteTariffId(t.id)} className="px-2 py-0.5 rounded border border-red-400/60 text-red-600 cursor-pointer">Del</button>
                            )}
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Transformer Settings */}
          <form onSubmit={(e) => void handleSaveSettings(e)} className="sums-glass rounded-xl p-4 space-y-3">
            <h2 className="text-base font-semibold">{bn ? 'ট্রান্সফরমার ও অ্যালার্ট সেটিংস' : 'Transformer & Threshold Settings'}</h2>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
              <label className="space-y-1"><span>Capacity (kVA)</span><input disabled={!isAdmin} type="number" value={cfgCap} onChange={(e) => setCfgCap(e.target.value)} className="w-full px-2 py-1.5 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80 disabled:opacity-60" /></label>
              <label className="space-y-1"><span>HV Voltage</span><input disabled={!isAdmin} type="text" value={cfgHv} onChange={(e) => setCfgHv(e.target.value)} className="w-full px-2 py-1.5 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80 disabled:opacity-60" /></label>
              <label className="space-y-1"><span>LV Voltage</span><input disabled={!isAdmin} type="text" value={cfgLv} onChange={(e) => setCfgLv(e.target.value)} className="w-full px-2 py-1.5 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80 disabled:opacity-60" /></label>
              <label className="space-y-1"><span>Meter Name</span><input disabled={!isAdmin} type="text" value={cfgMeter} onChange={(e) => setCfgMeter(e.target.value)} className="w-full px-2 py-1.5 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80 disabled:opacity-60" /></label>
              <label className="space-y-1"><span>Tolerance (kWh)</span><input disabled={!isAdmin} type="number" step="0.1" value={cfgTol} onChange={(e) => setCfgTol(e.target.value)} className="w-full px-2 py-1.5 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80 disabled:opacity-60" /></label>
              <label className="space-y-1"><span>Target PF</span><input disabled={!isAdmin} type="number" step="0.01" min="0" max="1" value={cfgPf} onChange={(e) => setCfgPf(e.target.value)} className="w-full px-2 py-1.5 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80 disabled:opacity-60" /></label>
              <label className="space-y-1"><span>Normal Start %</span><input disabled={!isAdmin} type="number" value={cfgLow} onChange={(e) => setCfgLow(e.target.value)} className="w-full px-2 py-1.5 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80 disabled:opacity-60" /></label>
              <label className="space-y-1"><span>High Start %</span><input disabled={!isAdmin} type="number" value={cfgHigh} onChange={(e) => setCfgHigh(e.target.value)} className="w-full px-2 py-1.5 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80 disabled:opacity-60" /></label>
              <label className="space-y-1"><span>No-Load Loss (kW)</span><input disabled={!isAdmin} type="number" step="0.01" placeholder="Optional" value={cfgNoLoad} onChange={(e) => setCfgNoLoad(e.target.value)} className="w-full px-2 py-1.5 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80 disabled:opacity-60" /></label>
              <label className="space-y-1"><span>Full-Load Loss (kW)</span><input disabled={!isAdmin} type="number" step="0.01" placeholder="Optional" value={cfgFullLoad} onChange={(e) => setCfgFullLoad(e.target.value)} className="w-full px-2 py-1.5 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80 disabled:opacity-60" /></label>
            </div>
            {isAdmin && (
              <button type="submit" disabled={saving} className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-[#00994d] text-white cursor-pointer">
                {bn ? 'সেটিংস সংরক্ষণ করুন' : 'Save Settings'}
              </button>
            )}
          </form>

          {/* Immutable Audit History */}
          <div className="sums-glass rounded-xl p-4 space-y-2 overflow-x-auto">
            <h2 className="text-base font-semibold flex items-center gap-1.5">
              <History className="w-4 h-4" />
              {bn ? 'এনার্জি মিটার অডিট ইতিহাস (অপরিবর্তনীয়)' : 'Immutable Energy Meter Audit Trail'}
            </h2>
            <table className="w-full text-xs text-left border-collapse min-w-[600px]">
              <thead className="bg-[#05402e] text-white">
                <tr>
                  <th className="p-2">{bn ? 'সময়' : 'When'}</th>
                  <th className="p-2">{bn ? 'তারিখ' : 'Reading Date'}</th>
                  <th className="p-2">{bn ? 'কাজ' : 'Action'}</th>
                  <th className="p-2 text-right">{bn ? 'পূর্ববর্তী' : 'Old kWh'}</th>
                  <th className="p-2 text-right">{bn ? 'নতুন' : 'New kWh'}</th>
                  <th className="p-2">{bn ? 'ব্যবহারকারী' : 'Actor'}</th>
                  <th className="p-2">{bn ? 'কারণ' : 'Reason'}</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {auditLogs.length === 0 ? (
                  <tr><td colSpan={7} className="p-4 text-center opacity-70">{bn ? 'কোনো পরিবর্তনের ইতিহাস নেই।' : 'No edit/reset/delete audit records yet.'}</td></tr>
                ) : (
                  auditLogs.map((a) => (
                    <tr key={a.id} className="border-b border-[#91b7ae]/30">
                      <td className="p-2 whitespace-nowrap opacity-80">{formatTimestamp(a.created_at)}</td>
                      <td className="p-2 whitespace-nowrap">{formatBDDate(a.reading_date)}</td>
                      <td className="p-2 uppercase font-semibold">{a.action}</td>
                      <td className="p-2 text-right">{fmtNum(a.old_total_kwh)}</td>
                      <td className="p-2 text-right">{fmtNum(a.new_total_kwh)}</td>
                      <td className="p-2">{a.actor_name ?? '—'}</td>
                      <td className="p-2 opacity-80">{a.reason ?? '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function ChartCard({ title, children }: { title: string; children: React.ReactElement }) {
  return (
    <div className="sums-glass rounded-xl p-3.5 min-w-0">
      <h3 className="text-xs sm:text-sm font-semibold mb-2 text-[#05402e] dark:text-[#8dc63f]">{title}</h3>
      <div className="h-[240px] w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          {children}
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function EmptyChartNote({ bn, text }: { bn: boolean; text?: string }) {
  return (
    <div className="h-full w-full flex items-center justify-center text-xs opacity-65 text-center px-4">
      {text || (bn ? 'এই সময়ের জন্য পর্যাপ্ত ডেটা নেই।' : 'Insufficient data for this period.')}
    </div>
  );
}

function MetricBox({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-lg p-2.5 bg-[#05402e]/5 border border-[#91b7ae]/40">
      <div className="text-[11px] opacity-70">{label}</div>
      <div className="text-sm font-bold tabular-nums mt-0.5 text-[#05402e] dark:text-[#8dc63f]">{value}</div>
      {sub && <div className="text-[10px] opacity-65 mt-0.5 truncate">{sub}</div>}
    </div>
  );
}
