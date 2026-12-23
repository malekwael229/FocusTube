const LinkedIn = {
  playHandler: null,
  initialized: false,
  observer: null,
  pendingTimeout: null,
  currentMode: "strict",
  feedOverlayId: "ft-linkedin-feed-overlay",
  addFeedOverlayId: "ft-linkedin-addfeed-overlay",
  init: function () {
    if (this.initialized) return;
    Utils.ensureBody(() => this._start());
  },
  _start: function () {
    if (this.initialized) return;
    if (!Utils.isExtensionEnabled()) return;
    this.initialized = true;
    document.body.classList.add("ft-platform-li");
    if (CONFIG.session.platform === "li") {
      Utils.clearSession();
    }
    this.clearDismissalFlags();
    this.ensureObservers();
    window.addEventListener("focus", () => {
      if (
        CONFIG.platformSettings.li === "warn" &&
        CONFIG.session.platform === "li"
      ) {
        Utils.clearSession();
        this.runChecks();
      }
    });
    window.addEventListener("popstate", () => this.runChecks());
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
    clearTimeout(this.sidebarRetry);
    this.sidebarRetry = null;
    if (this.pendingTimeout !== null) {
      clearTimeout(this.pendingTimeout);
      this.pendingTimeout = null;
    }
    this.removeAllOverlays();
    this.clearDismissalFlags();
    LIFeed.disable();
    if (this.observer) this.observer.disconnect();
    this.observer = null;
  },
  scheduleMutationCheck: function () {
    if (this.pendingTimeout !== null) return;
    this.pendingTimeout = setTimeout(() => {
      this.pendingTimeout = null;
      this.runChecks();
    }, 50);
  },
  enable: function () {
    if (!document.body) return;
    document.body.classList.add("ft-platform-li");
    this.ensureObservers();
    this.runChecks();
  },
  runChecks: function () {
    if (!Utils.isExtensionEnabled()) {
      LIFeed.disable();
      this.removeAllOverlays();
      return;
    }
    let action = "none";
    let reason = "";
    const path = window.location.pathname;
    const nextMode = CONFIG.platformSettings.li;
    const modeChanged = nextMode !== this.currentMode;
    if (nextMode === "strict" && this.currentMode !== "strict") {
      Utils.clearSession();
      this.clearDismissalFlags();
    }
    if (modeChanged) {
      this.removeAllOverlays();
    }
    this.currentMode = nextMode;
    if (!FocusState.shouldBlock) {
      action = "remove";
      reason = "focus not active";
      LIFeed.sync();
      this.removeAllOverlays();
      Utils.debugLog("li", {
        path,
        mode: this.currentMode,
        isWork: FocusState.isWork,
        isBreak: FocusState.isBreak,
        action,
        reason,
      });
      return;
    }
    if (this.isSafePage()) {
      LIFeed.disable();
      action = "remove";
      reason = "safe page";
      this.removeAllOverlays();
      Utils.debugLog("li", {
        path,
        mode: this.currentMode,
        isWork: FocusState.isWork,
        isBreak: FocusState.isBreak,
        action,
        reason,
      });
      return;
    }
    if (this.currentMode === "allow" && !FocusState.isWork) {
      action = "remove";
      reason = "allow mode";
      this.removeAllOverlays();
      LIFeed.sync();
      Utils.debugLog("li", {
        path,
        mode: this.currentMode,
        isWork: FocusState.isWork,
        isBreak: FocusState.isBreak,
        action,
        reason,
      });
      return;
    }
    if (FocusState.isBreak) {
      LIFeed.disable();
      action = "remove";
      reason = "break timer";
      this.removeAllOverlays();
      Utils.debugLog("li", {
        path,
        mode: this.currentMode,
        isWork: FocusState.isWork,
        isBreak: FocusState.isBreak,
        action,
        reason,
      });
      return;
    }
    const feedAllowed = Utils.isSessionAllowed("li");
    if (!this.isFeedPage()) {
      LIFeed.disable();
      action = "remove";
      reason = "not feed page";
      this.removeAllOverlays();
      Utils.debugLog("li", {
        path,
        mode: this.currentMode,
        isWork: FocusState.isWork,
        isBreak: FocusState.isBreak,
        action,
        reason,
      });
      return;
    }
    const allowVisual = Utils.shouldApplyVisualHiding("li");
    if (CONFIG.visualHiding.liFeed && allowVisual && !feedAllowed) {
      action = "overlay";
      reason = "feed hidden";
      this.showFeedOverlay(FocusState.isWork);
    } else {
      action = "allow";
      reason = feedAllowed ? "session allowed" : "feed not hidden";
      this.removeFeedOverlay();
    }
    if (allowVisual && CONFIG.visualHiding.liAddFeed) {
      this.showSidebarOverlay(FocusState.isWork);
    } else {
      this.removeSidebarOverlay();
    }
    LIFeed.sync();
    Utils.debugLog("li", {
      path,
      mode: this.currentMode,
      isWork: FocusState.isWork,
      isBreak: FocusState.isBreak,
      feedAllowed,
      action,
      reason,
    });
  },
  isSafePage: function () {
    const path = window.location.pathname;
    return (
      path.startsWith("/messaging") ||
      path.startsWith("/jobs") ||
      path.startsWith("/mynetwork") ||
      path.startsWith("/learning") ||
      path.startsWith("/in/") ||
      path.startsWith("/company/") ||
      path.startsWith("/school/") ||
      path.startsWith("/notifications") ||
      path.startsWith("/settings")
    );
  },
  isFeedPage: function () {
    return LinkedInPost.isFeedPath(window.location.pathname);
  },
  showFeedOverlay: function (isForced) {
    const mode = isForced ? "strict" : CONFIG.platformSettings.li;
    if (mode === "allow") return;
    const cover = Covers.get(this.feedOverlayId);
    if (cover && cover.hasButton === (mode === "warn")) return;
    const feedColumn =
      document.querySelector('[data-testid="mainFeed"]') ||
      document.querySelector("main.scaffold-layout__main") ||
      document.querySelector("main#workspace > div > div > div:nth-child(2)") ||
      document.querySelector("#main-content") ||
      null;
    if (!feedColumn) return;
    Covers.show({
      id: this.feedOverlayId, over: feedColumn, look: "ft-linkedin-overlay",
      title: coverTitle("h3", ftMessage("feedHidden")),
      styles: { "max-height": "400px" },
      button: mode === "warn" && {
        className: "ft-linkedin-overlay-btn",
        text: ftMessage("viewAnyway"),
        onClick: () => {
          Utils.setAllowWindow("li");
          this.removeFeedOverlay();
        },
      },
    });
    // A video that was already playing would keep playing, with sound, under the cover.
    Utils.hushMedia(feedColumn);
    if (!this.playHandler) {
      this.playHandler = (event) => {
        const hiddenFeed = Covers.get(this.feedOverlayId)?.over;
        if (hiddenFeed?.contains(event.target)) event.target.pause();
      };
      document.addEventListener("play", this.playHandler, true);
    }
    // Not counted as a block: the overlay shows on every visit to the home
    // page, so counting it would turn the stat into a visit counter.
  },
  findSidebarCard: function (headerText) {
    const normalizeText = (str) =>
      str
        .replace(/[\u0027\u0060\u00B4\u2018\u2019\u201B\u02BC]/g, "'")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
    const searchText = normalizeText(headerText);
    const matchesHeader = (element) =>
      normalizeText(element.textContent || "").includes(searchText);
    const roots = [
      document.querySelector("aside.scaffold-layout__aside"),
      ...Array.from(document.querySelectorAll("aside")),
    ].filter(Boolean);
    const visitedRoots = new Set();
    for (const root of roots) {
      if (visitedRoots.has(root)) continue;
      visitedRoots.add(root);
      const currentCard = Array.from(
        root.querySelectorAll("div._1f3f3b6f"),
      ).find(matchesHeader);
      if (currentCard) return currentCard;
      const walker = document.createTreeWalker(
        root,
        NodeFilter.SHOW_TEXT,
        null,
        false,
      );
      let node;
      while ((node = walker.nextNode())) {
        const text = normalizeText(node.textContent || "");
        if (!text || (text !== searchText && !text.includes(searchText))) {
          continue;
        }
        const card =
          node.parentElement && node.parentElement.closest("div._1f3f3b6f");
        if (card && card !== root && root.contains(card)) return card;
        const artdecoCard =
          node.parentElement && node.parentElement.closest(".artdeco-card");
        if (
          artdecoCard &&
          artdecoCard !== root &&
          root.contains(artdecoCard)
        ) {
          return artdecoCard;
        }
        let el = node.parentElement;
        let depth = 0;
        while (el && depth < 12 && el !== root) {
          if (el.nodeType === Node.ELEMENT_NODE) {
            const tag = el.tagName;
            if (tag === "DIV" || tag === "SECTION" || tag === "ARTICLE") {
              const style = window.getComputedStyle(el);
              const bg = style.backgroundColor;
              const hasBg =
                bg && bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent";
              const hasRadius = parseFloat(style.borderRadius) > 0;
              if (hasBg || hasRadius) return el;
            }
          }
          el = el.parentElement;
          depth++;
        }
      }
    }
    return null;
  },
  showSidebarOverlay: function (isForced) {
    const mode = isForced ? "strict" : CONFIG.platformSettings.li;
    if (mode === "allow") return;
    const canView = mode === "warn";
    const cover = Covers.get(this.addFeedOverlayId);
    if (cover && cover.hasButton === canView) return;
    this.removeSidebarOverlay();
    const sinceSearch = Date.now() - (this.lastSidebarSearch || 0);
    if (!cover && sinceSearch < 1000) {
      // Throttled: look once more after the window so a late card still gets hidden.
      this.sidebarRetry ??= setTimeout(() => {
        this.sidebarRetry = null;
        this.runChecks();
      }, 1000 - sinceSearch);
      return;
    }
    this.lastSidebarSearch = Date.now();
    const card = this.findSidebarCard("Add to your feed");
    // Opening the card with View holds until the mode or a work timer is strict.
    if (!card || (canView && card.dataset.ftDismissed)) return;
    Covers.show({
      id: this.addFeedOverlayId, over: card, look: "ft-stories-overlay",
      title: coverTitle("span", ftMessage("hidden")),
      button: canView && {
        className: "ft-linkedin-overlay-btn ft-linkedin-overlay-btn-small",
        text: ftMessage("view"),
        onClick: () => {
          card.dataset.ftDismissed = "true";
          this.removeSidebarOverlay();
        },
      },
    });
  },
  removeSidebarOverlay: function () {
    Covers.remove(this.addFeedOverlayId);
  },
  clearDismissalFlags: function () {
    document.querySelectorAll("[data-ft-dismissed]").forEach((el) => {
      delete el.dataset.ftDismissed;
    });
  },
  removeFeedOverlay: function () {
    Covers.remove(this.feedOverlayId);
  },
  removeAllOverlays: function () {
    this.removeFeedOverlay();
    this.removeSidebarOverlay();
    UI.remove();
  },
};
// Reads one post of the home feed. Labels are exact English text in the post header.
const LinkedInPost = {
  // Require a matching named author control as well as a captured icon.
  CONNECT_ICONS: [
    "add-small", "connect-small", "plus-outline-small", "person-plus-outline-small",
  ],
  LIKE_ICONS: ["thumbs-up-outline-small", "thumbs-up-outline-feed-compact"],
  // Start of the post body. A "Promoted" label only counts above it, because captions can say anything.
  BODY_MARK: '[data-testid="expandable-text-box"]',
  // The labelled element inside an author link, e.g. aria-label="Dana Whitfield  2nd".
  // One author matches several times, so read it through identities().
  IDENTITY_MARK:
    'a[href*="/in/"] [aria-label], a[href*="/company/"] [aria-label]',
  PROMOTED_LABELS: ["promoted", "sponsored"],
  norm: function (text) {
    return (text || "").replace(/\s+/g, " ").trim();
  },
  isFeedPath: function (path) {
    return path === "/" || path === "/feed" || path === "/feed/";
  },
  identities: function (post) {
    // One entry per person named in this post's headers, so a second entry means a nested repost.
    // LinkedIn labels the avatar too and repeats the name block, so both are skipped.
    const found = [];
    const seen = new Set();
    post.querySelectorAll(this.IDENTITY_MARK).forEach((el) => {
      const tag = el.tagName ? el.tagName.toLowerCase() : "";
      if (tag === "svg" || tag === "img" || el.closest("figure")) return;
      const label = this.norm(el.getAttribute("aria-label"));
      if (!label || seen.has(label)) return;
      seen.add(label);
      found.push(el);
    });
    return found;
  },
  authorLink: function (post) {
    // The first profile link can belong to whoever reshared the post, so use the identity block.
    const labelled = this.identities(post)[0];
    if (labelled) return labelled.closest("a");
    return post.querySelector('a[href*="/in/"], a[href*="/company/"]');
  },
  headerBoundary: function (post) {
    // The outer post's header ends at its body or at a second author, whichever comes first.
    // A reshare without commentary has no body, so the second author marks the end.
    const body = post.querySelector(this.BODY_MARK);
    const people = this.identities(post);
    const nested = people.length > 1 ? people[1] : null;
    if (!body) return nested;
    if (!nested) return body;
    return body.compareDocumentPosition(nested) &
      Node.DOCUMENT_POSITION_PRECEDING
      ? nested
      : body;
  },
  inHeader: function (boundary, node) {
    if (!boundary) return true;
    return !!(
      boundary.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_PRECEDING
    );
  },
  followButton: function (post) {
    const selector = this.CONNECT_ICONS.map(
      (id) => 'svg[id="' + id + '"]',
    ).join(", ");
    // Header only: a reshared post's Connect button says nothing about the person who shared it.
    const boundary = this.headerBoundary(post);
    const identity = this.identities(post)[0];
    const name = this.author(post);
    if (!boundary || !identity || !name) return null;
    // A link, not only a button: "Connect" is rendered as an anchor.
    const controls = post.querySelectorAll("button, a");
    for (const control of controls) {
      if (!this.inHeader(boundary, control)) break;
      if (!(identity.compareDocumentPosition(control) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
      if (control.disabled || control.getAttribute("aria-disabled") === "true") continue;
      // author() drops what follows a comma, such as "PhD", so drop it here too.
      const label = this.norm(control.getAttribute("aria-label"))
        .replace(/,.*?( to connect)?$/, "$1");
      if (control.querySelector(selector) &&
          (label === "Follow " + name || label === "Invite " + name + " to connect")) return control;
    }
    return null;
  },
  surfacedByPerson: function (post) {
    // "Dana Whitfield likes this" links to a profile. "From your activity" does not.
    const author = this.identities(post)[0];
    if (!author) return false;
    const authorLink = author.closest("a");
    // The author's own avatar also links to a profile above their name, so compare profiles, not position.
    const mine = authorLink ? this.profilePath(authorLink) : null;
    const links = post.querySelectorAll('a[href*="/in/"], a[href*="/company/"]');
    for (const link of links) {
      if (link.contains(author)) break;
      if (
        !(link.compareDocumentPosition(author) & Node.DOCUMENT_POSITION_FOLLOWING)
      ) {
        break;
      }
      const path = this.profilePath(link);
      const line = link.closest("p");
      if (!line || !this.inHeader(author, line)) continue;
      const text = this.norm(line.textContent);
      // A profile link alone may be a recommendation, not network activity.
      if (path && path !== mine && /\b(?:reacted to|likes|liked|celebrates|commented on|reposted|reshared) this[.!]?$/i.test(text)) return true;
    }
    return false;
  },
  profilePath: function (link) {
    try {
      const url = new URL(link.getAttribute("href"), window.location.href);
      if (url.hostname !== "www.linkedin.com" && url.hostname !== "linkedin.com") return null;
      const match = url.pathname.match(/^\/(in|company)\/([^/]+)/);
      return match ? match[1] + "/" + decodeURIComponent(match[2]) : null;
    } catch {
      return null;
    }
  },
  headerLabels: function (post) {
    // Header text only, so a caption or a reshared post cannot mark this post as promoted.
    const boundary = this.headerBoundary(post);
    const identity = this.identities(post)[0];
    if (!boundary || !identity) return [];
    const labels = [];
    const walker = document.createTreeWalker(post, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (!this.inHeader(boundary, node)) break;
      if (!(identity.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
      if (node.parentElement.closest("a, button, .ft-li-stub")) continue;
      const text = this.norm(node.nodeValue).toLowerCase();
      if (text && text.length <= 40) labels.push(text);
    }
    return labels;
  },
  isRendered: function (post) {
    // The action bar paints last, so once it exists any Follow or Connect button does too.
    return (
      !!post.querySelector('a[href*="/in/"], a[href*="/company/"]') &&
      this.LIKE_ICONS.some((id) => post.querySelector('svg[id="' + id + '"]'))
    );
  },
  author: function (post) {
    // The first profile link can be the "Followed by ..." line, so read the identity block.
    const labelled = this.identities(post)[0];
    if (labelled) {
      // Badge words stack ("Dana Whitfield Verified Profile 3rd+"), so strip them one at a time.
      // English only. At worst the placeholder shows a few extra words.
      let label = this.norm(labelled.getAttribute("aria-label")).split(",")[0];
      let previous = null;
      while (previous !== label) {
        previous = label;
        label = label
          .replace(/\s*•?\s*(1st|2nd|3rd\+?)\s*$/i, "")
          .replace(/\s+(verified|premium|profile)\s*$/i, "")
          .trim();
      }
      if (label) return label.slice(0, 60);
    }
    const links = post.querySelectorAll('a[href*="/in/"], a[href*="/company/"]');
    for (const link of links) {
      const name = this.norm(link.textContent);
      if (name) return name.slice(0, 60);
    }
    return null;
  },
  key: function (post) {
    // LinkedIn recycles feed nodes, so a verdict belongs to the post, not the element.
    // Only the opening of the body counts, so "see more" does not undo a reveal.
    const own = post.getAttribute("componentkey") || "";
    const link = this.authorLink(post);
    const href = link ? (link.getAttribute("href") || "?").split("?")[0] : "?";
    const body = post.querySelector(this.BODY_MARK);
    return own + "|" + href + "|" + (body ? this.norm(body.textContent).slice(0, 60) : "");
  },
  kind: function (post) {
    if (this.headerLabels(post).some((text) => this.PROMOTED_LABELS.includes(text))) return "ad";
    // Nothing else is judged until the post has painted.
    if (!this.isRendered(post)) return "pending";
    const identity = this.identities(post)[0];
    const connected = identity && /(?:^|\s|•)1st(?:\s|$)/i.test(this.norm(identity.getAttribute("aria-label")));
    const boundary = this.headerBoundary(post);
    const following = boundary && [...post.querySelectorAll("button, a")].some((control) =>
      this.inHeader(boundary, control) && /^(?:Following|Unfollow)(?:\s|$)/i.test(this.norm(control.getAttribute("aria-label"))));
    if (connected || following || !this.followButton(post)) return "keep";
    return this.surfacedByPerson(post) ? "activity" : "suggested";
  },
};
const LIFeed = createPostFilter({
  site: "li",
  postSelector: '[role="listitem"]',
  watch: ["aria-label", "aria-pressed", "aria-disabled", "href", "id", "class", "componentkey", "role", "data-testid"],
  // LinkedIn can turn a post element into something else by changing its role.
  rescanOnAnyChange: true,
  root: () => document.querySelector("main"),
  isFeedPath: (path) => LinkedInPost.isFeedPath(path),
  wanted: () =>
    (CONFIG.visualHiding.liSuggested || CONFIG.visualHiding.liActivity) &&
    !Covers.get(LinkedIn.feedOverlayId),
  key: (post) => LinkedInPost.key(post),
  kind: (post) => LinkedInPost.kind(post),
  hides: (kind) => (kind === "activity" ? CONFIG.visualHiding.liActivity : CONFIG.visualHiding.liSuggested),
  settings: () => [CONFIG.visualHiding.liSuggested, CONFIG.visualHiding.liActivity],
  height: (post) => Math.max(260, Math.round(post.getBoundingClientRect().height)),
  fill: (stub, viewButton) => {
    const title = document.createElement("h3");
    title.textContent = ftMessage("hidden");
    stub.append(Utils.createBadge("ft-li-stub-icon"), title);
    if (viewButton) stub.appendChild(viewButton);
  },
});
runSite(Site.isLI(), LinkedIn);
