const Facebook = {
  initialized: false,
  observer: null,
  pendingMutationTask: null,
  currentMode: "strict",
  storiesOverlayId: "ft-fb-stories-overlay",
  hiddenNavContainers: new Set(),

  hiddenMobileTabParts: new Set(),
  hiddenPeopleContainers: new Set(),
  hiddenReelShelves: new Set(),
  // A feed item linking to this many different Reels is a Reels shelf, not a post.
  MIN_SHELF_REELS: 3,
  init: function () {
    if (this.initialized) return;
    Utils.ensureBody(() => this._start());
  },
  _start: function () {
    if (this.initialized) return;
    if (!Utils.isExtensionEnabled()) return;
    this.initialized = true;
    document.body.classList.add("ft-platform-fb");
    this.ensureObservers();
    window.addEventListener("popstate", () => this.runChecks());
    chrome.storage.onChanged.addListener((changes) => {
      if (
        changes.platformSettings ||
        changes.focusMode ||
        changes.ft_timer_end ||
        changes.ft_timer_type ||
        changes.hide_fb_stories ||
        changes.hide_fb_reels_nav ||
        changes.hide_fb_people_you_might_know ||
        changes.popup_visible_fb ||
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
        new MutationObserver(() => {
          this.scheduleMutationCheck();
        }),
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
    this.removeStoriesOverlay();
    this.applyReelsHiding(false);
    this.applyPeopleYouMightKnowHiding(false);
    this.restoreHiddenNavContainers();
    this.restoreHiddenReelShelves();
    if (this.observer) this.observer.disconnect();
    this.observer = null;
  },
  scheduleMutationCheck: function () {
    if (this.pendingMutationTask !== null) return;
    this.pendingMutationTask = setTimeout(() => {
      this.pendingMutationTask = null;
      this.runChecks();
    }, 250);
  },
  enable: function () {
    if (!document.body) return;
    document.body.classList.add("ft-platform-fb");
    this.ensureObservers();
    this.runChecks();
  },
  runChecks: function () {
    if (!Utils.isExtensionEnabled()) {
      UI.remove();
      this.removeStoriesOverlay();
      this.applyReelsHiding(false);
      this.applyPeopleYouMightKnowHiding(false);
      this.restoreHiddenNavContainers();
      return;
    }
    if (!document.body) return;
    const path = window.location.pathname;
    const warnScope = this.getWarnScope(path);
    const isFocusActive = FocusState.shouldBlock;
    let action = "none";
    let reason = "";
    if (
      CONFIG.platformSettings.fb === "strict" &&
      this.currentMode !== "strict"
    ) {
      Utils.clearSession();
      UI.remove();
      this.removeStoriesOverlay();
    }
    this.currentMode = CONFIG.platformSettings.fb;
    if (FocusState.isBreak) {
      action = "remove";
      reason = "break timer";
      UI.remove();
      this.removeStoriesOverlay();
      this.applyReelsHiding(false);
      this.applyPeopleYouMightKnowHiding(false);
      Utils.debugLog("fb", {
        path,
        mode: this.currentMode,
        isWork: FocusState.isWork,
        isBreak: FocusState.isBreak,
        sessionAllowed: Utils.isSessionAllowed("fb", warnScope),
        action,
        reason,
      });
      return;
    }
    const shouldHideReelsNav =
      isFocusActive &&
      CONFIG.visualHiding.fbReelsNav &&
      Utils.shouldApplyVisualHiding("fb");
    const shouldHidePeopleYouMightKnow =
      isFocusActive &&
      CONFIG.visualHiding.fbPeopleYouMightKnow &&
      Utils.shouldApplyVisualHiding("fb");
    const onReelsPath = this.isReelsPath(path);
    if (onReelsPath) {
      // The home-page stories overlay can survive SPA navigation into Reels.
      // Remove it before applying the Reels state so it cannot cover controls.
      this.removeStoriesOverlay();
      if (
        Utils.isSessionAllowed("fb", warnScope) &&
        CONFIG.platformSettings.fb !== "strict"
      ) {
        action = "allow";
        reason = "session allowed";
        UI.remove();
        Utils.unlockVideo();
        this.applyReelsHiding(shouldHideReelsNav);
        this.applyPeopleYouMightKnowHiding(shouldHidePeopleYouMightKnow);
      } else if (FocusState.isWork || CONFIG.platformSettings.fb === "strict") {
        action = "block";
        reason = FocusState.isWork ? "work timer" : "strict mode";
        UI.create(
          "strict",
          "fb",
          () => {},
          () => {
            window.location.href = "https://www.facebook.com/";
          },
        );
        Utils.lockVideo();
        this.applyReelsHiding(shouldHideReelsNav);
        this.applyPeopleYouMightKnowHiding(shouldHidePeopleYouMightKnow);
      } else if (CONFIG.platformSettings.fb === "warn") {
        action = "warn";
        reason = "warn mode";
        UI.create(
          "warn",
          "fb",
          () => {
            Utils.unlockVideo({ forcePlay: true });
            this.runChecks();
          },
          () => {
            window.location.href = "https://www.facebook.com/";
          },
          { scope: warnScope },
        );
        Utils.lockVideo();
        this.applyReelsHiding(shouldHideReelsNav);
        this.applyPeopleYouMightKnowHiding(shouldHidePeopleYouMightKnow);
      } else {
        action = "allow";
        UI.remove();
        Utils.unlockVideo();
        this.applyReelsHiding(shouldHideReelsNav);
        this.applyPeopleYouMightKnowHiding(shouldHidePeopleYouMightKnow);
      }
    } else {
      action = "safe";
      reason = "non-reels path";
      if (CONFIG.session.platform === "fb") Utils.clearSession();
      UI.remove();
      this.applyReelsHiding(shouldHideReelsNav);
      this.applyPeopleYouMightKnowHiding(shouldHidePeopleYouMightKnow);
      const isHomepage = path === "/" || path === "";
      const shouldHideStories =
        isHomepage &&
        isFocusActive &&
        CONFIG.visualHiding.fbStories &&
        Utils.shouldApplyVisualHiding("fb");
      if (shouldHideStories) {
        this.showStoriesOverlay();
      } else {
        this.removeStoriesOverlay();
      }
    }
    Utils.debugLog("fb", {
      path,
      mode: this.currentMode,
      isWork: FocusState.isWork,
      isBreak: FocusState.isBreak,
      sessionAllowed: Utils.isSessionAllowed("fb", warnScope),
      action,
      reason,
    });
  },
  isReelsPath: function (path) {
    const normalizedPath = (path || "/").replace(/\/+$/, "") || "/";
    return (
      normalizedPath === "/reel" ||
      normalizedPath.startsWith("/reel/") ||
      normalizedPath === "/reels" ||
      normalizedPath.startsWith("/reels/")
    );
  },
  getWarnScope: function (path) {
    if (this.isReelsPath(path)) {
      return path.startsWith("/reels") ? "reels" : "reel";
    }
    return path.split("/").filter(Boolean)[0] || "home";
  },
  applyReelsHiding: function (shouldHide) {
    Utils.pruneDetachedElements(this.hiddenNavContainers);
    Utils.pruneDetachedElements(this.hiddenMobileTabParts);
    this.applyReelShelfHiding(shouldHide);
    if (!shouldHide) {
      this.restoreHiddenNavContainers();
      return;
    }
    const selectors = [
      'a[href="https://www.facebook.com/reel/?s=tab"]',
      'a[href="/reel/?s=tab"]',
    ];
    selectors.forEach((sel) => {
      document.querySelectorAll(sel).forEach((el) => {
        const container = this.findReelsNavContainer(el);
        if (!container) return;
        Utils.setInlineStyle(container, "display", "none", "important");
        this.hiddenNavContainers.add(container);
      });
    });
    // Removing the tab leaves a grey block in the fixed-width bar, so blank it.
    this.findMobileReelsTabs().forEach((tab) => {
      Utils.setInlineStyle(tab, "pointer-events", "none", "important");
      this.hiddenMobileTabParts.add(tab);
      [...tab.children].forEach((part) => {
        Utils.setInlineStyle(part, "visibility", "hidden", "important");
        this.hiddenMobileTabParts.add(part);
      });
    });
  },
  // m.facebook.com has no Reels links or stable labels, but it draws its icons
  // as private-use characters that are the same in every language. If Facebook
  // renumbers an icon the rule stops matching and nothing is hidden.
  MOBILE_REELS_TAB_ICON: String.fromCodePoint(0xf2020),
  MOBILE_REELS_SHELF_ICON: String.fromCodePoint(0xf08dd),
  isMobileLayout: function () {
    return location.hostname === "m.facebook.com";
  },
  findMobileReelsTabs: function () {
    if (!this.isMobileLayout()) return [];
    return [
      ...document.querySelectorAll('[role="tablist"] > [role="tab"]'),
    ].filter((tab) => tab.textContent.includes(this.MOBILE_REELS_TAB_ICON));
  },
  // Feed items are children of a vertical scroller. A shelf has one heading row
  // with the Reels icon and tracks its cards separately from itself.
  findMobileReelShelves: function () {
    if (!this.isMobileLayout()) return [];
    return [
      ...document.querySelectorAll('[data-type="vscroller"] > *'),
    ].filter((item) => {
      const headings = item.querySelectorAll("h2");
      return (
        headings.length === 1 &&
        item.querySelector("[data-tracking-duration-id]") &&
        headings[0].parentElement.textContent.includes(
          this.MOBILE_REELS_SHELF_ICON,
        )
      );
    });
  },
  // The Stories row is a sideways scroller of portrait tiles in a feed item
  // without a heading. Its wrapper stays put while the tiles scroll.
  findMobileStoriesShelf: function () {
    if (!this.isMobileLayout()) return null;
    for (const item of document.querySelectorAll('[data-type="vscroller"] > *')) {
      if (item.querySelector("h2, [data-tracking-duration-id]")) continue;
      for (const button of item.querySelectorAll('[role="button"]')) {
        const tile = button.getBoundingClientRect();
        if (tile.width < 60 || tile.height < tile.width * 1.4) continue;
        let node = button.parentElement;
        while (node && node !== item) {
          if (/^(auto|scroll)$/.test(getComputedStyle(node).overflowX)) break;
          node = node.parentElement;
        }
        if (!node || node === item) continue;
        if (node.children.length < 2) continue;
        if (node.getBoundingClientRect().height > 320) continue;
        const wrapper = node.parentElement;
        return wrapper?.children.length === 1 ? wrapper : node;
      }
    }
    return null;
  },
  reelId: function (link) {
    try {
      const match = /^\/reel\/(\d+)/.exec(new URL(link.href, location.href).pathname);
      return match ? match[1] : null;
    } catch {
      return null;
    }
  },
  findReelShelves: function () {
    // Feed items carry aria-posinset. Grouping Reel links by that item finds
    // the in-feed Reels carousel without reading its localized heading.
    const reelsByItem = new Map();
    document.querySelectorAll('a[href*="/reel/"]').forEach((link) => {
      const id = this.reelId(link);
      if (!id) return;
      const item = link.closest("[aria-posinset]");
      if (!item) return;
      if (!reelsByItem.has(item)) reelsByItem.set(item, new Set());
      reelsByItem.get(item).add(id);
    });
    return [...reelsByItem]
      .filter(([, ids]) => ids.size >= this.MIN_SHELF_REELS)
      .map(([item]) => item)
      .concat(this.findMobileReelShelves());
  },
  applyReelShelfHiding: function (shouldHide) {
    Utils.pruneDetachedElements(this.hiddenReelShelves);
    if (!shouldHide) {
      this.restoreHiddenReelShelves();
      return;
    }
    const shelves = new Set(this.findReelShelves());
    // A hidden item that no longer holds a shelf gets its display back.
    this.hiddenReelShelves.forEach((el) => {
      if (shelves.has(el)) return;
      Utils.restoreInlineStyle(el, "display");
      this.hiddenReelShelves.delete(el);
    });
    shelves.forEach((shelf) => {
      if (this.hiddenReelShelves.has(shelf)) return;
      shelf.querySelectorAll("video").forEach((video) => {
        try {
          video.pause();
        } catch {
          // A player being torn down cannot be paused; it is hidden anyway.
        }
      });
      Utils.setInlineStyle(shelf, "display", "none", "important");
      this.hiddenReelShelves.add(shelf);
    });
  },
  restoreHiddenReelShelves: function () {
    this.hiddenReelShelves.forEach((el) =>
      Utils.restoreInlineStyle(el, "display"),
    );
    this.hiddenReelShelves.clear();
  },
  findReelsNavContainer: function (target) {
    if (!target) return null;
    const reelsLink = target.matches?.(
      'a[href="https://www.facebook.com/reel/?s=tab"], a[href="/reel/?s=tab"]',
    )
      ? target
      : target.closest?.(
          'a[href="https://www.facebook.com/reel/?s=tab"], a[href="/reel/?s=tab"]',
        );
    if (!reelsLink) return null;
    return reelsLink.closest("li");
  },
  applyPeopleYouMightKnowHiding: function (shouldHide) {
    Utils.pruneDetachedElements(this.hiddenPeopleContainers);
    if (!shouldHide) {
      this.restoreHiddenPeopleContainers();
      return;
    }
    const targets = document.querySelectorAll(
      [
        '[data-pagelet*="PeopleYouMayKnow"]',
        '[data-pagelet*="PeopleYouMightKnow"]',
        '[aria-label="People You May Know"]',
        '[aria-label="People You Might Know"]',
        'div.x1xnnf8n > div:nth-child(3)',
        '[role="heading"]',
        "h1",
        "h2",
        "h3",
        "h4",
      ].join(", "),
    );
    targets.forEach((target) => {
      const container = this.findPeopleYouMightKnowContainer(target);
      if (!container) return;
      Utils.setInlineStyle(container, "display", "none", "important");
      this.hiddenPeopleContainers.add(container);
    });
  },
  findPeopleYouMightKnowContainer: function (target) {
    if (!target) return null;
    const structuralTarget = target.matches?.(
      'div.x1xnnf8n > div:nth-child(3)',
    );
    if (structuralTarget) {
      const structuralParent = target.parentElement;
      const structuralText = `${target.textContent || ""} ${
        structuralParent?.textContent || ""
      }`;
      const hasSuggestionLink = Boolean(
        target.querySelector?.('a[href*="/friends/suggestions"]') ||
          structuralParent?.querySelector?.('a[href*="/friends/suggestions"]'),
      );
      const hasSuggestionAction = Boolean(
        target.querySelector?.(
          '[aria-label^="Add Friend"], [aria-label^="Remove"]',
        ) ||
          structuralParent?.querySelector?.(
            '[aria-label^="Add Friend"], [aria-label^="Remove"]',
          ),
      );
      if (
        /people you (may|might) know/i.test(structuralText) ||
        (hasSuggestionLink && hasSuggestionAction)
      ) {
        return target;
      }
    }
    const label = (target.getAttribute?.("aria-label") || "").trim();
    const heading = (target.textContent || "").trim().toLowerCase();
    const isPeopleTarget =
      /people you (may|might) know/i.test(label) ||
      heading === "people you may know" ||
      heading === "people you might know";
    const pagelet = target.closest?.(
      '[data-pagelet*="PeopleYouMayKnow"], [data-pagelet*="PeopleYouMightKnow"]',
    );
    if (pagelet && !this.isUnsafePeopleContainer(pagelet)) return pagelet;
    if (!isPeopleTarget) return null;
    const headingElement = target.matches?.(
      'h1, h2, h3, h4, [role="heading"]',
    )
      ? target
      : target.closest?.('h1, h2, h3, h4, [role="heading"]');
    let candidate = headingElement || target;
    for (let depth = 0; candidate && depth < 14; depth += 1) {
      if (!this.isUnsafePeopleContainer(candidate)) {
        const hasSuggestionLink = candidate.querySelector?.(
          'a[href*="/friends/suggestions"]',
        );
        const hasSuggestionAction = candidate.querySelector?.(
          '[aria-label^="Add Friend"], [aria-label^="Remove"]',
        );
        if (hasSuggestionLink && hasSuggestionAction) return candidate;
      }
      candidate = candidate.parentElement;
    }
    const container = target.closest?.(
      '[role="region"], [role="complementary"], [role="article"]',
    );
    if (!container || this.isUnsafePeopleContainer(container)) return null;
    return container;
  },
  isUnsafePeopleContainer: function (node) {
    return Boolean(
      node === document.body ||
        node === document.documentElement ||
      node?.matches?.(
        'body, [role="main"], main, [role="navigation"], [data-pagelet="LeftRail"], [role="banner"]',
      ),
    );
  },
  showStoriesOverlay: function () {
    if (document.getElementById(this.storiesOverlayId)) return;
    const storiesContainer = document.querySelector('[aria-label="Stories"]');
    const storyShelf = storiesContainer
      ? storiesContainer.querySelector('[scrollable="true"]') ||
        storiesContainer.querySelector(".xb57i2i") ||
        storiesContainer
      : this.findMobileStoriesShelf();
    if (!storyShelf) return;
    Utils.setInlineStyle(storyShelf, "position", "relative");
    Utils.setInlineStyle(storyShelf, "overflow", "hidden");
    const overlay = document.createElement("div");
    overlay.id = this.storiesOverlayId;
    overlay.className = "ft-stories-overlay";
    localizeOwnedRoot(overlay);
    if (CONFIG.isDarkMode) overlay.classList.add("dark");
    const icon = Utils.createBadge("ft-stories-overlay-icon");
    const text = document.createElement("span");
    text.textContent = ftMessage("storiesHidden");
    overlay.appendChild(icon);
    overlay.appendChild(text);
    storyShelf.appendChild(overlay);
  },
  removeStoriesOverlay: function () {
    const overlay = document.getElementById(this.storiesOverlayId);
    if (overlay) {
      const parent = overlay.parentElement;
      overlay.remove();
      if (parent) Utils.restoreInlineStyles(parent);
    }
  },
  restoreHiddenNavContainers: function () {
    this.hiddenMobileTabParts.forEach((el) => {
      Utils.restoreInlineStyle(el, "pointer-events");
      Utils.restoreInlineStyle(el, "visibility");
    });
    this.hiddenMobileTabParts.clear();
    this.hiddenNavContainers.forEach((el) =>
      Utils.restoreInlineStyle(el, "display"),
    );
    this.hiddenNavContainers.clear();
  },
  restoreHiddenPeopleContainers: function () {
    this.hiddenPeopleContainers.forEach((el) =>
      Utils.restoreInlineStyle(el, "display"),
    );
    this.hiddenPeopleContainers.clear();
  },
};
if (Site.isFB()) {
  if (window.__ftSettingsReady) Facebook.init();
  else FTEvents.addEventListener("ft-settings-ready", () => Facebook.init());
  Utils.registerLifecycle({
    onDisable: () => Facebook.disable(),
    onEnable: () => {
      if (!Utils.isExtensionEnabled()) return;
      if (!Facebook.initialized) Facebook.init();
      else Facebook.enable();
    },
  });
}
