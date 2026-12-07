const ERROR_RATE_ALERT_RATIO = 1.5;
const ERROR_RATE_MIN_ABS_PP = 0.1;
const LATENCY_ALERT_RATIO = 1.5;
const CRITICAL_RATIO = 2.5;
const ONSET_RATIO = 1.25;
const COST_OUTLIER_RATIO = 3;

function filterRecords(records, { service, from, to } = {}) {
  return records.filter(
    (r) => (!service || r.service === service) && (!from || r.date >= from) && (!to || r.date <= to),
  );
}

function aggregate(rows) {
  let requests = 0;
  let errors = 0;
  let cost = 0;
  let costedRequests = 0;
  let latencyWeighted = 0;
  let latencyRequests = 0;
  for (const r of rows) {
    requests += r.requests;
    errors += r.errors;
    if (r.cost_usd !== null) {
      cost += r.cost_usd;
      costedRequests += r.requests;
    }
    if (r.p95_ms !== null) {
      latencyWeighted += r.p95_ms * r.requests;
      latencyRequests += r.requests;
    }
  }
  return {
    days: new Set(rows.map((r) => r.date)).size,
    requests,
    errors,
    errorRate: requests > 0 ? errors / requests : null,
    p95Ms: latencyRequests > 0 ? latencyWeighted / latencyRequests : null,
    costUsd: rows.some((r) => r.cost_usd !== null) ? cost : null,
    costPerMillion: costedRequests > 0 ? (cost / costedRequests) * 1e6 : null,
  };
}

function ratio(now, before) {
  return now !== null && before !== null && before > 0 ? now / before : null;
}

function trendWindows(dates) {
  const sorted = [...new Set(dates)].sort();
  if (sorted.length < 4) return null;
  const size = Math.min(7, Math.floor(sorted.length / 2));
  return {
    size,
    recent: new Set(sorted.slice(-size)),
    prior: new Set(sorted.slice(-2 * size, -size)),
  };
}

function compareWindows(rows, windows) {
  if (!windows) return null;
  const recent = aggregate(rows.filter((r) => windows.recent.has(r.date)));
  const prior = aggregate(rows.filter((r) => windows.prior.has(r.date)));
  return {
    windowDays: windows.size,
    recent,
    prior,
    errorRateRatio: ratio(recent.errorRate, prior.errorRate),
    p95Ratio: ratio(recent.p95Ms, prior.p95Ms),
    costRatio: ratio(recent.costUsd, prior.costUsd),
    requestsRatio: ratio(recent.requests, prior.requests),
  };
}

function detectAlerts(service, trend) {
  if (!trend) return [];
  const alerts = [];
  const { recent, prior, windowDays } = trend;
  const severity = (r) => (r >= CRITICAL_RATIO ? 'critical' : 'warning');
  const pp = recent.errorRate !== null && prior.errorRate !== null ? (recent.errorRate - prior.errorRate) * 100 : 0;
  if (trend.errorRateRatio !== null && trend.errorRateRatio >= ERROR_RATE_ALERT_RATIO && pp >= ERROR_RATE_MIN_ABS_PP) {
    alerts.push({
      service,
      metric: 'errorRate',
      severity: severity(trend.errorRateRatio),
      ratio: trend.errorRateRatio,
      before: prior.errorRate,
      after: recent.errorRate,
      windowDays,
    });
  }
  if (trend.p95Ratio !== null && trend.p95Ratio >= LATENCY_ALERT_RATIO) {
    alerts.push({
      service,
      metric: 'p95Ms',
      severity: severity(trend.p95Ratio),
      ratio: trend.p95Ratio,
      before: prior.p95Ms,
      after: recent.p95Ms,
      windowDays,
    });
  }
  return alerts;
}

function median(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function findOnset(daily, key, recentDates) {
  const baseline = median(daily.filter((d) => !recentDates.has(d.date) && d[key] !== null).map((d) => d[key]));
  if (baseline === null) return null;
  const threshold = baseline * ONSET_RATIO;
  const known = daily.filter((d) => d[key] !== null);
  let onset = null;
  for (let i = known.length - 1; i >= 0 && known[i][key] > threshold; i--) onset = known[i].date;
  return onset;
}

function costOutliers(serviceRows) {
  const priced = serviceRows.filter((s) => s.costPerMillion !== null);
  if (priced.length < 3) return [];
  const fleetMedian = median(priced.map((s) => s.costPerMillion));
  return priced
    .filter((s) => s.costPerMillion >= fleetMedian * COST_OUTLIER_RATIO)
    .map((s) => ({
      service: s.service,
      type: 'cost_per_request',
      costPerMillion: s.costPerMillion,
      fleetMedianCostPerMillion: fleetMedian,
      ratio: s.costPerMillion / fleetMedian,
      costUsd: s.costUsd,
    }))
    .sort((a, b) => b.ratio - a.ratio);
}

function dailySeries(rows) {
  const byDate = new Map();
  for (const r of rows) {
    if (!byDate.has(r.date)) byDate.set(r.date, []);
    byDate.get(r.date).push(r);
  }
  return [...byDate.keys()].sort().map((date) => {
    const a = aggregate(byDate.get(date));
    return { date, requests: a.requests, errors: a.errors, errorRate: a.errorRate, p95Ms: a.p95Ms, costUsd: a.costUsd };
  });
}

const SEVERITY_RANK = { critical: 2, warning: 1 };

function summarize(records, issues, filters = {}) {
  const rows = filterRecords(records, filters);
  const windows = trendWindows(rows.map((r) => r.date));
  const services = [...new Set(rows.map((r) => r.service))].sort();

  const serviceRows = services.map((service) => {
    const own = rows.filter((r) => r.service === service);
    const trend = compareWindows(own, windows);
    const daily = dailySeries(own);
    const alerts = detectAlerts(service, trend).map((a) => ({ ...a, since: findOnset(daily, a.metric, windows.recent) }));
    return {
      alerts,
      service,
      region: own[0]?.region ?? null,
      ...aggregate(own),
      errorRateRatio: trend?.errorRateRatio ?? null,
      p95Ratio: trend?.p95Ratio ?? null,
      status: alerts.some((a) => a.severity === 'critical') ? 'critical' : alerts.length ? 'warning' : 'ok',
      daily: daily.map(({ date, errorRate, p95Ms }) => ({ date, errorRate, p95Ms })),
    };
  });

  const alerts = serviceRows
    .flatMap((s) => s.alerts)
    .sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || b.ratio - a.ratio);

  const relevantIssues = issues.filter(
    (i) =>
      (!filters.service || i.service === null || i.service.toLowerCase() === filters.service) &&
      (!filters.from || i.date === null || i.date >= filters.from) &&
      (!filters.to || i.date === null || i.date <= filters.to),
  );

  const dates = rows.map((r) => r.date).sort();
  return {
    filters: { service: filters.service ?? null, from: dates[0] ?? null, to: dates.at(-1) ?? null },
    totals: aggregate(rows),
    trend: compareWindows(rows, windows),
    services: serviceRows.map(({ alerts: _alerts, ...rest }) => rest),
    alerts,
    insights: costOutliers(serviceRows),
    daily: dailySeries(rows),
    dataQuality: relevantIssues,
  };
}

module.exports = { summarize, filterRecords, aggregate, findOnset, costOutliers };
