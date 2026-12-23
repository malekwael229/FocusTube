# Changelog

All notable project-facing changes are documented here.

## [Unreleased]

- Fixed eight security advisories in the development tools by updating `domutils`, `parse5` and `semver`. Nothing in the shipped extension changes.

## [2.7.0] - 2026-12-23

- New installs start by asking which sites to block on. FocusTube asks the browser for access to those sites only, and the popup and options page show only them. Use **Change sites** in the options page to add or remove one.
- Updating keeps the sites you already have.
- Access to all six sites is now optional, including Reddit. This brings back the `scripting` permission, which loads FocusTube on the sites you chose. It shows no install warning.
- Simpler popup, options page and block screens: flat colors in place of most gradients and glows, three sites per row in the popup, no filler descriptions, and larger tiles on the site picker. Off switches are easier to see, and the colored card edges are gone.
- Options now say "site" everywhere. "Popup Visibility" is **Sites in the popup**, "Restrict Hidden Platforms" is **Block hidden sites**, and "Visual Hiding on Hidden" is **Apply hide options on hidden sites**. System Notifications moved into Focus Timer, and Total Blocked appears once something has been blocked.
- Strict, Warn and Passive in the popup can be reached and changed with the keyboard. The options page now tells screen readers which mode is selected.
- The Passive description now says that hide options still apply. The "Take Break" setting now says the button appears when a focus session ends.
- Darker or lighter text on buttons, badges, descriptions and page overlays makes them easier to read. The popup follows the system's reduced-motion setting.
- Timer notifications no longer use emoji.
- Data & Privacy now sits under Focus Timer in the options page, so the two columns end level.
- Stopping the timer and starting it again right away no longer hides the countdown.
- Changing the mode on several sites very quickly now saves every change.
- An open popup now follows **Hide UI distractions** when it is changed somewhere else.
- Starting a focus timer now covers a Facebook Reel or LinkedIn card you had already opened with **Watch Anyway** or **View**.
- Covers on Instagram, Facebook and LinkedIn change with the light or dark theme while they are showing.
- While FocusTube is off, the popup's controls can no longer be used with the keyboard. Before, a timer could be started that blocked nothing.
- During a focus timer, the options page shows Strict as the mode in use, like the popup. A hidden site that is not being blocked now shows as Passive.
- Turning automatic breaks on no longer erases your **Take Break** button choice.
- Hidden Stories on Instagram and Facebook, and the hidden LinkedIn feed, can no longer be scrolled back into view. Videos in the hidden LinkedIn feed now pause.
- Hiding suggested and network-activity posts on LinkedIn works again after LinkedIn changed its icons, and now also covers people with a title such as "PhD" after their name.
- After FocusTube is removed, the browser opens a page on the FocusTube website with a link to an optional feedback form hosted by Tally. The form opens only if you choose it, and its link includes your FocusTube version.
- Updated `css-what` in the development tools to 8.1.0. Nothing in the shipped extension changes.

## [2.6.1] - 2026-12-02

- Reddit works from install again, like the other sites. Its access is required, so there is no **Allow Reddit access** step in the popup or options page.
- Updating from 2.5.1 through 2.6.0 can ask for permission to access reddit.com. Chrome and Edge may turn FocusTube off until you accept, and Firefox may hold the update.
- Removed the `scripting` permission, which only loaded the Reddit script after access was granted.

## [2.6.0] - 2026-12-02

- Firefox for Android support for YouTube, Instagram, TikTok, Facebook, LinkedIn and Reddit. The Firefox build now declares Android in its manifest and runs its background as an event page that can sleep when idle, as Firefox for Android requires. Running timers are restored from storage and alarms when it wakes.
- On Firefox the Reddit script is now registered with the `scripting` API, so it stays registered while the background sleeps and after a restart. This adds the `scripting` permission to the Firefox build. It shows no install warning.
- The popup fits a phone screen: it fills the width, scrolls when it is taller than the screen, and has larger buttons. The desktop popup is unchanged.
- **Hide Shorts Button** and **Hide Shorts Shelves** now cover the mobile YouTube site (m.youtube.com): the Shorts button in the bottom bar, the Shorts tab and shelf on channel pages, and Shorts in search results. Opening a Short from inside m.youtube.com is now caught in Strict mode.
- Mobile Facebook: the Reels tab, Stories and the Reels shelf in the feed are hidden by the existing settings, using page structure and icons instead of English text. Mobile Instagram: Stories are covered.
- Mobile TikTok: **Go Back** uses the browser history, and both it and **Go to Messages** use the mobile inbox, because TikTok sends `/messages` to the blocked feed there. Desktop is unchanged.
- Instagram Reels opened from a profile link (`/name/reel/...`) are now blocked. Strict and Warn let them through before.
- Settings are read in one go when a page loads, which shortens the wait before blocking on busy pages. On some TikTok loads on Android a video can still show for a few seconds first.
- On Android, timer alerts only appear if Firefox is allowed to send notifications.
- Updated development tools: Playwright 1.65.1, fast-check 4.11.0, CodeQL and Scorecard actions, and security fixes for `cross-spawn` and `node-forge`. Nothing in the shipped extension changes from these.

## [2.5.3] - 2026-11-11

- **Hide Shorts Shelves** now hides the Shorts shelf on YouTube search results again. YouTube changed how that shelf is built, so only the thumbnails were hidden and the "Shorts" heading, titles and view counts stayed on the page.
- Refreshed the README stats and removed a leftover mention of the time-saved figure.
- Updated `node-forge` in the development tools to 1.4.3 and brought `TESTING.md` and `VALIDATION.md` up to date with the current audit, permissions and CI version. Nothing in the shipped extension changes.

## [2.5.2] - 2026-10-31

- The Reddit feed notice now looks like the other FocusTube screens: the FocusTube icon, "Feed Hidden", a short line on what still works, and the same buttons. **Search Reddit** comes first and **View Anyway** (Warn mode) second.
- Shortened the extension description so it no longer lists every supported site. The Chrome Web Store flagged the old one as keyword spam.
- Removed the unused "Your feed is paused" string from each language.
- Added a short note to the README on how FocusTube is built.

## [2.5.1] - 2026-10-29

- Made Reddit access optional. Updating no longer asks for new permissions, so Chrome and Edge stop disabling FocusTube and Firefox stops holding the update.
- Reddit feed controls start after you choose **Allow Reddit access** in the Reddit settings of the popup or options page. Open Reddit tabs pick up the change without a reload.
- Added the `scripting` permission on Chromium to load the Reddit script after access is granted. It shows no install warning.
- Added the Reddit access strings to all eight languages.
- **Lock Settings During Timer** now holds while a timer runs: Stop Timer, turning FocusTube off, Import, Reset and Clear All are refused, and the popup's mode and hiding switches are disabled. The background enforces the stop, disable and replace actions too, not just the UI.
- Instagram Reels opened directly at a `/p/` link, not only from a DM, are now blocked in Strict mode and during work timers. Photo and carousel posts stay available.
- Hiding a platform from the popup with **Restrict hidden platforms** off now takes effect right away on open tabs. Before, a mode change could briefly apply the stored mode first.
- Removed the "time saved" figure. It showed the blocked count as minutes, which was not a real measurement. The blocked count stays.
- **Reset** now keeps the blocked count and your answer to the review prompt. **Clear All** still removes everything.
- The review prompt now appears when you open the popup, not while you are using it.
- Instagram's suggested-posts filter now hides ads labeled "Ad". Before, it only caught "Sponsored" and "Paid partnership", which Instagram's web feed no longer shows.
- **Hide Reels Button** on Facebook now also hides the Reels shelf in the home feed and pauses its previews. The shelf is found by its Reel links, so it works in any language.
- Opening the LinkedIn home page no longer counts as a block. The hidden-feed overlay shows on every visit, so the count went up each time you opened LinkedIn.
- Reddit multireddits (`/r/a+b`) and custom feeds (`/user/<name>/m/<feed>`) are now covered. Instagram search under `/explore/search/` is no longer blocked.
- Settings that detect English page text now say so: the YouTube "Most relevant" shelf, Instagram and Facebook Stories, suggested posts, LinkedIn network activity and suggested follows. People You May Know notes it works best in English.
- Lighter page work: Facebook and Instagram batch their DOM checks, LinkedIn searches the sidebar at most once a second, and the options page no longer polls storage every second.
- Content scripts no longer write to the site's `sessionStorage` or send events on the page's `document`. Extension icons are no longer exposed to web pages.
- FocusTube no longer runs on YouTube Music, YouTube Studio, Meta Business Suite or Facebook for Developers. On Chromium it can no longer be enabled in incognito windows, matching Firefox private windows.
- Timer notifications replace each other instead of piling up. Timer start requests are clamped to valid durations and types, and a failed stats read is retried.
- Removed the unused onboarding tutorial and 26 unused strings from each language.
- CI now runs on Node 22.
- The extension description and website now mention Reddit.
- Locked switches in the popup are dimmed, like on the options page, so it's clear they can't be changed during a locked timer.
- The popup labels a running timer "Focus" or "Break".
- The Strict mode description now reads "Block short-form videos completely" instead of "Block access completely", since Strict blocks Shorts and Reels, not the whole site.
- The options page marks Reddit with "!" until Reddit access is granted, matching the popup.
- **Hide Shorts Button** also hides the "Shorts" filter chip in YouTube search results.
- The Stories and LinkedIn "Add to your feed" covers are fully opaque, so hidden content no longer shows through.
- In long translations the "Hide UI distractions" label no longer touches its switch.
- The popup falls back to defaults instead of stopping if a storage read fails.

## [2.5.0] - 2026-10-01

- Added current Reddit feed controls for Home, News, Popular, All, and community listings while preserving individual posts, comments, and search. Strict and work timers hide supported feeds; Warn permits a page-local reveal; Passive and breaks leave them visible. Feed navigation keeps the old listing hidden until Reddit replaces it. Legacy Reddit is outside this change. The new host access is limited to `reddit.com` and `www.reddit.com` relative to 2.4.1.
- Added a separate setting to hide detected Playables navigation and discovery shelves. Direct `/playables` routes redirect Home in Strict mode or during work sessions, show a Warn interstitial in Warn mode, and remain accessible in Passive mode and during breaks.
- Arranged settings cards in two columns with centered data and privacy controls, clarified mode badges, and kept the rating prompt overlay from shrinking the popup layout.
- Fixed settings locking and synchronization across the popup, options page, and content scripts.
- Improved Instagram Warn overlay recovery on safer routes and during breaks.
- API permissions and CSP remain unchanged, and FocusTube adds no analytics.

## [2.4.1] - 2026-09-23

- Updated the extension name and store-facing description to better reflect FocusTube's Shorts, Reels, and feed-blocking features.
- Updated localized package metadata across all supported languages.
- Refreshed release and contributor documentation for accuracy.
- Strengthened regression coverage for package metadata and release-state checks.
- No runtime behavior, permission, host-access, or CSP changes are included in this maintenance release.

## [2.4.0] - 2026-09-23

- Added packaged browser-native localization for English, Arabic, Spanish, Brazilian Portuguese, French, German, Turkish, and Indonesian, with English as the default fallback.
- Localized extension pages and extension-owned overlays automatically while keeping storage keys, runtime messages, alarm names, and other protocol identities stable. Language and direction metadata now follow the resolved catalog, so Arabic right-to-left handling stays scoped to Arabic extension-owned UI and unsupported locales receive English metadata with the English fallback catalog.
- Added deterministic catalog and localization contract checks, native Chromium Arabic and unsupported-locale fallback text/metadata coverage, and package checks for all eight supported catalogs. These checks do not establish complete live-site, native-speaker, or native Firefox localization coverage.
- Added non-resetting pending mutation scheduling for LinkedIn, narrowed its feed and sidebar matching, changed the broad YouTube body observer to schedule animation-frame inline hiding without mutation-tree filtering or route checks, and added guards for null, undefined, primitive, and array background request shapes without changing valid command handling.
- Removed stale Facebook Stories overlays when SPA navigation reaches Reels.

- Added optional Instagram suggested-post and sponsored-post filtering with sanitized structural fixtures and regression coverage.
- Added optional LinkedIn outside-network, promoted-post, and network-activity filtering with late-render and recycled-node handling.
- All three new per-post filters default off, including on upgrade. Ambiguous posts remain visible; site-language detection is independent of the extension's translated UI.
- Paused media when filtered posts collapse and preserved local-first behavior without new permissions or network requests.
- Collapsed filtered Instagram posts without a visible placeholder in Strict mode and during work timers; Warn and Passive retain a compact, localized row with View anyway.
- Recheck Instagram blocking after SPA pathname changes that emit neither a history event nor a DOM mutation.
- Detect DM-opened Instagram Reels on `/p/` routes in Strict mode and work timers using the visible modal post's matching Reel timestamp permalink; preserve ordinary photo/carousel posts and existing break/Passive behavior.
- Show the first review prompt after five blocked items, preserve the twenty-item Later reminder, and keep the popup layout stable while the prompt is visible.
- Updated the development-only `adm-zip` dependency to 0.6.1 to include upstream extraction safety fixes.
- The static project website and platform guides were merged separately in #38.

## [2.3.2] - 2026-09-01

- Disabled Firefox private-window access so FocusTube does not persist data from private browsing sessions.
- Tightened platform hostname checks to reject lookalike domains.

## [2.3.1] - 2026-09-01

- Hardened timer recovery across Chromium service-worker and Firefox background restarts. Future alarms are restored, stale alarms cannot affect replacement timers, failed writes roll back safely, and completion side effects are deduplicated.
- Improved popup, import, and content-script timer synchronization after partial storage changes or failed timer operations.
- Reduced repeated Instagram, TikTok, and Facebook DOM scans, cleaned up temporary observers, and narrowed Facebook Stories hiding so unrelated controls remain visible.
- Replaced content-page icon URL loads with an inline FocusTube badge so overlays survive extension reloads without invalid extension URLs.
- Limited Warn-mode media recovery to visible videos so an earlier Reel cannot resume as hidden audio.
- Kept timer durations numeric across browser restarts and aligned popup, options, overlay, and break-timer typography across Firefox and Chromium.
- Added a tracked, reproducible test harness, byte-reproducible Chromium and Firefox packages, Firefox validation, `TESTING.md`, and `ARCHITECTURE.md`.
- Added dated project-impact figures and a concise AI-assisted development disclosure.

Thanks to [@AlexanderMishutkin](https://github.com/AlexanderMishutkin) for reporting and contributing the inline badge fix in [#12](https://github.com/malekwael229/FocusTube/pull/12).

## [2.3.0] - 2026-08-04

- Added a separate YouTube setting to hide the English "Most relevant" shelf on the Subscriptions page, including late-loaded shelves.
- Tightened Facebook Strict and Warn blocking so it applies only to `/reel` and `/reels` routes; normal Facebook pages remain accessible.
- Replaced broad Facebook Reels-shelf hiding with targeted Reels navigation, Stories, and People You Might Know hiding.
- Added the Facebook Stories and People You Might Know controls to the popup and options page.
- Hardened Warn-mode media recovery so the interstitial pauses page media and resumes only one visible video after "Watch Anyway."
- Removed Facebook-specific automatic audio handling so Facebook's native mute controls remain authoritative after "Watch Anyway."
- Removed the YouTube Warn-mode play-all fallback that could restart hidden players after the overlay was dismissed.
- Hardened timer/stat lifecycle handling, import validation, tab messaging, and detached DOM tracking without adding permissions or telemetry.
- Added regression and browser smoke coverage for route boundaries, dynamic hiding, settings persistence, and media recovery.

## [2.2.0] - 2026-05-10

- Refined repository documentation for clearer cross-browser installation and privacy expectations.
- Added contributor, security, and store listing notes for project maintenance.
- Updated manifest icon metadata to use the existing icon sizes.
- Removed the unstable in-feed Instagram Reels hiding option while keeping Reels/Explore path blocking and Reels navigation hiding.
- Added explicit extension-page CSP declarations for Chromium and Firefox manifests.
- Split content script manifest entries so each supported site receives only the shared script and its own platform script.
- Removed the unused packaged `icons/icon.png` asset.
- Fixed TikTok warn mode so "Watch Anyway" opens the allow window before the overlay is removed.
- Kept TikTok warn allow windows page-local so a refresh shows the warning again.
- Restored audible TikTok playback after choosing "Watch Anyway."
- Added warn mode support for Instagram Reels and Explore pages.
- Kept Instagram warn mode allowed until page refresh after choosing "Watch Anyway."
- Resumed Instagram video playback where the page allows it after choosing "Watch Anyway."
- Fixed the popup mode picker so Instagram warn mode can be selected.
- Added a Facebook setting to hide Reels shelves in the feed.
- Improved Facebook Reels shelf hiding to target the full feed shelf/card.
- Guarded extension image URL lookups so stale content scripts do not throw after extension reloads.
- Centered popup menu toggle knobs.
