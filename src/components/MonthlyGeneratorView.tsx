import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  Plus,
  Printer,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import type { UserProfile } from '../data/sumsSchema';
import {
  DEFAULT_THRESHOLDS,
  GENERATOR_PRESETS,
  MONTH_NAMES_BN,
  MONTH_NAMES_EN,
  MONTH_SHORT_EN,
  aggregatePeriodReports,
  calcWeightedPurchasePrice,
  calculateMonthlyMetrics,
  evaluateAlertStatus,
  getPreviousMonthComparison,
  makeReportDocId,
  runGeneratorUnitTest,
  type AlertStatus,
  type FuelPurchaseEntry,
  type GeneratorThreshold,
  type MonthlyGeneratorReport,
  type MonthlyGeneratorReportInput,
  type UnitTestSummary,
} from '../lib/generatorCalculations';
import {
  deleteMonthlyGeneratorReport,
  fetchGeneratorThresholds,
  fetchMonthlyGeneratorReports,
  saveGeneratorThreshold,
  saveMonthlyGeneratorReport,
} from '../lib/sumsService';
import { getFriendlyFirestoreError } from '../lib/firebase';
import { useToast } from './ToastProvider';

type SubTab = 'dashboard' | 'entry' | 'reports' | 'alerts' | 'tools';
type PeriodMode = 'all' | 'monthly' | 'quarterly' | 'half' | 'yearly' | 'custom';
type SortField = 'period' | 'generator' | 'hours' | 'fuel' | 'lph' | 'kwh' | 'sfc' | 'cost';

const DRAFT_KEY = 'cse_monthly_gen_draft_v1';

const CURRENT_YEAR = new Date().getFullYear();
const CURRENT_MONTH = new Date().getMonth() + 1;

const emptyForm = (genId = 'gen-300'): MonthlyGeneratorReportInput => {
  const preset = GENERATOR_PRESETS.find((g) => g.id === genId) ?? GENERATOR_PRESETS[1];
  return {
    generator_id: preset.id,
    generator_name: preset.name,
    capacity_kva: preset.capacity_kva,
    rated_pf: preset.rated_pf,
    fuel_type: preset.fuel_type,
    report_year: CURRENT_YEAR,
    report_month: CURRENT_MONTH,
    opening_fuel: 0,
    fuel_purchased: 0,
    transfer_in: null,
    transfer_out: null,
    closing_fuel: 0,
    diesel_price: 105,
    purchases: [],
    hour_opening: null,
    hour_closing: null,
    manual_hours: null,
    manual_minutes: null,
    total_starts: null,
    testing_hours: null,
    kwh_opening: null,
    kwh_closing: null,
    kwh_multiplier: 1,
    manual_kwh: null,
    actual_avg_pf: null,
    meter_reset: false,
    remarks: null,
  };
};

const nFmt = (v: number | null | undefined, d = 2): string => {
  if (v === null || v === undefined || !Number.isFinite(v)) return 'N/A';
  return v.toLocaleString('en', { minimumFractionDigits: d, maximumFractionDigits: d });
};

const bdtFmt = (v: number | null | undefined): string => {
  if (v === null || v === undefined || !Number.isFinite(v)) return 'N/A';
  return `৳ ${v.toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

const monthLabel = (year: number, month: number, bn: boolean): string =>
  `${bn ? MONTH_NAMES_BN[month - 1] : MONTH_SHORT_EN[month - 1]} ${year}`;

const statusBadgeClass = (s: AlertStatus): string => {
  switch (s) {
    case 'Normal':
      return 'bg-emerald-600/15 text-emerald-800 dark:text-emerald-300 border-emerald-600/30';
    case 'Warning':
      return 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30';
    case 'High Consumption':
      return 'bg-red-600/15 text-red-800 dark:text-red-300 border-red-600/30';
    case 'Data Review Required':
      return 'bg-orange-600/15 text-orange-800 dark:text-orange-300 border-orange-600/30';
  }
};

export function MonthlyGeneratorView({ bn, user }: { bn: boolean; user: UserProfile }) {
  const { notify } = useToast();
  const isAdmin = user.role === 'admin';
  const canWrite = user.role === 'admin' || user.role === 'operator';
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [tab, setTab] = useState<SubTab>('dashboard');
  const [reports, setReports] = useState<MonthlyGeneratorReport[]>([]);
  const [thresholds, setThresholds] = useState<Record<string, GeneratorThreshold>>({ ...DEFAULT_THRESHOLDS });
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);

  // Dashboard filters
  const [filterGen, setFilterGen] = useState<string>('all');
  const [periodMode, setPeriodMode] = useState<PeriodMode>('yearly');
  const [filterYear, setFilterYear] = useState<number>(CURRENT_YEAR);
  const [filterMonth, setFilterMonth] = useState<number>(CURRENT_MONTH);
  const [filterQuarter, setFilterQuarter] = useState<number>(Math.ceil(CURRENT_MONTH / 3));
  const [filterHalf, setFilterHalf] = useState<number>(CURRENT_MONTH <= 6 ? 1 : 2);
  const [rangeStart, setRangeStart] = useState<string>(`${CURRENT_YEAR}-01`);
  const [rangeEnd, setRangeEnd] = useState<string>(`${CURRENT_YEAR}-12`);

  // Report table state
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [sortField, setSortField] = useState<SortField>('period');
  const [sortAsc, setSortAsc] = useState<boolean>(false);
  const [page, setPage] = useState(1);
  const [deleteTarget, setDeleteTarget] = useState<MonthlyGeneratorReport | null>(null);
  const PAGE_SIZE = 10;

  // Form & editing state
  const [form, setForm] = useState<MonthlyGeneratorReportInput>(() => {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as MonthlyGeneratorReportInput;
        if (parsed && parsed.generator_id) return { ...emptyForm(parsed.generator_id), ...parsed };
      }
    } catch {
      // ignore invalid draft
    }
    return emptyForm('gen-300');
  });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [duplicatePromptId, setDuplicatePromptId] = useState<string | null>(null);
  const [draftSavedAt, setDraftSavedAt] = useState<string>('');

  // Threshold editor state
  const [threshDrafts, setThreshDrafts] = useState<Record<string, GeneratorThreshold>>({ ...DEFAULT_THRESHOLDS });

  // Unit test state
  const [unitTest, setUnitTest] = useState<UnitTestSummary | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [rows, thresh] = await Promise.all([
        fetchMonthlyGeneratorReports(),
        fetchGeneratorThresholds(),
      ]);
      setReports(rows);
      setThresholds(thresh);
      setThreshDrafts(thresh);
    } catch (error) {
      const fr = getFriendlyFirestoreError(error);
      notify('error', fr.title, fr.description);
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Persist offline draft whenever creating a new entry
  useEffect(() => {
    if (editingId) return;
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(form));
      setDraftSavedAt(new Date().toLocaleTimeString());
    } catch {
      // ignore quota error
    }
  }, [form, editingId]);

  // Auto-sync weighted average price when purchases change
  const purchaseStats = useMemo(
    () => calcWeightedPurchasePrice(form.purchases, form.diesel_price),
    [form.purchases, form.diesel_price]
  );

  const liveFormPayload = useMemo<MonthlyGeneratorReportInput>(() => {
    if (purchaseStats.totalQty > 0) {
      return {
        ...form,
        fuel_purchased: Number(purchaseStats.totalQty.toFixed(2)),
        diesel_price: purchaseStats.weightedPrice !== null ? Number(purchaseStats.weightedPrice.toFixed(2)) : form.diesel_price,
      };
    }
    return form;
  }, [form, purchaseStats]);

  const liveMetrics = useMemo(() => calculateMonthlyMetrics(liveFormPayload), [liveFormPayload]);
  const liveAlert = useMemo(
    () => evaluateAlertStatus(liveFormPayload, liveMetrics, thresholds[form.generator_id] ?? DEFAULT_THRESHOLDS[form.generator_id] ?? DEFAULT_THRESHOLDS['gen-300']),
    [liveFormPayload, liveMetrics, thresholds, form.generator_id]
  );

  const availableYears = useMemo(() => {
    const yrs = new Set<number>([CURRENT_YEAR, CURRENT_YEAR - 1]);
    reports.forEach((r) => yrs.add(r.report_year));
    return Array.from(yrs).sort((a, b) => b - a);
  }, [reports]);

  // Filtered reports for dashboard & exports
  const periodFiltered = useMemo(() => {
    return reports.filter((r) => {
      if (filterGen !== 'all' && r.generator_id !== filterGen) return false;
      const ym = `${r.report_year}-${String(r.report_month).padStart(2, '0')}`;
      if (periodMode === 'monthly') return r.report_year === filterYear && r.report_month === filterMonth;
      if (periodMode === 'quarterly') {
        const q = Math.ceil(r.report_month / 3);
        return r.report_year === filterYear && q === filterQuarter;
      }
      if (periodMode === 'half') {
        const h = r.report_month <= 6 ? 1 : 2;
        return r.report_year === filterYear && h === filterHalf;
      }
      if (periodMode === 'yearly') return r.report_year === filterYear;
      if (periodMode === 'custom') return ym >= rangeStart && ym <= rangeEnd;
      return true;
    });
  }, [reports, filterGen, periodMode, filterYear, filterMonth, filterQuarter, filterHalf, rangeStart, rangeEnd]);

  const combinedAgg = useMemo(() => aggregatePeriodReports(periodFiltered), [periodFiltered]);

  // Generator-wise summary cards
  const generatorSummaries = useMemo(() => {
    return GENERATOR_PRESETS.map((preset) => {
      const subset = periodFiltered.filter((r) => r.generator_id === preset.id);
      return { preset, agg: aggregatePeriodReports(subset), reports: subset };
    });
  }, [periodFiltered]);

  // Monthly time-series for charts (sorted oldest -> newest)
  const monthlySeries = useMemo(() => {
    const map = new Map<string, { label: string; ym: string; rows: MonthlyGeneratorReport[] }>();
    for (const r of periodFiltered) {
      const ym = `${r.report_year}-${String(r.report_month).padStart(2, '0')}`;
      const existing = map.get(ym);
      if (existing) existing.rows.push(r);
      else map.set(ym, { label: monthLabel(r.report_year, r.report_month, bn), ym, rows: [r] });
    }
    return Array.from(map.values())
      .sort((a, b) => a.ym.localeCompare(b.ym))
      .map((entry) => {
        const agg = aggregatePeriodReports(entry.rows);
        return {
          label: entry.label,
          ym: entry.ym,
          fuel: Number(agg.total_fuel_consumed.toFixed(2)),
          hours: Number(agg.total_running_hours.toFixed(2)),
          lph: agg.weighted_lph !== null ? Number(agg.weighted_lph.toFixed(2)) : null,
          sfc: agg.weighted_sfc_l_per_kwh !== null ? Number(agg.weighted_sfc_l_per_kwh.toFixed(3)) : null,
          kwh: Number(agg.total_kwh.toFixed(2)),
          cost: Number(agg.total_fuel_cost.toFixed(2)),
          loadPct: agg.weighted_load_percent !== null ? Number(agg.weighted_load_percent.toFixed(2)) : null,
          eff: agg.weighted_kwh_per_litre !== null ? Number(agg.weighted_kwh_per_litre.toFixed(2)) : null,
        };
      });
  }, [periodFiltered, bn]);

  const genCompareData = useMemo(() => {
    return generatorSummaries.map(({ preset, agg }) => ({
      name: `${preset.capacity_kva} kVA`,
      fuel: Number(agg.total_fuel_consumed.toFixed(2)),
      kwh: Number(agg.total_kwh.toFixed(2)),
      eff: agg.weighted_kwh_per_litre !== null ? Number(agg.weighted_kwh_per_litre.toFixed(2)) : 0,
      sfc: agg.weighted_sfc_l_per_kwh !== null ? Number(agg.weighted_sfc_l_per_kwh.toFixed(3)) : 0,
      cost: Number(agg.total_fuel_cost.toFixed(2)),
    }));
  }, [generatorSummaries]);

  const yearlyCostCompare = useMemo(() => {
    const byYear = new Map<number, MonthlyGeneratorReport[]>();
    reports.forEach((r) => {
      if (filterGen !== 'all' && r.generator_id !== filterGen) return;
      const list = byYear.get(r.report_year) || [];
      list.push(r);
      byYear.set(r.report_year, list);
    });
    return Array.from(byYear.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([yr, list]) => {
        const agg = aggregatePeriodReports(list);
        return {
          year: String(yr),
          cost: Number(agg.total_fuel_cost.toFixed(2)),
          fuel: Number(agg.total_fuel_consumed.toFixed(2)),
        };
      });
  }, [reports, filterGen]);

  // Enriched rows for table & alerts
  const enrichedRows = useMemo(() => {
    return reports.map((r) => {
      const m = calculateMonthlyMetrics(r);
      const th = thresholds[r.generator_id] ?? DEFAULT_THRESHOLDS[r.generator_id] ?? DEFAULT_THRESHOLDS['gen-300'];
      const alert = evaluateAlertStatus(r, m, th);
      const delta = getPreviousMonthComparison(r, reports);
      return { r, m, alert, delta };
    });
  }, [reports, thresholds]);

  const tableRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = enrichedRows.filter(({ r, alert }) => {
      if (filterGen !== 'all' && r.generator_id !== filterGen) return false;
      if (statusFilter !== 'all' && alert.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.generator_name.toLowerCase().includes(q) ||
        String(r.report_year).includes(q) ||
        MONTH_NAMES_EN[r.report_month - 1].toLowerCase().includes(q) ||
        (r.remarks || '').toLowerCase().includes(q)
      );
    });
    list.sort((a, b) => {
      let cmp = 0;
      if (sortField === 'period') cmp = (a.r.report_year * 100 + a.r.report_month) - (b.r.report_year * 100 + b.r.report_month);
      else if (sortField === 'generator') cmp = a.r.capacity_kva - b.r.capacity_kva;
      else if (sortField === 'hours') cmp = (a.m.running_hours ?? -1) - (b.m.running_hours ?? -1);
      else if (sortField === 'fuel') cmp = (a.m.fuel_consumed ?? -1) - (b.m.fuel_consumed ?? -1);
      else if (sortField === 'lph') cmp = (a.m.litres_per_hour ?? -1) - (b.m.litres_per_hour ?? -1);
      else if (sortField === 'kwh') cmp = (a.m.generated_kwh ?? -1) - (b.m.generated_kwh ?? -1);
      else if (sortField === 'sfc') cmp = (a.m.sfc_l_per_kwh ?? -1) - (b.m.sfc_l_per_kwh ?? -1);
      else if (sortField === 'cost') cmp = (a.m.total_fuel_cost ?? -1) - (b.m.total_fuel_cost ?? -1);
      return sortAsc ? cmp : -cmp;
    });
    return list;
  }, [enrichedRows, filterGen, statusFilter, search, sortField, sortAsc]);

  const totalPages = Math.max(1, Math.ceil(tableRows.length / PAGE_SIZE));
  const pagedRows = tableRows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  // Missing report detection for selected filter year (up to current month if current year)
  const missingReports = useMemo(() => {
    const maxMonth = filterYear === CURRENT_YEAR ? CURRENT_MONTH : filterYear < CURRENT_YEAR ? 12 : 0;
    const out: { generator: string; year: number; month: number }[] = [];
    if (maxMonth === 0) return out;
    for (const preset of GENERATOR_PRESETS) {
      for (let mo = 1; mo <= maxMonth; mo++) {
        const exists = reports.some((r) => r.generator_id === preset.id && r.report_year === filterYear && r.report_month === mo);
        if (!exists) out.push({ generator: bn ? preset.labelBn : preset.name, year: filterYear, month: mo });
      }
    }
    return out;
  }, [reports, filterYear, bn]);

  const alertRows = useMemo(
    () => enrichedRows.filter((e) => e.alert.status !== 'Normal'),
    [enrichedRows]
  );

  const handleSort = (field: SortField) => {
    if (sortField === field) setSortAsc((v) => !v);
    else {
      setSortField(field);
      setSortAsc(false);
    }
  };

  const handleGeneratorSelect = (genId: string) => {
    const preset = GENERATOR_PRESETS.find((g) => g.id === genId);
    if (!preset) return;
    setForm((prev) => ({
      ...prev,
      generator_id: preset.id,
      generator_name: preset.name,
      capacity_kva: preset.capacity_kva,
      rated_pf: preset.rated_pf,
      fuel_type: preset.fuel_type,
      kwh_opening: preset.meter_available ? prev.kwh_opening : null,
      kwh_closing: preset.meter_available ? prev.kwh_closing : null,
    }));
  };

  const addPurchaseRow = () => {
    setForm((prev) => ({
      ...prev,
      purchases: [
        ...prev.purchases,
        { qty: 0, unit_price: prev.diesel_price ?? 105, supplier: '', date: '' },
      ],
    }));
  };

  const updatePurchaseRow = (idx: number, patch: Partial<FuelPurchaseEntry>) => {
    setForm((prev) => {
      const next = [...prev.purchases];
      next[idx] = { ...next[idx], ...patch };
      return { ...prev, purchases: next };
    });
  };

  const removePurchaseRow = (idx: number) => {
    setForm((prev) => ({
      ...prev,
      purchases: prev.purchases.filter((_, i) => i !== idx),
    }));
  };

  const handleSubmit = async (allowOverwrite = false) => {
    if (!canWrite) {
      notify('warning', bn ? 'শুধুমাত্র অ্যাডমিন বা অপারেটর এন্ট্রি করতে পারবেন' : 'Read-only access', bn ? 'আপনার ডেটা সংরক্ষণের অনুমতি নেই।' : 'Only Admin or Operator can save monthly reports.');
      return;
    }
    if (liveFormPayload.manual_minutes !== null && (liveFormPayload.manual_minutes < 0 || liveFormPayload.manual_minutes > 59)) {
      notify('error', bn ? 'মিনিট ভুল' : 'Invalid minutes', bn ? 'ম্যানুয়াল মিনিট ০ থেকে ৫৯ এর মধ্যে দিন।' : 'Manual minutes must be between 0 and 59.');
      return;
    }
    setSaving(true);
    try {
      const docId = makeReportDocId(liveFormPayload.generator_id, liveFormPayload.report_year, liveFormPayload.report_month);
      const res = await saveMonthlyGeneratorReport(user, liveFormPayload, {
        allowOverwrite: allowOverwrite || editingId === docId,
      });
      setDuplicatePromptId(null);
      setEditingId(null);
      try {
        localStorage.removeItem(DRAFT_KEY);
      } catch {
        // ignore
      }
      setDraftSavedAt('');
      notify(
        'success',
        res.overwritten ? (bn ? 'মাসিক রিপোর্ট আপডেট হয়েছে' : 'Monthly report updated') : (bn ? 'মাসিক রিপোর্ট সংরক্ষিত হয়েছে' : 'Monthly report saved'),
        `${liveFormPayload.generator_name} · ${monthLabel(liveFormPayload.report_year, liveFormPayload.report_month, bn)}`
      );
      await loadData();
      setTab('reports');
    } catch (error) {
      const msg = error instanceof Error ? error.message : '';
      if (msg.startsWith('DUPLICATE_REPORT:')) {
        setDuplicatePromptId(msg.replace('DUPLICATE_REPORT:', ''));
        notify(
          'warning',
          bn ? 'ডুপ্লিকেট রিপোর্ট শনাক্ত' : 'Duplicate report found',
          bn ? 'এই জেনারেটর ও মাসের রিপোর্ট ইতিমধ্যে আছে। ওভাররাইট করতে নিশ্চিত করুন।' : 'A report already exists for this generator and month. Confirm to overwrite.'
        );
      } else {
        const fr = getFriendlyFirestoreError(error);
        notify('error', fr.title, fr.description);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (r: MonthlyGeneratorReport) => {
    setEditingId(r.id);
    setDuplicatePromptId(null);
    setForm({
      generator_id: r.generator_id,
      generator_name: r.generator_name,
      capacity_kva: r.capacity_kva,
      rated_pf: r.rated_pf,
      fuel_type: r.fuel_type,
      report_year: r.report_year,
      report_month: r.report_month,
      opening_fuel: r.opening_fuel,
      fuel_purchased: r.fuel_purchased,
      transfer_in: r.transfer_in,
      transfer_out: r.transfer_out,
      closing_fuel: r.closing_fuel,
      diesel_price: r.diesel_price,
      purchases: r.purchases || [],
      hour_opening: r.hour_opening,
      hour_closing: r.hour_closing,
      manual_hours: r.manual_hours,
      manual_minutes: r.manual_minutes,
      total_starts: r.total_starts,
      testing_hours: r.testing_hours,
      kwh_opening: r.kwh_opening,
      kwh_closing: r.kwh_closing,
      kwh_multiplier: r.kwh_multiplier ?? 1,
      manual_kwh: r.manual_kwh,
      actual_avg_pf: r.actual_avg_pf,
      meter_reset: Boolean(r.meter_reset),
      remarks: r.remarks,
    });
    setTab('entry');
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget || !isAdmin) return;
    try {
      await deleteMonthlyGeneratorReport(user, deleteTarget.id);
      notify('success', bn ? 'রিপোর্ট মুছে ফেলা হয়েছে' : 'Report deleted', deleteTarget.id);
      setDeleteTarget(null);
      await loadData();
    } catch (error) {
      const fr = getFriendlyFirestoreError(error);
      notify('error', fr.title, fr.description);
    }
  };

  const handleSaveThreshold = async (genId: string) => {
    if (!isAdmin) return;
    const th = threshDrafts[genId];
    if (!th) return;
    try {
      await saveGeneratorThreshold(user, {
        generator_id: genId,
        max_lph: th.max_lph,
        min_lph: th.min_lph,
        max_sfc: th.max_sfc,
        min_kwh_per_l: th.min_kwh_per_l,
        max_load_pct: th.max_load_pct,
        warning_ratio: th.warning_ratio ?? 0.85,
      });
      notify('success', bn ? 'অ্যালার্ট সীমা সংরক্ষিত হয়েছে' : 'Alert thresholds updated', genId);
      await loadData();
    } catch (error) {
      const fr = getFriendlyFirestoreError(error);
      notify('error', fr.title, fr.description);
    }
  };

  // Excel/CSV template & export helpers
  const buildExportObjects = (rows: MonthlyGeneratorReport[]) =>
    rows.map((r, i) => {
      const m = calculateMonthlyMetrics(r);
      const th = thresholds[r.generator_id] ?? DEFAULT_THRESHOLDS[r.generator_id] ?? DEFAULT_THRESHOLDS['gen-300'];
      const a = evaluateAlertStatus(r, m, th);
      return {
        'SL No.': i + 1,
        Month: MONTH_NAMES_EN[r.report_month - 1],
        Year: r.report_year,
        Generator: r.generator_name,
        'Capacity (kVA)': r.capacity_kva,
        'Running Hours': m.running_hours !== null ? Number(m.running_hours.toFixed(2)) : 'N/A',
        'Opening Fuel (L)': r.opening_fuel,
        'Fuel Added (L)': Number(m.fuel_added.toFixed(2)),
        'Closing Fuel (L)': r.closing_fuel,
        'Fuel Used (L)': m.fuel_consumed !== null ? Number(m.fuel_consumed.toFixed(2)) : 'N/A',
        'L/h': m.litres_per_hour !== null ? Number(m.litres_per_hour.toFixed(2)) : 'N/A',
        'Generated Energy (kWh)': m.generated_kwh !== null ? Number(m.generated_kwh.toFixed(2)) : 'N/A',
        'SFC (L/kWh)': m.sfc_l_per_kwh !== null ? Number(m.sfc_l_per_kwh.toFixed(3)) : 'N/A',
        'kWh/L': m.kwh_per_litre !== null ? Number(m.kwh_per_litre.toFixed(2)) : 'N/A',
        'Avg Load (kW)': m.avg_load_kw !== null ? Number(m.avg_load_kw.toFixed(2)) : 'N/A',
        'Load (%)': m.load_percent !== null ? Number(m.load_percent.toFixed(2)) : 'N/A',
        'Diesel Price (BDT/L)': m.effective_diesel_price !== null ? Number(m.effective_diesel_price.toFixed(2)) : 'N/A',
        'Total Fuel Cost (BDT)': m.total_fuel_cost !== null ? Number(m.total_fuel_cost.toFixed(2)) : 'N/A',
        'Fuel Cost (BDT/kWh)': m.cost_per_kwh !== null ? Number(m.cost_per_kwh.toFixed(2)) : 'N/A',
        Status: a.status,
        Remarks: r.remarks || '',
      };
    });

  const exportExcel = (rows: MonthlyGeneratorReport[], filename: string) => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(buildExportObjects(rows));
    XLSX.utils.book_append_sheet(wb, ws, 'Monthly Reports');
    const summaryRows = GENERATOR_PRESETS.map((p) => {
      const agg = aggregatePeriodReports(rows.filter((x) => x.generator_id === p.id));
      return {
        Generator: p.name,
        'Capacity (kVA)': p.capacity_kva,
        Reports: agg.count,
        'Total Hours': Number(agg.total_running_hours.toFixed(2)),
        'Total Fuel (L)': Number(agg.total_fuel_consumed.toFixed(2)),
        'Weighted L/h': agg.weighted_lph !== null ? Number(agg.weighted_lph.toFixed(2)) : 'N/A',
        'Total kWh': Number(agg.total_kwh.toFixed(2)),
        'Weighted SFC (L/kWh)': agg.weighted_sfc_l_per_kwh !== null ? Number(agg.weighted_sfc_l_per_kwh.toFixed(3)) : 'N/A',
        'Weighted kWh/L': agg.weighted_kwh_per_litre !== null ? Number(agg.weighted_kwh_per_litre.toFixed(2)) : 'N/A',
        'Total Cost (BDT)': Number(agg.total_fuel_cost.toFixed(2)),
      };
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Summary');
    XLSX.writeFile(wb, filename);
    notify('success', bn ? 'এক্সেল ডাউনলোড হয়েছে' : 'Excel exported', filename);
  };

  const downloadTemplate = (format: 'xlsx' | 'csv') => {
    const sample = [
      {
        generator_id: 'gen-300',
        report_year: CURRENT_YEAR,
        report_month: CURRENT_MONTH,
        capacity_kva: 300,
        rated_pf: 0.8,
        opening_fuel: 200,
        fuel_purchased: 100,
        transfer_in: 0,
        transfer_out: 0,
        closing_fuel: 180,
        diesel_price: 105,
        hour_opening: 1000,
        hour_closing: 1010,
        manual_hours: '',
        manual_minutes: '',
        total_starts: 2,
        testing_hours: 0,
        kwh_opening: 15000,
        kwh_closing: 15400,
        kwh_multiplier: 1,
        manual_kwh: '',
        actual_avg_pf: 0.8,
        meter_reset: false,
        remarks: 'Sample import row (replace before upload)',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sample);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Template');
    if (format === 'csv') {
      XLSX.writeFile(wb, 'CSE_Generator_Monthly_Template.csv', { bookType: 'csv' });
    } else {
      XLSX.writeFile(wb, 'CSE_Generator_Monthly_Template.xlsx');
    }
    notify('info', bn ? 'টেমপ্লেট ডাউনলোড সম্পন্ন' : 'Template downloaded');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!canWrite) {
      notify('warning', bn ? 'ইমপোর্ট অনুমতি নেই' : 'Permission denied');
      return;
    }
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf);
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);
      let imported = 0;
      let skipped = 0;
      for (const row of rows) {
        const genId = String(row.generator_id || '').trim();
        const preset = GENERATOR_PRESETS.find((g) => g.id === genId);
        const yr = Number(row.report_year);
        const mo = Number(row.report_month);
        if (!preset || !Number.isInteger(yr) || !Number.isInteger(mo) || mo < 1 || mo > 12) {
          skipped++;
          continue;
        }
        const opt = (v: unknown): number | null =>
          v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v);
        await saveMonthlyGeneratorReport(
          user,
          {
            generator_id: preset.id,
            generator_name: preset.name,
            capacity_kva: Number(row.capacity_kva) || preset.capacity_kva,
            rated_pf: Number(row.rated_pf) || preset.rated_pf,
            fuel_type: 'Diesel',
            report_year: yr,
            report_month: mo,
            opening_fuel: Math.max(0, Number(row.opening_fuel) || 0),
            fuel_purchased: Math.max(0, Number(row.fuel_purchased) || 0),
            transfer_in: opt(row.transfer_in),
            transfer_out: opt(row.transfer_out),
            closing_fuel: Math.max(0, Number(row.closing_fuel) || 0),
            diesel_price: opt(row.diesel_price),
            purchases: [],
            hour_opening: opt(row.hour_opening),
            hour_closing: opt(row.hour_closing),
            manual_hours: opt(row.manual_hours),
            manual_minutes: opt(row.manual_minutes),
            total_starts: opt(row.total_starts),
            testing_hours: opt(row.testing_hours),
            kwh_opening: opt(row.kwh_opening),
            kwh_closing: opt(row.kwh_closing),
            kwh_multiplier: opt(row.kwh_multiplier) ?? 1,
            manual_kwh: opt(row.manual_kwh),
            actual_avg_pf: opt(row.actual_avg_pf),
            meter_reset: Boolean(row.meter_reset),
            remarks: row.remarks ? String(row.remarks).slice(0, 600) : null,
          },
          { allowOverwrite: true }
        );
        imported++;
      }
      notify('success', bn ? 'ইমপোর্ট সম্পন্ন' : 'Import complete', `${imported} saved, ${skipped} skipped.`);
      await loadData();
    } catch (error) {
      notify('error', bn ? 'ইমপোর্ট ব্যর্থ' : 'Import failed', error instanceof Error ? error.message : 'Invalid file');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const exportPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    doc.setFontSize(15);
    doc.text('CSE Utility Log Management - Monthly Generator Fuel & Performance Report', 14, 15);
    doc.setFontSize(9);
    doc.text(
      `Generated: ${new Date().toLocaleString()} | Filter: ${filterGen === 'all' ? 'All Generators' : filterGen} | Period: ${periodMode.toUpperCase()} | Records: ${periodFiltered.length}`,
      14,
      22
    );
    doc.text(
      `Combined: ${nFmt(combinedAgg.total_running_hours)} h | Fuel: ${nFmt(combinedAgg.total_fuel_consumed)} L | L/h: ${nFmt(combinedAgg.weighted_lph)} | kWh: ${nFmt(combinedAgg.total_kwh)} | SFC: ${nFmt(combinedAgg.weighted_sfc_l_per_kwh, 3)} L/kWh | Cost: BDT ${nFmt(combinedAgg.total_fuel_cost)}`,
      14,
      28
    );

    const headers = ['Period', 'Generator', 'Hours', 'Fuel (L)', 'L/h', 'kWh', 'SFC', 'kWh/L', 'Load%', 'Cost (BDT)', 'Status'];
    const xs = [14, 34, 72, 90, 110, 126, 146, 164, 182, 200, 232];
    let y = 38;
    doc.setFontSize(8.5);
    headers.forEach((h, i) => doc.text(h, xs[i], y));
    y += 2;
    doc.line(14, y, 282, y);
    y += 5;

    for (const r of periodFiltered.slice(0, 32)) {
      const m = calculateMonthlyMetrics(r);
      const th = thresholds[r.generator_id] ?? DEFAULT_THRESHOLDS[r.generator_id] ?? DEFAULT_THRESHOLDS['gen-300'];
      const a = evaluateAlertStatus(r, m, th);
      const vals = [
        `${MONTH_SHORT_EN[r.report_month - 1]} ${r.report_year}`,
        `${r.capacity_kva} kVA`,
        nFmt(m.running_hours),
        nFmt(m.fuel_consumed),
        nFmt(m.litres_per_hour),
        nFmt(m.generated_kwh),
        nFmt(m.sfc_l_per_kwh, 3),
        nFmt(m.kwh_per_litre),
        m.load_percent !== null ? `${nFmt(m.load_percent, 1)}%` : 'N/A',
        nFmt(m.total_fuel_cost),
        a.status,
      ];
      vals.forEach((v, i) => doc.text(v, xs[i], y));
      y += 6;
      if (y > 190) {
        doc.addPage();
        y = 20;
      }
    }
    doc.save(`CSE_Monthly_Generator_Report_${filterYear}.pdf`);
    notify('success', bn ? 'PDF ডাউনলোড হয়েছে' : 'PDF exported');
  };

  const numInput = (val: number | null, fallback = ''): string | number => (val === null || val === undefined ? fallback : val);
  const parseOptNum = (v: string): number | null => (v.trim() === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null);

  return (
    <div className="space-y-4">
      {/* Sub-navigation bar */}
      <div className="sums-glass rounded-2xl p-2 flex flex-wrap items-center gap-1.5 no-print">
        {(
          [
            ['dashboard', BarChart3, bn ? 'ড্যাশবোর্ড ও চার্ট' : 'Dashboard & Charts'],
            ['entry', Plus, bn ? 'মাসিক ডেটা এন্ট্রি' : 'Monthly Entry'],
            ['reports', FileSpreadsheet, bn ? 'রিপোর্ট ও টেবিল' : 'Reports Table'],
            ['alerts', AlertTriangle, bn ? `অ্যালার্ট (${alertRows.length})` : `Alerts (${alertRows.length})`],
            ['tools', FlaskConical, bn ? 'টেস্ট ও এক্সপোর্ট' : 'Test & Export'],
          ] as const
        ).map(([key, Icon, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`px-3 py-2 rounded-xl text-xs sm:text-sm font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
              tab === key
                ? 'bg-[#00994d] text-white'
                : 'hover:bg-[#00994d]/10'
            }`}
          >
            <Icon className="w-4 h-4 shrink-0" />
            <span>{label}</span>
          </button>
        ))}

        <button
          type="button"
          onClick={() => void loadData()}
          className="ml-auto px-3 py-2 rounded-xl text-xs font-medium border border-[#00994d]/30 hover:bg-[#00994d]/10 flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{bn ? 'রিফ্রেশ' : 'Refresh'}</span>
        </button>
      </div>

      {/* Period & Generator Filter Bar (shared across Dashboard / Table / Export) */}
      {(tab === 'dashboard' || tab === 'reports' || tab === 'tools') && (
        <div className="sums-glass rounded-2xl p-3 flex flex-wrap items-end gap-2.5 no-print">
          <label className="text-xs font-medium flex flex-col gap-1 min-w-[140px]">
            <span>{bn ? 'জেনারেটর' : 'Generator'}</span>
            <select
              value={filterGen}
              onChange={(e) => { setFilterGen(e.target.value); setPage(1); }}
              className="px-2.5 py-1.5 rounded-lg border border-[#00994d]/30 bg-white/80 dark:bg-[#062a23] text-xs"
            >
              <option value="all">{bn ? 'সব জেনারেটর (সম্মিলিত)' : 'All Generators (Combined)'}</option>
              {GENERATOR_PRESETS.map((g) => (
                <option key={g.id} value={g.id}>{bn ? g.labelBn : g.name}</option>
              ))}
            </select>
          </label>

          <label className="text-xs font-medium flex flex-col gap-1 min-w-[130px]">
            <span>{bn ? 'সময়ের ধরন' : 'Period Type'}</span>
            <select
              value={periodMode}
              onChange={(e) => setPeriodMode(e.target.value as PeriodMode)}
              className="px-2.5 py-1.5 rounded-lg border border-[#00994d]/30 bg-white/80 dark:bg-[#062a23] text-xs"
            >
              <option value="all">{bn ? 'সকল সময়' : 'All Time'}</option>
              <option value="monthly">{bn ? 'মাসিক' : 'Monthly'}</option>
              <option value="quarterly">{bn ? 'ত্রৈমাসিক (Q1–Q4)' : 'Quarterly (Q1–Q4)'}</option>
              <option value="half">{bn ? 'ষাণ্মাসিক (H1–H2)' : 'Half-Yearly (H1–H2)'}</option>
              <option value="yearly">{bn ? 'বার্ষিক' : 'Yearly'}</option>
              <option value="custom">{bn ? 'কাস্টম রেঞ্জ' : 'Custom Range'}</option>
            </select>
          </label>

          {periodMode !== 'all' && periodMode !== 'custom' && (
            <label className="text-xs font-medium flex flex-col gap-1 w-24">
              <span>{bn ? 'বছর' : 'Year'}</span>
              <select
                value={filterYear}
                onChange={(e) => setFilterYear(Number(e.target.value))}
                className="px-2.5 py-1.5 rounded-lg border border-[#00994d]/30 bg-white/80 dark:bg-[#062a23] text-xs tabular-nums"
              >
                {availableYears.map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </label>
          )}

          {periodMode === 'monthly' && (
            <label className="text-xs font-medium flex flex-col gap-1 w-32">
              <span>{bn ? 'মাস' : 'Month'}</span>
              <select
                value={filterMonth}
                onChange={(e) => setFilterMonth(Number(e.target.value))}
                className="px-2.5 py-1.5 rounded-lg border border-[#00994d]/30 bg-white/80 dark:bg-[#062a23] text-xs"
              >
                {MONTH_NAMES_EN.map((m, idx) => (
                  <option key={m} value={idx + 1}>{bn ? MONTH_NAMES_BN[idx] : m}</option>
                ))}
              </select>
            </label>
          )}

          {periodMode === 'quarterly' && (
            <label className="text-xs font-medium flex flex-col gap-1 w-28">
              <span>{bn ? 'কোয়ার্টার' : 'Quarter'}</span>
              <select
                value={filterQuarter}
                onChange={(e) => setFilterQuarter(Number(e.target.value))}
                className="px-2.5 py-1.5 rounded-lg border border-[#00994d]/30 bg-white/80 dark:bg-[#062a23] text-xs"
              >
                <option value={1}>Q1 (Jan–Mar)</option>
                <option value={2}>Q2 (Apr–Jun)</option>
                <option value={3}>Q3 (Jul–Sep)</option>
                <option value={4}>Q4 (Oct–Dec)</option>
              </select>
            </label>
          )}

          {periodMode === 'half' && (
            <label className="text-xs font-medium flex flex-col gap-1 w-32">
              <span>{bn ? 'অর্ধবছর' : 'Half-Year'}</span>
              <select
                value={filterHalf}
                onChange={(e) => setFilterHalf(Number(e.target.value))}
                className="px-2.5 py-1.5 rounded-lg border border-[#00994d]/30 bg-white/80 dark:bg-[#062a23] text-xs"
              >
                <option value={1}>H1 (Jan–Jun)</option>
                <option value={2}>H2 (Jul–Dec)</option>
              </select>
            </label>
          )}

          {periodMode === 'custom' && (
            <>
              <label className="text-xs font-medium flex flex-col gap-1">
                <span>{bn ? 'শুরু' : 'From'}</span>
                <input
                  type="month"
                  value={rangeStart}
                  onChange={(e) => setRangeStart(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-[#00994d]/30 bg-white/80 dark:bg-[#062a23] text-xs"
                />
              </label>
              <label className="text-xs font-medium flex flex-col gap-1">
                <span>{bn ? 'শেষ' : 'To'}</span>
                <input
                  type="month"
                  value={rangeEnd}
                  onChange={(e) => setRangeEnd(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-[#00994d]/30 bg-white/80 dark:bg-[#062a23] text-xs"
                />
              </label>
            </>
          )}

          <div className="ml-auto flex gap-1.5">
            <button
              type="button"
              onClick={() => exportExcel(periodFiltered, `CSE_Generator_Report_${periodMode}_${filterYear}.xlsx`)}
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#00994d] text-white hover:bg-[#007d3e] flex items-center gap-1 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> XLSX
            </button>
            <button
              type="button"
              onClick={exportPdf}
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[#00994d]/40 hover:bg-[#00994d]/10 flex items-center gap-1 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" /> PDF
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[#00994d]/40 hover:bg-[#00994d]/10 flex items-center gap-1 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* ────────────────── TAB 1: DASHBOARD ────────────────── */}
      {tab === 'dashboard' && (
        <div className="space-y-4">
          {/* 8 KPI Summary Cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              { label: bn ? 'মোট রানিং ঘণ্টা' : 'Total Running Hours', val: `${nFmt(combinedAgg.total_running_hours)} h`, sub: `${combinedAgg.count} ${bn ? 'রিপোর্ট' : 'reports'}` },
              { label: bn ? 'মোট ব্যবহৃত জ্বালানি' : 'Total Fuel Used', val: `${nFmt(combinedAgg.total_fuel_consumed)} L`, sub: bn ? `যোগ: ${nFmt(combinedAgg.total_fuel_added)} L` : `Added: ${nFmt(combinedAgg.total_fuel_added)} L` },
              { label: bn ? 'গড় জ্বালানি হার' : 'Weighted L/h', val: combinedAgg.weighted_lph !== null ? `${nFmt(combinedAgg.weighted_lph)} L/h` : 'N/A', sub: bn ? 'মোট লিটার ÷ মোট ঘণ্টা' : 'Weighted total ratio' },
              { label: bn ? 'মোট উৎপাদিত বিদ্যুৎ' : 'Total Energy (kWh)', val: `${nFmt(combinedAgg.total_kwh)} kWh`, sub: bn ? `লোড: ${nFmt(combinedAgg.weighted_avg_load_kw)} kW` : `Avg Load: ${nFmt(combinedAgg.weighted_avg_load_kw)} kW` },
              { label: bn ? 'SFC (L/kWh)' : 'Weighted SFC', val: combinedAgg.weighted_sfc_l_per_kwh !== null ? `${nFmt(combinedAgg.weighted_sfc_l_per_kwh, 3)} L/kWh` : 'N/A', sub: combinedAgg.weighted_sfc_ml_per_kwh !== null ? `${nFmt(combinedAgg.weighted_sfc_ml_per_kwh, 0)} mL/kWh` : 'N/A' },
              { label: bn ? 'দক্ষতা (kWh/L)' : 'Efficiency (kWh/L)', val: combinedAgg.weighted_kwh_per_litre !== null ? `${nFmt(combinedAgg.weighted_kwh_per_litre)} kWh/L` : 'N/A', sub: combinedAgg.weighted_load_percent !== null ? `Load: ${nFmt(combinedAgg.weighted_load_percent, 1)}%` : 'Load: N/A' },
              { label: bn ? 'মোট জ্বালানি খরচ' : 'Total Fuel Cost', val: bdtFmt(combinedAgg.total_fuel_cost), sub: combinedAgg.weighted_diesel_price !== null ? `${bdtFmt(combinedAgg.weighted_diesel_price)}/L` : 'Price: N/A' },
              { label: bn ? 'প্রতি ইউনিট খরচ' : 'Cost / kWh', val: combinedAgg.weighted_cost_per_kwh !== null ? `${bdtFmt(combinedAgg.weighted_cost_per_kwh)}` : 'N/A', sub: combinedAgg.weighted_cost_per_hour !== null ? `${bdtFmt(combinedAgg.weighted_cost_per_hour)}/h` : 'N/A' },
            ].map((k) => (
              <div key={k.label} className="sums-glass rounded-2xl p-3.5">
                <p className="text-[11px] font-medium uppercase tracking-wide opacity-70">{k.label}</p>
                <p className="text-lg sm:text-xl font-bold mt-1 tabular-nums">{k.val}</p>
                <p className="text-[11px] opacity-65 mt-0.5 tabular-nums">{k.sub}</p>
              </div>
            ))}
          </div>

          {/* 4 Generator Sections: 50 kVA, 300 kVA, 400 kVA, Combined Summary */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
            {generatorSummaries.map(({ preset, agg }) => (
              <div key={preset.id} className="sums-glass rounded-2xl p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold">{bn ? preset.labelBn : preset.name}</h3>
                    <p className="text-[11px] opacity-70">
                      {preset.meter_available ? (bn ? 'kWh মিটার সংযুক্ত' : 'kWh Metered') : (bn ? 'ম্যানুয়াল kWh এন্ট্রি' : 'Manual kWh Option')} · {preset.capacity_kva * preset.rated_pf} kW
                    </p>
                  </div>
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-[#00994d]/15 text-[#05402e] dark:text-emerald-300">
                    {agg.count} mo
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-y-1.5 text-xs pt-1 border-t border-[#00994d]/15 tabular-nums">
                  <span className="opacity-70">{bn ? 'ঘণ্টা' : 'Hours'}:</span>
                  <span className="font-semibold text-right">{nFmt(agg.total_running_hours)} h</span>
                  <span className="opacity-70">{bn ? 'জ্বালানি' : 'Fuel Used'}:</span>
                  <span className="font-semibold text-right">{nFmt(agg.total_fuel_consumed)} L</span>
                  <span className="opacity-70">L/h · SFC:</span>
                  <span className="font-semibold text-right">{nFmt(agg.weighted_lph)} · {nFmt(agg.weighted_sfc_l_per_kwh, 3)}</span>
                  <span className="opacity-70">{bn ? 'মোট খরচ' : 'Cost'}:</span>
                  <span className="font-semibold text-right">{bdtFmt(agg.total_fuel_cost)}</span>
                </div>
              </div>
            ))}

            <div className="sums-glass rounded-2xl p-4 space-y-2 bg-[#05402e]/5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold">{bn ? 'সম্মিলিত সারসংক্ষেপ' : 'Combined Summary'}</h3>
                  <p className="text-[11px] opacity-70">{bn ? 'সকল জেনারেটর (ওয়েটেড)' : 'All Units (Weighted)'}</p>
                </div>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-[#05402e] text-white">
                  750 kVA
                </span>
              </div>
              <div className="grid grid-cols-2 gap-y-1.5 text-xs pt-1 border-t border-[#00994d]/15 tabular-nums">
                <span className="opacity-70">{bn ? 'মোট ঘণ্টা' : 'Hours'}:</span>
                <span className="font-semibold text-right">{nFmt(combinedAgg.total_running_hours)} h</span>
                <span className="opacity-70">{bn ? 'মোট জ্বালানি' : 'Fuel Used'}:</span>
                <span className="font-semibold text-right">{nFmt(combinedAgg.total_fuel_consumed)} L</span>
                <span className="opacity-70">kWh/L · Load:</span>
                <span className="font-semibold text-right">{nFmt(combinedAgg.weighted_kwh_per_litre)} · {combinedAgg.weighted_load_percent !== null ? `${nFmt(combinedAgg.weighted_load_percent, 1)}%` : 'N/A'}</span>
                <span className="opacity-70">{bn ? 'মোট খরচ' : 'Total Cost'}:</span>
                <span className="font-semibold text-right">{bdtFmt(combinedAgg.total_fuel_cost)}</span>
              </div>
            </div>
          </div>

          {periodFiltered.length === 0 ? (
            <div className="sums-glass rounded-2xl p-8 text-center space-y-2">
              <p className="font-semibold">{bn ? 'নির্বাচিত সময়ে কোনো মাসিক রিপোর্ট নেই' : 'No monthly reports found for this period'}</p>
              <p className="text-xs opacity-70">
                {bn ? 'মাসিক ডেটা এন্ট্রি ট্যাব থেকে প্রথম রিপোর্ট যোগ করুন অথবা Excel/CSV ইমপোর্ট করুন।' : 'Use Monthly Entry to add your first report or import an Excel/CSV sheet.'}
              </p>
              {canWrite && (
                <button
                  type="button"
                  onClick={() => setTab('entry')}
                  className="mt-2 px-4 py-2 rounded-xl text-xs font-semibold bg-[#00994d] text-white hover:bg-[#007d3e] cursor-pointer"
                >
                  {bn ? '+ প্রথম রিপোর্ট লিখুন' : '+ Add First Monthly Report'}
                </button>
              )}
            </div>
          ) : (
            /* 10 Interactive Charts */
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <ChartCard title={bn ? '১. মাসিক জ্বালানি খরচের ধারা (L)' : '1. Monthly Fuel Consumption Trend (L)'}>
                <LineChart data={monthlySeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#91b7ae40" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Line type="monotone" dataKey="fuel" name="Fuel (L)" stroke="#00994d" strokeWidth={2.5} />
                </LineChart>
              </ChartCard>

              <ChartCard title={bn ? '২. মাসিক রানিং ঘণ্টা (h)' : '2. Monthly Running Hours (h)'}>
                <BarChart data={monthlySeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#91b7ae40" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="hours" name="Hours (h)" fill="#0284c7" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ChartCard>

              <ChartCard title={bn ? '৩. জ্বালানি হার (L/h)' : '3. Fuel Consumption Rate (L/h)'}>
                <LineChart data={monthlySeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#91b7ae40" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Line type="monotone" dataKey="lph" name="L/h" stroke="#d97706" strokeWidth={2.5} connectNulls />
                </LineChart>
              </ChartCard>

              <ChartCard title={bn ? '৪. SFC (L/kWh)' : '4. Specific Fuel Consumption (L/kWh)'}>
                <LineChart data={monthlySeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#91b7ae40" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Line type="monotone" dataKey="sfc" name="L/kWh" stroke="#dc2626" strokeWidth={2.5} connectNulls />
                </LineChart>
              </ChartCard>

              <ChartCard title={bn ? '৫. উৎপাদিত বিদ্যুৎ (kWh)' : '5. Generated Energy (kWh)'}>
                <BarChart data={monthlySeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#91b7ae40" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="kwh" name="Energy (kWh)" fill="#059669" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ChartCard>

              <ChartCard title={bn ? '৬. মাসিক জ্বালানি খরচ (BDT)' : '6. Monthly Fuel Cost (BDT)'}>
                <BarChart data={monthlySeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#91b7ae40" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="cost" name="Cost (BDT)" fill="#05402e" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ChartCard>

              <ChartCard title={bn ? '৭. গড় লোড পার্সেন্টেজ (%)' : '7. Average Load Percentage (%)'}>
                <LineChart data={monthlySeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#91b7ae40" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} domain={[0, 'auto']} />
                  <Tooltip />
                  <Line type="monotone" dataKey="loadPct" name="Load %" stroke="#7c3aed" strokeWidth={2.5} connectNulls />
                </LineChart>
              </ChartCard>

              <ChartCard title={bn ? '৮. জেনারেটর অনুযায়ী জ্বালানি তুলনা (L)' : '8. Generator Fuel Comparison (L)'}>
                <BarChart data={genCompareData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#91b7ae40" />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="fuel" name="Fuel (L)" fill="#00994d" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ChartCard>

              <ChartCard title={bn ? '৯. জেনারেটর দক্ষতা তুলনা (kWh/L)' : '9. Generator Efficiency Comparison (kWh/L)'}>
                <BarChart data={genCompareData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#91b7ae40" />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="eff" name="kWh/L" fill="#0284c7" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="sfc" name="SFC (L/kWh)" fill="#d97706" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ChartCard>

              <ChartCard title={bn ? '১০. বার্ষিক জ্বালানি খরচ তুলনা (BDT)' : '10. Yearly Fuel Cost Comparison (BDT)'}>
                <BarChart data={yearlyCostCompare}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#91b7ae40" />
                  <XAxis dataKey="year" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="cost" name="Cost (BDT)" fill="#05402e" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="fuel" name="Fuel (L)" fill="#8dc63f" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ChartCard>
            </div>
          )}
        </div>
      )}

      {/* ────────────────── TAB 2: MONTHLY ENTRY ────────────────── */}
      {tab === 'entry' && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          <div className="xl:col-span-2 sums-glass rounded-2xl p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#00994d]/15 pb-2">
              <div>
                <h2 className="text-base font-semibold">
                  {editingId
                    ? bn ? 'মাসিক রিপোর্ট সম্পাদনা' : 'Edit Monthly Report'
                    : bn ? 'নতুন মাসিক জেনারেটর এন্ট্রি' : 'New Monthly Generator Entry'}
                </h2>
                <p className="text-xs opacity-70">
                  {draftSavedAt && !editingId
                    ? bn ? `অফলাইন ড্রাফট সংরক্ষিত: ${draftSavedAt}` : `Offline draft saved at ${draftSavedAt}`
                    : bn ? 'প্রতি জেনারেটরের জন্য মাসে একবার রিপোর্ট দিন।' : 'Submit one consolidated report per generator per month.'}
                </p>
              </div>
              {editingId && (
                <button
                  type="button"
                  onClick={() => { setEditingId(null); setForm(emptyForm(form.generator_id)); }}
                  className="text-xs px-3 py-1.5 rounded-lg border border-[#00994d]/30 cursor-pointer"
                >
                  {bn ? 'বাতিল করুন' : 'Cancel Edit'}
                </button>
              )}
            </div>

            {!canWrite && (
              <div className="px-3 py-2 rounded-lg text-xs font-medium bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30">
                {bn ? 'আপনার ভূমিকা Viewer — আপনি শুধু রিপোর্ট দেখতে পারবেন।' : 'Your role is Viewer — read-only mode.'}
              </div>
            )}

            {/* Section A: Basic Information */}
            <section className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[#007d3e] dark:text-[#8dc63f]">
                {bn ? 'ক. প্রাথমিক তথ্য' : 'A. Basic Information'}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <label className="text-xs font-medium flex flex-col gap-1">
                  <span>{bn ? 'মাস' : 'Reporting Month'}</span>
                  <select
                    value={form.report_month}
                    onChange={(e) => setForm((p) => ({ ...p, report_month: Number(e.target.value) }))}
                    className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs"
                  >
                    {MONTH_NAMES_EN.map((m, idx) => (
                      <option key={m} value={idx + 1}>{bn ? MONTH_NAMES_BN[idx] : m}</option>
                    ))}
                  </select>
                </label>
                <label className="text-xs font-medium flex flex-col gap-1">
                  <span>{bn ? 'বছর' : 'Reporting Year'}</span>
                  <input
                    type="number"
                    min={2000}
                    max={2100}
                    value={form.report_year}
                    onChange={(e) => setForm((p) => ({ ...p, report_year: Number(e.target.value) || CURRENT_YEAR }))}
                    className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs tabular-nums"
                  />
                </label>
                <label className="text-xs font-medium flex flex-col gap-1">
                  <span>{bn ? 'জেনারেটর' : 'Generator'}</span>
                  <select
                    value={form.generator_id}
                    onChange={(e) => handleGeneratorSelect(e.target.value)}
                    disabled={Boolean(editingId)}
                    className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs disabled:opacity-60"
                  >
                    {GENERATOR_PRESETS.map((g) => (
                      <option key={g.id} value={g.id}>{bn ? g.labelBn : g.name}</option>
                    ))}
                  </select>
                </label>
                <label className="text-xs font-medium flex flex-col gap-1">
                  <span>{bn ? 'ক্ষমতা (kVA)' : 'Capacity (kVA)'}</span>
                  <input
                    type="number"
                    min={1}
                    value={form.capacity_kva}
                    onChange={(e) => setForm((p) => ({ ...p, capacity_kva: Number(e.target.value) || 0 }))}
                    className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs tabular-nums"
                  />
                </label>
                <label className="text-xs font-medium flex flex-col gap-1">
                  <span>{bn ? 'রেটেড পাওয়ার ফ্যাক্টর (PF)' : 'Rated Power Factor (PF)'}</span>
                  <input
                    type="number"
                    step="0.01"
                    min={0.1}
                    max={1}
                    value={form.rated_pf}
                    onChange={(e) => setForm((p) => ({ ...p, rated_pf: Number(e.target.value) || 0.8 }))}
                    className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs tabular-nums"
                  />
                </label>
                <label className="text-xs font-medium flex flex-col gap-1">
                  <span>{bn ? 'জ্বালানির ধরন' : 'Fuel Type'}</span>
                  <input
                    type="text"
                    value={form.fuel_type}
                    onChange={(e) => setForm((p) => ({ ...p, fuel_type: e.target.value }))}
                    className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs"
                  />
                </label>
              </div>
            </section>

            {/* Section B: Fuel Information */}
            <section className="space-y-2 pt-2 border-t border-[#00994d]/15">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#007d3e] dark:text-[#8dc63f]">
                  {bn ? 'খ. জ্বালানির তথ্য (লিটার ও BDT)' : 'B. Fuel Information (Litres & BDT)'}
                </h3>
                <button
                  type="button"
                  onClick={addPurchaseRow}
                  className="text-xs px-2.5 py-1 rounded-lg border border-[#00994d]/40 hover:bg-[#00994d]/10 cursor-pointer flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {bn ? 'একাধিক ক্রয় যোগ করুন' : 'Add Purchase Lot'}
                </button>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
                <label className="text-xs font-medium flex flex-col gap-1">
                  <span>{bn ? 'শুরুর তেল (L)' : 'Opening Fuel (L)'}</span>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={form.opening_fuel}
                    onChange={(e) => setForm((p) => ({ ...p, opening_fuel: Math.max(0, Number(e.target.value) || 0) }))}
                    className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs tabular-nums"
                  />
                </label>
                <label className="text-xs font-medium flex flex-col gap-1">
                  <span>{bn ? 'ক্রয়কৃত তেল (L)' : 'Fuel Purchased (L)'}</span>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    disabled={purchaseStats.totalQty > 0}
                    value={purchaseStats.totalQty > 0 ? Number(purchaseStats.totalQty.toFixed(2)) : form.fuel_purchased}
                    onChange={(e) => setForm((p) => ({ ...p, fuel_purchased: Math.max(0, Number(e.target.value) || 0) }))}
                    className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs tabular-nums disabled:opacity-65"
                  />
                </label>
                <label className="text-xs font-medium flex flex-col gap-1">
                  <span>{bn ? 'শেষের তেল (L)' : 'Closing Fuel (L)'}</span>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={form.closing_fuel}
                    onChange={(e) => setForm((p) => ({ ...p, closing_fuel: Math.max(0, Number(e.target.value) || 0) }))}
                    className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs tabular-nums"
                  />
                </label>
                <label className="text-xs font-medium flex flex-col gap-1">
                  <span>{bn ? 'ট্রান্সফার ইন (ঐচ্ছিক)' : 'Transfer In (Optional L)'}</span>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={numInput(form.transfer_in)}
                    onChange={(e) => setForm((p) => ({ ...p, transfer_in: parseOptNum(e.target.value) }))}
                    className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs tabular-nums"
                  />
                </label>
                <label className="text-xs font-medium flex flex-col gap-1">
                  <span>{bn ? 'ট্রান্সফার আউট (ঐচ্ছিক)' : 'Transfer Out (Optional L)'}</span>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={numInput(form.transfer_out)}
                    onChange={(e) => setForm((p) => ({ ...p, transfer_out: parseOptNum(e.target.value) }))}
                    className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs tabular-nums"
                  />
                </label>
                <label className="text-xs font-medium flex flex-col gap-1">
                  <span>{bn ? 'ডিজেল মূল্য (BDT/L)' : 'Diesel Price (BDT/L)'}</span>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    disabled={purchaseStats.totalQty > 0}
                    value={purchaseStats.totalQty > 0 && purchaseStats.weightedPrice !== null ? Number(purchaseStats.weightedPrice.toFixed(2)) : numInput(form.diesel_price)}
                    onChange={(e) => setForm((p) => ({ ...p, diesel_price: parseOptNum(e.target.value) }))}
                    className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs tabular-nums disabled:opacity-65"
                  />
                </label>
              </div>

              {form.purchases.length > 0 && (
                <div className="rounded-xl border border-[#00994d]/25 p-2.5 space-y-2 bg-[#00994d]/5">
                  <p className="text-[11px] font-medium">
                    {bn
                      ? `একাধিক ক্রয় এন্ট্রি — ওয়েটেড গড় মূল্য: ${bdtFmt(purchaseStats.weightedPrice)}/L (${nFmt(purchaseStats.totalQty)} L)`
                      : `Multiple Purchase Lots — Weighted Avg: ${bdtFmt(purchaseStats.weightedPrice)}/L (${nFmt(purchaseStats.totalQty)} L)`}
                  </p>
                  {form.purchases.map((lot, idx) => (
                    <div key={idx} className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-center">
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        placeholder="Qty (L)"
                        value={lot.qty || ''}
                        onChange={(e) => updatePurchaseRow(idx, { qty: Math.max(0, Number(e.target.value) || 0) })}
                        className="px-2 py-1.5 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs tabular-nums"
                      />
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        placeholder="Price/L"
                        value={lot.unit_price || ''}
                        onChange={(e) => updatePurchaseRow(idx, { unit_price: Math.max(0, Number(e.target.value) || 0) })}
                        className="px-2 py-1.5 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs tabular-nums"
                      />
                      <input
                        type="text"
                        placeholder={bn ? 'সরবরাহকারী' : 'Supplier'}
                        value={lot.supplier || ''}
                        onChange={(e) => updatePurchaseRow(idx, { supplier: e.target.value })}
                        className="px-2 py-1.5 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs"
                      />
                      <input
                        type="date"
                        value={lot.date || ''}
                        onChange={(e) => updatePurchaseRow(idx, { date: e.target.value })}
                        className="px-2 py-1.5 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => removePurchaseRow(idx)}
                        className="px-2 py-1.5 rounded-lg text-xs text-red-700 dark:text-red-400 hover:bg-red-500/10 flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Section C: Operating Information */}
            <section className="space-y-2 pt-2 border-t border-[#00994d]/15">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[#007d3e] dark:text-[#8dc63f]">
                {bn ? 'গ. অপারেটিং তথ্য (মিটার অথবা ম্যানুয়াল — ডাবল কাউন্ট হবে না)' : 'C. Operating Information (Meter OR Manual)'}
              </h3>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
                <label className="text-xs font-medium flex flex-col gap-1">
                  <span>{bn ? 'শুরুর আওয়ার মিটার' : 'Opening Hour Meter'}</span>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={numInput(form.hour_opening)}
                    onChange={(e) => setForm((p) => ({ ...p, hour_opening: parseOptNum(e.target.value) }))}
                    className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs tabular-nums"
                  />
                </label>
                <label className="text-xs font-medium flex flex-col gap-1">
                  <span>{bn ? 'শেষের আওয়ার মিটার' : 'Closing Hour Meter'}</span>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={numInput(form.hour_closing)}
                    onChange={(e) => setForm((p) => ({ ...p, hour_closing: parseOptNum(e.target.value) }))}
                    className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs tabular-nums"
                  />
                </label>
                <label className="text-xs font-medium flex items-center gap-2 pt-5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.meter_reset}
                    onChange={(e) => setForm((p) => ({ ...p, meter_reset: e.target.checked }))}
                  />
                  <span>{bn ? 'মিটার পরিবর্তন/রিসেট হয়েছে' : 'Meter Reset / Replaced'}</span>
                </label>
                <label className="text-xs font-medium flex flex-col gap-1">
                  <span>{bn ? 'ম্যানুয়াল ঘণ্টা (ঐচ্ছিক)' : 'Manual Hours (Optional)'}</span>
                  <input
                    type="number"
                    min={0}
                    max={744}
                    value={numInput(form.manual_hours)}
                    onChange={(e) => setForm((p) => ({ ...p, manual_hours: parseOptNum(e.target.value) }))}
                    className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs tabular-nums"
                  />
                </label>
                <label className="text-xs font-medium flex flex-col gap-1">
                  <span>{bn ? 'ম্যানুয়াল মিনিট (0–59)' : 'Manual Minutes (0–59)'}</span>
                  <input
                    type="number"
                    min={0}
                    max={59}
                    value={numInput(form.manual_minutes)}
                    onChange={(e) => setForm((p) => ({ ...p, manual_minutes: parseOptNum(e.target.value) }))}
                    className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs tabular-nums"
                  />
                </label>
                <label className="text-xs font-medium flex flex-col gap-1">
                  <span>{bn ? 'মোট স্টার্ট / টেস্টিং ঘণ্টা' : 'Total Starts (Optional)'}</span>
                  <input
                    type="number"
                    min={0}
                    value={numInput(form.total_starts)}
                    onChange={(e) => setForm((p) => ({ ...p, total_starts: parseOptNum(e.target.value) }))}
                    className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs tabular-nums"
                  />
                </label>
              </div>
            </section>

            {/* Section D: Electrical Information */}
            <section className="space-y-2 pt-2 border-t border-[#00994d]/15">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[#007d3e] dark:text-[#8dc63f]">
                {bn ? 'ঘ. বৈদ্যুতিক তথ্য (kWh মিটার বা ম্যানুয়াল kWh)' : 'D. Electrical Information (kWh Meter or Manual)'}
              </h3>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
                <label className="text-xs font-medium flex flex-col gap-1">
                  <span>{bn ? 'শুরুর kWh মিটার' : 'Opening kWh Meter'}</span>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={numInput(form.kwh_opening)}
                    onChange={(e) => setForm((p) => ({ ...p, kwh_opening: parseOptNum(e.target.value) }))}
                    className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs tabular-nums"
                  />
                </label>
                <label className="text-xs font-medium flex flex-col gap-1">
                  <span>{bn ? 'শেষের kWh মিটার' : 'Closing kWh Meter'}</span>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={numInput(form.kwh_closing)}
                    onChange={(e) => setForm((p) => ({ ...p, kwh_closing: parseOptNum(e.target.value) }))}
                    className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs tabular-nums"
                  />
                </label>
                <label className="text-xs font-medium flex flex-col gap-1">
                  <span>{bn ? 'মাল্টিপ্লায়ার' : 'CT/PT Multiplier'}</span>
                  <input
                    type="number"
                    step="0.01"
                    min={0.01}
                    value={numInput(form.kwh_multiplier, '1')}
                    onChange={(e) => setForm((p) => ({ ...p, kwh_multiplier: parseOptNum(e.target.value) ?? 1 }))}
                    className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs tabular-nums"
                  />
                </label>
                <label className="text-xs font-medium flex flex-col gap-1">
                  <span>{bn ? 'ম্যানুয়াল kWh (ঐচ্ছিক)' : 'Manual kWh (If No Meter)'}</span>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={numInput(form.manual_kwh)}
                    onChange={(e) => setForm((p) => ({ ...p, manual_kwh: parseOptNum(e.target.value) }))}
                    className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs tabular-nums"
                  />
                </label>
                <label className="text-xs font-medium flex flex-col gap-1">
                  <span>{bn ? 'গড় বাস্তব PF (ঐচ্ছিক)' : 'Actual Avg PF (Optional)'}</span>
                  <input
                    type="number"
                    step="0.01"
                    min={0.1}
                    max={1}
                    value={numInput(form.actual_avg_pf)}
                    onChange={(e) => setForm((p) => ({ ...p, actual_avg_pf: parseOptNum(e.target.value) }))}
                    className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs tabular-nums"
                  />
                </label>
                <label className="text-xs font-medium flex flex-col gap-1">
                  <span>{bn ? 'টেস্টিং ঘণ্টা (ঐচ্ছিক)' : 'Testing Hours (Optional)'}</span>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={numInput(form.testing_hours)}
                    onChange={(e) => setForm((p) => ({ ...p, testing_hours: parseOptNum(e.target.value) }))}
                    className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs tabular-nums"
                  />
                </label>
              </div>
              <label className="text-xs font-medium flex flex-col gap-1">
                <span>{bn ? 'মন্তব্য (Remarks)' : 'Remarks'}</span>
                <textarea
                  rows={2}
                  maxLength={600}
                  value={form.remarks || ''}
                  onChange={(e) => setForm((p) => ({ ...p, remarks: e.target.value }))}
                  placeholder={bn ? 'রক্ষণাবেক্ষণ বা লোড সংক্রান্ত নোট...' : 'Optional operational or maintenance notes...'}
                  className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs"
                />
              </label>
            </section>

            {/* Duplicate warning */}
            {duplicatePromptId && (
              <div className="p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span>
                  {bn
                    ? `ইতিমধ্যে রিপোর্ট রয়েছে (${duplicatePromptId})। আপনি কি নতুন তথ্য দিয়ে আপডেট করতে চান?`
                    : `Report already exists (${duplicatePromptId}). Overwrite with new values?`}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSubmit(true)}
                    className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-semibold cursor-pointer"
                  >
                    {bn ? 'ওভাররাইট করুন' : 'Overwrite'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDuplicatePromptId(null)}
                    className="px-3 py-1.5 rounded-lg border border-amber-600/40 cursor-pointer"
                  >
                    {bn ? 'না' : 'Cancel'}
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-2">
              <button
                type="button"
                disabled={saving || !canWrite}
                onClick={() => void handleSubmit(false)}
                className="px-5 py-2.5 rounded-xl bg-[#00994d] hover:bg-[#007d3e] text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
              >
                {saving
                  ? bn ? 'সংরক্ষণ হচ্ছে...' : 'Saving...'
                  : editingId
                    ? bn ? 'রিপোর্ট আপডেট করুন' : 'Update Monthly Report'
                    : bn ? 'মাসিক রিপোর্ট সংরক্ষণ করুন' : 'Save Monthly Report'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingId(null);
                  setDuplicatePromptId(null);
                  setForm(emptyForm(form.generator_id));
                }}
                className="px-4 py-2.5 rounded-xl border border-[#00994d]/30 text-sm cursor-pointer"
              >
                {bn ? 'ফর্ম রিসেট' : 'Reset Form'}
              </button>
            </div>
          </div>

          {/* Live Calculated Preview Panel */}
          <div className="sums-glass rounded-2xl p-4 space-y-3 h-fit xl:sticky xl:top-20">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">{bn ? 'লাইভ অটো ক্যালকুলেশন' : 'Live Auto Calculation'}</h3>
              <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${statusBadgeClass(liveAlert.status)}`}>
                {liveAlert.status}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
              {[
                [bn ? 'রানিং ঘণ্টা' : 'Running Hours', liveMetrics.running_hours !== null ? `${nFmt(liveMetrics.running_hours)} h` : 'N/A'],
                [bn ? 'ব্যবহৃত তেল' : 'Fuel Consumed', liveMetrics.fuel_consumed !== null ? `${nFmt(liveMetrics.fuel_consumed)} L` : 'N/A'],
                ['L/h', liveMetrics.litres_per_hour !== null ? `${nFmt(liveMetrics.litres_per_hour)} L/h` : 'N/A'],
                ['kWh', liveMetrics.generated_kwh !== null ? `${nFmt(liveMetrics.generated_kwh)} kWh` : 'N/A'],
                ['SFC (L/kWh)', liveMetrics.sfc_l_per_kwh !== null ? `${nFmt(liveMetrics.sfc_l_per_kwh, 3)}` : 'N/A'],
                ['SFC (mL/kWh)', liveMetrics.sfc_ml_per_kwh !== null ? `${nFmt(liveMetrics.sfc_ml_per_kwh, 0)}` : 'N/A'],
                [bn ? 'দক্ষতা (kWh/L)' : 'Efficiency (kWh/L)', liveMetrics.kwh_per_litre !== null ? `${nFmt(liveMetrics.kwh_per_litre)}` : 'N/A'],
                [bn ? 'গড় লোড (kW)' : 'Avg Load (kW)', liveMetrics.avg_load_kw !== null ? `${nFmt(liveMetrics.avg_load_kw)} kW` : 'N/A'],
                [bn ? 'লোড (%)' : 'Load %', liveMetrics.load_percent !== null ? `${nFmt(liveMetrics.load_percent)}%` : 'N/A'],
                [bn ? 'মোট খরচ (BDT)' : 'Total Fuel Cost', bdtFmt(liveMetrics.total_fuel_cost)],
                [bn ? 'খরচ/ঘণ্টা' : 'Cost / Hour', bdtFmt(liveMetrics.cost_per_hour)],
                [bn ? 'খরচ/kWh' : 'Cost / kWh', bdtFmt(liveMetrics.cost_per_kwh)],
              ].map(([k, v]) => (
                <div key={k} className="p-2 rounded-lg bg-[#00994d]/5 border border-[#00994d]/15">
                  <p className="text-[10px] opacity-70">{k}</p>
                  <p className="font-semibold mt-0.5">{v}</p>
                </div>
              ))}
            </div>

            {(bn ? liveAlert.reasonsBn : liveAlert.reasons).length > 0 && (
              <div className="space-y-1 text-xs pt-2 border-t border-[#00994d]/15">
                {(bn ? liveAlert.reasonsBn : liveAlert.reasons).map((msg, i) => (
                  <p key={i} className="opacity-85">• {msg}</p>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ────────────────── TAB 3: REPORTS TABLE (20 COLUMNS) ────────────────── */}
      {tab === 'reports' && (
        <div className="sums-glass rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2 no-print">
            <input
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder={bn ? 'খুঁজুন (জেনারেটর, মাস, বছর, মন্তব্য)...' : 'Search generator, month, year, remarks...'}
              className="px-3 py-1.5 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs min-w-[220px] flex-1"
            />
            <select
              value={statusFilter}
              onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
              className="px-2.5 py-1.5 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs"
            >
              <option value="all">{bn ? 'সব স্ট্যাটাস' : 'All Statuses'}</option>
              <option value="Normal">Normal</option>
              <option value="Warning">Warning</option>
              <option value="High Consumption">High Consumption</option>
              <option value="Data Review Required">Data Review Required</option>
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse tabular-nums">
              <thead>
                <tr className="bg-[#05402e] text-white text-left whitespace-nowrap">
                  <th className="p-2">SL</th>
                  <th className="p-2 cursor-pointer" onClick={() => handleSort('period')}>Month / Year</th>
                  <th className="p-2 cursor-pointer" onClick={() => handleSort('generator')}>Generator</th>
                  <th className="p-2">kVA</th>
                  <th className="p-2 cursor-pointer" onClick={() => handleSort('hours')}>Run Hrs</th>
                  <th className="p-2">Open (L)</th>
                  <th className="p-2">Added (L)</th>
                  <th className="p-2">Close (L)</th>
                  <th className="p-2 cursor-pointer" onClick={() => handleSort('fuel')}>Used (L)</th>
                  <th className="p-2 cursor-pointer" onClick={() => handleSort('lph')}>L/h</th>
                  <th className="p-2 cursor-pointer" onClick={() => handleSort('kwh')}>kWh</th>
                  <th className="p-2 cursor-pointer" onClick={() => handleSort('sfc')}>SFC</th>
                  <th className="p-2">kWh/L</th>
                  <th className="p-2">Avg kW</th>
                  <th className="p-2">Load %</th>
                  <th className="p-2">Price/L</th>
                  <th className="p-2 cursor-pointer" onClick={() => handleSort('cost')}>Total Cost</th>
                  <th className="p-2">BDT/kWh</th>
                  <th className="p-2">Status</th>
                  <th className="p-2">Remarks</th>
                  <th className="p-2 no-print">Actions</th>
                </tr>
              </thead>
              <tbody>
                {pagedRows.length === 0 ? (
                  <tr>
                    <td colSpan={21} className="p-6 text-center opacity-70">
                      {bn ? 'কোনো রেকর্ড পাওয়া যায়নি।' : 'No matching reports found.'}
                    </td>
                  </tr>
                ) : (
                  pagedRows.map(({ r, m, alert, delta }, idx) => (
                    <tr key={r.id} className="border-b border-[#00994d]/15 hover:bg-[#00994d]/5 whitespace-nowrap">
                      <td className="p-2">{(page - 1) * PAGE_SIZE + idx + 1}</td>
                      <td className="p-2 font-medium">{MONTH_SHORT_EN[r.report_month - 1]} {r.report_year}</td>
                      <td className="p-2">{r.generator_name}</td>
                      <td className="p-2">{r.capacity_kva}</td>
                      <td className="p-2">{nFmt(m.running_hours)}</td>
                      <td className="p-2">{nFmt(r.opening_fuel)}</td>
                      <td className="p-2">{nFmt(m.fuel_added)}</td>
                      <td className="p-2">{nFmt(r.closing_fuel)}</td>
                      <td className="p-2 font-semibold">
                        {nFmt(m.fuel_consumed)}
                        {delta.fuelDeltaPct !== null && (
                          <span className={`block text-[10px] ${delta.fuelDeltaPct > 0 ? 'text-red-600' : 'text-emerald-600'}`}>
                            {delta.fuelDeltaPct > 0 ? '+' : ''}{delta.fuelDeltaPct.toFixed(1)}% MoM
                          </span>
                        )}
                      </td>
                      <td className="p-2">{nFmt(m.litres_per_hour)}</td>
                      <td className="p-2">{nFmt(m.generated_kwh)}</td>
                      <td className="p-2">{nFmt(m.sfc_l_per_kwh, 3)}</td>
                      <td className="p-2">{nFmt(m.kwh_per_litre)}</td>
                      <td className="p-2">{nFmt(m.avg_load_kw)}</td>
                      <td className="p-2">{m.load_percent !== null ? `${nFmt(m.load_percent, 1)}%` : 'N/A'}</td>
                      <td className="p-2">{nFmt(m.effective_diesel_price)}</td>
                      <td className="p-2 font-semibold">{nFmt(m.total_fuel_cost)}</td>
                      <td className="p-2">{nFmt(m.cost_per_kwh)}</td>
                      <td className="p-2">
                        <span className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${statusBadgeClass(alert.status)}`}>
                          {alert.status}
                        </span>
                      </td>
                      <td className="p-2 max-w-[160px] truncate" title={r.remarks || ''}>{r.remarks || '—'}</td>
                      <td className="p-2 no-print">
                        <div className="flex gap-1.5">
                          {canWrite && (
                            <button
                              type="button"
                              onClick={() => handleEdit(r)}
                              className="px-2 py-1 rounded border border-[#00994d]/40 hover:bg-[#00994d]/10 cursor-pointer"
                            >
                              {bn ? 'এডিট' : 'Edit'}
                            </button>
                          )}
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(r)}
                              className="px-2 py-1 rounded border border-red-500/40 text-red-700 dark:text-red-400 hover:bg-red-500/10 cursor-pointer"
                            >
                              {bn ? 'মুছুন' : 'Del'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between text-xs pt-1 no-print">
            <span>
              {bn ? `মোট ${tableRows.length}টি রেকর্ড` : `${tableRows.length} total records`}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1 rounded border border-[#00994d]/30 disabled:opacity-40 cursor-pointer"
              >
                {bn ? 'আগের' : 'Prev'}
              </button>
              <span className="tabular-nums">{page} / {totalPages}</span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-2.5 py-1 rounded border border-[#00994d]/30 disabled:opacity-40 cursor-pointer"
              >
                {bn ? 'পরের' : 'Next'}
              </button>
            </div>
          </div>

          {deleteTarget && (
            <div className="p-3 rounded-xl border border-red-500/40 bg-red-500/10 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span>
                {bn
                  ? `নিশ্চিতভাবে মুছে ফেলবেন? ${deleteTarget.generator_name} (${MONTH_SHORT_EN[deleteTarget.report_month - 1]} ${deleteTarget.report_year})`
                  : `Permanently delete ${deleteTarget.generator_name} (${MONTH_SHORT_EN[deleteTarget.report_month - 1]} ${deleteTarget.report_year})?`}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleDeleteConfirm()}
                  className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-semibold cursor-pointer"
                >
                  {bn ? 'হ্যাঁ, মুছুন' : 'Confirm Delete'}
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                  className="px-3 py-1.5 rounded-lg border border-red-500/40 cursor-pointer"
                >
                  {bn ? 'বাতিল' : 'Cancel'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ────────────────── TAB 4: ALERTS & THRESHOLDS ────────────────── */}
      {tab === 'alerts' && (
        <div className="space-y-4">
          <div className="sums-glass rounded-2xl p-4 space-y-2.5">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-600" />
              {bn ? 'সক্রিয় অ্যালার্ট ও ডেটা যাচাই তালিকা' : 'Active Performance Alerts & Data Warnings'}
            </h2>
            {alertRows.length === 0 ? (
              <p className="text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                {bn ? 'সব জেনারেটরের রিপোর্ট স্বাভাবিক সীমার মধ্যে রয়েছে।' : 'All monthly reports are within configured limits.'}
              </p>
            ) : (
              <div className="space-y-2">
                {alertRows.map(({ r, alert }) => (
                  <div key={r.id} className="p-3 rounded-xl border border-[#00994d]/20 bg-white/60 dark:bg-[#062a23]/60 flex flex-wrap items-start justify-between gap-2 text-xs">
                    <div>
                      <p className="font-semibold">
                        {r.generator_name} — {monthLabel(r.report_year, r.report_month, bn)}
                      </p>
                      <ul className="list-disc pl-4 mt-1 space-y-0.5 opacity-85">
                        {(bn ? alert.reasonsBn : alert.reasons).map((msg, i) => (
                          <li key={i}>{msg}</li>
                        ))}
                      </ul>
                    </div>
                    <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${statusBadgeClass(alert.status)}`}>
                      {alert.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {missingReports.length > 0 && (
            <div className="sums-glass rounded-2xl p-4 space-y-2">
              <h3 className="text-sm font-semibold">
                {bn ? `${filterYear} সালের বকেয়া মাসিক রিপোর্ট (${missingReports.length}টি)` : `Missing Monthly Reports for ${filterYear} (${missingReports.length})`}
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {missingReports.slice(0, 18).map((m, i) => (
                  <span key={i} className="px-2 py-1 rounded-md border border-amber-500/35 bg-amber-500/10 text-[11px]">
                    {m.generator.split('(')[0].trim()} · {MONTH_SHORT_EN[m.month - 1]}
                  </span>
                ))}
                {missingReports.length > 18 && (
                  <span className="text-[11px] opacity-70 self-center">+{missingReports.length - 18} more</span>
                )}
              </div>
            </div>
          )}

          {/* Admin Threshold Settings */}
          <div className="sums-glass rounded-2xl p-4 space-y-3">
            <div>
              <h3 className="text-sm font-semibold">{bn ? 'জেনারেটর অনুযায়ী অ্যালার্ট সীমা (অ্যাডমিন)' : 'Per-Generator Alert Thresholds (Admin)'}</h3>
              <p className="text-xs opacity-70">
                {bn ? 'এই সীমা অতিক্রম করলে সিস্টেম স্বয়ংক্রিয়ভাবে Warning বা High Consumption দেখাবে।' : 'Exceeding these values triggers Warning or High Consumption status automatically.'}
              </p>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
              {GENERATOR_PRESETS.map((preset) => {
                const th = threshDrafts[preset.id] ?? DEFAULT_THRESHOLDS[preset.id];
                return (
                  <div key={preset.id} className="p-3 rounded-xl border border-[#00994d]/25 space-y-2 text-xs">
                    <p className="font-semibold">{bn ? preset.labelBn : preset.name}</p>
                    {(
                      [
                        ['max_lph', 'Max L/h'],
                        ['min_lph', 'Min L/h'],
                        ['max_sfc', 'Max SFC (L/kWh)'],
                        ['min_kwh_per_l', 'Min kWh/L'],
                        ['max_load_pct', 'Max Load %'],
                        ['warning_ratio', 'Warning Ratio (0.1–1)'],
                      ] as const
                    ).map(([field, label]) => (
                      <label key={field} className="flex items-center justify-between gap-2">
                        <span className="opacity-80">{label}</span>
                        <input
                          type="number"
                          step="0.05"
                          disabled={!isAdmin}
                          value={th[field] ?? ''}
                          onChange={(e) => {
                            const val = parseOptNum(e.target.value);
                            setThreshDrafts((prev) => ({
                              ...prev,
                              [preset.id]: { ...th, [field]: val },
                            }));
                          }}
                          className="w-24 px-2 py-1 rounded border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] tabular-nums disabled:opacity-60"
                        />
                      </label>
                    ))}
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => void handleSaveThreshold(preset.id)}
                        className="w-full mt-1 py-1.5 rounded-lg bg-[#00994d] text-white font-semibold hover:bg-[#007d3e] cursor-pointer"
                      >
                        {bn ? 'সীমা সংরক্ষণ করুন' : 'Save Thresholds'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ────────────────── TAB 5: UNIT TEST & EXCEL/CSV IMPORT/EXPORT ────────────────── */}
      {tab === 'tools' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Excel / CSV / Google Sheets Import & Export */}
          <div className="sums-glass rounded-2xl p-4 space-y-3">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-[#00994d]" />
              {bn ? 'Excel / CSV / Google Sheets ইমপোর্ট ও এক্সপোর্ট' : 'Excel / CSV / Google Sheets Import & Export'}
            </h2>
            <p className="text-xs opacity-75">
              {bn
                ? 'টেমপ্লেট ডাউনলোড করে Google Sheets বা Microsoft Excel এ পূরণ করুন, এরপর সরাসরি আপলোড করুন।'
                : 'Download the template, fill in Google Sheets or Excel, then upload to bulk-save monthly reports.'}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => downloadTemplate('xlsx')}
                className="px-3 py-2 rounded-lg border border-[#00994d]/40 text-xs font-medium hover:bg-[#00994d]/10 cursor-pointer flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" /> XLSX Template
              </button>
              <button
                type="button"
                onClick={() => downloadTemplate('csv')}
                className="px-3 py-2 rounded-lg border border-[#00994d]/40 text-xs font-medium hover:bg-[#00994d]/10 cursor-pointer flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" /> CSV Template
              </button>
              {canWrite && (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={(e) => void handleImportFile(e)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3 py-2 rounded-lg bg-[#00994d] text-white text-xs font-semibold hover:bg-[#007d3e] cursor-pointer flex items-center gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5" /> {bn ? 'ফাইল ইমপোর্ট করুন' : 'Import XLSX / CSV'}
                  </button>
                </>
              )}
            </div>

            <div className="pt-2 border-t border-[#00994d]/15 space-y-2">
              <p className="text-xs font-semibold">{bn ? 'দ্রুত এক্সপোর্ট:' : 'Quick Exports:'}</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => exportExcel(reports, `CSE_All_Monthly_Generator_Reports.xlsx`)}
                  className="px-3 py-1.5 rounded-lg bg-[#05402e] text-white text-xs cursor-pointer"
                >
                  {bn ? 'সম্মিলিত Excel (সব)' : 'Combined Excel (All)'}
                </button>
                {GENERATOR_PRESETS.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => exportExcel(reports.filter((r) => r.generator_id === g.id), `CSE_${g.capacity_kva}kVA_Reports.xlsx`)}
                    className="px-3 py-1.5 rounded-lg border border-[#00994d]/40 text-xs hover:bg-[#00994d]/10 cursor-pointer"
                  >
                    {g.capacity_kva} kVA XLSX
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Automated Calculation Unit Test */}
          <div className="sums-glass rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <FlaskConical className="w-4 h-4 text-[#00994d]" />
                {bn ? 'অটোমেটেড ফর্মুলা ইউনিট টেস্ট' : 'Automated Calculation Unit Test'}
              </h2>
              <button
                type="button"
                onClick={() => setUnitTest(runGeneratorUnitTest())}
                className="px-3 py-1.5 rounded-lg bg-[#00994d] text-white text-xs font-semibold hover:bg-[#007d3e] cursor-pointer"
              >
                {bn ? 'টেস্ট চালান' : 'Run Unit Test'}
              </button>
            </div>
            <p className="text-xs opacity-75">
              300 kVA, PF 0.8 · Open 200L + Purchase 100L − Close 180L · Hours 1000→1010 · kWh 15000→15400 · Diesel 105 BDT/L
            </p>
            {unitTest && (
              <div className="space-y-2">
                <div className={`px-3 py-2 rounded-lg text-xs font-semibold ${unitTest.allPassed ? 'bg-emerald-600/15 text-emerald-800 dark:text-emerald-300' : 'bg-red-600/15 text-red-700'}`}>
                  {unitTest.passedCount} / {unitTest.totalCount} {bn ? 'ফর্মুলা টেস্ট সফল' : 'checks passed'}
                </div>
                <div className="max-h-72 overflow-y-auto">
                  <table className="w-full text-xs border-collapse tabular-nums">
                    <thead>
                      <tr className="border-b border-[#00994d]/25 text-left">
                        <th className="py-1.5">Metric</th>
                        <th className="py-1.5">Expected</th>
                        <th className="py-1.5">Actual</th>
                        <th className="py-1.5">Pass</th>
                      </tr>
                    </thead>
                    <tbody>
                      {unitTest.cases.map((c) => (
                        <tr key={c.metric} className="border-b border-[#00994d]/10">
                          <td className="py-1">{c.metric}</td>
                          <td className="py-1 opacity-75">{c.expected}</td>
                          <td className="py-1 font-semibold">{c.actual}</td>
                          <td className="py-1">{c.passed ? 'PASS' : 'FAIL'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function ChartCard({ title, children }: { title: string; children: React.ReactElement }) {
  return (
    <div className="sums-glass rounded-2xl p-3.5">
      <h3 className="text-xs font-semibold mb-2">{title}</h3>
      <div className="w-full h-56">
        <ResponsiveContainer width="100%" height="100%">
          {children}
        </ResponsiveContainer>
      </div>
    </div>
  );
}
