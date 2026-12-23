const { createIcon, onAccessChanged } = globalThis.FT_PLATFORMS;
const { hideOptions, isOn, timer, isLocked, chosenMode, modeNow, modeText, offersBreak, saveMode } = globalThis.FT_SETTINGS;
const toggle = document.getElementById("mainToggle");
const enabledToggle = document.getElementById("enabledToggle");
const extensionStatusLabel = document.getElementById("extensionStatusLabel");
const timerBtn = document.getElementById("timerBtn");
const timerDisplay = document.getElementById("timerDisplay");
const timerTypeLabel = document.getElementById("timerTypeLabel");
const breakBtn = document.getElementById("breakBtn");
const toggleLockedLabel = document.getElementById("toggleLockedLabel");
const githubBtn = document.getElementById("githubBtn");
const settingsBtn = document.getElementById("settingsBtn");
const statShorts = document.getElementById("statShorts");
const mainView = document.getElementById("main-view");
const platformDetail = document.getElementById("platform-detail");
const backBtn = document.getElementById("backBtn");
const detailTitle = document.getElementById("detailTitle");
const msg = (key, substitutions) =>
  globalThis.FT_I18N?.message(key, substitutions) || "";
// What storage holds now, kept current by the change listener.
let stored = {};
let currentPlatform = null;
let timerInterval = null;
let timerEndTime = null;
const PLATFORM_NAMES = {
  yt: msg("platformYoutube"),
  ig: msg("platformInstagram"),
  tt: msg("platformTiktok"),
  fb: msg("platformFacebook"),
  li: msg("platformLinkedin"),
  rd: msg("platformReddit"),
};
let reviewHideTimeout = null;
let reviewRestoreFocus = null;
document.addEventListener("DOMContentLoaded", () => {
  setTimeout(() => document.body.classList.remove("preload"), 100);
  initReviewPrompt();
  chrome.storage.local.get(
    null,
    // A failed storage read passes undefined; fall back to defaults.
    (result = {}) => {
      stored = result;
      setBreakPromptVisible(offersBreak(stored));
      checkReviewPrompt(result.ft_stats_blocked || 0);
      const isEnabled = isOn(stored, "ft_enabled");
      if (enabledToggle) enabledToggle.checked = isEnabled;
      toggle.checked = result.focusMode !== false;
      applyExtensionEnabledState(isEnabled);
      timerBtn.textContent = msg("startTimer");
      const isDark = resolveDarkMode(result.darkMode);
      applyTheme(isDark);
      updateStats(result.ft_stats_blocked || 0);
      onAccessChanged((allowedSites) => updatePlatformVisibility(allowedSites));
      if (result.ft_timer_end && result.ft_timer_end > Date.now()) {
        startTimerDisplay(result.ft_timer_end, result.ft_timer_type);
      }
      setupEventListeners();
      applyControlState();
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === "local") {
          for (const [key, { newValue }] of Object.entries(changes)) {
            if (newValue === undefined) delete stored[key];
            else stored[key] = newValue;
          }
          if (changes.lockSettings || changes.ft_timer_end || changes.ft_enabled) applyControlState();
          if (changes.platformSettings) updateAllPlatformIcons();
          if (changes.focusMode && !timerEndTime) {
            toggle.checked = changes.focusMode.newValue !== false;
          }
          if (changes.ft_enabled) {
            const isEnabled = changes.ft_enabled.newValue !== false;
            if (enabledToggle) enabledToggle.checked = isEnabled;
            applyExtensionEnabledState(isEnabled);
          }
          if (changes.ft_timer_end || changes.ft_timer_type) showTimer();
          if (changes.ft_work_session_ended) setBreakPromptVisible(offersBreak(stored));
          if (changes.darkMode) {
            applyTheme(resolveDarkMode(changes.darkMode.newValue));
          }
          if (changes.ft_stats_blocked) {
            const blocked = changes.ft_stats_blocked.newValue || 0;
            updateStats(blocked);
            // A prompt that is already open keeps its count current or hides;
            // a new prompt waits until the popup is opened again.
            if (document.getElementById("review-prompt")?.classList.contains("show")) {
              checkReviewPrompt(blocked);
            }
          }
        }
      });
    },
  );
});
// While FocusTube is off, or a timer has locked the settings, what cannot be used is disabled, not just dimmed.
function applyControlState() {
  const locked = isLocked(stored);
  const off = !isOn(stored, "ft_enabled");
  document.body.classList.toggle("settings-locked", locked);
  timerBtn.disabled = off || (locked && timerBtn.classList.contains("active"));
  timerBtn.title = locked && timerBtn.disabled ? msg("lockSettingsDuringTimerDescription") : "";
  if (enabledToggle) enabledToggle.disabled = locked;
  document.querySelectorAll(".platform-icon, #breakBtn, #skipBreakBtn").forEach((button) => {
    button.disabled = off;
  });
  document.querySelectorAll(".mini-switch input").forEach((input) => {
    input.disabled = off || locked;
  });
  renderModeOptions();
}
function applyExtensionEnabledState(isEnabled) {
  document.body.classList.toggle("ft-disabled", !isEnabled);
  if (extensionStatusLabel)
    extensionStatusLabel.textContent = isEnabled
      ? msg("enabled")
      : msg("disabled");
}
function updateStats(blocked) {
  if (statShorts)
    statShorts.textContent = msg("blockedCount", [String(blocked)]);
}
function applyTheme(isDark) {
  document.body.classList.toggle("dark-mode", Boolean(isDark));
}
function resolveDarkMode(value) {
  if (value === undefined) return true;
  return value === true || value === 1 || value === "true";
}
function setBreakPromptVisible(isVisible) {
  const breakWrapper = document.getElementById("breakWrapper");
  if (breakWrapper) breakWrapper.classList.toggle("hidden", !isVisible);
  if (breakBtn) breakBtn.classList.toggle("hidden", !isVisible);
}
// Shows the running timer, or what follows it.
function showTimer() {
  const { active, end } = timer(stored);
  if (active) {
    setBreakPromptVisible(false);
    startTimerDisplay(end, stored.ft_timer_type);
  } else {
    resetTimerUI();
    setBreakPromptVisible(offersBreak(stored));
  }
}
// Reads storage again after a request the background could not confirm.
function reloadTimer() {
  chrome.storage.local.get(null, (result) => {
    if (chrome.runtime.lastError) {
      void chrome.runtime.lastError;
      return;
    }
    stored = result;
    showTimer();
  });
}
function updateAllPlatformIcons() {
  document.querySelectorAll(".platform-icon").forEach((icon) => {
    updatePlatformIcon(icon, modeNow(stored, icon.dataset.platform));
  });
  renderModeOptions();
}
function renderModeOptions() {
  if (!currentPlatform) return;
  const { isWork } = timer(stored);
  const activeMode = isWork ? "strict" : chosenMode(stored, currentPlatform);
  const unusable = isLocked(stored) || !isOn(stored, "ft_enabled");
  document.querySelectorAll(".mode-option-detail").forEach((option) => {
    const input = option.querySelector(".mode-input");
    input.checked = input.value === activeMode;
    input.disabled = unusable || (isWork && !input.checked);
    option.classList.toggle("selected", input.checked);
    option.classList.toggle("disabled", input.disabled);
  });
}
function updatePlatformVisibility(allowedSites) {
  const platformGrid = document.querySelector(".platform-grid");
  if (!platformGrid) return;
  document.getElementById("noSites").classList.toggle("hidden", allowedSites.length > 0);
  if (currentPlatform && !allowedSites.includes(currentPlatform)) hidePlatformDetail();
  const visiblePlatforms = allowedSites.filter((site) => isOn(stored, `popup_visible_${site}`));
  platformGrid.replaceChildren();
  // Three per row, but four as two pairs so no site sits alone.
  const perRow = visiblePlatforms.length === 4 ? 2 : 3;
  for (let i = 0; i < visiblePlatforms.length; i += perRow) {
    const row = document.createElement("div");
    row.className = "platform-grid-row";
    row.append(...visiblePlatforms.slice(i, i + perRow).map(createPlatformButton));
    platformGrid.appendChild(row);
  }
  updateAllPlatformIcons();
  applyControlState();
}
function createPlatformButton(platform) {
  const btn = document.createElement("button");
  btn.className = "platform-icon";
  btn.dataset.platform = platform;
  btn.title = PLATFORM_NAMES[platform];
  btn.setAttribute(
    "aria-label",
    msg(
      "platformSettings",
      [PLATFORM_NAMES[platform]],
    ),
  );
  const icon = createIcon(platform);
  const badge = document.createElement("span");
  badge.className = "platform-mode-badge";
  badge.setAttribute("aria-hidden", "true");
  badge.textContent = "S";
  btn.append(icon, badge);
  return btn;
}
function updatePlatformIcon(icon, mode) {
  icon.classList.remove("mode-strict", "mode-warn", "mode-allow");
  icon.classList.add(`mode-${mode}`);
  const badge = icon.querySelector(".platform-mode-badge");
  if (badge) badge.textContent = modeText(icon.dataset.platform, mode).letter;
}
function showPlatformDetail(platform) {
  currentPlatform = platform;
  detailTitle.textContent = PLATFORM_NAMES[platform] || platform;
  document.querySelectorAll(".mode-option-detail").forEach((option) => {
    option.querySelector(".mode-desc").textContent = msg(modeText(platform, option.dataset.value).description);
  });
  renderModeOptions();
  const settingsContainer = document.getElementById("platformSettings");
  settingsContainer.replaceChildren();
  const platformToggles = hideOptions.filter(({ site }) => site === platform);
  const performTransition = () => {
    platformDetail.classList.remove("closing");
    const popupControls = document.getElementById("popupControls");
    const startHeight = popupControls.offsetHeight;
    mainView.classList.add("view-hidden");
    platformDetail.classList.remove("hidden");
    backBtn.focus();
    const endHeight = popupControls.offsetHeight;
    if (startHeight !== endHeight) {
      popupControls.style.height = startHeight + "px";
      popupControls.style.transition = "none";
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          popupControls.style.transition =
            "height 200ms cubic-bezier(0.16, 1, 0.3, 1)";
          popupControls.style.height = endHeight + "px";
          const onEnd = () => {
            popupControls.removeEventListener("transitionend", onEnd);
            popupControls.style.height = "";
            popupControls.style.transition = "";
          };
          popupControls.addEventListener("transitionend", onEnd, {
            once: true,
          });
        });
      });
    }
  };
  settingsContainer.append(...platformToggles.map(createHideRow));
  applyControlState();
  performTransition();
}
function createHideRow({ key, label, shortLabel }) {
  const row = document.createElement("div");
  row.className = "platform-setting-row";
  const text = document.createElement("span");
  text.className = "platform-setting-label";
  text.textContent = msg(shortLabel || label);
  const switchLabel = document.createElement("label");
  switchLabel.className = "mini-switch";
  const input = document.createElement("input");
  input.type = "checkbox";
  input.dataset.key = key;
  input.checked = isOn(stored, key);
  input.setAttribute("aria-label", text.textContent);
  const slider = document.createElement("span");
  slider.className = "mini-slider";
  switchLabel.append(input, slider);
  row.append(text, switchLabel);
  return row;
}
function hidePlatformDetail() {
  if (platformDetail.classList.contains("hidden")) return;
  const popupControls = document.getElementById("popupControls");
  const startHeight = popupControls.offsetHeight;
  mainView.classList.remove("view-hidden");
  platformDetail.classList.add("hidden");
  const endHeight = popupControls.offsetHeight;
  if (startHeight !== endHeight) {
    popupControls.style.height = startHeight + "px";
    popupControls.style.transition = "none";
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        popupControls.style.transition =
          "height 200ms cubic-bezier(0.16, 1, 0.3, 1)";
        popupControls.style.height = endHeight + "px";
        const onEnd = () => {
          popupControls.removeEventListener("transitionend", onEnd);
          popupControls.style.height = "";
          popupControls.style.transition = "";
        };
        popupControls.addEventListener("transitionend", onEnd, { once: true });
      });
    });
  }
  document
    .querySelector(`.platform-icon[data-platform="${currentPlatform}"]`)
    ?.focus();
  currentPlatform = null;
}
function setupEventListeners() {
  if (enabledToggle) {
    enabledToggle.addEventListener("change", () => {
      const enabled = enabledToggle.checked;
      chrome.runtime.sendMessage(
        { action: "setExtensionEnabled", enabled },
        (response) => {
          if (chrome.runtime.lastError || !response || response.enabled !== enabled) {
            void chrome.runtime.lastError;
            chrome.storage.local.get(["ft_enabled"], (res) => {
              if (chrome.runtime.lastError) {
                void chrome.runtime.lastError;
                return;
              }
              const durableEnabled = res.ft_enabled !== false;
              enabledToggle.checked = durableEnabled;
              applyExtensionEnabledState(durableEnabled);
            });
            return;
          }
          applyExtensionEnabledState(enabled);
        },
      );
    });
  }
  toggle.addEventListener("change", () => {
    chrome.storage.local.set({ focusMode: toggle.checked });
  });
  // On Firefox for Android the popup is a full-screen page that stays on top of
  // new tabs, so close it once the tab is open. Desktop popups close anyway.
  const openThenClose = (opening) => {
    Promise.resolve(opening).catch(() => {}).finally(() => window.close());
  };
  if (githubBtn) {
    githubBtn.addEventListener("click", () => {
      openThenClose(chrome.tabs.create({ url: "https://github.com/malekwael229/FocusTube" }));
    });
  }
  document.getElementById("chooseSites").addEventListener("click", () => {
    openThenClose(chrome.tabs.create({ url: chrome.runtime.getURL("welcome.html") }));
  });
  if (settingsBtn) {
    settingsBtn.addEventListener("click", () => {
      openThenClose(chrome.runtime.openOptionsPage());
    });
  }
  if (backBtn) {
    backBtn.addEventListener("click", hidePlatformDetail);
  }
  document.addEventListener("click", handleDocumentClick);
  document.addEventListener("change", handleSettingChange);
  chrome.storage.onChanged.addListener((changes) => {
    for (const [key, { newValue }] of Object.entries(changes)) {
      const input = document.querySelector(`.mini-switch input[data-key="${key}"]`);
      if (input) input.checked = isOn({ [key]: newValue }, key);
    }
  });
  timerBtn.addEventListener("click", () => {
    if (timerBtn.classList.contains("active")) {
      chrome.runtime.sendMessage({ action: "stopTimer" }, (response) => {
        if (response && response.stopped === true) {
          resetTimerUI();
          return;
        }
        void chrome.runtime.lastError;
        reloadTimer();
      });
    } else {
      chrome.storage.local.get(["ft_timer_duration"], (res) => {
        const duration = parseInt(res.ft_timer_duration) || 25;
        chrome.runtime.sendMessage(
          { action: "startTimer", duration },
          (response) => {
            if (response && response.end)
              startTimerDisplay(response.end, "work");
          },
        );
      });
    }
  });
  const breakWrapper = document.getElementById("breakWrapper");
  const skipBreakBtn = document.getElementById("skipBreakBtn");
  if (breakBtn && breakWrapper) {
    breakBtn.addEventListener("click", () => {
      chrome.storage.local.get(["breakDuration"], (res) => {
        const duration = parseInt(res.breakDuration) || 5;
        chrome.runtime.sendMessage(
          { action: "startBreak", duration },
          (response) => {
            if (response && Number.isFinite(response.end) && response.end > Date.now()) {
              setBreakPromptVisible(false);
              startTimerDisplay(response.end, "break");
              return;
            }
            void chrome.runtime.lastError;
            reloadTimer();
          },
        );
      });
    });
    if (skipBreakBtn) {
      skipBreakBtn.addEventListener("click", () => {
        chrome.runtime.sendMessage({ action: "dismissEndedPrompt" }, (response) => {
          if (response && response.dismissed === true) {
            setBreakPromptVisible(false);
            return;
          }
          void chrome.runtime.lastError;
          reloadTimer();
        });
      });
    }
  }
  window.addEventListener("pagehide", cleanup, { once: true });
  window.addEventListener("unload", cleanup, { once: true });
}
function handleDocumentClick(e) {
  const platformIcon = e.target.closest(".platform-icon");
  if (platformIcon) showPlatformDetail(platformIcon.dataset.platform);
}
function handleSettingChange(e) {
  if (e.target.matches(".mode-input") && currentPlatform) {
    const mode = e.target.value;
    saveMode(currentPlatform, mode);
    stored.platformSettings = { ...stored.platformSettings, [currentPlatform]: mode };
    updateAllPlatformIcons();
  }
  if (e.target.matches(".mini-switch input")) {
    if (isLocked(stored)) {
      e.target.checked = !e.target.checked;
      return;
    }
    chrome.storage.local.set({ [e.target.dataset.key]: e.target.checked });
  }
}
function cleanup() {
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  timerEndTime = null;
  document.removeEventListener("click", handleDocumentClick);
  document.removeEventListener("change", handleSettingChange);
}
let timerFadeTimeout = null;
function startTimerDisplay(endTime, type) {
  clearTimeout(timerFadeTimeout);
  timerDisplay.classList.remove("fade-out");
  timerBtn.classList.add("active");
  timerBtn.textContent = msg("stopTimer");
  timerDisplay.classList.remove("hidden", "break");
  timerEndTime = endTime;
  if (type === "break") {
    timerDisplay.classList.add("break");
  }
  if (timerTypeLabel) {
    timerTypeLabel.textContent = msg(type === "break" ? "break" : "focus");
    timerTypeLabel.classList.toggle("break", type === "break");
    timerTypeLabel.classList.remove("hidden");
  }
  if (type === "work") {
    toggle.checked = true;
    toggle.disabled = true;
    if (toggleLockedLabel) toggleLockedLabel.classList.remove("hidden");
  } else if (type === "break") {
    toggle.checked = false;
    toggle.disabled = true;
    if (toggleLockedLabel) toggleLockedLabel.classList.remove("hidden");
  } else {
    toggle.disabled = false;
    if (toggleLockedLabel) toggleLockedLabel.classList.add("hidden");
  }
  updateAllPlatformIcons();
  if (timerInterval) clearInterval(timerInterval);
  const initialRemaining = endTime - Date.now();
  if (initialRemaining > 0) {
    const initMins = Math.floor(initialRemaining / 60000);
    const initSecs = Math.floor((initialRemaining % 60000) / 1000);
    timerDisplay.textContent = `${String(initMins).padStart(2, "0")}:${String(initSecs).padStart(2, "0")}`;
  }
  timerInterval = setInterval(() => {
    if (!timerEndTime || timerEndTime <= Date.now()) {
      resetTimerUI();
      return;
    }
    const remaining = timerEndTime - Date.now();
    const mins = Math.floor(remaining / 60000);
    const secs = Math.floor((remaining % 60000) / 1000);
    timerDisplay.textContent = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }, 1000);
  applyControlState();
}
function resetTimerUI() {
  if (timerInterval) clearInterval(timerInterval);
  timerInterval = null;
  timerEndTime = null;
  timerBtn.classList.remove("active");
  timerBtn.textContent = msg("startTimer");
  toggle.checked = isOn(stored, "focusMode");
  toggle.disabled = false;
  if (toggleLockedLabel) toggleLockedLabel.classList.add("hidden");
  timerDisplay.classList.add("fade-out");
  if (timerTypeLabel) timerTypeLabel.classList.add("hidden");
  clearTimeout(timerFadeTimeout);
  timerFadeTimeout = setTimeout(() => {
    timerDisplay.classList.add("hidden");
    timerDisplay.classList.remove("fade-out");
    timerDisplay.textContent = "00:00";
  }, 100);
  updateAllPlatformIcons();
  applyControlState();
}
const STORE_URLS = {
  chrome:
    "https://chromewebstore.google.com/detail/focustube-distraction-blo/ppdjgkniggbikifojmkindmbhppmoell",
  firefox: "https://addons.mozilla.org/en-US/firefox/addon/focus-tube/",
  edge: "https://microsoftedge.microsoft.com/addons/detail/focustube-distraction-bl/emffahlehkfdlknpmpndaabhigchhoog",
};
function detectBrowser() {
  const ua = navigator.userAgent;
  if (ua.includes("Edg/")) return "edge";
  if (ua.includes("Firefox/")) return "firefox";
  return "chrome";
}
function initReviewPrompt() {
  const prompt = document.getElementById("review-prompt");
  const reviewNow = document.getElementById("reviewNow");
  const reviewLater = document.getElementById("reviewLater");
  const reviewNoThanks = document.getElementById("reviewNoThanks");
  prompt?.addEventListener("keydown", (event) => {
    if (event.key !== "Tab") return;
    if (event.shiftKey && document.activeElement === reviewNow) {
      event.preventDefault();
      reviewNoThanks?.focus();
    } else if (!event.shiftKey && document.activeElement === reviewNoThanks) {
      event.preventDefault();
      reviewNow?.focus();
    }
  });
  if (reviewNow) {
    reviewNow.addEventListener("click", () => {
      chrome.tabs.create({
        url: STORE_URLS[detectBrowser()] || STORE_URLS.chrome,
      });
      dismissReviewPrompt();
    });
  }
  if (reviewLater) {
    reviewLater.addEventListener("click", () => {
      chrome.storage.local.get(["ft_stats_blocked"], (res) => {
        const current = parseInt(res.ft_stats_blocked, 10) || 0;
        const next = current + 20;
        chrome.storage.local.set({ reviewNextBlock: next }, () =>
          hideReviewPrompt(),
        );
      });
    });
  }
  if (reviewNoThanks) {
    reviewNoThanks.addEventListener("click", dismissReviewPrompt);
  }
}
function dismissReviewPrompt() {
  chrome.storage.local.set({
    reviewDismissed: true,
    reviewNextBlock: null,
  });
  hideReviewPrompt();
}
function checkReviewPrompt(blockedCount) {
  chrome.storage.local.get(["reviewDismissed", "reviewNextBlock"], (res) => {
    if (res.reviewDismissed) {
      hideReviewPrompt();
      return;
    }
    const threshold =
      typeof res.reviewNextBlock === "number" ? res.reviewNextBlock : 5;
    if (blockedCount >= threshold) showReviewPrompt(blockedCount);
    else hideReviewPrompt();
  });
}
function showReviewPrompt(blockedCount) {
  const prompt = document.getElementById("review-prompt");
  const controls = document.getElementById("popupControls");
  const blockedCountText = document.getElementById("reviewBlockedCount");
  const currentBlockedCount = Math.max(0, parseInt(blockedCount, 10) || 0);
  if (reviewHideTimeout !== null) {
    clearTimeout(reviewHideTimeout);
    reviewHideTimeout = null;
  }
  if (blockedCountText) {
    blockedCountText.textContent = msg("reviewPrompt", [String(currentBlockedCount)]);
  }
  if (prompt) {
    const wasVisible = prompt.classList.contains("show");
    if (!wasVisible) reviewRestoreFocus = document.activeElement;
    prompt.classList.remove("fade-out");
    prompt.classList.remove("hidden");
    prompt.classList.add("show");
    if (controls) controls.inert = true;
    if (!wasVisible) prompt.querySelector("button")?.focus();
  }
  document.body.classList.add("review-visible");
  document.documentElement.classList.add("review-visible");
}
function hideReviewPrompt() {
  const prompt = document.getElementById("review-prompt");
  const controls = document.getElementById("popupControls");
  const wasVisible = prompt?.classList.contains("show");
  if (prompt && !prompt.classList.contains("hidden")) {
    if (reviewHideTimeout !== null) clearTimeout(reviewHideTimeout);
    prompt.classList.add("fade-out");
    prompt.classList.remove("show");
    reviewHideTimeout = setTimeout(() => {
      prompt.classList.add("hidden");
      prompt.classList.remove("fade-out");
      reviewHideTimeout = null;
    }, 300);
  }
  if (controls) controls.inert = false;
  if (wasVisible) {
    const restoreTarget = controls?.contains(reviewRestoreFocus)
      ? reviewRestoreFocus
      : enabledToggle;
    restoreTarget?.focus();
  }
  reviewRestoreFocus = null;
  document.body.classList.remove("review-visible");
  document.documentElement.classList.remove("review-visible");
}
