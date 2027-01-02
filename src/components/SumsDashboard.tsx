import { useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowRight, BookOpen, Calculator, Fuel, Gauge } from 'lucide-react';
import {
  dhakaToday,
  type SumsView,
  type UserProfile,
} from '../data/sumsSchema';
import {
  MONTH_SHORT_EN,
  aggregatePeriodReports,
  type MonthlyGeneratorReport,
} from '../lib/generatorCalculations';
import {
  type DailyGeneratorLog,
} from '../lib/dailyLogbookCalculations';
import {
  DEFAULT_ENERGY_SETTINGS,
  computeEnergyRows,
  summarizeEnergyPeriod,
  type ElectricityTariff,
  type EnergyMeterReading,
  type EnergyMeterSettings,
} from '../lib/energyTransformerCalculations';
import {
  fetchDailyGeneratorLogs,
  fetchElectricityTariffs,
  fetchEnergyMeterReadings,
  fetchEnergyMeterSettings,
  fetchMonthlyGeneratorReports,
} from '../lib/sumsService';

interface SumsDashboardProps {
  bn: boolean;
  user: UserProfile;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onNavigate?: (view: SumsView) => void;
}

const fmtNum = (n: number | null | undefined, digits = 2): string => {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
};

const monthBounds = (year: number, month: number) => ({
  start: `${year}-${String(month).padStart(2, '0')}-01`,
  end: `${year}-${String(month).padStart(2, '0')}-${String(new Date(year, month, 0).getDate()).padStart(2, '0')}`,
});

export function SumsDashboard({ bn, loading, onNavigate }: SumsDashboardProps) {
  const todayISO = dhakaToday();
  const [curYear, curMonth] = todayISO.split('-').map(Number);

  const [dailyLogs, setDailyLogs] = useState<DailyGeneratorLog[]>([]);
  const [monthlyGen, setMonthlyGen] = useState<MonthlyGeneratorReport[]>([]);
  const [energyReadings, setEnergyReadings] = useState<EnergyMeterReading[]>([]);
  const [tariffs, setTariffs] = useState<ElectricityTariff[]>([]);
  const [energySettings, setEnergySettings] = useState<EnergyMeterSettings>(DEFAULT_ENERGY_SETTINGS);
  const [liveLoading, setLiveLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [dl, mg, er, tf, es] = await Promise.all([
          fetchDailyGeneratorLogs().catch(() => [] as DailyGeneratorLog[]),
          fetchMonthlyGeneratorReports().catch(() => [] as MonthlyGeneratorReport[]),
          fetchEnergyMeterReadings().catch(() => [] as EnergyMeterReading[]),
          fetchElectricityTariffs().catch(() => [] as ElectricityTariff[]),
          fetchEnergyMeterSettings().catch(() => DEFAULT_ENERGY_SETTINGS),
        ]);
        if (!active) return;
        setDailyLogs(dl);
        setMonthlyGen(mg);
        setEnergyReadings(er);
        setTariffs(tf);
        setEnergySettings(es);
      } finally {
        if (active) setLiveLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const { kpis, chartData } = useMemo(() => {
    const computed = computeEnergyRows(energyReadings, tariffs, energySettings);
    const { start, end } = monthBounds(curYear, curMonth);
    const energyMonth = summarizeEnergyPeriod(computed, start, end, tariffs, energySettings, 1);

    const todayGenHours = dailyLogs
      .filter((l) => l.log_date === todayISO)
      .reduce((s, l) => s + (l.daily_running_hours ?? 0), 0);
    const monthGenHours = dailyLogs
      .filter((l) => l.log_date >= start && l.log_date <= end)
      .reduce((s, l) => s + (l.daily_running_hours ?? 0), 0);

    const genMonthAgg = aggregatePeriodReports(
      monthlyGen.filter((r) => r.report_year === curYear && r.report_month === curMonth)
    );

    const cards = [
      {
        label: bn ? 'মাসিক গ্রিড বিদ্যুৎ' : 'Monthly Grid kWh',
        value: energyMonth.total_kwh !== null ? `${fmtNum(energyMonth.total_kwh)} kWh` : '—',
        sub: energyMonth.estimated_bill_total !== null
          ? `৳ ${fmtNum(energyMonth.estimated_bill_total)}`
          : (bn ? 'ST এনার্জি মিটার' : '315 kVA ST Meter'),
      },
      {
        label: bn ? 'মাসিক জেনারেটর বিদ্যুৎ' : 'Monthly Gen kWh',
        value: genMonthAgg.total_kwh > 0 ? `${fmtNum(genMonthAgg.total_kwh)} kWh` : '—',
        sub: genMonthAgg.total_fuel_consumed > 0
          ? `${fmtNum(genMonthAgg.total_fuel_consumed)} L`
          : (bn ? 'ডিজেল জেনারেটর' : '50 / 300 / 400 kVA'),
      },
      {
        label: bn ? 'মাসিক রানিং ঘণ্টা' : 'Monthly Run Hours',
        value: monthGenHours > 0 ? `${fmtNum(monthGenHours)} h` : '—',
        sub: bn ? `আজ: ${fmtNum(todayGenHours)} ঘণ্টা` : `Today: ${fmtNum(todayGenHours)} h`,
      },
      {
        label: bn ? 'গড় পাওয়ার ফ্যাক্টর' : 'Avg Power Factor',
        value: energyMonth.avg_pf !== null ? fmtNum(energyMonth.avg_pf, 3) : '—',
        sub: bn
          ? `লক্ষ্যমাত্রা: ${fmtNum(energySettings.target_pf ?? 0.9, 2)}`
          : `Target: ${fmtNum(energySettings.target_pf ?? 0.9, 2)}`,
      },
    ];

    const series = Array.from({ length: 12 }, (_, idx) => {
      const m = idx + 1;
      const b = monthBounds(curYear, m);
      const es = summarizeEnergyPeriod(computed, b.start, b.end, tariffs, energySettings, 1);
      const gm = aggregatePeriodReports(monthlyGen.filter((r) => r.report_year === curYear && r.report_month === m));
      return {
        month: MONTH_SHORT_EN[idx],
        gridKwh: es.total_kwh ?? 0,
        genKwh: Math.round(gm.total_kwh * 100) / 100,
      };
    });

    return { kpis: cards, chartData: series };
  }, [bn, curYear, curMonth, todayISO, dailyLogs, monthlyGen, energyReadings, tariffs, energySettings]);

  if (loading || liveLoading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="sums-glass rounded-2xl h-24 animate-pulse" />
          ))}
        </div>
        <div className="sums-glass rounded-2xl h-72 animate-pulse" />
      </div>
    );
  }

  const shortcuts: { view: SumsView; title: string; desc: string; icon: typeof BookOpen }[] = [
    {
      view: 'daily_logbook',
      title: bn ? 'দৈনিক জেনারেটর লগবুক' : 'Daily Gen Logbook',
      desc: bn ? 'সকালের আওয়ার মিটার রিডিং ও মাসিক ক্যালেন্ডার' : 'Morning meter reading & monthly calendar',
      icon: BookOpen,
    },
    {
      view: 'monthly_generator',
      title: bn ? 'মাসিক জেনারেটর ফুয়েল' : 'Monthly Gen Fuel',
      desc: bn ? 'জ্বালানি হিসাব, SFC ও দক্ষতা বিশ্লেষণ' : 'Fuel consumption, SFC & efficiency analysis',
      icon: Fuel,
    },
    {
      view: 'energy_transformer',
      title: bn ? 'এনার্জি ও ট্রান্সফরমার' : 'Energy & Transformer',
      desc: bn ? '৩১৫ kVA লোডিং, পাওয়ার ফ্যাক্টর ও বিল' : '315 kVA loading, PF & tariff billing',
      icon: Gauge,
    },
    {
      view: 'calculators',
      title: bn ? 'ইঞ্জিনিয়ারিং ক্যালকুলেটর' : 'Engineering Calculators',
      desc: bn ? 'কেবল, বাসবার, ট্রান্সফরমার, এসি, সোলার ও ইলেকট্রনিক্স' : 'Cable, busbar, transformer, HVAC, solar & electronics',
      icon: Calculator,
    },
  ];

  const hasChartData = chartData.some((d) => d.gridKwh > 0 || d.genKwh > 0);

  return (
    <div className="space-y-5">
      {/* Full Uncropped CSE Theme Banner */}
      <div className="rounded-2xl overflow-hidden border border-[#00994d]/30 bg-[#05402e] shadow-sm">
        <img
          src={`${import.meta.env.BASE_URL}assets/aistudio/file_00000000d06491f58fa8db6db83a1d64_d4e1238e.png`}
          alt="Chittagong Stock Exchange"
          className="w-full h-auto block object-contain"
        />
      </div>

      {/* 4 Clean Summary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {kpis.map((card) => (
          <div key={card.label} className="sums-glass rounded-2xl p-4 sm:p-5">
            <p className="text-xs opacity-75">{card.label}</p>
            <strong className="block text-xl sm:text-2xl leading-tight mt-2 font-mono tabular-nums text-[#05402e] dark:text-[#8dc63f]">
              {card.value}
            </strong>
            <span className="block text-[11px] opacity-65 mt-1">{card.sub}</span>
          </div>
        ))}
      </div>

      {/* Quick Module Navigation Cards */}
      {onNavigate && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {shortcuts.map((s) => {
            const Icon = s.icon;
            return (
              <button
                key={s.view}
                type="button"
                onClick={() => onNavigate(s.view)}
                className="sums-glass rounded-2xl p-4 text-left hover:border-[#00994d] hover:bg-[#00994d]/10 transition-colors cursor-pointer group flex flex-col justify-between"
              >
                <div className="flex items-center justify-between w-full">
                  <span className="p-2 rounded-lg bg-[#05402e] text-[#8dc63f]">
                    <Icon className="w-4 h-4" />
                  </span>
                  <ArrowRight className="w-4 h-4 opacity-50 group-hover:translate-x-0.5 group-hover:opacity-100 transition-all" />
                </div>
                <div className="mt-3">
                  <h3 className="text-sm font-semibold">{s.title}</h3>
                  <p className="text-xs opacity-70 mt-0.5">{s.desc}</p>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Yearly Utility vs Generator Chart */}
      <section className="sums-glass rounded-2xl p-4 sm:p-5">
        <h3 className="text-sm sm:text-base font-semibold mb-4">
          {bn ? `গ্রিড বনাম জেনারেটর বিদ্যুৎ (${curYear})` : `Utility Grid vs Generator Energy (${curYear})`}
        </h3>
        <div className="h-[280px] w-full min-w-0">
          {hasChartData ? (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94aaa8" strokeOpacity={0.25} />
                <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} width={54} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#05402e',
                    border: '1px solid #00994d',
                    borderRadius: '10px',
                    color: '#ffffff',
                    fontSize: '12px',
                  }}
                />
                <Legend />
                <Bar dataKey="gridKwh" name="Utility Grid (kWh)" fill="#00994d" radius={[5, 5, 0, 0]} />
                <Bar dataKey="genKwh" name="Generators (kWh)" fill="#d97706" radius={[5, 5, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-full flex items-center justify-center text-sm opacity-65 text-center px-4">
              {bn
                ? 'গ্রাফ দেখতে "Daily Gen Logbook", "Monthly Gen Fuel" অথবা "Energy & Transformer" মডিউলে ডেটা যোগ করুন।'
                : 'Add entries in Daily Gen Logbook, Monthly Gen Fuel, or Energy & Transformer to populate this chart.'}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
