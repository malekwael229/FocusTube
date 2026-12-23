// Every setting's default, the hide options, and the rules that read them.
// Loaded by the background, the pages and the site scripts.
(function (root) {
  "use strict";

  const SITES = ["yt", "ig", "tt", "fb", "li", "rd"];
  const MODES = ["strict", "warn", "allow"];
  // Old settings files could carry the options page's letters into storage.
  const LETTERS = { S: "strict", W: "warn", P: "allow" };

  // name is the option's field in the site scripts. shortLabel is for the popup, where space is tight.
  // Post filters start off, so an update never hides posts that used to show.
  const HIDE_OPTIONS = [
    { site: "yt", key: "hide_yt_shorts_nav", name: "ytShortsNav", label: "hideShortsButton" },
    { site: "yt", key: "hide_yt_shorts_shelves", name: "ytShortsShelves", label: "hideShortsShelves" },
    {
      site: "yt", key: "hide_yt_most_relevant_shelf", name: "ytMostRelevantShelf", label: "hideMostRelevantShelf",
      shortLabel: "hideMostRelevantShelfShort", description: "hideMostRelevantShelfDescription",
    },
    { site: "yt", key: "hide_yt_playables", name: "ytPlayables", label: "hidePlayables" },
    { site: "ig", key: "hide_ig_stories", name: "igStories", label: "hideStories", description: "hideInstagramStoriesDescription" },
    { site: "ig", key: "hide_ig_reels_nav", name: "igReelsNav", label: "hideReelsButton" },
    {
      site: "ig", key: "hide_ig_suggested", name: "igSuggested", label: "hideSuggestedPosts",
      description: "hideSuggestedPostsDescription", startsOff: true,
    },
    { site: "fb", key: "hide_fb_stories", name: "fbStories", label: "hideStories", description: "hideFacebookStoriesDescription" },
    { site: "fb", key: "hide_fb_reels_nav", name: "fbReelsNav", label: "hideReelsButton", description: "hideFacebookReelsDescription" },
    {
      site: "fb", key: "hide_fb_people_you_might_know", name: "fbPeopleYouMightKnow", label: "hidePeopleYouMightKnow",
      description: "hidePeopleYouMightKnowDescription",
    },
    { site: "li", key: "hide_li_feed", name: "liFeed", label: "hideFeed" },
    {
      site: "li", key: "hide_li_addfeed", name: "liAddFeed", label: "hideAddToFeed",
      shortLabel: "hideAddToFeedShort", description: "hideAddToFeedDescription",
    },
    {
      site: "li", key: "hide_li_suggested", name: "liSuggested", label: "hideSuggestedPosts",
      description: "hideSuggestedPostsDescription", startsOff: true,
    },
    {
      site: "li", key: "hide_li_activity", name: "liActivity", label: "hideNetworkActivity",
      description: "hideNetworkActivityDescription", startsOff: true,
    },
  ];

  const defaults = {
    ft_enabled: true,
    ft_timer_duration: 25,
    breakDuration: 5,
    autoStartBreaks: true,
    focusMode: true,
    lockSettings: false,
    showNotifications: true,
    darkMode: true,
    ft_stats_blocked: 0,
    ...Object.fromEntries(SITES.map((site) => [`popup_visible_${site}`, true])),
    restrictHiddenPlatforms: true,
    visualHideHiddenPlatforms: true,
    ...Object.fromEntries(HIDE_OPTIONS.map(({ key, startsOff }) => [key, !startsOff])),
    showBreakButton: true,
    accentColor: "#4facfe",
  };

  // A switch keeps its default until storage holds the opposite.
  function isOn(stored, key) {
    return defaults[key] ? stored?.[key] !== false : stored?.[key] === true;
  }

  const bySite = (read) => Object.fromEntries(SITES.map((site) => [site, read(site)]));

  function timer(stored, now = Date.now()) {
    const end = Number(stored?.ft_timer_end) || 0;
    const active = end > now;
    return {
      end,
      active,
      isWork: active && stored.ft_timer_type === "work",
      isBreak: active && stored.ft_timer_type === "break",
    };
  }

  function isLocked(stored) {
    return isOn(stored, "lockSettings") && isOn(stored, "ft_enabled") && timer(stored).active;
  }

  function chosenMode(stored, site) {
    const mode = stored?.platformSettings?.[site];
    if (MODES.includes(mode)) return mode;
    return Object.hasOwn(LETTERS, mode) ? LETTERS[mode] : "strict";
  }

  // The chosen mode, unless the user hid the site and left hidden sites unblocked.
  function siteMode(stored, site) {
    const ignored = !isOn(stored, `popup_visible_${site}`) && !isOn(stored, "restrictHiddenPlatforms");
    return ignored ? "allow" : chosenMode(stored, site);
  }

  function modeNow(stored, site) {
    return timer(stored).isWork ? "strict" : siteMode(stored, site);
  }

  function offersBreak(stored) {
    return isOn(stored, "showBreakButton") && !isOn(stored, "autoStartBreaks") &&
      stored?.ft_work_session_ended === true;
  }

  const MODE_TEXT = { strict: "Strict", warn: "Warn", allow: "Passive" };
  const DESCRIBED_SITES = { li: "modeLinkedin", rd: "modeReddit" };
  // Message keys for a mode's name and for what it does on one site.
  function modeText(site, mode) {
    return {
      label: `mode${MODE_TEXT[mode]}`,
      description: `${DESCRIBED_SITES[site] || "mode"}${MODE_TEXT[mode]}Description`,
      letter: MODE_TEXT[mode][0],
    };
  }

  let modeWrites = Promise.resolve();
  // Saves run one at a time, so quick changes to several sites cannot overwrite each other.
  function saveMode(site, mode) {
    modeWrites = modeWrites.then(() => new Promise((resolve) => {
      chrome.storage.local.get(["platformSettings"], (stored) => {
        if (chrome.runtime.lastError) return resolve();
        chrome.storage.local.set({
          platformSettings: { ...stored.platformSettings, [site]: mode },
        }, () => {
          void chrome.runtime.lastError;
          resolve();
        });
      });
    }));
    return modeWrites;
  }

  root.FT_SETTINGS = Object.freeze({
    sites: SITES,
    modes: MODES,
    hideOptions: HIDE_OPTIONS,
    defaults: Object.freeze(defaults),
    isOn,
    bySite,
    timer,
    isLocked,
    chosenMode,
    siteMode,
    modeNow,
    offersBreak,
    modeText,
    saveMode,
  });
})(globalThis);
