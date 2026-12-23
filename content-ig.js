const Instagram = {
  initialized: false,
  observer: null,
  checkScheduled: false,
  checkFrame: null,
  routeCheckTimer: null,
  isRedirecting: false,
  currentMode: "strict",
  lastPath: "",
  storiesOverlayId: "ft-ig-stories-overlay",
  hiddenNavContainers: new Set(),
  igSelectors: {
    nav: {
      reels: 'a[href="/reels/"], a[href$="/reels/"]',
    },
  },
  init: function () {
    if (this.initialized) return;
    Utils.ensureBody(() => this._start());
  },
  _start: function () {
    if (this.initialized) return;
    if (!Utils.isExtensionEnabled()) return;
    this.initialized = true;
    document.body.classList.add("ft-platform-ig");
    this.isRedirecting = false;
    this.lastPath = window.location.pathname;
    this.ensureObservers();
    this.startRouteWatcher();
    window.addEventListener("popstate", () => this.runChecks());
    FTEvents.addEventListener("ft-settings-changed", () => this.runChecks());
    this.runChecks();
    this.checkKick();
  },
  ensureObservers: function () {
    if (!document.body) return;
    if (!this.observer) {
      this.observer = Utils.trackObserver(
        new MutationObserver(() => this.scheduleChecks()),
      );
      this.observer.observe(document.body, { childList: true, subtree: true });
    }
  },
  startRouteWatcher: function () {
    if (this.routeCheckTimer === null) {
      const checkRoute = () => {
        const path = window.location.pathname;
        if (path !== this.lastPath) {
          this.lastPath = path;
          this.runChecks();
        } else if (
          /^\/p\/[A-Za-z0-9_-]+\/?$/.test(path) &&
          Utils.isExtensionEnabled() &&
          !FocusState.isBreak &&
          (FocusState.isWork || CONFIG.platformSettings.ig === "strict") &&
          this.getReelPermalinkArticle(path)
        ) {
          this.runChecks();
        }
        this.routeCheckTimer = setTimeout(checkRoute, 250);
      };
      this.routeCheckTimer = setTimeout(checkRoute, 250);
    }
  },
  getReelPermalinkArticle: function (path) {
    const permalink = /^\/p\/([A-Za-z0-9_-]+)\/?$/.exec(path);
    if (!permalink) return null;
    const code = permalink[1];
    const isVisible = (element) => {
      if (!element || !element.isConnected || !element.getClientRects().length) return false;
      for (let current = element; current; current = current.parentElement) {
        if (current.hidden || current.getAttribute("aria-hidden") === "true") return false;
        const style = getComputedStyle(current);
        if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return false;
      }
      return true;
    };
    const dialogs = [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')]
      .filter(isVisible);
    if (dialogs.length > 1) return null;
    // A Reel opened from DMs shows in a modal; a shared /p/ link opened
    // directly renders the same post as the page itself.
    const dialog = dialogs[0] || null;
    const container = dialog || document.querySelector("main") || document.body;
    if (!container) return null;
    const owned = (element) => (element.closest('[role="dialog"]') || null) === dialog;
    const articles = [...container.querySelectorAll("article")].filter((article) =>
      isVisible(article) &&
      owned(article) &&
      !article.parentElement?.closest("article"),
    );
    if (articles.length !== 1) return null;
    const article = articles[0];
    const timestampAnchors = [];
    for (const time of article.querySelectorAll("time[datetime]")) {
      if (
        time.closest("ul, ol, li, [role='list'], [role='listitem']") ||
        time.closest("article") !== article ||
        !owned(time)
      ) continue;
      if (!isVisible(time)) continue;
      const anchor = time.closest("a[href]");
      if (!anchor || !article.contains(anchor) || !isVisible(anchor)) continue;
      timestampAnchors.push(anchor);
    }
    if (timestampAnchors.length !== 1) return null;
    let url;
    try {
      url = new URL(timestampAnchors[0].href, window.location.origin);
    } catch (error) {
      return null;
    }
    if (url.origin !== window.location.origin) return null;
    const identity = /^\/(?:[^/]+\/)?reel\/([A-Za-z0-9_-]+)\/?$/.exec(url.pathname);
    return identity && identity[1] === code ? article : null;
  },
  scheduleChecks: function () {
    if (this.checkScheduled) return;
    this.checkScheduled = true;
    this.checkFrame = setTimeout(() => {
      this.checkFrame = null;
      this.checkScheduled = false;
      this.runChecks();
    }, 150);
  },
  disable: function () {
    if (this.checkFrame !== null) clearTimeout(this.checkFrame);
    this.checkFrame = null;
    this.checkScheduled = false;
    if (this.routeCheckTimer !== null) {
      clearTimeout(this.routeCheckTimer);
      this.routeCheckTimer = null;
    }
    this.lastPath = "";
    this.isRedirecting = false;
    UI.remove();
    IGFeed.disable();
    this.removeStoriesOverlay();
    this.applyVisible(
      document.body.querySelectorAll(this.igSelectors.nav.reels),
    );
    this.restoreHidden(this.hiddenNavContainers);
    if (this.observer) this.observer.disconnect();
    this.observer = null;
  },
  enable: function () {
    if (!document.body) return;
    document.body.classList.add("ft-platform-ig");
    this.ensureObservers();
    this.startRouteWatcher();
    this.runChecks();
    this.checkKick();
  },
  runChecks: function () {
    if (!Utils.isExtensionEnabled()) {
      IGFeed.disable();
      this.removeStoriesOverlay();
      this.applyVisible(
        document.body.querySelectorAll(this.igSelectors.nav.reels),
      );
      this.restoreHidden(this.hiddenNavContainers);
      UI.remove();
      return;
    }
    if (this.isRedirecting || !document.body) return;
    const path = window.location.pathname;
    const isFocusActive = FocusState.shouldBlock;
    let action = "none";
    let reason = "";
    const mode = CONFIG.platformSettings.ig;
    if (mode === "strict" && this.currentMode !== "strict") {
      Utils.clearSession();
      this.removeStoriesOverlay();
    }
    this.currentMode = mode;
    if (FocusState.isBreak) {
      action = "remove";
      reason = "break timer";
      UI.remove();
      this.showNavLinks();
      IGFeed.sync();
      this.removeStoriesOverlay();
      Utils.debugLog("ig", {
        path,
        mode: this.currentMode,
        isWork: FocusState.isWork,
        isBreak: FocusState.isBreak,
        isFocusActive,
        action,
        reason,
      });
      return;
    }
    if (FocusState.isWork || mode === "strict") {
      const reelArticle = this.getReelPermalinkArticle(path);
      if (reelArticle) {
        Utils.hushMedia(reelArticle);
        Utils.debugLog("ig", {
          path,
          mode: this.currentMode,
          isWork: FocusState.isWork,
          isBreak: FocusState.isBreak,
          isFocusActive,
          action: "redirect",
          reason: "reel permalink",
        });
        this.rapidKick(path);
        return;
      }
    }
    const shouldHideNav =
      isFocusActive &&
      CONFIG.visualHiding.igReelsNav &&
      Utils.shouldApplyVisualHiding("ig");
    if (shouldHideNav) {
      this.hideNavLinks();
    } else {
      this.showNavLinks();
    }
    if (this.isBlockablePath(path)) {
      const warnScope = this.getWarnScope(path);
      if (Utils.isSessionAllowed("ig", warnScope)) {
        action = "allow";
        reason = "session allowed";
        UI.remove();
      } else if ((FocusState.isWork || mode === "strict") && !this.isRedirecting) {
        action = "redirect";
        reason = "blockable path";
        this.rapidKick(path);
      } else if (mode === "warn") {
        action = "warn";
        reason = "warn mode";
        UI.create(
          "warn",
          "ig",
          () => {
            this.runChecks();
          },
          () => {
            window.location.href = "/";
          },
          { scope: warnScope },
        );
      } else {
        action = "allow";
        reason = "no block condition";
        UI.remove();
      }
    } else {
      action = "safe";
      reason = "non-blockable path";
      UI.remove();
      if (CONFIG.session.platform === "ig") Utils.clearSession();
      this.showKickNotice();
    }
    const isHomepage = path === "/" || path === "";
    const shouldHideStories =
      isHomepage &&
      isFocusActive &&
      CONFIG.visualHiding.igStories &&
      Utils.shouldApplyVisualHiding("ig");
    if (shouldHideStories) {
      this.showStoriesOverlay();
    } else {
      this.removeStoriesOverlay();
    }
    IGFeed.sync();
    Utils.debugLog("ig", {
      path,
      mode: this.currentMode,
      isWork: FocusState.isWork,
      isBreak: FocusState.isBreak,
      isFocusActive,
      action,
      reason,
    });
  },
  isBlockablePath: function (path) {
    return (
      path.startsWith("/reels/") ||
      path.startsWith("/reel/") ||
      // Profiles link to their Reels as /name/reel/id.
      /^[/][^/]+[/]reel[/][^/]/.test(path) ||
      (path.startsWith("/explore/") && !path.startsWith("/explore/search/"))
    );
  },
  getWarnScope: function (path) {
    if (path.startsWith("/explore/")) return "explore";
    return "reels";
  },
  rapidKick: function (path) {
    if (this.isRedirecting) return;
    if (path === "/") return;
    this.isRedirecting = true;
    Utils.logStat();
    Utils.markKick("ig", () => {
      window.location.replace("/");
    });
    setTimeout(() => {
      this.isRedirecting = false;
      if (!this.isBlockablePath(window.location.pathname)) {
        this.showKickNotice();
      }
      this.runChecks();
    }, 2000);
  },
  checkKick: function () {
    if (!this.isBlockablePath(window.location.pathname)) {
      this.showKickNotice();
    }
  },
  showKickNotice: function () {
    Utils.consumeKick("ig", () => UI.showKickNotification());
  },
  applyHidden: function (elements) {
    if (!elements) return;
    if (elements instanceof NodeList) {
      elements.forEach((el) =>
        Utils.setInlineStyle(el, "display", "none", "important"),
      );
    } else {
      Utils.setInlineStyle(elements, "display", "none", "important");
    }
  },
  applyVisible: function (elements) {
    if (!elements) return;
    if (elements instanceof NodeList) {
      elements.forEach((el) => Utils.restoreInlineStyle(el, "display"));
    } else {
      Utils.restoreInlineStyle(elements, "display");
    }
  },
  hideNavLinks: function () {
    Utils.pruneDetachedElements(this.hiddenNavContainers);
    const reelsLinks = document.body.querySelectorAll(
      this.igSelectors.nav.reels,
    );
    this.applyHidden(reelsLinks);
    [...reelsLinks].forEach((link) => {
      if (!link) return;
      const navRoot = link.closest("nav");
      if (!navRoot) return;
      const parent = link.parentElement;
      if (
        parent &&
        (parent.tagName === "DIV" || parent.tagName === "LI") &&
        parent.querySelectorAll("a").length === 1
      ) {
        Utils.setInlineStyle(parent, "display", "none", "important");
        this.hiddenNavContainers.add(parent);
      }
    });
  },
  showNavLinks: function () {
    this.applyVisible(
      document.body.querySelectorAll(this.igSelectors.nav.reels),
    );
    this.restoreHidden(this.hiddenNavContainers);
  },
  restoreHidden: function (set) {
    set.forEach((el) => Utils.restoreInlineStyle(el, "display"));
    set.clear();
  },
  showStoriesOverlay: function () {
    if (Covers.get(this.storiesOverlayId)) return;
    const tray = this.findStoriesTray();
    if (!tray) return;
    Covers.show({
      id: this.storiesOverlayId, over: tray, look: "ft-stories-overlay",
      title: coverTitle("span", ftMessage("storiesHidden")),
    });
  },
  findStoriesTray: function () {
    const storyButton = document.querySelector('[aria-label^="Story by"]');
    if (storyButton) {
      const scrollableContainer = storyButton.closest('[scrollable="true"]');
      if (scrollableContainer) return scrollableContainer;
      const presentationContainer = storyButton.closest(
        '[role="presentation"]',
      );
      if (presentationContainer) {
        const rect = presentationContainer.getBoundingClientRect();
        if (rect.width > 200 && rect.height < 300) {
          return presentationContainer;
        }
      }
    }
    const storyUL = document.querySelector("ul._acay");
    if (storyUL) {
      const scrollableContainer = storyUL.closest('[scrollable="true"]');
      if (scrollableContainer) return scrollableContainer;
      const container = storyUL.closest('div[role="presentation"]');
      if (container) return container;
    }
    const scrollableContainers = document.querySelectorAll(
      '[scrollable="true"]',
    );
    for (const container of scrollableContainers) {
      if (container.querySelector('[aria-label^="Story by"]')) {
        return container;
      }
    }
    // Instagram's mobile layout marks the row itself.
    const mobileTray = document.querySelector('[data-pagelet="story_tray"]');
    return mobileTray?.querySelector('[aria-label^="Story by"]')
      ? mobileTray
      : null;
  },
  removeStoriesOverlay: function () {
    Covers.remove(this.storiesOverlayId);
  },
};
// Reads one post of the home feed. Labels are exact English text, whatever language the extension uses.
const InstagramPost = {
  MAX_LABEL_NODES: 200,
  ZERO_WIDTH: /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF\u00AD]/g,
  // Instagram's web feed labels ads "Ad" under the author name.
  SPONSORED_LABELS: ["ad", "sponsored", "paid partnership"],
  SUGGESTED_LABELS: [
    "suggested for you", "suggested post", "suggested posts", "recommended for you",
  ],
  NON_PROFILE_PATH:
    /^\/(explore|reel|reels|direct|stories|accounts|p|about|legal|privacy)(\/|$)/,
  labels: function (post) {
    // Everything above the like/comment <section> is author info and labels. Without it, nothing is safe to read.
    const boundary = post.querySelector("section");
    if (!boundary) return [];
    const labels = [];
    const walker = document.createTreeWalker(post, NodeFilter.SHOW_TEXT);
    let node;
    let scanned = 0;
    while ((node = walker.nextNode()) && scanned++ < this.MAX_LABEL_NODES) {
      if (!(boundary.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_PRECEDING)) break;
      if (node.parentElement.closest("a, button, [role=button], figure, blockquote, .ft-ig-stub")) continue;
      const text = node.nodeValue.replace(this.ZERO_WIDTH, "").replace(/\s+/g, " ").trim().toLowerCase();
      if (text && text.length <= 40) labels.push(text);
    }
    return labels;
  },
  author: function (post) {
    for (const link of post.querySelectorAll('a[href^="/"]')) {
      const href = link.getAttribute("href") || "";
      const name = /^\/([A-Za-z0-9._]+)\/$/.exec(href);
      if (name && !this.NON_PROFILE_PATH.test(href)) return name[1];
    }
    return null;
  },
  key: function (post) {
    return [
      post.querySelector('a[href^="/p/"], a[href^="/reel/"]')?.getAttribute("href"),
      this.author(post),
      post.querySelector("time[datetime]")?.getAttribute("datetime"),
    ].map((part) => part || "?").join("|");
  },
  kind: function (post) {
    const labels = this.labels(post);
    if (labels.some((text) => this.SPONSORED_LABELS.includes(text))) return "ad";
    if (labels.some((text) => this.SUGGESTED_LABELS.includes(text))) return "suggested";
    return "keep";
  },
};
const IGFeed = createPostFilter({
  site: "ig",
  postSelector: "article",
  watch: ["href", "datetime", "class"],
  root: () => document.querySelector('main[role="main"]') || document.querySelector("main"),
  isFeedPath: (path) => path === "/" || path === "",
  wanted: () => CONFIG.visualHiding.igSuggested,
  key: (post) => InstagramPost.key(post),
  kind: (post) => InstagramPost.kind(post),
  fill: (stub, viewButton) => {
    stub.hidden = !viewButton;
    if (!viewButton) return;
    const title = document.createElement("span");
    title.textContent = ftMessage("hidden");
    stub.append(title, viewButton);
  },
});
runSite(Site.isIG(), Instagram);
