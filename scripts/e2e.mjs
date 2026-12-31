import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join, normalize, resolve } from "node:path";
import { chromium } from "playwright";

const projectRoot = resolve(import.meta.dirname, "..");
const chromeDir = join(projectRoot, "dist/chrome");
const demo = await readFile(join(projectRoot, "demo/items.tsv"), "utf8");

const mockRequests = [];
let interruptHits = 0;

const CHALLENGE_HTML = `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8" /><title>Just a moment...</title></head>
  <body>
    <main>
      <h1>Verify you are human</h1>
      <p>Complete the check below to continue to the requested page.</p>
      <div id="challenge-form"></div>
    </main>
  </body>
</html>`;

const apiServer = createServer(async (request, response) => {
  setCors(response);
  if (request.method === "OPTIONS") {
    response.writeHead(204);
    response.end();
    return;
  }

  if (request.method === "GET" && request.url === "/v1/models") {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        models: [
          { name: "jev-latest", description: "Mock Jev for the end-to-end test", release_date: "2026-01-01" },
        ],
      }),
    );
    return;
  }

  if (request.method === "POST" && request.url === "/v1/systemone") {
    const body = JSON.parse(await readBody(request));
    mockRequests.push(body);
    const answers = buildMockAnswers(body);
    await delay(30);
    response.writeHead(200, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        model: "mock-jev-1.0",
        answers,
        usage: { input_tokens: 100, output_tokens: 10 },
      }),
    );
    return;
  }

  response.writeHead(404, { "content-type": "application/json" });
  response.end(JSON.stringify({ detail: "not found" }));
});

const staticServer = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, "http://localhost:8000");
    if (url.pathname === "/favicon.ico") {
      response.writeHead(204);
      response.end();
      return;
    }
    if (
      url.pathname === "/demo/site/interrupt.html" &&
      (interruptHits++ === 0 || url.searchParams.has("challenge"))
    ) {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(CHALLENGE_HTML);
      return;
    }
    const relative = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    const filePath = normalize(join(projectRoot, relative));
    if (!filePath.startsWith(projectRoot)) {
      response.writeHead(403);
      response.end("forbidden");
      return;
    }
    const content = await readFile(filePath);
    const type =
      extname(filePath) === ".html"
        ? "text/html; charset=utf-8"
        : extname(filePath) === ".css"
          ? "text/css; charset=utf-8"
          : "application/octet-stream";
    response.writeHead(200, { "content-type": type });
    response.end(content);
  } catch {
    response.writeHead(404);
    response.end("not found");
  }
});

await listen(apiServer, 8787);
await listen(staticServer, 8000);

const userDataDir = await mkdtemp(join(tmpdir(), "jls-e2e-"));
const pageErrors = [];
const consoleErrors = [];
let browserContext;

try {
  browserContext = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    viewport: { width: 1440, height: 1000 },
    args: [
      `--disable-extensions-except=${chromeDir}`,
      `--load-extension=${chromeDir}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--no-sandbox",
    ],
  });

  const extensionId = await findExtensionId(browserContext);
  let appPage = browserContext.pages().find((page) => page.url().includes("/app.html"));
  if (!appPage) {
    appPage = await browserContext.newPage();
    await appPage.goto(`chrome-extension://${extensionId}/app.html`);
  }

  browserContext.on("page", (page) => {
    page.on("pageerror", (error) => pageErrors.push(`${page.url()}: ${error.message}`));
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(`${page.url()}: ${message.text()}`);
    });
  });

  appPage.on("pageerror", (error) => pageErrors.push(`${appPage.url()}: ${error.message}`));
  appPage.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(`${appPage.url()}: ${message.text()}`);
  });

  await appPage.getByRole("heading", { name: "Data", exact: true }).waitFor({ timeout: 15_000 });
  await appPage.waitForTimeout(300);

  // Configure the local TypeSafe-compatible mock and save an encrypted key.
  await appPage.getByRole("button", { name: "Settings" }).first().click();
  const settings = appPage.getByRole("dialog", { name: "Settings" });
  await settings.locator('.field:has-text("Base URL") input').fill("http://localhost:8787");
  await settings.locator('.field:has-text("Model") input').fill("jev-latest");
  await settings.locator('input[type="password"]').fill("test-api-key");
  await settings.getByRole("button", { name: "Save encrypted key" }).click();
  await settings.getByText("API key saved").waitFor({ timeout: 10_000 });
  await settings.getByRole("button", { name: "Test connection" }).click();
  await settings.getByText(/Connected\./).waitFor({ timeout: 10_000 });

  // Reusable context entries live in Settings and are selected per question.
  await settings.getByLabel("Context name").fill("Stock policy");
  await settings
    .getByLabel("Context text")
    .fill("Treat an item as available only when the page clearly says it can ship now.");
  await settings.getByRole("button", { name: "Add context" }).click();
  await settings.getByText("Added to the context library.").waitFor({ timeout: 10_000 });
  await settings.getByLabel("Close").click();

  // Parse the demo TSV and choose its URL column.
  await appPage.locator(".textarea--data").fill(demo);
  await appPage.getByRole("button", { name: "Parse data" }).click();
  await appPage.locator('.field:has-text("URL column") select').selectOption({ label: "URL" });
  await appPage
    .getByText(/1 duplicate row removed from the table and queue/)
    .waitFor({ timeout: 10_000 });

  // Preview columns and rows can be resized from their edges.
  const previewHeader = appPage.locator(".data-table--preview th").nth(1);
  const previewHeaderBefore = await previewHeader.boundingBox();
  const columnHandle = await previewHeader.locator(".col-resize-handle").boundingBox();
  assert.ok(previewHeaderBefore && columnHandle);
  await appPage.mouse.move(
    columnHandle.x + columnHandle.width / 2,
    columnHandle.y + columnHandle.height / 2,
  );
  await appPage.mouse.down();
  await appPage.mouse.move(columnHandle.x + 80, columnHandle.y + 10, { steps: 6 });
  await appPage.mouse.up();
  const previewHeaderAfter = await previewHeader.boundingBox();
  assert.ok(
    previewHeaderAfter && previewHeaderAfter.width > previewHeaderBefore.width + 40,
    "dragging a column edge must widen that column",
  );

  const previewRow = appPage.locator(".data-table--preview tbody tr").first();
  const previewRowBefore = await previewRow.boundingBox();
  const rowHandle = await previewRow.locator(".row-resize-handle").boundingBox();
  assert.ok(previewRowBefore && rowHandle);
  await appPage.mouse.move(
    rowHandle.x + rowHandle.width / 2,
    rowHandle.y + rowHandle.height / 2,
  );
  await appPage.mouse.down();
  await appPage.mouse.move(rowHandle.x + 20, rowHandle.y + 50, { steps: 6 });
  await appPage.mouse.up();
  const previewRowAfter = await previewRow.boundingBox();
  assert.ok(
    previewRowAfter && previewRowAfter.height > previewRowBefore.height + 20,
    "dragging a row edge must increase that row's height",
  );

  await appPage.getByRole("button", { name: /Continue to pre-screen/ }).click();

  // Add a row filter and run the pre-screen.
  await appPage.getByRole("button", { name: "Add filter" }).click();
  const filterCard = appPage.locator(".condition-card").first();
  await filterCard.locator(".input--title").fill("Audio product");
  await filterCard.locator("select").first().selectOption({ label: "Category" });
  await filterCard
    .locator("textarea")
    .first()
    .fill("Is this an audio product?");

  // Flipping a filter swaps the threshold labels and colours, not the values.
  const filterThresholds = filterCard.locator(".mini-field");
  await filterThresholds.nth(0).locator("input").fill("0.8");
  await filterCard.getByRole("button", { name: /Flip yes\/no/ }).click();
  await expectThreshold(filterThresholds, "No at ≥", "0.8", "Yes at ≤", "0.3");
  await filterCard.getByRole("button", { name: /Flip yes\/no/ }).click();
  await expectThreshold(filterThresholds, "Yes at ≥", "0.8", "No at ≤", "0.3");
  await filterThresholds.nth(0).locator("input").fill("0.7");

  const filterThresholdsToggle = filterCard.getByLabel("Use thresholds");
  await filterThresholdsToggle.uncheck();
  assert.match(await filterCard.innerText(), /Thresholds are off/);
  await filterThresholdsToggle.check();

  // Named expressions start empty and must return a boolean.
  const prefilterExpressions = appPage.locator(".expression-list");
  await prefilterExpressions.getByText("No expressions.").waitFor();
  await prefilterExpressions.getByRole("button", { name: "Add expression" }).click();
  const prefilterExpression = appPage.locator(".expression-card").first();
  await prefilterExpression.getByLabel("Expression 1 name").fill("Always pass gate");
  await prefilterExpression
    .getByLabel("Expression 1 logic")
    .fill("f1 > 0.01");
  assert.equal(
    await prefilterExpression.locator(".logic-threshold").count(),
    0,
    "expressions no longer have a score threshold",
  );
  assert.equal(
    await prefilterExpression.getByRole("button", { name: "COUNT_TOTAL()" }).count(),
    1,
    "the expression palette exposes all functions",
  );

  // The expression always passes, but it is an additional condition: the individual
  // Audio product filter must still pass. The Lighting row must remain filtered out.

  await appPage.getByRole("button", { name: "Run pre-screen" }).click();
  await appPage.getByText("Pre-screen complete.").waitFor({ timeout: 30_000 });
  assert.equal(await appPage.locator('.stat-card:has-text("Passed") strong').textContent(), "3");
  await appPage.getByRole("button", { name: /Continue to page checks/ }).click();

  // Add a target and a check, then start the page run.
  await appPage.getByRole("button", { name: "Add target" }).click();
  const targetCard = appPage.locator(".rule-card").first();
  await targetCard.locator(".input--title").fill("Product overview");
  await targetCard
    .locator("textarea")
    .first()
    .fill("The main product overview, including description and stock status.");

  await appPage.getByRole("button", { name: "Add check" }).click();
  const checkCard = appPage.locator(".condition-card").last();
  await checkCard.locator(".input--title").fill("In stock");
  await checkCard.locator("select").first().selectOption({ label: "Product overview" });
  await checkCard
    .locator("textarea")
    .first()
    .fill("Is this item in stock?");
  await checkCard.locator("select").nth(1).selectOption("saved");
  await checkCard.getByLabel(/Stock policy/).check();

  // Page checks use the same inversion control as row filters.
  const checkThresholds = checkCard.locator(".mini-field");
  await checkCard.getByRole("button", { name: /Flip yes\/no/ }).click();
  await expectThreshold(checkThresholds, "No at ≥", "0.7", "Yes at ≤", "0.3");
  await checkCard.getByRole("button", { name: /Flip yes\/no/ }).click();
  await expectThreshold(checkThresholds, "Yes at ≥", "0.7", "No at ≤", "0.3");

  const checkThresholdsToggle = checkCard.getByLabel("Use thresholds");
  await checkThresholdsToggle.uncheck();
  assert.match(await checkCard.innerText(), /Thresholds are off/);
  await checkThresholdsToggle.check();

  // The expression always passes, but it is an additional condition: the individual
  // In stock check must still pass. The first match must therefore be the in-stock item.
  await appPage.getByRole("button", { name: "Add expression" }).click();
  const pageExpression = appPage.locator(".expression-card").last();
  await pageExpression.getByLabel("Expression 1 name").fill("Always pass page gate");
  await pageExpression.getByLabel("Expression 1 logic").fill("c1 > 0.01");

  // Save the whole screening configuration as a preset.
  await appPage.getByRole("button", { name: "Presets" }).first().click();
  const presets = appPage.getByRole("dialog", { name: "Screening presets" });
  await presets.locator('.field:has-text("Configuration name") input').fill("Demo product screen");
  await presets.getByRole("button", { name: "Save preset" }).click();
  await presets.getByText('Saved preset “Demo product screen”.').waitFor({ timeout: 10_000 });

  // Export the configuration as a portable file. It must not contain the dataset.
  const configDownloadPromise = appPage.waitForEvent("download");
  await presets.getByRole("button", { name: /Export current configuration/ }).click();
  const configDownload = await configDownloadPromise;
  const configPath = await configDownload.path();
  assert.ok(configPath);
  const exportedConfig = await readFile(configPath, "utf8");
  assert.match(exportedConfig, /"kind": "configuration"/);
  assert.match(exportedConfig, /"urlColumnName": "URL"/);
  assert.match(exportedConfig, /"columnName": "Category"/);
  assert.match(exportedConfig, /"Stock policy"/);
  assert.match(exportedConfig, /"contextMode": "saved"/);
  assert.doesNotMatch(exportedConfig, /"sourceText"|"rows"/);
  await presets.getByLabel("Close").click();

  // Importing the same file re-applies the check configuration.
  await checkCard.locator(".input--title").fill("In stock edited");
  await appPage.getByRole("button", { name: "Presets" }).first().click();
  const importPresets = appPage.getByRole("dialog", { name: "Screening presets" });
  acceptNextDialog(appPage);
  await importPresets.locator('input[type="file"]').setInputFiles(configPath);
  await importPresets
    .getByText(/Its URL and filter columns matched this dataset/)
    .waitFor({ timeout: 10_000 });
  await importPresets.getByLabel("Close").click();
  assert.equal(await checkCard.locator(".input--title").inputValue(), "In stock");
  assert.equal(await checkCard.locator("select").nth(1).inputValue(), "saved");
  assert.equal(await checkCard.getByLabel(/Stock policy/).isChecked(), true);

  // Pasting a fenced configuration from a chat UI applies it too.
  await checkCard.locator(".input--title").fill("In stock pasted");
  await appPage.getByRole("button", { name: "Presets" }).first().click();
  const pastePresets = appPage.getByRole("dialog", { name: "Screening presets" });
  await pastePresets
    .getByLabel("Or paste configuration JSON")
    .fill(`\`\`\`json\n${exportedConfig}\n\`\`\``);
  acceptNextDialog(appPage);
  await pastePresets.getByRole("button", { name: "Apply pasted configuration" }).click();
  await pastePresets
    .getByText(/Its URL and filter columns matched this dataset/)
    .waitFor({ timeout: 10_000 });
  await pastePresets.getByLabel("Close").click();
  assert.equal(await checkCard.locator(".input--title").inputValue(), "In stock");

  // Loading the local preset restores the saved check configuration too.
  await checkCard.locator(".input--title").fill("In stock edited");
  await appPage.getByRole("button", { name: "Presets" }).first().click();
  const loadPresets = appPage.getByRole("dialog", { name: "Screening presets" });
  acceptNextDialog(appPage);
  await loadPresets.getByRole("button", { name: "Load", exact: true }).click();
  await loadPresets.getByText(/Loaded “Demo product screen”/).waitFor({ timeout: 10_000 });
  await loadPresets.getByLabel("Close").click();
  assert.equal(await checkCard.locator(".input--title").inputValue(), "In stock");

  // The start-button caret opens the row selection dialog.
  await appPage.getByRole("button", { name: "Screening row options" }).click();
  await appPage.getByRole("menuitem", { name: /Choose rows to screen/ }).click();
  const rowDialog = appPage.getByRole("dialog", { name: "Choose rows to screen" });
  await rowDialog.getByLabel("Rows to screen").fill("1");
  await rowDialog.getByText(/1 row selected\. 1 row will be queued\./).waitFor();
  await rowDialog.getByLabel(/Include rows excluded by pre-screen/).waitFor();
  await rowDialog.getByLabel("Rows to screen").fill("nope");
  await rowDialog.getByText(/is not a row number or range/).waitFor();
  await rowDialog.getByRole("button", { name: "Cancel" }).click();

  // First run: handle the manual box selections for each new page layout.
  const selectionWatcher = watchManualSelections(browserContext);
  await appPage.getByRole("button", { name: /^Start screening$/ }).click();
  await appPage.getByText("Match found", { exact: true }).first().waitFor({ timeout: 60_000 });
  await appPage.getByText("Drift Speaker — Northline Audio").first().waitFor();
  await appPage.getByText("Extraction details and full text").click();
  await appPage.getByText(/weekday leave the warehouse/).first().waitFor();
  await appPage.screenshot({
    path: join(tmpdir(), "url-sifter-e2e-match.png"),
    fullPage: true,
  });

  await appPage.getByRole("button", { name: /Skip match and continue/ }).click();
  await appPage.getByText(/3 of 3 queued rows processed/).waitFor({ timeout: 30_000 });
  await selectionWatcher.stop();

  // Second run: continue automatically on a match. Run behavior lives in Settings.
  await appPage.getByRole("button", { name: "Configure another run" }).click();
  await appPage.getByRole("button", { name: "Settings" }).first().click();
  const runSettings = appPage.getByRole("dialog", { name: "Settings" });
  await runSettings
    .locator('.field:has-text("When a page matches") select')
    .selectOption("continue");
  await runSettings.getByLabel("Close").click();
  acceptNextDialog(appPage);
  await appPage.getByRole("button", { name: /^Start new screening$/ }).click();
  await appPage.getByText(/3 of 3 queued rows processed/).waitFor({ timeout: 60_000 });

  // Page expressions are labelled next to the check outcomes in the results table.
  await appPage.getByRole("button", { name: "View results" }).first().click();
  await appPage.getByRole("table").last().waitFor();
  const evaluatedResultsText = await appPage.locator(".results-table").innerText();
  assert.match(evaluatedResultsText, /Always pass page gate/);
  await appPage.locator(".step-link").nth(3).click();

  // Third run: reuse cached link outcomes. This must make no TypeSafe calls.
  await appPage.getByRole("button", { name: "Configure another run" }).click();
  await appPage.getByRole("button", { name: "Settings" }).first().click();
  const cacheSettings = appPage.getByRole("dialog", { name: "Settings" });
  await cacheSettings
    .locator('.field:has-text("Previously screened links") select')
    .selectOption("reuse");
  await cacheSettings.getByLabel("Close").click();
  await appPage.locator(".step-link").filter({ hasText: "Pre-screen" }).click();
  // Changing the cache policy clears prior results, so no confirmation is shown.
  await appPage.getByRole("button", { name: /Run pre-screen/ }).click();
  await appPage.getByText("Pre-screen complete.").waitFor({ timeout: 30_000 });
  assert.equal(await appPage.locator('.stat-card:has-text("Passed") strong').textContent(), "3");

  const callsBeforeCachedRun = mockRequests.length;
  await appPage.getByRole("button", { name: /Continue to page checks/ }).click();
  await appPage.getByRole("button", { name: /^Start screening$/ }).click();
  await appPage.getByText(/3 of 3 queued rows processed/).waitFor({ timeout: 60_000 });
  assert.equal(
    mockRequests.length,
    callsBeforeCachedRun,
    "reusing cached links must not make filter, selector, or page-check requests",
  );

  await appPage.locator(".step-link").filter({ hasText: "Results" }).click();
  await appPage.getByRole("table").last().waitFor();
  const resultsText = await appPage.locator(".results-table").innerText();
  assert.match(resultsText, /Matched/);
  assert.match(resultsText, /Skipped/);
  assert.match(resultsText, /Filtered out/);
  assert.match(resultsText, /Expressions/i);
  assert.doesNotMatch(resultsText, /Duplicate URL/);
  assert.equal(
    await appPage.locator(".results-table tbody tr.result-row").count(),
    4,
    "duplicate dataset rows must be removed rather than screened",
  );
  assert.equal(
    await appPage.locator(".results-table tbody tr.result-row").filter({ hasText: "Skipped" }).count(),
    2,
    "the page expression must not override the two pages that failed the In stock check",
  );
  await appPage.screenshot({
    path: join(tmpdir(), "url-sifter-e2e-results.png"),
    fullPage: true,
  });

  const downloadPromise = appPage.waitForEvent("download");
  await appPage.getByRole("button", { name: /Download TSV/ }).click();
  const download = await downloadPromise;
  const downloadPath = await download.path();
  assert.ok(downloadPath);
  const exported = await readFile(downloadPath, "utf8");
  assert.match(exported, /Page: In stock \(p\)/);
  assert.match(exported, /Drift Speaker/);
  assert.match(exported, /__cache_status/);
  assert.match(exported, /matched/);
  assert.match(exported, /Target: Product overview \(text\)/);

  // A single row can be visited and evaluated again without starting a new run.
  const callsBeforeRetry = mockRequests.length;
  await appPage.getByLabel("Retry visit and evaluation for row 2").click();
  await appPage.locator(".step-link").nth(3).click();
  await appPage.getByText(/Retried row 2: matched\./).first().waitFor({ timeout: 45_000 });
  assert.ok(
    mockRequests.length > callsBeforeRetry,
    "the retried row must make a fresh page-check request",
  );
  await appPage.waitForTimeout(600);
  await appPage.locator(".step-link").filter({ hasText: "Results" }).click();
  await appPage.locator(".results-table").waitFor({ timeout: 15_000 });
  await appPage.waitForTimeout(700);

  // The workspace, presets, and encrypted key survive a reload.
  await appPage.reload();
  await appPage.getByRole("heading", { name: "Results", exact: true }).waitFor({ timeout: 15_000 });
  await appPage.locator(".results-table").waitFor({ timeout: 15_000 });
  assert.match(await appPage.locator(".results-table").innerText(), /Matched/);

  // Marking a listing as an error invalidates it and removes cached outcomes.
  acceptNextDialog(appPage);
  await appPage.getByLabel("Mark row 2 as an error").click();
  await appPage
    .locator(".results-table tbody tr.result-row")
    .nth(1)
    .getByText("Error", { exact: true })
    .waitFor({ timeout: 10_000 });

  await appPage.getByText("API key saved").waitFor({ timeout: 10_000 });
  await appPage.getByRole("button", { name: "Presets" }).first().click();
  const reloadedPresets = appPage.getByRole("dialog", { name: "Screening presets" });
  await reloadedPresets.getByText("Demo product screen").waitFor({ timeout: 10_000 });
  await reloadedPresets.getByLabel("Close").click();

  // CSV paste and CSV file import both work from the data step.
  await appPage.locator(".step-link").filter({ hasText: "Data" }).click();
  acceptNextDialog(appPage);
  await appPage.getByRole("button", { name: "Replace data" }).click();
  await appPage
    .locator(".textarea--data")
    .fill("Name,Category,URL\nPasted Job,Operations,https://example.com/pasted");
  await appPage.getByRole("button", { name: "Parse data" }).click();
  await appPage.getByText("Pasted Job").first().waitFor({ timeout: 10_000 });
  assert.equal(await appPage.locator('.stat-card:has-text("Rows") strong').textContent(), "1");

  acceptNextDialog(appPage);
  await appPage.getByRole("button", { name: "Replace data" }).click();
  assert.equal(
    await appPage.getByRole("button", { name: "Select dataset file" }).count(),
    1,
    "the dataset file picker has one visible button",
  );
  await appPage.locator('input[type="file"]').setInputFiles({
    name: "imported.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "Name,Category,URL\nImported Job,Engineering,https://example.com/imported\n",
    ),
  });
  await appPage.getByText("Imported Job").first().waitFor({ timeout: 10_000 });
  assert.equal(await appPage.locator('.stat-card:has-text("Rows") strong').textContent(), "1");

  const filterCalls = mockRequests.filter((body) =>
    Object.keys(body.questions ?? {}).some((key) => key.startsWith("filter_")),
  ).length;
  const selectorCalls = mockRequests.filter((body) =>
    Object.keys(body.questions ?? {}).some((key) => key.endsWith("_choice")),
  ).length;
  const checkCalls = mockRequests.filter((body) =>
    Object.keys(body.questions ?? {}).some((key) => key.startsWith("check_")),
  ).length;

  assert.equal(filterCalls, 4, "one filter request for each unique valid URL");
  assert.equal(
    selectorCalls,
    2,
    "automatic-first resolves the two page layouts with Jev without a manual prompt",
  );
  assert.equal(checkCalls, 7, "three checks in each full run plus one row retry");

  // A robot-check page pauses the run, then Retry page reloads it and extracts again.
  acceptNextDialog(appPage);
  await appPage.getByRole("button", { name: "Replace data" }).click();
  await appPage
    .locator(".textarea--data")
    .fill(
      "Name\tCategory\tURL\nChallenge Product\tAudio\thttp://localhost:8000/demo/site/interrupt.html",
    );
  await appPage.getByRole("button", { name: "Parse data" }).click();
  await appPage.getByText("Challenge Product").first().waitFor({ timeout: 10_000 });
  await appPage
    .locator('.field:has-text("URL column") select')
    .selectOption({ label: "URL" });
  await appPage.getByRole("button", { name: /Continue to pre-screen/ }).click();
  await appPage.getByRole("button", { name: /Run pre-screen/ }).click();
  await appPage.getByText("Pre-screen complete.").waitFor({ timeout: 30_000 });
  await appPage.getByRole("button", { name: /Continue to page checks/ }).click();
  await appPage.getByRole("button", { name: /^Start screening$/ }).click();
  await appPage.getByText("Site interruption detected").waitFor({ timeout: 60_000 });
  await appPage.getByText(/The site requested a robot or human check/).first().waitFor();
  await appPage.getByRole("button", { name: "Retry page" }).first().click();
  await appPage.getByText(/1 of 1 queued rows processed/).waitFor({ timeout: 60_000 });
  await appPage.getByText(/Paused row 1/).first().waitFor({ timeout: 10_000 });

  // A site-interrupted row can be skipped and the queue continues.
  await appPage.locator(".step-link").filter({ hasText: "Data" }).click();
  acceptNextDialog(appPage);
  await appPage.getByRole("button", { name: "Replace data" }).click();
  await appPage
    .locator(".textarea--data")
    .fill(
      "Name\tCategory\tURL\nSkipped Challenge\tAudio\thttp://localhost:8000/demo/site/interrupt.html?challenge=1",
    );
  await appPage.getByRole("button", { name: "Parse data" }).click();
  await appPage.getByText("Skipped Challenge").first().waitFor({ timeout: 10_000 });
  await appPage
    .locator('.field:has-text("URL column") select')
    .selectOption({ label: "URL" });
  await appPage.getByRole("button", { name: /Continue to pre-screen/ }).click();
  await appPage.getByRole("button", { name: /Run pre-screen/ }).click();
  await appPage.getByText("Pre-screen complete.").waitFor({ timeout: 30_000 });
  await appPage.getByRole("button", { name: /Continue to page checks/ }).click();
  await appPage.getByRole("button", { name: /^Start screening$/ }).click();
  await appPage.getByText("Site interruption detected").waitFor({ timeout: 60_000 });
  await appPage.getByRole("button", { name: "Skip page and continue" }).first().click();
  await appPage.getByText(/1 of 1 queued rows processed/).waitFor({ timeout: 60_000 });
  await appPage
    .getByText(/Row 1 was skipped manually after a site interruption/)
    .first()
    .waitFor({ timeout: 10_000 });
  await appPage.getByRole("button", { name: "View results" }).first().click();
  await appPage.getByRole("table").last().waitFor();
  assert.match(await appPage.locator(".results-table").innerText(), /Skipped/);

  // A manual selection marked as an error must not write a selector cache entry.
  await appPage.getByRole("button", { name: "Settings" }).first().click();
  const manualSettings = appPage.getByRole("dialog", { name: "Settings" });
  await manualSettings
    .locator('.field:has-text("Page target selection") select')
    .selectOption("manual");
  assert.equal(
    await manualSettings
      .locator('.field:has-text("Page target selection") select')
      .inputValue(),
    "manual",
  );
  acceptNextDialog(appPage);
  await manualSettings.getByRole("button", { name: "Clear cache" }).click();
  await manualSettings.getByText(/0 cached selections/).waitFor({ timeout: 10_000 });
  await manualSettings
    .locator('.field:has-text("Previously screened links") select')
    .selectOption("again");
  await manualSettings.getByLabel("Close").click();

  await appPage.locator(".step-link").filter({ hasText: "Data" }).click();
  acceptNextDialog(appPage);
  await appPage.getByRole("button", { name: "Replace data" }).click();
  await appPage
    .locator(".textarea--data")
    .fill(
      "Name\tCategory\tURL\nManual Error\tAudio\thttp://localhost:8000/demo/site/item-a.html",
    );
  await appPage.getByRole("button", { name: "Parse data" }).click();
  await appPage.getByText("Manual Error").first().waitFor({ timeout: 10_000 });
  await appPage
    .locator('.field:has-text("URL column") select')
    .selectOption({ label: "URL" });
  await appPage.getByRole("button", { name: /Continue to pre-screen/ }).click();
  await appPage.getByRole("button", { name: /Run pre-screen/ }).click();
  await appPage.getByText("Pre-screen complete.").waitFor({ timeout: 30_000 });
  await appPage.getByRole("button", { name: /Continue to page checks/ }).click();
  await appPage.getByRole("button", { name: /^Start screening$/ }).click();

  const manualPage = await findManualSelectionPage(browserContext, appPage);
  acceptNextDialog(manualPage);
  await manualPage.getByRole("button", { name: "Mark as error" }).click();
  await appPage
    .getByText(/Manual selection for “Product overview” was marked as an error/)
    .first()
    .waitFor({ timeout: 30_000 });
  await appPage.getByText(/1 of 1 queued rows processed/).waitFor({ timeout: 60_000 });

  await appPage.getByRole("button", { name: "Settings" }).first().click();
  const manualCacheSettings = appPage.getByRole("dialog", { name: "Settings" });
  await manualCacheSettings.getByText(/0 cached selections/).waitFor({ timeout: 10_000 });
  await manualCacheSettings.getByLabel("Close").click();

  // Manual selection can trigger the site-interrupted state, then be skipped.
  await appPage.locator(".step-link").filter({ hasText: "Data" }).click();
  acceptNextDialog(appPage);
  await appPage.getByRole("button", { name: "Replace data" }).click();
  await appPage
    .locator(".textarea--data")
    .fill(
      "Name\tCategory\tURL\nManual Interrupt\tAudio\thttp://localhost:8000/demo/site/item-b.html",
    );
  await appPage.getByRole("button", { name: "Parse data" }).click();
  await appPage.getByText("Manual Interrupt").first().waitFor({ timeout: 10_000 });
  await appPage
    .locator('.field:has-text("URL column") select')
    .selectOption({ label: "URL" });
  await appPage.getByRole("button", { name: /Continue to pre-screen/ }).click();
  await appPage.getByRole("button", { name: /Run pre-screen/ }).click();
  await appPage.getByText("Pre-screen complete.").waitFor({ timeout: 30_000 });
  await appPage.getByRole("button", { name: /Continue to page checks/ }).click();
  await appPage.getByRole("button", { name: /^Start screening$/ }).click();
  const interruptPicker = await findManualSelectionPage(browserContext, appPage);
  await interruptPicker.getByRole("button", { name: "Site interrupted" }).click();
  await appPage
    .getByText("Site interrupted (manual)", { exact: true })
    .waitFor({ timeout: 60_000 });
  await appPage.getByRole("button", { name: "Skip page and continue" }).first().click();
  await appPage.getByText(/1 of 1 queued rows processed/).waitFor({ timeout: 60_000 });

  // A page that claims an error is marked as an error without selector discovery or checks.
  const checkCallsBeforeErrorPage = mockRequests.filter((body) =>
    Object.keys(body.questions ?? {}).some((key) => key.startsWith("check_")),
  ).length;
  await appPage.locator(".step-link").filter({ hasText: "Data" }).click();
  acceptNextDialog(appPage);
  await appPage.getByRole("button", { name: "Replace data" }).click();
  await appPage
    .locator(".textarea--data")
    .fill(
      "Name\tCategory\tURL\nBroken Listing\tAudio\thttp://localhost:8000/demo/site/error.html",
    );
  await appPage.getByRole("button", { name: "Parse data" }).click();
  await appPage.getByText("Broken Listing").first().waitFor({ timeout: 10_000 });
  await appPage
    .locator('.field:has-text("URL column") select')
    .selectOption({ label: "URL" });
  await appPage.getByRole("button", { name: /Continue to pre-screen/ }).click();
  await appPage.getByRole("button", { name: /Run pre-screen/ }).click();
  await appPage.getByText("Pre-screen complete.").waitFor({ timeout: 30_000 });
  await appPage.getByRole("button", { name: /Continue to page checks/ }).click();
  await appPage.getByRole("button", { name: /^Start screening$/ }).click();
  await appPage.getByText(/1 of 1 queued rows processed/).waitFor({ timeout: 60_000 });
  const checkCallsAfterErrorPage = mockRequests.filter((body) =>
    Object.keys(body.questions ?? {}).some((key) => key.startsWith("check_")),
  ).length;
  assert.equal(
    checkCallsAfterErrorPage,
    checkCallsBeforeErrorPage,
    "an error page must be marked as an error without running configured page checks",
  );
  await appPage.locator(".step-link").filter({ hasText: "Results" }).click();
  await appPage.getByRole("table").last().waitFor();
  await appPage.locator(".results-table tbody tr.result-row").first().click();
  await appPage
    .getByText(/The page claims there was an error/)
    .first()
    .waitFor({ timeout: 10_000 });
  const errorPageResults = await appPage.locator(".results-table").innerText();
  assert.match(errorPageResults, /Error/);

  // Clearing the current state keeps the API connection but removes data and rules.
  acceptNextDialog(appPage);
  await appPage.getByRole("button", { name: "Clear state", exact: true }).click();
  await appPage.getByText("Import or paste the data to screen").waitFor({ timeout: 10_000 });
  await appPage.getByText("API key saved").waitFor({ timeout: 10_000 });

  // Local numeric and category filters run without a TypeSafe request.
  await appPage
    .locator(".textarea--data")
    .fill(
      "Name\tCategory\tPrice\tURL\nCheap\tAudio\t50\thttp://localhost:8000/demo/site/item-a.html\nPricey\tAudio\t250\thttp://localhost:8000/demo/site/item-b.html\nLamp\tLighting\t75\thttp://localhost:8000/demo/site/item-c.html",
    );
  await appPage.getByRole("button", { name: "Parse data" }).click();
  await appPage.locator('.field:has-text("URL column") select').selectOption({ label: "URL" });
  await appPage.getByRole("button", { name: /Continue to pre-screen/ }).click();

  await appPage.getByRole("button", { name: "Add filter" }).click();
  const priceRule = appPage.locator(".condition-card").first();
  await priceRule.locator(".input--title").fill("Under 100");
  await priceRule.locator("select").first().selectOption({ label: "Price" });
  await priceRule.locator("select").nth(1).selectOption("number");
  await priceRule.getByLabel("Number comparison").selectOption("lt");
  await priceRule.getByLabel("Comparison value").fill("100");

  await appPage.getByRole("button", { name: "Add filter" }).click();
  const categoryRule = appPage.locator(".condition-card").nth(1);
  await categoryRule.locator(".input--title").fill("Audio only");
  await categoryRule.locator("select").first().selectOption({ label: "Category" });
  await categoryRule.locator("select").nth(1).selectOption("category");
  await categoryRule.getByRole("checkbox", { name: "Audio" }).check();

  const callsBeforeRules = mockRequests.length;
  await appPage.getByRole("button", { name: /Run pre-screen/ }).click();
  await appPage.getByText("Pre-screen complete.").waitFor({ timeout: 30_000 });
  assert.equal(
    await appPage.locator('.stat-card:has-text("Passed") strong').textContent(),
    "1",
  );
  assert.equal(
    mockRequests.length,
    callsBeforeRules,
    "local numeric and category filters must not call TypeSafe",
  );

  // Both AI prompt options are available: edit from the current state or start new.
  await appPage.getByRole("button", { name: "Presets" }).first().click();
  const promptPresets = appPage.getByRole("dialog", { name: "Screening presets" });
  await promptPresets.getByRole("button", { name: /Copy edit prompt/ }).waitFor();
  await promptPresets.getByRole("button", { name: /Copy new prompt/ }).waitFor();
  await promptPresets.getByLabel("Close").click();

  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
  console.log("E2E passed");
  console.log({ filterCalls, selectorCalls, checkCalls, mockRequests: mockRequests.length });
} finally {
  await browserContext?.close();
  await closeServer(apiServer);
  await closeServer(staticServer);
  await rm(userDataDir, { recursive: true, force: true });
}

function setCors(response) {
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Access-Control-Allow-Headers", "*");
  response.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
}

function buildMockAnswers(body) {
  const answers = {};
  const questions = body.questions ?? {};
  const selectorKeys = Object.keys(questions).filter((key) => key.endsWith("_choice"));

  if (selectorKeys.length > 0) {
    const candidates = Object.entries(body.state?.candidates ?? {}).map(([id, value]) => ({
      id,
      ...value,
    }));
    const ranked = candidates
      .map((candidate) => {
        const haystack = `${candidate.heading ?? ""} ${candidate.snippet ?? ""}`.toLowerCase();
        let score = Number(candidate.text_chars) || 0;
        if (haystack.includes("product overview")) score += 5000;
        if (haystack.includes("northline audio builds")) score += 10_000;
        if (haystack.includes("meridian sound runs")) score += 10_000;
        if (
          haystack.includes("not in stock") ||
          haystack.includes("out of stock") ||
          haystack.includes("ready to ship")
        ) {
          score += 3000;
        }
        if (String(candidate.tag).toLowerCase() === "main") score -= 8000;
        if (String(candidate.tag).toLowerCase() === "p") score -= 2000;
        return { id: candidate.id, score };
      })
      .sort((a, b) => b.score - a.score);

    const winner = ranked[0]?.id ?? "";
    const probabilities = {};
    for (const candidate of candidates) {
      probabilities[candidate.id] =
        candidate.id === winner ? 0.9 : candidates.length > 1 ? 0.1 / (candidates.length - 1) : 1;
    }
    for (const key of selectorKeys) {
      answers[key] = {
        type: "choice",
        choice: winner,
        confidence: 0.9,
        probabilities,
      };
      const targetIndex = key.match(/^target_(\d+)_choice/)?.[1];
      if (targetIndex !== undefined) {
        answers[`target_${targetIndex}_exists`] = {
          type: "noul",
          noul: winner ? 0.97 : 0.01,
        };
      }
    }
    for (const key of Object.keys(questions)) {
      if (key.endsWith("_exists") && !answers[key]) {
        answers[key] = { type: "noul", noul: 0.97 };
      }
    }
    return answers;
  }

  for (const [key, question] of Object.entries(questions)) {
    const instruction = JSON.stringify(question.instructions ?? "").toLowerCase();
    if (key === "page_error") {
      const pageText = `${body.state?.page?.title ?? ""}\n${body.state?.text ?? ""}`.toLowerCase();
      answers[key] = {
        type: "noul",
        noul: /something went wrong|an error occurred|internal server error|page not found|no longer available/.test(
          pageText,
        )
          ? 0.97
          : 0.02,
      };
      continue;
    }
    if (key.startsWith("filter_")) {
      const category = String(body.state?.row?.Category ?? "");
      if (instruction.includes("audio product")) {
        answers[key] = { type: "noul", noul: /audio/i.test(category) ? 0.96 : 0.03 };
      } else {
        answers[key] = { type: "noul", noul: /audio/i.test(category) ? 0.8 : 0.2 };
      }
      continue;
    }
    if (key.startsWith("check_")) {
      const text = String(body.state?.text ?? "").toLowerCase();
      if (text.includes("not in stock") || text.includes("out of stock")) {
        answers[key] = { type: "noul", noul: 0.04 };
      } else if (text.includes("in stock") || text.includes("ready to ship")) {
        answers[key] = { type: "noul", noul: 0.96 };
      } else {
        answers[key] = { type: "noul", noul: 0.5 };
      }
      continue;
    }
    answers[key] = { type: "noul", noul: 0.5 };
  }
  return answers;
}

async function findExtensionId(context) {
  const existingWorker = context.serviceWorkers()[0];
  if (existingWorker) return new URL(existingWorker.url()).host;

  const worker = await context.waitForEvent("serviceworker", { timeout: 10_000 }).catch(() => null);
  if (worker) return new URL(worker.url()).host;

  for (let attempt = 0; attempt < 40; attempt += 1) {
    const extensionPage = context.pages().find((page) => page.url().startsWith("chrome-extension://"));
    if (extensionPage) return new URL(extensionPage.url()).host;
    await delay(250);
  }
  throw new Error("The extension did not start.");
}

function readBody(request) {
  return new Promise((resolveValue, reject) => {
    let data = "";
    request.setEncoding("utf8");
    request.on("data", (chunk) => {
      data += chunk;
    });
    request.on("end", () => resolveValue(data));
    request.on("error", reject);
  });
}

function listen(server, port) {
  return new Promise((resolveValue, reject) => {
    server.once("error", reject);
    server.listen(port, () => resolveValue());
  });
}

function closeServer(server) {
  return new Promise((resolveValue) => server.close(() => resolveValue()));
}

function delay(milliseconds) {
  return new Promise((resolveValue) => setTimeout(resolveValue, milliseconds));
}

async function findManualSelectionPage(context, appPage) {
  for (let attempt = 0; attempt < 300; attempt += 1) {
    for (const page of context.pages()) {
      if (!page.url().startsWith("http://localhost:8000/demo/site/")) continue;
      try {
        if ((await page.locator("[data-url-sifter-selection-panel]").count()) > 0) {
          return page;
        }
      } catch {
        // The page may be navigating; try again.
      }
    }
    await delay(100);
  }
  const hero = appPage.locator(".run-hero");
  const appState =
    (await hero.count()) > 0
      ? await hero.innerText()
      : (await appPage.locator(".step-stack").innerText()).slice(0, 2000);
  throw new Error(
    `The manual selection panel did not appear. Pages: ${context.pages().map((page) => page.url()).join(", ")}\nApp: ${appState}`,
  );
}

function watchManualSelections(context) {
  let stopped = false;
  const task = (async () => {
    while (!stopped) {
      for (const page of context.pages()) {
        if (!page.url().startsWith("http://localhost:8000/demo/site/")) continue;
        const panel = page.locator("[data-url-sifter-selection-panel]");
        let visible = 0;
        try {
          visible = await panel.count();
        } catch {
          continue;
        }
        if (visible === 0) continue;

        try {
          const box = page.locator(".product-overview-card, .overview-body").first();
          await box.scrollIntoViewIfNeeded({ timeout: 5_000 });
          const boxRect = await box.boundingBox();
          const panelRect = await panel.boundingBox();
          if (!boxRect) throw new Error("No selectable box found.");
          const panelBottom = panelRect ? panelRect.y + panelRect.height + 20 : 220;
          const clickY = Math.min(
            Math.max(boxRect.y + 20, panelBottom),
            boxRect.y + boxRect.height - 10,
          );
          await page.mouse.click(boxRect.x + Math.min(60, boxRect.width / 2), clickY);
          await page.getByRole("button", { name: "Use selection" }).click({ timeout: 5_000 });
        } catch (error) {
          console.log(
            "Manual selection watcher retrying:",
            error instanceof Error ? error.message : String(error),
          );
        }
      }
      await delay(150);
    }
  })();

  return {
    stop: async () => {
      stopped = true;
      await task;
    },
  };
}

function acceptNextDialog(page) {
  page.once("dialog", (dialog) => {
    void dialog.accept();
  });
}

async function expectThreshold(fields, firstLabel, firstValue, secondLabel, secondValue) {
  assert.match(await fields.nth(0).innerText(), new RegExp(firstLabel));
  assert.equal(await fields.nth(0).locator("input").inputValue(), firstValue);
  assert.match(await fields.nth(1).innerText(), new RegExp(secondLabel));
  assert.equal(await fields.nth(1).locator("input").inputValue(), secondValue);

  const firstColor = await fields
    .nth(0)
    .locator("span")
    .evaluate((element) => getComputedStyle(element).color);
  const secondColor = await fields
    .nth(1)
    .locator("span")
    .evaluate((element) => getComputedStyle(element).color);
  assert.equal(firstColor, "rgb(4, 120, 87)", "the pass threshold is green");
  assert.equal(secondColor, "rgb(185, 28, 28)", "the fail threshold is red");
}
