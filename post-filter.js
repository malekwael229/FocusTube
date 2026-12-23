// Collapses unwanted posts in a feed the site keeps re-rendering. A site script says what a post
// looks like and what kind it is. Anything it does not recognize stays visible.
//
// site: platform id, which also names the ft-<site>-collapsed and ft-<site>-stub classes.
// postSelector, root(): where posts are. isFeedPath(path), wanted(): when the filter runs.
// watch: attributes that can change a verdict. rescanOnAnyChange: also rescan for non-post changes.
// key(post): identity of the post an element holds now, because sites recycle elements.
// kind(post): "keep", "pending" while still painting, or a kind to hide. hides(kind): kinds switched on.
// settings(): extra values that need a redraw. height(post): placeholder height, if it keeps one.
// fill(stub, viewButton): draws the placeholder. viewButton is null when a reveal is not allowed.
function createPostFilter({
  site, postSelector, watch, rescanOnAnyChange = false, root: findRoot, isFeedPath, wanted, key, kind: judge,
  hides = () => true, settings: extraSettings = () => [], height = null, fill,
}) {
  const COLLAPSED = `ft-${site}-collapsed`;
  const STUB = `ft-${site}-stub`;
  const MAX_COLLAPSE_PER_TICK = 8;
  const MAX_STUB_REPAIRS = 3;
  const TICK_INTERVAL_MS = 100;

  // What was decided about the post each element holds: key, kind, revealed, gaveUp, stubs, height.
  const verdicts = new Map();
  const collapsed = new Set();
  const dirtyPosts = new Set();
  let active = false;
  let root = null;
  let observer = null;
  let scanNeeded = true;
  let settingsKey = null;
  let lastPath = null;
  let scheduled = false;
  let trailingTimer = null;
  let frame = null;
  let lastTick = 0;

  // Strict means strict: no way to peek at a hidden post. A running work timer is strict too.
  const revealAllowed = () => !FocusState.isWork && CONFIG.platformSettings[site] !== "strict";
  const stubOf = (post) => post.querySelector(`:scope > .${STUB}`);
  const elementOf = (node) => (node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement);
  // A reshared post nests another one, and judging that would collapse a piece of the outer post.
  const outermost = (element) => {
    let post = element?.closest(postSelector);
    while (post?.parentElement?.closest(postSelector)) post = post.parentElement.closest(postSelector);
    return post || null;
  };

  function shouldRun() {
    return Boolean(
      Utils.isExtensionEnabled() && isFeedPath(window.location.pathname) &&
      FocusState.shouldBlock && !FocusState.isBreak && wanted() && Utils.shouldApplyVisualHiding(site),
    );
  }

  function sync() {
    const path = window.location.pathname;
    if (path !== lastPath) {
      disable();
      lastPath = path;
    }
    if (!shouldRun()) {
      disable();
      return;
    }
    const next = [revealAllowed(), CONFIG.isDarkMode, ...extraSettings()].join("|");
    if (active && next === settingsKey) {
      ensureObserver();
      return;
    }
    settingsKey = next;
    scanNeeded = true;
    collapsed.forEach(drawStub);
    active = true;
    ensureObserver();
    schedule();
  }

  function disable() {
    if (!active && !verdicts.size) return;
    active = false;
    if (frame !== null) cancelAnimationFrame(frame);
    if (trailingTimer !== null) clearTimeout(trailingTimer);
    frame = null;
    trailingTimer = null;
    scheduled = false;
    settingsKey = null;
    leaveRoot();
  }

  function leaveRoot() {
    observer?.disconnect();
    root?.removeEventListener("play", onPlay, true);
    root = null;
    dirtyPosts.clear();
    scanNeeded = true;
    [...collapsed].forEach(restore);
    verdicts.clear();
  }

  function onPlay(event) {
    const post = event.target.closest?.(`.${COLLAPSED}`);
    if (post && collapsed.has(post)) Utils.hushMedia(post);
  }

  function ensureObserver() {
    const next = findRoot();
    if (next === root) return;
    leaveRoot();
    root = next;
    if (!root) return;
    root.addEventListener("play", onPlay, true);
    observer ||= new MutationObserver(noteChanges);
    if (!Utils.observers.includes(observer)) Utils.trackObserver(observer);
    observer.observe(root, {
      childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: watch,
    });
    schedule();
  }

  function noteChanges(records) {
    for (const record of records) {
      if (isOwnChange(record)) continue;
      const post = outermost(elementOf(record.target));
      if (post) dirtyPosts.add(post);
      else if (rescanOnAnyChange || record.type === "childList") scanNeeded = true;
    }
    if (dirtyPosts.size || scanNeeded) schedule();
  }

  // Only adding a stub is ours. A removed stub must trigger the bounded repair.
  function isOwnChange(record) {
    if (elementOf(record.target)?.closest(`.${STUB}`)) return true;
    return record.type === "childList" && !record.removedNodes.length && record.addedNodes.length > 0 &&
      [...record.addedNodes].every((node) => node.nodeType === Node.ELEMENT_NODE && node.classList.contains(STUB));
  }

  function schedule() {
    if (!active || scheduled) return;
    scheduled = true;
    const run = () => {
      trailingTimer = null;
      lastTick = Date.now();
      frame = requestAnimationFrame(() => {
        frame = null;
        scheduled = false;
        tick();
      });
    };
    const wait = TICK_INTERVAL_MS - (Date.now() - lastTick);
    if (wait <= 0) run();
    else trailingTimer = setTimeout(run, wait);
  }

  function tick() {
    if (!active) return;
    if (!shouldRun()) {
      disable();
      return;
    }
    ensureObserver();
    if (!root) return;
    if (scanNeeded) {
      // Restore even detached elements: the site may put the same one back, or reuse it for something else.
      for (const post of [...verdicts.keys()]) {
        if (!root.contains(post) || !post.matches(postSelector)) forget(post);
      }
    }
    const posts = scanNeeded
      ? [...root.querySelectorAll(postSelector)].filter((post) => outermost(post) === post)
      : [...dirtyPosts];
    dirtyPosts.clear();
    scanNeeded = false;
    let count = 0;
    for (const post of posts) {
      if (!root.contains(post)) continue;
      if (!shouldHide(post)) {
        restore(post);
      } else if (collapsed.has(post)) {
        repairStub(post);
        Utils.hushMedia(post);
      } else if (count < MAX_COLLAPSE_PER_TICK) {
        collapse(post);
        count += 1;
      } else {
        dirtyPosts.add(post);
      }
    }
    if (dirtyPosts.size) schedule();
  }

  function shouldHide(post) {
    // Judge first: a recycled element must not keep the last post's reveal.
    const kind = classify(post);
    const verdict = verdicts.get(post);
    if (kind === "pending" || verdict.gaveUp) return false;
    if (verdict.revealed && revealAllowed()) return false;
    verdict.revealed = false;
    return kind !== "keep" && hides(kind);
  }

  function classify(post) {
    const postKey = key(post);
    if (verdicts.has(post) && verdicts.get(post).key !== postKey) forget(post);
    if (!verdicts.has(post)) verdicts.set(post, { key: postKey, stubs: 0 });
    const kind = judge(post);
    const verdict = verdicts.get(post);
    if (verdict.kind && verdict.kind !== kind) {
      Object.assign(verdict, { revealed: false, gaveUp: false, stubs: 0 });
    }
    verdict.kind = kind === "pending" ? null : kind;
    return kind;
  }

  function forget(post) {
    restore(post);
    verdicts.delete(post);
  }

  function collapse(post) {
    if (height) verdicts.get(post).height = height(post);
    post.classList.add(COLLAPSED);
    collapsed.add(post);
    Utils.hushMedia(post);
    drawStub(post);
  }

  function restore(post) {
    if (!collapsed.delete(post)) return;
    post.classList.remove(COLLAPSED);
    post.querySelectorAll(`:scope > .${STUB}`).forEach((stub) => stub.remove());
  }

  function repairStub(post) {
    if (!post.classList.contains(COLLAPSED)) post.classList.add(COLLAPSED);
    if (stubOf(post)) return;
    // The site re-rendered the post. Put the stub back a few times, then leave the post alone.
    const verdict = verdicts.get(post);
    if (verdict.stubs >= MAX_STUB_REPAIRS) {
      verdict.gaveUp = true;
      restore(post);
      return;
    }
    drawStub(post);
  }

  function drawStub(post) {
    const verdict = verdicts.get(post);
    let stub = stubOf(post);
    if (!stub) {
      stub = document.createElement("div");
      stub.className = STUB;
      localizeOwnedRoot(stub);
      post.appendChild(stub);
      verdict.stubs += 1;
    }
    stub.classList.toggle("dark", Boolean(CONFIG.isDarkMode));
    if (verdict.height) stub.style.setProperty("height", `${verdict.height}px`, "important");
    stub.replaceChildren();
    fill(stub, revealAllowed() ? createViewButton(post) : null);
  }

  function createViewButton(post) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `${STUB}-btn`;
    button.textContent = ftMessage("viewAnyway");
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      verdicts.get(post).revealed = true;
      restore(post);
    });
    return button;
  }

  return { sync, disable };
}
