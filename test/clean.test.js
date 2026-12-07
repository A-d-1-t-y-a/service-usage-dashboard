const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { cleanRecords } = require('../src/clean');

const row = (overrides = {}) => ({
  date: '2026-10-01',
  service: 'auth-api',
  region: 'ap-south-1',
  requests: 1000,
  errors: 10,
  p95_ms: 100,
  cost_usd: 5,
  ...overrides,
});

const types = (issues) => issues.map((i) => i.type);

test('drops exact duplicates and records the issue', () => {
  const { records, issues } = cleanRecords([row(), row()]);
  assert.equal(records.length, 1);
  assert.deepEqual(types(issues), ['duplicate_removed']);
});

test('normalises service name casing and whitespace', () => {
  const { records, issues } = cleanRecords([row({ service: '  Auth-API ' })]);
  assert.equal(records[0].service, 'auth-api');
  assert.deepEqual(types(issues), ['renamed_service']);
});

test('keeps canonical row and quarantines a conflicting mis-cased row for the same day', () => {
  const { records, issues } = cleanRecords([row({ service: 'Auth-API', requests: 9999 }), row()]);
  assert.equal(records.length, 1);
  assert.equal(records[0].requests, 1000);
  assert.deepEqual(types(issues), ['conflict_quarantined']);
});

test('null latency is kept as null rather than zero', () => {
  const { records, issues } = cleanRecords([row({ p95_ms: null })]);
  assert.equal(records[0].p95_ms, null);
  assert.equal(records[0].requests, 1000);
  assert.deepEqual(types(issues), ['missing_latency']);
});

test('negative cost is excluded, the rest of the row is kept', () => {
  const { records, issues } = cleanRecords([row({ cost_usd: -12.5 })]);
  assert.equal(records[0].cost_usd, null);
  assert.deepEqual(types(issues), ['invalid_cost']);
});

test('rows with impossible counts or bad dates are dropped', () => {
  const { records, issues } = cleanRecords([
    row({ errors: 2000 }),
    row({ requests: -1 }),
    row({ requests: '1000' }),
    row({ date: '2026-02-30' }),
    row({ service: '' }),
    null,
  ]);
  assert.equal(records.length, 0);
  assert.equal(issues.filter((i) => i.type === 'dropped_invalid').length, 6);
});

test('reports days a service is missing', () => {
  const { issues } = cleanRecords([
    row({ date: '2026-10-01' }),
    row({ date: '2026-10-03' }),
    row({ date: '2026-10-02', service: 'ledger' }),
  ]);
  const gaps = issues.filter((i) => i.type === 'missing_day').map((i) => `${i.service}@${i.date}`);
  assert.deepEqual(gaps, ['auth-api@2026-10-02', 'ledger@2026-10-01', 'ledger@2026-10-03']);
});

test('real dataset: every known rough edge is handled', () => {
  const raw = require(path.join(__dirname, '..', 'data', 'service-usage.json'));
  const { records, issues } = cleanRecords(raw);
  const services = [...new Set(records.map((r) => r.service))];
  assert.equal(services.length, 8);
  assert.equal(records.length, 239);
  assert.equal(new Set(records.map((r) => `${r.date}|${r.service}`)).size, records.length);
  assert.ok(records.every((r) => r.cost_usd === null || r.cost_usd >= 0));

  const summary = types(issues).sort();
  assert.deepEqual(summary, [
    'conflict_quarantined',
    'duplicate_removed',
    'invalid_cost',
    'missing_day',
    'missing_latency',
    'missing_latency',
  ]);
  assert.ok(issues.some((i) => i.type === 'missing_day' && i.service === 'web-gateway' && i.date === '2026-10-19'));
});
