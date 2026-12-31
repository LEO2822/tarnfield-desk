/**
 * Read-only executive view. No simulated outcomes: aggregates use the supplied
 * records only. The ROI calculator is a separate, explicitly hypothetical model.
 * Dashboard.mount(container, cases, originalIndex => openCase(originalIndex))
 * Dashboard.measure(cases, nowMs) and scenario(...) are pure reporting helpers.
 * All file dates use the New York calendar, not the reviewer's browser locale.
 */
(() => {
  "use strict";
  const dateKey = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const fmt = (n) => n.toLocaleString("en-US", { maximumFractionDigits: 1 });
  const pct = (n, d) => (d ? `${fmt((100 * n) / d)}%` : "Not yet measured");
  const esc = (v) =>
    String(v ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  const timestamp = (v) =>
    v === null || v === undefined || v === "" ? NaN : new Date(v).getTime();
  const duration = (ms) =>
    ms < 60000
      ? "<1 min"
      : ms < 3600000
        ? `${Math.floor(ms / 60000)} min`
        : `${fmt(ms / 3600000)} h`;
  const groups = [
    "Clarification",
    "Authority review",
    "Outside appetite",
    "Ready to review",
  ];
  // Deduplicate by file for workload/first response, but count each distinct
  // human decision event for governance (a referral can lead to a later quote).
  function measure(cases, now = Date.now()) {
    let decisions = 0,
      overrides = 0,
      referrals = 0,
      unexplained = 0,
      responded = 0,
      same = 0,
      pending = 0,
      late = 0,
      complete = 0,
      unknown = 0;
    const times = [];
    const rows = cases.map((c, i) => {
      const result = Engine.run(c.docs),
        log = Array.isArray(c.log) ? c.log : [];
      const intake = log.findLast(
        (e) => e.action === "Intake processed" && e.result,
      );
      const original =
        intake?.result ||
        (log.some((e) => e.action === "Reprocessed new evidence")
          ? null
          : result);
      const eligible =
        original &&
        Array.isArray(original.issues) &&
        !original.issues.length &&
        original.recommendation !== "Hold";
      const received = timestamp(c.received),
        response = timestamp(c.respondedAt);
      const valid = Number.isFinite(received) && received <= now;
      const sent =
        valid &&
        Number.isFinite(response) &&
        response >= received &&
        response <= now;
      const due =
        valid && !sent && dateKey.format(received) !== dateKey.format(now);
      if (!original || !valid) unknown++;
      else if (eligible) {
        complete++;
        if (sent) {
          responded++;
          times.push(response - received);
          if (dateKey.format(received) === dateKey.format(response)) same++;
        } else if (due) late++;
        else pending++;
      }
      let changed = false;
      for (const e of log) {
        if (!["Quote", "Decline", "Refer"].includes(e.action)) continue;
        decisions++;
        if (e.action === "Refer") referrals++;
        if (e.result?.recommendation && e.result.recommendation !== e.action) {
          overrides++;
          changed = true;
          if (!String(e.override ?? "").trim()) unexplained++;
        }
      }
      const group = c.final
        ? "Closed"
        : result.issues.length
          ? "Clarification"
          : c.route || result.recommendation === "Refer"
            ? "Authority review"
            : result.recommendation === "Decline"
              ? "Outside appetite"
              : "Ready to review";
      const next =
        group === "Clarification"
          ? "Verify missing or conflicting evidence"
          : group === "Authority review"
            ? `Review with ${c.route || result.target}`
            : group === "Outside appetite"
              ? "Check exclusion before entry"
              : group === "Closed"
                ? `Decision: ${c.final}`
                : "Verify values and record decision";
      return {
        i,
        id: c.id,
        name: result.name || "Unnamed applicant",
        group,
        next,
        changed,
        eligible,
        received,
        age: valid ? duration(now - received) : "Unknown",
        sent,
        due,
        final: !!c.final,
      };
    });
    times.sort((a, b) => a - b);
    const middle = Math.floor(times.length / 2);
    const median = times.length
      ? (times[middle] + times[Math.floor((times.length - 1) / 2)]) / 2
      : null;
    const open = rows.filter((x) => !x.final),
      outstanding = rows.filter(
        (x) => x.eligible && !x.sent && x.received <= now,
      );
    return {
      rows,
      open,
      outstanding,
      complete,
      responded,
      same,
      pending,
      late,
      median,
      unknown,
      decisions,
      overrides,
      referrals,
      unexplained,
      counts: groups.map((g) => open.filter((x) => x.group === g).length),
    };
  }
  // Planning inputs only. Dollar figures value available capacity, not payroll cuts.
  function scenario(minutes = 15, rate = 40, cost = 1500) {
    const cap = (n, max) => Math.min(max, Math.max(0, Number(n) || 0));
    const hours = (1200 * cap(minutes, 45)) / 60,
      value = hours * cap(rate, 500),
      spend = cap(cost, 50000);
    return {
      hours,
      remaining: 900 - hours,
      value,
      net: value - spend,
      roi: spend ? ((value - spend) / spend) * 100 : null,
    };
  }
  function mount(element, cases, openCase) {
    const m = measure(cases),
      denominator = m.responded + m.late;
    const stat = (label, value, detail) =>
      `<div class="td-stat"><div>${label}</div><strong>${value}</strong><small>${detail}</small></div>`;
    const controls = [
      ["Minutes saved per file", 15, 45, 1, "min"],
      ["Loaded hourly cost", 40, 500, 5, "USD"],
      ["Monthly tool cost", 1500, 50000, 100, "USD"],
    ];
    const root = document.createElement("div");
    root.className = "td-report";
    element.replaceChildren(root);
    root.innerHTML = `<div class="td-heading"><div><div class="td-kicker">Underwriting operations</div><h1>Executive overview</h1></div><div class="td-stamp">${m.rows.length} sandbox files · Eastern time</div></div>
      <div class="td-metrics">${stat("Open workload", m.open.length, `${m.counts[0]} need clarification · ${m.counts[1]} need authority review`)}${stat("Same-day first response", denominator ? pct(m.same, denominator) : "No results yet", `${m.same} of ${denominator} assessed · ${m.pending} still due today`)}${stat("Median first response", m.median === null ? "No replies yet" : duration(m.median), `${m.responded} of ${m.complete} complete arrivals answered`)}${stat("Human overrides", m.overrides, `${m.decisions} decisions · ${m.referrals} referrals`)}</div>
      <div class="td-pair"><div class="td-box"><div class="td-heading"><h2>Open workload</h2><small>Choose a row to inspect</small></div>
      <div class="td-stack" aria-hidden="true">${m.counts.map((v, i) => `<span class="td-color${i}" style="width:${(100 * v) / (m.open.length || 1)}%"></span>`).join("")}</div>
      <div class="td-groups">${groups.map((g, i) => `<button type="button" data-scope="${i}" ${m.counts[i] ? "" : "disabled"}><i class="td-color${i}"></i>${g}<strong>${m.counts[i]}</strong><span>›</span></button>`).join("")}</div></div>
      <div class="td-box"><h2>Response & oversight</h2><div class="td-checks">${[
        ["Complete files past due", m.late, "late"],
        ["Complete files due today", m.pending, "due"],
        [
          "Files with overrides",
          m.rows.filter((r) => r.changed).length,
          "changed",
        ],
      ]
        .map(
          ([label, n, k]) =>
            `<button type="button" data-scope="${k}" ${n ? "" : "disabled"}>${label}<b>${n}</b><span>›</span></button>`,
        )
        .join("")}</div>
      <small>${m.unexplained ? `${m.unexplained} override(s) missing a reason.` : m.overrides ? "All overrides include an explanation." : "No overrides recorded."} ${m.unknown ? `${m.unknown} file(s) excluded for missing intake or time.` : ""}</small>
      <details><summary>How these metrics work</summary><p>First response is the first human reply logged against a file complete at arrival. Drafts and decisions alone do not count. Same-day uses the New York calendar, including weekends. Answered files and past-due unanswered files form the denominator. Today’s pending files are excluded. Median elapsed time includes answered complete arrivals only, not working hours.</p><p>Open work excludes final decisions. A referral counts as a decision event and stays open until resolved. Overrides compare each human action with its recorded recommendation, not the latest rule run.</p></details></div></div>
      <div class="td-box td-drill"><div class="td-heading"><h2 tabindex="-1" data-title>Priority files</h2><select aria-label="Inspect files" data-filter><option value="open">All open files</option><option value="late">Past due</option><option value="due">Due today</option><option value="changed">Overrides</option>${groups.map((g, i) => `<option value="${i}">${g}</option>`).join("")}<option value="all">All files</option></select></div><div data-files></div></div>
      <div class="td-roi"><div><div class="td-kicker">Planning scenario · not measured savings</div><h2>Capacity & return</h2><p>1,200 files × 45 minutes = <b>900 hours per month</b> of manual entry.</p>
      <div class="td-controls">${controls.map(([label, v, max, step, unit], i) => `<label>${label}<output data-num="${i}">${fmt(v)} ${unit}</output><input type="range" aria-label="${label}" min="0" max="${max}" step="${step}" value="${v}"></label>`).join("")}</div></div><div class="td-impact" aria-live="polite"></div></div>
      <small class="td-note">Capacity value = hours released × loaded hourly cost. Monthly ROI = (capacity value − tool cost) ÷ tool cost. Assumes every file benefits; excludes implementation costs. This is not a forecast of payroll savings.</small>`;
    const select = root.querySelector("[data-filter]"),
      files = root.querySelector("[data-files]");
    let limit = 5;
    function drill() {
      const key = select.value;
      const rows = m.rows
        .filter(
          (r) =>
            key === "all" ||
            (key === "open" && !r.final) ||
            (key === "changed" && r.changed) ||
            (key === "late" && r.eligible && r.due) ||
            (key === "due" && m.outstanding.includes(r) && !r.due) ||
            groups[key] === r.group,
        )
        .sort(
          (a, b) =>
            Number(b.eligible && b.due) - Number(a.eligible && a.due) ||
            a.received - b.received,
        );
      root.querySelector("[data-title]").textContent =
        `${select.selectedOptions[0].textContent} (${rows.length})`;
      root
        .querySelectorAll("button[data-scope]")
        .forEach((b) =>
          b.setAttribute("aria-pressed", String(b.dataset.scope === key)),
        );
      files.innerHTML =
        rows
          .slice(0, limit)
          .map(
            (r) =>
              `<button type="button" data-file="${r.i}"><span class="td-name"><b>${esc(r.name)}</b><small>${esc(r.id)} · ${r.age} since intake</small></span><span class="td-task">${esc(r.next)}</span><span class="td-state ${r.due && r.eligible ? "td-alert" : ""}">${r.sent ? "Responded" : r.eligible && r.due ? "Past due" : r.eligible ? "No response" : "Incomplete at intake"}</span><span>›</span></button>`,
          )
          .join("") || "<p>Nothing in this group.</p>";
      if (rows.length > limit)
        files.insertAdjacentHTML(
          "beforeend",
          `<button type="button" data-more>Show more (${rows.length - limit} remaining)</button>`,
        );
    }
    root.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b || b.disabled) return;
      if (b.dataset.file !== undefined) openCase(Number(b.dataset.file));
      else if (b.dataset.scope !== undefined) {
        select.value =
          select.value === b.dataset.scope ? "open" : b.dataset.scope;
        limit = 5;
        drill();
        root.querySelector("[data-title]").focus();
      } else if (b.hasAttribute("data-more")) {
        limit += 10;
        drill();
      }
    });
    select.onchange = () => {
      limit = 5;
      drill();
    };
    drill();
    function refresh() {
      const inputs = Array.from(root.querySelectorAll("input[type=range]")).map(
        (el, i) => {
          const value = Number(el.value);
          root.querySelector(`[data-num="${i}"]`).textContent =
            `${fmt(value)} ${controls[i][4]}`;
          return value;
        },
      );
      const s = scenario(...inputs);
      root.querySelector(".td-impact").innerHTML =
        `<div><strong>${fmt(s.hours)} h</strong> capacity released monthly</div><div class="td-stack"><span style="width:${(100 * s.hours) / 900}%"></span></div><p>${fmt(s.remaining)} h of entry remaining</p><div class="td-value"><span>Capacity value<b>$${fmt(s.value)}</b></span><span>Net value<b>${s.net < 0 ? "−" : ""}$${fmt(Math.abs(s.net))}</b></span><span>Monthly ROI<b>${s.roi === null ? "N/A" : fmt(s.roi) + "%"}</b></span></div>`;
    }
    root.addEventListener("input", refresh);
    refresh();
  }
  globalThis.Dashboard = Object.freeze({ mount, measure, scenario });
})();
