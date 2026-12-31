const test = require("node:test"),
  assert = require("node:assert/strict");
require("./engine.js");
require("./evaluation.js");
for (const x of Evaluation.checks())
  test("Gate: " + x.label, () => assert.equal(x.actual, x.want));
