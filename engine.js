/* Tarnfield | auditable, deterministic agents. No network, model, or write access. */
(() => {
  "use strict";
  const rules = Object.freeze({
    edition: "TF-1.0",
    industries: ["Wholesale", "Office", "Retail", "Manufacturing"],
    states: ["IL", "OH", "IN", "WI", "MI", "PA", "NY", "TX", "CA"],
    buildings: ["Masonry", "Noncombustible", "Fire resistive"],
    excluded: ["Fireworks", "Explosives"],
    limits: { Underwriter: 10000000, Senior: 50000000, CUO: Infinity },
  });
  const guide =
    `${rules.edition} · Illustrative appetite guide | Quarterly review\n` +
    `Standard: ${rules.industries.join(", ")} in ${rules.states.join(", ")}. Construction: ${rules.buildings.join(", ")}. All sites must match the application state and share its construction.\n` +
    `Excluded industries: ${rules.excluded.join(", ")} (recommend decline). Other exceptions must be referred. Senior reviews exceptions; CUO handles escalations.\n` +
    `Quote authority: Underwriter through $10M inclusive, Senior through $50M inclusive, CUO above.\n` +
    `Require insured, industry, state, construction and whole-dollar TIV matching the sum of all scheduled sites; five or more years of loss history issued within 90 days. Missing or inconsistent evidence blocks clearance. A person always decides.`;
  const day = 86400000;
  const date = (days) =>
    new Date(Date.now() - day * days).toISOString().slice(0, 10);
  const usd = (n) => "$" + n.toLocaleString("en-US");
  function sample(
    name,
    industry,
    state,
    building,
    tiv,
    sites,
    age,
    note,
    losses,
  ) {
    return {
      application: `Insured: ${name}\nIndustry: ${industry}\nState: ${state}\nConstruction: ${building}\nTIV: ${usd(tiv)}`,
      schedule: sites
        .map(
          ([site, value], i) =>
            `Location ${i + 1}: ${site}, ${state} | ${usd(value)}`,
        )
        .join("\n"),
      claims: `Years: 5\nIssued: ${date(age)}\nLosses: ${losses}`,
      note,
    };
  }
  const samples = [
    sample(
      "Harbor Office Supply",
      "Wholesale",
      "IL",
      "Masonry",
      8400000,
      [
        ["15 Lake St, Chicago", 5100000],
        ["410 Green Ave, Aurora", 3300000],
      ],
      18,
      "Keystone Brokers | Property and general liability renewal. Please review both distribution sites.",
      "One water claim, $18,000 paid and closed.",
    ),
    sample(
      "Maple & Main Stores",
      "Retail",
      "OH",
      "Noncombustible",
      7200000,
      [
        ["28 Main St, Dayton", 4100000],
        ["127 Hill Rd, Columbus", 3500000],
      ],
      31,
      "Elm Brokerage | We revised the second location after renovations. Please check the final values.",
      "None reported.",
    ),
    sample(
      "Ironwood Components",
      "Manufacturing",
      "PA",
      "Fire resistive",
      18600000,
      [["600 Valley Rd, Erie", 18600000]],
      6,
      "Commonwealth Risk | Property and general liability for the new plant.",
      "One theft, $11,500 paid and closed.",
    ),
    sample(
      "Summit Pyrotechnics",
      "Fireworks",
      "IN",
      "Masonry",
      4600000,
      [["31 Quarry Ln, Gary", 4600000]],
      11,
      "Union Brokers | Seeking terms for seasonal fireworks storage.",
      "None reported.",
    ),
    sample(
      "Willow Point Design",
      "Office",
      "WI",
      "Masonry",
      3250000,
      [["85 Pine Way, Madison", 3250000]],
      121,
      "Bay Risk | The carrier has not yet released an updated loss run.",
      "None reported.",
    ),
    sample(
      "Pacific Allied Logistics",
      "Wholesale",
      "CA",
      "Noncombustible",
      62700000,
      [
        ["8 Orchard Dr, Fresno", 31700000],
        ["270 Park St, Stockton", 31000000],
      ],
      21,
      "Coastline Insurance | Both facilities are on this submission.",
      "Two closed property claims totaling $64,000.",
    ),
  ];

  // Read-only tools. Never infer a missing dollar value, or sum only the parseable rows.
  const tools = {
    lines(text) {
      return typeof text === "string"
        ? text.split(/\r\n|\r|\n/).filter((s) => s.trim())
        : [];
    },
    money(text) {
      const s = text.trim();
      if (!/^\$?\s*(?:[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)(?:\.00)?$/.test(s))
        return 0;
      const n = Number(s.replace(/[$,\s]/g, ""));
      return Number.isSafeInteger(n) ? n : 0;
    },
    age(iso) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return NaN;
      const epoch = Date.parse(iso + "T00:00:00Z");
      return Number.isFinite(epoch) &&
        new Date(epoch).toISOString().startsWith(iso)
        ? (Date.parse(date(0)) - epoch) / day
        : NaN;
    },
    inList(list, str) {
      return list.some((v) => v.toLowerCase() === str.toLowerCase());
    },
    authority(value) {
      return value > rules.limits.Senior
        ? "CUO"
        : value > rules.limits.Underwriter
          ? "Senior"
          : "Underwriter";
    },
  };
  function run(docs = {}, role = "Underwriter") {
    const r = {
      name: "",
      industry: "",
      state: "",
      construction: "",
      tiv: 0,
      scheduleTiv: 0,
      years: 0,
      issued: "",
      issues: [],
      recommendation: "Hold",
      reasons: [],
      target: "Assistant",
      trace: [],
      evidence: [],
    };
    const block = (msg) => {
      if (!r.issues.includes(msg)) r.issues.push(msg);
    };
    const cite = (field, value, source, line) =>
      r.evidence.push({ field, value, source, line });
    const read = (source) => tools.lines(docs?.[source]);
    function field(source, label, pattern) {
      const values = [];
      for (const line of read(source)) {
        const pair = line.match(/^\s*([^:]+):\s*(.*?)\s*$/);
        if (!pair || !pattern.test(pair[1].trim())) continue;
        cite(label, pair[2], source, line);
        values.push(pair[2]);
      }
      if (values.length > 1)
        block(`Confirm duplicate ${label} entries in the ${source}.`);
      const val = values[0] || "";
      if (
        /^(?:n\/?a|none|not provided|unknown|tbd|pending|null|[-?]+)?$/i.test(
          val,
        )
      ) {
        block(`Request ${label} for the ${source}.`);
        return "";
      }
      return val;
    }
    function intake() {
      const app = (label, pattern) => field("application", label, pattern);
      r.name = app("Insured", /^(?:named )?insured(?: name)?$/i);
      r.industry = app("Industry", /^industry$/i);
      r.state = app("State", /^state$/i).toUpperCase();
      r.construction = app("Construction", /^construction(?: type)?$/i);
      const declared = app("TIV", /^(?:tiv|total insured value)$/i);
      r.tiv = tools.money(declared);
      if (declared && !r.tiv)
        block("Request a valid application TIV in positive whole US dollars.");
      if (r.state && !/^[A-Z]{2}$/.test(r.state))
        block("Confirm the two-letter US state code.");
      for (const line of read("note")) {
        cite("Broker note", line.trim(), "note", line);
        for (const m of line.matchAll(
          /\b(?:tiv|total insured value|total insurance value)\s*(?:is|of|to|=|:)?\s*(?:usd\s*)?\$?\s*([\d,]+(?:\.\d+)?)\s*(million|thousand|m|k)?\b/gi,
        )) {
          const unit = (m[2] || "").toLowerCase();
          const amount = unit
            ? Number(m[1].replaceAll(",", "")) *
              (unit.startsWith("m") ? 1000000 : 1000)
            : tools.money(m[1]);
          if (!amount || amount !== r.tiv)
            block("Confirm the broker note TIV against the application.");
        }
        const match = line.match(/^\s*(?:tiv|total insured value):\s*(.*)$/i);
        if (match && (!r.tiv || tools.money(match[1]) !== r.tiv))
          block("Confirm the broker note TIV against the application.");
      }
      r.trace.push(
        `Intake · ${r.evidence.filter((e) => e.source === "application").length} labeled application entries captured with source lines.`,
      );
    }
    const exceptions = [];
    function screen() {
      const excluded = tools.inList(rules.excluded, r.industry);
      if (excluded)
        r.reasons.push(
          `${r.industry} is an excluded industry under ${rules.edition}.`,
        );
      for (const [label, value, list] of [
        ["Industry", r.industry, rules.industries],
        ["State", r.state, rules.states],
        ["Construction", r.construction, rules.buildings],
      ]) {
        if (
          value &&
          !tools.inList(list, value) &&
          !(excluded && label === "Industry")
        )
          exceptions.push(`${label}: ${value} is outside the standard guide.`);
      }
      r.reasons.push(...exceptions);
      r.trace.push(
        `Appetite · ${rules.edition} checked before policy entry: ${excluded ? "excluded industry" : exceptions.length ? "exception found" : r.industry && r.state && r.construction ? "standard class" : "incomplete classification"}.`,
      );
      return excluded;
    }
    function reconcile() {
      const rows = read("schedule"),
        ids = new Set(),
        addresses = new Set();
      let sum = 0,
        valid = true;
      if (!rows.length)
        block("Request a schedule of locations and insured values.");
      rows.forEach((line, idx) => {
        const parts = line.match(
          /^\s*Location\s+(\d+)\s*:\s*([^|]+)\|\s*([^|]+)$/i,
        );
        const amount = parts ? tools.money(parts[3]) : 0;
        const addr = parts?.[2].trim().toLowerCase().replace(/\s+/g, " ");
        const state = addr
          ?.match(/,\s*([a-z]{2})(?:\s+\d{5}(?:-\d{4})?)?$/i)?.[1]
          .toUpperCase();
        const id = Number(parts?.[1]);
        cite(
          parts ? `Location ${parts[1]}` : `Row ${idx + 1}`,
          amount ? usd(amount) : "Unverified",
          "schedule",
          line,
        );
        if (
          !state ||
          !addr.split(",")[0].trim() ||
          !amount ||
          !Number.isSafeInteger(id) ||
          id < 1
        ) {
          valid = false;
          block(
            `Clarify schedule row ${idx + 1}: use Location 1: address, ST | $value.`,
          );
          return;
        }
        if (ids.has(id) || addresses.has(addr)) {
          valid = false;
          block(`Confirm duplicate site on schedule row ${idx + 1}.`);
        }
        if (r.state && state !== r.state)
          block(
            `Confirm location ${id} in ${state} against application state ${r.state}.`,
          );
        ids.add(id);
        addresses.add(addr);
        sum += amount;
      });
      if (!Number.isSafeInteger(sum)) {
        valid = false;
        block("Verify schedule total: exceeds safe numeric range.");
      }
      r.scheduleTiv = valid ? sum : 0;
      if (r.tiv && r.scheduleTiv && r.tiv !== r.scheduleTiv) {
        block(
          `Confirm the correct TIV with the broker: application ${usd(r.tiv)} vs schedule ${usd(r.scheduleTiv)}. Request corrected documents.`,
        );
      }
      r.trace.push(
        `Reconciliation · ${rows.length} schedule rows. ${r.scheduleTiv && r.tiv ? `${usd(r.scheduleTiv)} ${r.scheduleTiv === r.tiv ? "matches" : "differs from"} ${usd(r.tiv)}.` : "No reliable comparison."}`,
      );
    }
    function lossHistory() {
      const years = field("claims", "Years", /^(?:years|years covered)$/i);
      r.years = /^\d{1,2}$/.test(years) ? Number(years) : 0;
      r.issued = field("claims", "Issued", /^(?:issued|issue date)$/i);
      for (const line of read("claims"))
        if (/^\s*losses:/i.test(line))
          cite(
            "Losses",
            line.split(":").slice(1).join(":").trim(),
            "claims",
            line,
          );
      const losses = read("claims").filter((line) => /^\s*losses:/i.test(line));
      if (
        !losses.length ||
        losses.some((line) =>
          /^\s*losses:\s*(?:unknown|not provided|pending|tbd|n\/a|[-?]+)?[. ]*$/i.test(
            line,
          ),
        )
      )
        block("Provide the loss detail or an explicit statement of no losses.");
      const age = tools.age(r.issued);
      if (r.years < 5) block("Request at least five years of claims history.");
      if (!Number.isFinite(age) || age < 0 || age > 90)
        block(
          "Request loss runs issued within the last 90 days with a valid YYYY-MM-DD issue date.",
        );
      r.trace.push(
        `Claims · ${r.years || "Unverified"} years; ${Number.isFinite(age) ? `${age} days since issue` : "date not verified"} (UTC).`,
      );
    }
    function route(excluded) {
      if (!Object.hasOwn(rules.limits, role))
        block("Select an authorized underwriting role.");
      const required = tools.authority(r.tiv);
      if (r.issues.length) {
        r.reasons.unshift(
          "Resolve open evidence checks before clearance. Do not write to the policy system.",
        );
      } else if (excluded) {
        r.recommendation = "Decline";
        r.target = role;
      } else if (exceptions.length || r.tiv > rules.limits[role]) {
        r.recommendation = "Refer";
        r.target =
          required === "CUO" || role !== "Underwriter" ? "CUO" : "Senior";
        if (exceptions.length)
          r.reasons.push(
            "Guide exceptions require referral, not a standard quote.",
          );
        if (r.tiv > rules.limits[role])
          r.reasons.push(
            `${usd(r.tiv)} exceeds ${role} authority of ${usd(rules.limits[role])}. Requires ${required}.`,
          );
      } else {
        r.recommendation = "Quote";
        r.target = role;
        r.reasons.push(
          `Standard industry, state and construction under ${rules.edition}.`,
          `Verified ${usd(r.tiv)} is within ${role} authority. Claims history passes recency and duration checks.`,
        );
      }
      r.trace.push(
        `Routing · ${r.recommendation} → ${r.target}. Advisory only; no decision or policy write.`,
      );
    }
    intake();
    const excluded = screen();
    reconcile();
    lossHistory();
    route(excluded);
    return r;
  }
  globalThis.Engine = Object.freeze({ run, samples, guide });
})();
