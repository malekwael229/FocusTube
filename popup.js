const { createIcon, onAccessChanged } = globalThis.FT_PLATFORMS;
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
const defaultPlatformSettings = {
  yt: "strict",
  ig: "strict",
  tt: "strict",
  fb: "strict",
  li: "strict",
  rd: "strict",
};
let settings = { ...defaultPlatformSettings };
let currentPlatform = null;
let timerInterval = null;
let timerEndTime = null;
let settingsLocked = false;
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
    [
      "ft_enabled",
      "focusMode",
      "platformSettings",
      "darkMode",
      "ft_timer_end",
      "ft_timer_type",
      "ft_stats_blocked",
      "popup_visible_yt",
      "popup_visible_ig",
      "popup_visible_tt",
      "popup_visible_fb",
      "popup_visible_li",
      "popup_visible_rd",
      "showBreakButton",
      "autoStartBreaks",
      "ft_work_session_ended",
    ],
    // A failed storage read passes undefined; fall back to defaults.
    (result = {}) => {
      if (breakBtn) {
        const autoStartOn = result.autoStartBreaks !== false;
        const workSessionEnded = result.ft_work_session_ended === true;
        const showBtn =
          workSessionEnded && !autoStartOn && result.showBreakButton !== false;
        setBreakPromptVisible(showBtn);
      }
      checkReviewPrompt(result.ft_stats_blocked || 0);
      const isEnabled = result.ft_enabled !== false;
      if (enabledToggle) enabledToggle.checked = isEnabled;
      toggle.checked = result.focusMode !== false;
      applyExtensionEnabledState(isEnabled);
      timerBtn.textContent = msg("startTimer");
      const isDark = resolveDarkMode(result.darkMode);
      applyTheme(isDark);
      settings = { ...defaultPlatformSettings, ...result.platformSettings };
      updateStats(result.ft_stats_blocked || 0);
      onAccessChanged((allowedSites) => updatePlatformVisibility(result, allowedSites));
      if (result.ft_timer_end && result.ft_timer_end > Date.now()) {
        startTimerDisplay(result.ft_timer_end, result.ft_timer_type);
      }
      setupEventListeners();
      refreshSettingsLock();
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === "local") {
          if (changes.lockSettings || changes.ft_timer_end || changes.ft_enabled) {
            refreshSettingsLock();
          }
          if (changes.platformSettings) {
            settings = {
              ...defaultPlatformSettings,
              ...changes.platformSettings.newValue,
            };
            updateAllPlatformIcons();
          }
          if (changes.focusMode && !timerEndTime) {
            toggle.checked = changes.focusMode.newValue !== false;
          }
          if (changes.ft_enabled) {
            const isEnabled = changes.ft_enabled.newValue !== false;
            if (enabledToggle) enabledToggle.checked = isEnabled;
            applyExtensionEnabledState(isEnabled);
          }
          if (changes.ft_timer_end || changes.ft_timer_type) {
            chrome.storage.local.get(["ft_timer_end", "ft_timer_type"], (res) => {
              if (chrome.runtime.lastError) {
                void chrome.runtime.lastError;
                return;
              }
              if (res.ft_timer_end && res.ft_timer_end > Date.now()) {
                setBreakPromptVisible(false);
                startTimerDisplay(res.ft_timer_end, res.ft_timer_type);
              } else {
                resetTimerUI();
              }
            });
          }
          if (
            changes.ft_work_session_ended &&
            changes.ft_work_session_ended.newValue === true
          ) {
            chrome.storage.local.get(
              ["autoStartBreaks", "showBreakButton"],
              (res) => {
                const autoStartOn = res.autoStartBreaks !== false;
                const showBtn = !autoStartOn && res.showBreakButton !== false;
                setBreakPromptVisible(showBtn);
              },
            );
          } else if (changes.ft_work_session_ended) {
            setBreakPromptVisible(false);
          }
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
function refreshSettingsLock() {
  chrome.storage.local.get(["lockSettings", "ft_enabled", "ft_timer_end"], (res) => {
    if (chrome.runtime.lastError) {
      void chrome.runtime.lastError;
      return;
    }
    settingsLocked =
      res.lockSettings === true &&
      res.ft_enabled !== false &&
      Number(res.ft_timer_end) > Date.now();
    applySettingsLock();
  });
}
function applySettingsLock() {
  document.body.classList.toggle("settings-locked", settingsLocked);
  timerBtn.disabled = settingsLocked && timerBtn.classList.contains("active");
  timerBtn.title = timerBtn.disabled ? msg("lockSettingsDuringTimerDescription") : "";
  if (enabledToggle) enabledToggle.disabled = settingsLocked;
  document.querySelectorAll(".mini-switch input").forEach((input) => {
    input.disabled = settingsLocked;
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
function reconcileBreakState() {
  chrome.storage.local.get(
    ["ft_timer_end", "ft_timer_type", "ft_work_session_ended", "autoStartBreaks", "showBreakButton"],
    (res) => {
      if (chrome.runtime.lastError) {
        void chrome.runtime.lastError;
        return;
      }
      if (res.ft_timer_end && res.ft_timer_end > Date.now()) {
        setBreakPromptVisible(false);
        startTimerDisplay(res.ft_timer_end, res.ft_timer_type);
        return;
      }
      resetTimerUI();
      setBreakPromptVisible(
        res.ft_work_session_ended === true &&
          res.autoStartBreaks === false &&
          res.showBreakButton !== false,
      );
    },
  );
}
function updateAllPlatformIcons() {
  chrome.storage.local.get(["ft_timer_end", "ft_timer_type"], (res) => {
    const isWorkTimer =
      res.ft_timer_end &&
      res.ft_timer_end > Date.now() &&
      res.ft_timer_type === "work";
    document.querySelectorAll(".platform-icon").forEach((icon) => {
      const platform = icon.dataset.platform;
      const mode = isWorkTimer ? "strict" : settings[platform] || "strict";
      updatePlatformIcon(icon, mode);
    });
  });
  renderModeOptions();
}
function renderModeOptions() {
  if (!currentPlatform) return;
  chrome.storage.local.get(["ft_timer_end", "ft_timer_type"], (res) => {
    if (!currentPlatform) return;
    const isWorkTimer =
      res.ft_timer_end &&
      res.ft_timer_end > Date.now() &&
      res.ft_timer_type === "work";
    const activeMode = isWorkTimer ? "strict" : settings[currentPlatform];
    document.querySelectorAll(".mode-option-detail").forEach((option) => {
      const input = option.querySelector(".mode-input");
      input.checked = input.value === activeMode;
      input.disabled = settingsLocked || (isWorkTimer && !input.checked);
      option.classList.toggle("selected", input.checked);
      option.classList.toggle("disabled", input.disabled);
    });
  });
}
function updatePlatformVisibility(visibility, allowedSites) {
  const platformGrid = document.querySelector(".platform-grid");
  if (!platformGrid) return;
  document.getElementById("noSites").classList.toggle("hidden", allowedSites.length > 0);
  if (currentPlatform && !allowedSites.includes(currentPlatform)) hidePlatformDetail();
  const visiblePlatforms = allowedSites.filter(
    (p) => visibility[`popup_visible_${p}`] !== false,
  );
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
  if (badge) {
    badge.textContent = mode === "strict" ? "S" : mode === "warn" ? "W" : "P";
  }
}
const PLATFORM_SETTINGS = {
  yt: [
    { key: "hide_yt_shorts_nav", labelKey: "hideShortsButton" },
    { key: "hide_yt_shorts_shelves", labelKey: "hideShortsShelves" },
    { key: "hide_yt_most_relevant_shelf", labelKey: "hideMostRelevantShelfShort" },
    { key: "hide_yt_playables", labelKey: "hidePlayables" },
  ],
  ig: [
    { key: "hide_ig_stories", labelKey: "hideStories" },
    { key: "hide_ig_reels_nav", labelKey: "hideReelsButton" },
    { key: "hide_ig_suggested", labelKey: "hideSuggestedPosts", defaultValue: false },
  ],
  fb: [
    { key: "hide_fb_stories", labelKey: "hideStories" },
    { key: "hide_fb_reels_nav", labelKey: "hideReelsButton" },
    {
      key: "hide_fb_people_you_might_know",
      labelKey: "hidePeopleYouMightKnow",
    },
  ],
  li: [
    { key: "hide_li_feed", labelKey: "hideFeed" },
    { key: "hide_li_addfeed", labelKey: "hideAddToFeedShort" },
    { key: "hide_li_suggested", labelKey: "hideSuggestedPosts", defaultValue: false },
    { key: "hide_li_activity", labelKey: "hideNetworkActivity", defaultValue: false },
  ],
  tt: [],
  rd: [],
};
function showPlatformDetail(platform) {
  currentPlatform = platform;
  detailTitle.textContent = PLATFORM_NAMES[platform] || platform;
  const descriptionPrefix =
    { li: "modeLinkedin", rd: "modeReddit" }[platform] || "mode";
  const modeNames = { strict: "Strict", warn: "Warn", allow: "Passive" };
  document.querySelectorAll(".mode-option-detail").forEach((option) => {
    option.querySelector(".mode-desc").textContent = msg(
      `${descriptionPrefix}${modeNames[option.dataset.value]}Description`,
    );
  });
  renderModeOptions();
  const settingsContainer = document.getElementById("platformSettings");
  settingsContainer.replaceChildren();
  const platformToggles = PLATFORM_SETTINGS[platform] || [];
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
  if (platformToggles.length > 0) {
    chrome.storage.local.get(
      platformToggles.map((t) => t.key),
      (result) => {
        platformToggles.forEach((toggle) => {
          const defaultValue = toggle.defaultValue !== false;
          const isChecked = result[toggle.key] === undefined
            ? defaultValue
            : result[toggle.key] === true;
          const row = document.createElement("div");
          row.className = "platform-setting-row";
          const label = document.createElement("span");
          label.className = "platform-setting-label";
          label.textContent = msg(toggle.labelKey);
          const switchLabel = document.createElement("label");
          switchLabel.className = "mini-switch";
          const input = document.createElement("input");
          input.type = "checkbox";
          input.dataset.key = toggle.key;
          input.checked = isChecked;
          input.disabled = settingsLocked;
          input.setAttribute("aria-label", msg(toggle.labelKey));
          const slider = document.createElement("span");
          slider.className = "mini-slider";
          switchLabel.append(input, slider);
          row.append(label, switchLabel);
          settingsContainer.appendChild(row);
        });
        performTransition();
      },
    );
  } else {
    performTransition();
  }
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
      const toggle = document.querySelector(
        `.mini-switch input[data-key="${key}"]`,
      );
      if (toggle) {
        const descriptor = Object.values(PLATFORM_SETTINGS)
          .flat()
          .find((setting) => setting.key === key);
        const defaultValue = descriptor ? descriptor.defaultValue !== false : true;
        toggle.checked = newValue === undefined ? defaultValue : newValue === true;
      }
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
        chrome.storage.local.get(["ft_timer_end", "ft_timer_type"], (res) => {
          if (chrome.runtime.lastError) {
            void chrome.runtime.lastError;
            return;
          }
          if (res.ft_timer_end && res.ft_timer_end > Date.now()) {
            startTimerDisplay(res.ft_timer_end, res.ft_timer_type);
          } else {
            resetTimerUI();
          }
        });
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
            reconcileBreakState();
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
          chrome.storage.local.get(["ft_work_session_ended"], (res) => {
            if (chrome.runtime.lastError) {
              void chrome.runtime.lastError;
              return;
            }
            if (res.ft_work_session_ended === true) {
              setBreakPromptVisible(true);
            } else {
              setBreakPromptVisible(false);
            }
          });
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
let modeWrites = Promise.resolve();
// Saves run one at a time, so quick changes to several sites cannot overwrite each other.
function saveMode(platform, mode) {
  modeWrites = modeWrites.then(() => new Promise((resolve) => {
    chrome.storage.local.get(["platformSettings"], (result) => {
      if (chrome.runtime.lastError) return resolve();
      chrome.storage.local.set({
        platformSettings: { ...result.platformSettings, [platform]: mode },
      }, () => {
        void chrome.runtime.lastError;
        resolve();
      });
    });
  }));
}
function handleSettingChange(e) {
  if (e.target.matches(".mode-input") && currentPlatform) {
    const mode = e.target.value;
    saveMode(currentPlatform, mode);
    settings[currentPlatform] = mode;
    updateAllPlatformIcons();
  }
  if (e.target.matches(".mini-switch input")) {
    if (settingsLocked) {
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
  applySettingsLock();
}
function resetTimerUI() {
  if (timerInterval) clearInterval(timerInterval);
  timerInterval = null;
  timerEndTime = null;
  chrome.storage.local.get(["ft_timer_end", "ft_timer_type"], (res) => {
    if (res.ft_timer_end && res.ft_timer_end > Date.now()) {
      startTimerDisplay(res.ft_timer_end, res.ft_timer_type);
      return;
    }
    timerBtn.classList.remove("active");
    chrome.storage.local.get(["focusMode"], (res2) => {
      timerBtn.textContent = msg("startTimer");
      toggle.checked = res2.focusMode !== false;
    });
    timerDisplay.classList.add("fade-out");
    if (timerTypeLabel) timerTypeLabel.classList.add("hidden");
    clearTimeout(timerFadeTimeout);
    timerFadeTimeout = setTimeout(() => {
      timerDisplay.classList.add("hidden");
      timerDisplay.classList.remove("fade-out");
      timerDisplay.textContent = "00:00";
    }, 100);
    toggle.disabled = false;
    if (toggleLockedLabel) toggleLockedLabel.classList.add("hidden");
    updateAllPlatformIcons();
    refreshSettingsLock();
  });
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
