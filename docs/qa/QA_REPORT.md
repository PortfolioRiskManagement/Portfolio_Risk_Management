# FIN/AI QA Report

Test pass on branch `qa/full-app-tests`, November 29, 2026, against `main` at `a860d8d` (after PR #40).

## Summary

| | Before | After |
|---|---|---|
| Back-end tests (pytest) | 199 | **291** |
| Web tests (Vitest) | 172 | **359** |
| Mobile tests (Vitest) | 0 | **72** |
| Browser tests (Playwright) | 0 | **40** |
| Back-end line coverage | 66% | **88%** (95% without the unused example script) |
| Web line coverage | 19% (never measured before) | **63%** |
| SnapTrade service coverage | 11% | **98%** |
| Bugs found and fixed | | **12** |

All tests pass. Lint: 0 errors on web and mobile. The web build, the mobile type check and CI all pass.

## How the app was tested

1. **Unit tests** for every logic module: risk engine, scenario engine, SnapTrade integration, portfolio recommendations, alerts and news matching, formatting, mobile metrics.
2. **Component tests** in a simulated browser: every page renders signed in and signed out, with and without holdings, and with the back end offline. Sign-in, sign-up and password-reset forms are tested, including error messages.
3. **Browser tests** in real Chromium against the running app and live market data: clicking through every page, adding and removing holdings, running a 2008 crisis replay, the AI Advisor, the credit card questionnaire, dark mode, and sign out.
4. **Phone-size tests**: every main page at Pixel 7 size must fit without sideways scrolling, and the menu must open and close.
5. **Accessibility checks**: no page may have a button or link without a name a screen reader can announce.
6. **Mobile app** running on the web: welcome, log in, and the signed-in Home, Portfolio, Holdings and Settings tabs.

Outside services are replaced with fakes in unit tests (Yahoo Finance, Finnhub, SnapTrade, the Bank of Canada exchange rate, Supabase), so they run offline and give the same result every time. Browser tests sign in with a local session and never touch a real Supabase account.

## Bugs found and fixed

| # | Where | Problem | Fix |
|---|---|---|---|
| 1 | `snaptrade_service.py` | One brokerage account in a currency other than CAD or USD made the whole account-value request fail. The code meant to count it as "unknown", but that branch could never run. | Catch the unsupported-currency error, as the portfolio function next to it already does. |
| 2 | Web dashboard | "Tracking 6 holdings across **0 platforms**" for holdings on Wealthsimple, Questrade and Coinbase. It counted the Connections-page toggles instead of the holdings' platforms, and disagreed with the mobile app. | Count the distinct platforms the holdings are on. |
| 3 | Web dashboard | Allocation legend showed the raw word "bond" with a grey bar; cash and commodities had no label either. | Labels and colours for every asset type, matching the mobile app. |
| 4 | Asset details chart (`Sparkline.tsx`) | A stray `<g>` element outside the `<svg>` logged a React error on every render. | Removed it. |
| 5 | AI Advisor, "Risk comfort" | The three buttons sat inside a `<label>`, so screen readers announced "Conservative" as "Risk comfort Balanced Aggressive", and clicking the caption text selected Conservative. | A labelled button group, with `aria-pressed` on the selected option. |
| 6 | Add Stock form | Labels were not linked to their fields, so the fields had no accessible names. | Linked each label with `htmlFor`/`id`. |
| 7 | Assets page on phones | The page was 246 px wider than a phone screen: the filter row never wrapped and the card columns had fixed widths. | Filters wrap; cards stack on small screens. |
| 8 | Assets type filter | Only offered Stock, Crypto and ETF, so bond, commodity and cash holdings could not be filtered. | Options are built from the types the user holds. |
| 9 | Back end CORS | The mobile app running in a browser (Expo web, port 8081) could not load any prices. | Added the Expo web ports to the allowed origins (development only; phones are unaffected). |
| 10 | Add Stock, quantity | Clearing the quantity turned it into "0", so typing 10 gave "010". | Keep the typed text, as the entry price field already did. |
| 11 | Scenario Lab report | The close (X) button had no name for screen readers. | Named it "Close report". |
| 12 | Settings | The three alert on/off switches had no names for screen readers. | Each switch is named after its setting. |

Each fix has a test that failed before it and passes now.

## Known issues (not fixed)

- `ScenarioService._use_proxy_calculation` in `scenario_service.py` is never called (dead code).
- Other forms still have labels that are not linked to their fields: the investor profile, Connections, and the Scenario Lab portfolio editor.
- The LOW/MEDIUM/HIGH badge on each asset card is based on the gain since purchase (over 30% gain shows LOW), which is not a measure of risk.
- `normalize_account_category` only recognises the account names it lists (for example "Checking", "NONREGISTERED"). Worth checking against real SnapTrade account names such as "Chequing".
- 7 lint warnings remain in existing files (`any` types, hook dependencies).
- `npm audit` reports 21 vulnerabilities in web dependencies.
- Signing in with a real Supabase account is not automated; browser tests use a local session.

## Screenshots

Saved by the browser tests in [screenshots/](screenshots/).

- **Desktop** (`screenshots/desktop/`): landing, log in, sign up, password reset, dashboard (light and dark), portfolio, assets, asset details, AI Advisor (all four tabs), Scenario Lab (picker, replay, report, dark), news, alerts, credit card questionnaire and results, connections, settings, empty dashboard, add holding.
- **Phone** (`screenshots/phone/`): landing, log in, sign up, dashboard, portfolio, assets, advisor, Scenario Lab, news, alerts, settings, open menu, and the mobile app's welcome, log in, Home, Portfolio, Holdings and Settings.
