#!/usr/bin/env node
// Facebook, Instagram and TikTok mobile layouts (what Firefox for Android gets), run in real
// Chromium against reduced structures. Extension APIs and the network are isolated.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const catalog = JSON.parse(read("_locales/en/messages.json"));
let checks = 0;

// Labels are Arabic on purpose: the Facebook rules must not read them.
const icon = (code) => String.fromCodePoint(code);
const tab = (id, code) => `<div role="tab" id="${id}" aria-label="تبويب" style="width:60px;height:50px"><span>${icon(code)}</span></div>`;
const row = (id, code, extra = "") => `<div id="${id}"><div><span>${icon(code)}</span><h2><span>عنوان</span></h2></div>${extra}</div>`;
const CARD = '<div data-tracking-duration-id="1"><div role="button">مشاهدة</div></div>';
const TILE = '<div style="flex:none;width:115px;height:204px"><div role="button" style="width:115px;height:204px">قصة</div></div>';
const FACEBOOK = `
  <div role="tablist" style="display:flex">${tab("feed", 0xf138e)}${tab("reels", 0xf2020)}${tab("groups", 0xf038b)}</div>
  <div data-type="vscroller">
    <div id="stories"><div id="shelf" style="overflow:hidden"><div id="scroller" style="display:flex;overflow-x:auto;height:218px">${TILE.repeat(4)}</div></div></div>
    <div id="post" data-tracking-duration-id="2">منشور</div>
    <div id="reel-post" data-tracking-duration-id="3"><h2><span>صديق</span></h2><div role="button">مشاهدة</div></div>
    ${row("reel-shelf", 0xf08dd, CARD)}
    ${row("group-shelf", 0xf038b, CARD + '<div style="display:flex;overflow-x:auto;height:218px">' + TILE.repeat(3) + "</div>")}
  </div>`;
const INSTAGRAM = `<main><div data-pagelet="story_tray" id="shelf" style="height:124px"><div style="overflow-x:auto">
  <div role="button" aria-label="Story by fixture, not seen">Story</div></div></div><article id="post">A post</article></main>`;

// On desktop the Stories row itself scrolls sideways, so its cover must not scroll away with it.
const STORY = '<a href="#story" role="link" aria-label="Story by fixture, not seen" style="flex:none;width:100px;height:120px">Story</a>';
const ROW = 'id="shelf" style="display:flex;overflow-x:auto;width:340px;height:124px"';
const INSTAGRAM_WIDE = `<main><div role="presentation" ${ROW}>${STORY.repeat(20)}</div><article id="post">A post</article></main>`;
const FACEBOOK_WIDE = `<div aria-label="Stories"><div class="xb57i2i" ${ROW}>${STORY.repeat(20)}</div></div><div id="post">A post</div>`;

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const site of [
      { name: "Facebook", url: "https://m.facebook.com/", body: FACEBOOK, script: "content-fb.js", overlay: "ft-fb-stories-overlay", stories: "hide_fb_stories" },
      { name: "Instagram", url: "https://www.instagram.com/", body: INSTAGRAM, script: "content-ig.js", overlay: "ft-ig-stories-overlay", stories: "hide_ig_stories" },
      { name: "Instagram desktop", url: "https://www.instagram.com/", body: INSTAGRAM_WIDE, script: "content-ig.js", overlay: "ft-ig-stories-overlay", stories: "hide_ig_stories", sideways: true },
      { name: "Facebook desktop", url: "https://www.facebook.com/", body: FACEBOOK_WIDE, script: "content-fb.js", overlay: "ft-fb-stories-overlay", stories: "hide_fb_stories", sideways: true },
    ]) {
      const settings = {};
      const context = await browser.newContext({ viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.route("**/*", (route) => (route.request().isNavigationRequest()
        ? route.fulfill({ contentType: "text/html; charset=utf-8", body: `<!doctype html><body>${site.body}</body>` })
        : route.abort()));
      await page.addInitScript(({ settings, catalog }) => {
        const listeners = [];
        const data = { ...settings };
        window.chrome = {
          runtime: {
            id: "fixture-extension",
            getURL: (value) => "chrome-extension://fixture-extension/" + value,
            sendMessage: (_message, callback) => callback?.({}),
            onMessage: { addListener() {} },
          },
          i18n: { getMessage: (key) => catalog[key]?.message || "" },
          storage: {
            onChanged: { addListener: (listener) => listeners.push(listener) },
            local: {
              get: (keys, callback) => queueMicrotask(() => callback(Object.fromEntries(
                (keys === null ? Object.keys(data) : Array.isArray(keys) ? keys : [keys]).filter((key) => key in data).map((key) => [key, data[key]]),
              ))),
              set: (values, callback) => { Object.assign(data, values); callback?.(); },
              remove: (key, callback) => { delete data[key]; callback?.(); },
            },
          },
        };
        window.changeSettings = (values) => {
          const changes = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { oldValue: data[key], newValue: value }]));
          Object.assign(data, values);
          listeners.forEach((listener) => listener(changes, "local"));
        };
      }, { settings, catalog });
      await page.goto(site.url);
      await page.addStyleTag({ content: read("content.css") });
      for (const name of ["i18n.js", "content-common.js", site.script]) await page.addScriptTag({ content: read(name) });
      await page.waitForFunction(() => window.__ftSettingsReady);
      await page.waitForTimeout(3600);
      const state = () => page.evaluate((overlay) => {
        const shelf = document.getElementById("shelf").getBoundingClientRect();
        const cover = document.getElementById(overlay);
        const c = cover?.getBoundingClientRect();
        const gone = (id) => { const el = document.getElementById(id); return el ? getComputedStyle(el).display === "none" : null; };
        const blank = (id) => { const el = document.getElementById(id); return el ? getComputedStyle(el.firstElementChild).visibility === "hidden" && getComputedStyle(el).pointerEvents === "none" : null; };
        return {
          covered: Boolean(c) && Math.abs(c.height - shelf.height) < 2 && Math.abs(c.width - shelf.width) < 2,
          onTop: Boolean(c) && document.elementFromPoint(shelf.x + 20, shelf.y + 20)?.closest(".ft-stories-overlay") === cover,
          reels: blank("reels"), feed: blank("feed"), groups: blank("groups"), reelShelf: gone("reel-shelf"), reelPost: gone("reel-post"), groupShelf: gone("group-shelf"), post: gone("post"),
        };
      }, site.overlay);
      const check = (actual, expected, label) => { assert.deepEqual(actual, expected, site.name + ": " + label); checks++; };
      const change = async (values) => { await page.evaluate((v) => window.changeSettings(v), values); await page.waitForTimeout(1200); };
      const fb = site.name === "Facebook";
      const base = { covered: true, onTop: true, reels: fb ? true : null, feed: fb ? false : null, groups: fb ? false : null, reelShelf: fb ? true : null, reelPost: fb ? false : null, groupShelf: fb ? false : null, post: false };
      check(await state(), base, "default settings");
      if (site.sideways) {
        await page.evaluate(() => { document.getElementById("shelf").scrollLeft = 400; });
        check(await state(), base, "Stories row scrolled sideways");
        await page.evaluate(() => document.querySelector("#shelf a:last-of-type").focus());
        check(await state(), base, "last story reached with the keyboard");
      }
      await change({ [site.stories]: false });
      check(await state(), { ...base, covered: false, onTop: false }, "Stories setting off");
      await change({ [site.stories]: true });
      check(await state(), base, "Stories setting back on");
      if (fb) {
        await change({ hide_fb_reels_nav: false });
        check(await state(), { ...base, reels: false, reelShelf: false }, "Reels button setting off");
        await change({ hide_fb_reels_nav: true });
      }
      await change({ focusMode: false });
      check(await state(), { ...base, covered: false, onTop: false, reels: fb ? false : null, reelShelf: fb ? false : null }, "Hide UI distractions off");
      check(errors, [], "no runtime errors");
      await context.close();
    }

    // Instagram Reel links in every form are sent home in Strict; posts and profiles are not.
    for (const [start, expected] of [
      ["/reel/abc/", "/"], ["/reels/abc/", "/"], ["/fixture/reel/abc/", "/"],
      ["/fixture/p/abc/", "/fixture/p/abc/"], ["/fixture/reels/", "/fixture/reels/"], ["/reel/", "/"], ["/fixture/", "/fixture/"],
    ]) {
      const settings = {};
      const context = await browser.newContext({ viewport: { width: 360, height: 760 } });
      const page = await context.newPage();
      await page.route("**/*", (route) => (route.request().isNavigationRequest()
        ? route.fulfill({ contentType: "text/html; charset=utf-8", body: "<!doctype html><body><p>Instagram</p></body>" })
        : route.abort()));
      await page.addInitScript(({ settings, catalog }) => {
        const listeners = [];
        const data = { ...settings };
        window.chrome = {
          runtime: {
            id: "fixture-extension",
            getURL: (value) => "chrome-extension://fixture-extension/" + value,
            sendMessage: (_message, callback) => callback?.({}),
            onMessage: { addListener() {} },
          },
          i18n: { getMessage: (key) => catalog[key]?.message || "" },
          storage: {
            onChanged: { addListener: (listener) => listeners.push(listener) },
            local: {
              get: (keys, callback) => queueMicrotask(() => callback(Object.fromEntries(
                (keys === null ? Object.keys(data) : Array.isArray(keys) ? keys : [keys]).filter((key) => key in data).map((key) => [key, data[key]]),
              ))),
              set: (values, callback) => { Object.assign(data, values); callback?.(); },
              remove: (key, callback) => { delete data[key]; callback?.(); },
            },
          },
        };
        window.changeSettings = (values) => {
          const changes = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { oldValue: data[key], newValue: value }]));
          Object.assign(data, values);
          listeners.forEach((listener) => listener(changes, "local"));
        };
      }, { settings, catalog });
      await page.goto("https://www.instagram.com" + start);
      for (const name of ["i18n.js", "content-common.js", "content-ig.js"]) await page.addScriptTag({ content: read(name) }).catch(() => {});
      await page.waitForTimeout(900);
      assert.equal(new URL(page.url()).pathname, expected, "Instagram " + start);
      checks++;
      await context.close();
    }

    // TikTok: both buttons must end somewhere that is not blocked.
    const PHONE = "Mozilla/5.0 (Android 15; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0";
    const DESKTOP = "Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0";
    for (const [label, userAgent, start, button, expected] of [
      ["phone Go Back", PHONE, "/about", 0, "/about"],
      ["phone Go Back past a blocked page", PHONE, "/foryou", 0, "blank"],
      ["phone Go Back with no history", PHONE, null, 0, "/inbox"],
      ["phone messages", PHONE, null, 1, "/inbox"],
      ["desktop Go Back", DESKTOP, "/about", 0, "/messages"],
      ["desktop messages", DESKTOP, null, 1, "/messages"],
    ]) {
      const settings = {};
      const context = await browser.newContext({ viewport: { width: 360, height: 760 }, userAgent });
      const page = await context.newPage();
      await page.route("**/*", (route) => (route.request().isNavigationRequest()
        ? route.fulfill({ contentType: "text/html; charset=utf-8", body: "<!doctype html><body><p>TikTok</p></body>" })
        : route.abort()));
      await page.addInitScript(({ settings, catalog }) => {
        const listeners = [];
        const data = { ...settings };
        window.chrome = {
          runtime: {
            id: "fixture-extension",
            getURL: (value) => "chrome-extension://fixture-extension/" + value,
            sendMessage: (_message, callback) => callback?.({}),
            onMessage: { addListener() {} },
          },
          i18n: { getMessage: (key) => catalog[key]?.message || "" },
          storage: {
            onChanged: { addListener: (listener) => listeners.push(listener) },
            local: {
              get: (keys, callback) => queueMicrotask(() => callback(Object.fromEntries(
                (keys === null ? Object.keys(data) : Array.isArray(keys) ? keys : [keys]).filter((key) => key in data).map((key) => [key, data[key]]),
              ))),
              set: (values, callback) => { Object.assign(data, values); callback?.(); },
              remove: (key, callback) => { delete data[key]; callback?.(); },
            },
          },
        };
        window.changeSettings = (values) => {
          const changes = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { oldValue: data[key], newValue: value }]));
          Object.assign(data, values);
          listeners.forEach((listener) => listener(changes, "local"));
        };
      }, { settings, catalog });
      if (start) await page.goto("https://www.tiktok.com" + start);
      // A tab opened straight onto TikTok has nothing to go back to.
      else await page.addInitScript(() => { History.prototype.back = () => {}; });
      await page.goto("https://www.tiktok.com/");
      const onBlocked = async () => {
        for (const name of ["i18n.js", "content-common.js", "content-tt.js"]) await page.addScriptTag({ content: read(name) });
        await page.waitForSelector(".focus-tube-warning button");
      };
      await onBlocked();
      const buttons = page.locator(".focus-tube-warning button");
      await buttons.nth(button).click();
      await page.waitForTimeout(400);
      if (start === "/foryou") {
        // The page behind is blocked too, so its own Go Back runs out of history.
        assert.equal(new URL(page.url()).pathname, "/foryou");
        await onBlocked();
        await page.locator(".focus-tube-warning button").first().click();
      }
      await page.waitForTimeout(3600);
      assert.equal(new URL(page.url()).pathname, expected, "TikTok " + label);
      checks++;
      await context.close();
    }
  } finally {
    await browser.close();
  }
  console.log(`PASS Facebook, Instagram and TikTok mobile rules (${checks} checks)`);
}

main().catch((error) => {
  console.error(`FAIL Facebook, Instagram and TikTok mobile rules: ${error.message}`);
  process.exitCode = 1;
});
