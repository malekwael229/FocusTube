const { sites: SITES, modes: MODES, hideOptions, isOn, timer, isLocked, chosenMode, modeNow, modeText, saveMode } = globalThis.FT_SETTINGS;
const msg = (key, substitutions) =>
  globalThis.FT_I18N?.message(key, substitutions) || "";

document.addEventListener("DOMContentLoaded", function () {
  const defaultSettings = globalThis.FT_SETTINGS.defaults;
  const importBooleanKeys = new Set([
    ...Object.keys(defaultSettings).filter(
      (key) => typeof defaultSettings[key] === "boolean",
    ),
    "tutorialCompleted",
    "reviewDismissed",
    "ft_work_session_ended",
    "ft_debug",
  ]);
  const importNumberKeys = new Set([
    ...Object.keys(defaultSettings).filter(
      (key) => typeof defaultSettings[key] === "number",
    ),
    "ft_timer_end",
    "reviewLaterTime",
    "reviewNextBlock",
  ]);
  const allowedDurationValues = {
    ft_timer_duration: new Set([15, 25, 30, 45, 60]),
    breakDuration: new Set([5, 10, 15]),
  };
  const importNullableNumberKeys = new Set([
    "ft_timer_end",
    "reviewLaterTime",
    "reviewNextBlock",
  ]);
  const importStringKeys = new Set([
    ...Object.keys(defaultSettings).filter(
      (key) => typeof defaultSettings[key] === "string",
    ),
    "ft_timer_type",
  ]);
  const importPlatformModes = new Set(MODES);
  const hasOwn = (object, key) =>
    Object.prototype.hasOwnProperty.call(object, key);
  function sanitizeImportData(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return { errorKey: "importObjectRequired" };
    }
    const sanitized = {};
    const invalidKeys = [];
    importBooleanKeys.forEach((key) => {
      if (!hasOwn(raw, key)) return;
      if (typeof raw[key] === "boolean") sanitized[key] = raw[key];
      else invalidKeys.push(key);
    });
    importNumberKeys.forEach((key) => {
      if (!hasOwn(raw, key)) return;
      if (raw[key] === null) {
        if (importNullableNumberKeys.has(key)) {
          sanitized[key] = null;
        } else {
          invalidKeys.push(key);
        }
        return;
      }
      if (
        key === "reviewNextBlock" &&
        (typeof raw[key] !== "number" || !Number.isSafeInteger(raw[key]))
      ) {
        invalidKeys.push(key);
        return;
      }
      const value = Number(raw[key]);
      const allowedDurations = allowedDurationValues[key];
      if (
        Number.isFinite(value) &&
        value >= 0 &&
        (key !== "ft_timer_end" || value > 0) &&
        (!allowedDurations || allowedDurations.has(value))
      ) {
        sanitized[key] = key === "ft_stats_blocked" ? Math.floor(value) : value;
      } else {
        invalidKeys.push(key);
      }
    });
    importStringKeys.forEach((key) => {
      if (!hasOwn(raw, key)) return;
      const value = raw[key];
      if (key === "accentColor") {
        if (typeof value === "string" && /^#[0-9A-Fa-f]{6}$/.test(value)) {
          sanitized[key] = value;
        } else {
          invalidKeys.push(key);
        }
        return;
      }
      if (key === "ft_timer_type") {
        if (value === "work" || value === "break") {
          sanitized[key] = value;
        } else {
          invalidKeys.push(key);
        }
        return;
      }
      if (typeof value === "string") sanitized[key] = value;
      else invalidKeys.push(key);
    });
    if (hasOwn(raw, "platformSettings")) {
      if (
        !raw.platformSettings ||
        typeof raw.platformSettings !== "object" ||
        Array.isArray(raw.platformSettings)
      ) {
        invalidKeys.push("platformSettings");
      } else {
        const platformSettings = {};
        SITES.forEach((platform) => {
          if (!hasOwn(raw.platformSettings, platform)) return;
          const mode = raw.platformSettings[platform];
          if (importPlatformModes.has(mode)) {
            platformSettings[platform] = mode;
          } else {
            invalidKeys.push(`platformSettings.${platform}`);
          }
        });
        if (Object.keys(platformSettings).length > 0) {
          sanitized.platformSettings = platformSettings;
        }
      }
    }
    const hasTimerEnd = hasOwn(raw, "ft_timer_end");
    const hasTimerType = hasOwn(raw, "ft_timer_type");
    if (hasTimerEnd !== hasTimerType) {
      return {
        errorKey: "importTimerFieldsTogether",
      };
    }
    if (hasTimerEnd && hasTimerType && raw.ft_timer_end === null) {
      delete sanitized.ft_timer_end;
      delete sanitized.ft_timer_type;
    }
    if (invalidKeys.length > 0) {
      return {
        errorKey: "importInvalidValues",
        errorArgs: [invalidKeys.join(", ")],
      };
    }
    return { sanitized };
  }
  const customSelectParts = new WeakMap();
  const selectRevisions = new WeakMap();
  function getSelectRevision(select) {
    return selectRevisions.get(select) || 0;
  }
  function advanceSelectRevision(select) {
    const revision = getSelectRevision(select) + 1;
    selectRevisions.set(select, revision);
    return revision;
  }
  function updateCustomSelectDisabledState(select) {
    const parts = customSelectParts.get(select);
    if (!parts) return;
    const disabled = select.disabled;
    parts.trigger.disabled = disabled;
    parts.trigger.setAttribute("aria-disabled", String(disabled));
    parts.trigger.classList.toggle("disabled-look", disabled);
  }
  function syncSelect(select, value, expectedRevision) {
    if (
      expectedRevision !== undefined &&
      getSelectRevision(select) !== expectedRevision
    ) {
      return false;
    }
    if (value !== undefined && value !== null) select.value = String(value);
    const parts = customSelectParts.get(select);
    if (!parts) return false;
    const selectedOption = select.options[select.selectedIndex];
    if (selectedOption) {
      parts.trigger.querySelector("span").textContent = selectedOption.text;
      parts.optionsList
        .querySelectorAll(".custom-option")
        .forEach((el) => {
          el.classList.remove("selected");
          el.setAttribute("aria-pressed", "false");
        });
      const matchingOption = Array.from(
        parts.optionsList.querySelectorAll(".custom-option"),
      ).find((option) => option.dataset.value === selectedOption.value);
      if (matchingOption) {
        matchingOption.classList.add("selected");
        matchingOption.setAttribute("aria-pressed", "true");
      }
    }
    updateCustomSelectDisabledState(select);
    if (expectedRevision === undefined) {
      customSelectParts.get(select).wrapper.hidden = false;
    }
    return true;
  }
  function hydrateSelect(select, value, expectedRevision) {
    if (!syncSelect(select, value, expectedRevision)) return false;
    const parts = customSelectParts.get(select);
    parts.wrapper.hidden = false;
    return true;
  }
  function loadSettings() {
    const focusSelect = document.getElementById("focusDuration");
    const breakSelect = document.getElementById("breakDuration");
    const focusRevision = focusSelect ? getSelectRevision(focusSelect) : 0;
    const breakRevision = breakSelect ? getSelectRevision(breakSelect) : 0;
    chrome.storage.local.get(defaultSettings, function (items) {
      if (focusSelect) {
        hydrateSelect(
          focusSelect,
          items.ft_timer_duration ?? defaultSettings.ft_timer_duration,
          focusRevision,
        );
      }
      if (breakSelect) {
        hydrateSelect(
          breakSelect,
          items.breakDuration ?? defaultSettings.breakDuration,
          breakRevision,
        );
      }
      if (document.getElementById("theme")) {
        document.getElementById("theme").value = items.darkMode
          ? "dark"
          : "light";
      }
      setToggle("autoStartBreaks", items.autoStartBreaks);
      updateBreakButtonVisibility(items.autoStartBreaks !== false);
      setToggle("showBreakButton", items.showBreakButton);
      setToggle("lockSettings", items.lockSettings);
      setToggle("showNotifications", items.showNotifications);
      SITES.forEach((site) => setToggle(`popup_visible_${site}`, items[`popup_visible_${site}`]));
      setToggle("restrictHiddenPlatforms", items.restrictHiddenPlatforms);
      setToggle("visualHideHiddenPlatforms", items.visualHideHiddenPlatforms);
      showTotalBlocked(items.ft_stats_blocked);
      const accentColor = items.accentColor || "#4facfe";
      applyAccentColor(accentColor);
      document.querySelectorAll(".color-preset").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.color === accentColor);
      });
      applyExtensionEnabledState(items.ft_enabled !== false);
    });
  }
  function showTotalBlocked(count) {
    const total = Number(count) || 0;
    document.getElementById("totalBlocked").textContent = total;
    document.getElementById("totalBlockedCard").hidden = total === 0;
  }
  function setToggle(id, value) {
    const toggle = document.getElementById(id);
    if (toggle) {
      toggle.checked = value;
    }
  }
  function updateBreakButtonVisibility(autoStartOn) {
    document.getElementById("showBreakButton")
      ?.closest(".setting-row").classList.toggle("hidden-row", autoStartOn);
  }
  function saveSetting(key, value) {
    const setting = {};
    if (key === "focusDuration") {
      key = "ft_timer_duration";
      value = Number(value);
    }
    if (key === "breakDuration") value = Number(value);
    if (key === "strictMode") key = "focusMode";
    if (key === "theme") {
      key = "darkMode";
      value = value === "dark";
    }
    setting[key] = value;
    chrome.storage.local.set(setting);
  }
  function setExtensionEnabled(enabled) {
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
            setToggle("ft_enabled", durableEnabled);
            applyExtensionEnabledState(durableEnabled);
            updateDisabledState();
          });
          return;
        }
        applyExtensionEnabledState(enabled);
        updateDisabledState();
      },
    );
  }
  document.querySelectorAll(".toggle-input").forEach((toggle) => {
    toggle.addEventListener("change", function () {
      if (this.id === "ft_enabled") {
        setExtensionEnabled(this.checked);
        return;
      }
      saveSetting(this.id, this.checked);
      if (this.id === "autoStartBreaks") {
        updateBreakButtonVisibility(this.checked);
      }
    });
  });
  document.querySelectorAll(".select-dropdown").forEach((select) => {
    initCustomSelect(select);
  });
  document.querySelectorAll(".setting-row .toggle-input").forEach((input) => {
    const label = input.closest(".setting-row")?.querySelector(".setting-label");
    if (!label) return;
    label.id ||= `${input.id}-label`;
    input.setAttribute("aria-labelledby", label.id);
  });
  function initCustomSelect(select) {
    const wrapper = document.createElement("div");
    wrapper.className = "custom-select-wrapper";
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "custom-select-trigger";
    trigger.setAttribute("aria-expanded", "false");
    const label = select.closest(".setting-row")?.querySelector(".setting-label");
    if (label) {
      label.id ||= `${select.id}-label`;
      trigger.setAttribute("aria-labelledby", `${label.id} ${select.id}-selected-text`);
    }
    const selectedOption = select.options[select.selectedIndex];
    const selectedText = document.createElement("span");
    selectedText.id = `${select.id}-selected-text`;
    selectedText.textContent = selectedOption
      ? selectedOption.text
      : msg("select");
    const arrowSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    arrowSvg.setAttribute("class", "custom-arrow");
    arrowSvg.setAttribute("viewBox", "0 0 24 24");
    arrowSvg.setAttribute("fill", "none");
    arrowSvg.setAttribute("stroke", "currentColor");
    arrowSvg.setAttribute("stroke-width", "2");
    arrowSvg.setAttribute("stroke-linecap", "round");
    arrowSvg.setAttribute("stroke-linejoin", "round");
    const arrowLine = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "polyline",
    );
    arrowLine.setAttribute("points", "6 9 12 15 18 9");
    arrowSvg.appendChild(arrowLine);
    trigger.append(selectedText, arrowSvg);
    const optionsList = document.createElement("div");
    optionsList.className = "custom-options";
    optionsList.id = `${select.id}-options`;
    trigger.setAttribute("aria-controls", optionsList.id);
    Array.from(select.options).forEach((option) => {
      const optDiv = document.createElement("button");
      optDiv.type = "button";
      optDiv.className = `custom-option ${option.selected ? "selected" : ""}`;
      optDiv.dataset.value = option.value;
      optDiv.textContent = option.text;
      optDiv.setAttribute("aria-pressed", String(option.selected));
      optDiv.addEventListener("click", (e) => {
        e.stopPropagation();
        if (select.disabled) return;
        select.value = option.value;
        select.dispatchEvent(new Event("change"));
        wrapper.classList.remove("open");
        trigger.setAttribute("aria-expanded", "false");
        trigger.focus();
      });
      optionsList.appendChild(optDiv);
    });
    trigger.addEventListener("click", (e) => {
      e.stopPropagation();
      if (select.disabled) return;
      document.querySelectorAll(".custom-select-wrapper").forEach((w) => {
        if (w !== wrapper) {
          w.classList.remove("open");
          w.querySelector(".custom-select-trigger")?.setAttribute("aria-expanded", "false");
        }
      });
      wrapper.classList.toggle("open");
      trigger.setAttribute("aria-expanded", String(wrapper.classList.contains("open")));
    });
    wrapper.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && wrapper.classList.contains("open")) {
        wrapper.classList.remove("open");
        trigger.setAttribute("aria-expanded", "false");
        trigger.focus();
      }
    });
    wrapper.appendChild(trigger);
    wrapper.appendChild(optionsList);
    wrapper.hidden = true;
    customSelectParts.set(select, { wrapper, trigger, optionsList });
    select.parentNode.insertBefore(wrapper, select.nextSibling);
    select.addEventListener("change", () => {
      advanceSelectRevision(select);
      syncSelect(select, select.value);
    });
  }
  document.addEventListener("click", () => {
    document
      .querySelectorAll(".custom-select-wrapper")
      .forEach((w) => {
        w.classList.remove("open");
        w.querySelector(".custom-select-trigger")?.setAttribute("aria-expanded", "false");
      });
  });
  document.querySelectorAll(".custom-select").forEach((select) => {
    select.addEventListener("change", function () {
      saveSetting(this.id, this.value);
    });
  });
  const exportBtn = document.getElementById("exportData");
  if (exportBtn) {
    exportBtn.addEventListener("click", function () {
      chrome.storage.local.get(null, function (items) {
        const dataStr = JSON.stringify(items, null, 2);
        const blob = new Blob([dataStr], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "focustube-settings-backup.json";
        a.click();
        URL.revokeObjectURL(url);
      });
    });
  }
  const importBtn = document.getElementById("importData");
  const importFile = document.getElementById("importFile");
  if (importBtn && importFile) {
    importBtn.addEventListener("click", () => importFile.click());
    importFile.addEventListener("change", function (e) {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = function (e) {
        try {
          const data = JSON.parse(e.target.result);
          const { sanitized, errorKey, errorArgs } = sanitizeImportData(data);
          if (errorKey) {
            alert(msg(errorKey, errorArgs));
            return;
          }
          if (!sanitized || Object.keys(sanitized).length === 0) {
            alert(msg("importNoSupportedSettings"));
            return;
          }
          if (
            confirm(
              msg("importConfirm"),
            )
          ) {
            chrome.runtime.sendMessage(
              { action: "replaceSettings", settings: sanitized },
              (response) => {
                if (!response || response.replaced !== true) {
                  alert(msg("importReplaceFailed"));
                  return;
                }
                alert(msg("importSuccess"));
                location.reload();
              },
            );
          }
        } catch (err) {
          alert(msg("importInvalidJson"));
        }
      };
      reader.readAsText(file);
      importFile.value = "";
    });
  }
  const resetBtn = document.getElementById("resetSettings");
  if (resetBtn) {
    resetBtn.addEventListener("click", function () {
      if (!confirm(msg("resetConfirm"))) return;
      // Reset restores settings; the blocked count and review choices are kept.
      chrome.storage.local.get(["ft_stats_blocked", "reviewDismissed", "reviewNextBlock"], (res) => {
        const kept = chrome.runtime.lastError ? {} : res;
        const settings = { ...defaultSettings, ft_stats_blocked: Number(kept.ft_stats_blocked) || 0 };
        if (kept.reviewDismissed === true) settings.reviewDismissed = true;
        if (typeof kept.reviewNextBlock === "number") settings.reviewNextBlock = kept.reviewNextBlock;
        chrome.runtime.sendMessage(
          { action: "replaceSettings", settings },
          function (response) {
            if (!response || response.replaced !== true) return;
            loadSettings();
            location.reload();
          },
        );
      });
    });
  }
  const clearBtn = document.getElementById("clearData");
  if (clearBtn) {
    clearBtn.addEventListener("click", function () {
      if (
        confirm(
          msg("clearAllConfirm"),
        )
      ) {
        chrome.runtime.sendMessage(
          { action: "replaceSettings", settings: defaultSettings },
          function (response) {
            if (!response || response.replaced !== true) return;
            loadSettings();
            location.reload();
          },
        );
      }
    });
  }
  const lightBtn = document.getElementById("lightThemeBtn");
  const darkBtn = document.getElementById("darkThemeBtn");
  function updateThemeUI(isDark) {
    if (isDark) {
      document.body.classList.add("dark-mode");
      if (darkBtn) darkBtn.classList.add("active");
      if (lightBtn) lightBtn.classList.remove("active");
    } else {
      document.body.classList.remove("dark-mode");
      if (lightBtn) lightBtn.classList.add("active");
      if (darkBtn) darkBtn.classList.remove("active");
    }
  }
  chrome.storage.local.get(["darkMode"], (res) => {
    updateThemeUI(res.darkMode !== false);
  });
  if (lightBtn) {
    lightBtn.addEventListener("click", () => {
      chrome.storage.local.set({ darkMode: false });
      updateThemeUI(false);
    });
  }
  if (darkBtn) {
    darkBtn.addEventListener("click", () => {
      chrome.storage.local.set({ darkMode: true });
      updateThemeUI(true);
    });
  }
  const headerBackBtn = document.getElementById("headerBackBtn");
  if (headerBackBtn) {
    headerBackBtn.addEventListener("click", function () {
      window.close();
    });
  }
  const headerGithubBtn = document.getElementById("headerGithubBtn");
  if (headerGithubBtn) {
    headerGithubBtn.addEventListener("click", function () {
      chrome.tabs.create({ url: "https://github.com/malekwael229/FocusTube" });
    });
  }
  const starBtn = document.getElementById("starRepo");
  if (starBtn) {
    starBtn.addEventListener("click", function () {
      chrome.tabs.create({ url: "https://github.com/malekwael229/FocusTube" });
    });
  }
  const rateUsBtn = document.getElementById("rateUs");
  if (rateUsBtn) {
    rateUsBtn.addEventListener("click", function () {
      const ua = navigator.userAgent;
      let storeUrl =
        "https://chromewebstore.google.com/detail/focustube-distraction-blo/ppdjgkniggbikifojmkindmbhppmoell";
      if (ua.includes("Edg/")) {
        storeUrl =
          "https://microsoftedge.microsoft.com/addons/detail/focustube-distraction-bl/emffahlehkfdlknpmpndaabhigchhoog";
      } else if (ua.includes("Firefox/")) {
        storeUrl = "https://addons.mozilla.org/en-US/firefox/addon/focus-tube/";
      }
      chrome.tabs.create({ url: storeUrl });
    });
  }
  const issueBtn = document.getElementById("reportIssue");
  if (issueBtn) {
    issueBtn.addEventListener("click", function () {
      chrome.tabs.create({
        url: "https://github.com/malekwael229/FocusTube/issues/1",
      });
    });
  }
  const supportBtn = document.getElementById("supportProject");
  if (supportBtn) {
    supportBtn.addEventListener("click", function () {
      chrome.tabs.create({ url: "https://github.com/malekwael229/FocusTube" });
    });
  }
  // These stay usable while the extension is off, but each of them would end
  // a running timer, so "Lock Settings During Timer" disables them too.
  const timerEndingControls = new Set([
    "ft_enabled",
    "importData",
    "importFile",
    "resetSettings",
    "clearData",
  ]);
  function disableToggles(disabled, locked = false) {
    const alwaysEnabled = new Set([
      "backBtn",
      "supportProject",
      "ft_enabled",
      "headerBackBtn",
      "changeSites",
      "headerGithubBtn",
      "starRepo",
      "rateUs",
      "reportIssue",
      "importData",
      "exportData",
      "resetSettings",
      "clearData",
      "importFile",
    ]);
    document
      .querySelectorAll(
        "input, select, button:not(.mode-btn):not(.platform-btn)",
      )
      .forEach((el) => {
        if (alwaysEnabled.has(el.id) && !(locked && timerEndingControls.has(el.id))) {
          if (timerEndingControls.has(el.id)) {
            el.disabled = false;
            el.parentElement?.classList.remove("disabled-look");
          }
          return;
        }
        el.disabled = disabled;
        if (el.parentElement) {
          if (disabled) el.parentElement.classList.add("disabled-look");
          else el.parentElement.classList.remove("disabled-look");
        }
        if (el.matches("select.custom-select")) {
          updateCustomSelectDisabledState(el);
        }
      });
  }
  function disableModeButtons(disabled) {
    document.querySelectorAll(".mode-btn, .platform-btn").forEach((el) => {
      el.disabled = disabled;
      if (disabled) el.classList.add("disabled-look");
      else el.classList.remove("disabled-look");
    });
  }
  let disabledStateRevision = 0;
  let timerEndRecheck = null;
  function updateDisabledState() {
    const revision = ++disabledStateRevision;
    chrome.storage.local.get(
      ["ft_timer_end", "ft_timer_type", "ft_enabled", "lockSettings"],
      (res) => {
        if (revision !== disabledStateRevision) return;
        timerActive = timer(res).active;
        const isEnabled = isOn(res, "ft_enabled");
        const settingsLocked = isLocked(res);
        const enabledToggle = document.getElementById("ft_enabled");
        if (enabledToggle) enabledToggle.checked = isEnabled;
        applyExtensionEnabledState(isEnabled);
        disableModeButtons(timerActive || !isEnabled);
        disableToggles(settingsLocked || !isEnabled, settingsLocked);
        document.body.classList.toggle("timer-active-locked", timerActive);
        clearTimeout(timerEndRecheck);
        if (timerActive) {
          timerEndRecheck = setTimeout(updateDisabledState, res.ft_timer_end - Date.now() + 50);
        }
      },
    );
  }
  updateDisabledState();
  document.addEventListener("ft-settings-detail-rendered", updateDisabledState);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.focusMode) {
      setToggle("focusMode", changes.focusMode.newValue !== false);
    }
    if (changes.ft_enabled) {
      const isEnabled = changes.ft_enabled.newValue !== false;
      setToggle("ft_enabled", isEnabled);
      applyExtensionEnabledState(isEnabled);
    }
    if (
      changes.ft_enabled || changes.ft_timer_end ||
      changes.ft_timer_type || changes.lockSettings
    ) {
      updateDisabledState();
    }
    if (changes.ft_stats_blocked) {
      showTotalBlocked(changes.ft_stats_blocked.newValue);
    }
    for (const [key, { newValue }] of Object.entries(changes)) {
      if (key.startsWith("hide_")) {
        setToggle(key, isOn({ [key]: newValue }, key));
        detailSettingsRevision++;
      }
    }
    if (changes.ft_timer_duration) {
      const el = document.getElementById("focusDuration");
      if (el) {
        advanceSelectRevision(el);
        syncSelect(
          el,
          changes.ft_timer_duration.newValue ?? defaultSettings.ft_timer_duration,
        );
      }
    }
    if (changes.breakDuration) {
      const el = document.getElementById("breakDuration");
      if (el) {
        advanceSelectRevision(el);
        syncSelect(
          el,
          changes.breakDuration.newValue ?? defaultSettings.breakDuration,
        );
      }
    }
  });
  initPlatformGrid();
  document.getElementById("changeSites").addEventListener("click", () => {
    chrome.tabs.create({ url: chrome.runtime.getURL("welcome.html") });
  });
  globalThis.FT_PLATFORMS.onAccessChanged(applySiteAccess);
  loadSettings();
});
function applyAccentColor(color) {
  document.documentElement.style.setProperty("--accent-primary", color);
}
document.querySelectorAll(".color-preset").forEach((btn) => {
  btn.addEventListener("click", () => {
    const color = btn.dataset.color;
    if (!/^#[0-9A-Fa-f]{6}$/.test(color)) return;
    document
      .querySelectorAll(".color-preset")
      .forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    applyAccentColor(color);
    chrome.storage.local.set({ accentColor: color });
  });
});
function applyExtensionEnabledState(isEnabled) {
  document.body.classList.toggle("ft-disabled", !isEnabled);
}
const MODE_COLORS = { strict: "#ef4444", warn: "#f59e0b", allow: "#4facfe" };
const siteName = (id) => msg(globalThis.FT_PLATFORMS.get(id).nameKey);
let modeState = {};
let currentPlatform = null;
let timerActive = false;
let platformModesRevision = 0;
let detailSettingsRevision = 0;
let detailRenderGeneration = 0;
function syncSelectedPlatformMode() {
  if (!currentPlatform) return;
  const mode = timer(modeState).isWork ? "strict" : chosenMode(modeState, currentPlatform);
  document.querySelectorAll("#modeButtons .mode-btn").forEach((button) => {
    const selected = button.dataset.mode === mode;
    button.classList.toggle("selected", selected);
    button.setAttribute("aria-pressed", selected);
    button.querySelector(".mode-radio").style.borderColor = selected ? MODE_COLORS[mode] : "";
  });
}
function showModes() {
  syncSelectedPlatformMode();
  SITES.forEach(updateBadge);
}
function loadPlatformModes() {
  const revision = ++platformModesRevision;
  chrome.storage.local.get(null, (result) => {
    if (revision !== platformModesRevision) return;
    modeState = result;
    showModes();
  });
}
function applySiteAccess(allowed) {
  const none = allowed.length === 0;
  globalThis.FT_PLATFORMS.ids.forEach((id) => {
    const isAllowed = allowed.includes(id);
    document.querySelector(`.platform-btn[data-platform="${id}"]`).hidden = !isAllowed;
    document.getElementById(`popup_visible_${id}`).closest(".setting-row").hidden = !isAllowed;
  });
  document.getElementById("platformIcons").hidden = none;
  document.querySelector('[data-i18n="platformConfigurationHint"]').hidden = none;
  document.getElementById("noSites").hidden = !none;
  document.getElementById("popupVisibilityCard").hidden = none;
  // With few sites the right column is short, so the About card fills it.
  const aboutCard = document.getElementById("aboutCard");
  if (!none && allowed.length <= 3) document.getElementById("sitesColumn").append(aboutCard);
  else document.querySelector(".settings-columns").after(aboutCard);
  document.getElementById("changeSites").textContent = none ? msg("chooseSites") : msg("changeSites");
  if (currentPlatform && !allowed.includes(currentPlatform)) document.getElementById("backBtn").click();
}
function initPlatformGrid() {
  const platformGrid = document.getElementById("platformGrid");
  const platformDetail = document.getElementById("platformDetail");
  const backBtn = document.getElementById("backBtn");
  document.querySelectorAll(".platform-btn").forEach((btn) => {
    btn.title = siteName(btn.dataset.platform);
    btn.setAttribute("aria-label", msg("platformSettings", [btn.title]));
    btn.addEventListener("click", () => {
      currentPlatform = btn.dataset.platform;
      showPlatformDetail(currentPlatform);
    });
  });
  if (backBtn) {
    backBtn.addEventListener("click", () => {
      if (platformDetail) {
        platformDetail.classList.remove("animate-slide-in");
        platformDetail.classList.add("animate-slide-out");
        setTimeout(() => {
          platformDetail.classList.remove("active", "animate-slide-out");
          if (platformGrid) platformGrid.style.display = "block";
          currentPlatform = null;
        }, 250);
      }
    });
  }
  loadPlatformModes();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    const relevant = ["platformSettings", "ft_timer_end", "ft_timer_type", "restrictHiddenPlatforms"];
    if (Object.keys(changes).some((key) => relevant.includes(key) || key.startsWith("popup_visible_"))) {
      loadPlatformModes();
    }
  });
}
function showPlatformDetail(id) {
  const generation = ++detailRenderGeneration;
  const settings = hideOptions.filter(({ site }) => site === id);
  const platformGrid = document.getElementById("platformGrid");
  const platformDetail = document.getElementById("platformDetail");
  if (platformGrid) platformGrid.style.display = "none";
  if (platformDetail) {
    platformDetail.classList.add("active");
    platformDetail.classList.add("animate-slide-in");
  }
  const detailIcon = document.getElementById("detailIcon");
  const detailName = document.getElementById("detailName");
  const sourceIcon = document.querySelector(`[data-platform="${id}"] svg, [data-platform="${id}"] .reddit-mark`);
  if (detailIcon && sourceIcon) detailIcon.replaceChildren(sourceIcon.cloneNode(true));
  if (detailName) detailName.textContent = siteName(id);
  const modeContainer = document.getElementById("modeButtons");
  if (modeContainer) {
    modeContainer.replaceChildren(
      ...MODES.map((mode) => {
        const text = modeText(id, mode);
        const btn = document.createElement("button");
        btn.className = "mode-btn";
        btn.disabled = true;
        btn.dataset.mode = mode;

        const radio = document.createElement("div");
        radio.className = "mode-radio";

        const dot = document.createElement("div");
        dot.className = "mode-dot";
        dot.style.background = MODE_COLORS[mode];
        radio.appendChild(dot);

        const info = document.createElement("div");
        info.className = "mode-info";
        const label = document.createElement("span");
        label.className = "label";
        label.textContent = msg(text.label);
        const desc = document.createElement("span");
        desc.className = "desc";
        desc.textContent = msg(text.description);
        info.append(label, desc);

        btn.append(radio, info);
        return btn;
      }),
    );
    syncSelectedPlatformMode();
    modeContainer.querySelectorAll(".mode-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (timerActive) return;
        modeState.platformSettings = { ...modeState.platformSettings, [id]: btn.dataset.mode };
        showModes();
        saveMode(id, btn.dataset.mode);
      });
    });
  }
  const settingsSection = document.getElementById("visualHidingSection");
  const settingsContainer = document.getElementById("settingsToggles");
  if (settings.length > 0 && settingsSection && settingsContainer) {
    settingsSection.style.display = "block";
    const settingKeys = settings.map((setting) => setting.key);
    const renderSettings = () => {
      const revision = ++detailSettingsRevision;
      chrome.storage.local.get(settingKeys, (res) => {
        if (currentPlatform !== id || generation !== detailRenderGeneration) {
          return;
        }
        if (revision !== detailSettingsRevision) {
          renderSettings();
          return;
        }
        settingsContainer.replaceChildren(
          ...settings.map((setting) => {
            const row = document.createElement("div");
            row.className = "setting-row";

            const info = document.createElement("div");
            info.className = "setting-info";
            const label = document.createElement("div");
            label.className = "setting-label";
            label.textContent = msg(setting.label);
            info.append(label);
            if (setting.description) {
              const desc = document.createElement("div");
              desc.className = "setting-desc";
              desc.textContent = msg(setting.description);
              info.append(desc);
            }

            const toggle = document.createElement("label");
            toggle.className = "toggle-switch";
            toggle.dataset.settingKey = setting.key;
            label.id = `${setting.key}-label`;
            const input = document.createElement("input");
            input.type = "checkbox";
            input.className = "toggle-input";
            input.id = setting.key;
            input.checked = isOn(res, setting.key);
            input.disabled = true;
            input.setAttribute("aria-labelledby", label.id);
            const slider = document.createElement("span");
            slider.className = "toggle-slider";
            toggle.append(input, slider);

            row.append(info, toggle);
            return row;
          }),
        );
        settingsContainer.querySelectorAll("input").forEach((input) => {
          input.addEventListener("change", () => {
            if (input.disabled) return;
            chrome.storage.local.set({ [input.id]: input.checked });
          });
        });
        document.dispatchEvent(new Event("ft-settings-detail-rendered"));
      });
    };
    renderSettings();
  } else if (settingsSection) {
    settingsSection.style.display = "none";
  }
  document.dispatchEvent(new Event("ft-settings-detail-rendered"));
}
function updateBadge(id) {
  const badge = document.getElementById(`badge-${id}`);
  const btn = document.querySelector(`.platform-btn[data-platform="${id}"]`);
  if (!badge) return;
  const mode = modeNow(modeState, id);
  badge.textContent = modeText(id, mode).letter;
  badge.className = `platform-badge ${{ strict: "badge-red", warn: "badge-amber", allow: "badge-blue" }[mode]}`;
  if (!btn) return;
  btn.classList.remove("mode-strict", "mode-warn", "mode-passive");
  btn.classList.add(mode === "allow" ? "mode-passive" : `mode-${mode}`);
}
