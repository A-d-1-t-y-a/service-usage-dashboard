(() => {
  const $ = (id) => document.getElementById(id);
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  const fmt = {
    pct: (v) => (v === null || v === undefined ? '—' : `${(v * 100).toFixed(2)}%`),
    ms: (v) => (v === null || v === undefined ? '—' : `${Math.round(v).toLocaleString()} ms`),
    usd: (v) => (v === null || v === undefined ? '—' : `$${Math.round(v).toLocaleString()}`),
    usd2: (v) => (v === null || v === undefined ? '—' : `$${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`),
    count: (v) => {
      if (v === null || v === undefined) return '—';
      const a = Math.abs(v);
      if (a >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
      if (a >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
      if (a >= 1e3) return `${(v / 1e3).toFixed(1)}k`;
      return String(Math.round(v));
    },
    signed: (v, f) => `${v >= 0 ? '+' : '−'}${f(Math.abs(v))}`,
    ratio: (r) => `${r.toFixed(1)}×`,
    date: (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' }),
    longDate: (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }),
  };

  const METRICS = {
    errorRate: { label: 'Error rate', format: fmt.pct, axis: (v) => `${+(v * 100).toFixed(2)}%`, lowerIsBetter: true },
    p95Ms: { label: 'p95 latency', format: fmt.ms, axis: (v) => `${Math.round(v).toLocaleString()}`, lowerIsBetter: true },
    costUsd: { label: 'Spend', format: fmt.usd2, axis: (v) => `$${Math.round(v)}`, lowerIsBetter: null },
    requests: { label: 'Requests', format: fmt.count, axis: fmt.count, lowerIsBetter: null },
  };

  const ICONS = {
    arrow: '<line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/>',
    bulb: '<path d="M9 18h6"/><path d="M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"/>',
    fix: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z"/>',
    removed: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>',
    gap: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
  };

  const STATUS_LABEL = { ok: 'Stable', warning: 'Worsening', critical: 'Worsening fast' };
  const STATUS_RANK = { critical: 0, warning: 1, ok: 2 };

  const ISSUE = {
    duplicate_removed: { label: 'Duplicate row removed', icon: 'removed' },
    renamed_service: { label: 'Service name normalised', icon: 'fix' },
    conflict_quarantined: { label: 'Conflicting row excluded', icon: 'removed' },
    missing_latency: { label: 'Latency missing', icon: 'fix' },
    invalid_cost: { label: 'Negative cost ignored', icon: 'fix' },
    missing_day: { label: 'Day missing', icon: 'gap' },
    dropped_invalid: { label: 'Invalid row dropped', icon: 'removed' },
  };

  const COLUMNS = [
    { key: 'service', label: 'Service', sort: (s) => s.service },
    { key: 'status', label: 'Status', sort: (s) => STATUS_RANK[s.status] },
    { key: 'requests', label: 'Requests', num: true, sort: (s) => s.requests },
    { key: 'errorRate', label: 'Error rate', num: true, sort: (s) => s.errorRate },
    { key: 'errorRateRatio', label: 'Error Δ 7d', num: true, sort: (s) => s.errorRateRatio ?? 0 },
    { key: 'trend', label: 'Errors · daily' },
    { key: 'p95Ms', label: 'p95', num: true, sort: (s) => s.p95Ms ?? -1 },
    { key: 'p95Ratio', label: 'p95 Δ 7d', num: true, sort: (s) => s.p95Ratio ?? 0 },
    { key: 'costUsd', label: 'Spend', num: true, sort: (s) => s.costUsd ?? -1 },
    { key: 'costPerMillion', label: '$ / 1M req', num: true, sort: (s) => s.costPerMillion ?? -1 },
  ];

  const state = { meta: null, summary: null, metric: 'errorRate', sort: null };
  let uid = 0;

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'text') node.textContent = v;
      else if (k === 'class') node.className = v;
      else if (k === 'style') node.style.cssText = v;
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

  function icon(name) {
    const s = svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' });
    s.innerHTML = ICONS[name];
    return s;
  }

  const badge = (status) => el('span', { class: `badge ${status}` }, [el('span', { class: 'dot', 'aria-hidden': 'true' }), STATUS_LABEL[status]]);
  const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

  function addDays(iso, n) {
    const d = new Date(`${iso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }

  const daysBetween = (a, b) => Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400000);
  const weekday = (iso) => (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;
  const valueOf = (p, key) => (p[key] === undefined || p[key] === null ? null : p[key]);

  function fillDates(points) {
    if (points.length === 0) return [];
    const byDate = new Map(points.map((p) => [p.date, p]));
    const out = [];
    for (let d = points[0].date; d <= points.at(-1).date; d = addDays(d, 1)) out.push(byDate.get(d) ?? { date: d, missing: true });
    return out;
  }

  function niceCeil(v) {
    const step = v / 4;
    const mag = 10 ** Math.floor(Math.log10(step));
    return [1, 2, 2.5, 5, 10].find((n) => n * mag >= step) * mag * 4;
  }

  function countUp(node, value, format) {
    node.textContent = format(value);
    if (value === null || value === undefined || reducedMotion.matches) return;
    const start = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - start) / 900);
      node.textContent = format(value * (1 - (1 - t) ** 3));
      if (t < 1) requestAnimationFrame(tick);
      else node.textContent = format(value);
    };
    requestAnimationFrame(tick);
  }

  function changeText(ratio, lowerIsBetter) {
    if (ratio === null || ratio === undefined) return { text: '', cls: '' };
    const change = (ratio - 1) * 100;
    const arrow = Math.abs(change) < 5 ? '→' : change > 0 ? '↑' : '↓';
    const cls = Math.abs(change) < 10 || lowerIsBetter === null ? '' : (lowerIsBetter ? change > 0 : change < 0) ? 'bad' : 'good';
    return { text: `${arrow} ${Math.abs(change).toFixed(0)}%`, cls };
  }

  function hatch(root, id, color, bg, angle = 45, gap = 6, width = 2.6) {
    const defs = svg('defs');
    const p = svg('pattern', { id, width: gap, height: gap, patternUnits: 'userSpaceOnUse', patternTransform: `rotate(${angle})` });
    p.append(svg('rect', { width: gap, height: gap, fill: bg }));
    p.append(svg('line', { x1: 0, y1: 0, x2: 0, y2: gap, stroke: color, 'stroke-width': width }));
    defs.append(p);
    root.append(defs);
  }

  function linear(root, id, stops, vertical = true) {
    const defs = svg('defs');
    const g = svg('linearGradient', { id, x1: 0, y1: 0, x2: vertical ? 0 : 1, y2: vertical ? 1 : 0 });
    for (const [offset, color, opacity = 1] of stops) g.append(svg('stop', { offset, 'stop-color': color, 'stop-opacity': opacity }));
    defs.append(g);
    root.append(defs);
  }

  function showTooltip(clientX, clientY, parts) {
    const tooltip = $('tooltip');
    tooltip.replaceChildren(...parts.flatMap((p, i) => (i ? [el('span', { class: 'sep', text: '|' }), p] : [p])));
    tooltip.hidden = false;
    const x = clientX + 14 + tooltip.offsetWidth > window.innerWidth ? clientX - tooltip.offsetWidth - 14 : clientX + 14;
    tooltip.style.left = `${x}px`;
    tooltip.style.top = `${Math.max(8, clientY - tooltip.offsetHeight - 12)}px`;
  }
  const hideTooltip = () => ($('tooltip').hidden = true);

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

  function windows() {
    const { summary } = state;
    const dates = summary.daily.map((d) => d.date);
    if (!summary.trend || dates.length === 0) return null;
    const n = summary.trend.windowDays;
    const last = dates.at(-1);
    return { n, recentFrom: addDays(last, -(n - 1)), priorFrom: addDays(last, -(2 * n - 1)), priorTo: addDays(last, -n), last };
  }

  /* ---------------- Data loading ---------------- */

  function readFilters() {
    const params = new URLSearchParams();
    const defaults = { from: state.meta?.minDate, to: state.meta?.maxDate };
    for (const key of ['service', 'from', 'to']) if ($(key).value && $(key).value !== defaults[key]) params.set(key, $(key).value);
    return params;
  }

  function syncUrl() {
    const params = readFilters();
    if (state.metric !== 'errorRate') params.set('metric', state.metric);
    history.replaceState(null, '', params.toString() ? `?${params}` : location.pathname);
  }

  async function load() {
    syncUrl();
    $('main').setAttribute('aria-busy', 'true');
    try {
      const res = await fetch(`/api/summary?${readFilters()}`);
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
    const { filters } = state.summary;
    if (filters.from) {
      $('from').value = filters.from;
      $('to').value = filters.to;
    }
    syncControls();
    renderTitle();
    renderMetricTabs();
    renderBars();
    renderExplore();
    renderSpend();
    renderDots('req', 'requests', false);
    renderDots('err', 'errors', true);
    renderInsights();
    renderWorst();
    renderTable();
    renderQuality();
  }

  /* ---------------- Controls ---------------- */

  function moveThumb(group, selector) {
    let thumb = group.querySelector(':scope > .thumb');
    if (!thumb) {
      thumb = el('span', { class: 'thumb', 'aria-hidden': 'true' });
      group.prepend(thumb);
    }
    const active = group.querySelector(selector);
    thumb.style.opacity = active ? '1' : '0';
    if (active) {
      thumb.style.left = `${active.offsetLeft}px`;
      thumb.style.width = `${active.offsetWidth}px`;
    }
  }

  function syncControls() {
    const from = $('from').value;
    const to = $('to').value;
    const { minDate, maxDate } = state.meta;
    for (const b of $('presets').querySelectorAll('button')) {
      const days = Number(b.dataset.days);
      const active = days === 0 ? (!from || from === minDate) && (!to || to === maxDate) : from === addDays(maxDate, -(days - 1)) && (!to || to === maxDate);
      b.setAttribute('aria-pressed', String(active));
    }
    moveThumb($('presets'), '[aria-pressed="true"]');
  }

  /* ---------------- Title ---------------- */

  function renderTitle() {
    const { summary } = state;
    const { filters, trend } = summary;
    const groups = groupAlerts(summary.alerts);
    const h = $('headline');
    const w = windows();
    $('asof').textContent = `Data through ${fmt.date(state.meta.maxDate)}`;
    $('compared').textContent = w ? `last ${w.n}d compared to prior ${w.n}d` : 'too short to compare';
    $('window-chip').textContent = filters.from ? `${fmt.date(filters.from)} – ${fmt.date(filters.to)}` : '';

    if (!filters.from) h.replaceChildren('No data for this selection. Try a wider range.');
    else if (!trend) h.replaceChildren('Pick at least 4 days to see what is changing.');
    else if (filters.service) {
      const s = summary.services[0];
      h.replaceChildren(el('strong', { text: filters.service }), ' is ', el('span', { class: s.status === 'ok' ? 'calm' : 'hot', text: STATUS_LABEL[s.status].toLowerCase() }), ` · ${fmt.count(s.requests)} requests over ${summary.totals.days} days.`);
    } else if (groups.length === 0) {
      h.replaceChildren('Good morning. All ', el('strong', { text: `${summary.services.length} services` }), ' are ', el('span', { class: 'calm', text: 'stable' }), '.');
    } else {
      h.replaceChildren(
        'Good morning. ',
        el('span', { class: 'hot', text: groups.map((g) => g.service).join(', ') }),
        ` need${groups.length === 1 ? 's' : ''} attention · `,
        el('strong', { text: `${summary.services.length - groups.length} of ${summary.services.length}` }),
        ' services stable.',
      );
    }
  }

  /* ---------------- Main chart ---------------- */

  function renderMetricTabs() {
    const { totals, trend } = state.summary;
    const tabs = [
      { key: 'errorRate', value: totals.errorRate, ratio: trend?.errorRateRatio },
      { key: 'p95Ms', value: totals.p95Ms, ratio: trend?.p95Ratio },
      { key: 'costUsd', value: totals.costUsd, ratio: trend?.costRatio, format: fmt.usd },
      { key: 'requests', value: totals.requests, ratio: trend?.requestsRatio },
    ];
    $('metric').replaceChildren(
      ...tabs.map((t) => {
        const m = METRICS[t.key];
        const change = changeText(t.ratio, m.lowerIsBetter);
        const value = el('span');
        countUp(value, t.value, t.format ?? m.format);
        return el(
          'button',
          {
            type: 'button', role: 'tab', 'data-metric': t.key, 'aria-selected': String(state.metric === t.key),
            title: trend ? `Last ${trend.windowDays} days vs the ${trend.windowDays} before` : null,
            onclick: () => {
              state.metric = t.key;
              renderMetricTabs();
              renderBars();
              syncUrl();
            },
          },
          [el('span', { class: 't-label', text: m.label }), el('span', { class: 't-value' }, [value, change.text ? el('span', { class: `t-delta ${change.cls}`, text: change.text }) : null])],
        );
      }),
    );
  }

  function renderBars() {
    const { summary } = state;
    const key = state.metric;
    const metric = METRICS[key];
    const container = $('chart');
    const points = fillDates(summary.daily);
    container.replaceChildren();
    if (points.length === 0) {
      container.append(el('p', { class: 'muted', text: 'No data in this range.' }));
      return;
    }
    const w = windows();
    const focus = summary.filters.service;
    const alert = focus ? summary.alerts.find((a) => a.metric === key) ?? summary.alerts[0] : null;

    const W = Math.max(container.clientWidth, 280);
    const H = 250;
    const m = { top: 24, right: 4, bottom: 26, left: 54 };
    const plotW = W - m.left - m.right;
    const plotH = H - m.top - m.bottom;
    const values = points.map((p) => valueOf(p, key)).filter((v) => v !== null);
    const max = niceCeil((Math.max(...values, 0) || 1) * 1.05);
    const slot = plotW / points.length;
    const barW = Math.max(3, Math.min(26, slot * 0.68));
    const x = (i) => m.left + slot * i + (slot - barW) / 2;
    const y = (v) => m.top + plotH * (1 - v / max);

    const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, height: H, role: 'img', 'aria-label': `${metric.label} per day${focus ? ` for ${focus}` : ''}` });
    const hatchId = `hatch-${++uid}`;
    const solidId = `solid-${uid}`;
    hatch(root, hatchId, cssVar('--blue'), cssVar('--blue-wash'), 45, 6, 2.4);
    linear(root, solidId, [[0, cssVar('--blue-2')], [1, cssVar('--blue')]]);

    for (let t = 0; t <= 4; t++) {
      const v = (max / 4) * t;
      root.append(svg('line', { class: 'grid-line', x1: m.left, x2: W - m.right, y1: y(v), y2: y(v) }));
      root.append(svg('text', { x: m.left - 10, y: y(v) + 4, 'text-anchor': 'end' }, metric.axis(v)));
    }

    if (w) {
      const i0 = points.findIndex((p) => p.date === w.recentFrom);
      if (i0 >= 0) {
        const bx = m.left + slot * i0;
        root.append(svg('rect', { class: 'win-band', x: bx, y: m.top - 4, width: W - m.right - bx, height: plotH + 4, rx: 10 }));
        root.append(svg('text', { class: 'win-label on', x: bx + (W - m.right - bx) / 2, y: m.top - 10, 'text-anchor': 'middle' }, `Last ${w.n}d`));
      }
      const p0 = points.findIndex((p) => p.date === w.priorFrom);
      const p1 = points.findIndex((p) => p.date === w.priorTo);
      if (p0 >= 0 && p1 >= 0) root.append(svg('text', { class: 'win-label', x: m.left + slot * (p0 + p1 + 1) / 2, y: m.top - 10, 'text-anchor': 'middle' }, `Prior ${w.n}d`));
    }

    const maxLabels = Math.max(2, Math.floor(plotW / 64));
    const step = Math.max(1, Math.ceil(points.length / maxLabels));
    points.forEach((p, i) => {
      const v = valueOf(p, key);
      const recent = w && p.date >= w.recentFrom;
      if (v !== null) {
        const top = y(v);
        const h = Math.max(1, y(0) - top);
        const delay = `animation-delay:${i * 18}ms`;
        root.append(svg('rect', { class: 'bar', x: x(i), y: top, width: barW, height: h, rx: Math.min(5, barW / 3), fill: `url(#${recent ? solidId : hatchId})`, style: delay }));
        root.append(svg('rect', { class: 'bar bar-cap', x: x(i) + barW * 0.2, y: top - 5, width: barW * 0.6, height: 3, rx: 1.5, style: delay }));
      } else {
        root.append(svg('text', { class: 'gap-mark', x: x(i) + barW / 2, y: y(0) - 4, 'text-anchor': 'middle' }, '·'));
      }
      if (i % step === 0) root.append(svg('text', { x: x(i) + barW / 2, y: H - 6, 'text-anchor': 'middle' }, fmt.date(p.date)));
      const hit = svg('rect', { class: 'bar-hit', x: m.left + slot * i, y: m.top, width: slot, height: plotH });
      hit.addEventListener('mousemove', (e) =>
        showTooltip(e.clientX, e.clientY, [el('b', { text: v === null ? 'No data' : metric.format(v) }), metric.label, fmt.longDate(p.date)]),
      );
      hit.addEventListener('mouseleave', hideTooltip);
      hit.addEventListener('touchstart', (e) => showTooltip(e.touches[0].clientX, e.touches[0].clientY, [el('b', { text: v === null ? 'No data' : metric.format(v) }), fmt.longDate(p.date)]), { passive: true });
      root.append(hit);
    });

    if (alert?.since) {
      const i = points.findIndex((p) => p.date === alert.since);
      if (i >= 0) {
        const lx = m.left + slot * i;
        root.append(svg('line', { class: 'onset fade-in', x1: lx, x2: lx, y1: m.top, y2: m.top + plotH }));
        const text = `Started ${fmt.date(alert.since)}`;
        const fw = text.length * 6 + 16;
        const fx = Math.min(Math.max(lx - fw / 2, m.left), W - m.right - fw);
        const g = svg('g', { class: 'fade-in' });
        g.append(svg('rect', { class: 'flag', x: fx, y: m.top + 8, width: fw, height: 20, rx: 10 }));
        g.append(svg('text', { class: 'flag-text', x: fx + fw / 2, y: m.top + 22, 'text-anchor': 'middle' }, text));
        root.append(g);
      }
    }
    container.append(root);
  }

  function renderExplore() {
    const { summary } = state;
    const box = $('explore');
    const groups = groupAlerts(summary.alerts);
    const sparkle = svg('svg', { class: 'spark-icon', viewBox: '0 0 24 24', 'aria-hidden': 'true' });
    sparkle.innerHTML = '<path d="M12 2l2.2 6.3L20.5 10l-6.3 2.2L12 18.5l-2.2-6.3L3.5 10l6.3-1.7z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z"/>';
    const focus = summary.filters.service;
    let text;
    let action = null;
    if (focus) {
      text = [el('b', { text: `Focused on ${focus}.` }), ' Every card on this page now shows only this service.'];
      action = el('button', { type: 'button', class: 'btn', onclick: () => focusService('') }, ['Show all services', icon('arrow')]);
    } else if (groups.length) {
      const g = groups[0];
      const parts = g.alerts.map((a) => `${METRICS[a.metric].label.toLowerCase()} ${fmt.ratio(a.ratio)}`).join(' and ');
      text = [el('b', { text: 'What changed? ' }), el('b', { text: g.service }), ` ${parts} since `, el('span', { class: 'tag', text: g.since ? fmt.longDate(g.since) : 'recently' }), '. Everything else held steady.'];
      action = el('button', { type: 'button', class: 'btn dark', onclick: () => focusService(g.service, g.alerts[0].metric) }, [`Investigate ${g.service}`, icon('arrow')]);
    } else if (summary.trend) {
      text = [el('b', { text: 'Nothing got worse. ' }), `No service's error rate or latency moved more than 50% in the last ${summary.trend.windowDays} days.`];
    } else {
      text = ['Pick at least 4 days to compare recent days with the days before.'];
    }
    box.replaceChildren(sparkle, el('p', { class: 'ex-text' }, text), action);
  }

  /* ---------------- Side cards ---------------- */

  function renderSpend() {
    const { summary } = state;
    const { totals, trend } = summary;
    countUp($('spend-total'), totals.costUsd, fmt.usd);
    const change = changeText(trend?.costRatio, null);
    $('spend-delta').textContent = change.text;
    $('spend-delta').className = 'delta';
    $('spend-sub').textContent = `${fmt.usd2(totals.costPerMillion)} per 1M requests · ${totals.days} days`;
    const priced = summary.services.filter((s) => s.costUsd !== null).sort((a, b) => b.costUsd - a.costUsd);
    const top = priced.slice(0, 3);
    const rest = priced.slice(3);
    const restCost = rest.reduce((sum, s) => sum + s.costUsd, 0);
    const rows = top.map((s) => ({ label: s.service, value: s.costUsd }));
    if (rest.length) rows.push({ label: `${rest.length} other service${rest.length === 1 ? '' : 's'}`, value: restCost });
    const max = Math.max(...rows.map((r) => r.value), 1);
    $('spend-chip').textContent = summary.filters.service ? '' : 'Top services';
    $('spend-bars').replaceChildren(
      ...rows.map((r, i) =>
        el('li', {}, [
          el('div', { class: 'row' }, [el('span', { text: r.label }), el('b', { text: fmt.usd(r.value) })]),
          el('div', { class: 'track' }, el('div', { class: `fill c${i}`, style: `width:${(r.value / max) * 100}%;animation-delay:${300 + i * 120}ms` })),
        ]),
      ),
    );
  }

  function biggestMover() {
    const { summary } = state;
    const groups = groupAlerts(summary.alerts);
    if (groups.length) {
      const g = groups[0];
      const a = g.alerts[0];
      return { service: g.service, metric: a.metric, ratio: a.ratio, since: g.since };
    }
    const candidates = summary.services.filter((s) => s.errorRateRatio !== null);
    if (!candidates.length) return summary.services[0] ? { service: summary.services[0].service, metric: 'errorRate', ratio: null, since: null } : null;
    const best = candidates.reduce((a, b) => (Math.abs(b.errorRateRatio - 1) > Math.abs(a.errorRateRatio - 1) ? b : a));
    return { service: best.service, metric: 'errorRate', ratio: best.errorRateRatio, since: null };
  }

  function renderWorst() {
    const mover = biggestMover();
    const container = $('worst-chart');
    container.replaceChildren();
    if (!mover) {
      $('worst-sub').textContent = 'No data.';
      $('worst-chip').textContent = '';
      return;
    }
    const service = state.summary.services.find((s) => s.service === mover.service);
    const metric = METRICS[mover.metric];
    $('worst-chip').textContent = mover.service;
    $('worst-sub').textContent = `${metric.label}${mover.ratio ? ` · ${fmt.ratio(mover.ratio)} vs prior ${state.summary.trend?.windowDays ?? ''}d` : ''}`;

    const points = fillDates(service.daily);
    const W = Math.max(container.clientWidth, 240);
    const H = Math.max(container.clientHeight, 200);
    const m = { top: 34, right: 6, bottom: 22, left: 6 };
    const plotW = W - m.left - m.right;
    const plotH = H - m.top - m.bottom;
    const values = points.map((p) => valueOf(p, mover.metric)).filter((v) => v !== null);
    const max = Math.max(...values, 0) * 1.08 || 1;
    const slot = plotW / points.length;
    const y = (v) => m.top + plotH * (1 - v / max);

    const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, height: H, role: 'img', 'aria-label': `${mover.service} ${metric.label} per day` });
    const id = `vhatch-${++uid}`;
    hatch(root, id, cssVar('--pink-soft'), 'transparent', 0, 5, 1.6);

    let line = '';
    let area = `M${m.left},${y(0)}`;
    let last = null;
    points.forEach((p, i) => {
      const v = valueOf(p, mover.metric);
      const x0 = m.left + slot * i;
      const x1 = x0 + slot;
      if (v === null) {
        if (last !== null) area += ` L${x0},${y(0)}`;
        last = null;
        return;
      }
      const yy = y(v);
      line += last === null ? `M${x0},${yy} H${x1}` : ` V${yy} H${x1}`;
      area += last === null ? ` M${x0},${y(0)} L${x0},${yy} H${x1}` : ` V${yy} H${x1}`;
      last = v;
      if (i === points.length - 1 || valueOf(points[i + 1], mover.metric) === null) area += ` V${y(0)}`;
    });
    root.append(svg('path', { d: area, fill: `url(#${id})`, class: 'fade-in' }));
    root.append(svg('path', { d: line, class: 'step-line draw', pathLength: 1 }));

    const peakIdx = points.reduce((best, p, i) => (valueOf(p, mover.metric) !== null && (best < 0 || p[mover.metric] > points[best][mover.metric]) ? i : best), -1);
    if (peakIdx >= 0) {
      const px = m.left + slot * peakIdx + slot / 2;
      const py = y(points[peakIdx][mover.metric]);
      const label = metric.format(points[peakIdx][mover.metric]);
      const lw = label.length * 6.4 + 16;
      const lx = Math.min(Math.max(px - lw / 2, m.left), W - m.right - lw);
      const g = svg('g', { class: 'fade-in' });
      g.append(svg('rect', { class: 'label-pill', x: lx, y: py - 30, width: lw, height: 20, rx: 10 }));
      g.append(svg('text', { class: 'label-text', x: lx + lw / 2, y: py - 16, 'text-anchor': 'middle' }, label));
      g.append(svg('circle', { class: 'peak-dot', cx: px, cy: py, r: 3.5 }));
      root.append(g);
    }
    const ticks = 4;
    for (let t = 0; t < ticks; t++) {
      const i = Math.round((t * (points.length - 1)) / (ticks - 1));
      root.append(svg('text', { x: m.left + slot * i + slot / 2, y: H - 4, 'text-anchor': t === 0 ? 'start' : t === ticks - 1 ? 'end' : 'middle' }, fmt.date(points[i].date)));
    }
    container.append(root);
  }

  function renderDots(prefix, key, lowerIsBetter) {
    const { summary } = state;
    const daily = summary.daily;
    const total = daily.reduce((s, d) => s + (d[key] ?? 0), 0);
    countUp($(`${prefix}-total`), total, fmt.count);

    const sums = Array(7).fill(0);
    const counts = Array(7).fill(0);
    for (const d of daily) {
      const wd = weekday(d.date);
      sums[wd] += d[key];
      counts[wd] += 1;
    }
    const avgs = sums.map((s, i) => (counts[i] ? s / counts[i] : 0));
    const maxAvg = Math.max(...avgs) || 1;
    const minAvg = Math.min(...avgs.filter((v, i) => counts[i]));
    const peak = avgs.indexOf(maxAvg);
    $(`${prefix}-chip`).textContent = 'By weekday';

    const rows = 7;
    const s = svg('svg', { viewBox: '0 0 190 86', role: 'img', 'aria-label': `Average ${key} by weekday, peak on ${WEEKDAYS[peak]}` });
    avgs.forEach((avg, col) => {
      const span = maxAvg - minAvg || maxAvg;
      const n = counts[col] ? Math.max(1, Math.round(1 + ((avg - minAvg) / span) * (rows - 1))) : 0;
      for (let r = 0; r < n; r++) {
        s.append(svg('circle', { class: col === peak ? 'on' : '', cx: 13 + col * 27, cy: 80 - r * 12, r: 4.6, style: `animation-delay:${col * 50 + r * 30}ms` }));
      }
    });
    $(`${prefix}-dots`).replaceChildren(el('span', { class: 'peak' }, ['Peak: ', el('b', { text: WEEKDAYS[peak] })]), s);

    const t = summary.trend;
    const vs = $(`${prefix}-vs`);
    if (t) {
      const now = t.recent[key];
      const before = t.prior[key];
      vs.textContent = fmt.signed(now - before, fmt.count);
      vs.className = lowerIsBetter && before > 0 && now / before > 1.1 ? 'bad' : '';
      $(`${prefix}-vs-label`).textContent = `last ${t.windowDays}d vs prior`;
    } else {
      vs.textContent = '—';
      vs.className = '';
    }
  }

  function renderInsights() {
    const { summary } = state;
    const groups = groupAlerts(summary.alerts);
    const cards = [];
    groups.forEach((g) => {
      const service = summary.services.find((s) => s.service === g.service);
      const lead = g.alerts[0];
      const days = g.since ? daysBetween(g.since, summary.filters.to) + 1 : null;
      const lines = g.alerts.map((a) => `${METRICS[a.metric].label} ${METRICS[a.metric].format(a.before)} → ${METRICS[a.metric].format(a.after)}`).join(' · ');
      cards.push(
        el('article', { class: 'card insight', 'aria-label': `${g.service} alert` }, [
          el('span', { class: 'ins-tag' }, [icon('bulb'), g.severity === 'critical' ? 'Worsening fast' : 'Worsening']),
          el('div', { class: 'ins-big', text: fmt.ratio(lead.ratio) }),
          el('div', { class: 'ins-title', text: `${g.service} ${METRICS[lead.metric].label.toLowerCase()} is up${g.since ? ` since ${fmt.date(g.since)}` : ''}` }),
          el('p', { class: 'ins-body', text: `${lines}.${days ? ` ${days} days and counting in ${service?.region ?? 'its region'}.` : ''}` }),
          summary.filters.service
            ? null
            : el('div', { class: 'ins-foot' }, el('button', { type: 'button', class: 'btn light', onclick: () => focusService(g.service, lead.metric) }, [`Investigate ${g.service}`, icon('arrow')])),
        ]),
      );
    });
    summary.insights.forEach((i) => {
      cards.push(
        el('article', { class: 'card insight cost', 'aria-label': `${i.service} cost insight` }, [
          el('span', { class: 'ins-tag' }, [icon('bulb'), 'Worth a look']),
          el('div', { class: 'ins-big', text: fmt.ratio(i.ratio) }),
          el('div', { class: 'ins-title', text: `${i.service} costs ${fmt.ratio(i.ratio)} the median per request` }),
          el('p', { class: 'ins-body', text: `${fmt.usd2(i.costPerMillion)} per 1M requests vs ${fmt.usd2(i.fleetMedianCostPerMillion)} for the median service. ${fmt.usd(i.costUsd)} of spend in this range.` }),
          summary.filters.service
            ? null
            : el('div', { class: 'ins-foot' }, el('button', { type: 'button', class: 'btn light', onclick: () => focusService(i.service, 'costUsd') }, [`View ${i.service}`, icon('arrow')])),
        ]),
      );
    });
    if (cards.length === 0) {
      const stable = summary.services.filter((s) => s.status === 'ok').length;
      cards.push(
        el('article', { class: 'card insight calm', 'aria-label': 'All clear' }, [
          el('span', { class: 'ins-tag' }, [icon('check'), 'All clear']),
          el('div', { class: 'ins-big', text: `${stable}/${summary.services.length}` }),
          el('div', { class: 'ins-title', text: summary.trend ? 'Every service is stable' : 'Not enough days to compare' }),
          el('p', { class: 'ins-body', text: summary.trend ? `No regressions in error rate or latency over the last ${summary.trend.windowDays} days.` : 'Widen the range to at least 4 days.' }),
        ]),
      );
    }
    cards.forEach((c, i) => c.style.setProperty('--i', i + 4));
    $('attention').replaceChildren(...cards);
  }

  /* ---------------- Table ---------------- */

  function sparkline(points, key) {
    const filled = fillDates(points);
    const width = 110;
    const height = 30;
    const s = svg('svg', { class: 'spark', viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    const values = filled.map((p) => valueOf(p, key));
    const known = values.filter((v) => v !== null);
    if (known.length < 2) return s;
    const max = Math.max(...known);
    const min = Math.min(...known) * 0.9;
    const pts = values.map((v, i) => (v === null ? null : `${(i / (filled.length - 1)) * width},${height - 3 - ((v - min) / (max - min || 1)) * (height - 8)}`)).filter(Boolean);
    s.append(svg('polyline', { points: pts.join(' ') }));
    return s;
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

  function toggleSort(col) {
    const first = col.num ? 'desc' : 'asc';
    if (state.sort?.key !== col.key) state.sort = { key: col.key, dir: first };
    else if (state.sort.dir === first) state.sort = { key: col.key, dir: first === 'asc' ? 'desc' : 'asc' };
    else state.sort = null;
    renderTable();
  }

  function renderTable() {
    $('services').querySelector('thead tr').replaceChildren(
      ...COLUMNS.map((c) => {
        const active = state.sort?.key === c.key;
        const th = el('th', { scope: 'col', class: c.num ? 'num' : null, 'aria-sort': active ? (state.sort.dir === 'asc' ? 'ascending' : 'descending') : null });
        th.append(
          c.sort
            ? el('button', { type: 'button', onclick: () => toggleSort(c) }, [el('span', { text: c.label }), el('span', { class: 'arrow', 'aria-hidden': 'true', text: active ? (state.sort.dir === 'asc' ? '▲' : '▼') : '↕' })])
            : el('span', { class: 'plain', text: c.label }),
        );
        return th;
      }),
    );
    const rows = sortedServices();
    const focus = state.summary.filters.service;
    const toggle = (service) => focusService(focus === service ? '' : service);
    const tbody = $('services').querySelector('tbody');
    tbody.replaceChildren(
      ...rows.map((s, i) => {
        const errChange = changeText(s.errorRateRatio, true);
        const p95Change = changeText(s.p95Ratio, true);
        return el(
          'tr',
          {
            tabindex: '0', style: `--i:${i}`, class: focus === s.service ? 'selected' : null,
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
            el('td', {}, el('div', { class: 'svc' }, [el('span', { class: 'avatar', 'aria-hidden': 'true', text: s.service.slice(0, 2) }), el('div', {}, [el('span', { class: 'svc-name', text: s.service }), el('span', { class: 'region', text: s.region ?? '' })])])),
            el('td', {}, badge(s.status)),
            el('td', { class: 'num', text: fmt.count(s.requests) }),
            el('td', { class: 'num', text: fmt.pct(s.errorRate) }),
            el('td', { class: 'num' }, el('span', { class: `change ${errChange.cls}`, text: errChange.text || '—' })),
            el('td', {}, sparkline(s.daily, 'errorRate')),
            el('td', { class: 'num', text: fmt.ms(s.p95Ms) }),
            el('td', { class: 'num' }, el('span', { class: `change ${p95Change.cls}`, text: p95Change.text || '—' })),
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
    $('quality-count').textContent = issues.length ? `${issues.length} fix${issues.length === 1 ? '' : 'es'} applied` : 'Clean';
    $('quality-list').replaceChildren(
      ...(issues.length
        ? [...issues].sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '')).map((i) => {
            const meta = ISSUE[i.type] ?? { label: i.type, icon: 'fix' };
            return el('li', {}, [
              el('span', { class: `q-icon ${meta.icon}` }, icon(meta.icon)),
              el('div', {}, [el('div', { class: 'q-top' }, [el('span', { class: 'q-what', text: meta.label }), el('span', { class: 'q-where', text: `${i.service ?? '?'} · ${i.date ?? '?'}` })]), el('p', { class: 'q-detail', text: i.detail })]),
            ]);
          })
        : [el('li', {}, [el('span', { class: 'q-icon gap' }, icon('check')), el('p', { class: 'q-detail', text: 'No data issues in this view.' })])]),
    );
  }

  /* ---------------- Interactions ---------------- */

  function focusService(service, metric) {
    $('service').value = service;
    if (metric) state.metric = metric;
    load().then(() => window.scrollTo({ top: 0, behavior: reducedMotion.matches ? 'auto' : 'smooth' }));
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
    $('theme').setAttribute('aria-label', theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
  }

  function toast(message) {
    const t = $('toast');
    t.textContent = message;
    t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => (t.hidden = true), 1800);
  }

  function watchSections() {
    const nav = $('nav');
    const links = [...nav.querySelectorAll('a')];
    const sections = links.map((l) => document.getElementById(l.dataset.section)).filter(Boolean);
    const update = () => {
      const line = window.innerHeight * 0.35;
      const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      const current = atBottom ? sections.at(-1) : sections.filter((s) => s.getBoundingClientRect().top <= line).at(-1) ?? sections[0];
      for (const l of links) l.classList.toggle('active', l.dataset.section === current.id);
      moveThumb(nav, 'a.active');
    };
    window.addEventListener('scroll', update, { passive: true });
    update();
  }

  async function init() {
    setTheme(document.documentElement.dataset.theme);
    $('theme').addEventListener('click', () => {
      setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
      if (state.summary) {
        renderBars();
        renderWorst();
      }
    });
    $('copy-link').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(location.href);
        toast('Link to this view copied');
      } catch {
        toast('Copy failed: use the address bar');
      }
    });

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
    $('search').addEventListener('input', renderTable);
    $('reset').addEventListener('click', () => {
      for (const id of ['service', 'from', 'to', 'search']) $(id).value = '';
      state.sort = null;
      state.metric = 'errorRate';
      load();
    });

    let width = window.innerWidth;
    let timer;
    window.addEventListener('resize', () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (state.summary && window.innerWidth !== width) {
          width = window.innerWidth;
          syncControls();
          renderBars();
          renderWorst();
          moveThumb($('nav'), 'a.active');
        }
      }, 150);
    });
    watchSections();
    await load();
  }

  init().catch((err) => {
    $('error').textContent = `Could not load the dashboard: ${err.message}`;
    $('error').hidden = false;
    $('main').setAttribute('aria-busy', 'false');
  });
})();
