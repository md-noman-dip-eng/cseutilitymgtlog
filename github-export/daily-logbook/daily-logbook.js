/* SUMS — Daily Generator Logbook & Monthly Performance Management
 * Vanilla JS ES6 · Asia/Dhaka · DD-MM-YYYY · 24-hour format
 * Works offline (LocalStorage) OR connected to Supabase PostgreSQL
 */
(function () {
  "use strict";

  const PRESETS = [
    { id: "gen-50", name: "Generator 1 – 50 kVA", kva: 50, metered: false },
    { id: "gen-300", name: "Generator 2 – 300 kVA", kva: 300, metered: true },
    { id: "gen-400", name: "Generator 3 – 400 kVA", kva: 400, metered: true },
  ];
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const M_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const K_LOGS = "sums_daily_gen_logs_v1";
  const K_MAINT = "sums_daily_gen_maint_v1";
  const K_HIST = "sums_daily_gen_hist_v1";
  const K_SB = "sums_daily_sb_cfg_v1";

  const $ = (id) => document.getElementById(id);
  const dhakaDate = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());
  const dhakaTime = () => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
  const bdDate = (iso) => (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split("-").reverse().join("-") : "—");
  const dayName = (iso) => new Intl.DateTimeFormat(state.bn ? "bn-BD" : "en-US", { weekday: "long", timeZone: "Asia/Dhaka" }).format(new Date(`${iso}T12:00:00+06:00`));
  const r2 = (n) => Math.round(n * 100) / 100;
  const optNum = (v) => (v === "" || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const loadJSON = (k, f) => { try { const r = localStorage.getItem(k); return r ? JSON.parse(r) : f; } catch { return f; } };
  const saveJSON = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

  const today = dhakaDate();
  const [curYear, curMonth] = today.split("-").map(Number);

  const state = {
    bn: false,
    dark: localStorage.getItem("sums-theme") === "dark",
    logs: loadJSON(K_LOGS, []),
    maint: loadJSON(K_MAINT, []),
    history: loadJSON(K_HIST, []),
    editingId: null,
    charts: {},
    supabase: null,
  };

  function toast(msg) {
    const el = $("dlToast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.add("hidden"), 3200);
  }

  function findPrev(genId, targetDate) {
    const prior = state.logs
      .filter((l) => l.generator_id === genId && l.log_date < targetDate && l.curr_hour_reading !== null)
      .sort((a, b) => b.log_date.localeCompare(a.log_date));
    return prior.length ? { reading: prior[0].curr_hour_reading, cum: prior[0].cumulative_hours ?? prior[0].curr_hour_reading, date: prior[0].log_date } : { reading: null, cum: null, date: null };
  }

  function calcDaily(prev, curr, prevCum, meterReset) {
    if (curr === null) return { daily: null, cum: prevCum, lower: false };
    if (prev === null) return { daily: 0, cum: r2(curr), lower: false };
    if (curr < prev) {
      if (!meterReset) return { daily: null, cum: null, lower: true };
      return { daily: r2(curr), cum: r2((prevCum ?? prev) + curr), lower: false };
    }
    const diff = r2(curr - prev);
    return { daily: diff, cum: r2((prevCum ?? prev) + diff), lower: false };
  }

  // Recalculate entire chronological chain after any insert, edit, or delete
  function recomputeChain(genId) {
    const list = state.logs.filter((l) => l.generator_id === genId).sort((a, b) => a.log_date.localeCompare(b.log_date));
    let last = null, lastCum = null;
    for (const row of list) {
      if (row.curr_hour_reading === null) continue;
      const c = calcDaily(last, row.curr_hour_reading, lastCum, Boolean(row.meter_reset));
      row.prev_hour_reading = last;
      row.daily_running_hours = c.daily;
      row.cumulative_hours = c.cum;
      last = row.curr_hour_reading;
      lastCum = c.cum ?? row.curr_hour_reading;
    }
    saveJSON(K_LOGS, state.logs);
  }

  function updateAutoStrip() {
    const g = $("fGen").value;
    const d = $("fDate").value || today;
    const curr = optNum($("fCurrMeter").value);
    const reset = $("fMeterReset").checked;
    const prev = findPrev(g, d);
    const c = calcDaily(prev.reading, curr, prev.cum, reset);

    $("fDateMeta").textContent = `${bdDate(d)} · ${dayName(d)}`;
    $("autoPrev").textContent = prev.reading !== null ? `${prev.reading.toFixed(2)} (${bdDate(prev.date)})` : "First Entry";
    $("autoDaily").textContent = c.daily !== null ? `${c.daily.toFixed(2)} h` : "—";
    $("autoCum").textContent = c.cum !== null ? c.cum.toFixed(2) : "—";
    $("autoPeriod").textContent = `${M_SHORT[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
    $("lowerWarnBox").classList.toggle("hidden", !c.lower);
    $("fResetNote").classList.toggle("hidden", !reset);
  }

  function renderCards() {
    const mPrefix = `${curYear}-${String(curMonth).padStart(2, "0")}-`;
    $("genCardsGrid").innerHTML = PRESETS.map((p) => {
      const gl = state.logs.filter((l) => l.generator_id === p.id).sort((a, b) => a.log_date.localeCompare(b.log_date));
      const latest = [...gl].reverse().find((l) => l.curr_hour_reading !== null);
      const todayRec = gl.find((l) => l.log_date === today);
      const monthTotal = r2(gl.filter((l) => l.log_date.startsWith(mPrefix)).reduce((s, r) => s + (r.daily_running_hours || 0), 0));
      const done = Boolean(todayRec);
      return `<div class="dl-gen-card">
        <div class="dl-section-head">
          <div><h3>${p.name}</h3><p class="dl-muted">${p.kva} kVA · ${p.metered ? "kWh Metered" : "Manual kWh"}</p></div>
          <span class="status-pill ${done ? "done" : "pending"}">${done ? "Completed" : "Pending"}</span>
        </div>
        <div class="dl-gen-stats">
          <div class="dl-stat"><span>Latest Meter</span><strong>${latest ? latest.curr_hour_reading.toFixed(2) : "—"}</strong></div>
          <div class="dl-stat"><span>Today's Hours</span><strong>${todayRec && todayRec.daily_running_hours !== null ? todayRec.daily_running_hours.toFixed(2) + " h" : "Pending"}</strong></div>
          <div class="dl-stat"><span>Month Total</span><strong>${monthTotal.toFixed(2)} h</strong></div>
          <div class="dl-stat"><span>Last Date</span><strong>${gl.length ? bdDate(gl[gl.length - 1].log_date) : "—"}</strong></div>
        </div>
        <div class="dl-btn-row">
          <button type="button" class="btn-primary" data-quick="${p.id}">+ Quick Add</button>
          <button type="button" class="btn-outline" data-view="${p.id}">View Logbook</button>
        </div>
      </div>`;
    }).join("");

    $("genCardsGrid").querySelectorAll("[data-quick]").forEach((b) => b.addEventListener("click", () => {
      clearForm(); $("fGen").value = b.dataset.quick; $("fDate").value = today; updateAutoStrip(); $("fCurrMeter").focus();
    }));
    $("genCardsGrid").querySelectorAll("[data-view]").forEach((b) => b.addEventListener("click", () => {
      $("lbGen").value = b.dataset.view; switchTab("logbook");
    }));
  }

  function summarize(records, totalCalDays) {
    const sorted = [...records].sort((a, b) => a.log_date.localeCompare(b.log_date));
    const withMeter = sorted.filter((r) => r.curr_hour_reading !== null);
    let hrs = 0, runDays = 0, zeroDays = 0, refill = 0, recv = 0;
    sorted.forEach((r) => {
      if (r.daily_running_hours !== null) {
        hrs += r.daily_running_hours;
        if (r.daily_running_hours > 0) runDays++; else if (r.curr_hour_reading !== null) zeroDays++;
      }
      refill += r.fuel_refill_liters || 0;
      recv += r.diesel_received_liters || 0;
    });
    hrs = r2(hrs);
    const openStock = sorted.find((r) => r.fuel_opening_stock !== null);
    const closeStock = [...sorted].reverse().find((r) => r.fuel_closing_stock !== null);
    let actualFuel = null;
    if (openStock && closeStock) {
      const raw = openStock.fuel_opening_stock + recv - closeStock.fuel_closing_stock;
      actualFuel = raw >= 0 ? r2(raw) : null;
    }
    const lph = actualFuel !== null && hrs > 0 ? r2(actualFuel / hrs) : null;
    const withKwh = sorted.filter((r) => r.curr_kwh !== null);
    let genKwh = null;
    if (withKwh.length) {
      const st = withKwh[0].prev_kwh ?? withKwh[0].curr_kwh;
      const en = withKwh[withKwh.length - 1].curr_kwh;
      if (en >= st) genKwh = r2(en - st);
    }
    return {
      hrs, runDays, zeroDays, pending: Math.max(0, totalCalDays - records.length), completed: records.length,
      openHr: withMeter.length ? (withMeter[0].prev_hour_reading ?? withMeter[0].curr_hour_reading) : null,
      closeHr: withMeter.length ? withMeter[withMeter.length - 1].curr_hour_reading : null,
      refill: r2(refill), recv: r2(recv), actualFuel, lph, genKwh,
      avgKw: genKwh !== null && hrs > 0 ? r2(genKwh / hrs) : null,
      sfc: actualFuel !== null && genKwh > 0 ? Number((actualFuel / genKwh).toFixed(3)) : null,
    };
  }

  function buildCalendar(genId, year, month) {
    const days = new Date(year, month, 0).getDate();
    const map = new Map();
    state.logs.filter((l) => l.generator_id === genId && l.log_date.startsWith(`${year}-${String(month).padStart(2, "0")}-`)).forEach((l) => map.set(l.log_date, l));
    const rows = [];
    for (let d = 1; d <= days; d++) {
      const iso = `${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      rows.push({ iso, date: bdDate(iso), day: dayName(iso), rec: map.get(iso) || null });
    }
    return rows;
  }

  function renderLogbook() {
    const g = $("lbGen").value, y = Number($("lbYear").value), m = Number($("lbMonth").value);
    const from = $("lbFrom").value, to = $("lbTo").value, q = $("lbSearch").value.trim().toLowerCase();
    const cal = buildCalendar(g, y, m);
    const recs = cal.map((c) => c.rec).filter(Boolean);
    const s = summarize(recs, cal.length);

    $("monthlySummaryGrid").innerHTML = [
      ["Monthly Running Hours", `${s.hrs.toFixed(2)} h`],
      ["Running Days", s.runDays],
      ["Zero-Running Days", s.zeroDays],
      ["Pending Days", s.pending],
      ["Completed Entries", s.completed],
      ["Opening Reading", s.openHr !== null ? s.openHr.toFixed(2) : "—"],
      ["Closing Reading", s.closeHr !== null ? s.closeHr.toFixed(2) : "—"],
      ["Total Refilled", `${s.refill} L`],
      ["Total Received", `${s.recv} L`],
      ["Fuel Used / L/h", s.actualFuel !== null ? `${s.actualFuel} L (${s.lph ?? "N/A"} L/h)` : "Insufficient Data"],
    ].map(([k, v]) => `<div class="dl-sum-card"><span>${k}</span><strong>${v}</strong></div>`).join("");

    const filtered = cal.filter((row) => {
      if (from && row.iso < from) return false;
      if (to && row.iso > to) return false;
      if (!q) return true;
      return row.date.includes(q) || row.day.toLowerCase().includes(q) || (row.rec?.remarks || "").toLowerCase().includes(q);
    });

    $("logbookBody").innerHTML = filtered.map((row) => {
      const r = row.rec;
      return `<tr class="${!r ? "pending-row" : ""}">
        <td><strong>${row.date}</strong></td><td>${row.day}</td><td>${r?.reading_time || "—"}</td>
        <td>${r?.prev_hour_reading !== null && r?.prev_hour_reading !== undefined ? r.prev_hour_reading.toFixed(2) : "—"}</td>
        <td><strong>${r?.curr_hour_reading !== null && r?.curr_hour_reading !== undefined ? r.curr_hour_reading.toFixed(2) : "—"}</strong></td>
        <td>${r ? (r.daily_running_hours !== null ? `<strong>${r.daily_running_hours.toFixed(2)} h</strong>` : "—") : `<span class="status-pill pending">Pending</span>`}</td>
        <td>${r?.cumulative_hours !== null && r?.cumulative_hours !== undefined ? r.cumulative_hours.toFixed(2) : "—"}</td>
        <td>${r?.fuel_refill_liters ?? "—"}</td><td>${r?.fuel_refill_date ? bdDate(r.fuel_refill_date) : "—"}</td>
        <td>${r?.diesel_received_liters ?? "—"}</td><td>${esc(r?.remarks || "—")}</td><td>${esc(r?.recorded_by || "—")}</td>
        <td class="no-print">${r ? `<button type="button" class="btn-outline" data-edit="${r.id}">Edit</button> <button type="button" class="btn-danger" data-del="${r.id}">Del</button>` : `<button type="button" class="btn-primary" data-add="${row.iso}">+ Add</button>`}</td>
      </tr>`;
    }).join("");

    $("logbookBody").querySelectorAll("[data-edit]").forEach((b) => b.addEventListener("click", () => startEdit(b.dataset.edit)));
    $("logbookBody").querySelectorAll("[data-del]").forEach((b) => b.addEventListener("click", () => deleteLog(b.dataset.del)));
    $("logbookBody").querySelectorAll("[data-add]").forEach((b) => b.addEventListener("click", () => {
      clearForm(); $("fGen").value = g; $("fDate").value = b.dataset.add; updateAutoStrip(); switchTab("dashboard");
    }));
  }

  function renderReports() {
    const g = $("lbGen").value, y = Number($("repYear").value), m = Number($("lbMonth").value), p = $("repPeriod").value;
    const cal = buildCalendar(g, y, m);
    const yLogs = state.logs.filter((l) => l.generator_id === g && l.log_date.startsWith(`${y}-`));
    const subset = p === "monthly" ? cal.map((c) => c.rec).filter(Boolean)
      : p === "quarterly" ? yLogs.filter((l) => Math.ceil(Number(l.log_date.slice(5, 7)) / 3) === Math.ceil(m / 3))
      : p === "half" ? yLogs.filter((l) => (Number(l.log_date.slice(5, 7)) <= 6 ? 1 : 2) === (m <= 6 ? 1 : 2))
      : yLogs;
    const s = summarize(subset, p === "monthly" ? cal.length : p === "quarterly" ? 90 : p === "half" ? 182 : 365);

    $("reportSummaryGrid").innerHTML = [
      ["Total Running Hours", `${s.hrs.toFixed(2)} h`],
      ["Refilled / Received", `${s.refill} L / ${s.recv} L`],
      ["Actual Fuel (L/h)", s.actualFuel !== null ? `${s.actualFuel} L (${s.lph ?? "N/A"} L/h)` : "Insufficient Data"],
      ["Generated kWh", s.genKwh !== null ? `${s.genKwh} kWh` : "N/A"],
      ["Avg Load / SFC", `${s.avgKw ?? "N/A"} kW / ${s.sfc ?? "N/A"}`],
    ].map(([k, v]) => `<div class="dl-sum-card"><span>${k}</span><strong>${v}</strong></div>`).join("");

    if (typeof Chart === "undefined") return;
    const draw = (id, type, labels, datasets) => {
      if (state.charts[id]) state.charts[id].destroy();
      state.charts[id] = new Chart($(id), { type, data: { labels, datasets }, options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true } } } });
    };

    draw("cDailyHrs", "bar", cal.map((c) => c.iso.slice(8)), [{ label: "Hours", data: cal.map((c) => c.rec?.daily_running_hours ?? null), backgroundColor: "#00994d" }]);

    const ds = PRESETS.map((pr, idx) => ({
      label: `${pr.kva} kVA`,
      backgroundColor: ["#059669", "#0284c7", "#d97706"][idx],
      data: Array.from({ length: 12 }, (_, i) => r2(state.logs.filter((l) => l.generator_id === pr.id && l.log_date.startsWith(`${y}-${String(i + 1).padStart(2, "0")}-`)).reduce((a, b) => a + (b.daily_running_hours || 0), 0))),
    }));
    draw("cMonthlyCompare", "bar", M_SHORT, ds);

    const refillByM = Array.from({ length: 12 }, (_, i) => r2(state.logs.filter((l) => l.log_date.startsWith(`${y}-${String(i + 1).padStart(2, "0")}-`)).reduce((a, b) => a + (b.fuel_refill_liters || 0), 0)));
    draw("cRefillTrend", "line", M_SHORT, [{ label: "Refill (L)", data: refillByM, borderColor: "#05402e", tension: 0.25 }]);

    const kwhByM = Array.from({ length: 12 }, (_, i) => {
      const s2 = summarize(yLogs.filter((l) => l.log_date.startsWith(`${y}-${String(i + 1).padStart(2, "0")}-`)), 30);
      return s2.genKwh;
    });
    draw("cEnergyTrend", "line", M_SHORT, [{ label: "kWh", data: kwhByM, borderColor: "#0284c7", spanGaps: true }]);
  }

  function renderMaintenance() {
    $("maintBody").innerHTML = state.maint.length ? state.maint.map((m) => {
      const gl = state.logs.filter((l) => l.generator_id === m.generator_id).sort((a, b) => a.log_date.localeCompare(b.log_date));
      const latest = [...gl].reverse().find((l) => l.curr_hour_reading !== null);
      const cum = latest ? (latest.cumulative_hours ?? latest.curr_hour_reading) : m.last_service_hours;
      const next = m.last_service_hours + m.interval_hours;
      const rem = r2(next - cum);
      const cls = rem <= 0 ? "overdue" : rem <= 25 ? "pending" : "done";
      const lbl = rem <= 0 ? "Overdue" : rem <= 25 ? "Due Soon" : "OK";
      return `<tr><td>${esc(m.generator_name)}</td><td>${esc(m.task_type.replaceAll("_", " "))}</td><td>${bdDate(m.last_service_date)}</td><td>${m.last_service_hours.toFixed(2)}</td><td>${m.interval_hours} h</td><td><strong>${next.toFixed(2)}</strong></td><td>${rem.toFixed(2)} h</td><td><span class="status-pill ${cls}">${lbl}</span></td><td>${esc(m.remarks || "—")}</td></tr>`;
    }).join("") : `<tr><td colspan="9" style="text-align:center;padding:1rem">No maintenance records yet.</td></tr>`;

    $("historyBody").innerHTML = state.history.length ? state.history.slice(0, 50).map((h) => `<tr><td>${bdDate(h.log_date)}</td><td>${esc(h.generator_id)}</td><td>${esc(h.action)}</td><td>${h.old_reading ?? "—"}</td><td>${h.new_reading ?? "—"}</td><td>${esc(h.actor_name || "—")}</td><td>${esc(h.reason || "—")}</td></tr>`).join("") : `<tr><td colspan="7" style="text-align:center;padding:1rem">No edits or resets logged.</td></tr>`;
  }

  function clearForm() {
    state.editingId = null;
    $("formModeTag").textContent = "New Entry";
    $("btnSave").textContent = "Save Record";
    $("btnCancelEdit").classList.add("hidden");
    $("fGen").disabled = false;
    $("fDate").disabled = false;
    $("dailyEntryForm").reset();
    $("fDate").value = today;
    $("fTime").value = dhakaTime();
    updateAutoStrip();
  }

  function startEdit(id) {
    const r = state.logs.find((x) => x.id === id);
    if (!r) return;
    state.editingId = id;
    $("formModeTag").textContent = "Editing";
    $("btnSave").textContent = "Update Record";
    $("btnCancelEdit").classList.remove("hidden");
    $("fGen").value = r.generator_id; $("fGen").disabled = true;
    $("fDate").value = r.log_date; $("fDate").disabled = true;
    $("fTime").value = r.reading_time || dhakaTime();
    $("fCurrMeter").value = r.curr_hour_reading ?? "";
    $("fMeterReset").checked = Boolean(r.meter_reset);
    $("fResetNote").value = r.reset_note || "";
    $("fRefill").value = r.fuel_refill_liters ?? "";
    $("fRefillDate").value = r.fuel_refill_date || "";
    $("fReceived").value = r.diesel_received_liters ?? "";
    $("fOpenStock").value = r.fuel_opening_stock ?? "";
    $("fCloseStock").value = r.fuel_closing_stock ?? "";
    $("fPrevKwh").value = r.prev_kwh ?? "";
    $("fCurrKwh").value = r.curr_kwh ?? "";
    $("fRemarks").value = r.remarks || "";
    $("fBy").value = r.recorded_by || "";
    updateAutoStrip();
    switchTab("dashboard");
  }

  function deleteLog(id) {
    const target = state.logs.find((x) => x.id === id);
    if (!target || !confirm(`Delete ${target.generator_name} (${bdDate(target.log_date)})?`)) return;
    state.history.unshift({ log_date: target.log_date, generator_id: target.generator_id, action: "delete", old_reading: target.curr_hour_reading, new_reading: null, actor_name: "Admin", reason: "Deleted record" });
    state.logs = state.logs.filter((x) => x.id !== id);
    saveJSON(K_HIST, state.history);
    recomputeChain(target.generator_id);
    refreshAll();
    toast("Record deleted & chain recalculated.");
  }

  function exportSheet(format) {
    if (typeof XLSX === "undefined") return toast("SheetJS not loaded.");
    const g = $("lbGen").value, y = Number($("lbYear").value), m = Number($("lbMonth").value);
    const rows = buildCalendar(g, y, m).map((c) => ({
      Date: c.date, Day: c.day, Status: c.rec ? "Completed" : "Pending",
      "Morning Time": c.rec?.reading_time || "-", "Prev Reading": c.rec?.prev_hour_reading ?? "-",
      "Curr Reading": c.rec?.curr_hour_reading ?? "-", "Daily Running Hours": c.rec?.daily_running_hours ?? "-",
      "Cumulative Hours": c.rec?.cumulative_hours ?? "-", "Fuel Refill (L)": c.rec?.fuel_refill_liters ?? 0,
      "Diesel Received (L)": c.rec?.diesel_received_liters ?? 0, Remarks: c.rec?.remarks || "", "Recorded By": c.rec?.recorded_by || "",
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "Daily Logbook");
    XLSX.writeFile(wb, `Daily_Logbook_${g}_${M_SHORT[m - 1]}_${y}.${format}`, format === "csv" ? { bookType: "csv" } : undefined);
    toast(`Exported ${format.toUpperCase()}.`);
  }

  function exportPdf() {
    if (!window.jspdf) return toast("jsPDF not loaded.");
    const g = $("lbGen").value, y = Number($("lbYear").value), m = Number($("lbMonth").value);
    const doc = new window.jspdf.jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    doc.setFontSize(14);
    doc.text(`SUMS — Daily Generator Logbook (${g}) — ${MONTHS[m - 1]} ${y}`, 14, 14);
    doc.setFontSize(8.5);
    let yy = 24;
    buildCalendar(g, y, m).forEach((c) => {
      const r = c.rec;
      doc.text(`${c.date} | ${c.day.slice(0, 9)} | ${r?.reading_time || "-"} | Prev ${r?.prev_hour_reading ?? "-"} | Curr ${r?.curr_hour_reading ?? "-"} | Run ${r?.daily_running_hours?.toFixed(2) ?? "-"} h | ${r ? "Completed" : "Pending"}`, 14, yy);
      yy += 5;
      if (yy > 194) { doc.addPage(); yy = 18; }
    });
    doc.save(`Daily_Logbook_${g}_${M_SHORT[m - 1]}_${y}.pdf`);
    toast("PDF exported.");
  }

  function switchTab(name) {
    document.querySelectorAll(".dl-tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
    document.querySelectorAll(".dl-panel").forEach((p) => p.classList.toggle("active", p.id === `panel-${name}`));
    if (name === "reports") renderReports();
  }

  function populateSelects() {
    const yrs = new Set([curYear, curYear - 1]);
    state.logs.forEach((l) => yrs.add(Number(l.log_date.slice(0, 4))));
    const yHtml = Array.from(yrs).sort((a, b) => b - a).map((y) => `<option value="${y}">${y}</option>`).join("");
    $("lbYear").innerHTML = yHtml; $("repYear").innerHTML = yHtml;
    $("lbMonth").innerHTML = MONTHS.map((m, i) => `<option value="${i + 1}" ${i + 1 === curMonth ? "selected" : ""}>${m}</option>`).join("");
    $("fDate").value = today; $("fTime").value = dhakaTime(); $("mDate").value = today;
  }

  function refreshAll() { renderCards(); renderLogbook(); renderMaintenance(); updateAutoStrip(); }

  function bind() {
    document.documentElement.classList.toggle("dark", state.dark);
    $("dlThemeBtn").addEventListener("click", () => { state.dark = !state.dark; document.documentElement.classList.toggle("dark", state.dark); localStorage.setItem("sums-theme", state.dark ? "dark" : "light"); });
    $("dlLangBtn").addEventListener("click", () => {
      state.bn = !state.bn;
      $("dlLangBtn").textContent = state.bn ? "English" : "বাংলা";
      document.querySelectorAll("[data-en]").forEach((el) => { el.textContent = state.bn ? el.dataset.bn : el.dataset.en; });
      renderLogbook(); updateAutoStrip();
    });
    $("dlPrintBtn").addEventListener("click", () => window.print());
    document.querySelectorAll(".dl-tab").forEach((b) => b.addEventListener("click", () => switchTab(b.dataset.tab)));

    ["fGen", "fDate", "fCurrMeter", "fMeterReset"].forEach((id) => $(id).addEventListener("input", updateAutoStrip));
    $("btnClear").addEventListener("click", clearForm);
    $("btnCancelEdit").addEventListener("click", clearForm);

    $("dailyEntryForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const genId = $("fGen").value, date = $("fDate").value;
      const id = `${genId}_${date}`;
      const existing = state.logs.find((x) => x.id === id);
      if (existing && state.editingId !== id) return toast("Duplicate date blocked. Use Edit in Monthly Logbook.");

      const curr = optNum($("fCurrMeter").value);
      const reset = $("fMeterReset").checked;
      const prev = findPrev(genId, date);
      const calc = calcDaily(prev.reading, curr, prev.cum, reset);
      if (calc.lower) return toast("Current reading is lower than previous! Confirm Hour Meter Reset first.");
      if (reset && !$("fResetNote").value.trim()) return toast("Enter reason for hour meter replacement/reset.");

      const preset = PRESETS.find((p) => p.id === genId);
      const rec = {
        id, generator_id: genId, generator_name: preset.name, capacity_kva: preset.kva,
        log_date: date, reading_time: $("fTime").value,
        prev_hour_reading: prev.reading, curr_hour_reading: curr,
        daily_running_hours: calc.daily, cumulative_hours: calc.cum,
        meter_reset: reset, reset_note: $("fResetNote").value.trim(),
        fuel_refill_liters: optNum($("fRefill").value), fuel_refill_date: $("fRefillDate").value || null,
        diesel_received_liters: optNum($("fReceived").value),
        fuel_opening_stock: optNum($("fOpenStock").value), fuel_closing_stock: optNum($("fCloseStock").value),
        prev_kwh: optNum($("fPrevKwh").value), curr_kwh: optNum($("fCurrKwh").value),
        remarks: $("fRemarks").value.trim(), recorded_by: $("fBy").value.trim() || "Operator",
      };

      if (existing) {
        state.history.unshift({ log_date: date, generator_id: genId, action: reset ? "meter_reset" : "edit", old_reading: existing.curr_hour_reading, new_reading: curr, actor_name: rec.recorded_by, reason: rec.reset_note || rec.remarks || "Edited" });
        saveJSON(K_HIST, state.history);
        Object.assign(existing, rec);
      } else {
        state.logs.push(rec);
      }
      recomputeChain(genId);

      if (state.supabase) {
        const { id: _id, ...dbRow } = rec;
        const { error } = await state.supabase.from("generator_daily_logs").upsert(dbRow, { onConflict: "generator_id,log_date" });
        if (error) toast(`Saved locally. Supabase: ${error.message}`);
      }

      clearForm();
      refreshAll();
      toast(`Saved ${preset.name} (${bdDate(date)})`);
    });

    ["lbGen", "lbYear", "lbMonth", "lbFrom", "lbTo", "lbSearch"].forEach((id) => $(id).addEventListener("input", renderLogbook));
    ["repPeriod", "repYear"].forEach((id) => $(id).addEventListener("change", renderReports));
    $("btnXlsx").addEventListener("click", () => exportSheet("xlsx"));
    $("btnCsv").addEventListener("click", () => exportSheet("csv"));
    $("btnPdf").addEventListener("click", exportPdf);

    $("maintForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const preset = PRESETS.find((p) => p.id === $("mGen").value);
      state.maint.unshift({
        generator_id: preset.id, generator_name: preset.name, task_type: $("mTask").value,
        interval_hours: Number($("mInterval").value) || 250, last_service_date: $("mDate").value,
        last_service_hours: Number($("mHours").value) || 0, technician: $("mTech").value.trim(),
        cost: optNum($("mCost").value), remarks: $("mRemarks").value.trim(),
      });
      saveJSON(K_MAINT, state.maint);
      renderMaintenance();
      toast("Maintenance record saved.");
    });

    $("btnSaveSb").addEventListener("click", () => {
      const url = $("sbUrl").value.trim(), key = $("sbAnon").value.trim();
      if (!url || !key) return toast("Enter Supabase URL and public anon key.");
      saveJSON(K_SB, { url, key });
      if (window.supabase) state.supabase = window.supabase.createClient(url, key);
      toast("Supabase config saved.");
    });
    $("btnPullSb").addEventListener("click", async () => {
      if (!state.supabase) return toast("Save Supabase config first.");
      const { data, error } = await state.supabase.from("generator_daily_logs").select("*").order("log_date", { ascending: true });
      if (error) return toast(`Error: ${error.message}`);
      state.logs = (data || []).map((r) => ({ ...r, id: `${r.generator_id}_${r.log_date}` }));
      saveJSON(K_LOGS, state.logs);
      refreshAll();
      toast(`Loaded ${state.logs.length} records from Supabase.`);
    });
  }

  const cfg = loadJSON(K_SB, null);
  if (cfg && cfg.url && cfg.key && window.supabase) {
    $("sbUrl").value = cfg.url; $("sbAnon").value = cfg.key;
    try { state.supabase = window.supabase.createClient(cfg.url, cfg.key); } catch {}
  }
  populateSelects();
  bind();
  refreshAll();
})();
