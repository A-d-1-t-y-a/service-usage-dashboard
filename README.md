# Service health – morning dashboard

A small API and one page for an operations lead who has ten minutes each morning
and 30 days of usage data for eight services. It answers three questions in order:

1. **Is anything getting worse?** The "Needs attention" panel finds it for you.
2. **How healthy is the fleet overall?** Four headline numbers: error rate, p95 latency, spend (with cost per 1M requests), requests. Each shows how the last 7 days compare with the 7 days before.
3. **Where exactly?** A table of services sorted worst-first, with a per-day error-rate sparkline. Click a row to focus the whole page on that service.

## Run it

Needs Node.js 20 or newer. No dependencies to install.

```
npm start        # http://localhost:3000  (PORT env var to change)
npm test         # 17 tests, node:test
```

## What's on the page

- **Filters:** service, date range (from/to), and a search box that narrows the services table by name or region. Filters live in the URL, so a view can be bookmarked or shared.
- **Needs attention:** compares the last N days of the selected range with the N days before (N = 7, or half the range if shorter). It flags a service when its error rate rises ≥ 50% (and by at least 0.1 percentage points, so tiny services don't trigger on noise) or its p95 rises ≥ 50%. A rise of 2.5× or more is "worsening fast". On this dataset it flags **search**: error rate 0.84% → 2.70% and p95 336 ms → 1105 ms over the last week.
- **Daily trend chart:** error rate, p95, cost or requests per day for the current filter, with a hover tooltip.
- **Data quality:** what was changed in the data before any number was computed, limited to the current filter.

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
| `GET /api/summary?service=&from=&to=` | totals, 7-day trend, per-service rows, alerts, daily series, relevant data-quality issues |
| `GET /api/usage?service=&from=&to=` | cleaned rows |
| `GET /api/data-quality` | every cleaning decision |

Bad filters (unknown service, malformed date, `from` after `to`) get a `400` with a message, which the page shows.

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
- Unit tests for each cleaning rule, the aggregation maths and the alert rule, plus tests that run against the real dataset and pin the expected outcome (239 clean rows, exactly the issues above, only `search` flagged).
- API tests for filters, validation errors and path traversal.
- Opened the page and clicked through: service focus, date ranges (a range ending 10-14 correctly shows no alerts, since search only degrades after ~10-20), metric switch, tooltip, invalid range error.

## What I'd change with more time

The alert rule is a fixed "last 7 days vs previous 7" threshold. It catches search's slow slide, but it would miss a one-day spike and could fire on a weekly traffic pattern. I'd replace it with a per-service baseline (for example a rolling median and MAD) so each service is judged against its own normal, and show *when* the change started rather than just that it happened.
