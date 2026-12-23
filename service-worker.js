// Chromium's list of background scripts. Firefox lists the same files in its manifest.
// Don't rename it back to background.js: Chromium could then keep running 2.6.1's cached copy, which blocks nothing here.
importScripts("i18n.js", "platforms.js", "settings.js", "site-access.js", "background.js");
