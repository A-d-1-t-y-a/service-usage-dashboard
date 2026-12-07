const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const NUMERIC_FIELDS = ['requests', 'errors', 'p95_ms', 'cost_usd'];

function isValidDate(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function canonicalService(name) {
  return typeof name === 'string' ? name.trim().toLowerCase() : '';
}

function sameValues(a, b) {
  return a.region === b.region && NUMERIC_FIELDS.every((f) => a[f] === b[f]);
}

function cleanRecords(raw) {
  const issues = [];
  const note = (type, row, detail) => issues.push({ type, date: row?.date ?? null, service: row?.service ?? null, detail });

  if (!Array.isArray(raw)) throw new TypeError('Dataset must be a JSON array of rows');

  const valid = [];
  for (const row of raw) {
    if (row === null || typeof row !== 'object') {
      note('dropped_invalid', null, 'Row is not an object');
      continue;
    }
    const service = canonicalService(row.service);
    if (!service) {
      note('dropped_invalid', row, 'Missing service name');
      continue;
    }
    if (!isValidDate(row.date)) {
      note('dropped_invalid', row, `Invalid date ${JSON.stringify(row.date)}`);
      continue;
    }
    if (!isFiniteNumber(row.requests) || row.requests < 0 || !isFiniteNumber(row.errors) || row.errors < 0) {
      note('dropped_invalid', row, 'requests/errors missing or negative');
      continue;
    }
    if (row.errors > row.requests) {
      note('dropped_invalid', row, `errors (${row.errors}) exceed requests (${row.requests})`);
      continue;
    }

    const record = {
      date: row.date,
      service,
      region: typeof row.region === 'string' ? row.region : null,
      requests: row.requests,
      errors: row.errors,
      p95_ms: row.p95_ms,
      cost_usd: row.cost_usd,
      originalService: row.service,
    };

    if (!isFiniteNumber(record.p95_ms) || record.p95_ms <= 0) {
      note('missing_latency', record, `p95_ms was ${JSON.stringify(row.p95_ms)}; excluded from latency figures`);
      record.p95_ms = null;
    }
    if (!isFiniteNumber(record.cost_usd) || record.cost_usd < 0) {
      note('invalid_cost', record, `cost_usd was ${JSON.stringify(row.cost_usd)}; excluded from cost figures`);
      record.cost_usd = null;
    }
    valid.push(record);
  }

  const byKey = new Map();
  for (const record of valid) {
    const key = `${record.date}|${record.service}`;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(record);
  }

  const records = [];
  for (const group of byKey.values()) {
    const preferred = group.find((r) => r.originalService === r.service) ?? group[0];
    for (const other of group) {
      if (other === preferred) continue;
      if (sameValues(other, preferred)) {
        note('duplicate_removed', other, 'Exact duplicate row dropped');
      } else {
        note(
          'conflict_quarantined',
          other,
          `Second, different row for this service/day (as "${other.originalService}", ${other.requests} requests); kept the row with the canonical name`,
        );
      }
    }
    if (preferred.originalService !== preferred.service) {
      note('renamed_service', preferred, `"${preferred.originalService}" normalised to "${preferred.service}"`);
    }
    records.push(preferred);
  }

  records.sort((a, b) => (a.date === b.date ? a.service.localeCompare(b.service) : a.date < b.date ? -1 : 1));
  const cleaned = records.map(({ originalService, ...rest }) => rest);

  issues.push(...findGaps(cleaned));
  return { records: cleaned, issues };
}

function findGaps(records) {
  if (records.length === 0) return [];
  const dates = [...new Set(records.map((r) => r.date))].sort();
  const allDays = [];
  for (let d = new Date(`${dates[0]}T00:00:00Z`); d.toISOString().slice(0, 10) <= dates.at(-1); d.setUTCDate(d.getUTCDate() + 1)) {
    allDays.push(d.toISOString().slice(0, 10));
  }
  const present = new Set(records.map((r) => `${r.date}|${r.service}`));
  const services = [...new Set(records.map((r) => r.service))].sort();
  const gaps = [];
  for (const service of services) {
    for (const date of allDays) {
      if (!present.has(`${date}|${service}`)) {
        gaps.push({ type: 'missing_day', date, service, detail: 'No usable row for this day' });
      }
    }
  }
  return gaps;
}

module.exports = { cleanRecords, isValidDate };
