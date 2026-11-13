# Job Listing Sifter

A cross-browser Manifest V3 extension for screening job listings with [TypeSafe Jev](https://typesafe.ai). Paste a TSV, filter rows with yes/no questions and probability thresholds, then visit the remaining listing URLs in order. The run stops automatically on the first page that passes every page-level check, so you can review it before continuing.

| Area | What it does |
| --- | --- |
| Row pre-screen | One Jev Noul per filter, with configurable yes/no thresholds. Local URL validation and deduplication. |
| Page targets | Optional natural-language targets such as “job description” or “salary”. Jev chooses among DOM text regions; the extension caches the resulting CSS selector. |
| Page checks | Yes/no questions on target text or the full page. All checks for a target are bundled into one Jev request. |
| Controls | Delay between pages, settle time, pause, stop, retry, and “continue screening” after a match. |
| Results | Each pre-filter and page check adds probability and verdict columns to the original data. Export TSV or JSON, or copy TSV. |
| Privacy | Encrypted API key at rest, local results, no telemetry. Requests go only to the configured TypeSafe endpoint. |

## Requirements

- Node.js 22+ and npm.
- Chrome/Edge 116+ or Firefox 140+ on desktop. The UI is not specifically tuned for Firefox for Android.
- A TypeSafe API key from the [TypeSafe console](https://console.typesafe.ai).
- Permission to access the pages you screen. This is intended for personal research and data you are allowed to visit; keep the navigation delay polite.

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

1. **Data**: paste TSV with a header row, choose the URL column, and decide whether to deduplicate. The data is held in IndexedDB in the extension origin.
2. **Settings**: add your TypeSafe API key. It is encrypted with AES-GCM; the non-extractable key is stored in IndexedDB and the ciphertext in `chrome.storage.local`. Use **Test connection** to verify the endpoint and model.
3. **Pre-screen**: add row filters. Each filter targets a column (or the whole row) and asks one yes/no question. Defaults are pass at ≥ 70% and fail at ≤ 30%; between the thresholds is *uncertain*. The run policy controls whether uncertain rows pass. The pre-screen also validates URLs and deduplicates.
4. **Page checks**: optionally add page targets and their descriptions. Then add checks, bind each to a target or the full page, and set thresholds. Add at least one check.
5. **Screen**: start the run. A background runner tab visits queued URLs with a delay. If a page passes every check, the run pauses and brings that tab forward. Review it, then click **Continue screening**.
6. **Results**: download or copy the augmented TSV. Each check contributes `<label> (p)` and `<label> (verdict)` columns. Target selector/source/character-count metadata is added as well. JSON export includes the full structured results.

### How a page is processed

1. Navigate to the URL in a dedicated tab, wait for load, and wait for the configured settle time.
2. Build a bounded list of visible text regions with headings, snippets, character counts, paragraph counts, and generated CSS selectors. A structural fingerprint identifies the page template.
3. For each target, check the selector cache by host, fingerprint, and target description. Cache hits skip the selector AI call.
4. On a cache miss, ask Jev:
   - a Choice question over the candidate regions, and
   - a companion Noul question asking whether any candidate contains the target.
   The top few candidate selectors are extracted and validated; the first non-empty one is cached.
5. If no target is configured, extract all visible page text. If a target cannot be resolved, fall back to full page text and mark the extraction as a fallback.
6. Run all checks for a target in one Jev request. Checks bound to different targets use separate requests.
7. If every check passes, mark the row `matched` and pause. Otherwise mark it `skipped` and continue after the delay.

The extension never asks an LLM to invent a selector. Code produces the candidate selectors; Jev only chooses among regions that actually exist.

## Demo

The repository includes fictional job pages with two templates and a TSV. This lets you exercise cache hits, a novel structure, a skip, a match, and deduplication without touching a real job board.

```bash
# terminal 1: serve the repo root
python3 -m http.server 8000

# terminal 2: build the extension, then load it in the browser
npm run build
```

Paste the contents of [`demo/jobs.tsv`](demo/jobs.tsv). The URLs point at `http://localhost:8000/demo/site/...`.

Suggested configuration:

- URL column: `URL`.
- Row filter on `Title`: “Is this a software engineering role?” with defaults.
- Page target: `Job description`, description “the main job description, including responsibilities, requirements, and work location”.
- Page check: `Fully remote`, target `Job description`, question “Is this role fully remote or location-independent?”, defaults.

With that setup, the first page is on-site and is skipped. The second page uses the cached selector from the same template, passes the remote check, and pauses the run. Continuing reaches the hybrid page, which has a different page structure, so Jev resolves a new selector before the check fails. The product-designer row is filtered out by the title filter, and the duplicate URL is removed.

The demo pages are static and fictional. They do not submit applications.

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

It exercises the full workspace: encrypted key save, pre-screen, selector resolution and cache hits, a match pause, continuing the queue, export, and workspace restore after reload. It does not use a real TypeSafe key.

The TypeSafe agent skill used while building this project is installed at `.agents/skills/typesafe-ai` and recorded in `skills-lock.json`.

## Architecture

```
src/
  app/              React workspace, Zustand stores, controllers, storage, UI
    engine/         Pre-screen, page runner, content-tab bridge, selector resolver
    model/          Signatures, validation, queue/status, exports
    storage/        IndexedDB workspace + CryptoKey, encrypted API key, selector cache
  api/              TypeSafe HTTP client (retries, aborts, typed answers)
  content/          Content script: page preparation, candidate regions, extraction
  shared/           Types, TSV parser, thresholds, URL helpers, question builders
  background/       Opens the workspace from the toolbar/install
demo/               Local fictional job pages and sample TSV
manifests/          Chrome and Firefox MV3 manifests
scripts/            Vite/esbuild build and icon generation
```

The run orchestrator lives in the extension page, not the MV3 service worker, so long waits and sequential visits are not interrupted by service-worker idle shutdown. The service worker only handles opening the workspace. If the extension page is closed, the saved run is restored as paused and can be continued.

## TypeSafe integration notes

- Endpoint: `POST {baseUrl}/v1/systemone`, default `https://api.typesafe.ai`.
- Model default: `jev-latest` (currently points at Jev 1.14).
- Retries: `429`, `529`, and transient 5xx responses, with `Retry-After` support. Auth errors are surfaced as errors, never as “no”.
- Thresholds come from the user. The code applies them; Jev only supplies calibrated probabilities.
- The activity log contains the exact request and response payloads for recent calls, capped and kept in memory only. Use it to audit and tune questions.
- The run’s input token usage is reported in the activity log, and each response’s model is recorded in logs.

TypeSafe’s data handling applies to the content sent for judgments. See the [TypeSafe docs](https://docs.typesafe.ai/) for current model limits, pricing, and policies.

## Security and privacy

- The API key is encrypted with AES-GCM-256. The non-extractable `CryptoKey` lives in IndexedDB; the IV and ciphertext live in `chrome.storage.local`. The plaintext key is only held in memory while a request is made.
- The extension never injects page text into the page or exposes the key to content scripts.
- Page requests use the extension’s host permissions. The runner extracts visible text in an isolated content script.
- Workspace data and selector cache stay in the browser profile. There is no telemetry or remote logging.
- Export files are created locally. The debug log is not persisted.
- Removing the API key deletes both the ciphertext and the CryptoKey.
- The Firefox manifest declares `authenticationInfo`, `browsingActivity`, and `websiteContent` as required data collection categories to match what is transmitted to TypeSafe. See the Firefox install disclosure for details.

Limitations: changing browser extension storage can make a ciphertext undecryptable; re-enter the key if Settings reports that. The encryption protects storage at rest, not a compromised extension runtime.

## Known limitations

- Pages that require login, block extensions, are PDFs/browser pages, or render content only inside shadow DOM/iframes may not be extractable. Those rows are recorded as page errors and skipped; API/configuration errors pause the run.
- The runner waits for a normal page load plus a settle time. Very slow client-side rendering may need a larger settle time.
- Selector caching assumes the same structural fingerprint means the same template. A changed template may cause one extra Jev resolution; a stale selector that still matches can occasionally extract the wrong region. The extraction preview and selector columns make this auditable.
- The run visits URLs sequentially and does not bypass paywalls, authentication, rate limits, or robots policies.
- If the extension tab is closed, the run stops. On reopening, it restores paused; the current row is retried.
- The extension does not submit applications. It only extracts and judges text.
- Desktop browsers are the supported target. Firefox for Android compatibility is untested.
