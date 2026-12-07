(() => {
  const $ = (id) => document.getElementById(id);
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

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

  const ICONS = {
    errorRate: '<path d="M12 9v4"/><path d="M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
    p95Ms: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2"/><path d="M9 2h6"/>',
    costUsd: '<line x1="12" y1="2" x2="12" y2="22"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
    requests: '<polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>',
    arrow: '<line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    fix: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z"/>',
    removed: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>',
    gap: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
  };

  const STATUS_LABEL = { ok: 'Stable', warning: 'Worsening', critical: 'Worsening fast', info: 'Worth a look' };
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
    { key: 'trend', label: 'Errors · 30d' },
    { key: 'p95Ms', label: 'p95', num: true, sort: (s) => s.p95Ms ?? -1 },
    { key: 'p95Ratio', label: 'p95 Δ 7d', num: true, sort: (s) => s.p95Ratio ?? 0 },
    { key: 'costUsd', label: 'Cost', num: true, sort: (s) => s.costUsd ?? -1 },
    { key: 'costPerMillion', label: '$ / 1M req', num: true, sort: (s) => s.costPerMillion ?? -1 },
  ];

  const state = { meta: null, summary: null, metric: 'errorRate', sort: null };
  let gradientId = 0;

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

  function icon(name, cls) {
    const s = svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' });
    if (cls) s.setAttribute('class', cls);
    s.innerHTML = ICONS[name];
    return s;
  }

  function badge(status) {
    return el('span', { class: `badge ${status}` }, [el('span', { class: 'dot', 'aria-hidden': 'true' }), STATUS_LABEL[status]]);
  }

  function gradient(root, id, stops, vertical = true) {
    const defs = svg('defs');
    const g = svg('linearGradient', { id, x1: 0, y1: 0, x2: vertical ? 0 : 1, y2: vertical ? 1 : 0 });
    for (const [offset, color, opacity] of stops) g.append(svg('stop', { offset, 'stop-color': color, 'stop-opacity': opacity }));
    defs.append(g);
    root.append(defs);
  }

  function accentColors() {
    const css = getComputedStyle(document.documentElement);
    return { a: css.getPropertyValue('--accent').trim(), b: css.getPropertyValue('--accent-2').trim() };
  }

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

  const valueOf = (p, key) => (p[key] === undefined || p[key] === null ? null : p[key]);

  function niceCeil(v) {
    const step = v / 4;
    const mag = 10 ** Math.floor(Math.log10(step));
    return [1, 2, 2.5, 5, 10].find((n) => n * mag >= step) * mag * 4;
  }

  function countUp(node, value, format) {
    node.textContent = format(value);
    if (value === null || value === undefined || reducedMotion.matches) return;
    const start = performance.now();
    const duration = 900;
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - (1 - t) ** 3;
      node.textContent = format(value * eased);
      if (t < 1) requestAnimationFrame(tick);
      else node.textContent = format(value);
    };
    requestAnimationFrame(tick);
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
    const H = opts.height ?? 300;
    const m = compact ? { top: 6, right: 2, bottom: 2, left: 2 } : { top: 26, right: 12, bottom: 30, left: 62 };
    const values = points.map((p) => valueOf(p, key)).filter((v) => v !== null);
    const max = niceCeil((Math.max(...values, 0) || 1) * 1.08);
    const plotW = W - m.left - m.right;
    const x = (i) => m.left + (points.length === 1 ? plotW / 2 : (i * plotW) / (points.length - 1));
    const y = (v) => m.top + (H - m.top - m.bottom) * (1 - v / max);
    const half = points.length > 1 ? plotW / (points.length - 1) / 2 : plotW / 2;
    const indexOf = (date) => points.findIndex((p) => p.date === date);

    const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, height: H, role: 'img', 'aria-label': opts.label ?? `${metric.label} per day` });
    const { a, b } = accentColors();
    const lineId = `line-${++gradientId}`;
    const areaId = `area-${gradientId}`;
    gradient(root, lineId, [[0, a, 1], [1, b, 1]], false);
    gradient(root, areaId, [[0, a, 0.28], [1, a, 0]]);

    if (opts.bands) {
      for (const band of opts.bands) {
        const i0 = indexOf(band.from);
        const i1 = indexOf(band.to);
        if (i0 < 0 || i1 < 0) continue;
        const bx = Math.max(m.left, x(i0) - half);
        const bw = Math.min(W - m.right, x(i1) + half) - bx;
        root.append(svg('rect', { class: `band ${band.kind}`, x: bx, y: m.top, width: bw, height: H - m.top - m.bottom, rx: 8 }));
        if (band.kind === 'recent') root.append(svg('line', { class: 'band-edge', x1: bx, x2: bx, y1: m.top, y2: H - m.bottom }));
        if (!compact) root.append(svg('text', { class: 'band-label', x: bx + bw / 2, y: m.top - 10, 'text-anchor': 'middle' }, band.label));
      }
    }

    if (!compact) {
      const grid = svg('g', { class: 'grid' });
      for (let t = 1; t <= 4; t++) {
        const v = (max / 4) * t;
        grid.append(svg('line', { x1: m.left, x2: W - m.right, y1: y(v), y2: y(v) }));
        grid.append(svg('text', { x: m.left - 10, y: y(v) + 4, 'text-anchor': 'end' }, metric.axis(v)));
      }
      root.append(grid);
      root.append(svg('text', { x: m.left - 10, y: y(0) + 4, 'text-anchor': 'end' }, metric.axis(0)));
      const maxLabels = Math.max(2, Math.floor(plotW / 70));
      const step = Math.max(1, Math.ceil(points.length / maxLabels));
      points.forEach((p, i) => {
        if (i % step === 0) root.append(svg('text', { x: x(i), y: H - 8, 'text-anchor': 'middle' }, fmt.date(p.date)));
      });
      root.append(svg('line', { class: 'axis-line', x1: m.left, x2: W - m.right, y1: y(0), y2: y(0) }));
    }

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
      root.append(svg('polygon', { class: 'area fade', fill: `url(#${areaId})`, points: `${seg[0][0]},${y(0)} ${line} ${seg.at(-1)[0]},${y(0)}` }));
      root.append(svg('polyline', { class: 'line draw', pathLength: 1, stroke: `url(#${lineId})`, points: line }));
    }

    if (opts.onset) {
      const i = indexOf(opts.onset);
      if (i >= 0) {
        root.append(svg('line', { class: 'onset fade', x1: x(i), x2: x(i), y1: m.top, y2: H - m.bottom }));
        if (!compact) {
          const text = `Started ${fmt.date(opts.onset)}`;
          const w = text.length * 6 + 16;
          const fx = Math.min(Math.max(x(i) - w / 2, m.left), W - m.right - w);
          const flag = svg('g', { class: 'fade' });
          flag.append(svg('rect', { class: 'onset-flag', x: fx, y: m.top + 6, width: w, height: 20, rx: 10 }));
          flag.append(svg('text', { class: 'onset-label', x: fx + w / 2, y: m.top + 20, 'text-anchor': 'middle' }, text));
          root.append(flag);
        }
      }
    }

    if (!compact) attachHover(root, points, key, metric, { W, H, m, plotW, x, y });
    container.append(root);
  }

  function attachHover(root, points, key, metric, { W, H, m, plotW, x, y }) {
    const crosshair = svg('line', { class: 'crosshair', y1: m.top, y2: H - m.bottom, visibility: 'hidden' });
    const dot = svg('circle', { class: 'dot', r: 6, visibility: 'hidden' });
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
      const tx = clientX + 16 + tooltip.offsetWidth > window.innerWidth ? clientX - tooltip.offsetWidth - 16 : clientX + 16;
      tooltip.style.left = `${tx}px`;
      tooltip.style.top = `${Math.max(8, clientY - tooltip.offsetHeight - 12)}px`;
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

  function sparkline(points, key, { width = 110, height = 30, area = false } = {}) {
    const filled = fillDates(points);
    const s = svg('svg', { class: 'spark', viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    const values = filled.map((p) => valueOf(p, key));
    const known = values.filter((v) => v !== null);
    if (known.length < 2) return s;
    const max = Math.max(...known) || 1;
    const min = area ? 0 : Math.min(...known) * 0.9;
    const px = (i) => (i / (filled.length - 1)) * width;
    const py = (v) => height - 3 - ((v - min) / (max - min || 1)) * (height - 8);
    const pts = values.map((v, i) => (v === null ? null : `${px(i)},${py(v)}`)).filter(Boolean);
    if (area) {
      const { a } = accentColors();
      const id = `spark-${++gradientId}`;
      gradient(s, id, [[0, a, 0.22], [1, a, 0]]);
      s.append(svg('polygon', { class: 'area fade', fill: `url(#${id})`, points: `${pts[0].split(',')[0]},${height} ${pts.join(' ')} ${pts.at(-1).split(',')[0]},${height}` }));
    }
    s.append(svg('polyline', { class: 'draw', pathLength: 1, 'vector-effect': 'non-scaling-stroke', points: pts.join(' ') }));
    return s;
  }

  function healthRing(services) {
    const counts = { ok: 0, warning: 0, critical: 0 };
    for (const s of services) counts[s.status] += 1;
    const total = services.length || 1;
    const size = 188;
    const r = 78;
    const c = 2 * Math.PI * r;
    const gap = services.length > 1 ? 10 : 0;
    const root = svg('svg', { class: 'ring', viewBox: `0 0 ${size} ${size}`, role: 'img', 'aria-label': `${counts.ok} of ${services.length} services stable` });
    root.append(svg('circle', { class: 'track', cx: size / 2, cy: size / 2, r }));
    let offset = 0;
    const segs = [];
    for (const status of ['ok', 'warning', 'critical']) {
      if (!counts[status]) continue;
      const len = Math.max((counts[status] / total) * c - gap, 2);
      const seg = svg('circle', {
        class: `seg ${status}`, cx: size / 2, cy: size / 2, r,
        'stroke-dasharray': `${len} ${c}`, 'stroke-dashoffset': reducedMotion.matches ? -offset : c - offset,
        transform: `rotate(-90 ${size / 2} ${size / 2})`,
      });
      segs.push([seg, -offset]);
      root.append(seg);
      offset += (counts[status] / total) * c;
    }
    root.append(svg('text', { class: 'big', x: size / 2, y: size / 2 + 6, 'text-anchor': 'middle' }, `${counts.ok}/${services.length}`));
    root.append(svg('text', { class: 'small', x: size / 2, y: size / 2 + 28, 'text-anchor': 'middle' }, services.length === 1 ? 'service stable' : 'services stable'));
    requestAnimationFrame(() => requestAnimationFrame(() => segs.forEach(([seg, to]) => seg.setAttribute('stroke-dashoffset', to))));
    return { root, counts };
  }

  function changeText(ratio, lowerIsBetter) {
    if (ratio === null || ratio === undefined) return { text: '—', cls: '' };
    const change = (ratio - 1) * 100;
    const flat = Math.abs(change) < 5;
    const arrow = flat ? '→' : change > 0 ? '↑' : '↓';
    const cls = Math.abs(change) < 10 || lowerIsBetter === null ? '' : (lowerIsBetter ? change > 0 : change < 0) ? 'bad' : 'good';
    return { text: `${arrow} ${Math.abs(change).toFixed(0)}%`, cls };
  }

  function readFilters() {
    const params = new URLSearchParams();
    for (const key of ['service', 'from', 'to']) if ($(key).value) params.set(key, $(key).value);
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
    syncControls();
    renderHero();
    renderHealth();
    renderAttention();
    renderKpis();
    renderChart();
    renderTable();
    renderQuality();
  }

  function moveThumb(group) {
    let thumb = group.querySelector('.thumb');
    if (!thumb) {
      thumb = el('span', { class: 'thumb', 'aria-hidden': 'true' });
      group.prepend(thumb);
    }
    const active = group.querySelector('[aria-pressed="true"], [aria-selected="true"]');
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
    for (const b of $('metric').querySelectorAll('button')) b.setAttribute('aria-selected', String(b.dataset.metric === state.metric));
    moveThumb($('presets'));
    moveThumb($('metric'));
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

  function renderHero() {
    const { summary } = state;
    const { filters, totals, trend } = summary;
    const groups = groupAlerts(summary.alerts);
    const headline = $('headline');
    const sub = $('headline-sub');
    const focus = filters.service;
    $('greeting').textContent = filters.to ? `Morning briefing · ${fmt.longDate(filters.to)}` : 'Morning briefing';
    $('asof').textContent = `Data through ${fmt.date(state.meta.maxDate)}`;
    const span = (cls, text) => el('span', { class: cls, text });

    if (!filters.from) {
      headline.replaceChildren('No data for this selection.');
      sub.textContent = 'Try a wider date range.';
    } else if (!trend) {
      headline.replaceChildren('Pick at least 4 days to see what is changing.');
      sub.textContent = 'Trends compare the most recent days in the range with the days just before.';
    } else if (focus) {
      const s = summary.services[0];
      headline.replaceChildren(`${focus} is `, span(s.status === 'ok' ? 'ok' : 'hl', STATUS_LABEL[s.status].toLowerCase()), '.');
      sub.textContent = `${fmt.count(totals.requests)} requests over ${totals.days} days · last ${trend.windowDays} days vs the ${trend.windowDays} before.`;
    } else if (groups.length === 0) {
      headline.replaceChildren('All services are ', span('ok', 'stable'), '.');
      sub.textContent = `Nothing got noticeably worse in the last ${trend.windowDays} days. ${fmt.count(totals.requests)} requests across ${summary.services.length} services.`;
    } else {
      const names = groups.map((g) => g.service).join(', ');
      headline.replaceChildren(span('hl', names), ` need${groups.length === 1 ? 's' : ''} your attention.`);
      sub.textContent = `${groups.length} of ${summary.services.length} services got worse in the last ${trend.windowDays} days. Everything else is stable.`;
    }
  }

  function renderHealth() {
    const { summary } = state;
    $('range-chip').textContent = summary.trend ? `Last ${summary.trend.windowDays}d vs prior` : 'No comparison';
    const { root, counts } = healthRing(summary.services);
    $('health').replaceChildren(root);
    $('health-legend').replaceChildren(...['ok', 'warning', 'critical'].map((status) => el('li', {}, [badge(status), el('b', { text: String(counts[status]) })])));
  }

  function renderAttention() {
    const { summary } = state;
    const groups = groupAlerts(summary.alerts);
    const cards = [];
    for (const g of groups) cards.push(alertCard(g));
    for (const insight of summary.insights) cards.push(insightCard(insight));
    if (groups.length === 0 && summary.trend) cards.unshift(allClearCard());
    if (cards.length === 0) cards.push(allClearCard());
    cards.forEach((c, i) => c.style.setProperty('--i', i + 1));
    $('attention').replaceChildren(...cards);
  }

  function allClearCard() {
    const { summary } = state;
    return el('article', { class: 'card alert lift reveal' }, [
      el('div', { class: 'all-clear' }, [
        el('div', { class: 'check' }, icon('check')),
        el('div', {}, [
          el('h3', { text: summary.trend ? 'No regressions' : 'Not enough days to compare', style: 'font-size:17px;font-weight:700' }),
          el('p', { class: 'muted', text: summary.trend ? `Error rate and latency held steady for every service in the last ${summary.trend.windowDays} days.` : 'Widen the range to at least 4 days.' }),
        ]),
      ]),
    ]);
  }

  function alertCard(group) {
    const { summary } = state;
    const service = summary.services.find((s) => s.service === group.service);
    const lead = group.alerts[0];
    const days = group.since ? daysBetween(group.since, summary.filters.to) + 1 : null;
    const mini = el('div', { class: 'mini' });
    const card = el('article', { class: `card alert lift reveal ${group.severity}`, 'aria-label': `${group.service} alert` }, [
      el('div', { class: 'alert-head' }, [
        el('div', { class: 'alert-title' }, [
          el('span', { class: 'svc-icon', 'aria-hidden': 'true', text: group.service.slice(0, 2) }),
          el('div', {}, [el('h3', { text: group.service }), el('span', { class: 'muted', text: service?.region ?? '' })]),
        ]),
        badge(group.severity),
      ]),
      group.since ? el('p', { class: 'since' }, [el('strong', { text: `Started ${fmt.longDate(group.since)}` }), ` · ${days} day${days === 1 ? '' : 's'} and counting`]) : null,
      el(
        'div',
        { class: 'facts' },
        group.alerts.map((a) =>
          el('div', { class: 'fact' }, [
            el('div', { class: 'k' }, [el('span', { text: METRICS[a.metric].label }), el('span', { class: 'x', text: fmt.ratio(a.ratio) })]),
            el('div', { class: 'v' }, [el('span', { class: 'from', text: `${METRICS[a.metric].format(a.before)} → ` }), METRICS[a.metric].format(a.after)]),
          ]),
        ),
      ),
      mini,
      summary.filters.service
        ? null
        : el('div', { class: 'alert-actions' }, el('button', { type: 'button', class: 'btn primary', onclick: () => focusService(group.service, lead.metric) }, [`Investigate ${group.service}`, icon('arrow')])),
    ]);
    requestAnimationFrame(() => lineChart(mini, service?.daily ?? [], lead.metric, { compact: true, height: 84, onset: group.since, label: `${group.service} ${METRICS[lead.metric].label} per day` }));
    return card;
  }

  function insightCard(i) {
    return el('article', { class: 'card alert lift reveal info', 'aria-label': `${i.service} cost insight` }, [
      el('div', { class: 'alert-head' }, [
        el('div', { class: 'alert-title' }, [
          el('span', { class: 'svc-icon', 'aria-hidden': 'true', text: i.service.slice(0, 2) }),
          el('div', {}, [el('h3', { text: i.service }), el('span', { class: 'muted', text: 'Cost per request' })]),
        ]),
        badge('info'),
      ]),
      el('div', { class: 'facts' }, [
        el('div', { class: 'fact' }, [
          el('div', { class: 'k' }, [el('span', { text: 'Per 1M requests' }), el('span', { class: 'x', style: 'color:var(--accent-ink)', text: `${i.ratio.toFixed(1)}×` })]),
          el('div', { class: 'v', text: fmt.usd2(i.costPerMillion) }),
        ]),
        el('div', { class: 'fact' }, [el('div', { class: 'k' }, el('span', { text: 'Spend in range' })), el('div', { class: 'v', text: fmt.usd(i.costUsd) })]),
      ]),
      el('p', { class: 'muted', text: `The median service costs ${fmt.usd2(i.fleetMedianCostPerMillion)} per 1M requests. Worth checking whether this one is expensive by design.` }),
      state.summary.filters.service
        ? null
        : el('div', { class: 'alert-actions' }, el('button', { type: 'button', class: 'btn', onclick: () => focusService(i.service, 'costUsd') }, [`View ${i.service}`, icon('arrow')])),
    ]);
  }

  function renderKpis() {
    const { totals, trend, daily } = state.summary;
    const w = trend?.windowDays;
    const tiles = [
      { key: 'errorRate', label: 'Error rate', value: totals.errorRate, ratio: trend?.errorRateRatio, hint: 'of all requests' },
      { key: 'p95Ms', label: 'p95 latency', value: totals.p95Ms, ratio: trend?.p95Ratio, hint: 'weighted by requests' },
      { key: 'costUsd', label: 'Spend', value: totals.costUsd, ratio: trend?.costRatio, hint: `${fmt.usd2(totals.costPerMillion)} per 1M requests`, format: fmt.usd },
      { key: 'requests', label: 'Requests', value: totals.requests, ratio: trend?.requestsRatio, hint: `${totals.days} days` },
    ];
    $('kpis').replaceChildren(
      ...tiles.map((t, i) => {
        const change = changeText(t.ratio, METRICS[t.key].lowerIsBetter);
        const value = el('div', { class: 'value' });
        countUp(value, t.value, t.format ?? METRICS[t.key].format);
        return el('div', { class: 'card kpi lift reveal', style: `--i:${i + 2}` }, [
          el('div', { class: 'kpi-top' }, [
            el('div', { class: 'kpi-icon' }, icon(t.key)),
            w ? el('span', { class: `delta ${change.cls}`, title: `Last ${w} days vs the ${w} before`, text: change.text }) : null,
          ]),
          value,
          el('div', { class: 'label', text: t.label }),
          el('div', { class: 'sub', text: t.hint }),
          sparkline(daily, t.key, { width: 240, height: 56, area: true }),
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
      ? `Shaded: the two ${summary.trend.windowDays}-day windows being compared.${alert?.since ? ' Red marker: when the problem started.' : ''}`
      : 'Hover for daily values.';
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
    $('services').querySelector('thead tr').replaceChildren(
      ...COLUMNS.map((c) => {
        const active = state.sort?.key === c.key;
        const th = el('th', { scope: 'col', class: c.num ? 'num' : null, 'aria-sort': active ? (state.sort.dir === 'asc' ? 'ascending' : 'descending') : null });
        if (!c.sort) {
          th.append(el('span', { class: 'plain', text: c.label }));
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
    const first = col.num ? 'desc' : 'asc';
    if (state.sort?.key !== col.key) state.sort = { key: col.key, dir: first };
    else if (state.sort.dir === first) state.sort = { key: col.key, dir: first === 'asc' ? 'desc' : 'asc' };
    else state.sort = null;
    renderTable();
  }

  function renderTable() {
    renderTableHead();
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
            tabindex: '0',
            style: `--i:${i}`,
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
            el('td', {}, el('div', { class: 'svc-cell' }, [
              el('span', { class: 'avatar', 'aria-hidden': 'true', text: s.service.slice(0, 2) }),
              el('div', {}, [el('span', { class: 'svc-name', text: s.service }), el('span', { class: 'region', text: s.region ?? '' })]),
            ])),
            el('td', {}, badge(s.status)),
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
    $('quality-count').textContent = issues.length ? `${issues.length} fix${issues.length === 1 ? '' : 'es'} applied` : 'Clean';
    $('quality-list').replaceChildren(
      ...(issues.length
        ? [...issues].sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '')).map((i) => {
            const meta = ISSUE[i.type] ?? { label: i.type, icon: 'fix' };
            return el('li', {}, [
              el('span', { class: `q-icon ${meta.icon}` }, icon(meta.icon)),
              el('div', {}, [
                el('div', { class: 'q-top' }, [el('span', { class: 'q-what', text: meta.label }), el('span', { class: 'q-where', text: `${i.service ?? '?'} · ${i.date ?? '?'}` })]),
                el('p', { class: 'q-detail', text: i.detail }),
              ]),
            ]);
          })
        : [el('li', {}, [el('span', { class: 'q-icon gap' }, icon('check')), el('p', { class: 'q-detail', text: 'No data issues in this view.' })])]),
    );
  }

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
    $('theme-label').textContent = theme === 'dark' ? 'Light mode' : 'Dark mode';
    $('theme').setAttribute('aria-label', theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
  }

  function watchSections() {
    const links = [...document.querySelectorAll('.nav-link')];
    const sections = links.map((l) => document.getElementById(l.dataset.section)).filter(Boolean);
    const update = () => {
      const line = window.innerHeight * 0.35;
      const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      const current = atBottom ? sections.at(-1) : sections.filter((sec) => sec.getBoundingClientRect().top <= line).at(-1) ?? sections[0];
      for (const l of links) l.classList.toggle('active', l.dataset.section === current.id);
    };
    window.addEventListener('scroll', update, { passive: true });
    update();
  }

  async function init() {
    setTheme(document.documentElement.dataset.theme);
    $('theme').addEventListener('click', () => {
      setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
      if (state.summary) {
        renderKpis();
        renderChart();
        renderAttention();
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
    for (const b of $('metric').querySelectorAll('button')) {
      b.addEventListener('click', () => {
        state.metric = b.dataset.metric;
        syncControls();
        renderChart();
        syncUrl();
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
          syncControls();
          renderAttention();
          renderChart();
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
