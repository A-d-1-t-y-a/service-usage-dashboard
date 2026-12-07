(() => {
  const $ = (id) => document.getElementById(id);
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const fmt = {
    pct: (v) => (v === null || v === undefined ? '—' : `${(v * 100).toFixed(2)}%`),
    ms: (v) => (v === null || v === undefined ? '—' : `${Math.round(v).toLocaleString()} ms`),
    usd: (v) => (v === null || v === undefined ? '—' : `$${Math.round(v).toLocaleString()}`),
    usd2: (v) => (v === null || v === undefined ? '—' : `$${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`),
    count: (v) => {
      if (v === null || v === undefined) return '—';
      if (v >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
      if (v >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
      if (v >= 1e3) return `${(v / 1e3).toFixed(1)}K`;
      return String(Math.round(v));
    },
    ratio: (r) => `×${r.toFixed(1)}`,
    date: (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' }),
    longDate: (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }),
  };

  const METRICS = {
    errorRate: { label: 'Error rate', format: fmt.pct, axis: (v) => `${+(v * 100).toFixed(2)}%`, lowerIsBetter: true },
    p95Ms: { label: 'p95 latency', format: fmt.ms, axis: (v) => `${Math.round(v).toLocaleString()} ms`, lowerIsBetter: true },
    costUsd: { label: 'Cost', format: fmt.usd2, axis: (v) => `$${Math.round(v)}`, lowerIsBetter: null },
    requests: { label: 'Requests', format: fmt.count, axis: fmt.count, lowerIsBetter: null },
  };

  const STATUS_LABEL = { ok: 'Stable', warning: 'Worsening', critical: 'Worsening fast', info: 'Worth a look' };
  const STATUS_RANK = { critical: 0, warning: 1, ok: 2 };

  const ISSUE_LABEL = {
    duplicate_removed: 'Duplicate row removed',
    renamed_service: 'Service name normalised',
    conflict_quarantined: 'Conflicting row excluded',
    missing_latency: 'Latency missing',
    invalid_cost: 'Negative cost ignored',
    missing_day: 'Day missing',
    dropped_invalid: 'Invalid row dropped',
  };

  const COLUMNS = [
    { key: 'status', label: 'Status', sort: (s) => STATUS_RANK[s.status] },
    { key: 'service', label: 'Service', sort: (s) => s.service },
    { key: 'requests', label: 'Requests', num: true, sort: (s) => s.requests },
    { key: 'errorRate', label: 'Error rate', num: true, sort: (s) => s.errorRate },
    { key: 'errorRateRatio', label: 'Error Δ 7d', num: true, sort: (s) => s.errorRateRatio ?? 0 },
    { key: 'trend', label: 'Error rate by day' },
    { key: 'p95Ms', label: 'p95', num: true, sort: (s) => s.p95Ms ?? -1 },
    { key: 'p95Ratio', label: 'p95 Δ 7d', num: true, sort: (s) => s.p95Ratio ?? 0 },
    { key: 'costUsd', label: 'Cost', num: true, sort: (s) => s.costUsd },
    { key: 'costPerMillion', label: '$ / 1M req', num: true, sort: (s) => s.costPerMillion ?? -1 },
  ];

  const state = { meta: null, summary: null, metric: 'errorRate', sort: null };

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'text') node.textContent = v;
      else if (k === 'class') node.className = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
    }
    for (const c of [].concat(children)) if (c !== null && c !== undefined && c !== false) node.append(c);
    return node;
  }

  function svg(tag, attrs = {}, text) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (text !== undefined) node.textContent = text;
    return node;
  }

  const badge = (status) => el('span', { class: `badge ${status}`, text: STATUS_LABEL[status] });

  function addDays(iso, n) {
    const d = new Date(`${iso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }

  function daysBetween(a, b) {
    return Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400000);
  }

  function fillDates(points) {
    if (points.length === 0) return [];
    const byDate = new Map(points.map((p) => [p.date, p]));
    const out = [];
    for (let d = points[0].date; d <= points.at(-1).date; d = addDays(d, 1)) out.push(byDate.get(d) ?? { date: d, missing: true });
    return out;
  }

  function valueOf(p, key) {
    const v = p[key];
    return v === undefined || v === null ? null : v;
  }

  function niceCeil(v) {
    const step = v / 4;
    const mag = 10 ** Math.floor(Math.log10(step));
    const nice = [1, 2, 2.5, 5, 10].find((n) => n * mag >= step) * mag;
    return nice * 4;
  }

  function lineChart(container, rawPoints, key, opts = {}) {
    const points = fillDates(rawPoints);
    const metric = METRICS[key];
    const compact = Boolean(opts.compact);
    container.replaceChildren();
    if (points.length === 0) {
      container.append(el('p', { class: 'muted', text: 'No data in this range.' }));
      return;
    }

    const W = Math.max(container.clientWidth, 260);
    const H = opts.height ?? 280;
    const m = compact ? { top: 6, right: 4, bottom: 4, left: 4 } : { top: 22, right: 12, bottom: 28, left: 58 };
    const values = points.map((p) => valueOf(p, key)).filter((v) => v !== null);
    const max = niceCeil((Math.max(...values, 0) || 1) * 1.08);
    const plotW = W - m.left - m.right;
    const x = (i) => m.left + (points.length === 1 ? plotW / 2 : (i * plotW) / (points.length - 1));
    const y = (v) => m.top + (H - m.top - m.bottom) * (1 - v / max);
    const half = points.length > 1 ? plotW / (points.length - 1) / 2 : plotW / 2;
    const indexOf = (date) => points.findIndex((p) => p.date === date);

    const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, height: H, role: 'img', 'aria-label': opts.label ?? `${metric.label} per day` });

    if (opts.bands) {
      for (const band of opts.bands) {
        const i0 = indexOf(band.from);
        const i1 = indexOf(band.to);
        if (i0 < 0 || i1 < 0) continue;
        const bx = Math.max(m.left, x(i0) - half);
        const bw = Math.min(W - m.right, x(i1) + half) - bx;
        root.append(svg('rect', { class: `band ${band.kind ?? ''}`, x: bx, y: m.top, width: bw, height: H - m.top - m.bottom }));
        if (band.kind === 'recent') root.append(svg('line', { class: 'band-edge', x1: bx, x2: bx, y1: m.top, y2: H - m.bottom }));
        if (!compact) root.append(svg('text', { class: 'band-label', x: bx + bw / 2, y: m.top - 8, 'text-anchor': 'middle' }, band.label));
      }
    }

    if (!compact) {
      const grid = svg('g', { class: 'grid' });
      for (let t = 1; t <= 4; t++) {
        const v = (max / 4) * t;
        grid.append(svg('line', { x1: m.left, x2: W - m.right, y1: y(v), y2: y(v) }));
        grid.append(svg('text', { x: m.left - 8, y: y(v) + 4, 'text-anchor': 'end' }, metric.axis(v)));
      }
      root.append(grid);
      root.append(svg('text', { x: m.left - 8, y: y(0) + 4, 'text-anchor': 'end' }, metric.axis(0)));
      const maxLabels = Math.max(2, Math.floor(plotW / 64));
      const step = Math.max(1, Math.ceil(points.length / maxLabels));
      points.forEach((p, i) => {
        if (i % step === 0) root.append(svg('text', { x: x(i), y: H - 8, 'text-anchor': 'middle' }, fmt.date(p.date)));
      });
    }
    root.append(svg('line', { class: 'axis-line', x1: m.left, x2: W - m.right, y1: y(0), y2: y(0) }));

    const segments = [];
    let current = [];
    points.forEach((p, i) => {
      const v = valueOf(p, key);
      if (v === null) {
        if (current.length) segments.push(current);
        current = [];
      } else current.push([x(i), y(v)]);
    });
    if (current.length) segments.push(current);
    for (const seg of segments) {
      if (seg.length === 1) {
        root.append(svg('circle', { class: 'dot', cx: seg[0][0], cy: seg[0][1], r: 3.5 }));
        continue;
      }
      const line = seg.map(([px, py]) => `${px},${py}`).join(' ');
      root.append(svg('polygon', { class: 'area', points: `${seg[0][0]},${y(0)} ${line} ${seg.at(-1)[0]},${y(0)}` }));
      root.append(svg('polyline', { class: 'line', points: line }));
    }

    if (opts.onset) {
      const i = indexOf(opts.onset);
      if (i >= 0) {
        root.append(svg('line', { class: 'onset', x1: x(i), x2: x(i), y1: m.top, y2: H - m.bottom }));
        if (!compact) {
          const anchor = x(i) > W - 120 ? 'end' : 'start';
          root.append(svg('text', { class: 'onset-label', x: x(i) + (anchor === 'start' ? 6 : -6), y: m.top + 12, 'text-anchor': anchor }, `Started ${fmt.date(opts.onset)}`));
        }
      }
    }

    if (!compact) {
      const crosshair = svg('line', { class: 'crosshair', y1: m.top, y2: H - m.bottom, visibility: 'hidden' });
      const dot = svg('circle', { class: 'dot', r: 5, visibility: 'hidden' });
      const overlay = svg('rect', { x: m.left, y: 0, width: plotW, height: H, fill: 'transparent' });
      root.append(crosshair, dot, overlay);
      const tooltip = $('tooltip');
      const move = (clientX, clientY) => {
        const rect = root.getBoundingClientRect();
        const px = ((clientX - rect.left) / rect.width) * W;
        const i = Math.max(0, Math.min(points.length - 1, Math.round(((px - m.left) / plotW) * (points.length - 1))));
        const p = points[i];
        const v = valueOf(p, key);
        crosshair.setAttribute('x1', x(i));
        crosshair.setAttribute('x2', x(i));
        crosshair.setAttribute('visibility', 'visible');
        dot.setAttribute('visibility', v === null ? 'hidden' : 'visible');
        if (v !== null) {
          dot.setAttribute('cx', x(i));
          dot.setAttribute('cy', y(v));
        }
        tooltip.replaceChildren(
          el('strong', { text: v === null ? 'No data' : metric.format(v) }),
          el('span', { class: 'muted', text: `${metric.label} · ${fmt.longDate(p.date)}` }),
        );
        tooltip.hidden = false;
        const tx = clientX + 14 + tooltip.offsetWidth > window.innerWidth ? clientX - tooltip.offsetWidth - 14 : clientX + 14;
        tooltip.style.left = `${tx}px`;
        tooltip.style.top = `${clientY - tooltip.offsetHeight - 10}px`;
      };
      const hide = () => {
        crosshair.setAttribute('visibility', 'hidden');
        dot.setAttribute('visibility', 'hidden');
        tooltip.hidden = true;
      };
      overlay.addEventListener('mousemove', (e) => move(e.clientX, e.clientY));
      overlay.addEventListener('mouseleave', hide);
      overlay.addEventListener('touchmove', (e) => move(e.touches[0].clientX, e.touches[0].clientY), { passive: true });
      overlay.addEventListener('touchend', hide);
    }

    container.append(root);
  }

  function sparkline(points, key, { width = 110, height = 26, area = false } = {}) {
    const filled = fillDates(points);
    const s = svg('svg', { class: 'spark', viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    const values = filled.map((p) => valueOf(p, key));
    const known = values.filter((v) => v !== null);
    if (known.length < 2) return s;
    const max = Math.max(...known) || 1;
    const min = area ? 0 : Math.min(...known) * 0.9;
    const px = (i) => (i / (filled.length - 1)) * (width - 2) + 1;
    const py = (v) => height - 2 - ((v - min) / (max - min || 1)) * (height - 4);
    const pts = values.map((v, i) => (v === null ? null : `${px(i)},${py(v)}`)).filter(Boolean);
    if (area) s.append(svg('polygon', { class: 'area', points: `${pts[0].split(',')[0]},${height} ${pts.join(' ')} ${pts.at(-1).split(',')[0]},${height}` }));
    s.append(svg('polyline', { points: pts.join(' ') }));
    return s;
  }

  function changeText(ratio, lowerIsBetter) {
    if (ratio === null || ratio === undefined) return { text: '—', cls: '' };
    const change = (ratio - 1) * 100;
    const flat = Math.abs(change) < 5;
    const arrow = flat ? '→' : change > 0 ? '▲' : '▼';
    const cls = Math.abs(change) < 10 || lowerIsBetter === null ? '' : (lowerIsBetter ? change > 0 : change < 0) ? 'bad' : 'good';
    return { text: `${arrow} ${Math.abs(change).toFixed(0)}%`, cls };
  }

  function readFilters() {
    const params = new URLSearchParams();
    for (const key of ['service', 'from', 'to']) if ($(key).value) params.set(key, $(key).value);
    return params;
  }

  async function load() {
    const params = readFilters();
    const urlParams = new URLSearchParams(params);
    if (state.metric !== 'errorRate') urlParams.set('metric', state.metric);
    history.replaceState(null, '', urlParams.toString() ? `?${urlParams}` : location.pathname);
    $('main').setAttribute('aria-busy', 'true');
    try {
      const res = await fetch(`/api/summary?${params}`);
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
      $('error').hidden = true;
      state.summary = body;
      render();
    } catch (err) {
      $('error').textContent = err.message;
      $('error').hidden = false;
    } finally {
      $('main').setAttribute('aria-busy', 'false');
    }
  }

  function render() {
    const { filters, totals } = state.summary;
    $('subtitle').textContent = filters.from
      ? `${fmt.longDate(filters.from)} – ${fmt.longDate(filters.to)} · ${totals.days} day${totals.days === 1 ? '' : 's'} · ${filters.service ?? `${state.meta.services.length} services`}`
      : 'No data for this selection';
    syncControls();
    renderBriefing();
    renderKpis();
    renderChart();
    renderTable();
    renderQuality();
  }

  function syncControls() {
    const { from, to } = { from: $('from').value, to: $('to').value };
    const { minDate, maxDate } = state.meta;
    for (const b of $('presets').querySelectorAll('button')) {
      const days = Number(b.dataset.days);
      const active = days === 0 ? (!from || from === minDate) && (!to || to === maxDate) : from === addDays(maxDate, -(days - 1)) && (!to || to === maxDate);
      b.setAttribute('aria-pressed', String(active));
    }
    for (const b of $('metric').querySelectorAll('button')) b.setAttribute('aria-selected', String(b.dataset.metric === state.metric));
  }

  function groupAlerts(alerts) {
    const byService = new Map();
    for (const a of alerts) {
      if (!byService.has(a.service)) byService.set(a.service, []);
      byService.get(a.service).push(a);
    }
    return [...byService.entries()].map(([service, list]) => ({
      service,
      alerts: list,
      severity: list.some((a) => a.severity === 'critical') ? 'critical' : 'warning',
      since: list.map((a) => a.since).filter(Boolean).sort()[0] ?? null,
    }));
  }

  function renderBriefing() {
    const { summary, meta } = state;
    const groups = groupAlerts(summary.alerts);
    const focus = summary.filters.service;
    const headline = $('headline');
    const sub = $('headline-sub');
    const cards = $('attention');
    cards.replaceChildren();

    if (!summary.trend) {
      headline.textContent = 'Pick at least 4 days to see what is changing.';
      sub.textContent = 'Trends compare the most recent days in the range with the days just before.';
    } else if (focus) {
      const s = summary.services[0];
      headline.textContent = s ? `${focus} is ${STATUS_LABEL[s.status].toLowerCase()}.` : `No data for ${focus} in this range.`;
      sub.textContent = `Last ${summary.trend.windowDays} days compared with the ${summary.trend.windowDays} before.`;
    } else if (groups.length === 0) {
      headline.textContent = `All ${summary.services.length} services are stable.`;
      sub.textContent = `No service got noticeably worse in the last ${summary.trend.windowDays} days compared with the ${summary.trend.windowDays} before.`;
    } else {
      const names = groups.map((g) => g.service).join(', ');
      headline.textContent = `${groups.length} of ${summary.services.length} services need${groups.length === 1 ? 's' : ''} attention: ${names}.`;
      sub.textContent = `Everything else is stable. Last ${summary.trend.windowDays} days compared with the ${summary.trend.windowDays} before.`;
    }

    for (const g of groups) cards.append(alertCard(g, meta.maxDate));
    for (const insight of summary.insights) cards.append(insightCard(insight));
  }

  function alertCard(group, maxDate) {
    const service = state.summary.services.find((s) => s.service === group.service);
    const lead = group.alerts[0];
    const days = group.since ? daysBetween(group.since, state.summary.filters.to ?? maxDate) + 1 : null;
    const mini = el('div', { class: 'mini' });
    const facts = el(
      'div',
      { class: 'facts' },
      group.alerts.flatMap((a) => [
        el('span', { class: 'k', text: METRICS[a.metric].label }),
        el('span', { class: 'v', text: `${METRICS[a.metric].format(a.before)} → ${METRICS[a.metric].format(a.after)}` }),
        el('span', { class: 'x', text: fmt.ratio(a.ratio) }),
      ]),
    );
    const card = el('article', { class: `card ${group.severity}`, 'aria-label': `${group.service} alert` }, [
      el('div', { class: 'card-head' }, [
        el('div', {}, [
          el('div', { class: 'card-title', text: group.service }),
          el('span', { class: 'muted', text: service?.region ?? '' }),
        ]),
        badge(group.severity),
      ]),
      group.since ? el('p', {}, [el('strong', { text: `Started ${fmt.longDate(group.since)}` }), el('span', { class: 'muted', text: ` · ${days} day${days === 1 ? '' : 's'} and counting` })]) : null,
      facts,
      mini,
      el('div', { class: 'actions' }, [
        state.summary.filters.service
          ? null
          : el('button', { type: 'button', class: 'primary', text: `Investigate ${group.service}`, onclick: () => focusService(group.service, lead.metric) }),
      ]),
    ]);
    requestAnimationFrame(() => lineChart(mini, service?.daily ?? [], lead.metric, { compact: true, height: 90, onset: group.since, label: `${group.service} ${METRICS[lead.metric].label} per day` }));
    return card;
  }

  function insightCard(i) {
    return el('article', { class: 'card info', 'aria-label': `${i.service} cost insight` }, [
      el('div', { class: 'card-head' }, [
        el('div', {}, [el('div', { class: 'card-title', text: i.service }), el('span', { class: 'muted', text: 'Cost per request' })]),
        badge('info'),
      ]),
      el('p', {}, [
        el('strong', { text: `${fmt.usd2(i.costPerMillion)} per 1M requests` }),
        el('span', { text: `, ${i.ratio.toFixed(1)}× the median service (${fmt.usd2(i.fleetMedianCostPerMillion)}).` }),
      ]),
      el('p', { class: 'muted', text: `${fmt.usd(i.costUsd)} of spend in this range. Expensive per call. Worth checking whether that is by design.` }),
      state.summary.filters.service
        ? null
        : el('div', { class: 'actions' }, el('button', { type: 'button', text: `View ${i.service}`, onclick: () => focusService(i.service, 'costUsd') })),
    ]);
  }

  function renderKpis() {
    const { totals, trend, daily } = state.summary;
    const w = trend?.windowDays;
    const tiles = [
      { key: 'errorRate', label: 'Error rate', value: fmt.pct(totals.errorRate), ratio: trend?.errorRateRatio },
      { key: 'p95Ms', label: 'p95 latency', value: fmt.ms(totals.p95Ms), ratio: trend?.p95Ratio, hint: 'Weighted by requests' },
      { key: 'costUsd', label: 'Spend', value: fmt.usd(totals.costUsd), ratio: trend?.costRatio, hint: `${fmt.usd2(totals.costPerMillion)} per 1M requests` },
      { key: 'requests', label: 'Requests', value: fmt.count(totals.requests), ratio: trend?.requestsRatio },
    ];
    $('kpis').replaceChildren(
      ...tiles.map((t) => {
        const change = changeText(t.ratio, METRICS[t.key].lowerIsBetter);
        return el('div', { class: 'kpi' }, [
          el('div', { class: 'label', text: t.label }),
          el('div', { class: 'value', text: t.value }),
          el('div', { class: 'sub' }, [
            w ? el('span', { class: `delta ${change.cls}`, text: change.text }) : null,
            el('span', { text: w ? ` last ${w}d vs prior ${w}d` : 'Range too short to compare' }),
          ]),
          t.hint ? el('div', { class: 'sub', text: t.hint }) : null,
          sparkline(daily, t.key, { width: 200, height: 34, area: true }),
        ]);
      }),
    );
  }

  function renderChart() {
    const { summary } = state;
    const key = state.metric;
    const metric = METRICS[key];
    const focus = summary.filters.service;
    $('chart-title').textContent = `${metric.label} per day · ${focus ?? 'all services'}`;

    const bands = [];
    const dates = summary.daily.map((d) => d.date);
    if (summary.trend && dates.length) {
      const n = summary.trend.windowDays;
      const last = dates.at(-1);
      bands.push({ from: addDays(last, -(2 * n - 1)), to: addDays(last, -n), label: `Prior ${n}d`, kind: 'prior' });
      bands.push({ from: addDays(last, -(n - 1)), to: last, label: `Last ${n}d`, kind: 'recent' });
    }
    const alert = focus ? summary.alerts.find((a) => a.metric === key) ?? summary.alerts[0] : null;
    $('chart-sub').textContent = summary.trend
      ? `Shaded bands are the two ${summary.trend.windowDays}-day windows being compared.${alert?.since ? ' Dashed line marks when the problem started.' : ''}`
      : '';
    lineChart($('chart'), summary.daily, key, { bands, onset: alert?.since });
  }

  function sortedServices() {
    const query = $('search').value.trim().toLowerCase();
    const rows = state.summary.services.filter((s) => !query || s.service.includes(query) || (s.region ?? '').toLowerCase().includes(query));
    if (!state.sort) return rows.sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || b.errorRate - a.errorRate);
    const col = COLUMNS.find((c) => c.key === state.sort.key);
    const dir = state.sort.dir === 'asc' ? 1 : -1;
    return rows.sort((a, b) => {
      const va = col.sort(a);
      const vb = col.sort(b);
      return (typeof va === 'string' ? va.localeCompare(vb) : va - vb) * dir;
    });
  }

  function renderTableHead() {
    const tr = $('services').querySelector('thead tr');
    tr.replaceChildren(
      ...COLUMNS.map((c) => {
        const active = state.sort?.key === c.key;
        const th = el('th', { scope: 'col', class: c.num ? 'num' : '', 'aria-sort': active ? (state.sort.dir === 'asc' ? 'ascending' : 'descending') : null });
        if (!c.sort) {
          th.append(el('span', { style: 'display:block;padding:8px 10px', text: c.label }));
          return th;
        }
        th.append(
          el('button', { type: 'button', onclick: () => toggleSort(c) }, [
            el('span', { text: c.label }),
            el('span', { class: 'arrow', 'aria-hidden': 'true', text: active ? (state.sort.dir === 'asc' ? '▲' : '▼') : '↕' }),
          ]),
        );
        return th;
      }),
    );
  }

  function toggleSort(col) {
    if (state.sort?.key !== col.key) state.sort = { key: col.key, dir: col.num ? 'desc' : 'asc' };
    else if (state.sort.dir === (col.num ? 'desc' : 'asc')) state.sort = { key: col.key, dir: col.num ? 'asc' : 'desc' };
    else state.sort = null;
    renderTable();
  }

  function renderTable() {
    renderTableHead();
    const rows = sortedServices();
    const focus = state.summary.filters.service;
    const tbody = $('services').querySelector('tbody');
    const toggle = (service) => focusService(focus === service ? '' : service);
    tbody.replaceChildren(
      ...rows.map((s) => {
        const errChange = changeText(s.errorRateRatio, true);
        const p95Change = changeText(s.p95Ratio, true);
        return el(
          'tr',
          {
            tabindex: '0',
            class: focus === s.service ? 'selected' : null,
            'aria-label': `${s.service}, ${STATUS_LABEL[s.status]}. Press Enter to ${focus === s.service ? 'show all services' : 'focus'}.`,
            onclick: () => toggle(s.service),
            onkeydown: (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                toggle(s.service);
              }
            },
          },
          [
            el('td', {}, badge(s.status)),
            el('td', {}, [el('span', { class: 'svc', text: s.service }), el('span', { class: 'region', text: s.region ?? '' })]),
            el('td', { class: 'num', text: fmt.count(s.requests) }),
            el('td', { class: 'num', text: fmt.pct(s.errorRate) }),
            el('td', { class: 'num' }, el('span', { class: `change ${errChange.cls}`, text: errChange.text })),
            el('td', {}, sparkline(s.daily, 'errorRate')),
            el('td', { class: 'num', text: fmt.ms(s.p95Ms) }),
            el('td', { class: 'num' }, el('span', { class: `change ${p95Change.cls}`, text: p95Change.text })),
            el('td', { class: 'num', text: fmt.usd(s.costUsd) }),
            el('td', { class: 'num', text: fmt.usd2(s.costPerMillion) }),
          ],
        );
      }),
    );
    if (rows.length === 0) tbody.append(el('tr', {}, el('td', { colspan: String(COLUMNS.length), class: 'empty', text: 'No services match your search.' })));
  }

  function renderQuality() {
    const issues = state.summary.dataQuality;
    $('quality-count').textContent = issues.length ? `${issues.length} fix${issues.length === 1 ? '' : 'es'} applied in this view` : 'No issues in this view';
    $('quality-list').replaceChildren(
      ...issues.map((i) =>
        el('li', {}, [
          el('span', { class: 'what', text: ISSUE_LABEL[i.type] ?? i.type }),
          el('span', { class: 'where', text: `${i.service ?? '?'} · ${i.date ?? '?'}` }),
          el('span', { class: 'muted', text: i.detail }),
        ]),
      ),
    );
  }

  function focusService(service, metric) {
    $('service').value = service;
    if (metric) state.metric = metric;
    load().then(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
  }

  function applyPreset(days) {
    const { minDate, maxDate } = state.meta;
    $('from').value = days === 0 ? '' : [addDays(maxDate, -(days - 1)), minDate].sort().at(-1);
    $('to').value = '';
    load();
  }

  function setTheme(theme) {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('theme', theme);
    $('theme').textContent = theme === 'dark' ? '☀' : '☾';
    $('theme').setAttribute('aria-label', theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
  }

  async function init() {
    setTheme(document.documentElement.dataset.theme);
    $('theme').addEventListener('click', () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));

    const res = await fetch('/api/meta');
    if (!res.ok) throw new Error('could not load service list');
    state.meta = await res.json();
    for (const s of state.meta.services) $('service').append(el('option', { value: s, text: s }));
    for (const id of ['from', 'to']) {
      $(id).min = state.meta.minDate;
      $(id).max = state.meta.maxDate;
    }

    const params = new URLSearchParams(location.search);
    for (const key of ['service', 'from', 'to']) if (params.get(key)) $(key).value = params.get(key);
    if (METRICS[params.get('metric')]) state.metric = params.get('metric');

    for (const id of ['service', 'from', 'to']) $(id).addEventListener('change', load);
    $('filters').addEventListener('submit', (e) => e.preventDefault());
    for (const b of $('presets').querySelectorAll('button')) b.addEventListener('click', () => applyPreset(Number(b.dataset.days)));
    for (const b of $('metric').querySelectorAll('button')) {
      b.addEventListener('click', () => {
        state.metric = b.dataset.metric;
        syncControls();
        renderChart();
        const urlParams = new URLSearchParams(location.search);
        if (state.metric === 'errorRate') urlParams.delete('metric');
        else urlParams.set('metric', state.metric);
        history.replaceState(null, '', urlParams.toString() ? `?${urlParams}` : location.pathname);
      });
    }
    $('search').addEventListener('input', renderTable);
    $('reset').addEventListener('click', () => {
      for (const id of ['service', 'from', 'to', 'search']) $(id).value = '';
      state.sort = null;
      state.metric = 'errorRate';
      load();
    });

    let width = window.innerWidth;
    let resizeTimer;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (state.summary && window.innerWidth !== width) {
          width = window.innerWidth;
          renderBriefing();
          renderChart();
        }
      }, 150);
    });
    await load();
  }

  init().catch((err) => {
    $('error').textContent = `Could not load the dashboard: ${err.message}`;
    $('error').hidden = false;
    $('main').setAttribute('aria-busy', 'false');
  });
})();
