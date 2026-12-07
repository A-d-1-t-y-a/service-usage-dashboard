const test = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('../src/server');

let server;
let base;

test.before(async () => {
  server = createServer();
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://localhost:${server.address().port}`;
});

test.after(() => server.close());

const get = async (path) => {
  const res = await fetch(base + path);
  return { status: res.status, body: res.headers.get('content-type').includes('json') ? await res.json() : await res.text() };
};

test('GET /api/meta lists the eight services and the date span', async () => {
  const { status, body } = await get('/api/meta');
  assert.equal(status, 200);
  assert.equal(body.services.length, 8);
  assert.equal(body.minDate, '2026-10-01');
  assert.equal(body.maxDate, '2026-10-30');
});

test('GET /api/summary honours service and date filters', async () => {
  const { status, body } = await get('/api/summary?service=Search&from=2026-10-10&to=2026-10-12');
  assert.equal(status, 200);
  assert.deepEqual(body.services.map((s) => s.service), ['search']);
  assert.equal(body.totals.days, 3);
  assert.ok(body.dataQuality.every((i) => i.service === 'search'));
});

test('bad filters are rejected with 400', async () => {
  for (const q of ['service=nope', 'from=yesterday', 'from=2026-10-20&to=2026-10-01']) {
    const { status, body } = await get(`/api/summary?${q}`);
    assert.equal(status, 400, q);
    assert.ok(body.error);
  }
});

test('serves the page and refuses path traversal', async () => {
  assert.equal((await get('/')).status, 200);
  assert.equal((await get('/..%2Fpackage.json')).status, 404);
  assert.equal((await get('/api/unknown')).status, 404);
});
