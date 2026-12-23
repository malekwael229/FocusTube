#!/usr/bin/env node
// m.youtube.com (the layout Firefox for Android gets) Shorts rules, run in real
// Chromium against a reduced live capture. Extension APIs and the network are isolated.
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { chromium } = require("playwright");
const { openContentPage, read } = require("./content-page");

const fixture = read("tests/fixtures/feeds/ytm-mobile.html");

const SHORTS = ["ytm-short-singleton", "ytm-grid-shelf", "tab-shorts", "ytm-reel-shelf", "ytm-shorts-section", "pivot-shorts"];
const KEPT = ["ytm-video", "tab-home", "tab-videos", "tab-live", "ytm-video-shelf", "ytm-empty-section", "pivot-home", "pivot-you"];
let checks = 0;

// Escapes every regular-expression character, backslash included.
const escapeRegExp = (text) => text.replace(/[\\^$.*+?()[\]{}|/-]/g, "\\$&");

function matchPatternToRegExp(pattern) {
  const [, scheme, host, pathPart] = pattern.match(/^(\*|https?):\/\/([^/]+)(\/.*)$/);
  const schemeRe = scheme === "*" ? "https?" : scheme;
  const hostRe = host.startsWith("*.")
    ? `([^/]+\\.)?${escapeRegExp(host.slice(2))}`
    : escapeRegExp(host);
  const pathRe = pathPart.split("*").map(escapeRegExp).join(".*");
  return new RegExp(`^${schemeRe}://${hostRe}${pathRe}$`);
}

function testSiteListCoversMobileYouTube() {
  const context = vm.createContext({});
  vm.runInContext(read("platforms.js"), context);
  const { origins, excludeMatches } = context.FT_PLATFORMS.get("yt");
  const matches = (url, patterns) => [...patterns].some((pattern) => matchPatternToRegExp(pattern).test(url));
  for (const url of ["https://m.youtube.com/", "https://m.youtube.com/shorts/abc", "https://m.youtube.com/@channel/shorts"]) {
    assert.ok(matches(url, origins), `injects into ${url}`);
    assert.ok(!matches(url, excludeMatches), `does not exclude ${url}`);
    checks += 2;
  }
  assert.ok(matches("https://music.youtube.com/", excludeMatches), "still excludes YouTube Music");
  checks++;
}

async function main() {
  testSiteListCoversMobileYouTube();
  const browser = await chromium.launch({ headless: true });
  try {
    async function open(pathname, settings = {}) {
      const { page, change, errors, requests, context } = await openContentPage(browser, {
        platform: "yt", url: `https://m.youtube.com${pathname}`, html: `<body>${fixture}</body>`, settings,
        viewport: { viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true },
      });
      await page.waitForTimeout(300);
      const hidden = (id) => page.evaluate((id) => getComputedStyle(document.getElementById(id)).display === "none", id);
      const expect = async (ids, expected, label) => {
        for (const id of ids) {
          assert.equal(await hidden(id), expected, `${label}: #${id} hidden=${expected}`);
          checks++;
        }
      };
      const close = async () => {
        assert.deepEqual(errors, [], "no runtime errors");
        assert.deepEqual(requests, [], "no runtime network requests");
        checks += 2;
        await context.close();
      };
      return { page, expect, change, close };
    }

    {
      const env = await open("/results?search_query=cats");
      await env.expect(SHORTS, true, "default settings");
      await env.expect(KEPT, false, "default settings");
      await env.change({ hide_yt_shorts_nav: false });
      await env.expect(["pivot-shorts"], false, "Shorts button setting off");
      await env.expect(SHORTS.filter((id) => id !== "pivot-shorts"), true, "Shorts button setting off");
      await env.change({ hide_yt_shorts_shelves: false });
      await env.expect(SHORTS, false, "both Shorts settings off");
      await env.change({ hide_yt_shorts_nav: true, hide_yt_shorts_shelves: true });
      await env.expect(SHORTS, true, "settings back on");
      await env.change({ focusMode: false });
      await env.expect(SHORTS, false, "Hide UI distractions off");
      await env.close();
    }

    {
      // Tapping into a Short is an in-app navigation that ends with
      // state-navigateend. Strict mode must send the user home.
      const env = await open("/results?search_query=cats");
      await env.page.evaluate(() => {
        history.pushState({}, "", "/shorts/fixture2");
        window.dispatchEvent(new Event("state-navigateend"));
      });
      await env.page.waitForURL("https://m.youtube.com/", { timeout: 4000 });
      checks++;
      await env.close();
    }

    {
      const env = await open("/results?search_query=cats", { platformSettings: { yt: "allow" } });
      await env.page.evaluate(() => {
        history.pushState({}, "", "/shorts/fixture2");
        window.dispatchEvent(new Event("state-navigateend"));
      });
      await env.page.waitForTimeout(1200);
      assert.equal(env.page.url(), "https://m.youtube.com/shorts/fixture2", "allow mode leaves the Short open");
      checks++;
      await env.close();
    }
  } finally {
    await browser.close();
  }
  console.log(`PASS m.youtube.com Shorts rules (${checks} checks)`);
}

main().catch((error) => {
  console.error(`FAIL m.youtube.com Shorts rules: ${error.message}`);
  process.exitCode = 1;
});
