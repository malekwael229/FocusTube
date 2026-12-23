(function (root) {
  "use strict";

  const PLATFORMS = {
    yt: {
      nameKey: "platformYoutube",
      iconPath: "M23.5 6.2c-.3-1-1-1.8-2-2.1C19.8 3.5 12 3.5 12 3.5s-7.8 0-9.5.6c-1 .3-1.7 1.1-2 2.1C0 7.9 0 12 0 12s0 4.1.5 5.8c.3 1 1 1.8 2 2.1 1.7.6 9.5.6 9.5.6s7.8 0 9.5-.6c1-.3 1.7-1.1 2-2.1.5-1.7.5-5.8.5-5.8s0-4.1-.5-5.8zM9.5 15.5v-7l6.4 3.5-6.4 3.5z",
      domain: "youtube.com",
      origins: ["*://*.youtube.com/*"],
      excludeMatches: ["*://music.youtube.com/*", "*://studio.youtube.com/*"],
    },
    ig: {
      nameKey: "platformInstagram",
      iconPath: "M12 2.2c3.2 0 3.6 0 4.9.1 1.2.1 1.8.2 2.2.4.6.2 1 .5 1.4.9.4.4.7.8.9 1.4.2.4.3 1 .4 2.2.1 1.3.1 1.7.1 4.9s0 3.6-.1 4.9c-.1 1.2-.2 1.8-.4 2.2-.2.6-.5 1-.9 1.4-.4.4-.8.7-1.4.9-.4.2-1 .3-2.2.4-1.3.1-1.7.1-4.9.1s-3.6 0-4.9-.1c-1.2-.1-1.8-.2-2.2-.4-.6-.2-1-.5-1.4-.9-.4-.4-.7-.8-.9-1.4-.2-.4-.3-1-.4-2.2-.1-1.3-.1-1.7-.1-4.9s0-3.6.1-4.9c.1-1.2.2-1.8.4-2.2.2-.6.5-1 .9-1.4.4-.4.8-.7 1.4-.9.4-.2 1-.3 2.2-.4 1.3-.1 1.7-.1 4.9-.1M12 0C8.7 0 8.3 0 7 .1 5.7.2 4.8.3 4 .6c-.9.3-1.6.7-2.3 1.4C1 2.7.6 3.4.3 4.3.1 5.1 0 6 0 7.3 0 8.6 0 9 0 12.3s0 3.7.1 5c.1 1.3.2 2.2.5 3 .3.9.7 1.6 1.4 2.3.7.7 1.4 1.1 2.3 1.4.8.3 1.7.4 3 .5 1.3.1 1.7.1 5 .1s3.7 0 5-.1c1.3-.1 2.2-.2 3-.5.9-.3 1.6-.7 2.3-1.4.7-.7 1.1-1.4 1.4-2.3.3-.8.4-1.7.5-3 .1-1.3.1-1.7.1-5s0-3.7-.1-5c-.1-1.3-.2-2.2-.5-3-.3-.9-.7-1.6-1.4-2.3C21.6 1 20.9.6 20 .3c-.8-.3-1.7-.4-3-.5C15.7 0 15.3 0 12 0zm0 5.8a6.2 6.2 0 100 12.4 6.2 6.2 0 000-12.4zM12 16a4 4 0 110-8 4 4 0 010 8zm6.4-10.8a1.4 1.4 0 100 2.8 1.4 1.4 0 000-2.8z",
      domain: "instagram.com",
      origins: ["*://*.instagram.com/*"],
      sharedScripts: ["post-filter.js"],
    },
    tt: {
      nameKey: "platformTiktok",
      iconPath: "M19.3 7.3c-1.4-.1-2.7-.7-3.6-1.6-.9-.9-1.5-2.1-1.6-3.4h-3.2v13.3c0 1.7-1.4 3.1-3.1 3.1s-3.1-1.4-3.1-3.1 1.4-3.1 3.1-3.1c.3 0 .6 0 .9.1V9.2c-.3 0-.6-.1-.9-.1-3.5 0-6.4 2.9-6.4 6.4s2.9 6.4 6.4 6.4 6.4-2.9 6.4-6.4V10c1.3.9 2.9 1.4 4.5 1.4V8.1c-.5.1-1 .2-1.5.2v-1z",
      domain: "tiktok.com",
      origins: ["*://*.tiktok.com/*"],
    },
    fb: {
      nameKey: "platformFacebook",
      iconPath: "M24 12c0-6.6-5.4-12-12-12S0 5.4 0 12c0 6 4.4 11 10.1 11.9v-8.4H7.1V12h3v-2.7c0-3 1.8-4.7 4.5-4.7 1.3 0 2.7.2 2.7.2v2.9h-1.5c-1.5 0-2 .9-2 1.9V12h3.3l-.5 3.5h-2.8v8.4C19.6 23 24 18 24 12z",
      domain: "facebook.com",
      origins: ["*://*.facebook.com/*"],
      excludeMatches: ["*://business.facebook.com/*", "*://developers.facebook.com/*"],
    },
    li: {
      nameKey: "platformLinkedin",
      iconPath: "M20.4 20.4h-3.5v-5.6c0-1.3 0-3-1.8-3s-2.1 1.4-2.1 2.9v5.7H9.4V9h3.4v1.6h.1c.5-.9 1.6-1.8 3.4-1.8 3.6 0 4.3 2.4 4.3 5.5v6.1zM5.3 7.4c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm1.8 13H3.5V9h3.5v11.4zM22.2 0H1.8C.8 0 0 .8 0 1.8v20.4c0 1 .8 1.8 1.8 1.8h20.4c1 0 1.8-.8 1.8-1.8V1.8c0-1-.8-1.8-1.8-1.8z",
      domain: "linkedin.com",
      origins: ["*://*.linkedin.com/*"],
      sharedScripts: ["post-filter.js"],
    },
    rd: {
      nameKey: "platformReddit",
      domain: "reddit.com",
      origins: ["*://reddit.com/*", "*://www.reddit.com/*"],
    },
  };
  const ids = Object.keys(PLATFORMS);

  function originsFor(platformIds) {
    return platformIds.flatMap((id) => PLATFORMS[id].origins);
  }

  function contentScripts(id) {
    return [
      "i18n.js", "settings.js", "content-common.js", ...(PLATFORMS[id].sharedScripts || []), `content-${id}.js`,
    ];
  }

  // The browser's own grants are the only record of which sites were chosen.
  function granted() {
    return Promise.all(ids.map((id) => new Promise((resolve) => {
      chrome.permissions.contains({ origins: PLATFORMS[id].origins }, (allowed) => {
        resolve(!chrome.runtime.lastError && allowed === true);
      });
    }))).then((allowed) => ids.filter((_id, index) => allowed[index]));
  }

  function onAccessChanged(listener) {
    const refresh = () => granted().then(listener);
    chrome.permissions.onAdded.addListener(refresh);
    chrome.permissions.onRemoved.addListener(refresh);
    return refresh();
  }

  function createIcon(id) {
    const icon = document.createElement("span");
    icon.setAttribute("aria-hidden", "true");
    if (id === "rd") {
      const image = document.createElement("img");
      image.src = "icons/reddit-icons8-glyph-90.png";
      image.alt = "";
      image.width = 28;
      image.height = 28;
      icon.className = "reddit-mark";
      icon.appendChild(image);
      return icon;
    }
    const svgNamespace = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNamespace, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "28");
    svg.setAttribute("height", "28");
    const path = document.createElementNS(svgNamespace, "path");
    path.setAttribute("fill", "currentColor");
    path.setAttribute("d", PLATFORMS[id].iconPath);
    svg.appendChild(path);
    icon.appendChild(svg);
    return icon;
  }

  root.FT_PLATFORMS = Object.freeze({
    ids,
    get: (id) => PLATFORMS[id],
    originsFor,
    contentScripts,
    granted,
    onAccessChanged,
    createIcon,
  });
})(globalThis);
