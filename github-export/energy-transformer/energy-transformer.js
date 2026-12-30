/* CSE Utility Log Management — Standalone Smart Energy Meter & Transformer (Vanilla JS ES6)
   Works offline via localStorage AND optionally syncs with Supabase using public anon key configured at runtime.
   No hardcoded passwords, API keys, service_role secrets, or electricity tariff rates. */
(() => {
  'use strict';

  const LS_READINGS = 'cse_et_readings_v1';
  const LS_TARIFFS = 'cse_et_tariffs_v1';
  const LS_SETTINGS = 'cse_et_settings_v1';
  const LS_SB = 'cse_et_supabase_cfg';

  const DEFAULT_SETTINGS = {
    transformer_capacity_kva: 315,
    tolerance_kwh: 1,
    target_pf: 0.9,
    load_normal_pct: 50,
    load_high_pct: 80,
    no_load_loss_kw: null,
    full_load_loss_kw: null,
  };

  const MONTHS_EN = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  const MONTHS_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

  let readings = loadJSON(LS_READINGS, []);
  let tariffs = loadJSON(LS_TARIFFS, []);
  let settings = Object.assign({}, DEFAULT_SETTINGS, loadJSON(LS_SETTINGS, {}));
  let editingDate = null;
  let bn = false;
  let charts = {};
  let sbClient = null;

  const $ = (id) => document.getElementById(id);
  const r2 = (n) => Math.round(n * 100) / 100;
  const optNum = (v) => (v === '' || v === null || v === undefined ? null : (Number.isFinite(Number(v)) ? Number(v) : null));
  const fmt = (n, d = 2) => (n === null || n === undefined || !Number.isFinite(n) ? '—' : n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
  const fmtBD = (iso) => {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '—';
    const [y, m, d] = iso.split('-');
    return `${d}-${m}-${y}`;
  };
  const todayDhaka = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
  const isWeekendBD = (iso) => {
    const day = new Date(`${iso}T12:00:00+06:00`).getUTCDay();
    return day === 5 || day === 6;
  };
  const daysGap = (a, b) => Math.max(1, Math.round((new Date(`${b}T00:00:00+06:00`) - new Date(`${a}T00:00:00+06:00`)) / 86400000));
  const monthBounds = (y, m) => ({
    start: `${y}-${String(m).padStart(2, '0')}-01`,
    end: `${y}-${String(m).padStart(2, '0')}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`,
  });

  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }
  function saveJSON(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch {}
  }

  function findTariff(date) {
    return tariffs
      .filter((t) => t.effective_start <= date && (!t.effective_end || t.effective_end >= date))
      .sort((a, b) => b.effective_start.localeCompare(a.effective_start))[0] || null;
  }

  function computeRows() {
    const sorted = [...readings].sort((a, b) => a.reading_date.localeCompare(b.reading_date));
    const cap = settings.transformer_capacity_kva || 315;
    const tol = settings.tolerance_kwh ?? 1;
    const out = [];
    for (let i = 0; i < sorted.length; i++) {
      const curr = sorted[i];
      const prev = i > 0 ? sorted[i - 1] : null;
      const tariff = findTariff(curr.reading_date);
      let gap = 1, dt = null, dp = null, doff = null, dkvah = null, decreased = false;
      if (prev) {
        gap = daysGap(prev.reading_date, curr.reading_date);
        const tDiff = curr.total_kwh - prev.total_kwh;
        const pDiff = curr.peak_kwh - prev.peak_kwh;
        const oDiff = curr.off_peak_kwh - prev.off_peak_kwh;
        if ((tDiff < 0 || pDiff < 0 || oDiff < 0) && !curr.meter_reset) {
          decreased = true;
        } else if (curr.meter_reset && tDiff < 0) {
          dt = r2(curr.total_kwh); dp = r2(curr.peak_kwh); doff = r2(curr.off_peak_kwh);
          dkvah = curr.kvah !== null ? r2(curr.kvah) : null;
        } else {
          dt = r2(tDiff); dp = r2(pDiff); doff = r2(oDiff);
          if (curr.kvah !== null && prev.kvah !== null && curr.kvah >= prev.kvah) dkvah = r2(curr.kvah - prev.kvah);
        }
      }
      const disc = dt !== null && dp !== null && doff !== null ? r2(Math.abs(dt - (dp + doff))) : null;
      const mismatch = disc !== null && disc > tol;
      const energyPf = dt !== null && dkvah !== null && dkvah > 0 ? Math.min(1, r2(dt / dkvah)) : null;
      const pfUsed = curr.power_factor ?? energyPf;
      const kva = curr.load_kw !== null && pfUsed && pfUsed > 0 ? r2(curr.load_kw / pfUsed) : null;
      const loadPct = kva !== null && cap > 0 ? r2((kva / cap) * 100) : null;
      let cost = null;
      if (tariff && dt !== null && dt >= 0) {
        if (tariff.peak_rate !== null && tariff.off_peak_rate !== null && dp !== null && doff !== null) {
          cost = r2(dp * tariff.peak_rate + doff * tariff.off_peak_rate);
        } else if (tariff.flat_rate !== null) {
          cost = r2(dt * tariff.flat_rate);
        }
      }
      out.push({ curr, prev, gap, dt, dp, doff, dkvah, disc, mismatch, decreased, energyPf, kva, loadPct, tariff, cost });
    }
    return out;
  }

  function summarize(allRows, start, end, months = 1) {
    const rows = allRows.filter((r) => r.curr.reading_date >= start && r.curr.reading_date <= end);
    const seen = new Set(rows.map((r) => r.curr.reading_date));
    const missing = [];
    const cur = new Date(`${start}T12:00:00+06:00`);
    const endD = new Date(`${end}T12:00:00+06:00`);
    while (cur <= endD) {
      const iso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(cur);
      if (!seen.has(iso)) missing.push(iso);
      cur.setDate(cur.getDate() + 1);
    }
    const open = rows.length ? (rows[0].prev || rows[0].curr) : null;
    const close = rows.length ? rows[rows.length - 1].curr : null;
    const total = open && close && open.reading_date !== close.reading_date && close.total_kwh >= open.total_kwh ? r2(close.total_kwh - open.total_kwh) : null;
    const peak = open && close && open.reading_date !== close.reading_date && close.peak_kwh >= open.peak_kwh ? r2(close.peak_kwh - open.peak_kwh) : null;
    const off = open && close && open.reading_date !== close.reading_date && close.off_peak_kwh >= open.off_peak_kwh ? r2(close.off_peak_kwh - open.off_peak_kwh) : null;

    let work = 0, wknd = 0, energyCost = 0, hasCost = false;
    const pfs = [], loads = [];
    for (const r of rows) {
      if (r.dt !== null && r.dt >= 0 && r.prev) {
        if (isWeekendBD(r.curr.reading_date)) wknd += r.dt; else work += r.dt;
      }
      if (r.curr.power_factor !== null) pfs.push(r.curr.power_factor);
      else if (r.energyPf !== null) pfs.push(r.energyPf);
      if (r.curr.load_kw !== null && r.curr.load_kw > 0) loads.push(r.curr.load_kw);
      if (r.cost !== null) { hasCost = true; energyCost += r.cost; }
    }
    const trf = findTariff(end) || findTariff(start);
    const maxKw = loads.length ? Math.max(...loads) : null;
    const avgKw = loads.length ? r2(loads.reduce((a, b) => a + b, 0) / loads.length) : null;
    const avgPf = pfs.length ? r2(pfs.reduce((a, b) => a + b, 0) / pfs.length) : null;
    let estBill = hasCost ? r2(energyCost) : null;
    if (trf && estBill !== null) {
      const fixed = ((trf.demand_charge ?? 0) * (maxKw ?? 0) + (trf.fixed_charge ?? 0) + (trf.meter_rent ?? 0)) * months;
      const sub = estBill + fixed;
      estBill = r2(sub + sub * ((trf.vat_percent ?? 0) / 100));
    }
    let efficiency = null;
    if (settings.no_load_loss_kw !== null && settings.full_load_loss_kw !== null && avgKw > 0) {
      const k = (avgKw / (avgPf || 0.8)) / settings.transformer_capacity_kva;
      const loss = settings.no_load_loss_kw + k * k * settings.full_load_loss_kw;
      efficiency = r2((avgKw / (avgKw + loss)) * 100);
    }
    return { rows, open, close, total, peak, off, work: r2(work), wknd: r2(wknd), energyCost: hasCost ? r2(energyCost) : null, estBill, avgPf, maxKw, avgKw, loadFactor: avgKw && maxKw ? r2((avgKw / maxKw) * 100) : null, efficiency, missing };
  }

  function renderChart(id, cfg) {
    if (!window.Chart) return;
    if (charts[id]) charts[id].destroy();
    const el = $(id);
    if (!el) return;
    charts[id] = new window.Chart(el, cfg);
  }

  function renderAll() {
    const selYear = Number($('filterYear').value);
    const selMonth = Number($('filterMonth').value);
    const allRows = computeRows();
    const { start, end } = monthBounds(selYear, selMonth);
    const mSum = summarize(allRows, start, end, 1);
    const latest = allRows.length ? allRows[allRows.length - 1] : null;
    const todayRow = allRows.find((r) => r.curr.reading_date === todayDhaka());

    $('tariffNotice').style.display = tariffs.length === 0 ? 'block' : 'none';

    const kpis = [
      ["Today's kWh", `${fmt(todayRow?.dt)} kWh`, todayRow ? fmtBD(todayRow.curr.reading_date) : 'No entry today'],
      ['Monthly Total kWh', `${fmt(mSum.total)} kWh`, `${mSum.rows.length} readings`],
      ['Est. Monthly Cost', mSum.estBill !== null ? `৳ ${fmt(mSum.estBill)}` : 'N/A', 'Not official bill'],
      ['Peak kWh', `${fmt(mSum.peak)} kWh`, mSum.total ? `${r2(((mSum.peak || 0) / mSum.total) * 100)}%` : '—'],
      ['Off-Peak kWh', `${fmt(mSum.off)} kWh`, mSum.total ? `${r2(((mSum.off || 0) / mSum.total) * 100)}%` : '—'],
      ['Avg Unit Rate', mSum.energyCost && mSum.total ? `৳ ${fmt(mSum.energyCost / mSum.total)}/kWh` : 'N/A', 'Energy cost / kWh'],
      ['Transformer Loading', latest?.loadPct !== null && latest ? `${fmt(latest.loadPct, 1)}%` : 'N/A', `${settings.transformer_capacity_kva} kVA`],
      ['Avg Power Factor', fmt(mSum.avgPf), `Target: ${settings.target_pf}`],
    ];
    $('kpiGrid').innerHTML = kpis.map(([l, v, s]) => `<div class="kpi"><div class="kpi-label">${l}</div><div class="kpi-val">${v}</div><div class="kpi-sub">${s}</div></div>`).join('');

    // Charts
    const daily = mSum.rows.filter((r) => r.prev && r.dt !== null);
    renderChart('chartDaily', {
      type: 'bar',
      data: { labels: daily.map((r) => r.curr.reading_date.slice(8)), datasets: [{ label: 'Daily kWh', data: daily.map((r) => r.dt), backgroundColor: '#00994d' }] },
      options: { responsive: true, maintainAspectRatio: false },
    });
    renderChart('chartPeakOff', {
      type: 'bar',
      data: {
        labels: daily.map((r) => r.curr.reading_date.slice(8)),
        datasets: [
          { label: 'Peak', data: daily.map((r) => r.dp), backgroundColor: '#d97706', stack: 's' },
          { label: 'Off-Peak', data: daily.map((r) => r.doff), backgroundColor: '#0284c7', stack: 's' },
        ],
      },
      options: { responsive: true, maintainAspectRatio: false },
    });
    renderChart('chartPeakPie', {
      type: 'doughnut',
      data: { labels: ['Peak kWh', 'Off-Peak kWh'], datasets: [{ data: [mSum.peak || 0, mSum.off || 0], backgroundColor: ['#d97706', '#0284c7'] }] },
      options: { responsive: true, maintainAspectRatio: false },
    });
    const monthlyTotals = Array.from({ length: 12 }, (_, idx) => {
      const b = monthBounds(selYear, idx + 1);
      return summarize(allRows, b.start, b.end, 1).total || 0;
    });
    renderChart('chartMonthly', {
      type: 'line',
      data: { labels: MONTHS_SHORT, datasets: [{ label: 'kWh', data: monthlyTotals, borderColor: '#00994d', tension: 0.25 }] },
      options: { responsive: true, maintainAspectRatio: false },
    });
    renderChart('chartLoading', {
      type: 'line',
      data: { labels: daily.map((r) => r.curr.reading_date.slice(8)), datasets: [{ label: 'Loading %', data: daily.map((r) => r.loadPct), borderColor: '#05402e', tension: 0.25 }] },
      options: { responsive: true, maintainAspectRatio: false },
    });
    renderChart('chartPf', {
      type: 'line',
      data: { labels: daily.map((r) => r.curr.reading_date.slice(8)), datasets: [{ label: 'PF', data: daily.map((r) => r.curr.power_factor ?? r.energyPf), borderColor: '#8dc63f', tension: 0.25 }] },
      options: { responsive: true, maintainAspectRatio: false, scales: { y: { min: 0.5, max: 1.0 } } },
    });

    // Logbook Table
    const q = ($('logSearch').value || '').trim().toLowerCase();
    const list = [...mSum.rows].reverse().filter((r) => !q || r.curr.reading_date.includes(q) || (r.curr.operator_name || '').toLowerCase().includes(q));
    $('logTableBody').innerHTML = list.length ? list.map((r) => {
      const badge = r.decreased ? '<span class="badge badge-danger">Decreased</span>'
        : r.mismatch ? '<span class="badge badge-warn">Mismatch</span>'
        : r.curr.meter_reset ? '<span class="badge badge-warn">Reset</span>'
        : '<span class="badge badge-ok">OK</span>';
      return `<tr>
        <td>${fmtBD(r.curr.reading_date)}</td>
        <td>${r.curr.reading_time || '—'}</td>
        <td class="num">${fmt(r.curr.total_kwh)}</td>
        <td class="num">${fmt(r.curr.peak_kwh)}</td>
        <td class="num">${fmt(r.curr.off_peak_kwh)}</td>
        <td class="num"><strong>${r.prev ? fmt(r.dt) : 'Base'}</strong></td>
        <td class="num">${r.prev ? fmt(r.dp) : '—'}</td>
        <td class="num">${r.prev ? fmt(r.doff) : '—'}</td>
        <td class="num">${r.cost !== null ? `৳${fmt(r.cost)}` : 'N/A'}</td>
        <td>${escapeHTML(r.curr.operator_name || '—')}</td>
        <td>${badge}</td>
        <td class="no-print">
          <button class="btn" type="button" data-edit="${r.curr.reading_date}">Edit</button>
          <button class="btn btn-danger" type="button" data-del="${r.curr.reading_date}">Del</button>
        </td>
      </tr>`;
    }).join('') : '<tr><td colspan="12" style="text-align:center;padding:20px;">No readings recorded for this month.</td></tr>';

    // Reports
    $('monthlyReportGrid').innerHTML = [
      ['Opening Reading', mSum.open ? `${fmt(mSum.open.total_kwh)} kWh` : '—', mSum.open ? fmtBD(mSum.open.reading_date) : ''],
      ['Closing Reading', mSum.close ? `${fmt(mSum.close.total_kwh)} kWh` : '—', mSum.close ? fmtBD(mSum.close.reading_date) : ''],
      ['Working Day (Sun–Thu)', `${fmt(mSum.work)} kWh`, 'Bangladesh'],
      ['Weekend (Fri–Sat)', `${fmt(mSum.wknd)} kWh`, 'Bangladesh'],
    ].map(([l, v, s]) => `<div class="kpi"><div class="kpi-label">${l}</div><div class="kpi-val">${v}</div><div class="kpi-sub">${s}</div></div>`).join('');
    $('missingDatesWrap').innerHTML = mSum.missing.length
      ? `<p style="font-size:12px;"><strong>Missing Dates (${mSum.missing.length}):</strong> ${mSum.missing.map(fmtBD).join(', ')}</p>`
      : '<p style="font-size:12px;color:var(--cse-green);">All dates recorded for this month.</p>';

    const qDefs = [
      ['Q1 (Jan–Mar)', `${selYear}-01-01`, `${selYear}-03-31`],
      ['Q2 (Apr–Jun)', `${selYear}-04-01`, `${selYear}-06-30`],
      ['Q3 (Jul–Sep)', `${selYear}-07-01`, `${selYear}-09-30`],
      ['Q4 (Oct–Dec)', `${selYear}-10-01`, `${selYear}-12-31`],
    ];
    $('quarterlyBody').innerHTML = qDefs.map(([lbl, qs, qe]) => {
      const qsSum = summarize(allRows, qs, qe, 3);
      return `<tr><td><strong>${lbl}</strong></td><td class="num">${fmt(qsSum.total)}</td><td class="num">${fmt(qsSum.peak)}</td><td class="num">${fmt(qsSum.off)}</td><td class="num">${qsSum.estBill !== null ? `৳ ${fmt(qsSum.estBill)}` : 'N/A'}</td></tr>`;
    }).join('');

    // Transformer & PF
    const lPct = latest?.loadPct ?? 0;
    $('txLoadingText').textContent = latest?.loadPct !== null && latest ? `${fmt(latest.loadPct, 1)}% (${fmt(latest.kva)} / ${settings.transformer_capacity_kva} kVA)` : 'N/A';
    $('txLoadingBar').style.width = `${Math.min(100, Math.max(0, lPct))}%`;
    $('txGrid').innerHTML = [
      ['Max Load kW', mSum.maxKw !== null ? `${fmt(mSum.maxKw)} kW` : 'N/A', ''],
      ['Avg Load kW', mSum.avgKw !== null ? `${fmt(mSum.avgKw)} kW` : 'N/A', ''],
      ['Load Factor %', mSum.loadFactor !== null ? `${fmt(mSum.loadFactor, 1)}%` : 'N/A', ''],
      ['Actual Efficiency', mSum.efficiency !== null ? `${fmt(mSum.efficiency)}%` : 'Insufficient Data', 'Requires no-load/full-load loss specs'],
    ].map(([l, v, s]) => `<div class="kpi"><div class="kpi-label">${l}</div><div class="kpi-val">${v}</div><div class="kpi-sub">${s}</div></div>`).join('');

    // Tariffs table
    $('tariffBody').innerHTML = tariffs.length ? tariffs.map((t) => `<tr>
      <td>${escapeHTML(t.name)}</td>
      <td>${fmtBD(t.effective_start)} → ${t.effective_end ? fmtBD(t.effective_end) : 'Open'}</td>
      <td class="num">${t.peak_rate ?? '—'}</td>
      <td class="num">${t.off_peak_rate ?? '—'}</td>
      <td class="num">${t.demand_charge ?? '—'}</td>
      <td class="num">${fmt((t.fixed_charge ?? 0) + (t.meter_rent ?? 0))}</td>
      <td class="num">${t.vat_percent ?? 0}%</td>
      <td><button class="btn btn-danger" type="button" data-del-tariff="${t.id}">Del</button></td>
    </tr>`).join('') : '<tr><td colspan="8" style="text-align:center;padding:16px;">No tariffs configured.</td></tr>';
  }

  function escapeHTML(str) {
    return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function init() {
    const today = todayDhaka();
    const [cy, cm] = today.split('-').map(Number);
    const fy = $('filterYear');
    for (let y = cy + 1; y >= cy - 3; y--) {
      const o = document.createElement('option'); o.value = y; o.textContent = y; if (y === cy) o.selected = true; fy.appendChild(o);
    }
    const fm = $('filterMonth');
    MONTHS_EN.forEach((m, i) => {
      const o = document.createElement('option'); o.value = i + 1; o.textContent = m; if (i + 1 === cm) o.selected = true; fm.appendChild(o);
    });
    $('fDate').value = today;
    $('tStart').value = today;

    // Tab switches
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
        document.querySelectorAll('.panel').forEach((p) => p.classList.remove('active'));
        btn.classList.add('active');
        $(`panel-${btn.dataset.tab}`).classList.add('active');
        renderAll();
      });
    });

    fy.addEventListener('change', renderAll);
    fm.addEventListener('change', renderAll);
    $('logSearch').addEventListener('input', renderAll);
    $('themeToggle').addEventListener('click', () => document.documentElement.classList.toggle('dark'));
    $('langToggle').addEventListener('click', () => {
      bn = !bn;
      $('langToggle').textContent = bn ? 'English' : 'বাংলা';
      renderAll();
    });

    // Save reading
    $('readingForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const date = $('fDate').value;
      const rec = {
        reading_date: date,
        reading_time: $('fTime').value || null,
        total_kwh: Number($('fTotal').value),
        peak_kwh: Number($('fPeak').value),
        off_peak_kwh: Number($('fOff').value),
        kvah: optNum($('fKvah').value),
        kvarh: optNum($('fKvarh').value),
        power_factor: optNum($('fPf').value),
        load_kw: optNum($('fLoadKw').value),
        operator_name: $('fOperator').value.trim() || null,
        remarks: $('fRemarks').value.trim() || null,
        meter_reset: $('fReset').checked,
        reset_note: $('fResetNote').value.trim() || null,
      };
      if (rec.meter_reset && !rec.reset_note) { alert('Reset reason is required.'); return; }
      const existingIdx = readings.findIndex((r) => r.reading_date === date);
      if (existingIdx >= 0 && !editingDate) { alert('Duplicate date! Click Edit on the existing row.'); return; }
      if (existingIdx >= 0) readings[existingIdx] = rec; else readings.push(rec);
      saveJSON(LS_READINGS, readings);
      if (sbClient) {
        const { error } = await sbClient.from('energy_meter_readings').upsert(rec, { onConflict: 'reading_date' });
        if (error) $('sbStatus').textContent = `Supabase save failed: ${error.message}`;
      }
      editingDate = null;
      $('readingForm').reset();
      $('fDate').value = today;
      renderAll();
    });

    $('clearReadingBtn').addEventListener('click', () => { editingDate = null; $('readingForm').reset(); $('fDate').value = today; });

    $('logTableBody').addEventListener('click', (e) => {
      const ed = e.target.dataset.edit;
      const del = e.target.dataset.del;
      if (ed) {
        const r = readings.find((x) => x.reading_date === ed);
        if (!r) return;
        editingDate = ed;
        $('fDate').value = r.reading_date;
        $('fTime').value = r.reading_time || '';
        $('fTotal').value = r.total_kwh;
        $('fPeak').value = r.peak_kwh;
        $('fOff').value = r.off_peak_kwh;
        $('fKvah').value = r.kvah ?? '';
        $('fKvarh').value = r.kvarh ?? '';
        $('fPf').value = r.power_factor ?? '';
        $('fLoadKw').value = r.load_kw ?? '';
        $('fOperator').value = r.operator_name || '';
        $('fRemarks').value = r.remarks || '';
        $('fReset').checked = Boolean(r.meter_reset);
        $('fResetNote').value = r.reset_note || '';
      } else if (del) {
        readings = readings.filter((x) => x.reading_date !== del);
        saveJSON(LS_READINGS, readings);
        renderAll();
      }
    });

    // Tariffs
    $('tariffForm').addEventListener('submit', (e) => {
      e.preventDefault();
      tariffs.push({
        id: `trf_${Date.now()}`,
        name: $('tName').value.trim(),
        effective_start: $('tStart').value,
        effective_end: $('tEnd').value || null,
        peak_rate: optNum($('tPeak').value),
        off_peak_rate: optNum($('tOff').value),
        flat_rate: optNum($('tFlat').value),
        demand_charge: optNum($('tDemand').value),
        fixed_charge: optNum($('tFixed').value),
        meter_rent: optNum($('tRent').value),
        vat_percent: optNum($('tVat').value),
      });
      saveJSON(LS_TARIFFS, tariffs);
      $('tariffForm').reset();
      $('tStart').value = today;
      renderAll();
    });

    $('tariffBody').addEventListener('click', (e) => {
      const id = e.target.dataset.delTariff;
      if (id) { tariffs = tariffs.filter((t) => t.id !== id); saveJSON(LS_TARIFFS, tariffs); renderAll(); }
    });

    // Exports
    const buildSheetRows = () => computeRows().map((r) => ({
      Date: fmtBD(r.curr.reading_date),
      Time: r.curr.reading_time || '',
      'Total kWh': r.curr.total_kwh,
      'Peak kWh': r.curr.peak_kwh,
      'Off-Peak kWh': r.curr.off_peak_kwh,
      'Daily kWh': r.dt ?? '',
      'Est. Cost (BDT)': r.cost ?? 'N/A',
      Operator: r.curr.operator_name || '',
    }));

    $('exportXlsxBtn').addEventListener('click', () => {
      if (!window.XLSX) return;
      const wb = window.XLSX.utils.book_new();
      window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.json_to_sheet(buildSheetRows()), 'Energy_Logbook');
      window.XLSX.writeFile(wb, 'CSE_Energy_Transformer_Logbook.xlsx');
    });
    $('exportCsvBtn').addEventListener('click', () => {
      if (!window.XLSX) return;
      const csv = window.XLSX.utils.sheet_to_csv(window.XLSX.utils.json_to_sheet(buildSheetRows()));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
      a.download = 'CSE_Energy_Transformer_Logbook.csv';
      a.click();
    });
    $('exportPdfBtn').addEventListener('click', () => {
      if (!window.jspdf) return;
      const { jsPDF } = window.jspdf;
      const doc = new jsPDF({ orientation: 'landscape' });
      doc.setFontSize(14);
      doc.text('CSE Utility Log Management — ST Energy Meter & 315 kVA Transformer', 14, 16);
      let y = 28;
      doc.setFontSize(9);
      computeRows().slice(-25).forEach((r) => {
        doc.text(`${fmtBD(r.curr.reading_date)}  Total:${r.curr.total_kwh}  Daily:${r.dt ?? '-'}  Cost:${r.cost ?? 'N/A'}  Op:${r.curr.operator_name || '-'}`, 14, y);
        y += 6;
      });
      doc.save('CSE_Energy_Transformer_Report.pdf');
    });
    $('printBtn').addEventListener('click', () => window.print());

    // Supabase optional connection
    const savedSb = loadJSON(LS_SB, null);
    if (savedSb && savedSb.url && savedSb.key) {
      $('sbUrl').value = savedSb.url;
      $('sbKey').value = savedSb.key;
      connectSupabase(savedSb.url, savedSb.key);
    }
    $('supabaseForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const url = $('sbUrl').value.trim();
      const key = $('sbKey').value.trim();
      saveJSON(LS_SB, { url, key });
      connectSupabase(url, key);
    });
    $('sbSyncBtn').addEventListener('click', async () => {
      if (!sbClient) { $('sbStatus').textContent = 'Please configure Supabase URL and anon key first.'; return; }
      const { data, error } = await sbClient.from('energy_meter_readings').select('*').order('reading_date');
      if (error) { $('sbStatus').textContent = `Sync error: ${error.message}`; return; }
      readings = data || [];
      saveJSON(LS_READINGS, readings);
      $('sbStatus').textContent = `Synced ${readings.length} readings from Supabase.`;
      renderAll();
    });

    renderAll();
  }

  function connectSupabase(url, key) {
    if (!window.supabase || !url || !key) return;
    sbClient = window.supabase.createClient(url, key);
    $('sbStatus').textContent = 'Connected to Supabase (use "Sync Readings" after signing in).';
  }

  document.addEventListener('DOMContentLoaded', init);
})();
