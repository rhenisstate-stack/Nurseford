import { chromium } from "playwright";

const browser = await chromium.launch({
  headless: true,
  executablePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto("http://localhost:3003/community", { waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForTimeout(6000);
const initial = await page.evaluate(() => ({
  body: document.body.innerText.slice(0, 1200),
  hasLoginGate: document.body.innerText.includes("Log in or create an account to view and send community messages."),
  hasComposer: !!document.querySelector('textarea[placeholder="Type a message..."]'),
  hasInstallBanner: document.body.innerText.includes("Install PubNurse"),
}));
console.log("INITIAL", JSON.stringify(initial, null, 2));

const installButton = page.getByRole("button", { name: /How to install|Install/ }).first();
if (await installButton.count()) {
  await installButton.click();
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => ({
    hasInstallBanner: document.body.innerText.includes("Install PubNurse"),
    helpVisible: document.body.innerText.includes("Desktop install (browser-controlled)"),
  }));
  console.log("AFTER_INSTALL_CLICK", JSON.stringify(after, null, 2));
}

await browser.close();
