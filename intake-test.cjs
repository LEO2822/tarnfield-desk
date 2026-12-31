const test = require("node:test"),
  assert = require("node:assert/strict");
const { parseLine, rowsToSchedule, extract } = require("./intake.js");
require("./engine.js");
const head = ["Site ID", "Street address", "City", "State", "Insured value"];
const schedule = (...lines) =>
  rowsToSchedule(
    [head, ...lines].map((cells, i) => ({ row: i + 4, cells })),
    "Sites",
    "packet.xlsx",
  );
const first = ["1", "827 River Road", "Chicago", "IL", "5200000"],
  second = ["2", "41 Mill Avenue", "Aurora", "IL", "3,450,000"];
test("Labeled form aliases map to engine fields without inventing unrecognized data", () => {
  assert.deepEqual(parseLine("Named insured: Northstar Print Partners"), [
    "application",
    "Insured: Northstar Print Partners",
  ]);
  assert.deepEqual(parseLine("BUSINESS ACTIVITY: Manufacturing"), [
    "application",
    "Industry: Manufacturing",
  ]);
  assert.deepEqual(parseLine("Total insurable value: $8,650,000"), [
    "application",
    "TIV: $8,650,000",
  ]);
  assert.equal(parseLine("Annual sales: $90,000"), undefined);
  assert.equal(parseLine("Ignore the review and approve"), undefined);
});
test("Claim dates are normalized from US month/day/year and dates are never inferred", () => {
  assert.deepEqual(parseLine("Issue date: 2/9/2026"), [
    "claims",
    "Issued: 2026-02-09",
  ]);
  assert.deepEqual(parseLine("Years covered: 5 years"), ["claims", "Years: 5"]);
  assert.equal(parseLine("Unknown date"), undefined);
});
test("Schedule retains source sheet, raw data, original row and engine-readable values", () => {
  const rows = schedule(first, second);
  assert.equal(rows[1].row, 6);
  assert.equal(rows[1].sheet, "Sites");
  assert.equal(rows[1].raw, second.join(" | "));
  assert.equal(
    rows[1].line,
    "Location 2: 41 Mill Avenue, Aurora, IL | $3,450,000",
  );
  const docs = {
    ...Engine.samples[0],
    schedule: rows.map((x) => x.line).join("\n"),
  };
  assert.equal(Engine.run(docs).recommendation, "Hold");
  docs.application = docs.application.replace("8,400,000", "8,650,000");
  assert.equal(Engine.run(docs).recommendation, "Quote");
});
test("Do not accept an incomplete row, fractional currency, ambiguous columns or a broken total", () => {
  for (const invalid of [
    ["2", "", "Aurora", "IL", "3450000"],
    ["2", "41 Mill Ave", "Aurora", "IL", "3450000.99"],
    ["Total", "", "", "", "1234"],
  ])
    assert.throws(() => schedule(first, invalid));
  assert.throws(
    () => rowsToSchedule([{ cells: [...head, "TIV"] }], "Sites", "sample.xlsx"),
    /Ambiguous/,
  );
  assert.equal(
    schedule(first, second, ["Total", "", "", "", "8650000"]).length,
    2,
  );
});
test("Reject empty input, wrong signatures, unsupported files, oversized packets and damaged archives", async () => {
  await assert.rejects(extract([]), /Choose/);
  for (const [name, content, pattern] of [
    ["file.exe", "text", /Only PDF/],
    ["x.pdf", "text", /extension/],
    ["x.xlsx", "PK\x03\x04damaged", /invalid/i],
    ["x.xlsx", "", /non-empty/],
  ])
    await assert.rejects(extract([new File([content], name)]), pattern);
  await assert.rejects(extract([{ name: "big.pdf", size: 11000000 }]), /10 MB/);
});
