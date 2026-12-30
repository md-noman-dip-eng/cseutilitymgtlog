/* SUMS / CSE Utility Log Management — Standalone Monthly Generator Module
 * Pure Vanilla JS (HTML5/CSS3/JS) · Zero hardcoded keys
 * Supports LocalStorage offline mode + optional Supabase Cloud Sync
 */
(function () {
  "use strict";

  const PRESETS = [
    { id: "gen-50", name: "Generator 01 (50 kVA)", kva: 50, pf: 0.8, metered: false },
    { id: "gen-300", name: "Generator 02 (300 kVA)", kva: 300, pf: 0.8, metered: true },
    { id: "gen-400", name: "Generator 03 (400 kVA)", kva: 400, pf: 0.8, metered: true },
  ];

  const DEFAULT_THRESHOLDS = {
    "gen-50": { max_lph: 14, min_lph: 1.5, max_sfc: 0.42, min_kwh_per_l: 2.3, max_load_pct: 95, warning_ratio: 0.85 },
    "gen-300": { max_lph: 65, min_lph: 6, max_sfc: 0.36, min_kwh_per_l: 2.8, max_load_pct: 95, warning_ratio: 0.85 },
    "gen-400": { max_lph: 88, min_lph: 8, max_sfc: 0.35, min_kwh_per_l: 2.9, max_load_pct: 95, warning_ratio: 0.85 },
  };

  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const M_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const STORAGE_REPORTS = "sums_monthly_gen_reports_v1";
  const STORAGE_THRESHOLDS = "sums_monthly_gen_thresholds_v1";
  const STORAGE_DRAFT = "sums_monthly_gen_draft_v1";
  const STORAGE_SB = "sums_supabase_config_v1";

  const now = new Date();
  let state = {
    bn: false,
    dark: localStorage.getItem("sums-theme") === "dark",
    reports: loadJSON(STORAGE_REPORTS, []),
    thresholds: { ...DEFAULT_THRESHOLDS, ...loadJSON(STORAGE_THRESHOLDS, {}) },
    lots: [],
    editingId: null,
    sortField: "period",
    sortAsc: false,
    page: 1,
    pageSize: 10,
    charts: {},
    supabase: null,
  };

  const $ = (id) => document.getElementById(id);

  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJSON(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {
      // ignore quota errors
    }
  }

  function toast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.add("hidden"), 3200);
  }

  const num = (v) => {
    if (v === "" || v === null || v === undefined) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };

  const safeDiv = (a, b) => (a === null || b === null || b <= 0 || !Number.isFinite(a / b) ? null : a / b);
  const fmt = (v, d = 2) => (v === null || v === undefined || !Number.isFinite(v) ? "N/A" : v.toLocaleString("en", { minimumFractionDigits: d, maximumFractionDigits: d }));
  const bdt = (v) => (v === null || v === undefined || !Number.isFinite(v) ? "N/A" : "৳ " + fmt(v));
  const makeId = (g, y, m) => `${g}_${y}_${String(m).padStart(2, "0")}`;

  // ── Core Calculation Engine (12 International Formulas) ──
  function calcWeightedPrice(lots, fallbackPrice) {
    let totalQty = 0;
    let totalVal = 0;
    for (const lot of lots || []) {
      const q = Number(lot.qty) || 0;
      const p = Number(lot.unit_price) || 0;
      if (q > 0 && p >= 0) {
        totalQty += q;
        totalVal += q * p;
      }
    }
    return totalQty > 0 ? { totalQty, weightedPrice: totalVal / totalQty } : { totalQty: 0, weightedPrice: num(fallbackPrice) };
  }

  function calculateMetrics(r) {
    const warnings = [];
    let hours = null;
    const hO = num(r.hour_opening), hC = num(r.hour_closing);
    const mH = num(r.manual_hours), mM = num(r.manual_minutes);

    if (mM !== null && (mM < 0 || mM > 59)) warnings.push("Manual minutes must be between 0 and 59.");
    if (hO !== null && hC !== null) {
      if (hC < hO && !r.meter_reset) {
        warnings.push("Closing hour meter is lower than opening reading.");
      } else if (hC >= hO) {
        hours = hC - hO;
      } else if (r.meter_reset && (mH !== null || mM !== null)) {
        hours = (mH || 0) + Math.min(59, Math.max(0, mM || 0)) / 60;
      }
    } else if (mH !== null || mM !== null) {
      hours = (mH || 0) + Math.min(59, Math.max(0, mM || 0)) / 60;
    }

    const ps = calcWeightedPrice(r.purchases, r.diesel_price);
    const purchased = ps.totalQty > 0 ? ps.totalQty : Math.max(0, Number(r.fuel_purchased) || 0);
    const tIn = Math.max(0, num(r.transfer_in) || 0);
    const tOut = Math.max(0, num(r.transfer_out) || 0);
    const fuelAdded = purchased + tIn - tOut;
    const rawConsumed = Math.max(0, Number(r.opening_fuel) || 0) + fuelAdded - Math.max(0, Number(r.closing_fuel) || 0);
    let fuelUsed = rawConsumed;
    if (rawConsumed < 0) {
      warnings.push(`Negative fuel consumed (${rawConsumed.toFixed(2)} L). Verify tank readings.`);
      fuelUsed = null;
    }

    const lph = hours && hours > 0 ? safeDiv(fuelUsed, hours) : null;

    let kwh = null;
    const kO = num(r.kwh_opening), kC = num(r.kwh_closing);
    const mult = (num(r.kwh_multiplier) || 1) > 0 ? (num(r.kwh_multiplier) || 1) : 1;
    const mKwh = num(r.manual_kwh);
    if (kO !== null && kC !== null) {
      if (kC < kO && !r.meter_reset) {
        warnings.push("Closing kWh meter is lower than opening reading.");
      } else if (kC >= kO) {
        kwh = (kC - kO) * mult;
      } else if (r.meter_reset && mKwh !== null) {
        kwh = mKwh;
      }
    } else if (mKwh !== null) {
      kwh = mKwh;
    }

    const sfc = kwh && kwh > 0 ? safeDiv(fuelUsed, kwh) : null;
    const sfcMl = sfc !== null ? sfc * 1000 : null;
    const kwhPerL = fuelUsed && fuelUsed > 0 ? safeDiv(kwh, fuelUsed) : null;
    const avgKw = hours && hours > 0 ? safeDiv(kwh, hours) : null;
    const ratedKw = r.capacity_kva > 0 && r.rated_pf > 0 ? r.capacity_kva * r.rated_pf : null;
    const loadPct = avgKw !== null && ratedKw ? (avgKw / ratedKw) * 100 : null;
    if (loadPct !== null && loadPct > 100) warnings.push(`Load ${loadPct.toFixed(1)}% exceeds 100% rated capacity.`);

    const price = ps.weightedPrice;
    const totalCost = fuelUsed !== null && price !== null ? fuelUsed * price : null;
    const costPerHr = hours && hours > 0 ? safeDiv(totalCost, hours) : null;
    const costPerKwh = kwh && kwh > 0 ? safeDiv(totalCost, kwh) : null;
    const starts = num(r.total_starts);
    const avgStart = hours !== null && starts && starts > 0 ? hours / starts : null;

    return { hours, fuelAdded, fuelUsed, lph, kwh, sfc, sfcMl, kwhPerL, avgKw, ratedKw, loadPct, price, totalCost, costPerHr, costPerKwh, avgStart, warnings };
  }

  function evaluateAlert(r, m) {
    if (m.warnings.length) return { status: "Data Review Required", cls: "badge-review", reasons: m.warnings };
    const th = state.thresholds[r.generator_id] || DEFAULT_THRESHOLDS["gen-300"];
    const wr = th.warning_ratio || 0.85;
    let high = false, warn = false;
    const reasons = [];
    if (m.lph !== null && th.max_lph && m.lph > th.max_lph) { high = true; reasons.push(`L/h (${fmt(m.lph)}) > max (${th.max_lph}).`); }
    else if (m.lph !== null && th.max_lph && m.lph >= th.max_lph * wr) { warn = true; reasons.push(`L/h (${fmt(m.lph)}) near limit.`); }
    if (m.lph !== null && th.min_lph && m.lph < th.min_lph && (m.hours || 0) > 0) { warn = true; reasons.push(`Unusually low L/h (${fmt(m.lph)}).`); }
    if (m.sfc !== null && th.max_sfc && m.sfc > th.max_sfc) { high = true; reasons.push(`SFC (${fmt(m.sfc, 3)}) > max (${th.max_sfc}).`); }
    if (m.kwhPerL !== null && th.min_kwh_per_l && m.kwhPerL < th.min_kwh_per_l) { warn = true; reasons.push(`Efficiency (${fmt(m.kwhPerL)}) below target.`); }
    if (m.loadPct !== null && th.max_load_pct && m.loadPct > th.max_load_pct) { warn = true; reasons.push(`Load ${fmt(m.loadPct, 1)}% > alert limit.`); }
    if (high) return { status: "High Consumption", cls: "badge-high", reasons };
    if (warn) return { status: "Warning", cls: "badge-warning", reasons };
    return { status: "Normal", cls: "badge-normal", reasons: ["Within configured limits."] };
  }

  // Weighted aggregation (never averages monthly ratios)
  function aggregate(rows) {
    let hrs = 0, added = 0, fuel = 0, kwh = 0, cost = 0, fuelCostBase = 0;
    let fWithH = 0, hWithF = 0, hWithK = 0, kWithF = 0, fWithK = 0, cWithH = 0, hWithC = 0, cWithK = 0, kWithC = 0, ratedKwHrs = 0;
    for (const r of rows) {
      const m = calculateMetrics(r);
      added += m.fuelAdded;
      if (m.hours > 0) { hrs += m.hours; if (m.ratedKw) ratedKwHrs += m.ratedKw * m.hours; }
      if (m.fuelUsed !== null && m.fuelUsed >= 0) fuel += m.fuelUsed;
      if (m.kwh !== null && m.kwh >= 0) kwh += m.kwh;
      if (m.totalCost !== null && m.fuelUsed > 0) { cost += m.totalCost; fuelCostBase += m.fuelUsed; }
      if (m.fuelUsed !== null && m.hours > 0) { fWithH += m.fuelUsed; hWithF += m.hours; }
      if (m.kwh !== null && m.hours > 0) hWithK += m.hours;
      if (m.kwh > 0 && m.fuelUsed > 0) { kWithF += m.kwh; fWithK += m.fuelUsed; }
      if (m.totalCost !== null && m.hours > 0) { cWithH += m.totalCost; hWithC += m.hours; }
      if (m.totalCost !== null && m.kwh > 0) { cWithK += m.totalCost; kWithC += m.kwh; }
    }
    return {
      count: rows.length, hrs, added, fuel, kwh, cost,
      lph: hWithF > 0 ? safeDiv(fWithH, hWithF) : null,
      sfc: kWithF > 0 ? safeDiv(fWithK, kWithF) : null,
      kwhPerL: fWithK > 0 ? safeDiv(kWithF, fWithK) : null,
      avgKw: hWithK > 0 ? safeDiv(kwh, hWithK) : null,
      loadPct: ratedKwHrs > 0 ? (kwh / ratedKwHrs) * 100 : null,
      avgPrice: fuelCostBase > 0 ? cost / fuelCostBase : null,
      costPerHr: hWithC > 0 ? safeDiv(cWithH, hWithC) : null,
      costPerKwh: kWithC > 0 ? safeDiv(cWithK, kWithC) : null,
    };
  }

  // ── Filtering ──
  function getFiltered() {
    const g = $("filterGen").value;
    const mode = $("periodMode").value;
    const yr = Number($("filterYear").value);
    const mo = Number($("filterMonth").value);
    const q = Number($("filterQuarter").value);
    const h = Number($("filterHalf").value);
    const s = $("rangeStart").value;
    const e = $("rangeEnd").value;
    return state.reports.filter((r) => {
      if (g !== "all" && r.generator_id !== g) return false;
      const ym = `${r.report_year}-${String(r.report_month).padStart(2, "0")}`;
      if (mode === "monthly") return r.report_year === yr && r.report_month === mo;
      if (mode === "quarterly") return r.report_year === yr && Math.ceil(r.report_month / 3) === q;
      if (mode === "half") return r.report_year === yr && (r.report_month <= 6 ? 1 : 2) === h;
      if (mode === "yearly") return r.report_year === yr;
      if (mode === "custom") return (!s || ym >= s) && (!e || ym <= e);
      return true;
    });
  }

  // ── Charts (10 Chart.js instances) ──
  function drawChart(canvasId, type, labels, datasets) {
    const ctx = $(canvasId);
    if (!ctx || typeof Chart === "undefined") return;
    if (state.charts[canvasId]) state.charts[canvasId].destroy();
    state.charts[canvasId] = new Chart(ctx, {
      type,
      data: { labels, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: datasets.length > 1 } },
        scales: { y: { beginAtZero: true } },
      },
    });
  }

  function renderDashboard() {
    const rows = getFiltered();
    const agg = aggregate(rows);

    const kpis = [
      ["Total Running Hours", `${fmt(agg.hrs)} h`, `${agg.count} monthly reports`],
      ["Total Fuel Used", `${fmt(agg.fuel)} L`, `Added: ${fmt(agg.added)} L`],
      ["Weighted L/h", agg.lph !== null ? `${fmt(agg.lph)} L/h` : "N/A", "Total fuel ÷ total hrs"],
      ["Total Energy (kWh)", `${fmt(agg.kwh)} kWh`, `Avg Load: ${fmt(agg.avgKw)} kW`],
      ["Weighted SFC", agg.sfc !== null ? `${fmt(agg.sfc, 3)} L/kWh` : "N/A", agg.sfc !== null ? `${fmt(agg.sfc * 1000, 0)} mL/kWh` : "N/A"],
      ["Efficiency (kWh/L)", agg.kwhPerL !== null ? `${fmt(agg.kwhPerL)} kWh/L` : "N/A", agg.loadPct !== null ? `Load: ${fmt(agg.loadPct, 1)}%` : "Load: N/A"],
      ["Total Fuel Cost", bdt(agg.cost), agg.avgPrice !== null ? `${bdt(agg.avgPrice)}/L` : "Price: N/A"],
      ["Cost / kWh", bdt(agg.costPerKwh), agg.costPerHr !== null ? `${bdt(agg.costPerHr)}/h` : "N/A"],
    ];
    $("kpiGrid").innerHTML = kpis.map(([l, v, s]) => `<div class="kpi-card"><div class="label">${l}</div><div class="value">${v}</div><div class="sub">${s}</div></div>`).join("");

    const cards = PRESETS.map((p) => {
      const a = aggregate(rows.filter((r) => r.generator_id === p.id));
      return `<div class="card"><h3>${p.name}</h3><p class="muted">${p.metered ? "kWh Metered" : "Manual kWh"} · ${p.kva * p.pf} kW</p><div class="summary-kv"><span>Hours</span><strong>${fmt(a.hrs)} h</strong><span>Fuel Used</span><strong>${fmt(a.fuel)} L</strong><span>L/h · SFC</span><strong>${fmt(a.lph)} · ${fmt(a.sfc, 3)}</strong><span>Total Cost</span><strong>${bdt(a.cost)}</strong></div></div>`;
    });
    cards.push(`<div class="card"><h3>Combined Summary</h3><p class="muted">750 kVA Total Fleet</p><div class="summary-kv"><span>Hours</span><strong>${fmt(agg.hrs)} h</strong><span>Fuel Used</span><strong>${fmt(agg.fuel)} L</strong><span>kWh/L · Load</span><strong>${fmt(agg.kwhPerL)} · ${agg.loadPct !== null ? fmt(agg.loadPct, 1) + "%" : "N/A"}</strong><span>Total Cost</span><strong>${bdt(agg.cost)}</strong></div></div>`);
    $("generatorSummaryGrid").innerHTML = cards.join("");

    // Monthly time series
    const buckets = new Map();
    for (const r of rows) {
      const ym = `${r.report_year}-${String(r.report_month).padStart(2, "0")}`;
      if (!buckets.has(ym)) buckets.set(ym, { label: `${M_SHORT[r.report_month - 1]} ${r.report_year}`, rows: [] });
      buckets.get(ym).rows.push(r);
    }
    const series = Array.from(buckets.entries()).sort((a, b) => a[0].localeCompare(b[0])).map(([, v]) => ({ label: v.label, a: aggregate(v.rows) }));
    const labels = series.map((x) => x.label);

    drawChart("chartFuel", "line", labels, [{ label: "Fuel (L)", data: series.map((x) => x.a.fuel), borderColor: "#00994d", tension: 0.25 }]);
    drawChart("chartHours", "bar", labels, [{ label: "Hours", data: series.map((x) => x.a.hrs), backgroundColor: "#0284c7" }]);
    drawChart("chartLph", "line", labels, [{ label: "L/h", data: series.map((x) => x.a.lph), borderColor: "#d97706", spanGaps: true }]);
    drawChart("chartSfc", "line", labels, [{ label: "SFC (L/kWh)", data: series.map((x) => x.a.sfc), borderColor: "#dc2626", spanGaps: true }]);
    drawChart("chartKwh", "bar", labels, [{ label: "kWh", data: series.map((x) => x.a.kwh), backgroundColor: "#059669" }]);
    drawChart("chartCost", "bar", labels, [{ label: "Cost (BDT)", data: series.map((x) => x.a.cost), backgroundColor: "#05402e" }]);
    drawChart("chartLoad", "line", labels, [{ label: "Load %", data: series.map((x) => x.a.loadPct), borderColor: "#7c3aed", spanGaps: true }]);

    const genLabels = PRESETS.map((p) => `${p.kva} kVA`);
    const genAggs = PRESETS.map((p) => aggregate(rows.filter((r) => r.generator_id === p.id)));
    drawChart("chartGenFuel", "bar", genLabels, [{ label: "Fuel (L)", data: genAggs.map((a) => a.fuel), backgroundColor: "#00994d" }]);
    drawChart("chartGenEff", "bar", genLabels, [
      { label: "kWh/L", data: genAggs.map((a) => a.kwhPerL || 0), backgroundColor: "#0284c7" },
      { label: "SFC (L/kWh)", data: genAggs.map((a) => a.sfc || 0), backgroundColor: "#d97706" },
    ]);

    const byYear = new Map();
    state.reports.forEach((r) => {
      if (!byYear.has(r.report_year)) byYear.set(r.report_year, []);
      byYear.get(r.report_year).push(r);
    });
    const yrEntries = Array.from(byYear.entries()).sort((a, b) => a[0] - b[0]);
    drawChart("chartYearlyCost", "bar", yrEntries.map(([y]) => String(y)), [
      { label: "Cost (BDT)", data: yrEntries.map(([, rs]) => aggregate(rs).cost), backgroundColor: "#05402e" },
      { label: "Fuel (L)", data: yrEntries.map(([, rs]) => aggregate(rs).fuel), backgroundColor: "#8dc63f" },
    ]);
  }

  // ── Table ──
  function renderTable() {
    const q = $("tblSearch").value.trim().toLowerCase();
    const sf = $("tblStatusFilter").value;
    const genF = $("filterGen").value;
    const enriched = state.reports.map((r) => {
      const m = calculateMetrics(r);
      const a = evaluateAlert(r, m);
      return { r, m, a };
    }).filter(({ r, a }) => {
      if (genF !== "all" && r.generator_id !== genF) return false;
      if (sf !== "all" && a.status !== sf) return false;
      if (!q) return true;
      return r.generator_name.toLowerCase().includes(q) || MONTHS[r.report_month - 1].toLowerCase().includes(q) || String(r.report_year).includes(q) || (r.remarks || "").toLowerCase().includes(q);
    });

    enriched.sort((x, y) => {
      let c = 0;
      const f = state.sortField;
      if (f === "period") c = (x.r.report_year * 100 + x.r.report_month) - (y.r.report_year * 100 + y.r.report_month);
      else if (f === "generator") c = x.r.capacity_kva - y.r.capacity_kva;
      else if (f === "hours") c = (x.m.hours ?? -1) - (y.m.hours ?? -1);
      else if (f === "fuel") c = (x.m.fuelUsed ?? -1) - (y.m.fuelUsed ?? -1);
      else if (f === "lph") c = (x.m.lph ?? -1) - (y.m.lph ?? -1);
      else if (f === "kwh") c = (x.m.kwh ?? -1) - (y.m.kwh ?? -1);
      else if (f === "sfc") c = (x.m.sfc ?? -1) - (y.m.sfc ?? -1);
      else if (f === "cost") c = (x.m.totalCost ?? -1) - (y.m.totalCost ?? -1);
      return state.sortAsc ? c : -c;
    });

    const pages = Math.max(1, Math.ceil(enriched.length / state.pageSize));
    if (state.page > pages) state.page = pages;
    const slice = enriched.slice((state.page - 1) * state.pageSize, state.page * state.pageSize);
    $("tblCount").textContent = `${enriched.length} records`;
    $("pageLabel").textContent = `${state.page} / ${pages}`;

    $("reportsTbody").innerHTML = slice.length ? slice.map(({ r, m, a }, i) => `
      <tr>
        <td>${(state.page - 1) * state.pageSize + i + 1}</td>
        <td>${M_SHORT[r.report_month - 1]} ${r.report_year}</td>
        <td>${escapeHtml(r.generator_name)}</td>
        <td>${r.capacity_kva}</td>
        <td>${fmt(m.hours)}</td>
        <td>${fmt(r.opening_fuel)}</td>
        <td>${fmt(m.fuelAdded)}</td>
        <td>${fmt(r.closing_fuel)}</td>
        <td><strong>${fmt(m.fuelUsed)}</strong></td>
        <td>${fmt(m.lph)}</td>
        <td>${fmt(m.kwh)}</td>
        <td>${fmt(m.sfc, 3)}</td>
        <td>${fmt(m.kwhPerL)}</td>
        <td>${fmt(m.avgKw)}</td>
        <td>${m.loadPct !== null ? fmt(m.loadPct, 1) + "%" : "N/A"}</td>
        <td>${fmt(m.price)}</td>
        <td><strong>${fmt(m.totalCost)}</strong></td>
        <td>${fmt(m.costPerKwh)}</td>
        <td><span class="badge ${a.cls}">${a.status}</span></td>
        <td>${escapeHtml(r.remarks || "—")}</td>
        <td class="no-print">
          <button type="button" class="btn-outline" data-edit="${r.id}">Edit</button>
          <button type="button" class="btn-danger" data-del="${r.id}">Del</button>
        </td>
      </tr>`).join("") : `<tr><td colspan="21" style="text-align:center;padding:1.5rem">No monthly reports found.</td></tr>`;

    $("reportsTbody").querySelectorAll("[data-edit]").forEach((b) => b.addEventListener("click", () => editReport(b.dataset.edit)));
    $("reportsTbody").querySelectorAll("[data-del]").forEach((b) => b.addEventListener("click", () => deleteReport(b.dataset.del)));
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  // ── Alerts & Thresholds ──
  function renderAlerts() {
    const items = state.reports.map((r) => ({ r, m: calculateMetrics(r), a: evaluateAlert(r, calculateMetrics(r)) })).filter((x) => x.a.status !== "Normal");
    $("alertsList").innerHTML = items.length ? items.map(({ r, a }) => `
      <div class="alert-item">
        <div><strong>${escapeHtml(r.generator_name)} — ${M_SHORT[r.report_month - 1]} ${r.report_year}</strong><div class="muted">${a.reasons.map(escapeHtml).join(" · ")}</div></div>
        <span class="badge ${a.cls}">${a.status}</span>
      </div>`).join("") : `<p class="muted" style="margin-top:0.5rem">All saved reports are within configured thresholds.</p>`;

    $("thresholdsGrid").innerHTML = PRESETS.map((p) => {
      const th = state.thresholds[p.id] || DEFAULT_THRESHOLDS[p.id];
      return `<div class="card"><h3>${p.name}</h3><div class="form-grid single" style="margin-top:0.6rem">
        <label><span>Max L/h</span><input type="number" step="0.1" data-th="${p.id}" data-k="max_lph" value="${th.max_lph ?? ""}" /></label>
        <label><span>Min L/h</span><input type="number" step="0.1" data-th="${p.id}" data-k="min_lph" value="${th.min_lph ?? ""}" /></label>
        <label><span>Max SFC (L/kWh)</span><input type="number" step="0.01" data-th="${p.id}" data-k="max_sfc" value="${th.max_sfc ?? ""}" /></label>
        <label><span>Min kWh/L</span><input type="number" step="0.1" data-th="${p.id}" data-k="min_kwh_per_l" value="${th.min_kwh_per_l ?? ""}" /></label>
        <label><span>Max Load %</span><input type="number" step="1" data-th="${p.id}" data-k="max_load_pct" value="${th.max_load_pct ?? ""}" /></label>
        <button type="button" class="btn-primary" data-save-th="${p.id}">Save Limits</button>
      </div></div>`;
    }).join("");

    $("thresholdsGrid").querySelectorAll("[data-save-th]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const gid = btn.dataset.saveTh;
        const next = { ...state.thresholds[gid] };
        $("thresholdsGrid").querySelectorAll(`[data-th="${gid}"]`).forEach((inp) => {
          next[inp.dataset.k] = num(inp.value);
        });
        state.thresholds[gid] = next;
        saveJSON(STORAGE_THRESHOLDS, state.thresholds);
        toast(`Saved alert thresholds for ${gid}.`);
        renderAlerts();
        renderTable();
      });
    });
  }

  // ── Entry Form & Lots ──
  function readForm() {
    const genId = $("inGen").value;
    const preset = PRESETS.find((p) => p.id === genId) || PRESETS[1];
    const ps = calcWeightedPrice(state.lots, num($("inPrice").value));
    return {
      id: makeId(genId, Number($("inYear").value), Number($("inMonth").value)),
      generator_id: genId,
      generator_name: preset.name,
      capacity_kva: Number($("inKva").value) || preset.kva,
      rated_pf: Number($("inPf").value) || 0.8,
      fuel_type: $("inFuelType").value || "Diesel",
      report_year: Number($("inYear").value) || now.getFullYear(),
      report_month: Number($("inMonth").value) || now.getMonth() + 1,
      opening_fuel: Math.max(0, Number($("inFuelOpen").value) || 0),
      fuel_purchased: ps.totalQty > 0 ? Number(ps.totalQty.toFixed(2)) : Math.max(0, Number($("inFuelBuy").value) || 0),
      transfer_in: num($("inTransferIn").value),
      transfer_out: num($("inTransferOut").value),
      closing_fuel: Math.max(0, Number($("inFuelClose").value) || 0),
      diesel_price: ps.totalQty > 0 && ps.weightedPrice !== null ? Number(ps.weightedPrice.toFixed(2)) : num($("inPrice").value),
      purchases: state.lots.filter((l) => Number(l.qty) > 0),
      hour_opening: num($("inHourOpen").value),
      hour_closing: num($("inHourClose").value),
      manual_hours: num($("inManHours").value),
      manual_minutes: num($("inManMins").value),
      total_starts: num($("inStarts").value),
      testing_hours: num($("inTestHours").value),
      kwh_opening: num($("inKwhOpen").value),
      kwh_closing: num($("inKwhClose").value),
      kwh_multiplier: num($("inMult").value) || 1,
      manual_kwh: num($("inManKwh").value),
      actual_avg_pf: num($("inActualPf").value),
      meter_reset: $("inMeterReset").checked,
      remarks: $("inRemarks").value.trim(),
    };
  }

  function renderLots() {
    $("lotsContainer").innerHTML = state.lots.map((l, i) => `
      <div class="lot-row">
        <input type="number" step="0.01" min="0" placeholder="Qty (L)" data-li="${i}" data-lk="qty" value="${l.qty || ""}" />
        <input type="number" step="0.01" min="0" placeholder="Price/L" data-li="${i}" data-lk="unit_price" value="${l.unit_price || ""}" />
        <input type="text" placeholder="Supplier" data-li="${i}" data-lk="supplier" value="${escapeHtml(l.supplier || "")}" />
        <input type="date" data-li="${i}" data-lk="date" value="${l.date || ""}" />
        <button type="button" class="btn-danger" data-lrem="${i}">×</button>
      </div>`).join("");
    $("lotsContainer").querySelectorAll("input").forEach((inp) => inp.addEventListener("input", () => {
      const idx = Number(inp.dataset.li);
      state.lots[idx][inp.dataset.lk] = inp.type === "number" ? Number(inp.value) || 0 : inp.value;
      updateLivePreview();
    }));
    $("lotsContainer").querySelectorAll("[data-lrem]").forEach((b) => b.addEventListener("click", () => {
      state.lots.splice(Number(b.dataset.lrem), 1);
      renderLots();
      updateLivePreview();
    }));
  }

  function updateLivePreview() {
    const r = readForm();
    const ps = calcWeightedPrice(state.lots, num($("inPrice").value));
    if (ps.totalQty > 0) {
      $("inFuelBuy").value = ps.totalQty.toFixed(2);
      if (ps.weightedPrice !== null) $("inPrice").value = ps.weightedPrice.toFixed(2);
    }
    const m = calculateMetrics(r);
    const a = evaluateAlert(r, m);
    $("liveStatusBadge").className = `badge ${a.cls}`;
    $("liveStatusBadge").textContent = a.status;
    $("liveMetricsGrid").innerHTML = [
      ["Running Hours", m.hours !== null ? `${fmt(m.hours)} h` : "N/A"],
      ["Fuel Consumed", m.fuelUsed !== null ? `${fmt(m.fuelUsed)} L` : "N/A"],
      ["L/h", m.lph !== null ? `${fmt(m.lph)} L/h` : "N/A"],
      ["Energy (kWh)", m.kwh !== null ? `${fmt(m.kwh)} kWh` : "N/A"],
      ["SFC (L/kWh)", fmt(m.sfc, 3)],
      ["SFC (mL/kWh)", fmt(m.sfcMl, 0)],
      ["kWh/L", fmt(m.kwhPerL)],
      ["Avg Load (kW)", fmt(m.avgKw)],
      ["Load %", m.loadPct !== null ? `${fmt(m.loadPct)}%` : "N/A"],
      ["Total Cost", bdt(m.totalCost)],
      ["Cost / Hour", bdt(m.costPerHr)],
      ["Cost / kWh", bdt(m.costPerKwh)],
    ].map(([k, v]) => `<div class="preview-item"><div class="k">${k}</div><div class="v">${v}</div></div>`).join("");
    $("liveReasons").innerHTML = a.reasons.map((x) => `<li>${escapeHtml(x)}</li>`).join("");
    if (!state.editingId) saveJSON(STORAGE_DRAFT, r);
  }

  function editReport(id) {
    const r = state.reports.find((x) => x.id === id);
    if (!r) return;
    state.editingId = id;
    $("formTitle").textContent = `Edit Report — ${r.generator_name} (${M_SHORT[r.report_month - 1]} ${r.report_year})`;
    $("inMonth").value = r.report_month;
    $("inYear").value = r.report_year;
    $("inGen").value = r.generator_id;
    $("inKva").value = r.capacity_kva;
    $("inPf").value = r.rated_pf;
    $("inFuelType").value = r.fuel_type;
    $("inFuelOpen").value = r.opening_fuel;
    $("inFuelBuy").value = r.fuel_purchased;
    $("inFuelClose").value = r.closing_fuel;
    $("inTransferIn").value = r.transfer_in ?? "";
    $("inTransferOut").value = r.transfer_out ?? "";
    $("inPrice").value = r.diesel_price ?? "";
    $("inHourOpen").value = r.hour_opening ?? "";
    $("inHourClose").value = r.hour_closing ?? "";
    $("inManHours").value = r.manual_hours ?? "";
    $("inManMins").value = r.manual_minutes ?? "";
    $("inStarts").value = r.total_starts ?? "";
    $("inTestHours").value = r.testing_hours ?? "";
    $("inKwhOpen").value = r.kwh_opening ?? "";
    $("inKwhClose").value = r.kwh_closing ?? "";
    $("inMult").value = r.kwh_multiplier ?? 1;
    $("inManKwh").value = r.manual_kwh ?? "";
    $("inActualPf").value = r.actual_avg_pf ?? "";
    $("inMeterReset").checked = Boolean(r.meter_reset);
    $("inRemarks").value = r.remarks || "";
    state.lots = Array.isArray(r.purchases) ? r.purchases.map((x) => ({ ...x })) : [];
    renderLots();
    updateLivePreview();
    switchTab("entry");
  }

  function deleteReport(id) {
    if (!confirm(`Delete report ${id}?`)) return;
    state.reports = state.reports.filter((x) => x.id !== id);
    saveJSON(STORAGE_REPORTS, state.reports);
    refreshAll();
    toast("Report deleted.");
  }

  // ── Exports & Imports ──
  function exportExcel(rows, filename) {
    if (typeof XLSX === "undefined") return toast("Excel library failed to load.");
    const data = rows.map((r, i) => {
      const m = calculateMetrics(r);
      const a = evaluateAlert(r, m);
      return {
        "SL No.": i + 1, Month: MONTHS[r.report_month - 1], Year: r.report_year,
        Generator: r.generator_name, "Capacity (kVA)": r.capacity_kva,
        "Running Hours": m.hours !== null ? Number(m.hours.toFixed(2)) : "N/A",
        "Opening Fuel (L)": r.opening_fuel, "Fuel Added (L)": Number(m.fuelAdded.toFixed(2)),
        "Closing Fuel (L)": r.closing_fuel, "Fuel Used (L)": m.fuelUsed !== null ? Number(m.fuelUsed.toFixed(2)) : "N/A",
        "L/h": m.lph !== null ? Number(m.lph.toFixed(2)) : "N/A",
        "Generated Energy (kWh)": m.kwh !== null ? Number(m.kwh.toFixed(2)) : "N/A",
        "SFC (L/kWh)": m.sfc !== null ? Number(m.sfc.toFixed(3)) : "N/A",
        "kWh/L": m.kwhPerL !== null ? Number(m.kwhPerL.toFixed(2)) : "N/A",
        "Avg Load (kW)": m.avgKw !== null ? Number(m.avgKw.toFixed(2)) : "N/A",
        "Load (%)": m.loadPct !== null ? Number(m.loadPct.toFixed(2)) : "N/A",
        "Diesel Price (BDT/L)": m.price !== null ? Number(m.price.toFixed(2)) : "N/A",
        "Total Fuel Cost (BDT)": m.totalCost !== null ? Number(m.totalCost.toFixed(2)) : "N/A",
        "Fuel Cost (BDT/kWh)": m.costPerKwh !== null ? Number(m.costPerKwh.toFixed(2)) : "N/A",
        Status: a.status, Remarks: r.remarks || "",
      };
    });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data), "Monthly Reports");
    XLSX.writeFile(wb, filename);
    toast(`Downloaded ${filename}`);
  }

  function exportPdf() {
    if (!window.jspdf) return toast("PDF library failed to load.");
    const rows = getFiltered();
    const doc = new window.jspdf.jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    doc.setFontSize(14);
    doc.text("SUMS — Monthly Generator Fuel & Performance Report", 14, 15);
    doc.setFontSize(9);
    let y = 26;
    rows.slice(0, 35).forEach((r) => {
      const m = calculateMetrics(r);
      doc.text(`${M_SHORT[r.report_month - 1]} ${r.report_year} | ${r.capacity_kva} kVA | ${fmt(m.hours)} h | ${fmt(m.fuelUsed)} L | ${fmt(m.lph)} L/h | ${fmt(m.kwh)} kWh | SFC ${fmt(m.sfc, 3)} | BDT ${fmt(m.totalCost)}`, 14, y);
      y += 5.5;
    });
    doc.save("SUMS_Monthly_Generator_Report.pdf");
    toast("PDF exported.");
  }

  // ── Automated Unit Test ──
  function runUnitTest() {
    const sample = {
      generator_id: "gen-300", generator_name: "Generator 02 (300 kVA)", capacity_kva: 300, rated_pf: 0.8,
      opening_fuel: 200, fuel_purchased: 100, transfer_in: 0, transfer_out: 0, closing_fuel: 180, diesel_price: 105,
      hour_opening: 1000, hour_closing: 1010, kwh_opening: 15000, kwh_closing: 15400, kwh_multiplier: 1,
    };
    const m = calculateMetrics(sample);
    const close = (a, b, tol = 0.01) => a !== null && Math.abs(a - b) <= tol;
    const checks = [
      ["Total Running Hours", "10.00 h", `${fmt(m.hours)} h`, close(m.hours, 10)],
      ["Total Fuel Consumed", "120.00 L", `${fmt(m.fuelUsed)} L`, close(m.fuelUsed, 120)],
      ["L/h", "12.00 L/h", `${fmt(m.lph)} L/h`, close(m.lph, 12)],
      ["Generated Energy", "400.00 kWh", `${fmt(m.kwh)} kWh`, close(m.kwh, 400)],
      ["SFC (L/kWh)", "0.30 L/kWh", `${fmt(m.sfc)} L/kWh`, close(m.sfc, 0.3)],
      ["SFC (mL/kWh)", "300.00 mL/kWh", `${fmt(m.sfcMl)} mL/kWh`, close(m.sfcMl, 300)],
      ["kWh/L", "3.33 kWh/L", `${fmt(m.kwhPerL)} kWh/L`, close(m.kwhPerL, 3.3333)],
      ["Average Load", "40.00 kW", `${fmt(m.avgKw)} kW`, close(m.avgKw, 40)],
      ["Load %", "16.67%", `${fmt(m.loadPct)}%`, close(m.loadPct, 16.6667)],
      ["Total Fuel Cost", "12,600.00 BDT", `${fmt(m.totalCost)} BDT`, close(m.totalCost, 12600)],
      ["Cost / Hour", "1,260.00 BDT/h", `${fmt(m.costPerHr)} BDT/h`, close(m.costPerHr, 1260)],
      ["Cost / kWh", "31.50 BDT/kWh", `${fmt(m.costPerKwh)} BDT/kWh`, close(m.costPerKwh, 31.5)],
    ];
    const passCount = checks.filter((c) => c[3]).length;
    $("unitTestResult").innerHTML = `<p style="font-weight:700;margin:0.6rem 0">${passCount} / ${checks.length} checks PASSED</p>
      <table><thead><tr><th>Metric</th><th>Expected</th><th>Actual</th><th>Result</th></tr></thead><tbody>
      ${checks.map(([k, e, a, ok]) => `<tr><td>${k}</td><td>${e}</td><td><strong>${a}</strong></td><td>${ok ? "PASS" : "FAIL"}</td></tr>`).join("")}
      </tbody></table>`;
  }

  // ── Optional Supabase Sync ──
  function initSupabaseFromStorage() {
    const cfg = loadJSON(STORAGE_SB, null);
    if (!cfg || !cfg.url || !cfg.key || !window.supabase) return null;
    $("sbUrl").value = cfg.url;
    $("sbKey").value = cfg.key;
    try {
      return window.supabase.createClient(cfg.url, cfg.key);
    } catch {
      return null;
    }
  }

  async function syncSupabase() {
    if (!state.supabase) return toast("Configure Supabase URL & public anon key first.");
    const { data, error } = await state.supabase.from("monthly_generator_reports").select("*").order("report_year", { ascending: false }).order("report_month", { ascending: false });
    if (error) return toast(`Supabase sync error: ${error.message}`);
    if (Array.isArray(data)) {
      state.reports = data.map((r) => ({ ...r, id: makeId(r.generator_id, r.report_year, r.report_month) }));
      saveJSON(STORAGE_REPORTS, state.reports);
      refreshAll();
      toast(`Synced ${data.length} reports from Supabase.`);
    }
  }

  // ── Navigation & Events ──
  function switchTab(tab) {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${tab}`));
    $("filterBar").classList.toggle("hidden", tab === "entry" || tab === "alerts");
    if (tab === "dashboard") renderDashboard();
  }

  function populateSelectors() {
    const years = new Set([now.getFullYear(), now.getFullYear() - 1]);
    state.reports.forEach((r) => years.add(r.report_year));
    $("filterYear").innerHTML = Array.from(years).sort((a, b) => b - a).map((y) => `<option value="${y}">${y}</option>`).join("");
    $("filterMonth").innerHTML = MONTHS.map((m, i) => `<option value="${i + 1}" ${i + 1 === now.getMonth() + 1 ? "selected" : ""}>${m}</option>`).join("");
    $("inMonth").innerHTML = MONTHS.map((m, i) => `<option value="${i + 1}" ${i + 1 === now.getMonth() + 1 ? "selected" : ""}>${m}</option>`).join("");
    $("inYear").value = now.getFullYear();
    $("inKva").value = 300;
    $("rangeStart").value = `${now.getFullYear()}-01`;
    $("rangeEnd").value = `${now.getFullYear()}-12`;
  }

  function syncFilterVisibility() {
    const m = $("periodMode").value;
    $("wrapYear").classList.toggle("hidden", m === "all" || m === "custom");
    $("wrapMonth").classList.toggle("hidden", m !== "monthly");
    $("wrapQuarter").classList.toggle("hidden", m !== "quarterly");
    $("wrapHalf").classList.toggle("hidden", m !== "half");
    $("wrapStart").classList.toggle("hidden", m !== "custom");
    $("wrapEnd").classList.toggle("hidden", m !== "custom");
  }

  function refreshAll() {
    populateSelectors();
    renderDashboard();
    renderTable();
    renderAlerts();
  }

  function bindEvents() {
    document.documentElement.classList.toggle("dark", state.dark);
    $("btnTheme").addEventListener("click", () => {
      state.dark = !state.dark;
      document.documentElement.classList.toggle("dark", state.dark);
      localStorage.setItem("sums-theme", state.dark ? "dark" : "light");
    });
    $("btnLang").addEventListener("click", () => {
      state.bn = !state.bn;
      $("btnLang").textContent = state.bn ? "English" : "বাংলা";
      document.querySelectorAll("[data-en]").forEach((el) => {
        el.textContent = state.bn ? el.dataset.bn : el.dataset.en;
      });
    });
    $("btnPrint").addEventListener("click", () => window.print());

    document.querySelectorAll(".tab-btn").forEach((b) => b.addEventListener("click", () => switchTab(b.dataset.tab)));
    ["filterGen", "periodMode", "filterYear", "filterMonth", "filterQuarter", "filterHalf", "rangeStart", "rangeEnd"].forEach((id) => {
      $(id).addEventListener("change", () => { syncFilterVisibility(); state.page = 1; renderDashboard(); renderTable(); });
    });

    $("inGen").addEventListener("change", () => {
      const p = PRESETS.find((x) => x.id === $("inGen").value);
      if (p) { $("inKva").value = p.kva; $("inPf").value = p.pf; }
      updateLivePreview();
    });
    $("entryForm").querySelectorAll("input, select, textarea").forEach((el) => el.addEventListener("input", updateLivePreview));
    $("btnAddLot").addEventListener("click", () => { state.lots.push({ qty: 0, unit_price: num($("inPrice").value) || 105, supplier: "", date: "" }); renderLots(); });
    $("btnResetForm").addEventListener("click", () => { state.editingId = null; state.lots = []; $("formTitle").textContent = "New Monthly Generator Report"; $("entryForm").reset(); $("inYear").value = now.getFullYear(); $("inKva").value = 300; renderLots(); updateLivePreview(); });

    $("entryForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const rec = readForm();
      const existsIdx = state.reports.findIndex((x) => x.id === rec.id);
      if (existsIdx >= 0 && state.editingId !== rec.id) {
        if (!confirm(`Report already exists for ${rec.generator_name} (${M_SHORT[rec.report_month - 1]} ${rec.report_year}). Overwrite?`)) return;
      }
      if (existsIdx >= 0) state.reports[existsIdx] = rec;
      else state.reports.push(rec);
      saveJSON(STORAGE_REPORTS, state.reports);

      if (state.supabase) {
        const { id, ...dbPayload } = rec;
        const { error } = await state.supabase.from("monthly_generator_reports").upsert(dbPayload, { onConflict: "generator_id,report_year,report_month" });
        if (error) toast(`Saved locally, Supabase error: ${error.message}`);
      }

      state.editingId = null;
      state.lots = [];
      localStorage.removeItem(STORAGE_DRAFT);
      toast(`Saved ${rec.generator_name} — ${M_SHORT[rec.report_month - 1]} ${rec.report_year}`);
      refreshAll();
      switchTab("reports");
    });

    $("tblSearch").addEventListener("input", () => { state.page = 1; renderTable(); });
    $("tblStatusFilter").addEventListener("change", () => { state.page = 1; renderTable(); });
    document.querySelectorAll("th.sortable").forEach((th) => th.addEventListener("click", () => {
      const f = th.dataset.sort;
      if (state.sortField === f) state.sortAsc = !state.sortAsc;
      else { state.sortField = f; state.sortAsc = false; }
      renderTable();
    }));
    $("btnPrevPage").addEventListener("click", () => { if (state.page > 1) { state.page--; renderTable(); } });
    $("btnNextPage").addEventListener("click", () => { state.page++; renderTable(); });

    $("btnExportXlsx").addEventListener("click", () => exportExcel(getFiltered(), "SUMS_Monthly_Generator_Reports.xlsx"));
    $("btnExportPdf").addEventListener("click", exportPdf);
    $("btnTplXlsx").addEventListener("click", () => {
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([{ generator_id: "gen-300", report_year: now.getFullYear(), report_month: now.getMonth() + 1, capacity_kva: 300, rated_pf: 0.8, opening_fuel: 200, fuel_purchased: 100, transfer_in: 0, transfer_out: 0, closing_fuel: 180, diesel_price: 105, hour_opening: 1000, hour_closing: 1010, kwh_opening: 15000, kwh_closing: 15400, kwh_multiplier: 1, meter_reset: false, remarks: "Sample row" }]), "Template");
      XLSX.writeFile(wb, "SUMS_Monthly_Template.xlsx");
    });
    $("btnTplCsv").addEventListener("click", () => {
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([{ generator_id: "gen-300", report_year: now.getFullYear(), report_month: now.getMonth() + 1, capacity_kva: 300, rated_pf: 0.8, opening_fuel: 200, fuel_purchased: 100, transfer_in: 0, transfer_out: 0, closing_fuel: 180, diesel_price: 105, hour_opening: 1000, hour_closing: 1010, kwh_opening: 15000, kwh_closing: 15400, kwh_multiplier: 1, meter_reset: false, remarks: "Sample row" }]), "Template");
      XLSX.writeFile(wb, "SUMS_Monthly_Template.csv", { bookType: "csv" });
    });
    $("importFile").addEventListener("change", async (e) => {
      const f = e.target.files[0];
      if (!f || typeof XLSX === "undefined") return;
      const wb = XLSX.read(await f.arrayBuffer());
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
      let ok = 0;
      rows.forEach((row) => {
        const p = PRESETS.find((x) => x.id === String(row.generator_id || "").trim());
        const yr = Number(row.report_year), mo = Number(row.report_month);
        if (!p || !yr || mo < 1 || mo > 12) return;
        const rec = {
          id: makeId(p.id, yr, mo), generator_id: p.id, generator_name: p.name,
          capacity_kva: Number(row.capacity_kva) || p.kva, rated_pf: Number(row.rated_pf) || 0.8, fuel_type: "Diesel",
          report_year: yr, report_month: mo, opening_fuel: Number(row.opening_fuel) || 0, fuel_purchased: Number(row.fuel_purchased) || 0,
          transfer_in: num(row.transfer_in), transfer_out: num(row.transfer_out), closing_fuel: Number(row.closing_fuel) || 0,
          diesel_price: num(row.diesel_price), purchases: [], hour_opening: num(row.hour_opening), hour_closing: num(row.hour_closing),
          manual_hours: num(row.manual_hours), manual_minutes: num(row.manual_minutes), total_starts: num(row.total_starts), testing_hours: num(row.testing_hours),
          kwh_opening: num(row.kwh_opening), kwh_closing: num(row.kwh_closing), kwh_multiplier: num(row.kwh_multiplier) || 1, manual_kwh: num(row.manual_kwh),
          actual_avg_pf: num(row.actual_avg_pf), meter_reset: Boolean(row.meter_reset), remarks: row.remarks || "",
        };
        const idx = state.reports.findIndex((x) => x.id === rec.id);
        if (idx >= 0) state.reports[idx] = rec; else state.reports.push(rec);
        ok++;
      });
      saveJSON(STORAGE_REPORTS, state.reports);
      e.target.value = "";
      refreshAll();
      toast(`Imported ${ok} monthly reports.`);
    });

    $("btnRunTest").addEventListener("click", runUnitTest);
    $("btnSaveSb").addEventListener("click", () => {
      const url = $("sbUrl").value.trim(), key = $("sbKey").value.trim();
      if (!url || !key) return toast("Enter both Supabase URL and public anon key.");
      saveJSON(STORAGE_SB, { url, key });
      state.supabase = initSupabaseFromStorage();
      toast("Supabase settings saved. Click Sync Cloud Reports.");
    });
    $("btnSyncSb").addEventListener("click", syncSupabase);
  }

  // Boot
  state.supabase = initSupabaseFromStorage();
  populateSelectors();
  syncFilterVisibility();
  bindEvents();
  updateLivePreview();
  refreshAll();
})();
