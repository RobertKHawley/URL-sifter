import browser from "webextension-polyfill";

async function openWorkspace(): Promise<void> {
  const appUrl = browser.runtime.getURL("app.html");
  const existing = await browser.tabs.query({ url: `${appUrl}*` });
  const first = existing[0];
  if (first?.id !== undefined) {
    await browser.tabs.update(first.id, { active: true });
    if (first.windowId !== undefined) {
      await browser.windows.update(first.windowId, { focused: true });
    }
    return;
  }
  await browser.tabs.create({ url: appUrl });
}

browser.action.onClicked.addListener(() => {
  void openWorkspace();
});

browser.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") {
    void openWorkspace();
  }
});
