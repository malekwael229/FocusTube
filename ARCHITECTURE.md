# Architecture

FocusTube is a local browser extension. It has no project-controlled backend, analytics, telemetry, remote configuration, or remote code.

## Browser Manifests

The repository keeps one manifest per browser family:

| File | Browser model | Background entry |
| --- | --- | --- |
| `chrome-manifest.json` | Chromium Manifest V3 | Event-driven service worker: `service-worker.js` loads `background.js` and the shared scripts |
| `firefox-manifest.json` | Firefox Manifest V2, desktop and Android | Non-persistent `background.js` event page |

Both manifests declare `storage`, `alarms`, `notifications`, and `scripting`. Site access is optional: nothing is granted at install, and users grant access per site for the YouTube, Instagram, TikTok, Facebook, LinkedIn, and Reddit (`reddit.com` and `www.reddit.com`) host patterns. Both use extension-page CSP that permits scripts from `self` only. Firefox also declares its extension ID, minimum Firefox version, no required data collection, and Firefox for Android support (`gecko_android`).

Both manifests set English as `default_locale`. The package includes browser-native message catalogs for English, Arabic, Spanish, Brazilian Portuguese, French, German, Turkish, and Indonesian. Manifest names and descriptions use catalog references, and `i18n.js` loads before the background, popup, options, and content-script code that requests localized text.

The Chromium manifest uses `action`; the Firefox manifest uses `browser_action`. The Chromium manifest puts host patterns in `optional_host_permissions`, while Firefox uses `optional_permissions`. Both manifests provide the popup, options page, shared CSS, and the existing 16, 48, and 128 pixel icons.

The worker file was `background.js` until 2.6.1. Chromium can keep running a cached worker whose file name has not changed, and the 2.6.1 worker registers no site scripts, so 2.7.0 uses a new name.

## Site Access

`platforms.js` lists each site's name, icon, origins, and excluded paths. The browser's own grants are the only record of which sites are chosen; FocusTube stores no copy.

- `welcome.html` is the site picker. It opens on install when no site is granted, and from the popup and options page.
- `site-access.js` registers a content script for each granted site with the `scripting` API, unregisters it when access is removed, and starts or stops blocking in tabs that are already open.
- The popup and options page show only granted sites. **Sites in the popup** is separate: it hides a granted site from the popup without removing access.

## Shared Rules

`settings.js` answers every question about stored settings: which hide options exist and their defaults, whether a timer is running, whether settings are locked, which mode the user chose for a site, and which mode applies now. The background, popup, options page, site picker, and content scripts all load it. To add a hide option, add one row to its `hideOptions` table and its messages, then use its `name` in the site script.

## Build and Packaging

`scripts/prepare-test-builds.js` accepts an output root only when it is exactly `dist-release-builds` or `dist-test-builds`, a descendant of the repository `.tmp` directory, or a direct child of the system temporary directory whose name starts with `focustube-`. Before each build it removes only known generated FocusTube directories, ZIPs, and `.web-ext-artifacts` inside the selected output root; reusing a retained-build root can therefore remove prior generated version directories and ZIPs in that root. Keep verified release artifacts outside a root selected for cleanup.

## Background Context

`background.js` owns privileged, browser-wide work:

- It records blocked-count increments in local storage.
- Operation-owned enable markers retire on every path, including same-value writes and no-event paths, so delayed external events are not misclassified as internal work.
- It is the only timer-state mutation authority. It owns focus and break timer state, including the absolute `ft_timer_end` timestamp and `ft_timer_type`.
- It serializes `ft_enabled` mutations and timer operations such as background initialization, browser-startup cleanup, timer start and stop, disable cleanup, alarm delivery, notifications, tab messages, and work-to-break transitions. Disable cleanup joins this lifecycle, rechecks the durable enabled state, suppresses completion side effects, and removes timer state before clearing the primary alarm. External `ft_enabled=false` cleanup does not require an enabled timer.
- User timer starts and settings replacement snapshot the existing timer fields and primary alarm before writing a replacement. They create the primary `focusTubeTimer` alarm directly after persisting the timer end and type. Alarm creation is verified across the supported browser API variants: the create callback must succeed, and when `chrome.alarms.get` is available the stored alarm must report the expected scheduled time. A create or verification failure restores the prior storage and alarm. Timer commands return structured errors when storage, alarm creation, or alarm clearing fails; alarm-clear failures propagate transactionally instead of reporting success. Alarm delivery validates both the alarm name and scheduled time against the current persisted timer before side effects.
- It sends `TIMER_COMPLETE` messages to the extension and matching supported-site tabs.
- If replacement storage rollback also fails and no prior alarm exists, recovery clears the newly created primary alarm. `stopTimer` restores durable timer state when primary alarm clearing fails instead of reporting success.
- Generic background or service-worker initialization restores an alarm only for a future persisted timer. It leaves an expired timer available for a matching alarm, so an MV3 cold wake can complete it instead of consuming it during initialization. If future-alarm recreation fails, it schedules bounded identity-safe recovery.
- Explicit browser startup performs a second reconciliation for expired timer state. Its deferred primary-alarm lookup revalidates the current timer identity (end and type), enabled state, and timer revision: when an enabled matching primary alarm exists, it completes the overdue timer once; otherwise it silently removes the expired state without completion side effects.
- Alarm handling owns completion. It validates the alarm, sends completion messages and notifications, then performs the work-to-break or timer-clear transition.
- Completion storage failures retain the current timer state and schedule up to three durable retry alarms. Retry names encode the expected timer identity and attempt, using `focusTubeTimerRetry:<encoded-end>:<encoded-type>:<attempt>` for completion retries. Retries skip notification, extension runtime, and tab messages after the initial attempt. An initial primary-alarm read failure defers reconciliation without a wildcard completion retry. Retry delivery validates both persisted end and type, so same-end different-type replacements and other stale retries cannot complete a replacement timer. Changes to `ft_timer_end` or `ft_timer_type` advance the timer revision and invalidate in-flight transitions.
- An exact durable completion claim keyed by timer end and type suppresses duplicate notification and message effects across startup, primary-alarm, retry, and fresh background contexts.
- Automatic work-to-break completion writes the new break identity before creating its primary alarm. A failed break write retries the still-durable work identity; an alarm failure after the break write retries the new break identity. User-initiated break starts use the timer transaction snapshot and restore the prior timer and alarm when the replacement fails.

Listeners register synchronously at the top level before startup reconciliation is queued. This matters for the Chromium service worker and the Firefox event page, which can both be suspended and started again.

## Content Scripts

Each supported host receives `i18n.js`, `settings.js`, `content-common.js`, and then one adapter at `document_start`. Instagram and LinkedIn also receive `post-filter.js` before their adapter:

| Host | Adapter |
| --- | --- |
| YouTube | `content-yt.js` |
| Instagram | `content-ig.js` |
| TikTok | `content-tt.js` |
| Facebook | `content-fb.js` |
| LinkedIn | `content-li.js` |
| Current Reddit | `content-rd.js` |

The Reddit adapter recognizes Home, News, Popular, All, and community feed routes on the current interface and hides a single detected `shreddit-feed` element. On initial load it fails open if that container is absent or ambiguous. During a blocked listing transition, overlapping feed nodes stay hidden until one current feed is identifiable. Its notice is placed beside the hidden feed, leaving navigation and search outside the feed usable. On excluded routes it holds the old feed briefly while Reddit replaces it, then restores a reused node after a bounded delay. Post, comment, search, and legacy Reddit routes are excluded. The selector was observed on current Home, News, Popular, and community pages in Brave; fixture coverage does not establish compatibility with every live Reddit route or browser.

YouTube Playables route blocking and visual hiding are separate controls. The `hide_yt_playables` setting participates in visual hiding only when global visual hiding and the platform visibility rules allow it; it does not change route policy. `FocusState.shouldBlock` is false when the extension is disabled and otherwise true for a work timer or focus mode outside a break. Thus `/playables` redirects in Strict/work, shows the Warn interstitial in Warn mode, and remains accessible in Passive/break while eligible Playables navigation and shelves can still be hidden.

The shared script defines site detection, configuration, focus and timer state, DOM utilities, media locking and recovery, overlays, local statistics messages, settings synchronization, and timer-completion handling. Its `Covers` object owns every in-page cover, so theme changes and removal work the same on each site, and `runSite` starts and stops an adapter. The adapter owns route rules and selectors for its site. Adapters add platform classes, apply blocking or Warn overlays, hide configured visual surfaces, and restore page state when disabled.

## Localization Boundary

The browser chooses the extension locale automatically from the packaged catalogs, with English as the fallback. Popup and options markup use catalog keys, while scripts request messages through the shared helper. Extension-owned overlays are localized after creation. Language and direction metadata come from small messages in the resolved catalog rather than the browser UI locale, so unsupported browser locales receive English text with `lang="en"` and `dir="ltr"`.

Resolved-catalog direction and language metadata apply to extension pages and extension-owned overlay roots, including Arabic right-to-left metadata. Content scripts do not change the host page's document direction or translate site content. Internal storage keys, runtime message types, timer alarm names, and other protocol identities remain stable and are not localized.

Automatic localization is limited to the extension UI. Site adapters still recognize site routes and DOM supplied by each platform. The YouTube Subscriptions detector for the "Most relevant" shelf intentionally matches the English label only; a translated shelf label is outside that detector's current contract.

## Optional Per-Post Filters

`hide_ig_suggested`, `hide_li_suggested`, and `hide_li_activity` default to false, including when a stored key is missing. They do not infer a user's follow graph. Instagram filtering is limited to the home route and exact detected English suggested/sponsored labels before the post's action section. Divider position, link redirects and generic buttons are not sufficient evidence. LinkedIn filtering is limited to the home and feed routes and uses scoped author controls, identity and promotion labels; first-degree/following signals and ambiguous cards fail open. Site UI language is independent of the extension locale. Translated or changed site markup may remain visible.

LinkedIn suggestion/promotion and network-activity settings are independent; granular processing is suspended while the whole-feed overlay is active. With Focus Mode active, Strict offers no reveal button; Warn and Passive permit a page-local reveal. A work timer forces Strict, and breaks or disabling the setting/extension restore filtered posts. New post identity or classification invalidates earlier decisions on recycled nodes.

`post-filter.js` hides, restores, and re-checks posts for both sites. Each adapter supplies only how to recognize a post and its author. The filters coalesce mutation bursts within the detected feed root, restore detached/replaced nodes, and bound stub repair attempts. Instagram uses a compact collapsed placeholder while LinkedIn preserves the post's measured height; Instagram strict/work modes keep the owned sentinel hidden, while warn/passive modes retain the compact "View anyway" row. The filters do not scroll or request posts. Hidden media is paused, including subsequent play events; restoration does not start playback. Extension-owned notices use the existing localization helpers and scoped direction metadata. No feed content is stored or sent elsewhere.

## DOM and SPA Behavior

Content scripts inspect and modify the site's DOM. They add classes, inject or remove extension overlays and styles, cache inline styles before hiding elements, and track media that must be paused while a warning is visible. The shared `ensureBody()` helper waits for `document.body` when scripts start before the body exists and tracks its temporary observer so disabling can disconnect it.

MutationObservers handle late-loaded page content. YouTube observes the full body subtree and schedules an animation-frame pass for inline hiding on mutations without filtering individual mutation trees or running route checks. Route enforcement runs through navigation, settings-change, and lifecycle paths. Instagram, TikTok, Facebook, and LinkedIn schedule one pending mutation check per burst without resetting the delay, so sustained mutations cannot postpone a check indefinitely. LinkedIn feed and sidebar hiding stays within recognized containers. Platform observers and pending timers are cleaned up when a platform or the extension is disabled.

SPA navigation is handled through `popstate`, site-specific navigation events where available, route checks, and settings-change events. Mutation-triggered scans handle relevant late-loaded visual surfaces. This lets the extension respond when the document remains loaded while the URL or page content changes.

Instagram also compares the pathname every 250ms while enabled, because `pushState` and `replaceState` do not emit `popstate` and may not change the DOM. On unchanged eligible `/p/<shortcode>/` views during Strict/work blocking, the poll checks for a matching Reel identity that may arrive after navigation and runs the full blocking checks only after a match. Other unchanged paths do not trigger scans. The single pending route timer is canceled on disable and restarted on enable.

For DM-opened Reels using `/p/<shortcode>/`, Strict/work blocking requires exactly one visible modal and one article belonging to it, with one visible linked timestamp outside comment lists. That timestamp must point to `/reel/<same-shortcode>/` or `/<author>/reel/<same-shortcode>/` on the same origin. Nested articles, comment-list timestamps, unrelated links, hidden content, and ambiguous identities are excluded. A video element alone is not evidence of a Reel. Matching article media is paused before the existing redirect; ordinary photo/carousel permalinks remain allowed. This detection is limited to the observed modal structure, without a standalone-post fallback or a new Warn-mode behavior.

## Storage, Alarms, and Messaging

`chrome.storage.local` is the durable source of truth for extension settings, platform modes, visual-hiding toggles, popup visibility, timer state, notification preference, and local blocked-count statistics. Localization changes display strings only; storage keys and stored values remain unchanged. Popup, options, background, and content scripts read or react to the same storage area, but only `background.js` mutates timer-state keys. Popup, options, and content scripts request timer mutations through serialized runtime messages handled by the background context. Null, undefined, primitive, array, and invalid-JSON runtime request shapes are rejected, while valid message type names remain unchanged. Partial `storage.onChanged` events are not reconstructed into timer state or alarms; timer identity is read from storage before timer side effects.

The popup starts and stops timers by sending runtime messages to the background context. A failed popup stop does not show a false stopped state; it re-reads the durable timer end and type and repaints an active timer when one remains. If that recovery read fails, it leaves the current active display unchanged. Popup break start waits for a successful response and rereads durable timer state after failure; dismiss waits for a successful response and rereads the durable ended-session marker after failure. `dismissEndedPrompt` returns a structured failure when marker removal fails. Options import and Clear All Data use the `replaceSettings` message; the background accepts it only from a sender whose runtime ID matches `chrome.runtime.id` and whose URL starts with the `chrome.runtime.getURL("")` origin, including Firefox `moz-extension://` pages. Import validation requires `ft_timer_end` and `ft_timer_type` together, with `work` or `break` as the timer type. Replacement stages existing-key writes, obsolete-key removal, and introduced-key writes, and restores the previous storage and primary alarm on failure without using `storage.clear`. A disabled replacement removes timer state before the primary alarm is cleared, and stop and disable operations use the same ordering. The popup derives its display from the stored timestamp, so closing the popup does not stop the timer. Only a matching enabled timer alarm completes a timer: the background optionally creates a browser notification, sends `TIMER_COMPLETE` to extension listeners and supported-site tabs, then transitions from work to break or clears the completed break. Content scripts show the corresponding local toast and update blocking state from storage. Content scripts keep one copy of storage, apply each change to it, and rebuild their configuration from the whole copy, so the timer end and type always come from the same state. Changes that arrive before the first read finishes are applied after it.

## Privacy Boundary

The extension runs its logic in the browser. It does not send settings, browsing activity, or statistics to a project-controlled server. Site access is used by content scripts to inspect and modify supported pages. Settings, timer state, and simple blocked-count statistics remain in browser-local storage. The only external links exposed by extension pages are user-opened project or store links. The background also sets an uninstall URL, so the browser opens the project website's `uninstalled/` page after removal. The version is in the URL fragment, which is not sent to the web server. That page links to an optional Tally form and passes the version only when the user opens it.

## MV2 and MV3 Differences

Chromium uses a Manifest V3 service worker, so its background context may be suspended between events. Generic service-worker initialization restores future alarms without clearing expired state; a matching alarm can therefore complete a timer after a cold wake. Explicit browser startup checks the primary alarm against an overdue persisted timer: with a matching enabled alarm, completion occurs once regardless of whether startup or alarm delivery arrives first; without a matching alarm, expired state is cleaned silently without completion side effects. Firefox currently uses Manifest V2 with a background script and does not preserve alarms across browser restart, so restart recovery also depends on startup reconciliation.

The code keeps callback-based `chrome.*` APIs for cross-browser compatibility. The browser-specific boundary is intentionally limited to manifest shape and background lifecycle; the popup, options page, shared content logic, platform adapters, storage keys, and message contracts are shared.
