#!/usr/bin/env node
// What a "Watch Anyway" or "View" click may still show once a focus timer starts.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { openContentPage } = require("./content-page");

const failures = [];
let checks = 0;
const work = () => ({ ft_timer_end: Date.now() + 600000, ft_timer_type: "work" });
const LINKEDIN = `<body><main><div data-testid="mainFeed" style="height:500px">Feed</div></main>
  <aside><div class="_1f3f3b6f" id="card" style="width:300px;height:200px;background:#fff"><p>Add to your feed</p></div></aside></body>`;
const STORY = '<a href="#story" aria-label="Story by fixture, not seen" style="flex:none;width:100px;height:120px">Story</a>';
const ROW = 'id="shelf" style="display:flex;overflow-x:auto;width:340px;height:124px"';

async function main() {
  const browser = await chromium.launch({ headless: true });
  const check = async (name, action) => {
    try { await action(); checks++; console.log(`PASS ${name}`); }
    catch (error) { failures.push(name); console.error(`FAIL ${name}: ${error.message.split("\n")[0]}`); }
  };
  try {
    await check("Facebook: a work timer blocks a Reel that was opened with Watch Anyway", async () => {
      const { page, change, close } = await openContentPage(browser, {
        platform: "fb", url: "https://www.facebook.com/reel/123", html: "<body><video muted></video></body>",
        settings: { platformSettings: { fb: "warn" } },
      });
      await page.waitForSelector(".focus-tube-warning button");
      await page.evaluate(() => { Utils.setAllowWindow("fb", Facebook.getWarnScope(location.pathname)); Facebook.runChecks(); });
      assert.equal(await page.locator(".focus-tube-warning").count(), 0, "the Reel is open");
      await change(work(), 1200);
      assert.equal(await page.locator(".focus-tube-warning").count(), 1, "the timer covers the Reel");
      await close();
    });
    await check("LinkedIn: a work timer hides a card that was opened with View", async () => {
      const { page, change, close } = await openContentPage(browser, {
        platform: "li", url: "https://www.linkedin.com/feed/", html: LINKEDIN,
        settings: { platformSettings: { li: "warn" } }, settle: 1400,
      });
      const cover = page.locator("#card .ft-stories-overlay");
      await cover.locator("button").click();
      assert.equal(await cover.count(), 0, "View opens the card");
      assert.deepEqual(await page.locator("#card").evaluate((card) => [card.style.position, card.style.overflow]), ["", ""], "View restores the card's own styles");
      await change(work());
      assert.equal(await cover.count(), 1, "the timer hides the card");
      await close();
    });
    await check("a timer that changes only its type or its end is followed", async () => {
      const end = Date.now() + 600000;
      const { page, change, close } = await openContentPage(browser, {
        platform: "fb", url: "https://www.facebook.com/reel/123", html: "<body></body>",
        settings: { platformSettings: { fb: "allow" }, ft_timer_end: end, ft_timer_type: "break" }, settle: 700,
      });
      const covered = () => page.locator(".focus-tube-warning").count();
      assert.equal(await covered(), 0, "break");
      await change({ ft_timer_type: "work" });
      assert.equal(await covered(), 1, "work");
      await change({ ft_timer_end: null });
      assert.equal(await covered(), 0, "ended");
      await change({ ft_timer_end: end });
      assert.equal(await covered(), 1, "restarted");
      await close();
    });
    await check("following a settings change writes nothing back to storage", async () => {
      for (const [platform, url] of [["yt", "https://www.youtube.com/"], ["ig", "https://www.instagram.com/"], ["tt", "https://www.tiktok.com/messages"], ["fb", "https://www.facebook.com/"], ["li", "https://www.linkedin.com/feed/"]]) {
        const { page, change, close } = await openContentPage(browser, { platform, url, html: "<body><main></main></body>", settle: 400 });
        await page.evaluate(() => {
          window.writes = [];
          for (const method of ["set", "remove"]) {
            const original = chrome.storage.local[method];
            chrome.storage.local[method] = (...args) => { window.writes.push(method); original(...args); };
          }
        });
        await change({ hide_yt_shorts_nav: false, focusMode: false });
        await change({ focusMode: true });
        assert.deepEqual(await page.evaluate(() => window.writes), [], platform);
        await close();
      }
    });
    await check("a change made while settings are still loading is kept", async () => {
      const { page, close } = await openContentPage(browser, {
        platform: "fb", url: "https://www.facebook.com/reel/123", html: "<body></body>",
        settings: { platformSettings: { fb: "allow" } }, settle: 700,
        prepare: () => {
          const get = chrome.storage.local.get;
          chrome.storage.local.get = (keys, callback) => get(keys, (old) => {
            chrome.storage.local.get = get;
            window.changeSettings({ platformSettings: { fb: "strict" } });
            callback(old);
          });
        },
      });
      await page.waitForSelector(".focus-tube-warning", { timeout: 3000 });
      await close();
    });
    for (const [platform, url, html, selector] of [
      ["ig", "https://www.instagram.com/", `<body><main><div role="presentation" ${ROW}>${STORY.repeat(20)}</div></main></body>`, ".ft-stories-overlay"],
      ["fb", "https://www.facebook.com/", `<body><div aria-label="Stories"><div class="xb57i2i" ${ROW}>${STORY.repeat(20)}</div></div></body>`, ".ft-stories-overlay"],
      ["li", "https://www.linkedin.com/feed/", LINKEDIN, ".ft-linkedin-overlay"],
    ]) {
      await check(`${platform}: a cover already on the page follows the theme`, async () => {
        const { page, change, close } = await openContentPage(browser, { platform, url, html, settings: { darkMode: false }, settle: 700 });
        const dark = () => page.locator(selector).first().evaluate((cover) => cover.classList.contains("dark"));
        await page.waitForSelector(selector);
        assert.equal(await dark(), false);
        await change({ darkMode: true });
        assert.equal(await dark(), true);
        await close();
      });
    }
  } finally {
    await browser.close();
  }
  if (failures.length) throw new Error(`${failures.length} failed`);
  console.log(`PASS session and cover rules (${checks} checks)`);
}

main().catch((error) => {
  console.error(`FAIL session and cover rules: ${error.message}`);
  process.exitCode = 1;
});
