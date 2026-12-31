const test = require("node:test"),
  assert = require("node:assert/strict");
require("./engine.js");
require("./dashboard.js");
const now = Date.parse("2026-12-31T16:00:00Z"),
  caseOf = (i, age = 60, elapsed = null) => {
    const received = now - age * 60000;
    const docs = Engine.samples[i];
    return {
      docs,
      id: "T-" + i,
      received,
      respondedAt:
        elapsed === null
          ? undefined
          : new Date(received + elapsed * 60000).toISOString(),
      log: [{ action: "Intake processed", result: Engine.run(docs) }],
    };
  };
test("Initial queue is partitioned and has no invented responses", () => {
  const m = Dashboard.measure(
    Engine.samples.map((_, i) => caseOf(i)),
    now,
  );
  assert.deepEqual(m.counts, [2, 2, 1, 1]);
  assert.equal(m.complete, 4);
  assert.equal(m.median, null);
  assert.equal(m.responded, 0);
  assert.equal(m.pending, 4);
  assert.equal(m.decisions, 0);
});
test("An unlogged draft, final decision or incomplete arrival is not a first response", () => {
  const c = caseOf(0);
  c.log.unshift({ action: "Broker request prepared" });
  c.final = "Quote";
  const incomplete = caseOf(1, 60, 5);
  incomplete.docs = Engine.samples[0];
  const m = Dashboard.measure([c, incomplete], now);
  assert.equal(m.complete, 1);
  assert.equal(m.responded, 0);
  assert.equal(m.pending, 1);
  assert.equal(m.open.length, 1);
});
test("First response uses Eastern date, not elapsed 24h. Past-due unanswered files count separately", () => {
  const m = Dashboard.measure(
    [caseOf(0, 720, 90), caseOf(0, 120, 10), caseOf(0, 720), caseOf(0, 10)],
    now,
  );
  assert.equal(m.same, 1);
  assert.equal(m.late, 1);
  assert.equal(m.pending, 1);
  assert.equal(m.responded, 2);
  assert.equal(m.median, 50 * 60000);
});
test("Invalid response timestamps never count as replies", () => {
  const m = Dashboard.measure(
    [caseOf(0, 1, 5), caseOf(0, 10, -1), { ...caseOf(0), received: "invalid" }],
    now,
  );
  assert.equal(m.responded, 0);
  assert.equal(m.unknown, 1);
  assert.equal(m.pending, 2);
});
test("A referral and a later quote produce two signed events and one file-level override", () => {
  const c = caseOf(0);
  c.log.unshift(
    { action: "Quote", result: { recommendation: "Quote" } },
    {
      action: "Refer",
      result: { recommendation: "Quote" },
      override: "Demand second review",
    },
  );
  const m = Dashboard.measure([c], now);
  assert.equal(m.decisions, 2);
  assert.equal(m.overrides, 1);
  assert.equal(m.referrals, 1);
  assert.equal(m.unexplained, 0);
  assert.equal(m.rows[0].changed, true);
});
test("Planning scenario: cap hours, distinguish net from gross, avoid divide-by-zero", () => {
  assert.deepEqual(Dashboard.scenario(15, 40, 1500), {
    hours: 300,
    remaining: 600,
    value: 12000,
    net: 10500,
    roi: 700,
  });
  assert.equal(Dashboard.scenario(80, 40, 0).roi, null);
  assert.equal(Dashboard.scenario(80, 40, 0).hours, 900);
  assert.equal(Dashboard.scenario(-10, 40, 100).roi, -100);
});
test("Empty workspace is a zero state, not a 100% pass", () => {
  const m = Dashboard.measure([], now);
  assert.equal(m.median, null);
  assert.equal(m.complete, 0);
  assert.equal(m.same, 0);
  assert.equal(m.open.length, 0);
});
