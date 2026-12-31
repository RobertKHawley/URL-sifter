# URL Sifter

URL Sifter is an early open-source release under the [MIT License](LICENSE), created by [RobertKHawley](https://github.com/RobertKHawley). It is not yet listed in browser extension stores; build it from source or download a packaged build from [Releases](https://github.com/RobertKHawley/URL-sifter/releases).

A cross-browser Manifest V3 extension for screening arbitrary web pages with [TypeSafe Jev](https://typesafe.ai). Import or paste a CSV, TSV, or JSON dataset, filter rows without leaving the page, then visit the remaining URLs in order. Page checks judge extracted text, and your own named expressions decide when a page matches. The run can pause for review or continue automatically.

| Area | What it does |
| --- | --- |
| Row pre-screen | Local number, text, and category rules run without an API call; optional Jev Noul questions add calibrated probabilities with per-filter thresholds. Filters can be flipped, bypassed, reordered, and combined with expressions. URL validation and dataset-level deduplication run first. The stage is skipped entirely when no filters or expressions are configured. |
| Expressions | Multiple named boolean expressions per stage with strict float, integer, and boolean types. Use brackets, `AND`/`OR`/`NOT`, float and integer arithmetic, comparisons, `PASS(ref)`, `COUNT()`, `COUNT_TOTAL()`, `SUM()`, `INT_SUM()`, and `INT_TO_FLOAT()`. Every expression must return a boolean and is an additional condition. |
| Page targets | Optional natural-language targets such as “product overview” or “shipping details”. Selector discovery supports manual-only, manual-first, automatic-only, and automatic-first (default) modes. The chosen selection is cached for that page structure. When boxes overlap, Tab / Shift+Tab cycles the boxes under the cursor. |
| Page checks | Yes/no questions on a target or the full page, with optional yes/no flipping or threshold bypass. Questions sharing the same page text and context are bundled; different contexts are judged in parallel. |
| Context library | Reusable reference text stored in Settings. A filter or check can use no context, typed context for that question, or multiple saved contexts. |
| Review controls | Pause on a match or continue automatically. A matched page can be skipped manually when it passes the expressions but is not what you wanted. Any result row can be retried independently, and interrupted rows can be skipped to continue the queue. |
| Site interruptions | Detects robot checks, captchas, rate limits, and access blocks, then pauses so the limit can pass or you can complete the check before the page and extraction are retried. Interrupted rows can be retried or skipped, and manual selection includes a Site interrupted action when automatic detection misses a block. |
| Link cache | Remembers whether each normalized URL was filtered, matched, or skipped. Choose per run whether to reuse cached outcomes or screen every link again. |
| Presets | Save the full screening configuration — URL column, dedupe, filters, expressions, targets, checks, context library, caches, and run behavior — and load it later. |
| Results | Every filter and page check adds probability and verdict columns to the original data, plus expression, cache, and full extracted-text columns. Download or copy the table as TSV, CSV, or JSON. |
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

1. **Data**: choose a local CSV, TSV, tab-separated text, or JSON file, or paste CSV/TSV data. The first row must be the header. Delimiters are detected automatically, JSON can be an array of objects, an array of arrays, or an object with `columns` and `rows`, then choose the URL column and decide whether to deduplicate normalized URLs. With deduplication on, later rows with the same URL are removed from the preview and queue, and turning it off restores them from the original source. Imported data is stored internally as canonical TSV so saved workspaces stay stable. Drag a column edge to widen it past an ellipsis, or a row's bottom edge to change its height; the preview, pre-screen results, queue, and results tables are adjustable. Data is held in IndexedDB in the extension origin.
2. **Settings**: add your TypeSafe API key. It is encrypted with AES-GCM; the non-extractable key is stored in IndexedDB and the ciphertext in `chrome.storage.local`. Use **Test connection** to verify the endpoint and model. The same dialog holds run behavior, page-target selection mode, the reusable **context library**, and cache controls. Add context entries by typing or pasting text, or upload a `.txt`/`.md` file.
3. **Pre-screen**: add row filters. Each filter targets a column (or, for text, the whole row). Choose **Jev question** for a yes/no question with calibrated probabilities, or a local **Numeric comparison**, **Text match**, or **Category values** rule. Numeric rules support less/greater/equals/between; text rules support exact, contains, starts-with, ends-with, and negative variants with optional case sensitivity; category rules list the unique values already present in the column and can show or hide selected values. Local rules make no TypeSafe request and still feed a pass score to expressions. Jev filter defaults are pass at ≥ 70% and fail at ≤ 30%; between the thresholds is *uncertain*. The run policy controls whether uncertain rows pass. Use **Flip yes/no** to swap the pass/fail labels and treat the opposite answer as Yes. The green boundary always means pass and the red boundary always means fail. Result badges keep the pass/fail colour and show the answer that produced it, so an inverted pass is labelled No. Use **Use thresholds** to turn a Jev filter's gating off while keeping its probability and `PASS()` verdict available to expressions. Each Jev filter also has a **Context** selector: no context, context typed for that question, or one or more saved contexts. Only the typed mode shows a text box. Reorder filters with the arrow buttons, or duplicate one to create a variant. Changing any pre-screen setting clears previous pre-screen and page results so they cannot be mistaken for results from the new criteria. If no filters or expressions are configured, pre-screening is skipped, rows without a URL are excluded, and other rows go straight to page checks.
4. **Pre-screen expressions**: optionally add named row-level expressions. Every filter with thresholds enabled must pass, and every expression must also pass. Each expression must be non-empty and return a boolean. Use the clickable Boolean, Float, and Integer palettes; bracket colours show the inferred result type of each group. Reorder or duplicate expressions as needed.
5. **Page checks**: optionally add page targets and descriptions. Choose a **Page target selection** mode in Settings:
   - **Automatic first, then manual** (default) asks Jev to choose a region and only opens the manual picker when Jev is unsure.
   - **Automatic only** never opens the manual picker.
   - **Manual first, then automatic** asks you to pick first and falls back to Jev if you skip.
   - **Manual only** never asks Jev for a selector.

   In manual mode the runner tab comes forward, hover highlights the most specific box under the cursor, selected boxes stay highlighted, and the selection is cached for that layout. If a larger box covers the one you want, press **Tab** / **Shift+Tab** to cycle the overlapping boxes, then click. The selection panel can be dragged out of the way. **Site interrupted** pauses the run in the site-interruption state without saving a selector, so you can retry or skip the page. **Mark as error** records the listing as an error without saving a selector. If you skip manual selection, the fallback depends on the mode: Jev may still try, or the full page text is used. Add checks, bind each to a target or the full page, set thresholds, and choose a context. Checks sharing the same page text and context are bundled; different contexts run in parallel. Checks use the same **Flip yes/no**, **Use thresholds**, reorder, and duplicate controls as row filters. Add at least one check. Add named page expressions with the same additional-condition behaviour.
6. **Run behavior**: open **Settings** to choose the delay, settle time, text cap, uncertain policy, whether to pause on a match, page-target selection mode, and whether to reuse cached link outcomes.
7. **Screen**: start the run. The caret on **Start screening** / **Start new screening** opens **Choose rows to screen…**, where you can enter 1-based row numbers or ranges such as `1-20, 35` and choose whether to include rows excluded by pre-screen. A background runner tab visits queued URLs with a delay. A match pauses the run and brings the tab forward, unless automatic continuation is enabled. Review a match and either continue or use **Skip match and continue**. If a robot check, captcha, rate limit, or access block is detected, the run pauses with the runner tab open. Resolve the interruption, then use **Retry page**; navigation and text extraction run again, or use **Skip page and continue** to mark the row skipped manually and move on. A manually triggered interruption appears as **Site interrupted (manual)**.
8. **Results**: choose TSV, CSV, or JSON and download or copy the augmented table. Each check contributes `<label> (p)` and `<label> (verdict)` columns. Named expressions contribute their own value and pass columns; the queue and results tables also show an **Expressions** column with each page expression's label and outcome. Each target includes its full extracted text in a `<target> (text)` column, and full-page extraction appears in `__page_text`. Cached status, target selector/source/character metadata, and notes are included. Use the retry button on any row, or **Retry visit and evaluation** in its details, to revisit and re-evaluate that URL without starting a new run. **Mark as error** invalidates a listing and removes its cached selector and link outcome so a bad result is not reused.

### How a page is processed

1. Navigate to the URL in a dedicated tab, wait for load, and wait for the configured settle time.
2. Check the page for common robot, captcha, rate-limit, and access-block signals. If one is found, pause the run, bring the runner tab forward, and retry navigation plus extraction after you resolve it.
3. Ask Jev whether the full page text claims there was an error. At 90% probability or higher, mark the row as an error and continue to the next queued URL without selector discovery or configured page checks. Lower or uncertain answers continue normally.
4. Build a bounded list of visible text regions with headings, snippets, character counts, paragraph counts, and generated CSS selectors. A structural fingerprint identifies the page template.
5. Check the selector cache by host, page-structure fingerprint, and target description. Cache hits reuse the saved selection and skip selector discovery.
6. On a cache miss, resolve the selector according to the configured mode:
   - **Manual only**: open the manual picker.
   - **Manual first, then automatic**: open the manual picker, then ask Jev for targets you skipped.
   - **Automatic only**: ask Jev to choose among the code-generated candidate regions.
   - **Automatic first, then manual**: ask Jev first, commit a confident answer, and open the manual picker for targets Jev is unsure about.

   In the picker, hover highlights the deepest text box at the cursor. If boxes overlap or a larger box covers the target, Tab / Shift+Tab cycles through every box at that point. **Site interrupted** closes the picker without caching a selector and pauses the run in the site-interruption state so the page can be retried or skipped. **Mark as error** closes the picker without caching a selector and records the page as an error.
7. If no usable selection is made, fall back to full page text for that target. If no target is configured, extract all visible page text.
8. Group checks by page text and effective context. Bundle checks with identical text and context into one Jev request, and send different groups in parallel.
9. Require every page check with thresholds enabled to pass, then evaluate all page expressions. If every condition passes, mark the row `matched` and either pause or continue. Otherwise mark it `skipped` and continue after the delay.

The extension never asks an LLM to invent a selector. Code generates candidate selectors; manual modes ask the user to choose boxes, and automatic modes only choose among regions that actually exist. Every mode caches the result per page structure.

## Expression language

Expressions combine Jev scores and thresholded verdicts into a boolean condition. Jev still makes each judgment; an expression only combines those judgments. Each stage can have several named expressions, and all must pass. Every expression must be non-empty and return a boolean; there is no score threshold field.

### Types

Types are strict: booleans, floats, and integers never mix implicitly.

- **Float:** score refs `f1` / `c1` (values 0–1), decimal literals such as `1.0`, `+ - * /`, comparisons `<` and `>` only, `SUM(...)`, and `INT_TO_FLOAT(integerExpr)`.
- **Integer:** integer literals such as `1`, `+ -` only (no `*` or `/`), comparisons `< > <= >= = !=`, `COUNT(...)`, `COUNT_TOTAL(...)`, and `INT_SUM(...)`.
- **Boolean:** `TRUE`, `FALSE`, `PASS(ref)`, `ANY(...)`, `ALL(...)`, comparisons, `NOT`, `AND`, `OR`, `=`, and `!=`.

Float equality and inclusive float comparisons are not available. Write `NOT (f1 < 0.7)` for “greater than or equal to 0.7” and `NOT (f1 > 0.3)` for “less than or equal to 0.3”. There is no `IS`, no `==`, and no unary plus. Unary minus works on float and integer expressions.

### Precedence

Highest to lowest, left-to-right within each level:

1. Brackets `( )`, function calls, refs, literals, `TRUE` / `FALSE`
2. Unary `-`
3. `*`, `/` — float only
4. `+`, `-`
5. Comparisons and equality: float `< >`, integer `< > <= >= = !=`, boolean `= !=`
6. Unary `NOT`
7. `AND`
8. `OR`

Comparisons chain left-to-right: `0 < f1 < 1.0` parses as `(0 < f1) < 1.0` and fails type checking. `NOT f1 > 0.7` means `NOT (f1 > 0.7)`. Division by zero is an evaluation error.

### References and functions

| Syntax | Meaning |
| --- | --- |
| `f1`, `c1` | Float score (0–1) for a filter or page check. |
| `PASS(f1)` | Boolean threshold verdict for that check. Returns `true` when the check's thresholds are switched off. |
| `ANY(...)` | True if any boolean argument is true. Zero arguments: any threshold-enabled check passed. |
| `ALL(...)` | True if all boolean arguments are true. Zero arguments: all threshold-enabled checks passed. |
| `COUNT(...)` | Number of true boolean arguments. Zero arguments: number of threshold-enabled checks that passed. |
| `COUNT_TOTAL(...)` | Number of boolean arguments, true or false. Zero arguments: number of threshold-enabled checks. |
| `SUM(...)` | Sum of float arguments. Zero arguments: sum of scores for threshold-enabled checks. |
| `INT_SUM(...)` | Sum of one or more integer arguments. No zero-argument form. |
| `INT_TO_FLOAT(x)` | Convert an integer expression to a float. |

Unknown refs, wrong argument counts, wrong argument types, and non-boolean results are validation errors. Stage validation blocks running while any expression is invalid.

### Examples

```text
PASS(f1) AND PASS(f2)
(PASS(f1) OR PASS(f2)) AND NOT PASS(f3)
NOT (f1 < 0.8)
(f1 > 0.7) AND (f2 < 0.4)
f1 + f2 > 1.0
COUNT() >= 2
COUNT_TOTAL() = 3
SUM() > 1.5
INT_TO_FLOAT(COUNT()) / INT_TO_FLOAT(COUNT_TOTAL()) > 0.5
```

Each stage starts with no expressions, so the individual filter or check thresholds decide the result. Every expression is an additional condition: every filter or check in that stage with thresholds enabled must also pass, so an expression cannot override a failed item. Individual thresholds still control each yes/no verdict and the values counted by zero-argument `COUNT()` and `COUNT_TOTAL()`.

When thresholds are off, the check still runs and its probability remains available through its score reference. It is excluded from zero-argument `COUNT()`, `COUNT_TOTAL()`, `ANY()`, `ALL()`, and `SUM()`, while `PASS(ref)` returns `true` and its threshold inputs stay visible but disabled. Explicit score references and `SUM(ref)` still use its score. Result views omit the threshold-off indicator, but the export keeps the verdict as `Off` and includes the probability.

The expression editor provides clickable Boolean, Float, and Integer palettes and colour-coded brackets showing the inferred type of each group and function call.

## Link cache

Every normalized URL with a final outcome is cached locally:

- `filtered` when it fails the pre-screen checks or expressions;
- `matched` when it passes the page checks and expressions;
- `skipped` when page checks fail or you skip a match manually.

Choose **Screen the link again** to ignore the cache and run all current criteria, or **Reuse cached outcomes** to skip previously screened links. The policy lives under **Settings → Run behavior**. Reused matches are recorded without opening the page and without pausing. Cached filtered links stay filtered. The cache is stored and cleared in Settings. Errors are not cached, so a failed visit can be retried later.

## Presets

Open **Presets** from the sidebar or header. A preset stores the configuration for every screening stage, but not the dataset or its results. Loading a preset applies its filters, expressions, targets, checks, URL-column choice, dedupe setting, cache policy, and run-behavior values. Existing results are kept but marked stale because the configuration changed. Connection settings (base URL and model) are intentionally kept from the current workspace.

Use **Export current configuration** to download a portable JSON file, or **Export** on a saved preset. **Import configuration** applies an exported file, or paste configuration JSON into the import box and choose **Apply pasted configuration**; a fenced JSON block copied from a chat UI is accepted. **Clear state** in the header, or **Clear current state** on the Data step, removes the dataset, filters, targets, checks, contexts, and results while keeping saved presets and the API key. The configuration contains no dataset, results, API key, base URL, or model. URL and filter columns are stored by name: importing onto another dataset re-binds every matching name automatically, and any missing URL or filter column is flagged for selection again. Replacing the dataset keeps row filters and matches their columns by name in the same way.

### Configure with an AI assistant

Open **Presets → Configure with an AI assistant** (also linked from the Pre-screen and Page checks steps), describe what you want in the text field, then choose **Copy edit prompt (current state)** or **Copy new prompt (empty state)**. The edit prompt includes the current configuration; the new prompt starts from an empty configuration so it does not carry over existing filters or checks. Both prompts include:

- The full portable configuration schema and a complete example.
- Your current configuration, so the chatbot can edit it or create a new one.
- Field rules, expression syntax, threshold ranges, and portability guidance.
- A space for your description of the desired result.
- Explicit output instructions: return one complete JSON configuration in a single fenced code block that can be copied with the chat UI's copy button.

Paste the returned JSON into **Presets → Or paste configuration JSON → Apply pasted configuration**, or save it as a file and import it. Use the new prompt for a fresh configuration and the edit prompt for changes to the current one.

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

With that setup, the default automatic-first mode lets Jev resolve the first page’s layout. The out-of-stock check then skips it. The second page uses the cached selection from the same template, passes the stock check, and pauses the run. You can skip it manually or continue. Continuing reaches the studio monitor, which has a different page structure, so Jev resolves the new layout automatically. If Jev were unsure, the runner would ask you to select the target boxes. The desk-lamp row is filtered out by the category filter, and the duplicate URL is removed.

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

It exercises encrypted key save, dataset-level URL deduplication, resizable table columns and rows, Jev pre-screen, local numeric and category filters without TypeSafe calls, selector resolution and cache hits, a match pause, manual skip, automatic continuation, cached-link reuse without TypeSafe calls, preset persistence, AI prompt variants, current-state clearing, export, and workspace restore after reload. It does not use a real TypeSafe key.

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
  shared/           Types, CSV/TSV/JSON dataset parser, decision logic, expression parser/evaluator, URL helpers, question builders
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
- Thresholds and expressions come from the user. The code applies them; Jev only supplies calibrated probabilities.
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
- Expressions operate on effective check scores. They do not run Jev themselves; each question still needs its own check.
- The run visits URLs sequentially and does not bypass paywalls, authentication, rate limits, or robots policies.
- If the extension tab is closed, the run stops. On reopening, it restores paused; the current row is retried.
- Desktop browsers are the supported target. Firefox for Android compatibility is untested.

## License

URL Sifter is released under the [MIT License](LICENSE). Copyright (c) 2026 RobertKHawley.

Bundled third-party components remain under their own licenses; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

URL Sifter is an independent project and is not affiliated with or endorsed by TypeSafe AI. TypeSafe, Jev, and related names are the property of their respective owners.

## Credits and contributing

Created by [RobertKHawley](https://github.com/RobertKHawley). Source code, issues, and release notes live at [github.com/RobertKHawley/URL-sifter](https://github.com/RobertKHawley/URL-sifter).

Contributions are accepted under the MIT License. See [CONTRIBUTING.md](CONTRIBUTING.md).
