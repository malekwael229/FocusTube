// Opens a page with FocusTube's real content scripts and a stand-in for the extension APIs.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const catalog = JSON.parse(read("_locales/en/messages.json"));

// The same files, in the same order, that site-access.js registers for a site.
function contentScripts(platform) {
  const context = vm.createContext({});
  vm.runInContext(read("platforms.js"), context);
  return [...context.FT_PLATFORMS.contentScripts(platform)];
}

// Runs inside the page. `settingsBySearch` gives a page its own settings by query string.
function installExtension({ settings, settingsBySearch = {}, catalog }) {
  const special = Object.keys(settingsBySearch).find((text) => location.search.includes(text));
  const data = { ...(special ? settingsBySearch[special] : settings) };
  const storageListeners = [];
  const messageListeners = [];
  const write = (values) => {
    const changes = Object.fromEntries(Object.entries(values)
      .map(([key, value]) => [key, { oldValue: data[key], newValue: value }]));
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) delete data[key];
      else data[key] = value;
    }
    storageListeners.forEach((listener) => listener(changes, "local"));
  };
  const list = (keys) => (keys === null ? Object.keys(data) : Array.isArray(keys) ? keys : [keys]);
  window.sentMessages = [];
  window.changeSettings = write;
  window.sendToContent = (message) => new Promise((resolve) => {
    messageListeners.forEach((listener) => listener(message, {}, resolve));
  });
  window.chrome = {
    runtime: {
      id: "fixture-extension",
      getURL: (file) => `chrome-extension://fixture-extension/${file}`,
      sendMessage: (message, callback) => { window.sentMessages.push(message); callback?.({}); },
      onMessage: { addListener: (listener) => messageListeners.push(listener) },
    },
    i18n: { getMessage: (key) => catalog[key]?.message || "" },
    storage: {
      onChanged: { addListener: (listener) => storageListeners.push(listener) },
      local: {
        get: (keys, callback) => queueMicrotask(() => callback(Object.fromEntries(
          list(keys).filter((key) => key in data).map((key) => [key, data[key]]),
        ))),
        set: (values, callback) => { write(values); callback?.(); },
        remove: (keys, callback) => {
          write(Object.fromEntries(list(keys).map((key) => [key, undefined])));
          callback?.();
        },
      },
    },
  };
}

const addExtension = (target, settings = {}, settingsBySearch = {}) =>
  target.addInitScript(installExtension, { settings, settingsBySearch, catalog });

async function addContentScripts(page, platform) {
  for (const file of contentScripts(platform)) await page.addScriptTag({ content: read(file) });
}

async function openContentPage(browser, {
  platform, url, html, settings = {}, viewport = {}, prepare, css = "", settle = 250,
}) {
  const context = await browser.newContext(viewport);
  const page = await context.newPage();
  const errors = [];
  const requests = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) => {
    if (route.request().isNavigationRequest()) {
      return route.fulfill({ contentType: "text/html; charset=utf-8", body: `<!doctype html>${html}` });
    }
    requests.push(route.request().url());
    return route.abort();
  });
  await addExtension(page, settings);
  await page.goto(url);
  if (prepare) await page.evaluate(prepare);
  await page.addStyleTag({ content: css + read("content.css") });
  await addContentScripts(page, platform);
  await page.waitForFunction(() => window.__ftSettingsReady);
  const change = async (values, wait = settle) => {
    await page.evaluate((next) => window.changeSettings(next), values);
    await page.waitForTimeout(wait);
  };
  const close = async () => {
    assert.deepEqual(errors, [], "no runtime errors");
    assert.deepEqual(requests, [], "no runtime network requests");
    await context.close();
  };
  return { page, context, change, close, errors, requests };
}

module.exports = { addContentScripts, addExtension, catalog, contentScripts, openContentPage, read, root };
