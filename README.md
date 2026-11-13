# URL Sifter

A cross-browser Manifest V3 extension for screening arbitrary web pages with [TypeSafe Jev](https://typesafe.ai). Paste a TSV, filter rows without leaving the page, then visit the remaining URLs in order. Page checks judge extracted text, and your own pass rules decide when a page matches. The run can pause for review or continue automatically.

| Area | What it does |
| --- | --- |
| Row pre-screen | One Jev Noul per row filter, per-filter yes/no thresholds, optional yes/no flipping or threshold bypass, URL validation, and deduplication. |
| Pass rules | Combine answers with brackets, `AND`/`OR`/`NOT`, arithmetic, comparisons, `COUNT()`, `SUM()`, and a score threshold. Rules apply separately to pre-screen and page checks. |
| Page targets | Optional natural-language targets such as “product overview” or “shipping details”. Jev chooses among code-generated DOM text regions; the extension caches the resulting CSS selector. |
| Page checks | Yes/no questions on a target or the full page, with optional yes/no flipping or threshold bypass. Questions sharing a target are bundled in one request; different target contexts are judged in parallel. |
| Review controls | Pause on a match or continue automatically. A matched page can be skipped manually when it passes the rule but is not what you wanted. |
| Link cache | Remembers whether each normalized URL was filtered, matched, or skipped. Choose per run whether to reuse cached outcomes or screen every link again. |
| Presets | Save the full screening configuration — URL column, dedupe, filters, rules, targets, checks, and run behavior — and load it later. |
| Results | Every filter and page check adds probability and verdict columns to the original data, plus pass-rule and cache metadata. Export TSV or JSON, or copy TSV. |
| Privacy | Encrypted API key at rest, local results, no telemetry. Requests go only to the configured TypeSafe endpoint. |

## Requirements

- Node.js 22+ and npm.
- Chrome/Edge 116+ or Firefox 140+ on desktop. The UI is not specifically tuned for Firefox for Android.
- A TypeSafe API key from the [TypeSafe console](https://console.typesafe.ai).
- Permission to access the pages you screen. Keep the navigation delay polite, and respect the sites you visit.

## Build

```bash
npm install
npm run build
```

This produces:

- `dist/chrome` — load it via `chrome://extensions` → Developer mode → Load unpacked.
- `dist/firefox` — load it via `about:debugging#/runtime/this-firefox` → Load Temporary Add-on → select `dist/firefox/manifest.json`.

Use `npm run build:chrome` or `npm run build:firefox` to build one target. The toolbar button opens the full-tab workspace. The app reopens the same tab if it is already open.

## Use

1. **Data**: paste TSV with a header row, choose the URL column, and decide whether to deduplicate normalized URLs. Data is held in IndexedDB in the extension origin.
2. **Settings**: add your TypeSafe API key. It is encrypted with AES-GCM; the non-extractable key is stored in IndexedDB and the ciphertext in `chrome.storage.local`. Use **Test connection** to verify the endpoint and model.
3. **Pre-screen**: add row filters. Each filter targets a column (or the whole row) and asks one yes/no question. Defaults are pass at ≥ 70% and fail at ≤ 30%; between the thresholds is *uncertain*. The run policy controls whether uncertain rows pass. Use **Flip yes/no** to swap the pass/fail labels and treat the opposite answer as Yes. The green boundary always means pass and the red boundary always means fail. Result badges keep the pass/fail colour and show the answer that produced it, so an inverted pass is labelled No. Use **Use thresholds** to turn a filter's gating off while keeping its probability available to the pass rule. Add at least one filter, or run validation only.
4. **Row pass rule**: optionally add a rule for each row. Every filter with thresholds enabled must pass, and the rule must also pass when present. Leave the expression blank to use the individual filters alone.
5. **Page checks**: optionally add page targets and descriptions. Add checks, bind each to a target or the full page, and set thresholds. Checks use the same **Flip yes/no** and **Use thresholds** controls as row filters. Add at least one check. Optionally define a page pass rule with the same additional-condition behaviour.
6. **Run behavior**: choose the delay, settle time, text cap, uncertain policy, whether to pause on a match, and whether to reuse cached link outcomes.
7. **Screen**: start the run. A background runner tab visits queued URLs with a delay. A match pauses the run and brings the tab forward, unless automatic continuation is enabled. Review a match and either continue or use **Skip match and continue**.
8. **Results**: download or copy the augmented TSV. Each check contributes `<label> (p)` and `<label> (verdict)` columns. Pass rules, cached status, target selector/source/character metadata, and notes are included. JSON export includes the structured results.

### How a page is processed

1. Navigate to the URL in a dedicated tab, wait for load, and wait for the configured settle time.
2. Build a bounded list of visible text regions with headings, snippets, character counts, paragraph counts, and generated CSS selectors. A structural fingerprint identifies the page template.
3. For each target, check the selector cache by host, fingerprint, and target description. Cache hits skip the selector AI call.
4. On a cache miss, ask Jev:
   - a Choice question over the candidate regions, and
   - a companion Noul question asking whether any candidate contains the target.
   The top few candidate selectors are extracted and validated; the first non-empty one is cached.
5. If no target is configured, extract all visible page text. If a target cannot be resolved, fall back to full page text and mark the extraction as a fallback.
6. Bundle all questions for each target context into one Jev request. Send requests for different contexts in parallel.
7. Require every page check with thresholds enabled to pass, then evaluate the page pass rule. If both conditions pass, mark the row `matched` and either pause or continue. Otherwise mark it `skipped` and continue after the delay.

The extension never asks an LLM to invent a selector. Code produces the candidate selectors; Jev only chooses among regions that actually exist.

## Pass rule language

Pass rules are code-side arithmetic over Jev scores and thresholded check outcomes. Jev still makes each judgment; the rule only combines those judgments.

| Syntax | Meaning |
| --- | --- |
| `f1`, `c1` | The effective score (0–1) of a filter or page check. The reference chips show which is which. |
| `AND`, `*` | Multiply scores. |
| `OR`, `+` | Add scores. |
| `NOT x`, `1 - x` | Invert a score. |
| `( … )` | Group expressions. |
| `<`, `>`, `<=`, `>=`, `=`, `!=` | Compare scores and produce a boolean. |
| `COUNT()` | Number of enabled stage checks that passed their own yes/no thresholds. |
| `COUNT(f1, f2)` | Number of the named checks that passed. |
| `SUM()` | Sum of all enabled stage scores. |
| `SUM(f1, f2)` | Sum of the named scores. |

A boolean result passes when true. A numeric result passes when it is at least the rule's **score threshold**. The threshold may be greater than 1, which is useful for totals and counts. With the supported operations, scores remain non-negative: references are probabilities, addition and multiplication keep values non-negative, and `NOT` subtracts a probability from 1.

Examples:

```text
f1 AND f2
(f1 AND f2) OR f3
NOT (f1 > 0.8)
f1 > 0.7 AND f2 < 0.4
COUNT() >= 2
SUM() > 1.5
SUM(f1, f2) > 1.2
```

`AND` and `OR` combine comparisons naturally, e.g. `f1 > 0.7 AND f2 > 0.7`. For the product of two scores, write `f1 * f2`.

Leave the expression blank for the simple default: every filter or check with thresholds enabled must pass. A non-blank expression is an additional condition: every filter or check in that stage with thresholds enabled must also pass, so an expression cannot override a failed item. Individual thresholds still control each yes/no verdict and the values counted by `COUNT()`.

When thresholds are off, the check still runs and its probability remains available through its reference. It is excluded from the blank-expression default and from no-argument `COUNT()` and `SUM()`. Explicit score references and `SUM(ref)` still use it; `COUNT(ref)` treats it as not passing because it has no threshold verdict.

## Link cache

Every normalized URL with a final outcome is cached locally:

- `filtered` when it fails the pre-screen pass rule;
- `matched` when it passes the page pass rule;
- `skipped` when page checks fail or you skip a match manually.

Choose **Screen the link again** to ignore the cache and run all current criteria, or **Reuse cached outcomes** to skip previously screened links. Reused matches are recorded without opening the page and without pausing. Cached filtered links stay filtered. The cache can be cleared from the pre-screen step or Settings. Errors are not cached, so a failed visit can be retried later.

## Presets

Open **Presets** from the sidebar or header. A preset stores the configuration for every screening stage, but not the dataset or its results. Loading a preset applies its filters, pass rules, targets, checks, URL-column choice, dedupe setting, cache policy, and run-behavior values. Existing results are kept but marked stale because the configuration changed. Connection settings (base URL and model) are intentionally kept from the current workspace.

## Demo

The repository includes fictional product pages with two templates and a TSV. This exercises cache hits, a novel structure, a skip, a match, a manual skip, automatic continuation, and cache reuse without touching a real website.

```bash
# terminal 1: serve the repo root
python3 -m http.server 8000

# terminal 2: build the extension, then load it in the browser
npm run build
```

Paste the contents of [`demo/items.tsv`](demo/items.tsv). The URLs point at `http://localhost:8000/demo/site/...`.

Suggested configuration:

- URL column: `URL`.
- Row filter on `Category`: “Is this an audio product?” with defaults.
- Page target: `Product overview`, description “the main product overview, including description and stock status”.
- Page check: `In stock`, target `Product overview`, question “Is this item in stock?”, defaults.

With that setup, the first page is out of stock and is skipped. The second page uses the cached selector from the same template, passes the stock check, and pauses the run. You can skip it manually or continue. Continuing reaches the studio monitor, which has a different page structure, so Jev resolves a new selector before the stock check fails. The desk-lamp row is filtered out by the category filter, and the duplicate URL is removed.

The demo pages are static and fictional. They do not sell anything.

## Scripts

```bash
npm run typecheck   # TypeScript, no emit
npm test            # Vitest unit tests
npm run icons       # regenerate PNG icons
npm run build       # typecheck + both browser bundles
npm run build:chrome
npm run build:firefox
```

Optional end-to-end smoke test (Chromium, Playwright, a local mock Jev server, and the demo pages):

```bash
npx playwright install chromium
npm run test:e2e
# headless Linux: xvfb-run -a npm run test:e2e
```

It exercises encrypted key save, pre-screen, selector resolution and cache hits, a match pause, manual skip, automatic continuation, cached-link reuse without TypeSafe calls, preset persistence, export, and workspace restore after reload. It does not use a real TypeSafe key.

The TypeSafe agent skill used while building this project is installed at `.agents/skills/typesafe-ai` and recorded in `skills-lock.json`.

## Architecture

```
src/
  app/              React workspace, Zustand stores, controllers, storage, UI
    engine/         Pre-screen, page runner, content-tab bridge, selector resolver
    model/          Signatures, validation, queue/status, exports
    storage/        IndexedDB workspace + CryptoKey + link cache + presets, encrypted API key, selector cache
  api/              TypeSafe HTTP client (retries, aborts, typed answers)
  content/          Content script: page preparation, candidate regions, extraction
  shared/           Types, TSV parser, decision logic, pass-rule parser/evaluator, URL helpers, question builders
  background/       Opens the workspace from the toolbar/install
demo/               Local fictional product pages and sample TSV
manifests/          Chrome and Firefox MV3 manifests
scripts/            Vite/esbuild build, icon generation, and end-to-end test
```

The run orchestrator lives in the extension page, not the MV3 service worker, so long waits and sequential visits are not interrupted by service-worker idle shutdown. The service worker only handles opening the workspace. If the extension page is closed, the saved run is restored as paused and can be continued.

## TypeSafe integration notes

- Endpoint: `POST {baseUrl}/v1/systemone`, default `https://api.typesafe.ai`.
- Model default: `jev-latest` (currently points at Jev 1.14).
- Retries: `429`, `529`, and transient 5xx responses, with `Retry-After` support. Auth errors are surfaced as errors, never as “no”.
- Thresholds and pass rules come from the user. The code applies them; Jev only supplies calibrated probabilities.
- Questions with the same state and target context are bundled. Separate target contexts are requested in parallel.
- The activity log contains the exact request and response payloads for recent calls, capped and kept in memory only. Use it to audit and tune questions.
- The run’s input token usage is reported in the activity log, and each response’s model is recorded in logs.

TypeSafe’s data handling applies to the content sent for judgments. See the [TypeSafe docs](https://docs.typesafe.ai/) for current model limits, pricing, and policies.

## Security and privacy

- The API key is encrypted with AES-GCM-256. The non-extractable `CryptoKey` lives in IndexedDB; the IV and ciphertext live in `chrome.storage.local`. The plaintext key is only held in memory while requests are made.
- The extension never injects page text into the page or exposes the key to content scripts.
- Page requests use the extension’s host permissions. The runner extracts visible text in an isolated content script.
- Workspace data, link outcomes, presets, and the selector cache stay in the browser profile. There is no telemetry or remote logging.
- Export files are created locally. The debug log is not persisted.
- Removing the API key deletes both the ciphertext and the CryptoKey.
- The Firefox manifest declares `authenticationInfo`, `browsingActivity`, and `websiteContent` as required data collection categories to match what is transmitted to TypeSafe. See the Firefox install disclosure for details.

Limitations: changing browser extension storage can make a ciphertext undecryptable; re-enter the key if Settings reports that. The encryption protects storage at rest, not a compromised extension runtime.

## Known limitations

- Pages that require login, block extensions, are PDFs/browser pages, or render content only inside shadow DOM/iframes may not be extractable. Those rows are recorded as page errors and skipped; API/configuration errors pause the run.
- The runner waits for a normal page load plus a settle time. Very slow client-side rendering may need a larger settle time.
- Selector caching assumes the same structural fingerprint means the same template. A changed template may cause one extra Jev resolution; a stale selector that still matches can occasionally extract the wrong region. The extraction preview and selector columns make this auditable.
- Cached outcomes are keyed by normalized URL only. If the content behind a URL changes, choose “Screen the link again”.
- Pass rules operate on effective check scores. They do not run Jev themselves; each question still needs its own check.
- The run visits URLs sequentially and does not bypass paywalls, authentication, rate limits, or robots policies.
- If the extension tab is closed, the run stops. On reopening, it restores paused; the current row is retried.
- Desktop browsers are the supported target. Firefox for Android compatibility is untested.
