const { ids, get, originsFor, granted, createIcon, onAccessChanged } = globalThis.FT_PLATFORMS;
const msg = (key, substitutions) => globalThis.FT_I18N.message(key, substitutions);
const blocksText = {
  yt: msg("siteBlocksYoutube"),
  ig: msg("siteBlocksReels"),
  tt: msg("siteBlocksTiktok"),
  fb: msg("siteBlocksReels"),
  li: msg("siteBlocksLinkedin"),
  rd: msg("siteBlocksReddit"),
};
const chooseView = document.getElementById("chooseView");
const doneView = document.getElementById("doneView");
const doneTitle = document.getElementById("doneTitle");
const saveButton = document.getElementById("saveSites");
const status = document.getElementById("siteStatus");
const lockedNote = document.getElementById("lockedNote");
const inputs = {};
let current = [];
let saving = false;
let lockTimer = null;

function createSiteRow(id) {
  const label = document.createElement("label");
  label.className = "site";
  const icon = createIcon(id);
  icon.classList.add("site-icon");
  const text = document.createElement("span");
  text.className = "site-text";
  const name = document.createElement("span");
  name.className = "site-name";
  name.id = `site-name-${id}`;
  name.textContent = msg(get(id).nameKey);
  const blocks = document.createElement("span");
  blocks.className = "site-blocks";
  blocks.id = `site-blocks-${id}`;
  blocks.textContent = blocksText[id];
  text.append(name, blocks);
  const input = document.createElement("input");
  input.type = "checkbox";
  input.disabled = true;
  input.setAttribute("aria-labelledby", name.id);
  input.setAttribute("aria-describedby", blocks.id);
  input.addEventListener("change", () => { status.textContent = ""; });
  inputs[id] = input;
  label.append(icon, text, input);
  return label;
}

function readLock() {
  return new Promise((resolve) => {
    chrome.storage.local.get(["lockSettings", "ft_enabled", "ft_timer_end"], (stored = {}) => {
      const end = Number(stored.ft_timer_end);
      const locked = stored.lockSettings === true && stored.ft_enabled !== false && end > Date.now();
      resolve({ locked, end });
    });
  });
}

async function applyLock() {
  const { locked, end } = await readLock();
  for (const id of ids) inputs[id].disabled = saving || (locked && current.includes(id));
  lockedNote.hidden = !locked || !current.length;
  clearTimeout(lockTimer);
  if (locked) lockTimer = setTimeout(applyLock, end - Date.now() + 50);
}

function showAccess(allowed) {
  if (saving) return;
  current = allowed;
  for (const id of ids) inputs[id].checked = allowed.includes(id);
  saveButton.textContent = allowed.length ? msg("saveSites") : msg("blockTheseSites");
  applyLock();
}

function siteNames(allowed) {
  const names = allowed.map((id) => msg(get(id).nameKey));
  return new Intl.ListFormat(globalThis.FT_I18N.locale(), { type: "conjunction" }).format(names);
}

function showDone(allowed) {
  doneTitle.textContent = allowed.length
    ? msg("welcomeDone", [siteNames(allowed)])
    : msg("welcomeNoneLeft");
  chooseView.hidden = true;
  doneView.hidden = false;
  doneTitle.focus();
}

function setSaving(value) {
  saving = value;
  saveButton.disabled = value;
}

async function finish(allowed, wanted) {
  if (!allowed) {
    setSaving(false);
    showAccess(await granted());
    for (const id of wanted) inputs[id].checked = true;
    status.textContent = msg("welcomeDenied");
    return;
  }
  const { locked } = await readLock();
  const removed = locked ? [] : current.filter((id) => !wanted.includes(id));
  if (removed.length) {
    await new Promise((resolve) => {
      chrome.permissions.remove({ origins: originsFor(removed) }, () => {
        void chrome.runtime.lastError;
        resolve();
      });
    });
  }
  const now = await granted();
  setSaving(false);
  showAccess(now);
  showDone(now);
}

saveButton.addEventListener("click", () => {
  const wanted = ids.filter((id) => inputs[id].checked);
  if (!wanted.length && !current.length) {
    status.textContent = msg("welcomePickOne");
    return;
  }
  status.textContent = "";
  setSaving(true);
  const added = wanted.filter((id) => !current.includes(id));
  if (!added.length) {
    finish(true, wanted);
    return;
  }
  // The browser only shows its prompt if this runs directly in the click.
  chrome.permissions.request({ origins: originsFor(added) }, (allowed) => {
    void chrome.runtime.lastError;
    finish(allowed === true, wanted);
  });
});

document.getElementById("openSettings").addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});
document.getElementById("changeSites").addEventListener("click", () => {
  doneView.hidden = true;
  chooseView.hidden = false;
  ids.map((id) => inputs[id]).find((input) => !input.disabled)?.focus();
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && (changes.lockSettings || changes.ft_enabled || changes.ft_timer_end)) applyLock();
});

document.getElementById("siteList").append(...ids.map(createSiteRow));
onAccessChanged(showAccess);
