const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
function load(chrome) {
  const context = vm.createContext({ chrome });
  for (const file of ["platforms.js", "settings.js"]) {
    vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), context, { filename: file });
  }
  return context;
}
const { FT_SETTINGS: settings, FT_PLATFORMS: platforms } = load();
const soon = () => Date.now() + 60_000;
const work = () => ({ ft_timer_end: soon(), ft_timer_type: "work" });

test("the settings and site lists name the same sites", () => {
  assert.deepEqual([...settings.sites], [...platforms.ids]);
});

test("each site offers the hide options users already have", () => {
  const offered = Object.fromEntries(settings.sites.map((site) =>
    [site, [...settings.hideOptions.filter((option) => option.site === site).map((option) => option.key)]]));
  assert.deepEqual(offered, {
    yt: ["hide_yt_shorts_nav", "hide_yt_shorts_shelves", "hide_yt_most_relevant_shelf", "hide_yt_playables"],
    ig: ["hide_ig_stories", "hide_ig_reels_nav", "hide_ig_suggested"],
    tt: [],
    fb: ["hide_fb_stories", "hide_fb_reels_nav", "hide_fb_people_you_might_know"],
    li: ["hide_li_feed", "hide_li_addfeed", "hide_li_suggested", "hide_li_activity"],
    rd: [],
  });
});

test("every text the options and modes use exists", () => {
  const messages = JSON.parse(fs.readFileSync(path.join(root, "_locales/en/messages.json"), "utf8"));
  const keys = settings.hideOptions.flatMap(({ label, shortLabel, description }) => [label, shortLabel, description]);
  for (const site of settings.sites) for (const mode of settings.modes) {
    const { label, description } = settings.modeText(site, mode);
    keys.push(label, description);
  }
  for (const key of keys.filter(Boolean)) assert.ok(messages[key], key);
});

test("switches keep their default until storage holds the opposite", () => {
  for (const [key, stored, expected] of [
    ["hide_ig_stories", undefined, true], ["hide_ig_stories", false, false], ["hide_ig_stories", null, true],
    ["hide_ig_suggested", undefined, false], ["hide_ig_suggested", true, true], ["hide_ig_suggested", "yes", false],
    ["hide_li_suggested", undefined, false], ["hide_li_activity", undefined, false],
    ["ft_enabled", undefined, true], ["lockSettings", undefined, false],
  ]) assert.equal(settings.isOn({ [key]: stored }, key), expected, `${key}=${stored}`);
  assert.equal(settings.isOn(undefined, "ft_enabled"), true, "a failed read uses defaults");
});

test("a site's mode follows the choice, hidden sites and the work timer", () => {
  const hidden = { popup_visible_yt: false, restrictHiddenPlatforms: false };
  for (const [name, stored, chosen, site, now] of [
    ["nothing stored", {}, "strict", "strict", "strict"],
    ["warn", { platformSettings: { yt: "warn" } }, "warn", "warn", "warn"],
    ["old letter", { platformSettings: { yt: "W" } }, "warn", "warn", "warn"],
    ["damaged value", { platformSettings: { yt: "constructor" } }, "strict", "strict", "strict"],
    ["hidden and blocked", { popup_visible_yt: false }, "strict", "strict", "strict"],
    ["hidden and not blocked", hidden, "strict", "allow", "allow"],
    ["work timer", { platformSettings: { yt: "allow" }, ...work() }, "allow", "allow", "strict"],
    ["work timer on a hidden site", { ...hidden, ...work() }, "strict", "allow", "strict"],
    ["break timer", { platformSettings: { yt: "warn" }, ft_timer_end: soon(), ft_timer_type: "break" }, "warn", "warn", "warn"],
    ["finished timer", { platformSettings: { yt: "warn" }, ft_timer_end: 1, ft_timer_type: "work" }, "warn", "warn", "warn"],
  ]) {
    assert.deepEqual(
      [settings.chosenMode(stored, "yt"), settings.siteMode(stored, "yt"), settings.modeNow(stored, "yt")],
      [chosen, site, now], name,
    );
  }
});

test("settings lock only while a timer runs with the lock and FocusTube on", () => {
  assert.equal(settings.isLocked({ lockSettings: true, ...work() }), true);
  assert.equal(settings.isLocked({ lockSettings: true, ft_timer_end: soon(), ft_timer_type: "break" }), true);
  assert.equal(settings.isLocked(work()), false);
  assert.equal(settings.isLocked({ lockSettings: true, ft_timer_end: 1 }), false);
  assert.equal(settings.isLocked({ lockSettings: true, ft_enabled: false, ...work() }), false);
});

test("a break is offered after a session unless breaks start by themselves", () => {
  const ended = { ft_work_session_ended: true, autoStartBreaks: false };
  assert.equal(settings.offersBreak(ended), true);
  assert.equal(settings.offersBreak({ ...ended, showBreakButton: false }), false);
  assert.equal(settings.offersBreak({ ...ended, autoStartBreaks: true }), false);
  assert.equal(settings.offersBreak({ ft_work_session_ended: true }), false);
  assert.equal(settings.offersBreak({ autoStartBreaks: false }), false);
});

test("mode changes made together are all saved", async () => {
  const data = { platformSettings: { yt: "warn" } };
  const { FT_SETTINGS } = load({
    runtime: {},
    storage: { local: {
      get: (_keys, done) => setTimeout(() => done(structuredClone(data)), 2),
      set: (values, done) => setTimeout(() => { Object.assign(data, values); done(); }, 2),
    } },
  });
  await Promise.all(["ig", "tt", "fb"].map((site) => FT_SETTINGS.saveMode(site, "allow")));
  assert.deepEqual({ ...data.platformSettings }, { yt: "warn", ig: "allow", tt: "allow", fb: "allow" });
});
