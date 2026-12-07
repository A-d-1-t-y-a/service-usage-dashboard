# Service health – morning dashboard

A small API and one page for an operations lead who has ten minutes each morning
and 30 days of usage data for eight services. The page reads top to bottom as a briefing:

1. **What needs me today?** One headline sentence under the title, a "What changed?" line under the main chart with an *Investigate* button, and a gradient card per problem: how bad it is (3.3×), **when it started**, and the before/after numbers.
2. **How is the fleet overall?** Error rate, p95 latency, spend and requests as tabs over a daily bar chart, each with its change from the week before. Side cards show spend by top service, the biggest mover's daily step chart, and requests/errors by weekday.
3. **Where exactly?** The compared weeks are marked on the chart (hatched = before, solid = last 7 days) with the start of the problem flagged, and a sortable, searchable table of all services, worst first.

On this dataset the first thing you read is:

> **1 of 8 services needs attention: search.** p95 latency 336 ms → 1,105 ms (×3.3) and error rate 0.84% → 2.70% (×3.2), started Wed Oct 21.

plus a "worth a look" card: **reports** costs $4,549 per 1M requests, 6.6× the median service.

## Run it

Needs Node.js 20 or newer. No dependencies to install.

```
npm start        # http://localhost:3000  (PORT env var to change)
npm test         # 21 tests, node:test
```

## What's on the page

- **Layout:** a framed app with a top pill nav (Overview, Services, Data quality, Method; the active section follows your scroll) and a card grid: main chart, spend, biggest mover, requests and errors dot matrices, and insight cards. The visual direction follows a payments-analytics dashboard shot on Dribbble (hatched vs solid bars, dark active pills, gradient insight cards); the content and charts are built for this brief.
- **Filters:** service, quick ranges (7D / 14D / 30D), from/to dates, reset. Filters and the chart metric live in the URL, and the link button next to the title copies it, so a view can be shared.
- **Briefing:** compares the last N days of the selected range with the N days before (N = 7, or half the range if shorter). A service is flagged when its error rate rises ≥ 50% (and by at least 0.1 percentage points, so tiny services don't trigger on noise) or its p95 rises ≥ 50%; 2.5× or more is "worsening fast". **Started** is the first day of the latest unbroken run more than 25% above the service's earlier median.
- **Cost callout:** a service whose cost per 1M requests is ≥ 3× the median service gets a "worth a look" card. It's informational, not an alarm.
- **Headline numbers:** error rate and p95 are weighted by requests, so a quiet service can't skew the fleet figure.
- **Daily chart:** error rate, p95, spend or requests, with a per-day tooltip (mouse and touch), the prior and last windows labelled, and the start marker when a flagged service is focused. Days with no data are left as gaps, not zeros.
- **Services table:** worst first by default; click a header to sort, search by service or region, click (or Enter on) a row to focus the whole page on that service.
- **Data quality:** every fix applied to the raw data, limited to the current filter. "How flags are decided" spells out the rules on the page itself.
- **Motion:** cards rise in with a stagger, numbers count up, bars grow in sequence, the step line draws in, dots pop in, spend bars fill, the nav and range pills slide, insight gradients drift slowly, and loading shows shimmer placeholders. All of it is switched off under `prefers-reduced-motion`.
- Light and dark themes (follows the system, toggle top right), responsive down to phone width, keyboard-navigable.

## Rough edges in the data and what I did

| Found | Handling |
|---|---|
| Exact duplicate row (`payments-api`, 2026-10-12) | Dropped the copy. |
| `"Payments-API"` row on 2026-10-19: wrong casing, and `payments-api` already has a different row that day. Its numbers (588K requests, 46 ms p95, $147, ap-south-1) look like `web-gateway`, which is missing that day. | Service names are trimmed and lower-cased. When two *different* rows land on the same service/day, the one that already had the canonical name is kept and the other is excluded and listed. I did **not** relabel it as web-gateway: it's a strong guess, but a guess. |
| `web-gateway` has no row for 2026-10-19 | Reported as a missing day; totals for that day just don't include it. |
| `p95_ms` is `null` twice (media-resize 10-05, auth-api 10-15) | Row kept for requests/errors/cost; latency treated as unknown, not zero. |
| Negative cost (`search`, 2026-10-09, −$130.28) | Cost treated as unknown for that row (it could be a credit or a sign error; neither belongs in daily spend). Cost per 1M requests only divides by requests that have a cost. |

The cleaner also rejects rows with invalid dates, negative or non-numeric counts, or more errors than requests. None of those occur in this file, but the tests cover them.

Error rate and p95 are **request-weighted** across services and days, so a quiet service with a high error rate doesn't distort the fleet number. Averaging p95 values isn't a true fleet p95; with only daily per-service p95s that's the best available, and the label says it's weighted.

## API

| Endpoint | Returns |
|---|---|
| `GET /api/meta` | service list and the date span |
| `GET /api/summary?service=&from=&to=` | totals, 7-day trend, per-service rows, alerts (with start date), cost callouts, daily series, relevant data-quality issues |
| `GET /api/usage?service=&from=&to=` | cleaned rows |
| `GET /api/data-quality` | every cleaning decision |

Bad filters (unknown service, malformed date, `from` after `to`) get a `400` with a message, which the page shows.

To check the API after `npm start`, open these URLs in a browser:

- `http://localhost:3000/api/meta` — eight services and the available date span.
- `http://localhost:3000/api/summary?service=search&from=2026-10-17&to=2026-10-30` — the filtered briefing for search.
- `http://localhost:3000/api/data-quality` — the recorded cleaning decisions and missing days.

## Layout

```
data/service-usage.json   the dataset as downloaded
src/clean.js              validation, normalisation, de-duplication, gap detection
src/metrics.js            aggregation, trend windows, alert rules
src/server.js             node:http API + static files
public/                   the page (vanilla JS, no build step)
test/                     unit tests for cleaning and metrics, API tests against the real file
```

No framework on purpose: it keeps "one command to run it" true with nothing to install, and the whole thing is small enough to read in one sitting.

## How I checked it

- Profiled the raw file first (field types, counts per service, duplicate keys, per-service distributions) to find the rough edges above before writing the cleaner.
- Unit tests for each cleaning rule, the aggregation maths, the alert rule, start-date detection and the cost callout, plus tests that run against the real dataset and pin the expected outcome (239 clean rows, exactly the issues above, only `search` flagged, starting Oct 21, only `reports` called out on cost).
- API tests for filters, validation errors and path traversal.
- Drove the page end to end in a browser: briefing, Investigate, row focus/unfocus, every sort, search and its empty state, presets, a range ending Oct 14 (correctly "all stable", since search only degrades from Oct 21), an inverted range (error banner), metric switch, tooltip, theme toggle, light/dark and a 375 px phone viewport. That pass caught a real bug: a day whose only cost was the negative one showed as $0 instead of unknown. It's fixed and has a test. A second pass after the visual redesign caught the page overflowing to 1017 px on a 390 px phone (the layout grid grew to the table's width instead of letting the table scroll); also fixed. A third pass after the Dribbble-style redesign caught the insight cards' label overlapping the big ratio, and the step chart sizing itself before the row reached its final height; both fixed.

## What I'd change with more time

The "worse" rule is a fixed comparison: last 7 days vs the 7 before, with set thresholds. It finds search's slide, but it would miss a one-day spike, could fire on a weekly traffic pattern, and treats every service the same. I'd judge each service against its own normal instead (a rolling median and MAD per service and metric, weekday-aware once there's more than a month of history) and rank alerts by impact (affected requests or spend), not just by ratio.
