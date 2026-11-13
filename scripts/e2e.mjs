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
  await settings.getByLabel("Close").click();

  // Parse the demo TSV and choose its URL column.
  await appPage.locator(".textarea--data").fill(demo);
  await appPage.getByRole("button", { name: "Parse data" }).click();
  await appPage.locator('.field:has-text("URL column") select').selectOption({ label: "URL" });
  await appPage.getByRole("button", { name: /Continue to pre-screen/ }).click();

  // Add a row filter and run the pre-screen.
  await appPage.getByRole("button", { name: "Add filter" }).click();
  const filterCard = appPage.locator(".rule-card").first();
  await filterCard.locator(".input--title").fill("Audio product");
  await filterCard.locator("select").selectOption({ label: "Category" });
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

  // The expression always passes, but it is an additional condition: the individual
  // Audio product filter must still pass. The Lighting row must remain filtered out.
  await appPage.getByLabel("Pre-screen pass rule pass expression").fill("f1 > 0.01");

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
  const checkCard = appPage.locator(".rule-card").last();
  await checkCard.locator(".input--title").fill("In stock");
  await checkCard.locator("select").selectOption({ label: "Product overview" });
  await checkCard
    .locator("textarea")
    .first()
    .fill("Is this item in stock?");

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
  await appPage.getByLabel("Page pass rule pass expression").fill("c1 > 0.01");

  // Save the whole screening configuration as a preset.
  await appPage.getByRole("button", { name: "Presets" }).first().click();
  const presets = appPage.getByRole("dialog", { name: "Screening presets" });
  await presets.locator('.field:has-text("Preset name") input').fill("Demo product screen");
  await presets.getByRole("button", { name: "Save preset" }).click();
  await presets.getByText(/Saved preset/).waitFor({ timeout: 10_000 });
  await presets.getByLabel("Close").click();

  // Loading the preset restores the saved check configuration.
  await checkCard.locator(".input--title").fill("In stock edited");
  await appPage.getByRole("button", { name: "Presets" }).first().click();
  const loadPresets = appPage.getByRole("dialog", { name: "Screening presets" });
  acceptNextDialog(appPage);
  await loadPresets.getByRole("button", { name: "Load", exact: true }).click();
  await loadPresets.getByText(/Loaded “Demo product screen”/).waitFor({ timeout: 10_000 });
  await loadPresets.getByLabel("Close").click();
  assert.equal(await checkCard.locator(".input--title").inputValue(), "In stock");

  // First run: pause on the match, then skip it manually.
  await appPage.getByRole("button", { name: /^Start screening$/ }).click();
  await appPage.getByText("Match found", { exact: true }).first().waitFor({ timeout: 60_000 });
  await appPage.getByText("Drift Speaker — Northline Audio").first().waitFor();
  await appPage.screenshot({
    path: join(tmpdir(), "url-sifter-e2e-match.png"),
    fullPage: true,
  });

  await appPage.getByRole("button", { name: /Skip match and continue/ }).click();
  await appPage.getByText(/3 of 3 queued rows processed/).waitFor({ timeout: 30_000 });

  // Second run: continue automatically on a match.
  await appPage.getByRole("button", { name: "Configure another run" }).click();
  await appPage
    .locator('.field:has-text("When a page matches") select')
    .selectOption("continue");
  acceptNextDialog(appPage);
  await appPage.getByRole("button", { name: /^Start new screening$/ }).click();
  await appPage.getByText(/3 of 3 queued rows processed/).waitFor({ timeout: 60_000 });

  // Third run: reuse cached link outcomes. This must make no TypeSafe calls.
  await appPage.getByRole("button", { name: "Configure another run" }).click();
  await appPage
    .locator('.field:has-text("Previously screened links") select')
    .selectOption("reuse");
  await appPage.locator(".step-link").filter({ hasText: "Pre-screen" }).click();
  acceptNextDialog(appPage);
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
  assert.match(resultsText, /Duplicate URL/);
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

  // The workspace, presets, and encrypted key survive a reload.
  await appPage.reload();
  await appPage.getByRole("heading", { name: "Results", exact: true }).waitFor({ timeout: 15_000 });
  await appPage.locator(".results-table").waitFor({ timeout: 15_000 });
  assert.match(await appPage.locator(".results-table").innerText(), /Matched/);
  await appPage.getByText("API key saved").waitFor({ timeout: 10_000 });
  await appPage.getByRole("button", { name: "Presets" }).first().click();
  const reloadedPresets = appPage.getByRole("dialog", { name: "Screening presets" });
  await reloadedPresets.getByText("Demo product screen").waitFor({ timeout: 10_000 });
  await reloadedPresets.getByLabel("Close").click();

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
  assert.equal(selectorCalls, 2, "selector AI runs for template A and the new template C, not the cached template B");
  assert.equal(checkCalls, 6, "three checks in the pause run and three in the automatic run");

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
