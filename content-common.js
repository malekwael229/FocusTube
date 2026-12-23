const Site = {
  matchesHostname: (hostname, domain) =>
    hostname === domain || hostname.endsWith(`.${domain}`),
  isYT: () => Site.matchesHostname(location.hostname, "youtube.com"),
  isIG: () => Site.matchesHostname(location.hostname, "instagram.com"),
  isTT: () => Site.matchesHostname(location.hostname, "tiktok.com"),
  isFB: () => Site.matchesHostname(location.hostname, "facebook.com"),
  isLI: () => Site.matchesHostname(location.hostname, "linkedin.com"),
  isRD: () => location.hostname === "reddit.com" || location.hostname === "www.reddit.com",
};
const ftMessage = (key, substitutions) =>
  globalThis.FT_I18N?.message(key, substitutions) || "";
const localizeOwnedRoot = (element) => globalThis.FT_I18N?.applyDirection(element);
const { hideOptions, isOn, bySite, timer: readTimer, siteMode } = globalThis.FT_SETTINGS;
// The part of CONFIG that comes straight from storage.
function storedConfig(stored) {
  return {
    storedEnabled: isOn(stored, "ft_enabled"),
    isFocusMode: isOn(stored, "focusMode"),
    isDarkMode: isOn(stored, "darkMode"),
    platformSettings: bySite((site) => siteMode(stored, site)),
    popupVisibility: bySite((site) => isOn(stored, `popup_visible_${site}`)),
    visualHideHidden: isOn(stored, "visualHideHiddenPlatforms"),
    visualHiding: Object.fromEntries(hideOptions.map(({ key, name }) => [name, isOn(stored, key)])),
    timer: { end: stored.ft_timer_end, type: stored.ft_timer_type },
  };
}
const CONFIG = {
  ...storedConfig({}),
  extensionEnabled: true,
  siteAccess: true,
  session: {
    allowUntil: 0,
    platform: null,
    scope: null,
  },
};
// A plain object because Firefox content scripts do not call EventTarget listeners
// for events dispatched from the same script.
const FTEvents = {
  listeners: {},
  addEventListener: function (type, listener, options = {}) {
    if (!this.listeners[type]) this.listeners[type] = [];
    this.listeners[type].push({ listener, once: options.once === true });
  },
  dispatchEvent: function (event) {
    const entries = this.listeners[event.type] || [];
    this.listeners[event.type] = entries.filter((entry) => !entry.once);
    entries.forEach(({ listener }) => {
      try {
        listener(event);
      } catch (error) {
        // One failing listener must not stop the others, as with EventTarget.
        console.error("FocusTube listener failed", error);
      }
    });
    return true;
  },
};
const FocusState = {
  get isWork() {
    return CONFIG.extensionEnabled !== false && this.timer.isWork;
  },
  get isBreak() {
    return CONFIG.extensionEnabled !== false && this.timer.isBreak;
  },
  get timer() {
    return readTimer({ ft_timer_end: CONFIG.timer.end, ft_timer_type: CONFIG.timer.type });
  },
  get shouldBlock() {
    if (CONFIG.extensionEnabled === false) return false;
    return this.isWork || (CONFIG.isFocusMode && !this.isBreak);
  },
};
const Utils = {
  intervals: [],
  observers: [],
  videoLockInterval: null,
  mediaResumeToken: 0,
  _mediaState: new WeakMap(),
  _mediaElements: new Set(),
  _debugEnabled: false,
  _lastDebugState: {},
  _disableHandlers: [],
  _enableHandlers: [],
  _statKeys: null,
  _inlineStyleCache: new WeakMap(),
  _inlineStyleElements: new Set(),
  isDebugEnabled: function () {
    return this._debugEnabled;
  },
  reportError: function (context, error) {
    if (this._debugEnabled && typeof console !== "undefined") {
      console.debug(`[FocusTube] ${context}`, error);
    }
  },
  isExtensionEnabled: function () {
    return CONFIG.extensionEnabled !== false && this.isRuntimeAlive();
  },
  isRuntimeAlive: function () {
    try {
      return Boolean(chrome.runtime?.id);
    } catch (e) {
      return false;
    }
  },
  _badgeSeq: 0,
  createBadge: function (className) {
    const namespace = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(namespace, "svg");
    svg.setAttribute("viewBox", "0 0 128 128");
    svg.setAttribute("aria-hidden", "true");
    if (className) svg.setAttribute("class", className);

    this._badgeSeq += 1;
    const gradientId = `ft-badge-gradient-${this._badgeSeq}`;
    const defs = document.createElementNS(namespace, "defs");
    const gradient = document.createElementNS(namespace, "linearGradient");
    gradient.setAttribute("id", gradientId);
    gradient.setAttribute("x1", "100%");
    gradient.setAttribute("y1", "0%");
    gradient.setAttribute("x2", "0%");
    gradient.setAttribute("y2", "100%");
    [
      ["0%", "#0969db"],
      ["100%", "#06cecb"],
    ].forEach(([offset, color]) => {
      const stop = document.createElementNS(namespace, "stop");
      stop.setAttribute("offset", offset);
      stop.setAttribute("stop-color", color);
      gradient.appendChild(stop);
    });
    defs.appendChild(gradient);
    svg.appendChild(defs);

    const plate = document.createElementNS(namespace, "rect");
    plate.setAttribute("x", "9");
    plate.setAttribute("y", "9");
    plate.setAttribute("width", "110");
    plate.setAttribute("height", "110");
    plate.setAttribute("rx", "44");
    plate.setAttribute("fill", `url(#${gradientId})`);
    svg.appendChild(plate);

    [
      [6.35, 0.7],
      [11.2, 1.6],
      [17.8, 2.4],
      [27.45, 3.5],
    ].forEach(([radius, width]) => {
      const ring = document.createElementNS(namespace, "circle");
      ring.setAttribute("cx", "64");
      ring.setAttribute("cy", "64");
      ring.setAttribute("r", String(radius));
      ring.setAttribute("fill", "none");
      ring.setAttribute("stroke", "#fff");
      ring.setAttribute("stroke-width", String(width));
      svg.appendChild(ring);
    });
    return svg;
  },
  shouldApplyVisualHiding: function (platform) {
    if (!platform) return true;
    if (CONFIG.visualHideHidden) return true;
    if (!CONFIG.popupVisibility) return true;
    return CONFIG.popupVisibility[platform] !== false;
  },
  registerLifecycle: function ({ onDisable, onEnable }) {
    if (typeof onDisable === "function") this._disableHandlers.push(onDisable);
    if (typeof onEnable === "function") this._enableHandlers.push(onEnable);
  },
  trackObserver: function (observer) {
    if (observer && !this.observers.includes(observer)) this.observers.push(observer);
    return observer;
  },
  untrackObserver: function (observer) {
    this.observers = this.observers.filter((tracked) => tracked !== observer);
  },
  disconnectObservers: function () {
    this.observers.forEach((observer) => {
      try {
        observer.disconnect();
      } catch (e) {
        this.reportError("disconnecting observer", e);
      }
    });
    this.observers = [];
  },
  clearIntervals: function () {
    this.intervals.forEach((id) => clearInterval(id));
    this.intervals = [];
    if (this.videoLockInterval) {
      clearInterval(this.videoLockInterval);
      this.videoLockInterval = null;
    }
    this.mediaResumeToken += 1;
  },
  clearInjectedStyles: function () {
    document
      .querySelectorAll(
        'style[data-ft-style], style[id^="ft-style"], style#ft-style',
      )
      .forEach((el) => el.remove());
  },
  clearInjectedElements: function () {
    const ids = [
      "focus-tube-warning-overlay",
      "ft-toast",
    ];
    ids.forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.remove();
    });
    document
      .querySelectorAll(
        ".focus-tube-warning, .ft-stories-overlay, .ft-linkedin-overlay, .ft-ig-stub, .ft-li-stub",
      )
      .forEach((el) => el.remove());
  },
  setInlineStyle: function (el, prop, value, priority) {
    if (!el || !prop) return;
    let cache = this._inlineStyleCache.get(el);
    if (!cache) {
      cache = {};
      this._inlineStyleCache.set(el, cache);
    }
    if (!cache[prop]) {
      cache[prop] = {
        value: el.style.getPropertyValue(prop),
        priority: el.style.getPropertyPriority(prop),
      };
    }
    if (value === null) {
      el.style.removeProperty(prop);
    } else {
      el.style.setProperty(prop, value, priority || "");
    }
    this._inlineStyleElements.add(el);
  },
  restoreInlineStyle: function (el, prop) {
    if (!el || !prop) return;
    const cache = this._inlineStyleCache.get(el);
    if (!cache || !cache[prop]) return;
    const prior = cache[prop];
    if (prior.value === "") el.style.removeProperty(prop);
    else el.style.setProperty(prop, prior.value, prior.priority || "");
    delete cache[prop];
    if (Object.keys(cache).length === 0) {
      this._inlineStyleCache.delete(el);
      this._inlineStyleElements.delete(el);
    }
  },
  restoreInlineStyles: function (el) {
    const restoreAll = (target) => {
      const cache = this._inlineStyleCache.get(target);
      if (!cache) return;
      Object.keys(cache).forEach((prop) => {
        const prior = cache[prop];
        if (prior.value === "") target.style.removeProperty(prop);
        else target.style.setProperty(prop, prior.value, prior.priority || "");
      });
      this._inlineStyleCache.delete(target);
      this._inlineStyleElements.delete(target);
    };
    if (el) restoreAll(el);
    else {
      this._inlineStyleElements.forEach((target) => restoreAll(target));
      this._inlineStyleElements.clear();
    }
  },
  pruneDetachedElements: function (set) {
    if (!set || typeof set.forEach !== "function") return;
    set.forEach((el) => {
      if (!el || !el.isConnected) {
        set.delete(el);
        this._inlineStyleCache.delete(el);
        this._inlineStyleElements.delete(el);
      }
    });
  },
  hideElement: function (el) {
    if (!el) return;
    el.classList.add("ft-hidden");
  },
  showElement: function (el) {
    if (!el) return;
    el.classList.remove("ft-hidden");
  },
  clearHiddenElements: function () {
    document.querySelectorAll(".ft-hidden").forEach((el) => {
      el.classList.remove("ft-hidden");
    });
  },
  clearBodyClasses: function () {
    if (document.body) {
      [...document.body.classList].forEach((cls) => {
        if (cls === "focus-mode-active" || cls.startsWith("ft-")) {
          document.body.classList.remove(cls);
        }
      });
    }
    if (document.documentElement) {
      [...document.documentElement.classList].forEach((cls) => {
        if (cls.startsWith("ft-")) {
          document.documentElement.classList.remove(cls);
        }
      });
    }
  },
  disableExtension: function () {
    this.unlockVideo();
    this.clearIntervals();
    this.disconnectObservers();
    this.clearInjectedStyles();
    this.clearInjectedElements();
    this.restoreInlineStyles();
    this.clearHiddenElements();
    this.clearBodyClasses();
    this.clearSession();
    if (typeof UI !== "undefined") UI.remove();
    this._disableHandlers.forEach((handler) => {
      try {
        handler();
      } catch (e) {
        this.reportError("disabling platform", e);
      }
    });
  },
  enableExtension: function () {
    this._enableHandlers.forEach((handler) => {
      try {
        handler();
      } catch (e) {
        this.reportError("enabling platform", e);
      }
    });
    this.ensureBody(() => {
      if (!this.isExtensionEnabled()) return;
      this.toggleFocusClass(CONFIG.isFocusMode);
      this.applyVisualHidingClasses();
    });
  },
  debugLog: function (platform, payload) {
    if (!this._debugEnabled) return;
    const key = platform + JSON.stringify(payload);
    if (this._lastDebugState[platform] === key) return;
    this._lastDebugState[platform] = key;
  },
  ensureBody: function (callback) {
    if (document.body) {
      callback();
      return;
    }
    const observer = new MutationObserver((mutations, obs) => {
      if (document.body) {
        obs.disconnect();
        this.untrackObserver(obs);
        callback();
      }
    });
    this.trackObserver(observer);
    observer.observe(document.documentElement, { childList: true });
  },
  setSafeInterval: function (callback, ms) {
    const id = setInterval(() => {
      if (!this.isRuntimeAlive()) {
        clearInterval(id);
        return;
      }
      callback();
    }, ms);
    this.intervals.push(id);
    return id;
  },
  // "Watch Anyway" counts only outside a work timer, which blocks everything.
  isSessionAllowed: function (platform, scope) {
    return (
      CONFIG.session.allowUntil &&
      CONFIG.session.allowUntil > Date.now() &&
      !FocusState.isWork &&
      CONFIG.session.platform === platform &&
      (scope === undefined || CONFIG.session.scope === scope)
    );
  },
  clearSession: function () {
    CONFIG.session.allowUntil = 0;
    CONFIG.session.platform = null;
    CONFIG.session.scope = null;
    if (this.isRuntimeAlive()) chrome.storage.local.remove("session");
  },
  setAllowWindow: function (platform, scope) {
    CONFIG.session.allowUntil = Number.MAX_SAFE_INTEGER;
    CONFIG.session.platform = platform;
    CONFIG.session.scope = scope || null;
    if (this.isRuntimeAlive()) chrome.storage.local.remove("session");
  },
  markKick: function (platform, done) {
    const finish = typeof done === "function" ? done : () => {};
    if (!platform || !this.isRuntimeAlive()) {
      finish();
      return;
    }
    chrome.storage.local.set({ [`ft_${platform}_kicked_at`]: Date.now() }, () => {
      finish();
    });
  },
  consumeKick: function (platform, callback) {
    const showNotice = () => {
      if (typeof callback === "function") callback();
    };
    if (!platform || !this.isRuntimeAlive()) return;
    const key = `ft_${platform}_kicked_at`;
    chrome.storage.local.get([key], (res) => {
      if (chrome.runtime.lastError) return;
      const kickedAt = Number(res[key] || 0);
      if (kickedAt) chrome.storage.local.remove(key);
      if (kickedAt && Date.now() - kickedAt < 60000) showNotice();
    });
  },
  logStat: function (key) {
    if (window !== window.top) return;
    if (key) {
      if (!this._statKeys) this._statKeys = {};
      if (this._statKeys[key]) return;
      this._statKeys[key] = true;
    } else {
      const now = Date.now();
      if (this._lastLog && now - this._lastLog < 2000) return;
      this._lastLog = now;
    }
    try {
      chrome.runtime.sendMessage({ action: "incrementStat", amount: 1 }, () => {
        void chrome.runtime.lastError;
      });
    } catch (e) {
      this.reportError("sending stat increment", e);
    }
  },
  clearStatKeys: function () {
    this._statKeys = null;
  },
  applyVisualHidingClasses: function () {
    if (!document.body) return;
    if (!this.isExtensionEnabled()) {
      this.clearBodyClasses();
      return;
    }
    const active = FocusState.shouldBlock;
    const hiding = CONFIG.visualHiding;
    const toggle = (site, name, on) => document.body.classList.toggle(
      `ft-hide-${site}-${name}`,
      Boolean(active && on && this.shouldApplyVisualHiding(site)),
    );
    toggle("ig", "stories", hiding.igStories);
    toggle("ig", "reels-nav", hiding.igReelsNav);
    toggle("ig", "suggested", hiding.igSuggested);
    toggle("fb", "stories", hiding.fbStories);
    toggle("yt", "shorts-nav", hiding.ytShortsNav);
    toggle("yt", "shorts-shelves", hiding.ytShortsShelves);
    toggle("li", "feed", hiding.liFeed);
    toggle("li", "addfeed", hiding.liAddFeed);
    toggle("li", "suggested", hiding.liSuggested || hiding.liActivity);
  },
  hushMedia: function (element) {
    // Hiding a video does not stop it, and sites restart it when they re-render.
    element.querySelectorAll("video, audio").forEach((media) => {
      try {
        if (!media.paused) media.pause();
      } catch (_error) {
        // A video that is being removed cannot be paused, and does not need to be.
      }
    });
  },
  lockVideo: function () {
    if (this.videoLockInterval) clearInterval(this.videoLockInterval);
    const lockToken = ++this.mediaResumeToken;
    const performLock = () => {
      if (lockToken !== this.mediaResumeToken) return;
      if (!document.getElementById(UI.overlayId)) {
        Utils.unlockVideo();
        return;
      }
      this._mediaElements.forEach((el) => {
        if (!el.isConnected) {
          this._mediaState.delete(el);
          this._mediaElements.delete(el);
        }
      });
      document.querySelectorAll("video, audio").forEach((el) => {
        if (!this._mediaState.has(el)) {
          this._mediaState.set(el, {
            volume: el.volume,
            muted: el.muted,
            paused: el.paused,
            currentTime: el.currentTime,
          });
          this._mediaElements.add(el);
        }
        if (!el.paused || el.volume > 0 || !el.muted) {
          el.pause();
          el.muted = true;
          el.volume = 0;
          try {
            el.currentTime = 0;
          } catch (e) {
            this.reportError("resetting media position", e);
          }
        }
      });
    };
    performLock();
    this.videoLockInterval = setInterval(performLock, 350);
  },
  isVisibleVideo: function (video) {
    if (!video || video.tagName !== "VIDEO" || !video.isConnected) return false;
    try {
      const style = window.getComputedStyle(video);
      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        style.opacity === "0"
      ) {
        return false;
      }
      const rect = video.getBoundingClientRect();
      const viewportWidth =
        window.innerWidth || document.documentElement.clientWidth;
      const viewportHeight =
        window.innerHeight || document.documentElement.clientHeight;
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        rect.bottom > 0 &&
        rect.right > 0 &&
        rect.top < viewportHeight &&
        rect.left < viewportWidth
      );
    } catch (e) {
      return false;
    }
  },
  chooseVisibleVideo: function (preferredVideo) {
    if (this.isVisibleVideo(preferredVideo)) return preferredVideo;
    const videos = Array.from(document.querySelectorAll("video"));
    const visibleVideos = videos.filter((video) => this.isVisibleVideo(video));
    if (!visibleVideos.length) return null;
    return visibleVideos.sort((a, b) => {
      const aRect = a.getBoundingClientRect();
      const bRect = b.getBoundingClientRect();
      const aArea = aRect.width * aRect.height;
      const bArea = bRect.width * bRect.height;
      return bArea - aArea;
    })[0];
  },
  resumeMedia: function (options = {}) {
    const resumeToken = options.resumeToken;
    if (resumeToken && resumeToken !== this.mediaResumeToken) return;
    if (options.singleVideo) {
      const activeVideo = this.chooseVisibleVideo(options.preferredVideo);
      document.querySelectorAll("video, audio").forEach((el) => {
        if (el !== activeVideo) el.pause();
      });
      if (activeVideo) {
        if (options.unmute) {
          activeVideo.muted = false;
          if (activeVideo.volume === 0) activeVideo.volume = 1;
        }
        const playPromise = activeVideo.play();
        if (playPromise && playPromise.catch) {
          playPromise.catch((error) => this.reportError("resuming visible media", error));
        }
      }
      return;
    }
    document.querySelectorAll("video, audio").forEach((el) => {
      if (options.unmute) {
        el.muted = false;
        if (el.volume === 0) el.volume = 1;
      }
      const playPromise = el.play();
      if (playPromise && playPromise.catch) {
        playPromise.catch((error) => this.reportError("resuming media", error));
      }
    });
  },
  unlockVideo: function (options = {}) {
    this.mediaResumeToken += 1;
    if (this.videoLockInterval) {
      clearInterval(this.videoLockInterval);
      this.videoLockInterval = null;
    }
    const trackedMedia = Array.from(this._mediaElements);
    if (trackedMedia.length) {
      const preferredVideo = options.forcePlay
        ? this.isVisibleVideo(options.preferredVideo)
          ? options.preferredVideo
          : this.chooseVisibleVideo(
              trackedMedia.find((el) => this.isVisibleVideo(el)),
            )
        : null;
      this._mediaElements.forEach((el) => {
        const state = this._mediaState.get(el);
        if (!state) return;
        el.muted = options.unmute ? false : state.muted;
        if (typeof state.volume === "number") {
          el.volume = options.unmute && state.volume === 0 ? 1 : state.volume;
        } else if (options.unmute && el.volume === 0) {
          el.volume = 1;
        }
        if (typeof state.currentTime === "number") {
          try {
            el.currentTime = state.currentTime;
          } catch (e) {
            this.reportError("restoring media position", e);
          }
        }
        if (options.forcePlay) {
          el.pause();
        } else if (!state.paused) {
          const playPromise = el.play();
          if (playPromise && playPromise.catch) {
            playPromise.catch((error) => this.reportError("restoring media playback", error));
          }
        }
        this._mediaState.delete(el);
      });
      this._mediaElements.clear();
      if (options.forcePlay) {
        const resumeToken = this.mediaResumeToken;
        this.resumeMedia({
          ...options,
          singleVideo: true,
          preferredVideo,
          resumeToken,
        });
        setTimeout(
          () =>
            this.resumeMedia({
              ...options,
              singleVideo: true,
              preferredVideo,
              resumeToken,
            }),
          250,
        );
        setTimeout(
          () =>
            this.resumeMedia({
              ...options,
              singleVideo: true,
              preferredVideo,
              resumeToken,
            }),
          1000,
        );
      }
    } else if (options.forcePlay) {
      const resumeToken = this.mediaResumeToken;
      this.resumeMedia({
        ...options,
        singleVideo: true,
        resumeToken,
      });
      setTimeout(
        () =>
          this.resumeMedia({
            ...options,
            singleVideo: true,
            resumeToken,
          }),
        250,
      );
      setTimeout(
        () =>
          this.resumeMedia({
            ...options,
            singleVideo: true,
            resumeToken,
          }),
        1000,
      );
    }
  },
  toggleFocusClass: function (isActive) {
    if (!document.body) return;
    if (!this.isExtensionEnabled()) {
      document.body.classList.remove("focus-mode-active");
      return;
    }
    if (isActive) document.body.classList.add("focus-mode-active");
    else document.body.classList.remove("focus-mode-active");
  },
};
const UI = {
  overlayId: "focus-tube-warning-overlay",
  persistenceObserver: null,
  isOverlayNeeded: false,
  create: function (type, platform, onAllow, onBack, options = {}) {
    if (!Utils.isExtensionEnabled()) return;
    const nextScope = options.scope || "";
    const existingOverlay = document.getElementById(this.overlayId);
    if (existingOverlay) {
      const sameOverlay =
        existingOverlay.dataset.ftType === type &&
        existingOverlay.dataset.ftPlatform === platform &&
        (existingOverlay.dataset.ftScope || "") === nextScope;
      if (!sameOverlay) {
        this.remove();
      } else {
        this.updateTheme();
        if (!this.persistenceObserver)
          this.startPersistence(type, platform, onAllow, onBack, options);
        return;
      }
    }
    this.isOverlayNeeded = true;
    Utils.logStat("overlay:" + platform);
    const overlay = document.createElement("div");
    overlay.id = this.overlayId;
    overlay.className = "focus-tube-warning";
    overlay.dataset.ftType = type;
    overlay.dataset.ftPlatform = platform;
    overlay.dataset.ftScope = nextScope;
    localizeOwnedRoot(overlay);
    if (CONFIG.isDarkMode) overlay.classList.add("dark");
    overlay.style.cssText =
      "position: fixed !important; top: 0 !important; left: 0 !important; width: 100vw !important; height: 100vh !important; background: rgba(0,0,0,0.96) !important; display: flex !important; justify-content: center !important; align-items: center !important; z-index: 2147483647 !important; isolation: isolate !important;";
    const target = document.body || document.documentElement;
    const card = document.createElement("div");
    card.className = "focus-tube-card";
    const badge = Utils.createBadge("focus-tube-icon-img");
    const headerText = ftMessage(
      type === "strict" ? "overlayStrictModeActive" : "overlayDistractionBlocked",
    );
    const h1 = document.createElement("h1");
    h1.textContent = headerText;
    const btnGroup = document.createElement("div");
    btnGroup.className = "focus-tube-btn-group";
    const backBtn = document.createElement("button");
    backBtn.className = "focus-tube-btn focus-tube-btn-primary";
    backBtn.textContent = ftMessage("goBack");
    backBtn.onclick = onBack;
    btnGroup.appendChild(backBtn);
    if (type === "warn") {
      const watchBtn = document.createElement("button");
      watchBtn.className = "focus-tube-btn focus-tube-btn-secondary";
      watchBtn.textContent = ftMessage("watchAnyway");
      watchBtn.style.opacity = "0.5";
      watchBtn.style.cursor = "not-allowed";
      watchBtn.disabled = true;
      setTimeout(() => {
        if (watchBtn) {
          watchBtn.style.opacity = "1";
          watchBtn.style.cursor = "pointer";
          watchBtn.disabled = false;
        }
      }, 3000);
      watchBtn.onclick = () => {
        if (watchBtn.disabled) return;
        const shouldUnmute = ["tt", "ig"].includes(platform);
        Utils.setAllowWindow(platform, options.scope);
        this.remove({
          unmuteMedia: shouldUnmute,
          forcePlayMedia: true,
        });
        onAllow();
      };
      btnGroup.appendChild(watchBtn);
    }
    if (options.onMessages) {
      const msgBtn = document.createElement("button");
      msgBtn.className = "focus-tube-btn focus-tube-btn-secondary";
      msgBtn.textContent = ftMessage("goToMessages");
      msgBtn.onclick = options.onMessages;
      btnGroup.appendChild(msgBtn);
    }
    card.appendChild(badge);
    card.append(h1, btnGroup);
    overlay.appendChild(card);
    target.appendChild(overlay);
    this.startPersistence(type, platform, onAllow, onBack, options);
    if (!Site.isIG() && document.body) {
      document.body.classList.add("ft-scroll-lock");
      document.documentElement.classList.add("ft-scroll-lock");
    }
  },
  startPersistence: function (type, platform, onAllow, onBack, options = {}) {
    if (this.persistenceObserver) this.persistenceObserver.disconnect();
    const target = document.body || document.documentElement;
    this.persistenceObserver = new MutationObserver((mutations) => {
      if (!this.isOverlayNeeded) {
        this.persistenceObserver.disconnect();
        this.persistenceObserver = null;
        return;
      }
      let removed = false;
      for (const mutation of mutations) {
        if (mutation.removedNodes.length) {
          for (const node of mutation.removedNodes) {
            if (
              node.id === this.overlayId ||
              (node.querySelector && node.querySelector(`#${this.overlayId}`))
            ) {
              removed = true;
              break;
            }
          }
        }
      }
      if (removed || !document.getElementById(this.overlayId)) {
        if (Utils.isExtensionEnabled()) {
          this.create(type, platform, onAllow, onBack, options);
        }
      }
    });
    this.persistenceObserver.observe(target, { childList: true });
    if (Site.isTT() || Site.isFB() || type === "warn") Utils.lockVideo();
  },
  remove: function (options = {}) {
    if (this.persistenceObserver) {
      this.persistenceObserver.disconnect();
      this.persistenceObserver = null;
    }
    this.isOverlayNeeded = false;
    const overlay = document.getElementById(this.overlayId);
    if (overlay) overlay.remove();
    if (document.body) {
      document.body.classList.remove("ft-scroll-lock");
    }
    if (document.documentElement)
      document.documentElement.classList.remove("ft-scroll-lock");
    Utils.unlockVideo({
      unmute: options.unmuteMedia === true,
      forcePlay: options.forcePlayMedia === true,
    });
    Utils.clearStatKeys();
  },
  updateTheme: function () {
    document.getElementById(this.overlayId)?.classList.toggle("dark", CONFIG.isDarkMode);
  },
  showToast: function (title, msg) {
    if (!document.body) return;
    const exist = document.getElementById("ft-toast");
    if (exist) exist.remove();
    const toast = document.createElement("div");
    toast.id = "ft-toast";
    localizeOwnedRoot(toast);
    toast.style.cssText = `position: fixed; top: 24px; inset-inline-end: 24px; background: #1f1f1f; color: #fff; padding: 16px 24px; border-radius: 12px; box-shadow: 0 10px 40px rgba(0,0,0,0.4); z-index: 2147483647; font-family: sans-serif; border: 1px solid rgba(255,255,255,0.1); display: flex; align-items: center; gap: 15px; opacity: 0; transform: translateY(-20px); transition: all 0.4s cubic-bezier(0.16, 1, 0.3, 1); min-width: 300px; max-width: min(420px, calc(100vw - 48px)); box-sizing: border-box;`;
    const icon = Utils.createBadge();
    icon.style.cssText = "width:32px;height:32px;flex:0 0 auto;";
    toast.appendChild(icon);
    const textWrap = document.createElement("div");
    const titleEl = document.createElement("div");
    titleEl.textContent = title;
    titleEl.style.cssText =
      "font-weight:700;font-size:15px;margin-bottom:4px;color:#fff;";
    const msgEl = document.createElement("div");
    msgEl.textContent = msg;
    msgEl.style.cssText = "font-size:13px;color:#aaa;line-height:1.4;";
    textWrap.append(titleEl, msgEl);
    toast.appendChild(textWrap);
    document.body.appendChild(toast);
    requestAnimationFrame(() => {
      toast.style.opacity = "1";
      toast.style.transform = "translateY(0)";
    });
    setTimeout(() => {
      toast.style.opacity = "0";
      toast.style.transform = "translateY(-20px)";
      setTimeout(() => toast.remove(), 400);
    }, 5000);
  },
  showKickNotification: function () {
    document.getElementById("ft-kick-notification")?.remove();
    const n = document.createElement("div");
    n.id = "ft-kick-notification";
    localizeOwnedRoot(n);
    n.style.cssText = `
            position: fixed; bottom: 32px; left: 50%; transform: translateX(-50%) translateY(20px); 
            background: rgba(20, 20, 20, 0.85); backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px);
            color: #fff; padding: 14px 24px; border-radius: 50px; z-index: 2147483647; 
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; 
            font-size: 15px; font-weight: 600; display: flex; align-items: center; gap: 12px; 
            box-shadow: 0 10px 40px rgba(0,0,0,0.25), 0 0 0 1px rgba(255,255,255,0.1); 
            opacity: 0; transition: all 0.4s cubic-bezier(0.16, 1, 0.3, 1);
        `;
    const icon = Utils.createBadge();
    icon.style.cssText = "width:24px;height:24px;flex:0 0 auto;";
    n.appendChild(icon);
    const message = document.createElement("span");
    message.textContent = ftMessage("strictModePreventedAccess");
    n.appendChild(message);
    document.documentElement.appendChild(n);
    requestAnimationFrame(() => {
      n.style.opacity = "1";
      n.style.transform = "translateX(-50%) translateY(0)";
    });
    setTimeout(() => {
      n.style.opacity = "0";
      n.style.transform = "translateX(-50%) translateY(20px)";
      setTimeout(() => n.remove(), 400);
    }, 4000);
  },
};
// Covers over one part of a page, such as the Stories row. One per id.
const Covers = {
  covered: new Map(),
  // look is the cover's class. button adds a control: { className, text, onClick }.
  show: function ({ id, over, look, title, styles = {}, button = null }) {
    this.remove(id);
    // A row can scroll sideways. "hidden" would still let scripts and Tab move it, "clip" does not.
    Object.entries({ position: "relative", overflow: "clip", ...styles }).forEach(([prop, value]) =>
      Utils.setInlineStyle(over, prop, value));
    const cover = document.createElement("div");
    cover.id = id;
    cover.className = look;
    cover.classList.toggle("dark", CONFIG.isDarkMode);
    localizeOwnedRoot(cover);
    cover.append(Utils.createBadge(`${look}-icon`), title);
    if (button) {
      const control = document.createElement("button");
      control.type = "button";
      control.className = button.className;
      control.textContent = button.text;
      control.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        button.onClick();
      });
      cover.appendChild(control);
    }
    over.appendChild(cover);
    this.covered.set(id, { cover, over, hasButton: Boolean(button) });
    return cover;
  },
  // Null when the site has re-rendered and dropped the cover.
  get: function (id) {
    const entry = this.covered.get(id);
    return entry?.cover.isConnected ? entry : null;
  },
  remove: function (id) {
    const entry = this.covered.get(id);
    if (!entry) return;
    this.covered.delete(id);
    entry.cover.remove();
    Utils.restoreInlineStyles(entry.over);
  },
  updateTheme: function () {
    this.covered.forEach(({ cover }) => cover.classList.toggle("dark", CONFIG.isDarkMode));
  },
};
function coverTitle(tag, text) {
  const title = document.createElement(tag);
  title.textContent = text;
  return title;
}
// Starts a site script once settings are in and follows the on/off switch.
function runSite(isHere, script) {
  if (!isHere) return;
  if (window.__ftSettingsReady) script.init();
  else FTEvents.addEventListener("ft-settings-ready", () => script.init());
  Utils.registerLifecycle({
    onDisable: () => script.disable(),
    onEnable: () => {
      if (!Utils.isExtensionEnabled()) return;
      if (script.initialized) script.enable();
      else script.init();
    },
  });
}
(function () {
  let stored = null;
  const early = [];
  function applyChanges(changes) {
    for (const [key, { newValue }] of Object.entries(changes)) {
      if (newValue === undefined) delete stored[key];
      else stored[key] = newValue;
    }
  }
  function readStored() {
    Object.assign(CONFIG, storedConfig(stored));
    CONFIG.extensionEnabled = CONFIG.storedEnabled && CONFIG.siteAccess;
    Utils._debugEnabled = stored.ft_debug === true;
  }
  // Removing a site cannot unload its script from an open tab, only switch it off.
  function applyEnabledState() {
    CONFIG.extensionEnabled = CONFIG.storedEnabled && CONFIG.siteAccess;
    if (CONFIG.extensionEnabled) Utils.enableExtension();
    else Utils.disableExtension();
  }
  // Read everything in one go. Firefox answers a list of keys much more slowly
  // on a busy page, and nothing is blocked until this returns.
  chrome.storage.local.get(null, (result) => {
    if (chrome.runtime.lastError) return;
    stored = result;
    // A change can arrive before this read does, and the read may still hold the older value.
    early.forEach(applyChanges);
    readStored();
    Utils.ensureBody(() => {
      if (!Utils.isExtensionEnabled()) {
        Utils.disableExtension();
        return;
      }
      Utils.toggleFocusClass(CONFIG.isFocusMode);
      Utils.applyVisualHidingClasses();
    });
    window.__ftSettingsReady = true;
    FTEvents.dispatchEvent(new Event("ft-settings-ready"));
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (!stored) {
      early.push(changes);
      return;
    }
    applyChanges(changes);
    readStored();
    if (changes.ft_enabled) applyEnabledState();
    if (changes.platformSettings && CONFIG.platformSettings[CONFIG.session.platform] === "strict") {
      Utils.clearSession();
    }
    Utils.toggleFocusClass(CONFIG.isFocusMode);
    Utils.applyVisualHidingClasses();
    if (changes.darkMode) {
      UI.updateTheme();
      Covers.updateTheme();
    }
    FTEvents.dispatchEvent(new Event("ft-settings-changed"));
  });
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.action === "SITE_ACCESS") {
      if (msg.domains.some((domain) => Site.matchesHostname(location.hostname, domain))) {
        CONFIG.siteAccess = msg.granted;
        applyEnabledState();
      }
      sendResponse({ status: "received" });
      return;
    }
    if (msg.action === "TIMER_COMPLETE") {
      const isContentTimerMessage = msg.target === "content";
      const isTabTimerMessage = Boolean(sender.tab);
      if (!isContentTimerMessage && !isTabTimerMessage) return;
      try {
        if (msg.type === "work") {
          const duration = msg.breakDuration || 5;
          UI.showToast(
            ftMessage("focusSessionComplete"),
            ftMessage("focusSessionCompleteToast", [String(duration)]),
          );
        } else {
          UI.showToast(ftMessage("breakOver"), ftMessage("backToWork"));
        }
      } catch (e) {
        Utils.reportError("showing timer notification", e);
      }
      sendResponse({ status: "received" });
    }
  });
})();
