#!/usr/bin/env node
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { chromium } = require("playwright");
const { createGrantedBuild } = require("./granted-build");
const { exerciseVisualToggle } = require("./live/extension-checks");
const root = path.resolve(__dirname, "..");

async function main() {
  const buildIndex = process.argv.indexOf("--build-dir");
  const suppliedBuild = (buildIndex >= 0 && process.argv[buildIndex + 1]) || process.env.FOCUSTUBE_CHROMIUM_BUILD;
  if (!suppliedBuild) execFileSync(process.execPath, ["scripts/prepare-test-builds.js", ".tmp/ui-state-build"], { cwd: root, stdio: "inherit" });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "focustube-ui-state-"));
  const build = createGrantedBuild(path.resolve(suppliedBuild || path.join(root, ".tmp/ui-state-build/chromium")));
  const context = await chromium.launchPersistentContext(profile, { headless: false, args: [`--disable-extensions-except=${build}`, `--load-extension=${build}`] });
  const failures = [];
  const errors = [];
  const check = async (name, action) => {
    try { await action(); console.log(`PASS ${name}`); }
    catch (error) { failures.push(`${name}: ${error.message}`); console.error(`FAIL ${name}: ${error.message}`); }
  };
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
    const base = `chrome-extension://${new URL(worker.url()).host}`;
    const options = await context.newPage();
    options.on("pageerror", error => errors.push(error.message));
    await options.addInitScript(() => {
      window.uiListenerCount = 0;
      const add = chrome.storage.onChanged.addListener.bind(chrome.storage.onChanged);
      chrome.storage.onChanged.addListener = (...args) => { window.uiListenerCount++; return add(...args); };
    });
    await options.goto(`${base}/options.html`);
    const set = async values => { await options.evaluate(values => chrome.storage.local.set(values), values); await options.waitForTimeout(100); };
    const fresh = async () => {
      await set({ ft_enabled: true, ft_timer_end: null, ft_timer_type: "work", lockSettings: false, tutorialCompleted: true, reviewDismissed: true });
      await options.reload();
      await options.waitForTimeout(150);
    };
    const open = async () => {
      await options.locator('[data-platform="yt"]').click();
      await options.locator("#settingsToggles > .setting-row").first().waitFor();
      await options.waitForTimeout(100);
    };
    const toggle = () => options.locator("#settingsToggles input[type=checkbox]").first();
    await check("detail controls use one stable storage listener", async () => {
      await fresh();
      const count = await options.evaluate(() => window.uiListenerCount);
      for (let i = 0; i < 4; i++) {
        await open();
        assert.equal(await options.evaluate(() => window.uiListenerCount), count);
        await options.locator("#backBtn").click();
        await options.waitForTimeout(300);
      }
    });
    for (const type of ["work", "break"]) for (const lock of [false, true]) for (const enabled of [true, false]) {
      await check(`${type} lock=${lock} enabled=${enabled} policy`, async () => {
        await fresh(); await open();
        await set({ ft_timer_end: Date.now() + 600000, ft_timer_type: type, ft_enabled: enabled, lockSettings: lock });
        const disabled = !enabled || lock;
        assert.equal(await options.locator("#focusDuration").isDisabled(), disabled);
        assert.equal(await toggle().isDisabled(), disabled);
        assert.equal(await options.locator("#exportData").isDisabled(), false);
        for (const id of ["#importData", "#resetSettings", "#clearData"]) {
          assert.equal(await options.locator(id).isDisabled(), lock && enabled, `${id} follows the timer lock`);
        }
        assert.equal(await options.locator(".mode-btn").first().isDisabled(), true);
        const before = await options.evaluate(() => chrome.storage.local.get("hide_yt_shorts_nav"));
        if (disabled) { await toggle().evaluate(input => input.click()); assert.deepEqual(await options.evaluate(() => chrome.storage.local.get("hide_yt_shorts_nav")), before); }
      });
    }
    await check("native visual toggle Space and external storage synchronization", async () => {
      await fresh(); await open(); await set({ hide_yt_shorts_nav: true });
      await options.evaluate(() => {
        window.uiHideWrites = 0;
        chrome.storage.onChanged.addListener(changes => {
          if (changes.hide_yt_shorts_nav) window.uiHideWrites++;
        });
      });
      await toggle().focus(); await options.keyboard.press("Space"); await options.waitForTimeout(100);
      assert.equal(await toggle().isChecked(), false);
      assert.equal((await options.evaluate(() => chrome.storage.local.get("hide_yt_shorts_nav"))).hide_yt_shorts_nav, false);
      assert.equal(await options.evaluate(() => window.uiHideWrites), 1);
      assert.ok(await toggle().getAttribute("aria-labelledby"));
      await set({ hide_yt_shorts_nav: true }); assert.equal(await toggle().isChecked(), true);
      await options.evaluate(() => chrome.storage.local.remove("hide_yt_shorts_nav")); await options.waitForTimeout(100);
      assert.equal(await toggle().isChecked(), true);
    });
    await check("lockSettings reacts immediately and delayed reads cannot undo latest policy", async () => {
      await fresh(); await open(); await set({ ft_timer_end: Date.now() + 600000, lockSettings: false });
      await options.evaluate(() => {
        const original = chrome.storage.local.get.bind(chrome.storage.local);
        window.uiOriginalGet = original;
        chrome.storage.local.get = (keys, callback) => {
          if (Array.isArray(keys) && keys.includes("lockSettings") && window.uiDelayNextRead) {
            window.uiDelayNextRead = false;
            return original(keys, result => { window.uiPendingRead = () => callback(result); });
          }
          return original(keys, callback);
        };
        window.uiDelayNextRead = true;
        document.dispatchEvent(new Event("ft-settings-detail-rendered"));
      });
      await options.waitForFunction(() => Boolean(window.uiPendingRead));
      await set({ lockSettings: true }); assert.equal(await toggle().isDisabled(), true);
      await options.evaluate(() => { window.uiPendingRead(); chrome.storage.local.get = window.uiOriginalGet; });
      assert.equal(await toggle().isDisabled(), true);
      await set({ lockSettings: false }); assert.equal(await toggle().isDisabled(), false);
    });
    await check("delayed detail rendering uses latest visual setting and lock state", async () => {
      await fresh(); await set({ hide_yt_shorts_nav: true });
      await options.evaluate(() => {
        const original = chrome.storage.local.get.bind(chrome.storage.local);
        window.uiOriginalGet = original;
        chrome.storage.local.get = (keys, callback) => {
          if (Array.isArray(keys) && keys.includes("hide_yt_shorts_nav") && !window.uiPendingDetail) {
            return original(keys, result => { window.uiPendingDetail = () => callback(result); });
          }
          return original(keys, callback);
        };
      });
      await options.locator('[data-platform="yt"]').click();
      await options.waitForFunction(() => Boolean(window.uiPendingDetail));
      await set({ hide_yt_shorts_nav: false, ft_enabled: false });
      await options.evaluate(() => window.uiPendingDetail());
      await toggle().waitFor({ state: "attached" });
      await options.waitForFunction(() => document.querySelector("#hide_yt_shorts_nav")?.disabled === true);
      assert.equal(await toggle().isChecked(), false);
      await options.evaluate(() => { chrome.storage.local.get = window.uiOriginalGet; });
    });
    await check("new detail checkbox cannot write while lock reconciliation is pending", async () => {
      await fresh(); await set({ hide_yt_shorts_nav: true });
      await options.evaluate(() => {
        const original = chrome.storage.local.get.bind(chrome.storage.local);
        window.uiOriginalGet = original;
        chrome.storage.local.get = (keys, callback) => {
          if (Array.isArray(keys) && keys.includes("hide_yt_shorts_nav") && !window.uiPendingDetail) {
            return original(keys, result => { window.uiPendingDetail = () => callback(result); });
          }
          if (Array.isArray(keys) && keys.includes("lockSettings") && window.uiHoldNewPolicy) {
            window.uiHoldNewPolicy = false;
            return original(keys, result => { window.uiPendingPolicy = () => callback(result); });
          }
          return original(keys, callback);
        };
      });
      try {
        await options.locator('[data-platform="yt"]').click();
        await options.waitForFunction(() => Boolean(window.uiPendingDetail));
        await set({ ft_enabled: false });
        await options.evaluate(() => { window.uiHoldNewPolicy = true; window.uiPendingDetail(); });
        await options.waitForFunction(() => Boolean(window.uiPendingPolicy));
        await toggle().evaluate(input => input.click());
        const stored = await options.evaluate(() => chrome.storage.local.get("hide_yt_shorts_nav"));
        assert.equal(stored.hide_yt_shorts_nav, true, "new checkbox must not write before locked policy arrives");
        assert.equal(await toggle().isDisabled(), true);
      } finally {
        await options.evaluate(() => { window.uiPendingPolicy?.(); chrome.storage.local.get = window.uiOriginalGet; });
      }
    });
    for (const activation of ["native click", "Space"]) await check(`pending mode policy prevents ${activation} writes`, async () => {
      await fresh(); await set({ platformSettings: { yt: "strict" } });
      await options.evaluate(() => {
        const original = chrome.storage.local.get.bind(chrome.storage.local);
        window.uiOriginalGet = original;
        window.uiHeldPolicies = [];
        chrome.storage.local.get = (keys, callback) => {
          if (Array.isArray(keys) && keys.includes("lockSettings")) {
            return original(keys, result => window.uiHeldPolicies.push(() => callback(result)));
          }
          return original(keys, callback);
        };
      });
      const warn = options.locator('.mode-btn[data-mode="warn"]');
      try {
        await open();
        await warn.evaluate(button => button.focus());
        await set({ ft_enabled: false });
        if (activation === "Space") await options.keyboard.press("Space");
        else await warn.evaluate(button => button.click());
        await options.waitForTimeout(100);
        assert.equal((await options.evaluate(() => chrome.storage.local.get("platformSettings"))).platformSettings.yt, "strict", "pending mode control cannot write while disabled");
        assert.equal(await warn.isDisabled(), true);
        await options.evaluate(() => {
          chrome.storage.local.get = window.uiOriginalGet;
          window.uiHeldPolicies.forEach(callback => callback());
          window.uiHeldPolicies = [];
        });
        assert.equal(await warn.isDisabled(), true);
        await set({ ft_enabled: true });
        assert.equal(await warn.isDisabled(), false, "single owner enables permitted controls after reconciliation");
        await warn.click(); await options.waitForTimeout(100);
        assert.equal((await options.evaluate(() => chrome.storage.local.get("platformSettings"))).platformSettings.yt, "warn");
      } finally {
        await options.evaluate(() => {
          chrome.storage.local.get = window.uiOriginalGet;
          window.uiHeldPolicies.forEach(callback => callback());
        });
      }
    });
    await check("native harness visual exercise checks real checkbox and reload persistence", async () => {
      await fresh(); await set({ hide_yt_shorts_nav: true }); await open();
      assert.deepEqual(await exerciseVisualToggle(options, "hide_yt_shorts_nav"), { before: true, after: false });
      await options.reload(); await options.waitForTimeout(150); await open();
      assert.equal(await toggle().isChecked(), false);
      assert.deepEqual(await exerciseVisualToggle(options, "hide_yt_shorts_nav"), { before: false, after: true });
    });
    const popup = await context.newPage();
    popup.on("pageerror", error => errors.push(error.message));
    for (const replacement of [undefined, { rd: "warn" }]) await check(`mode snapshots reset omitted keys ${JSON.stringify(replacement)}`, async () => {
      await fresh(); await set({ platformSettings: { yt: "allow", ig: "warn", tt: "allow", fb: "warn", li: "allow", rd: "warn" } });
      await popup.goto(`${base}/popup.html`); await popup.waitForTimeout(200); await open();
      await popup.locator('[data-platform="yt"]').click();
      await options.locator('.mode-btn[data-mode="allow"]').focus();
      if (replacement) await set({ platformSettings: replacement });
      else { await options.evaluate(() => chrome.storage.local.remove("platformSettings")); await options.waitForTimeout(100); }
      assert.equal(await options.locator("#badge-yt").textContent(), "S");
      assert.equal(await popup.locator('[data-platform="yt"] .platform-mode-badge').textContent(), "S");
      assert.equal(await options.locator(".mode-btn.selected").getAttribute("data-mode"), "strict");
      assert.equal(await popup.locator(".mode-option-detail.selected").getAttribute("data-value"), "strict");
      assert.equal(await options.locator('.mode-btn[data-mode="allow"]').evaluate(input => document.activeElement === input), true);
      await popup.locator('[data-value="warn"]').click(); await options.waitForTimeout(150);
      assert.deepEqual((await options.evaluate(() => chrome.storage.local.get("platformSettings"))).platformSettings, { ...replacement, yt: "warn" });
    });
    await check("options modes tell assistive technology which one is selected", async () => {
      await fresh(); await set({ platformSettings: { yt: "warn" } }); await open();
      const modes = options.getByRole("group", { name: "Blocking Mode" });
      const pressed = () => modes.locator('[aria-pressed="true"]').evaluateAll(all => all.map(button => button.dataset.mode));
      assert.deepEqual(await pressed(), ["warn"]);
      await modes.locator('[data-mode="allow"]').click();
      assert.deepEqual(await pressed(), ["allow"]);
      await set({ platformSettings: { yt: "strict" } });
      assert.deepEqual(await pressed(), ["strict"]);
    });
    await check("popup modes work by keyboard and show the saved mode", async () => {
      await fresh(); await set({ platformSettings: { yt: "strict", ig: "warn" } });
      await popup.goto(`${base}/popup.html`); await popup.waitForTimeout(200);
      const mode = name => popup.getByRole("radio", { name });
      await popup.locator('[data-platform="yt"]').focus();
      await popup.keyboard.press("Enter");
      await popup.locator("#platform-detail").waitFor(); await popup.waitForTimeout(300);
      assert.equal(await popup.evaluate(() => document.activeElement.id), "backBtn");
      await popup.keyboard.press("Tab");
      assert.equal(await mode("Strict Mode").evaluate(input => document.activeElement === input), true);
      assert.notEqual(await mode("Strict Mode").evaluate(input => getComputedStyle(input).outlineStyle), "none");
      await popup.keyboard.press("ArrowDown"); await popup.waitForTimeout(150);
      assert.equal(await mode("Warn Mode").isChecked(), true);
      assert.deepEqual((await options.evaluate(() => chrome.storage.local.get("platformSettings"))).platformSettings, { yt: "warn", ig: "warn" });
      await popup.locator("#backBtn").focus(); await popup.keyboard.press("Enter"); await popup.waitForTimeout(400);
      assert.equal(await popup.evaluate(() => document.activeElement.dataset.platform), "yt");
      assert.equal(await popup.locator('[data-platform="yt"] .platform-mode-badge').textContent(), "W");
    });
    await check("popup modes lock with the timer and unlock when it stops", async () => {
      await fresh(); await set({ platformSettings: { yt: "warn" } });
      await popup.goto(`${base}/popup.html`); await popup.waitForTimeout(200);
      await popup.locator('[data-platform="yt"]').click(); await popup.waitForTimeout(300);
      const state = () => popup.getByRole("radio").evaluateAll(inputs => inputs.map(input => [input.value, input.checked, input.disabled]));
      await set({ ft_timer_end: Date.now() + 600000, ft_timer_type: "work", lockSettings: true }); await popup.waitForTimeout(200);
      assert.deepEqual(await state(), [["strict", true, true], ["warn", false, true], ["allow", false, true]]);
      await set({ ft_timer_end: null, lockSettings: false }); await popup.waitForTimeout(200);
      assert.deepEqual(await state(), [["strict", false, false], ["warn", true, false], ["allow", false, false]]);
    });
    await check("popup names the blocking switch Hide UI distractions", async () => {
      await fresh(); await popup.goto(`${base}/popup.html`); await popup.waitForTimeout(200);
      assert.equal(await popup.getByRole("checkbox", { name: "Hide UI distractions" }).getAttribute("id"), "mainToggle");
    });
    await check("open popup statistics update across hour boundary and reset", async () => {
      await fresh(); await set({ ft_stats_blocked: 59 }); await popup.goto(`${base}/popup.html`); await popup.waitForTimeout(150);
      for (const value of [60, 61, 0]) {
        await set({ ft_stats_blocked: value });
        assert.equal(await popup.locator("#statShorts").textContent(), `${value} blocked`);
        assert.equal(await popup.locator("#statTime").count(), 0);
      }
    });
    for (const lock of [false, true]) await check(`popup work timer lock=${lock} covers the enable switch and Stop Timer`, async () => {
      await fresh(); await set({ ft_timer_end: Date.now() + 600000, ft_timer_type: "work", ft_enabled: true, lockSettings: lock });
      await popup.goto(`${base}/popup.html`); await popup.waitForTimeout(300);
      assert.equal(await popup.locator("#enabledToggle").isDisabled(), lock);
      assert.equal(await popup.locator("#timerBtn").isDisabled(), lock);
    });
    await check("restarting the timer straight after stopping keeps the countdown visible", async () => {
      await fresh(); await set({ ft_timer_duration: 25 });
      await popup.goto(`${base}/popup.html`); await popup.waitForTimeout(200);
      await popup.evaluate(async () => {
        const button = document.getElementById("timerBtn");
        const becomes = active => new Promise(resolve => {
          const poll = setInterval(() => {
            if (button.classList.contains("active") === active) { clearInterval(poll); resolve(); }
          }, 1);
        });
        button.click(); await becomes(true);
        button.click(); await becomes(false);
        button.click(); await becomes(true);
      });
      await popup.waitForTimeout(400);
      assert.equal(await popup.locator("#timerDisplay").isVisible(), true);
      assert.match(await popup.locator("#timerDisplay").textContent(), /^2[45]:/);
    });
    await check("quick mode changes on several sites are all saved", async () => {
      const ids = ["yt", "ig", "tt", "fb", "li", "rd"];
      const modes = async () => (await options.evaluate(() => chrome.storage.local.get("platformSettings"))).platformSettings;
      await fresh(); await set({ platformSettings: {} });
      await popup.goto(`${base}/popup.html`); await popup.waitForTimeout(200);
      await popup.evaluate(ids => ids.forEach(id => {
        document.querySelector(`.platform-icon[data-platform="${id}"]`).click();
        const input = document.querySelector('.mode-input[value="warn"]');
        input.checked = true;
        input.dispatchEvent(new Event("change", { bubbles: true }));
      }), ids);
      await options.waitForTimeout(400);
      assert.deepEqual(await modes(), Object.fromEntries(ids.map(id => [id, "warn"])));
      await options.evaluate(ids => ids.forEach(id => FT_SETTINGS.saveMode(id, "allow")), ids);
      await options.waitForTimeout(400);
      assert.deepEqual(await modes(), Object.fromEntries(ids.map(id => [id, "allow"])));
    });
    await check("clicking a mode in the options page saves it for every site", async () => {
      const ids = ["yt", "ig", "tt", "fb", "li", "rd"];
      await fresh(); await set({ platformSettings: {} });
      for (const id of ids) {
        await options.locator(`.platform-btn[data-platform="${id}"]`).click();
        await options.locator('.mode-btn[data-mode="warn"]').click();
        await options.waitForTimeout(100);
        const stored = (await options.evaluate(() => chrome.storage.local.get("platformSettings"))).platformSettings;
        assert.equal(stored?.[id], "warn", id);
        await options.locator("#backBtn").click();
        await options.waitForTimeout(300);
      }
    });
    await check("an open popup follows Hide UI distractions changed elsewhere", async () => {
      await fresh(); await set({ focusMode: true });
      await popup.goto(`${base}/popup.html`); await popup.waitForTimeout(200);
      await set({ focusMode: false });
      assert.equal(await popup.locator("#mainToggle").isChecked(), false);
      await set({ focusMode: true });
      assert.equal(await popup.locator("#mainToggle").isChecked(), true);
    });
    await check("the popup's controls cannot be used by keyboard while FocusTube is off", async () => {
      await fresh(); await popup.goto(`${base}/popup.html`); await popup.waitForTimeout(200);
      const usable = () => popup.locator(".platform-icon, #timerBtn").evaluateAll(buttons => buttons.filter(button => !button.disabled).length);
      const all = await usable();
      assert.ok(all > 1);
      await set({ ft_enabled: false });
      assert.equal(await usable(), 0);
      assert.equal(await popup.locator("#enabledToggle").isDisabled(), false);
      await set({ ft_enabled: true });
      assert.equal(await usable(), all);
      await popup.locator('[data-platform="yt"]').click(); await popup.waitForTimeout(300);
      await set({ ft_enabled: false });
      assert.equal(await popup.locator(".mode-input:enabled, .mini-switch input:enabled").count(), 0);
      assert.equal(await popup.locator("#backBtn").isDisabled(), false);
    });
    await check("options shows the mode a work timer enforces", async () => {
      await fresh(); await set({ platformSettings: { yt: "warn" } }); await open();
      const pressed = () => options.locator('.mode-btn[aria-pressed="true"] .label').allTextContents();
      assert.deepEqual(await pressed(), ["Warn"]);
      await set({ ft_timer_end: Date.now() + 600000, ft_timer_type: "work" });
      assert.deepEqual(await pressed(), ["Strict"]);
      await set({ ft_timer_end: null });
      assert.deepEqual(await pressed(), ["Warn"]);
    });
    await check("options badge says a hidden site that is not blocked is not blocked", async () => {
      await fresh(); await set({ platformSettings: { yt: "strict" }, popup_visible_yt: false, restrictHiddenPlatforms: false });
      const badge = options.locator("#badge-yt");
      assert.equal(await badge.textContent(), "P");
      await set({ popup_visible_yt: true, restrictHiddenPlatforms: true });
      assert.equal(await badge.textContent(), "S");
    });
    await check("turning automatic breaks on and off keeps the Take Break choice", async () => {
      await fresh(); await set({ autoStartBreaks: false, showBreakButton: true }); await options.reload(); await options.waitForTimeout(200);
      const flip = () => options.locator("#autoStartBreaks").evaluate(input => input.click());
      await flip(); await options.waitForTimeout(100); await flip(); await options.waitForTimeout(100);
      assert.notEqual((await options.evaluate(() => chrome.storage.local.get("showBreakButton"))).showBreakButton, false);
      assert.equal(await options.locator("#showBreakButton").isChecked(), true);
      await options.evaluate(() => chrome.storage.local.remove(["autoStartBreaks", "showBreakButton"]));
    });
    const answer = (action, reply) => popup.evaluate(({ action, reply }) => {
      window.realSend ||= chrome.runtime.sendMessage.bind(chrome.runtime);
      window.heldReplies = [];
      chrome.runtime.sendMessage = (message, callback) => message.action === action
        ? (reply === "hold" ? window.heldReplies.push(callback) : callback(reply))
        : window.realSend(message, callback);
    }, { action, reply });
    const openPopup = async () => { await popup.goto(`${base}/popup.html`); await popup.waitForTimeout(200); };
    const running = () => popup.locator("#timerBtn").evaluate(button => button.classList.contains("active"));
    const promptShown = () => popup.locator("#breakBtn").isVisible();
    await check("the timer keeps running in the popup until a stop is confirmed", async () => {
      await fresh(); await set({ ft_timer_end: Date.now() + 600000, ft_timer_type: "work" }); await openPopup();
      await answer("stopTimer", "hold");
      await popup.locator("#timerBtn").click();
      assert.equal(await running(), true, "waiting for the answer");
      await popup.evaluate(() => window.heldReplies[0]({ stopped: false, error: "storage" })); await popup.waitForTimeout(200);
      assert.equal(await running(), true, "stop refused");
      await popup.evaluate(() => {
        const get = chrome.storage.local.get;
        chrome.storage.local.get = (keys, callback) => {
          Object.defineProperty(chrome.runtime, "lastError", { configurable: true, get: () => ({ message: "read failed" }) });
          callback({});
          delete chrome.runtime.lastError;
          chrome.storage.local.get = get;
        };
        document.getElementById("timerBtn").click();
        window.heldReplies[1](undefined);
      });
      await popup.waitForTimeout(200);
      assert.equal(await running(), true, "stop refused and storage unreadable");
    });
    await check("the break offer stays until starting or skipping it is confirmed", async () => {
      await fresh(); await set({ autoStartBreaks: false, showBreakButton: true, ft_work_session_ended: true }); await openPopup();
      assert.equal(await promptShown(), true);
      for (const [action, button] of [["startBreak", "#breakBtn"], ["dismissEndedPrompt", "#skipBreakBtn"]]) {
        await answer(action, "hold");
        await popup.locator(button).click(); await popup.waitForTimeout(100);
        assert.equal(await promptShown(), true, `${action} waiting`);
        await popup.evaluate(() => window.heldReplies[0]({ error: "storage" })); await popup.waitForTimeout(200);
        assert.equal(await promptShown(), true, `${action} refused`);
        assert.equal(await running(), false);
      }
      await answer("none", null);
      await popup.locator("#skipBreakBtn").click(); await popup.waitForTimeout(200);
      assert.equal(await promptShown(), false, "skipped");
      await options.evaluate(() => chrome.storage.local.remove(["autoStartBreaks", "showBreakButton", "ft_work_session_ended"]));
    });
    const dialogs = [];
    options.on("dialog", async dialog => { dialogs.push(dialog.message()); await dialog.accept(); });
    for (const value of [0, 77, null, "77", -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) await check(`review snooze backup ${JSON.stringify(value)}`, async () => {
      await fresh(); await set({ reviewNextBlock: value });
      const downloaded = options.waitForEvent("download"); await options.locator("#exportData").click();
      const download = await downloaded;
      const file = path.join(profile, "backup.json"); await download.saveAs(file);
      await set({ reviewNextBlock: 999 }); const firstDialog = dialogs.length;
      await options.locator("#importFile").setInputFiles(file); await options.waitForTimeout(1200);
      const stored = (await options.evaluate(() => chrome.storage.local.get("reviewNextBlock"))).reviewNextBlock;
      const valid = value === null || value === 77 || value === 0;
      assert.equal(stored, valid ? value : 999);
      assert.ok(dialogs.slice(firstDialog).some(message => valid ? /successfully/i.test(message) : /invalid/i.test(message)));
    });
    assert.deepEqual(errors, [], "extension UI runtime errors");
  } finally {
    await context.close();
    fs.rmSync(profile, { recursive: true, force: true });
    if (!suppliedBuild) fs.rmSync(path.join(root, ".tmp/ui-state-build"), { recursive: true, force: true });
  }
  assert.deepEqual(failures, [], "UI state regression failures");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
