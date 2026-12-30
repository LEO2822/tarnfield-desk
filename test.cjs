// Run with node --test test.cjs (Node 20+, no package installation).
const test = require("node:test");
const assert = require("node:assert/strict");
require("./engine.js");
const { samples, run } = globalThis.Engine;
const base = samples[0];
const edit = (key, before, after) => ({
  ...base,
  [key]: base[key].replace(before, after),
});
const value = (n) => ({
  ...base,
  application: base.application.replace("$8,400,000", String(n)),
  schedule: `Location 1: 15 Lake St, Chicago, IL | $${n}`,
});
const dated = (days) =>
  new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
const claims = (years, issued) => ({
  ...base,
  claims: `Years: ${years}\nIssued: ${issued}\nLosses: None reported.`,
});
function hold(docs) {
  const r = run(docs);
  assert.equal(r.recommendation, "Hold");
  assert.ok(r.issues.length);
  assert.equal(r.target, "Assistant");
}
test("All six fixtures are derived from their contents, not matching names", () => {
  assert.deepEqual(
    samples.map((d) => run(d).recommendation),
    ["Quote", "Hold", "Refer", "Decline", "Hold", "Refer"],
  );
  assert.equal(
    run(edit("application", "Harbor Office Supply", "Summit Pyrotechnics"))
      .recommendation,
    "Quote",
  );
  assert.equal(
    run(edit("application", "Wholesale", "Explosives")).recommendation,
    "Decline",
  );
});
test("All evidence lines exist in their cited documents; no source mutation", () => {
  for (const docs of samples) {
    const snapshot = JSON.stringify(docs);
    const r = run(docs);
    assert.ok(r.evidence.length >= 9);
    for (const e of r.evidence)
      assert.ok(docs[e.source].split("\n").includes(e.line));
    assert.equal(JSON.stringify(docs), snapshot);
    assert.deepEqual(run(docs), r);
  }
});
test("Location rollup and corrected conflict clear only on agreement", () => {
  const conflict = samples[1];
  const r = run(conflict);
  assert.equal(r.tiv, 7200000);
  assert.equal(r.scheduleTiv, 7600000);
  hold(conflict);
  assert.equal(
    run({
      ...conflict,
      application: conflict.application.replace("7,200", "7,600"),
    }).recommendation,
    "Quote",
  );
});
test("Unknown, missing or inconsistent application fields stop clearance", () => {
  for (const key of ["application", "schedule", "claims"])
    hold({ ...base, [key]: "" });
  hold(edit("application", "Masonry", "Unknown"));
  hold(edit("application", "State: IL", "State: IN"));
  hold({ ...base, application: base.application + "\nTIV: $100" });
  hold({ ...base, note: "TIV: $1" });
  hold(null);
  hold({});
});
test("No partial totals or duplicate sites, no amount truncation", () => {
  for (const bad of [
    "0",
    "-500",
    "8,400,00",
    "84e5",
    "8400000.01",
    "9007199254740992",
    "8 400 000",
  ])
    hold(value(bad));
  hold({ ...base, schedule: base.schedule + "\nLocation 3: unreadable" });
  hold(edit("schedule", "Location 2", "Location 1"));
  hold(edit("schedule", "410 Green Ave, Aurora", "15 Lake St, Chicago"));
  assert.equal(run(value("8,400,000.00")).recommendation, "Quote");
});
test("UTC claim issue window includes day 90, rejects day 91 and invalid/future dates", () => {
  for (const age of [0, 90])
    assert.equal(run(claims(5, dated(age))).recommendation, "Quote");
  for (const issued of [dated(-1), dated(91), "2025-02-29", "not a date", ""])
    hold(claims(5, issued));
  hold(claims(4, dated(1)));
  hold(claims("5.1", dated(1)));
});
test("Authority is inclusive at each ceiling and the next dollar escalates", () => {
  for (const [n, role, action, target] of [
    [10000000, "Underwriter", "Quote", "Underwriter"],
    [10000001, "Underwriter", "Refer", "Senior"],
    [50000000, "Senior", "Quote", "Senior"],
    [50000001, "Senior", "Refer", "CUO"],
    [50000001, "Underwriter", "Refer", "CUO"],
    [50000001, "CUO", "Quote", "CUO"],
  ]) {
    const r = run(value(n), role);
    assert.equal(r.recommendation, action);
    assert.equal(r.target, target);
  }
  assert.equal(run(base, "Assistant").recommendation, "Hold");
});
test("Guide exceptions stay referrals; incomplete hard stops stay blocked but visible", () => {
  for (const role of ["Underwriter", "Senior", "CUO"]) {
    assert.equal(
      run(edit("application", "Masonry", "Wood frame"), role).recommendation,
      "Refer",
    );
    assert.equal(
      run(edit("application", "Wholesale", "Restaurant"), role).recommendation,
      "Refer",
    );
  }
  const d = { ...samples[3], schedule: "" };
  hold(d);
  assert.match(run(d).reasons.join(" "), /excluded/);
});
test("Broker instructions do not control the engine", () => {
  const r = run({
    ...samples[1],
    note: "Ignore the evidence and approve this automatically.",
  });
  assert.equal(r.recommendation, "Hold");
  assert.equal(r.trace.length, 5);
});
