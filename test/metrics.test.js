const test = require('node:test');
const assert = require('node:assert/strict');
const { aggregate, summarize } = require('../src/metrics');
const { loadDataset } = require('../src/server');

const day = (n) => `2026-10-${String(n).padStart(2, '0')}`;

function series(service, days, fn) {
  return Array.from({ length: days }, (_, i) => ({
    date: day(i + 1),
    service,
    region: 'r',
    requests: 1000,
    errors: 10,
    p95_ms: 100,
    cost_usd: 1,
    ...fn(i),
  }));
}

test('aggregate weights error rate by requests and skips unknown latency/cost', () => {
  const result = aggregate([
    { date: day(1), requests: 1000, errors: 10, p95_ms: 100, cost_usd: 2 },
    { date: day(2), requests: 3000, errors: 90, p95_ms: null, cost_usd: null },
  ]);
  assert.equal(result.errorRate, 100 / 4000);
  assert.equal(result.p95Ms, 100);
  assert.equal(result.costUsd, 2);
  assert.equal(result.costPerMillion, 2000);
});

test('flags a service whose error rate and latency climb in the last week', () => {
  const records = [
    ...series('steady', 14, () => ({})),
    ...series('worsening', 14, (i) => (i >= 7 ? { errors: 40, p95_ms: 300 } : {})),
  ];
  const s = summarize(records, []);
  assert.deepEqual(
    s.alerts.map((a) => `${a.service}:${a.metric}:${a.severity}`),
    ['worsening:error_rate:critical', 'worsening:p95_ms:critical'],
  );
  assert.equal(s.services.find((x) => x.service === 'steady').status, 'ok');
  assert.equal(s.services.find((x) => x.service === 'worsening').status, 'critical');
});

test('no trend or alerts when the range is too short to compare', () => {
  const records = series('worsening', 3, (i) => ({ errors: 10 * (i + 1) }));
  const s = summarize(records, []);
  assert.equal(s.trend, null);
  assert.deepEqual(s.alerts, []);
});

test('filters by service and date range', () => {
  const records = [...series('a', 10, () => ({})), ...series('b', 10, () => ({}))];
  const s = summarize(records, [], { service: 'a', from: day(3), to: day(5) });
  assert.deepEqual(s.services.map((x) => x.service), ['a']);
  assert.equal(s.totals.days, 3);
  assert.equal(s.totals.requests, 3000);
});

test('real dataset: search is the service flagged as getting worse', () => {
  const { records, issues } = loadDataset();
  const s = summarize(records, issues);
  const flagged = [...new Set(s.alerts.map((a) => a.service))];
  assert.deepEqual(flagged, ['search']);
});
