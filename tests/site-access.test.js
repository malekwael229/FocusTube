#!/usr/bin/env node
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { chromium } = require("playwright");
const root = path.resolve(__dirname, "..");

const REDDIT = ["*://reddit.com/*", "*://www.reddit.com/*"];
const YOUTUBE = ["*://*.youtube.com/*"];
const FIXTURE = '<!doctype html><html><body><main><shreddit-feed><a href="/r/test/comments/abc/post/">Post</a></shreddit-feed></main></body></html>';

async function main() {
  const buildIndex = process.argv.indexOf("--build-dir");
  const supplied = (buildIndex >= 0 && process.argv[buildIndex + 1]) || process.env.FOCUSTUBE_CHROMIUM_BUILD;
  if (!supplied) execFileSync(process.execPath, ["scripts/prepare-test-builds.js", ".tmp/site-access-build"], { cwd: root, stdio: "inherit" });
  const build = path.resolve(supplied || path.join(root, ".tmp/site-access-build/chromium"));
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "focustube-site-access-"));
  const failures = [];
  const errors = [];
  const check = async (name, action) => {
    try { await action(); console.log(`PASS ${name}`); }
    catch (error) { failures.push(name); console.error(`FAIL ${name}: ${error.message}`); }
  };
  const until = async (read, expected) => {
    let actual;
    for (let attempt = 0; attempt < 40; attempt++) {
      actual = await read();
      if (JSON.stringify(actual) === JSON.stringify(expected)) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.deepEqual(actual, expected);
  };
  const launch = async (profile, extension) => {
    const context = await chromium.launchPersistentContext(path.join(work, profile), {
      headless: false,
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
    });
    const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
    const id = new URL(worker.url()).host;
    const base = `chrome-extension://${id}`;
    await context.route(/^https:\/\/www\.reddit\.com\//, (route) => route.fulfill({ contentType: "text/html", body: FIXTURE }));
    await context.route(/^https:\/\/music\.youtube\.com\//, (route) => route.fulfill({ contentType: "text/html", body: "<body>Music</body>" }));
    const open = async (file) => {
      const page = await context.newPage();
      page.setDefaultTimeout(6000);
      page.on("pageerror", (error) => errors.push(`${file}: ${error.message}`));
      await page.goto(`${base}/${file}`);
      return page;
    };
    const visible = (page, selector) => page.locator(selector).evaluateAll((items) =>
      items.filter((item) => item.offsetParent).map((item) => item.dataset.platform));
    const registered = () => worker.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).map((script) => script.id).sort());
    const origins = () => worker.evaluate(async () => (await chrome.permissions.getAll()).origins.sort());
    const reddit = await context.newPage();
    await reddit.goto("https://www.reddit.com/r/test/");
    const feed = () => reddit.locator("shreddit-feed").evaluate((element) => getComputedStyle(element).display);
    const pickerOpen = () => context.pages().some((page) => page.url() === `${base}/welcome.html`);
    return { context, worker, base, open, visible, registered, origins, reddit, feed, pickerOpen };
  };
  // An install from before site access became optional.
  const olderManifest = (manifest) => {
    const { optional_host_permissions: hosts, ...rest } = manifest;
    return {
      ...rest,
      version: "2.6.0",
      host_permissions: hosts,
      permissions: rest.permissions.filter((permission) => permission !== "scripting"),
      content_scripts: [{ matches: REDDIT, css: ["content.css"], js: ["i18n.js", "settings.js", "content-common.js", "content-rd.js"], run_at: "document_start" }],
    };
  };
  let context;
  try {
    const fresh = await launch("new", build);
    context = fresh.context;
    {
      const { base, open, visible, registered, origins, feed, pickerOpen, reddit } = fresh;
      await check("a new install has no site access and opens the site picker", async () => {
        await until(async () => pickerOpen(), true);
        assert.deepEqual(await origins(), []);
        assert.deepEqual(await registered(), []);
      });

      await check("popup and options offer the picker when no site is chosen", async () => {
        for (const file of ["popup.html", "options.html"]) {
          const page = await open(file);
          const button = page.locator("[data-choose-sites]:visible").first();
          await button.waitFor();
          assert.deepEqual(await visible(page, ".platform-icon, .platform-btn"), [], file);
          const [picker] = await Promise.all([context.waitForEvent("page"), button.click()]);
          await picker.waitForURL(`${base}/welcome.html`);
          await picker.close();
          if (!page.isClosed()) await page.close();
        }
      });

      await check("the picker requests only ticked sites, and explains none ticked or denied", async () => {
        const page = await open("welcome.html");
        await page.evaluate(() => {
          window.requests = [];
          chrome.permissions.request = (request, done) => { window.requests.push(request); done(false); };
        });
        assert.equal(await page.locator('input[type="checkbox"]').count(), 6);
        assert.equal(await page.locator('input[type="checkbox"]:checked').count(), 0);
        await page.locator("#saveSites").click();
        assert.match(await page.locator("#siteStatus").innerText(), /at least one/i);
        assert.deepEqual(await page.evaluate(() => window.requests), []);
        await page.getByRole("checkbox", { name: "YouTube" }).focus();
        await page.keyboard.press("Space");
        await page.getByRole("checkbox", { name: "Reddit" }).check();
        await page.locator("#saveSites").click();
        assert.deepEqual(await page.evaluate(() => window.requests), [{ origins: [...YOUTUBE, ...REDDIT] }]);
        assert.match(await page.locator("#siteStatus").innerText(), /didn.t allow/i);
        await page.close();
      });

      await check("a site without access is left alone", async () => {
        await reddit.waitForTimeout(500);
        assert.notEqual(await feed(), "none");
      });

      await context.close();
    }

    const updated = path.join(work, "extension");
    fs.cpSync(build, updated, { recursive: true });
    const manifestPath = path.join(updated, "manifest.json");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    fs.writeFileSync(manifestPath, JSON.stringify(olderManifest(manifest)));
    const before = await launch("updated", updated);
    context = before.context;
    await check("the older install blocks", () => until(before.feed, "none"));
    await context.close();
    fs.writeFileSync(manifestPath, JSON.stringify(manifest));
    const current = await launch("updated", updated);
    context = current.context;
    const { worker, open, visible, registered, origins, feed, pickerOpen, reddit } = current;

    await check("updating keeps every site blocked without opening the picker", async () => {
      await until(registered, ["fb", "ig", "li", "rd", "tt", "yt"].map((id) => `focustube-${id}`));
      assert.equal((await origins()).length, 7);
      await reddit.reload();
      await until(feed, "none");
      assert.equal(pickerOpen(), false);
    });

    const choose = async (names) => {
      const page = await open("welcome.html");
      await until(() => page.getByRole("checkbox", { name: "YouTube" }).isEnabled(), true);
      for (const box of await page.getByRole("checkbox").all()) await box.uncheck();
      for (const name of names) await page.getByRole("checkbox", { name }).check();
      await page.locator("#saveSites").click();
      await page.locator("#doneTitle").waitFor();
      const title = await page.locator("#doneTitle").innerText();
      await page.close();
      return title;
    };

    await check("only the chosen sites keep access and are shown", async () => {
      assert.equal(await choose(["YouTube", "Reddit"]), "FocusTube is on for YouTube and Reddit");
      await until(registered, ["focustube-rd", "focustube-yt"]);
      await until(feed, "none");
      for (const [file, selector] of [["popup.html", ".platform-icon"], ["options.html", ".platform-btn"]]) {
        const page = await open(file);
        await until(() => visible(page, selector), ["yt", "rd"]);
        assert.equal(await page.locator("#noSites").isVisible(), false, file);
        if (file === "options.html") {
          assert.equal(await page.locator("#popup_visible_yt").evaluate((input) => Boolean(input.closest(".setting-row").hidden)), false);
          assert.equal(await page.locator("#popup_visible_ig").evaluate((input) => Boolean(input.closest(".setting-row").hidden)), true);
        }
        await page.close();
      }
    });

    await check("YouTube Music stays excluded", async () => {
      const scripts = await worker.evaluate(() => chrome.scripting.getRegisteredContentScripts({ ids: ["focustube-yt"] }));
      assert.deepEqual(scripts[0].excludeMatches, ["*://music.youtube.com/*", "*://studio.youtube.com/*"]);
      assert.deepEqual(scripts[0].js, ["i18n.js", "settings.js", "content-common.js", "content-yt.js"]);
      assert.equal(scripts[0].runAt, "document_start");
    });

    await check("locked settings stop sites being removed but not added", async () => {
      const page = await open("welcome.html");
      await page.evaluate(() => chrome.storage.local.set({ lockSettings: true, ft_enabled: true, ft_timer_type: "work", ft_timer_end: Date.now() + 60000 }));
      await until(() => page.getByRole("checkbox", { name: "Reddit" }).isDisabled(), true);
      assert.equal(await page.getByRole("checkbox", { name: "TikTok" }).isDisabled(), false);
      await page.evaluate(() => chrome.storage.local.remove(["lockSettings", "ft_timer_end", "ft_timer_type"]));
      await until(() => page.getByRole("checkbox", { name: "Reddit" }).isDisabled(), false);
      await page.close();
    });

    await check("unticking one site stops only that site, even after settings change", async () => {
      assert.equal(await choose(["YouTube"]), "FocusTube is on for YouTube");
      await until(registered, ["focustube-yt"]);
      assert.deepEqual(await origins(), YOUTUBE);
      await until(async () => (await feed()) !== "none", true);
      await worker.evaluate(() => chrome.storage.local.set({ ft_enabled: false, focusMode: false }));
      await worker.evaluate(() => chrome.storage.local.set({ ft_enabled: true, focusMode: true }));
      await reddit.waitForTimeout(400);
      assert.notEqual(await feed(), "none");
    });

    await check("removing every site gives all access back", async () => {
      assert.match(await choose([]), /No sites left/);
      await until(registered, []);
      assert.deepEqual(await origins(), []);
      await until(async () => (await feed()) !== "none", true);
    });

    await check("pages report no errors", async () => assert.deepEqual(errors, []));
  } finally {
    await context?.close();
    fs.rmSync(work, { recursive: true, force: true });
  }
  if (failures.length) {
    console.error(`${failures.length} site access check(s) failed`);
    process.exitCode = 1;
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
