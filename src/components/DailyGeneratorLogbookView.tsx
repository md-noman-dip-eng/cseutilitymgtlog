import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
  BookOpen,
  CalendarCheck,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  History,
  Plus,
  Printer,
  RefreshCw,
  Wrench,
} from 'lucide-react';
import type { UserProfile } from '../data/sumsSchema';
import { MONTH_NAMES_BN, MONTH_NAMES_EN, MONTH_SHORT_EN } from '../lib/generatorCalculations';
import {
  DAILY_GEN_PRESETS,
  MAINTENANCE_TASKS,
  buildMonthlyCalendar,
  computeDailyHours,
  dhakaDateISO,
  dhakaTime24,
  findPreviousReading,
  fmtHours,
  formatBDDate,
  getDayName,
  makeDailyLogDocId,
  summarizeLogs,
  type DailyGeneratorLog,
  type DailyGeneratorLogInput,
  type GeneratorMaintenanceLog,
  type HourMeterHistory,
  type MaintenanceTaskType,
} from '../lib/dailyLogbookCalculations';
import {
  deleteDailyGeneratorLog,
  deleteGeneratorMaintenanceLog,
  fetchDailyGeneratorLogs,
  fetchGeneratorMaintenanceLogs,
  fetchHourMeterHistory,
  saveDailyGeneratorLog,
  saveGeneratorMaintenanceLog,
} from '../lib/sumsService';
import { getFriendlyFirestoreError } from '../lib/firebase';
import { useToast } from './ToastProvider';

type SubTab = 'dashboard' | 'logbook' | 'reports' | 'maintenance';
type ReportPeriod = 'monthly' | 'quarterly' | 'half' | 'yearly';

const parseOpt = (v: string): number | null => {
  if (v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

export function DailyGeneratorLogbookView({ bn, user }: { bn: boolean; user: UserProfile }) {
  const { notify } = useToast();
  const isAdmin = user.role === 'admin';
  const canWrite = user.role === 'admin' || user.role === 'operator';
  const todayISO = dhakaDateISO();
  const [curYear, curMonth] = todayISO.split('-').map(Number);

  const [tab, setTab] = useState<SubTab>('dashboard');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [logs, setLogs] = useState<DailyGeneratorLog[]>([]);
  const [maintLogs, setMaintLogs] = useState<GeneratorMaintenanceLog[]>([]);
  const [history, setHistory] = useState<HourMeterHistory[]>([]);

  // Logbook & Report filters
  const [selGen, setSelGen] = useState<string>('gen-400');
  const [selYear, setSelYear] = useState<number>(curYear);
  const [selMonth, setSelMonth] = useState<number>(curMonth);
  const [reportPeriod, setReportPeriod] = useState<ReportPeriod>('monthly');
  const [customFrom, setCustomFrom] = useState<string>('');
  const [customTo, setCustomTo] = useState<string>('');
  const [search, setSearch] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<DailyGeneratorLog | null>(null);

  // Daily Entry Form state
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formGen, setFormGen] = useState<string>('gen-400');
  const [formDate, setFormDate] = useState<string>(todayISO);
  const [formTime, setFormTime] = useState<string>(dhakaTime24());
  const [currMeter, setCurrMeter] = useState<string>('');
  const [meterReset, setMeterReset] = useState<boolean>(false);
  const [resetNote, setResetNote] = useState<string>('');
  const [fuelRefill, setFuelRefill] = useState<string>('');
  const [fuelRefillDate, setFuelRefillDate] = useState<string>('');
  const [dieselReceived, setDieselReceived] = useState<string>('');
  const [fuelOpenStock, setFuelOpenStock] = useState<string>('');
  const [fuelCloseStock, setFuelCloseStock] = useState<string>('');
  const [prevKwh, setPrevKwh] = useState<string>('');
  const [currKwh, setCurrKwh] = useState<string>('');
  const [remarks, setRemarks] = useState<string>('');
  const [recordedBy, setRecordedBy] = useState<string>(user.displayName || '');
  const [showOptional, setShowOptional] = useState<boolean>(false);

  // Maintenance form state
  const [mntGen, setMntGen] = useState<string>('gen-400');
  const [mntTask, setMntTask] = useState<MaintenanceTaskType>('engine_oil');
  const [mntInterval, setMntInterval] = useState<string>('250');
  const [mntDate, setMntDate] = useState<string>(todayISO);
  const [mntHours, setMntHours] = useState<string>('0');
  const [mntTech, setMntTech] = useState<string>('');
  const [mntCost, setMntCost] = useState<string>('');
  const [mntRemarks, setMntRemarks] = useState<string>('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [d, m, h] = await Promise.all([
        fetchDailyGeneratorLogs(),
        fetchGeneratorMaintenanceLogs(),
        fetchHourMeterHistory(),
      ]);
      setLogs(d);
      setMaintLogs(m);
      setHistory(h);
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

  // Previous reading auto-populated for form
  const formPrevInfo = useMemo(
    () => findPreviousReading(logs, formGen, formDate),
    [logs, formGen, formDate]
  );

  const liveCalc = useMemo(
    () =>
      computeDailyHours({
        prevReading: formPrevInfo.reading,
        currReading: parseOpt(currMeter),
        prevCumulative: formPrevInfo.cumulative,
        meterReset,
      }),
    [formPrevInfo, currMeter, meterReset]
  );

  // 3 Smart Daily Dashboard Cards
  const dashboardCards = useMemo(() => {
    const monthPrefix = `${curYear}-${String(curMonth).padStart(2, '0')}-`;
    return DAILY_GEN_PRESETS.map((preset) => {
      const genLogs = logs.filter((l) => l.generator_id === preset.id).sort((a, b) => a.log_date.localeCompare(b.log_date));
      const latestWithMeter = [...genLogs].reverse().find((l) => l.curr_hour_reading !== null) ?? null;
      const latestAny = genLogs[genLogs.length - 1] ?? null;
      const todayRec = genLogs.find((l) => l.log_date === todayISO) ?? null;
      const monthRows = genLogs.filter((l) => l.log_date.startsWith(monthPrefix));
      const monthTotal = monthRows.reduce((s, r) => s + (r.daily_running_hours ?? 0), 0);
      return {
        preset,
        latestReading: latestWithMeter?.curr_hour_reading ?? null,
        cumulativeHours: latestWithMeter?.cumulative_hours ?? latestWithMeter?.curr_hour_reading ?? null,
        todayHours: todayRec?.daily_running_hours ?? null,
        monthTotal: Math.round(monthTotal * 100) / 100,
        lastDate: latestAny?.log_date ?? null,
        status: todayRec ? ('Completed' as const) : ('Pending' as const),
      };
    });
  }, [logs, curYear, curMonth, todayISO]);

  // Monthly calendar rows & summary
  const calendarRows = useMemo(
    () => buildMonthlyCalendar(logs, selGen, selYear, selMonth, bn),
    [logs, selGen, selYear, selMonth, bn]
  );

  const filteredCalendarRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return calendarRows.filter((row) => {
      if (customFrom && row.date < customFrom) return false;
      if (customTo && row.date > customTo) return false;
      if (!q) return true;
      return (
        row.dateDisplay.includes(q) ||
        row.dayName.toLowerCase().includes(q) ||
        row.status.toLowerCase().includes(q) ||
        (row.record?.remarks || '').toLowerCase().includes(q) ||
        (row.record?.recorded_by || '').toLowerCase().includes(q)
      );
    });
  }, [calendarRows, customFrom, customTo, search]);

  const monthRecords = useMemo(
    () => calendarRows.map((c) => c.record).filter((r): r is DailyGeneratorLog => r !== null),
    [calendarRows]
  );

  const monthSummary = useMemo(
    () => summarizeLogs(monthRecords, calendarRows.length),
    [monthRecords, calendarRows.length]
  );

  const availableYears = useMemo(() => {
    const set = new Set<number>([curYear, curYear - 1]);
    logs.forEach((l) => set.add(Number(l.log_date.slice(0, 4))));
    return Array.from(set).sort((a, b) => b - a);
  }, [logs, curYear]);

  // Report charts data
  const dailyChartData = useMemo(
    () =>
      calendarRows.map((c) => ({
        day: c.date.slice(8),
        hours: c.record?.daily_running_hours ?? null,
        refill: c.record?.fuel_refill_liters ?? 0,
      })),
    [calendarRows]
  );

  const monthlyCompareSeries = useMemo(() => {
    return Array.from({ length: 12 }, (_, idx) => {
      const mStr = `${selYear}-${String(idx + 1).padStart(2, '0')}-`;
      const row: Record<string, string | number> = { month: MONTH_SHORT_EN[idx] };
      let totalFuelRefill = 0;
      for (const p of DAILY_GEN_PRESETS) {
        const subset = logs.filter((l) => l.generator_id === p.id && l.log_date.startsWith(mStr));
        const hrs = subset.reduce((s, r) => s + (r.daily_running_hours ?? 0), 0);
        row[`${p.capacity_kva} kVA`] = Number(hrs.toFixed(2));
        totalFuelRefill += subset.reduce((s, r) => s + (r.fuel_refill_liters ?? 0), 0);
      }
      row.refill = Number(totalFuelRefill.toFixed(2));
      return row;
    });
  }, [logs, selYear]);

  const periodSummary = useMemo(() => {
    const genLogs = logs.filter((l) => l.generator_id === selGen && l.log_date.startsWith(`${selYear}-`));
    if (reportPeriod === 'monthly') return summarizeLogs(monthRecords, calendarRows.length);
    if (reportPeriod === 'quarterly') {
      const q = Math.ceil(selMonth / 3);
      const qRows = genLogs.filter((l) => Math.ceil(Number(l.log_date.slice(5, 7)) / 3) === q);
      return summarizeLogs(qRows, 90);
    }
    if (reportPeriod === 'half') {
      const h = selMonth <= 6 ? 1 : 2;
      const hRows = genLogs.filter((l) => (Number(l.log_date.slice(5, 7)) <= 6 ? 1 : 2) === h);
      return summarizeLogs(hRows, 182);
    }
    return summarizeLogs(genLogs, 365);
  }, [logs, selGen, selYear, selMonth, reportPeriod, monthRecords, calendarRows.length]);

  const resetForm = (genId = formGen, date = todayISO) => {
    setEditingId(null);
    setFormGen(genId);
    setFormDate(date);
    setFormTime(dhakaTime24());
    setCurrMeter('');
    setMeterReset(false);
    setResetNote('');
    setFuelRefill('');
    setFuelRefillDate('');
    setDieselReceived('');
    setFuelOpenStock('');
    setFuelCloseStock('');
    setPrevKwh('');
    setCurrKwh('');
    setRemarks('');
    setRecordedBy(user.displayName || '');
  };

  const openQuickAdd = (genId: string, date = todayISO) => {
    resetForm(genId, date);
    setShowForm(true);
    setTab('dashboard');
  };

  const handleEdit = (rec: DailyGeneratorLog) => {
    setEditingId(rec.id);
    setFormGen(rec.generator_id);
    setFormDate(rec.log_date);
    setFormTime(rec.reading_time || dhakaTime24());
    setCurrMeter(rec.curr_hour_reading !== null ? String(rec.curr_hour_reading) : '');
    setMeterReset(Boolean(rec.meter_reset));
    setResetNote(rec.reset_note || '');
    setFuelRefill(rec.fuel_refill_liters !== null ? String(rec.fuel_refill_liters) : '');
    setFuelRefillDate(rec.fuel_refill_date || '');
    setDieselReceived(rec.diesel_received_liters !== null ? String(rec.diesel_received_liters) : '');
    setFuelOpenStock(rec.fuel_opening_stock !== null ? String(rec.fuel_opening_stock) : '');
    setFuelCloseStock(rec.fuel_closing_stock !== null ? String(rec.fuel_closing_stock) : '');
    setPrevKwh(rec.prev_kwh !== null ? String(rec.prev_kwh) : '');
    setCurrKwh(rec.curr_kwh !== null ? String(rec.curr_kwh) : '');
    setRemarks(rec.remarks || '');
    setRecordedBy(rec.recorded_by || user.displayName || '');
    setShowOptional(Boolean(rec.fuel_refill_liters || rec.diesel_received_liters || rec.fuel_opening_stock || rec.curr_kwh));
    setShowForm(true);
    setTab('dashboard');
  };

  const handleSaveDaily = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) {
      notify('warning', bn ? 'অনুমতি নেই' : 'Read-only access');
      return;
    }
    const meterVal = parseOpt(currMeter);
    const hasFuel = Boolean(parseOpt(fuelRefill) || parseOpt(dieselReceived) || parseOpt(fuelOpenStock) || parseOpt(fuelCloseStock));
    if (meterVal === null && !hasFuel) {
      notify('warning', bn ? 'আওয়ার মিটার অথবা জ্বালানির তথ্য দিন' : 'Enter hour meter reading or fuel data');
      return;
    }
    if (liveCalc.isLowerWarning) {
      notify(
        'error',
        bn ? 'মিটার রিডিং আগের চেয়ে কম!' : 'Reading lower than previous!',
        bn
          ? 'মিটার পরিবর্তন বা রিসেট হয়ে থাকলে অনুমোদিত বক্সে টিক দিন এবং কারণ লিখুন।'
          : 'Confirm Hour Meter Reset / Replacement checkbox with a reason before saving.'
      );
      return;
    }
    if (meterReset && !resetNote.trim()) {
      notify('warning', bn ? 'মিটার রিসেটের কারণ লিখুন' : 'Reason required', bn ? 'রিসেট নোট পূরণ করুন।' : 'Please enter a note for hour meter replacement/reset.');
      return;
    }

    const preset = DAILY_GEN_PRESETS.find((g) => g.id === formGen) ?? DAILY_GEN_PRESETS[2];
    const targetId = makeDailyLogDocId(formGen, formDate);
    const payload: DailyGeneratorLogInput = {
      generator_id: preset.id,
      generator_name: preset.name,
      capacity_kva: preset.capacity_kva,
      log_date: formDate,
      reading_time: formTime,
      prev_hour_reading: formPrevInfo.reading,
      curr_hour_reading: meterVal,
      daily_running_hours: liveCalc.dailyHours,
      cumulative_hours: liveCalc.cumulativeHours,
      meter_reset: meterReset,
      reset_note: resetNote.trim() || null,
      fuel_refill_liters: parseOpt(fuelRefill),
      fuel_refill_date: fuelRefillDate || (parseOpt(fuelRefill) ? formDate : null),
      diesel_received_liters: parseOpt(dieselReceived),
      fuel_opening_stock: parseOpt(fuelOpenStock),
      fuel_closing_stock: parseOpt(fuelCloseStock),
      prev_kwh: parseOpt(prevKwh),
      curr_kwh: parseOpt(currKwh),
      remarks: remarks.trim() || null,
      recorded_by: recordedBy.trim() || user.displayName,
    };

    setSaving(true);
    try {
      const res = await saveDailyGeneratorLog(user, payload, { isEdit: editingId === targetId });
      notify(
        'success',
        editingId ? (bn ? 'রেকর্ড আপডেট হয়েছে' : 'Record updated') : (bn ? 'দৈনিক লগ সংরক্ষিত হয়েছে' : 'Daily log saved'),
        `${preset.name} · ${formatBDDate(formDate)}${res.recalculatedCount > 0 ? ` (${res.recalculatedCount} chain updated)` : ''}`
      );
      setShowForm(false);
      resetForm(formGen, todayISO);
      await loadAll();
    } catch (error) {
      const msg = error instanceof Error ? error.message : '';
      if (msg.startsWith('DUPLICATE_DAILY_LOG:')) {
        notify(
          'warning',
          bn ? 'এই তারিখের এন্ট্রি ইতিমধ্যে আছে' : 'Duplicate entry blocked',
          bn ? 'পরিবর্তন করতে লগবুক টেবিল থেকে Edit বাটন ব্যবহার করুন।' : 'An entry already exists for this generator and date. Edit it from the Logbook table.'
        );
      } else {
        const fr = getFriendlyFirestoreError(error);
        notify('error', fr.title, fr.description);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || !isAdmin) return;
    try {
      await deleteDailyGeneratorLog(user, deleteTarget);
      notify('success', bn ? 'রেকর্ড মুছে ফেলা হয়েছে' : 'Record deleted', formatBDDate(deleteTarget.log_date));
      setDeleteTarget(null);
      await loadAll();
    } catch (error) {
      const fr = getFriendlyFirestoreError(error);
      notify('error', fr.title, fr.description);
    }
  };

  const handleSaveMaintenance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    const preset = DAILY_GEN_PRESETS.find((g) => g.id === mntGen) ?? DAILY_GEN_PRESETS[2];
    try {
      await saveGeneratorMaintenanceLog(user, {
        generator_id: preset.id,
        generator_name: preset.name,
        task_type: mntTask,
        interval_hours: parseOpt(mntInterval) ?? 250,
        last_service_date: mntDate,
        last_service_hours: parseOpt(mntHours) ?? 0,
        technician: mntTech.trim() || null,
        cost: parseOpt(mntCost),
        remarks: mntRemarks.trim() || null,
      });
      notify('success', bn ? 'রক্ষণাবেক্ষণ রেকর্ড সংরক্ষিত' : 'Maintenance logged', preset.name);
      setMntTech('');
      setMntCost('');
      setMntRemarks('');
      await loadAll();
    } catch (error) {
      const fr = getFriendlyFirestoreError(error);
      notify('error', fr.title, fr.description);
    }
  };

  // Exports (Excel / CSV / PDF / Print)
  const buildExportRows = () =>
    filteredCalendarRows.map((row) => ({
      Date: row.dateDisplay,
      Day: row.dayName,
      Status: row.status,
      'Morning Time': row.record?.reading_time || '—',
      'Previous Reading': row.record?.prev_hour_reading ?? '—',
      'Current Reading': row.record?.curr_hour_reading ?? '—',
      'Daily Running Hours': row.record?.daily_running_hours !== null && row.record?.daily_running_hours !== undefined ? Number(row.record.daily_running_hours.toFixed(2)) : '—',
      'Cumulative Hours': row.record?.cumulative_hours ?? '—',
      'Fuel Refill (L)': row.record?.fuel_refill_liters ?? 0,
      'Refill Date': row.record?.fuel_refill_date ? formatBDDate(row.record.fuel_refill_date) : '—',
      'Diesel Received (L)': row.record?.diesel_received_liters ?? 0,
      Remarks: row.record?.remarks || '',
      'Recorded By': row.record?.recorded_by || '',
    }));

  const exportSheet = (format: 'xlsx' | 'csv') => {
    const preset = DAILY_GEN_PRESETS.find((g) => g.id === selGen);
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(buildExportRows());
    XLSX.utils.book_append_sheet(wb, ws, 'Daily Logbook');
    const fname = `${(preset?.name || selGen).replace(/[^a-zA-Z0-9]+/g, '_')}_${MONTH_SHORT_EN[selMonth - 1]}_${selYear}.${format}`;
    XLSX.writeFile(wb, fname, format === 'csv' ? { bookType: 'csv' } : undefined);
    notify('success', bn ? 'এক্সপোর্ট সম্পন্ন' : 'Exported', fname);
  };

  const exportPdf = () => {
    const preset = DAILY_GEN_PRESETS.find((g) => g.id === selGen);
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    doc.setFontSize(14);
    doc.text(`CSE Utility Log Management — Daily Generator Logbook (${preset?.name || selGen})`, 14, 14);
    doc.setFontSize(9);
    doc.text(
      `Period: ${MONTH_NAMES_EN[selMonth - 1]} ${selYear} | Total Hours: ${monthSummary.total_running_hours.toFixed(2)} h | Completed: ${monthSummary.completed_entries} | Pending: ${monthSummary.total_pending_days}`,
      14,
      21
    );
    const headers = ['Date', 'Day', 'Time', 'Prev Hr', 'Curr Hr', 'Run Hrs', 'Cum. Hr', 'Refill(L)', 'Received(L)', 'Status', 'By'];
    const xs = [14, 38, 60, 76, 96, 116, 136, 158, 180, 204, 228];
    let y = 30;
    doc.setFontSize(8);
    headers.forEach((h, i) => doc.text(h, xs[i], y));
    y += 2;
    doc.line(14, y, 282, y);
    y += 4.5;
    for (const row of filteredCalendarRows) {
      const vals = [
        row.dateDisplay,
        row.dayName.slice(0, 9),
        row.record?.reading_time || '-',
        row.record?.prev_hour_reading !== null && row.record?.prev_hour_reading !== undefined ? String(row.record.prev_hour_reading) : '-',
        row.record?.curr_hour_reading !== null && row.record?.curr_hour_reading !== undefined ? String(row.record.curr_hour_reading) : '-',
        row.record?.daily_running_hours !== null && row.record?.daily_running_hours !== undefined ? row.record.daily_running_hours.toFixed(2) : '-',
        row.record?.cumulative_hours !== null && row.record?.cumulative_hours !== undefined ? String(row.record.cumulative_hours) : '-',
        row.record?.fuel_refill_liters ? String(row.record.fuel_refill_liters) : '0',
        row.record?.diesel_received_liters ? String(row.record.diesel_received_liters) : '0',
        row.status,
        (row.record?.recorded_by || '-').slice(0, 14),
      ];
      vals.forEach((v, i) => doc.text(v, xs[i], y));
      y += 5;
      if (y > 195) { doc.addPage(); y = 18; }
    }
    doc.save(`Daily_Logbook_${selGen}_${MONTH_SHORT_EN[selMonth - 1]}_${selYear}.pdf`);
    notify('success', bn ? 'PDF এক্সপোর্ট সম্পন্ন' : 'PDF exported');
  };

  return (
    <div className="space-y-4">
      {/* Sub-navigation */}
      <div className="sums-glass rounded-2xl p-2 flex flex-wrap items-center gap-1.5 no-print">
        {(
          [
            ['dashboard', CalendarCheck, bn ? 'স্মার্ট ডেইলি ড্যাশবোর্ড' : 'Daily Dashboard'],
            ['logbook', BookOpen, bn ? 'মাসিক লগবুক টেবিল' : 'Monthly Logbook'],
            ['reports', BarChart3, bn ? 'রিপোর্ট ও গ্রাফ' : 'Reports & Charts'],
            ['maintenance', Wrench, bn ? 'রক্ষণাবেক্ষণ ও অডিট' : 'Maintenance & Audit'],
          ] as const
        ).map(([k, Icon, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`px-3 py-2 rounded-xl text-xs sm:text-sm font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
              tab === k ? 'bg-[#00994d] text-white' : 'hover:bg-[#00994d]/10'
            }`}
          >
            <Icon className="w-4 h-4 shrink-0" />
            <span>{label}</span>
          </button>
        ))}

        <button
          type="button"
          onClick={() => void loadAll()}
          className="ml-auto px-3 py-2 rounded-xl text-xs font-medium border border-[#00994d]/30 hover:bg-[#00994d]/10 flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{bn ? 'রিফ্রেশ' : 'Refresh'}</span>
        </button>
      </div>

      {/* ────────── TAB 1: SMART DAILY ENTRY DASHBOARD ────────── */}
      {tab === 'dashboard' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {dashboardCards.map((card) => {
              const isDone = card.status === 'Completed';
              return (
                <div key={card.preset.id} className="sums-glass rounded-2xl p-4 flex flex-col gap-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold">{bn ? card.preset.labelBn : card.preset.name}</h3>
                      <p className="text-xs opacity-70">{card.preset.capacity_kva} kVA · {card.preset.tank_name}</p>
                    </div>
                    <span
                      className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border flex items-center gap-1 ${
                        isDone
                          ? 'bg-emerald-600/15 text-emerald-800 dark:text-emerald-300 border-emerald-600/30'
                          : 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30'
                      }`}
                    >
                      {isDone ? <CheckCircle2 className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
                      {isDone ? (bn ? 'সম্পন্ন' : 'Completed') : (bn ? 'বাকি' : 'Pending')}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
                    <div className="p-2.5 rounded-xl bg-[#00994d]/5 border border-[#00994d]/15">
                      <p className="text-[10px] opacity-70">{bn ? 'সর্বশেষ মিটার' : 'Latest Meter'}</p>
                      <p className="text-base font-bold">{card.latestReading !== null ? card.latestReading.toFixed(2) : '—'}</p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[#00994d]/5 border border-[#00994d]/15">
                      <p className="text-[10px] opacity-70">{bn ? 'আজকের রানিং ঘণ্টা' : "Today's Hours"}</p>
                      <p className="text-base font-bold">{card.todayHours !== null ? `${card.todayHours.toFixed(2)} h` : 'Pending'}</p>
                    </div>
                    <div className="p-2 rounded-lg border border-[#00994d]/15">
                      <p className="text-[10px] opacity-70">{bn ? 'চলতি মাসের মোট' : 'Month Total'}</p>
                      <p className="font-semibold">{card.monthTotal.toFixed(2)} h</p>
                    </div>
                    <div className="p-2 rounded-lg border border-[#00994d]/15">
                      <p className="text-[10px] opacity-70">{bn ? 'শেষ তারিখ' : 'Last Recorded'}</p>
                      <p className="font-semibold">{card.lastDate ? formatBDDate(card.lastDate) : '—'}</p>
                    </div>
                  </div>

                  <div className="flex gap-2 mt-auto">
                    {canWrite && (
                      <button
                        type="button"
                        onClick={() => openQuickAdd(card.preset.id, todayISO)}
                        className="flex-1 py-2 px-2.5 rounded-xl bg-[#00994d] hover:bg-[#007d3e] text-white text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        {bn ? 'সকালের রিডিং দিন' : 'Quick Add Reading'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => { setSelGen(card.preset.id); setTab('logbook'); }}
                      className="py-2 px-3 rounded-xl border border-[#00994d]/35 hover:bg-[#00994d]/10 text-xs font-semibold cursor-pointer"
                    >
                      {bn ? 'লগবুক' : 'View Logbook'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Fast 15-30s Morning Entry Form */}
          {canWrite && (
            <form onSubmit={(e) => void handleSaveDaily(e)} className="sums-glass rounded-2xl p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#00994d]/15 pb-2">
                <div>
                  <h2 className="text-base font-semibold">
                    {editingId
                      ? bn ? 'দৈনিক লগবুক রেকর্ড সম্পাদনা' : 'Update Daily Generator Reading'
                      : bn ? 'সকালের দৈনিক জেনারেটর এন্ট্রি (১৫–৩০ সেকেন্ড)' : 'Quick Morning Hour Meter Entry (15–30 sec)'}
                  </h2>
                  <p className="text-xs opacity-70">
                    {bn ? 'কোনো স্টার্ট/স্টপ সময় লিখতে হবে না — শুধু সকালের আওয়ার মিটার দিন।' : 'No start/stop times needed — enter the morning hour meter reading once daily.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowForm((v) => !v)}
                  className="text-xs px-3 py-1.5 rounded-lg border border-[#00994d]/30 cursor-pointer"
                >
                  {showForm ? (bn ? 'ফর্ম লুকান' : 'Hide Form') : (bn ? 'ফর্ম খুলুন' : 'Open Form')}
                </button>
              </div>

              {(showForm || editingId) && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <label className="text-xs font-medium flex flex-col gap-1">
                      <span>{bn ? 'জেনারেটর *' : 'Generator *'}</span>
                      <select
                        value={formGen}
                        disabled={Boolean(editingId)}
                        onChange={(e) => setFormGen(e.target.value)}
                        className="px-3 py-2.5 rounded-xl border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-sm disabled:opacity-60"
                      >
                        {DAILY_GEN_PRESETS.map((g) => (
                          <option key={g.id} value={g.id}>{bn ? g.labelBn : g.name}</option>
                        ))}
                      </select>
                    </label>

                    <label className="text-xs font-medium flex flex-col gap-1">
                      <span>{bn ? 'তারিখ (DD-MM-YYYY) *' : 'Date *'}</span>
                      <input
                        type="date"
                        required
                        disabled={Boolean(editingId)}
                        value={formDate}
                        onChange={(e) => setFormDate(e.target.value)}
                        className="px-3 py-2.5 rounded-xl border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-sm disabled:opacity-60"
                      />
                      <span className="text-[11px] opacity-65">{formatBDDate(formDate)} · {getDayName(formDate, bn)}</span>
                    </label>

                    <label className="text-xs font-medium flex flex-col gap-1">
                      <span>{bn ? 'সকালের সময় (২৪ ঘণ্টা) *' : 'Morning Time (24h) *'}</span>
                      <input
                        type="time"
                        required
                        value={formTime}
                        onChange={(e) => setFormTime(e.target.value)}
                        className="px-3 py-2.5 rounded-xl border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-sm tabular-nums"
                      />
                    </label>

                    <label className="text-xs font-medium flex flex-col gap-1">
                      <span>{bn ? 'বর্তমান আওয়ার মিটার *' : 'Current Hour Meter *'}</span>
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        value={currMeter}
                        onChange={(e) => setCurrMeter(e.target.value)}
                        placeholder={formPrevInfo.reading !== null ? String(formPrevInfo.reading) : '8392.00'}
                        className="px-3 py-2.5 rounded-xl border-2 border-[#00994d]/50 bg-white dark:bg-[#062a23] text-base font-bold tabular-nums"
                      />
                    </label>
                  </div>

                  {/* Auto-populated calculation strip */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-3 rounded-xl bg-[#00994d]/5 border border-[#00994d]/20 text-xs tabular-nums">
                    <div>
                      <p className="opacity-70">{bn ? 'আগের মিটার রিডিং' : 'Previous Reading'}</p>
                      <p className="text-base font-bold">{formPrevInfo.reading !== null ? formPrevInfo.reading.toFixed(2) : (bn ? 'প্রথম এন্ট্রি' : 'First Entry')}</p>
                      {formPrevInfo.date && <p className="text-[10px] opacity-60">{formatBDDate(formPrevInfo.date)}</p>}
                    </div>
                    <div>
                      <p className="opacity-70">{bn ? 'দৈনিক রানিং ঘণ্টা (Auto)' : 'Daily Running Hours'}</p>
                      <p className="text-base font-bold text-[#007d3e] dark:text-[#8dc63f]">
                        {liveCalc.dailyHours !== null ? `${liveCalc.dailyHours.toFixed(2)} h` : '—'}
                      </p>
                    </div>
                    <div>
                      <p className="opacity-70">{bn ? 'ক্রমপুঞ্জিত ঘণ্টা' : 'Cumulative Hours'}</p>
                      <p className="text-base font-bold">{liveCalc.cumulativeHours !== null ? liveCalc.cumulativeHours.toFixed(2) : '—'}</p>
                    </div>
                    <div>
                      <p className="opacity-70">{bn ? 'মাস ও বছর' : 'Month / Year'}</p>
                      <p className="text-base font-bold">
                        {MONTH_SHORT_EN[Number(formDate.slice(5, 7)) - 1]} {formDate.slice(0, 4)}
                      </p>
                    </div>
                  </div>

                  {liveCalc.isLowerWarning && (
                    <div className="p-3 rounded-xl border border-red-500/40 bg-red-500/10 text-xs flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-semibold text-red-700 dark:text-red-300">
                          {bn
                            ? `সতর্কতা: বর্তমান রিডিং (${currMeter}) আগের রিডিং (${formPrevInfo.reading}) এর চেয়ে কম!`
                            : `Warning: Current reading (${currMeter}) is lower than previous (${formPrevInfo.reading}).`}
                        </p>
                        <p className="opacity-85 mt-0.5">
                          {bn ? 'শুধুমাত্র আওয়ার মিটার পরিবর্তন বা রিসেট হলে নিচের চেকবক্সে টিক দিন।' : 'Saving is blocked unless you confirm an authorized Hour Meter Reset / Replacement below.'}
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-4 text-xs">
                    <label className="flex items-center gap-2 cursor-pointer font-medium">
                      <input type="checkbox" checked={meterReset} onChange={(e) => setMeterReset(e.target.checked)} />
                      <span>{bn ? 'আওয়ার মিটার পরিবর্তন / রিসেট নিশ্চিত করুন' : 'Confirm Hour Meter Replacement / Reset'}</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowOptional((v) => !v)}
                      className="text-[#007d3e] dark:text-[#8dc63f] font-semibold underline cursor-pointer"
                    >
                      {showOptional
                        ? (bn ? 'জ্বালানি ও ঐচ্ছিক ফিল্ড লুকান' : 'Hide Fuel & Optional Fields')
                        : (bn ? '+ জ্বালানি রিফিল, স্টক ও kWh (ঐচ্ছিক)' : '+ Fuel Refill, Stock & kWh (Optional)')}
                    </button>
                  </div>

                  {meterReset && (
                    <input
                      type="text"
                      required
                      value={resetNote}
                      onChange={(e) => setResetNote(e.target.value)}
                      placeholder={bn ? 'মিটার পরিবর্তন/রিসেটের কারণ লিখুন...' : 'Reason for hour meter reset or replacement...'}
                      className="w-full px-3 py-2 rounded-xl border border-amber-500/40 bg-white/90 dark:bg-[#062a23] text-xs"
                    />
                  )}

                  {showOptional && (
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-[#00994d]/15">
                      <label className="text-xs font-medium flex flex-col gap-1">
                        <span>{bn ? 'জ্বালানি রিফিল (লিটার)' : 'Fuel Refill (Liters)'}</span>
                        <input type="number" step="0.01" min={0} value={fuelRefill} onChange={(e) => setFuelRefill(e.target.value)} className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs tabular-nums" />
                      </label>
                      <label className="text-xs font-medium flex flex-col gap-1">
                        <span>{bn ? 'রিফিল তারিখ' : 'Fuel Refill Date'}</span>
                        <input type="date" value={fuelRefillDate} onChange={(e) => setFuelRefillDate(e.target.value)} className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs" />
                      </label>
                      <label className="text-xs font-medium flex flex-col gap-1">
                        <span>{bn ? 'ডিজেল রিসিভড (লিটার)' : 'Diesel Received (Liters)'}</span>
                        <input type="number" step="0.01" min={0} value={dieselReceived} onChange={(e) => setDieselReceived(e.target.value)} className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs tabular-nums" />
                      </label>
                      <label className="text-xs font-medium flex flex-col gap-1">
                        <span>{bn ? 'এন্ট্রিকারী (Recorded By)' : 'Recorded By'}</span>
                        <input type="text" value={recordedBy} onChange={(e) => setRecordedBy(e.target.value)} className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs" />
                      </label>
                      <label className="text-xs font-medium flex flex-col gap-1">
                        <span>{bn ? 'ট্যাংক ওপেনিং স্টক (L)' : 'Opening Fuel Stock (L)'}</span>
                        <input type="number" step="0.01" min={0} value={fuelOpenStock} onChange={(e) => setFuelOpenStock(e.target.value)} className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs tabular-nums" />
                      </label>
                      <label className="text-xs font-medium flex flex-col gap-1">
                        <span>{bn ? 'ট্যাংক ক্লোজিং স্টক (L)' : 'Closing Fuel Stock (L)'}</span>
                        <input type="number" step="0.01" min={0} value={fuelCloseStock} onChange={(e) => setFuelCloseStock(e.target.value)} className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs tabular-nums" />
                      </label>
                      <label className="text-xs font-medium flex flex-col gap-1">
                        <span>{bn ? 'আগের kWh (ঐচ্ছিক)' : 'Previous kWh (Optional)'}</span>
                        <input type="number" step="0.01" min={0} value={prevKwh} onChange={(e) => setPrevKwh(e.target.value)} className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs tabular-nums" />
                      </label>
                      <label className="text-xs font-medium flex flex-col gap-1">
                        <span>{bn ? 'বর্তমান kWh (ঐচ্ছিক)' : 'Current kWh (Optional)'}</span>
                        <input type="number" step="0.01" min={0} value={currKwh} onChange={(e) => setCurrKwh(e.target.value)} className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs tabular-nums" />
                      </label>
                    </div>
                  )}

                  <input
                    type="text"
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    placeholder={bn ? 'মন্তব্য / নোট (ঐচ্ছিক)...' : 'Remarks (optional)...'}
                    className="w-full px-3 py-2 rounded-xl border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs"
                  />

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="submit"
                      disabled={saving}
                      className="px-5 py-2.5 rounded-xl bg-[#00994d] hover:bg-[#007d3e] text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
                    >
                      {saving
                        ? (bn ? 'সংরক্ষণ হচ্ছে...' : 'Saving...')
                        : editingId
                          ? (bn ? 'আপডেট রেকর্ড' : 'Update Record')
                          : (bn ? 'সেভ রেকর্ড' : 'Save Record')}
                    </button>
                    <button type="button" onClick={() => resetForm(formGen, todayISO)} className="px-4 py-2.5 rounded-xl border border-[#00994d]/30 text-sm cursor-pointer">
                      {bn ? 'ক্লিয়ার ফর্ম' : 'Clear Form'}
                    </button>
                    <button type="button" onClick={() => { resetForm(); setShowForm(false); }} className="px-4 py-2.5 rounded-xl border border-[#00994d]/30 text-sm cursor-pointer">
                      {bn ? 'বাতিল' : 'Cancel'}
                    </button>
                  </div>
                </>
              )}
            </form>
          )}
        </div>
      )}

      {/* ────────── TAB 2: MONTHLY DIGITAL LOGBOOK TABLE ────────── */}
      {tab === 'logbook' && (
        <div className="space-y-4">
          <div className="sums-glass rounded-2xl p-3 flex flex-wrap items-end gap-2.5 no-print">
            <label className="text-xs font-medium flex flex-col gap-1">
              <span>{bn ? 'জেনারেটর' : 'Generator'}</span>
              <select value={selGen} onChange={(e) => setSelGen(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs">
                {DAILY_GEN_PRESETS.map((g) => (
                  <option key={g.id} value={g.id}>{bn ? g.labelBn : g.name}</option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium flex flex-col gap-1 w-24">
              <span>{bn ? 'বছর' : 'Year'}</span>
              <select value={selYear} onChange={(e) => setSelYear(Number(e.target.value))} className="px-2.5 py-1.5 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs tabular-nums">
                {availableYears.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </label>
            <label className="text-xs font-medium flex flex-col gap-1 w-32">
              <span>{bn ? 'মাস' : 'Month'}</span>
              <select value={selMonth} onChange={(e) => setSelMonth(Number(e.target.value))} className="px-2.5 py-1.5 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs">
                {MONTH_NAMES_EN.map((m, i) => <option key={m} value={i + 1}>{bn ? MONTH_NAMES_BN[i] : m}</option>)}
              </select>
            </label>
            <label className="text-xs font-medium flex flex-col gap-1">
              <span>{bn ? 'শুরু' : 'From'}</span>
              <input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} className="px-2 py-1.5 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs" />
            </label>
            <label className="text-xs font-medium flex flex-col gap-1">
              <span>{bn ? 'শেষ' : 'To'}</span>
              <input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} className="px-2 py-1.5 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs" />
            </label>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={bn ? 'খুঁজুন...' : 'Search...'}
              className="px-2.5 py-1.5 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs flex-1 min-w-[140px]"
            />
            <div className="flex gap-1.5">
              <button type="button" onClick={() => exportSheet('xlsx')} className="px-2.5 py-1.5 rounded-lg bg-[#00994d] text-white text-xs font-semibold flex items-center gap-1 cursor-pointer">
                <Download className="w-3.5 h-3.5" /> XLSX
              </button>
              <button type="button" onClick={() => exportSheet('csv')} className="px-2.5 py-1.5 rounded-lg border border-[#00994d]/35 text-xs font-semibold cursor-pointer">CSV</button>
              <button type="button" onClick={exportPdf} className="px-2.5 py-1.5 rounded-lg border border-[#00994d]/35 text-xs font-semibold flex items-center gap-1 cursor-pointer">
                <FileText className="w-3.5 h-3.5" /> PDF
              </button>
              <button type="button" onClick={() => window.print()} className="px-2.5 py-1.5 rounded-lg border border-[#00994d]/35 text-xs cursor-pointer">
                <Printer className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* 9 Monthly Summary Cards + Accurate Fuel/kWh Readouts */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 tabular-nums">
            {[
              [bn ? 'মোট রানিং ঘণ্টা' : 'Monthly Running Hrs', `${monthSummary.total_running_hours.toFixed(2)} h`],
              [bn ? 'রানিং দিন' : 'Running Days', String(monthSummary.total_running_days)],
              [bn ? 'জিরো রানিং দিন' : 'Zero-Running Days', String(monthSummary.total_zero_days)],
              [bn ? 'বাকি (Pending) দিন' : 'Pending Days', String(monthSummary.total_pending_days)],
              [bn ? 'সম্পন্ন এন্ট্রি' : 'Completed Entries', String(monthSummary.completed_entries)],
              [bn ? 'ওপেনিং মিটার' : 'Opening Reading', monthSummary.opening_hour_reading !== null ? monthSummary.opening_hour_reading.toFixed(2) : '—'],
              [bn ? 'ক্লোজিং মিটার' : 'Closing Reading', monthSummary.closing_hour_reading !== null ? monthSummary.closing_hour_reading.toFixed(2) : '—'],
              [bn ? 'মোট ডিজেল রিফিল' : 'Total Refilled', `${monthSummary.total_diesel_refilled.toFixed(2)} L`],
              [bn ? 'মোট ডিজেল রিসিভড' : 'Total Received', `${monthSummary.total_diesel_received.toFixed(2)} L`],
              [
                bn ? 'প্রকৃত খরচ (L/h)' : 'Actual Fuel / L/h',
                monthSummary.actual_fuel_consumed !== null
                  ? `${monthSummary.actual_fuel_consumed} L (${monthSummary.avg_fuel_lph ?? 'N/A'} L/h)`
                  : (bn ? 'Insufficient Data' : 'Insufficient Data'),
              ],
            ].map(([label, val]) => (
              <div key={label} className="sums-glass rounded-xl p-3">
                <p className="text-[10px] uppercase tracking-wide opacity-70">{label}</p>
                <p className="text-sm font-bold mt-1">{val}</p>
              </div>
            ))}
          </div>

          {/* 13-Column Industrial Logbook Table */}
          <div className="sums-glass rounded-2xl p-3">
            <div className="overflow-x-auto max-h-[600px]">
              <table className="w-full text-xs border-collapse tabular-nums">
                <thead className="sticky top-0 z-10">
                  <tr className="bg-[#05402e] text-white text-left whitespace-nowrap">
                    <th className="p-2">Date</th>
                    <th className="p-2">Day</th>
                    <th className="p-2">Morning Time</th>
                    <th className="p-2">Prev Reading</th>
                    <th className="p-2">Curr Reading</th>
                    <th className="p-2">Daily Run (Auto)</th>
                    <th className="p-2">Cumulative</th>
                    <th className="p-2">Fuel Refill (L)</th>
                    <th className="p-2">Refill Date</th>
                    <th className="p-2">Diesel Recv (L)</th>
                    <th className="p-2">Remarks</th>
                    <th className="p-2">Recorded By</th>
                    <th className="p-2 no-print">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredCalendarRows.map((row) => {
                    const rec = row.record;
                    const isWeekend = row.dayName === 'Friday' || row.dayName === 'Saturday' || row.dayName === 'শুক্রবার' || row.dayName === 'শনিবার';
                    return (
                      <tr
                        key={row.date}
                        className={`border-b border-[#00994d]/15 whitespace-nowrap ${
                          !rec ? 'bg-amber-500/5' : isWeekend ? 'bg-[#00994d]/5' : ''
                        }`}
                      >
                        <td className="p-2 font-medium">{row.dateDisplay}</td>
                        <td className="p-2 opacity-80">{row.dayName}</td>
                        <td className="p-2">{rec?.reading_time || '—'}</td>
                        <td className="p-2">{rec?.prev_hour_reading !== null && rec?.prev_hour_reading !== undefined ? rec.prev_hour_reading.toFixed(2) : '—'}</td>
                        <td className="p-2 font-semibold">{rec?.curr_hour_reading !== null && rec?.curr_hour_reading !== undefined ? rec.curr_hour_reading.toFixed(2) : '—'}</td>
                        <td className="p-2 font-bold">
                          {rec ? (
                            rec.daily_running_hours !== null ? `${rec.daily_running_hours.toFixed(2)} h` : '—'
                          ) : (
                            <span className="px-1.5 py-0.5 rounded border border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300 text-[10px]">
                              {bn ? 'বাকি' : 'Pending'}
                            </span>
                          )}
                        </td>
                        <td className="p-2">{rec?.cumulative_hours !== null && rec?.cumulative_hours !== undefined ? rec.cumulative_hours.toFixed(2) : '—'}</td>
                        <td className="p-2">{rec?.fuel_refill_liters ?? '—'}</td>
                        <td className="p-2">{rec?.fuel_refill_date ? formatBDDate(rec.fuel_refill_date) : '—'}</td>
                        <td className="p-2">{rec?.diesel_received_liters ?? '—'}</td>
                        <td className="p-2 max-w-[160px] truncate" title={rec?.remarks || ''}>{rec?.remarks || '—'}</td>
                        <td className="p-2">{rec?.recorded_by || '—'}</td>
                        <td className="p-2 no-print">
                          {rec ? (
                            <div className="flex gap-1">
                              {canWrite && (
                                <button type="button" onClick={() => handleEdit(rec)} className="px-2 py-1 rounded border border-[#00994d]/35 hover:bg-[#00994d]/10 cursor-pointer">
                                  {bn ? 'এডিট' : 'Edit'}
                                </button>
                              )}
                              {isAdmin && (
                                <button type="button" onClick={() => setDeleteTarget(rec)} className="px-2 py-1 rounded border border-red-500/35 text-red-700 dark:text-red-400 hover:bg-red-500/10 cursor-pointer">
                                  {bn ? 'মুছুন' : 'Del'}
                                </button>
                              )}
                            </div>
                          ) : (
                            canWrite && (
                              <button type="button" onClick={() => openQuickAdd(selGen, row.date)} className="px-2 py-1 rounded bg-[#00994d]/15 text-[#05402e] dark:text-emerald-300 font-semibold cursor-pointer">
                                + Add
                              </button>
                            )
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {deleteTarget && (
              <div className="mt-3 p-3 rounded-xl border border-red-500/40 bg-red-500/10 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span>
                  {bn
                    ? `নিশ্চিতভাবে মুছে ফেলবেন? ${deleteTarget.generator_name} (${formatBDDate(deleteTarget.log_date)}) — পরবর্তী রিডিং স্বয়ংক্রিয়ভাবে পুনরায় হিসাব হবে।`
                    : `Delete ${deleteTarget.generator_name} (${formatBDDate(deleteTarget.log_date)})? Subsequent running hours will recalculate automatically.`}
                </span>
                <div className="flex gap-2">
                  <button type="button" onClick={() => void handleDelete()} className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-semibold cursor-pointer">
                    {bn ? 'হ্যাঁ, মুছুন' : 'Confirm Delete'}
                  </button>
                  <button type="button" onClick={() => setDeleteTarget(null)} className="px-3 py-1.5 rounded-lg border border-red-500/40 cursor-pointer">
                    {bn ? 'বাতিল' : 'Cancel'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ────────── TAB 3: REPORTS & CHARTS ────────── */}
      {tab === 'reports' && (
        <div className="space-y-4">
          <div className="sums-glass rounded-2xl p-3 flex flex-wrap items-end gap-2.5">
            <label className="text-xs font-medium flex flex-col gap-1">
              <span>{bn ? 'জেনারেটর' : 'Generator'}</span>
              <select value={selGen} onChange={(e) => setSelGen(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs">
                {DAILY_GEN_PRESETS.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </label>
            <label className="text-xs font-medium flex flex-col gap-1">
              <span>{bn ? 'রিপোর্ট সময়কাল' : 'Report Period'}</span>
              <select value={reportPeriod} onChange={(e) => setReportPeriod(e.target.value as ReportPeriod)} className="px-2.5 py-1.5 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs">
                <option value="monthly">{bn ? 'মাসিক' : 'Monthly'}</option>
                <option value="quarterly">{bn ? 'ত্রৈমাসিক' : 'Quarterly'}</option>
                <option value="half">{bn ? 'ষাণ্মাসিক' : 'Half-Yearly'}</option>
                <option value="yearly">{bn ? 'বার্ষিক' : 'Yearly'}</option>
              </select>
            </label>
            <label className="text-xs font-medium flex flex-col gap-1 w-24">
              <span>{bn ? 'বছর' : 'Year'}</span>
              <select value={selYear} onChange={(e) => setSelYear(Number(e.target.value))} className="px-2.5 py-1.5 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs">
                {availableYears.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
            {[
              [bn ? 'মোট রানিং ঘণ্টা' : 'Running Hours', `${periodSummary.total_running_hours.toFixed(2)} h`],
              [bn ? 'ডিজেল রিফিল / রিসিভড' : 'Refilled / Received', `${periodSummary.total_diesel_refilled} L / ${periodSummary.total_diesel_received} L`],
              [bn ? 'প্রকৃত জ্বালানি (L/h)' : 'Fuel Consumed (L/h)', periodSummary.actual_fuel_consumed !== null ? `${periodSummary.actual_fuel_consumed} L (${periodSummary.avg_fuel_lph ?? 'N/A'} L/h)` : 'Insufficient Data'],
              [bn ? 'বিদ্যুৎ / লোড / SFC' : 'kWh / Avg kW / SFC', periodSummary.generated_kwh !== null ? `${periodSummary.generated_kwh} kWh · ${periodSummary.avg_load_kw ?? 'N/A'} kW · ${periodSummary.sfc_l_per_kwh ?? 'N/A'}` : 'N/A'],
            ].map(([k, v]) => (
              <div key={k} className="sums-glass rounded-xl p-3">
                <p className="text-[11px] opacity-70">{k}</p>
                <p className="text-sm font-bold mt-1">{v}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            <div className="sums-glass rounded-2xl p-3.5">
              <h3 className="text-xs font-semibold mb-2">{bn ? 'দৈনিক রানিং ঘণ্টা (চলতি মাস)' : 'Daily Running Hours (Selected Month)'}</h3>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dailyChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#91b7ae40" />
                    <XAxis dataKey="day" tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 10 }} />
                    <Tooltip />
                    <Bar dataKey="hours" name="Hours (h)" fill="#00994d" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="sums-glass rounded-2xl p-3.5">
              <h3 className="text-xs font-semibold mb-2">{bn ? 'মাসিক রানিং ঘণ্টা — জেনারেটর তুলনা' : `Generator-wise Monthly Running Hours (${selYear})`}</h3>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={monthlyCompareSeries}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#91b7ae40" />
                    <XAxis dataKey="month" tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 10 }} />
                    <Tooltip />
                    <Legend />
                    <Bar dataKey="50 kVA" fill="#059669" />
                    <Bar dataKey="300 kVA" fill="#0284c7" />
                    <Bar dataKey="400 kVA" fill="#d97706" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="sums-glass rounded-2xl p-3.5 lg:col-span-2">
              <h3 className="text-xs font-semibold mb-2">{bn ? 'মাসিক ডিজেল রিফিল প্রবণতা (L)' : `Monthly Diesel Refill Trend (${selYear})`}</h3>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={monthlyCompareSeries}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#91b7ae40" />
                    <XAxis dataKey="month" tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 10 }} />
                    <Tooltip />
                    <Line type="monotone" dataKey="refill" name="Refill (L)" stroke="#05402e" strokeWidth={2.5} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ────────── TAB 4: MAINTENANCE & AUDIT HISTORY ────────── */}
      {tab === 'maintenance' && (
        <div className="space-y-4">
          {canWrite && (
            <form onSubmit={(e) => void handleSaveMaintenance(e)} className="sums-glass rounded-2xl p-4 space-y-3">
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <Wrench className="w-4 h-4 text-[#00994d]" />
                {bn ? 'নতুন রক্ষণাবেক্ষণ রেকর্ড যোগ করুন' : 'Log Generator Maintenance (Cumulative Hours)'}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <select value={mntGen} onChange={(e) => setMntGen(e.target.value)} className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs">
                  {DAILY_GEN_PRESETS.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                </select>
                <select
                  value={mntTask}
                  onChange={(e) => {
                    const t = e.target.value as MaintenanceTaskType;
                    setMntTask(t);
                    const def = MAINTENANCE_TASKS.find((x) => x.type === t);
                    if (def) setMntInterval(String(def.defaultInterval));
                  }}
                  className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs"
                >
                  {MAINTENANCE_TASKS.map((t) => <option key={t.type} value={t.type}>{bn ? t.bn : t.en}</option>)}
                </select>
                <input type="number" min={1} value={mntInterval} onChange={(e) => setMntInterval(e.target.value)} placeholder="Interval (hrs)" className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs tabular-nums" />
                <input type="date" value={mntDate} onChange={(e) => setMntDate(e.target.value)} className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs" />
                <input type="number" step="0.01" min={0} value={mntHours} onChange={(e) => setMntHours(e.target.value)} placeholder="Service Hour Reading" className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs tabular-nums" />
                <input type="text" value={mntTech} onChange={(e) => setMntTech(e.target.value)} placeholder={bn ? 'টেকনিশিয়ান' : 'Technician'} className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs" />
                <input type="number" min={0} value={mntCost} onChange={(e) => setMntCost(e.target.value)} placeholder="Cost (BDT)" className="px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs tabular-nums" />
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#00994d] text-white text-xs font-semibold hover:bg-[#007d3e] cursor-pointer">
                  {bn ? 'সার্ভিস সেভ করুন' : 'Save Service'}
                </button>
              </div>
              <input type="text" value={mntRemarks} onChange={(e) => setMntRemarks(e.target.value)} placeholder={bn ? 'মন্তব্য...' : 'Remarks...'} className="w-full px-2.5 py-2 rounded-lg border border-[#00994d]/30 bg-white/90 dark:bg-[#062a23] text-xs" />
            </form>
          )}

          <div className="sums-glass rounded-2xl p-4 overflow-x-auto">
            <h3 className="text-sm font-semibold mb-2">{bn ? 'রক্ষণাবেক্ষণ শিডিউল ও স্ট্যাটাস' : 'Preventive Maintenance Status'}</h3>
            <table className="w-full text-xs border-collapse tabular-nums">
              <thead>
                <tr className="bg-[#05402e] text-white text-left whitespace-nowrap">
                  <th className="p-2">Generator</th>
                  <th className="p-2">Task</th>
                  <th className="p-2">Last Date</th>
                  <th className="p-2">Last Hours</th>
                  <th className="p-2">Interval</th>
                  <th className="p-2">Next Service</th>
                  <th className="p-2">Remaining</th>
                  <th className="p-2">Status</th>
                  <th className="p-2">Tech / Remarks</th>
                  {isAdmin && <th className="p-2">Del</th>}
                </tr>
              </thead>
              <tbody>
                {maintLogs.length === 0 ? (
                  <tr><td colSpan={10} className="p-4 text-center opacity-70">{bn ? 'কোনো রক্ষণাবেক্ষণ রেকর্ড নেই।' : 'No maintenance records logged yet.'}</td></tr>
                ) : (
                  maintLogs.map((m) => {
                    const card = dashboardCards.find((c) => c.preset.id === m.generator_id);
                    const cum = card?.cumulativeHours ?? m.last_service_hours;
                    const interval = m.interval_hours ?? 250;
                    const nextDue = m.last_service_hours + interval;
                    const rem = Math.round((nextDue - cum) * 100) / 100;
                    const status = rem <= 0 ? 'Overdue' : rem <= 25 ? 'Due Soon' : 'OK';
                    const taskMeta = MAINTENANCE_TASKS.find((t) => t.type === m.task_type);
                    return (
                      <tr key={m.id} className="border-b border-[#00994d]/15 whitespace-nowrap">
                        <td className="p-2 font-medium">{m.generator_name}</td>
                        <td className="p-2">{bn ? taskMeta?.bn : taskMeta?.en}</td>
                        <td className="p-2">{formatBDDate(m.last_service_date)}</td>
                        <td className="p-2">{m.last_service_hours.toFixed(2)}</td>
                        <td className="p-2">{interval} h</td>
                        <td className="p-2 font-semibold">{nextDue.toFixed(2)}</td>
                        <td className="p-2">{fmtHours(rem)} h</td>
                        <td className="p-2">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${status === 'Overdue' ? 'bg-red-600/15 text-red-700 border-red-500/30' : status === 'Due Soon' ? 'bg-amber-500/15 text-amber-700 border-amber-500/30' : 'bg-emerald-600/15 text-emerald-700 border-emerald-500/30'}`}>
                            {status}
                          </span>
                        </td>
                        <td className="p-2 max-w-[160px] truncate">{[m.technician, m.remarks].filter(Boolean).join(' · ') || '—'}</td>
                        {isAdmin && (
                          <td className="p-2">
                            <button
                              type="button"
                              onClick={() => void deleteGeneratorMaintenanceLog(user, m.id).then(() => loadAll())}
                              className="px-2 py-1 rounded border border-red-500/35 text-red-700 cursor-pointer"
                            >
                              Del
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="sums-glass rounded-2xl p-4 overflow-x-auto">
            <h3 className="text-sm font-semibold mb-2 flex items-center gap-2">
              <History className="w-4 h-4 text-[#00994d]" />
              {bn ? 'আওয়ার মিটার পরিবর্তনের অডিট ইতিহাস' : 'Hour Meter Edit & Reset Audit History'}
            </h3>
            <table className="w-full text-xs border-collapse tabular-nums">
              <thead>
                <tr className="bg-[#05402e] text-white text-left whitespace-nowrap">
                  <th className="p-2">Date</th>
                  <th className="p-2">Generator</th>
                  <th className="p-2">Action</th>
                  <th className="p-2">Old</th>
                  <th className="p-2">New</th>
                  <th className="p-2">By</th>
                  <th className="p-2">Reason</th>
                </tr>
              </thead>
              <tbody>
                {history.length === 0 ? (
                  <tr><td colSpan={7} className="p-4 text-center opacity-70">{bn ? 'কোনো পরিবর্তনের ইতিহাস নেই।' : 'No meter edits or resets recorded.'}</td></tr>
                ) : (
                  history.map((h) => (
                    <tr key={h.id} className="border-b border-[#00994d]/15 whitespace-nowrap">
                      <td className="p-2">{formatBDDate(h.log_date)}</td>
                      <td className="p-2">{h.generator_id}</td>
                      <td className="p-2 capitalize font-medium">{h.action.replace('_', ' ')}</td>
                      <td className="p-2">{h.old_reading ?? '—'}</td>
                      <td className="p-2">{h.new_reading ?? '—'}</td>
                      <td className="p-2">{h.actor_name || '—'}</td>
                      <td className="p-2 max-w-[240px] truncate">{h.reason || '—'}</td>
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
