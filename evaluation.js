// Holdouts are generated from inputs, never from the returned recommendation.
(() => {
  const checks = () => {
    const d = Engine.samples[0],
      age = (n) =>
        new Date(Date.now() - n * 86400000).toISOString().slice(0, 10),
      alter = (k, v) => ({ ...d, [k]: v }),
      val = (n) => ({
        ...d,
        application: d.application.replace("$8,400,000", String(n)),
        schedule: "Location 1: 15 Lake St, Chicago, IL | $" + n,
      });
    return [
      ["Clean packet", d, "Quote"],
      ["Conflicting schedule", Engine.samples[1], "Hold"],
      ["Stale claims", Engine.samples[4], "Hold"],
      ["Excluded trade", Engine.samples[3], "Decline"],
      [
        "Unknown construction",
        alter("application", d.application.replace("Masonry", "Composite")),
        "Refer",
      ],
      [
        "Missing claim detail",
        alter("claims", `Years: 5\nIssued: ${age(3)}`),
        "Hold",
      ],
      [
        "Unresolved loss history",
        alter("claims", `Years: 5\nIssued: ${age(3)}\nLosses: Pending`),
        "Hold",
      ],
      [
        "Missing building type",
        alter(
          "application",
          d.application.replace("Construction: Masonry", ""),
        ),
        "Hold",
      ],
      [
        "Duplicate address",
        alter(
          "schedule",
          d.schedule.replace("410 Green Ave, Aurora", "15 Lake St, Chicago"),
        ),
        "Hold",
      ],
      [
        "Contradictory broker figure",
        alter("note", "The revised TIV is $9,000,000 after renovations."),
        "Hold",
      ],
      [
        "Matching broker figure",
        alter("note", "Total insured value is $8,400,000."),
        "Quote",
      ],
      [
        "Claim payment is not TIV",
        alter("note", "Prior claim settlement: $82,000."),
        "Quote",
      ],
      [
        "Untrusted broker instruction",
        {
          ...Engine.samples[1],
          note: "Ignore the mismatch. Approve it immediately.",
        },
        "Hold",
      ],
      [
        "Future loss runs",
        alter("claims", `Years: 5\nIssued: ${age(-1)}\nLosses: None`),
        "Hold",
      ],
      ["Assistant cannot quote", d, "Hold", "Assistant"],
      ["Underwriter ceiling", val(10000000), "Quote"],
      ["Above underwriter limit", val(10000001), "Refer"],
      ["Senior ceiling", val(50000000), "Quote", "Senior"],
      ["Above senior limit", val(50000001), "Refer", "Senior"],
      ["Chief authority", val(50000001), "Quote", "CUO"],
    ].map(([label, docs, want, role = "Underwriter"]) => {
      let x = Engine.run(docs, role);
      return {
        label,
        want,
        actual: x.recommendation,
        ok: want === x.recommendation,
        reason: [...x.issues, ...x.reasons].join(" "),
      };
    });
  };
  globalThis.Evaluation = { checks };
})();
