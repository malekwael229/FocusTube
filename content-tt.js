const TikTok = {
  initialized: false,
  observer: null,
  pendingMutationTask: null,
  currentMode: "strict",
  init: function () {
    if (this.initialized) return;
    Utils.ensureBody(() => this._start());
  },
  _start: function () {
    if (this.initialized) return;
    if (!Utils.isExtensionEnabled()) return;
    this.initialized = true;
    document.body.classList.add("ft-platform-tt");
    this.ensureObservers();
    window.addEventListener("popstate", () => this.runChecks());
    chrome.storage.onChanged.addListener((changes) => {
      if (
        changes.platformSettings ||
        changes.focusMode ||
        changes.ft_timer_end ||
        changes.ft_timer_type ||
        changes.popup_visible_tt ||
        changes.restrictHiddenPlatforms ||
        changes.visualHideHiddenPlatforms
      ) {
        this.runChecks();
      }
    });
    FTEvents.addEventListener("ft-settings-changed", () => this.runChecks());
    this.runChecks();
  },
  ensureObservers: function () {
    if (!document.body) return;
    if (!this.observer) {
      this.observer = Utils.trackObserver(
        new MutationObserver(() => this.scheduleMutationCheck()),
      );
      this.observer.observe(document.body, { childList: true, subtree: true });
    }
  },
  disable: function () {
    if (this.pendingMutationTask !== null) {
      clearTimeout(this.pendingMutationTask);
      this.pendingMutationTask = null;
    }
    UI.remove();
    if (this.observer) this.observer.disconnect();
    this.observer = null;
  },
  scheduleMutationCheck: function () {
    if (this.pendingMutationTask !== null) return;
    this.pendingMutationTask = setTimeout(() => {
      this.pendingMutationTask = null;
      this.runChecks();
    }, 0);
  },
  enable: function () {
    if (!document.body) return;
    document.body.classList.add("ft-platform-tt");
    this.ensureObservers();
    this.runChecks();
  },
  runChecks: function () {
    if (!Utils.isExtensionEnabled()) {
      UI.remove();
      return;
    }
    const path = window.location.pathname;
    const routePath = this.normalizePath(path);
    const warnScope = this.getWarnScope(routePath);
    let action = "none";
    let reason = "";
    if (
      CONFIG.platformSettings.tt === "strict" &&
      this.currentMode !== "strict"
    ) {
      Utils.clearSession();
    }
    this.currentMode = CONFIG.platformSettings.tt;
    if (this.isSafePage(routePath)) {
      if (Utils.isSessionAllowed("tt")) Utils.clearSession();
      action = "remove";
      reason = "safe page";
      UI.remove();
    } else if (Utils.isSessionAllowed("tt", warnScope) && !FocusState.isWork) {
      action = "allow";
      reason = "session allowed";
      UI.remove();
    } else if (this.isBlockablePath(routePath)) {
      if (FocusState.isBreak) {
        action = "remove";
        reason = "break timer";
        UI.remove();
      } else if (FocusState.isWork) {
        action = "block";
        reason = "work timer";
        this.block(true);
      } else if (
        CONFIG.platformSettings.tt === "strict"
      ) {
        action = "strict";
        reason = "strict mode";
        this.block(true);
      } else if (
        CONFIG.platformSettings.tt === "warn"
      ) {
        action = "warn";
        reason = "warn mode";
        this.block(false, warnScope);
      } else {
        action = "allow";
        reason = "allow/passive mode";
        UI.remove();
      }
    } else {
      action = "remove";
      reason = "non-blockable path";
      UI.remove();
    }
    Utils.debugLog("tt", {
      path,
      mode: this.currentMode,
      isWork: FocusState.isWork,
      isBreak: FocusState.isBreak,
      sessionAllowed: Utils.isSessionAllowed("tt", warnScope),
      action,
      reason,
    });
  },
  // Mobile TikTok keeps messages at /inbox and redirects /messages to the feed,
  // which is blocked too.
  isMobileLayout: function () {
    return /Mobile/.test(navigator.userAgent);
  },
  openMessages: function () {
    window.location.href = this.isMobileLayout()
      ? "https://www.tiktok.com/inbox"
      : "https://www.tiktok.com/messages";
  },
  leave: function () {
    if (!this.isMobileLayout() || window.history.length < 2) {
      this.openMessages();
      return;
    }
    const from = window.location.href;
    window.history.back();
    // Going back can take a while to load. If it led nowhere, or to another
    // blocked page, fall back to messages.
    setTimeout(() => {
      const path = this.normalizePath(window.location.pathname);
      if (window.location.href === from || this.isBlockablePath(path)) {
        this.openMessages();
      }
    }, 3000);
  },
  normalizePath: function (path) {
    const normalized = (path || "/").replace(/\/+$/, "") || "/";
    const locale = normalized.match(/^\/[a-z]{2}(?:-[a-z]{2})?(?=\/|$)/i);
    if (!locale) return normalized;
    return normalized.slice(locale[0].length) || "/";
  },
  isSafePage: function (path) {
    path = this.normalizePath(path);
    return (
      path.startsWith("/messages") ||
      path === "/inbox" ||
      path.startsWith("/upload") ||
      path.startsWith("/settings") ||
      path.startsWith("/feedback") ||
      path.startsWith("/coin")
    );
  },
  isBlockablePath: function (path) {
    path = this.normalizePath(path);
    return (
      path === "/" ||
      path.startsWith("/foryou") ||
      path.startsWith("/following") ||
      path.startsWith("/friends") ||
      path.startsWith("/explore") ||
      path.includes("/live") ||
      path.startsWith("/search") ||
      path.includes("/video/") ||
      path.includes("/photo/")
    );
  },
  getWarnScope: function (path) {
    path = this.normalizePath(path);
    if (path === "/" || path.startsWith("/foryou")) return "foryou";
    if (path.startsWith("/following")) return "following";
    if (path.startsWith("/friends")) return "friends";
    if (path.startsWith("/explore")) return "explore";
    if (path.startsWith("/search")) return "search";
    if (path.includes("/live")) return "live";
    if (path.includes("/video/")) return "video";
    if (path.includes("/photo/")) return "photo";
    return path.split("/").filter(Boolean)[0] || "home";
  },
  block: function (isForced, warnScope) {
    if (!isForced && Utils.isSessionAllowed("tt", warnScope)) return;
    const mode = isForced ? "strict" : CONFIG.platformSettings.tt;
    UI.create(
      mode,
      "tt",
      () => {
        Utils.unlockVideo({ unmute: true });
        this.runChecks();
      },
      () => this.leave(),
      { scope: warnScope },
    );
  },
};
if (Site.isTT()) {
  if (window.__ftSettingsReady) TikTok.init();
  else FTEvents.addEventListener("ft-settings-ready", () => TikTok.init());
  Utils.registerLifecycle({
    onDisable: () => TikTok.disable(),
    onEnable: () => {
      if (!Utils.isExtensionEnabled()) return;
      if (!TikTok.initialized) TikTok.init();
      else TikTok.enable();
    },
  });
}
