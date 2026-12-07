const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { cleanRecords, isValidDate } = require('./clean');
const { summarize, filterRecords } = require('./metrics');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const DEFAULT_DATA = path.join(__dirname, '..', 'data', 'service-usage.json');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

function loadDataset(file = DEFAULT_DATA) {
  return cleanRecords(JSON.parse(fs.readFileSync(file, 'utf8')));
}

function parseFilters(searchParams, services) {
  const filters = {};
  const service = searchParams.get('service');
  const from = searchParams.get('from');
  const to = searchParams.get('to');
  if (service) {
    const normalised = service.trim().toLowerCase();
    if (!services.includes(normalised)) return { error: `Unknown service "${service}"` };
    filters.service = normalised;
  }
  if (from) {
    if (!isValidDate(from)) return { error: '"from" must be a YYYY-MM-DD date' };
    filters.from = from;
  }
  if (to) {
    if (!isValidDate(to)) return { error: '"to" must be a YYYY-MM-DD date' };
    filters.to = to;
  }
  if (filters.from && filters.to && filters.from > filters.to) return { error: '"from" must not be after "to"' };
  return { filters };
}

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function serveStatic(res, pathname) {
  const relative = pathname === '/' ? 'index.html' : pathname.slice(1);
  const file = path.resolve(PUBLIC_DIR, relative);
  if (!file.startsWith(PUBLIC_DIR + path.sep) || !MIME[path.extname(file)]) return sendJson(res, 404, { error: 'Not found' });
  fs.readFile(file, (err, content) => {
    if (err) return sendJson(res, 404, { error: 'Not found' });
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] });
    res.end(content);
  });
}

function createServer(dataset = loadDataset()) {
  const { records, issues } = dataset;
  const services = [...new Set(records.map((r) => r.service))].sort();
  const dates = records.map((r) => r.date).sort();

  return http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed' });

    if (url.pathname === '/api/meta') {
      return sendJson(res, 200, { services, minDate: dates[0] ?? null, maxDate: dates.at(-1) ?? null });
    }
    if (url.pathname === '/api/summary' || url.pathname === '/api/usage') {
      const { filters, error } = parseFilters(url.searchParams, services);
      if (error) return sendJson(res, 400, { error });
      if (url.pathname === '/api/usage') return sendJson(res, 200, { records: filterRecords(records, filters) });
      return sendJson(res, 200, summarize(records, issues, filters));
    }
    if (url.pathname === '/api/data-quality') return sendJson(res, 200, { issues });
    if (url.pathname.startsWith('/api/')) return sendJson(res, 404, { error: 'Not found' });
    return serveStatic(res, url.pathname);
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  createServer().listen(port, () => console.log(`Service usage dashboard on http://localhost:${port}`));
}

module.exports = { createServer, loadDataset, parseFilters };
