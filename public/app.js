(() => {
  const $ = (id) => document.getElementById(id);
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const fmt = {
    pct: (v) => (v === null ? '—' : `${(v * 100).toFixed(2)}%`),
    ms: (v) => (v === null ? '—' : `${Math.round(v).toLocaleString()} ms`),
    usd: (v) => (v === null ? '—' : `$${v.toLocaleString(undefined, { maximumFractionDigits: 0 })}`),
    usd2: (v) => (v === null ? '—' : `$${v.toFixed(2)}`),
    count: (v) => {
      if (v === null) return '—';
      if (v >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
      if (v >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
      if (v >= 1e3) return `${(v / 1e3).toFixed(1)}K`;
      return String(v);
    },
    date: (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' }),
  };

  const METRICS = {
    errorRate: { label: 'Error rate', format: fmt.pct },
    p95Ms: { label: 'p95 latency', format: fmt.ms },
    costUsd: { label: 'Cost', format: fmt.usd2 },
    requests: { label: 'Requests', format: fmt.count },
  };

  const STATUS_LABEL = { ok: 'Stable', warning: 'Worsening', critical: 'Worsening fast' };

  const ISSUE_LABEL = {
    duplicate_removed: 'Duplicate row removed',
    renamed_service: 'Service name normalised',
    conflict_quarantined: 'Conflicting row excluded',
    missing_latency: 'Missing latency',
    invalid_cost: 'Invalid cost',
    missing_day: 'Missing day',
    dropped_invalid: 'Invalid row dropped',
  };

  let summary = null;

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'text') node.textContent = v;
      else if (k === 'class') node.className = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
    }
    for (const c of [].concat(children)) if (c) node.append(c);
    return node;
  }

  function svg(tag, attrs = {}) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    return node;
  }

  function badge(status) {
    return el('span', { class: `badge ${status}`, text: STATUS_LABEL[status] });
  }

  function readFilters() {
    const params = new URLSearchParams();
    for (const key of ['service', 'from', 'to']) if ($(key).value) params.set(key, $(key).value);
    return params;
  }

  async function load() {
    const params = readFilters();
    history.replaceState(null, '', params.toString() ? `?${params}` : location.pathname);
    const res = await fetch(`/api/summary?${params}`);
    const body = await res.json();
    if (!res.ok) {
      $('error').textContent = body.error;
      $('error').hidden = false;
      return;
    }
    $('error').hidden = true;
    summary = body;
    render();
  }

  function render() {
    const { filters, totals } = summary;
    $('subtitle').textContent = filters.from
      ? `${filters.service ?? 'All services'} · ${fmt.date(filters.from)} – ${fmt.date(filters.to)} · ${totals.days} days`
      : 'No data for this selection';
    renderAlerts();
    renderKpis();
    renderChart();
    renderTable();
    renderQuality();
  }

  function renderAlerts() {
    const list = $('alerts');
    list.replaceChildren();
    if (!summary.trend) {
      list.append(el('li', { class: 'hint', text: 'Select at least 4 days to compare recent days against the days before.' }));
      return;
    }
    if (summary.alerts.length === 0) {
      list.append(el('li', {}, [badge('ok'), el('span', { text: `No service got noticeably worse in the last ${summary.trend.windowDays} days.` })]));
      return;
    }
    for (const a of summary.alerts) {
      list.append(
        el('li', {}, [
          badge(a.severity),
          el('strong', { text: a.service }),
          el('span', { text: a.message }),
          summary.filters.service ? null : el('button', { type: 'button', text: 'Focus', onclick: () => focusService(a.service) }),
        ]),
      );
    }
  }

  function deltaNode(ratio, lowerIsBetter, windowDays) {
    if (ratio === null || ratio === undefined) return el('div', { class: 'delta', text: 'No comparison for this range' });
    const change = (ratio - 1) * 100;
    const flat = Math.abs(change) < 5;
    const worse = lowerIsBetter ? change > 0 : change < 0;
    const cls = flat || lowerIsBetter === null ? '' : worse ? 'bad' : 'good';
    const arrow = flat ? '→' : change > 0 ? '▲' : '▼';
    return el('div', { class: `delta ${cls}`, text: `${arrow} ${Math.abs(change).toFixed(0)}% last ${windowDays}d vs prior ${windowDays}d` });
  }

  function renderKpis() {
    const { totals, trend } = summary;
    const w = trend?.windowDays;
    const tiles = [
      { label: 'Error rate', value: fmt.pct(totals.errorRate), ratio: trend?.errorRateRatio, lowerIsBetter: true },
      { label: 'p95 latency (request-weighted)', value: fmt.ms(totals.p95Ms), ratio: trend?.p95Ratio, lowerIsBetter: true },
      { label: 'Spend', value: fmt.usd(totals.costUsd), extra: `${fmt.usd2(totals.costPerMillion)} per 1M requests`, ratio: trend?.costRatio, lowerIsBetter: null },
      { label: 'Requests', value: fmt.count(totals.requests), ratio: trend?.requestsRatio, lowerIsBetter: null },
    ];
    $('kpis').replaceChildren(
      ...tiles.map((t) =>
        el('div', { class: 'kpi' }, [
          el('div', { class: 'label', text: t.label }),
          el('div', { class: 'value', text: t.value }),
          t.extra ? el('div', { class: 'delta', text: t.extra }) : null,
          deltaNode(t.ratio, t.lowerIsBetter, w),
        ]),
      ),
    );
  }

  function renderChart() {
    const key = $('metric').value;
    const metric = METRICS[key];
    const points = summary.daily;
    const container = $('chart');
    container.replaceChildren();
    $('chart-title').textContent = `Daily ${metric.label.toLowerCase()} · ${summary.filters.service ?? 'all services'}`;
    if (points.length === 0) {
      container.append(el('p', { class: 'hint', text: 'No data in this range.' }));
      return;
    }

    const W = container.clientWidth || 800;
    const H = 260;
    const m = { top: 12, right: 16, bottom: 28, left: 64 };
    const values = points.map((p) => p[key]).filter((v) => v !== null);
    const max = Math.max(...values, 0) * 1.1 || 1;
    const x = (i) => m.left + (points.length === 1 ? (W - m.left - m.right) / 2 : (i * (W - m.left - m.right)) / (points.length - 1));
    const y = (v) => m.top + (H - m.top - m.bottom) * (1 - v / max);

    const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${metric.label} per day` });
    const grid = svg('g', { class: 'grid' });
    for (let t = 0; t <= 4; t++) {
      const v = (max / 4) * t;
      grid.append(svg('line', { x1: m.left, x2: W - m.right, y1: y(v), y2: y(v) }));
      const label = svg('text', { x: m.left - 8, y: y(v) + 4, 'text-anchor': 'end' });
      label.textContent = metric.format(v);
      grid.append(label);
    }
    root.append(grid);
    root.append(svg('line', { class: 'axis-line', x1: m.left, x2: W - m.right, y1: y(0), y2: y(0) }));

    const step = Math.max(1, Math.ceil(points.length / 8));
    points.forEach((p, i) => {
      if (i % step !== 0) return;
      const label = svg('text', { x: x(i), y: H - 8, 'text-anchor': 'middle' });
      label.textContent = fmt.date(p.date);
      root.append(label);
    });

    let segment = [];
    const segments = [];
    points.forEach((p, i) => {
      if (p[key] === null) {
        if (segment.length) segments.push(segment);
        segment = [];
      } else segment.push(`${x(i)},${y(p[key])}`);
    });
    if (segment.length) segments.push(segment);
    for (const s of segments) {
      if (s.length === 1) {
        const [cx, cy] = s[0].split(',');
        root.append(svg('circle', { class: 'dot', cx, cy, r: 4 }));
      } else root.append(svg('polyline', { class: 'line', points: s.join(' ') }));
    }

    const crosshair = svg('line', { class: 'crosshair', y1: m.top, y2: H - m.bottom, visibility: 'hidden' });
    const dot = svg('circle', { class: 'dot', r: 5, visibility: 'hidden' });
    const overlay = svg('rect', { x: m.left, y: m.top, width: W - m.left - m.right, height: H - m.top - m.bottom, fill: 'transparent' });
    root.append(crosshair, dot, overlay);

    const tooltip = $('tooltip');
    overlay.addEventListener('mousemove', (e) => {
      const rect = root.getBoundingClientRect();
      const px = ((e.clientX - rect.left) / rect.width) * W;
      const i = Math.max(0, Math.min(points.length - 1, Math.round(((px - m.left) / (W - m.left - m.right)) * (points.length - 1))));
      const p = points[i];
      crosshair.setAttribute('x1', x(i));
      crosshair.setAttribute('x2', x(i));
      crosshair.setAttribute('visibility', 'visible');
      if (p[key] !== null) {
        dot.setAttribute('cx', x(i));
        dot.setAttribute('cy', y(p[key]));
        dot.setAttribute('visibility', 'visible');
      } else dot.setAttribute('visibility', 'hidden');
      tooltip.textContent = `${fmt.date(p.date)} · ${metric.label}: ${p[key] === null ? 'no data' : metric.format(p[key])}`;
      tooltip.hidden = false;
      tooltip.style.left = `${e.clientX + 12}px`;
      tooltip.style.top = `${e.clientY - 32}px`;
    });
    overlay.addEventListener('mouseleave', () => {
      crosshair.setAttribute('visibility', 'hidden');
      dot.setAttribute('visibility', 'hidden');
      tooltip.hidden = true;
    });

    container.append(root);
  }

  function sparkline(daily) {
    const values = daily.map((d) => d.errorRate).filter((v) => v !== null);
    const s = svg('svg', { class: 'spark', viewBox: '0 0 120 24', 'aria-hidden': 'true', preserveAspectRatio: 'none' });
    if (values.length < 2) return s;
    const max = Math.max(...values) || 1;
    const pts = daily
      .map((d, i) => (d.errorRate === null ? null : `${(i / (daily.length - 1)) * 118 + 1},${23 - (d.errorRate / max) * 21}`))
      .filter(Boolean);
    s.append(svg('polyline', { points: pts.join(' ') }));
    return s;
  }

  function renderTable() {
    const query = $('search').value.trim().toLowerCase();
    const rank = { critical: 0, warning: 1, ok: 2 };
    const rows = summary.services
      .filter((s) => !query || s.service.includes(query) || (s.region ?? '').toLowerCase().includes(query))
      .sort((a, b) => rank[a.status] - rank[b.status] || b.errorRate - a.errorRate);
    const tbody = $('services').querySelector('tbody');
    tbody.replaceChildren(
      ...rows.map((s) =>
        el(
          'tr',
          {
            tabindex: '0',
            class: summary.filters.service === s.service ? 'selected' : '',
            onclick: () => focusService(summary.filters.service === s.service ? '' : s.service),
            onkeydown: (e) => e.key === 'Enter' && focusService(summary.filters.service === s.service ? '' : s.service),
          },
          [
            el('td', {}, badge(s.status)),
            el('td', {}, el('strong', { text: s.service })),
            el('td', { text: s.region ?? '—' }),
            el('td', { class: 'num', text: fmt.count(s.requests) }),
            el('td', { class: 'num', text: fmt.pct(s.errorRate) }),
            el('td', {}, sparkline(s.daily)),
            el('td', { class: 'num', text: fmt.ms(s.p95Ms) }),
            el('td', { class: 'num', text: fmt.usd(s.costUsd) }),
            el('td', { class: 'num', text: fmt.usd2(s.costPerMillion) }),
          ],
        ),
      ),
    );
    if (rows.length === 0) tbody.append(el('tr', {}, el('td', { colspan: '9', class: 'hint', text: 'No services match.' })));
  }

  function renderQuality() {
    const issues = summary.dataQuality;
    $('quality-count').textContent = `${issues.length} issue${issues.length === 1 ? '' : 's'} handled in this view`;
    $('quality-list').replaceChildren(
      ...issues.map((i) =>
        el('li', {}, [
          el('strong', { text: `${ISSUE_LABEL[i.type] ?? i.type}: ` }),
          el('code', { text: `${i.service ?? '?'} · ${i.date ?? '?'}` }),
          el('span', { text: ` — ${i.detail}` }),
        ]),
      ),
    );
  }

  function focusService(service) {
    $('service').value = service;
    load();
  }

  async function init() {
    const meta = await (await fetch('/api/meta')).json();
    for (const s of meta.services) $('service').append(el('option', { value: s, text: s }));
    for (const id of ['from', 'to']) {
      $(id).min = meta.minDate;
      $(id).max = meta.maxDate;
    }
    const params = new URLSearchParams(location.search);
    for (const key of ['service', 'from', 'to']) if (params.get(key)) $(key).value = params.get(key);

    for (const id of ['service', 'from', 'to']) $(id).addEventListener('change', load);
    $('metric').addEventListener('change', renderChart);
    $('search').addEventListener('input', renderTable);
    $('reset').addEventListener('click', () => {
      for (const id of ['service', 'from', 'to', 'search']) $(id).value = '';
      load();
    });
    let resizeTimer;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => summary && renderChart(), 150);
    });
    await load();
  }

  init().catch((err) => {
    $('error').textContent = `Could not load data: ${err.message}`;
    $('error').hidden = false;
  });
})();
