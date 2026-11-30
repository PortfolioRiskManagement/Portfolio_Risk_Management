# Testing Guide

<!-- Purpose: Explain how automated tests are organized, executed, and what outputs to expect. -->

FIN/AI is tested at four levels. Every level runs offline except the browser tests, which use the real Flask back end and live market data.

| Level | Tool | Where | Count |
|---|---|---|---|
| Back end: API routes, risk engine, scenarios, SnapTrade | pytest | `tests/backend/` | 291 |
| Web app: logic, hooks, pages, sign-in | Vitest + React Testing Library | `finai-dashboard/src/**/*.test.ts(x)` | 359 |
| Mobile app: metrics, formatting, server calls | Vitest | `finai-mobile/src/**/*.test.ts` | 72 |
| Browser (end to end), desktop and phone size | Playwright | `finai-dashboard/e2e/` | 40 |

The full QA report, with the bugs these tests found and screenshots of every screen, is in [docs/qa/QA_REPORT.md](../docs/qa/QA_REPORT.md).

## Run the tests

From the repository root, with the virtual environment active (`source venv/bin/activate`):

```bash
pytest tests/backend -v                          # back end
cd finai-dashboard && npm run test:ci            # web unit and component tests
cd finai-dashboard && npm run test:coverage      # same, with a coverage report in finai-dashboard/coverage/
cd finai-mobile && npm test                      # mobile logic tests
python tests/scripts/run_all_tests.py            # back end + web + mobile, logs saved to tests/output/
```

Back-end coverage: `pytest tests/backend --cov=app --cov=scenario_service --cov=snaptrade_service --cov=dataload`

### Browser tests (Playwright)

```bash
cd finai-dashboard
npx playwright install chromium      # first time only
npm run test:e2e                     # starts the web app and back end if they are not running
npx playwright show-report           # open the HTML report
```

- They need `finai-dashboard/.env` with `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (public values).
- Signed-in tests use a **local** session written to the browser's storage, and every request to Supabase is answered locally. No real account is created or used.
- The phone project also tests the Expo mobile app on the web. Start it first with `cd finai-mobile && npx expo start --web --port 8081`; otherwise those two tests are skipped.
- Screenshots of every screen are saved to `docs/qa/screenshots/desktop/` and `docs/qa/screenshots/phone/`.
- A test fails if the page throws an error or logs an unexpected console error.

## What each suite covers

**Back end** (`tests/backend/`)
- `test_api.py`, `test_edge_cases.py`: every route, valid and invalid input, CORS, search classification, quote and history handling.
- `test_analytics.py`, `test_analyzer_robustness.py`: the risk engine on synthetic prices (volatility, drawdown, Sharpe, concentration, PCA clustering).
- `test_routes_and_scenarios.py`: price history route, SnapTrade route errors and limits, scenario downloads, cash, proxies and timelines.
- `test_snaptrade_service.py`: brokerage integration with a fake SnapTrade client and a fake exchange-rate feed.

**Web** (`finai-dashboard/src/`)
- Services: alerts and news matching, holding alerts and notifications, portfolio recommendations, credit cards, scenario fallbacks, API client.
- Hooks: holdings store, SnapTrade data, live quotes, price history, investor profile, theme, connections.
- Pages: every route renders signed in and signed out (`app/routes.test.tsx`); sign-in, sign-up and password reset (`AuthPage.test.tsx`).

**Mobile** (`finai-mobile/src/lib/`): portfolio metrics and insights, money and date formatting, server calls with timeouts, SnapTrade parsing, account grouping. React Native itself is replaced by a small stand-in (`src/test/react-native.ts`) because it only runs on a device.

**Browser** (`finai-dashboard/e2e/`): unnamed-button checks on every page, landing and sign-in pages, every signed-in page through the sidebar, adding, merging and removing holdings, asset search and filters, AI Advisor, a full Scenario Lab replay, the credit card questionnaire, alert settings, dark mode, sign out, phone-size layout of every page, and the mobile app.

## CI

`.github/workflows/ci.yml` runs on every push and pull request to `main`:
- **Back end:** pytest
- **Web:** lint, build, Vitest, coverage
- **Mobile:** lint, type check, Vitest

The browser tests are run locally because they need live market data.
