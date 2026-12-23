(function () {
  "use strict";

  const { ids, get, granted } = globalThis.FT_PLATFORMS;
  const SCRIPT_PREFIX = "focustube-";
  const CSS_FILES = ["content.css"];
  const scriptFiles = (id) => ["i18n.js", "content-common.js", `content-${id}.js`];

  function call(api, method, ...args) {
    return new Promise((resolve, reject) => {
      api[method](...args, (result) => {
        const error = chrome.runtime.lastError;
        if (error) reject(new Error(error.message));
        else resolve(result);
      });
    });
  }

  // Overlapping runs would register the same script twice, which the browser rejects.
  let queue = Promise.resolve();
  function enqueue(task) {
    queue = queue.then(task).catch((error) => {
      console.error("FocusTube site access update failed", error.message);
    });
    return queue;
  }

  async function syncScripts() {
    const wanted = (await granted()).map((id) => SCRIPT_PREFIX + id);
    const registered = (await call(chrome.scripting, "getRegisteredContentScripts"))
      .map((script) => script.id);
    const stale = registered.filter((id) => !wanted.includes(id));
    if (stale.length) await call(chrome.scripting, "unregisterContentScripts", { ids: stale });
    const missing = wanted.filter((id) => !registered.includes(id));
    if (!missing.length) return;
    await call(chrome.scripting, "registerContentScripts", missing.map((scriptId) => {
      const id = scriptId.slice(SCRIPT_PREFIX.length);
      const { origins, excludeMatches } = get(id);
      return {
        id: scriptId,
        matches: origins,
        ...(excludeMatches ? { excludeMatches } : {}),
        css: CSS_FILES,
        js: scriptFiles(id),
        runAt: "document_start",
      };
    }));
  }

  function tellTab(tabId, isGranted, platformIds) {
    return call(chrome.tabs, "sendMessage", tabId, {
      action: "SITE_ACCESS",
      granted: isGranted,
      domains: platformIds.map((id) => get(id).domain),
    }).then((response) => response?.status === "received", () => false);
  }

  async function startInOpenTabs(platformIds) {
    for (const id of platformIds) {
      const { origins, excludeMatches } = get(id);
      const tabs = await call(chrome.tabs, "query", { url: origins });
      const excluded = excludeMatches
        ? (await call(chrome.tabs, "query", { url: excludeMatches })).map((tab) => tab.id)
        : [];
      for (const tab of tabs) {
        // Injecting a second copy would fail, so a tab that still answers is only switched on.
        if (excluded.includes(tab.id) || (await tellTab(tab.id, true, [id]))) continue;
        const target = { tabId: tab.id };
        try {
          await call(chrome.scripting, "insertCSS", { target, files: CSS_FILES });
          await call(chrome.scripting, "executeScript", { target, files: scriptFiles(id) });
        } catch (_error) {
          // Discarded and error pages cannot take scripts; they load normally on the next visit.
        }
      }
    }
  }

  async function stopInOpenTabs() {
    const allowed = await granted();
    const removed = ids.filter((id) => !allowed.includes(id));
    // A tab's address is unreadable once access is gone, so every tab checks its own.
    const tabs = await call(chrome.tabs, "query", {});
    await Promise.all(tabs.map((tab) => tellTab(tab.id, false, removed)));
  }

  chrome.permissions.onAdded.addListener(({ origins = [] }) => {
    enqueue(syncScripts);
    enqueue(async () => {
      const allowed = await granted();
      await startInOpenTabs(allowed.filter((id) =>
        origins.some((origin) => origin.includes(get(id).domain))));
    });
  });

  chrome.permissions.onRemoved.addListener(() => {
    enqueue(syncScripts);
    enqueue(stopInOpenTabs);
  });

  chrome.runtime.onInstalled.addListener(({ reason }) => {
    if (reason === "install") {
      enqueue(async () => {
        if ((await granted()).length) return;
        await call(chrome.tabs, "create", { url: chrome.runtime.getURL("welcome.html") });
      });
    }
    // Firefox drops the old version's scripts from open tabs during an update.
    if (reason === "update" && chrome.runtime.getURL("").startsWith("moz-extension:")) {
      enqueue(async () => startInOpenTabs(await granted()));
    }
  });

  enqueue(syncScripts);
})();
