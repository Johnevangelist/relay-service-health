import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { prepare, report, totals } from "./metrics.mjs";
const raw = JSON.parse(
  readFileSync(new URL("service-usage.json", import.meta.url)),
);
const data = prepare(raw);
const query = (q) => report(data, new URLSearchParams(q));

test("weight by traffic and distinguish no traffic from zero errors", () => {
  assert.equal(
    totals([
      { errors: 1, requests: 10 },
      { errors: 9, requests: 990 },
    ]).rate,
    1,
  );
  assert.equal(totals([{ errors: 0, requests: 0 }]).rate, null);
  assert.equal(totals([{ errors: 0, requests: 10 }]).rate, 0);
});
test("collapse identical copies and withhold every conflicting variant regardless of order", () => {
  const row = raw[0];
  const conflict = { ...row, service: row.service.toUpperCase(), errors: 0 };
  assert.equal(prepare([row, row]).rows.length, 1);
  for (const pair of [
    [row, conflict],
    [conflict, row],
  ])
    assert.equal(prepare(pair).rows.length, 0);
  assert.equal(prepare([row, { ...row, region: "other" }]).rows.length, 2);
  assert.throws(() => prepare([{ ...row, errors: row.requests + 1 }]));
});
test("retain traffic when secondary fields are suspect", () => {
  const row = { ...raw[0], p95_ms: null, cost_usd: -2 };
  const result = prepare([row]);
  assert.equal(result.notes.length, 2);
  assert.equal(result.rows[0].p95_ms, null);
  assert.equal(result.rows[0].requests, row.requests);
});
test("inclusive filters, gaps and invalid inputs", () => {
  const date = "from=2026-10-19&to=2026-10-19";
  assert.equal(query(date).observed, 6);
  assert.equal(query(date + "&service=payments-api").rate, null);
  assert.equal(query("from=2026-10-20&to=2026-10-01"), null);
  assert.equal(query("service=fake"), null);
  assert.equal(query("to=2026-10-12").list[0].change, null);
  assert.equal(query("service=web-gateway&to=2026-10-20").list[0].change, null);
});
test("snapshot coverage and alert", () => {
  const r = query("");
  assert.equal(r.observed, 238);
  assert.equal(r.expected, 240);
  assert.deepEqual(
    r.list.filter((x) => x.alert).map((x) => x.service),
    ["search"],
  );
});

test("independently reconciled snapshot totals", () => {
  const r = query("");
  assert.equal(r.requests, 44133921);
  assert.equal(r.errors, 167073);
  assert.equal(r.notes.length, 6);
  assert.equal(r.list[0].recent.toFixed(2), "2.70");
  assert.equal(r.list[0].prior.toFixed(2), "0.84");
});
