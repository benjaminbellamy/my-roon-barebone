/*
 * The settings of the display, their default values and their limits.
 *
 * The zone is chosen in Roon, in the settings of the extension; everything
 * else can also be changed on the settings page.
 */

"use strict";

const DEFAULTS = {
    zone:             null,
    // Roon's own display page: "off", "on" in one of the tiles, "all" in the place of all of them, or "queue" with only the queue next to it.
    roon_display:     "off",
    // The sources asked about each track. MusicBrainz is not listed: it identifies the track for all the others.
    sources:          { wikidata: true, wikipedia: true, commons: true },
    // How fast a text is read, and how long a picture stays.
    chars_per_second: 14,
    picture_seconds:  20,
    // The least time between two changes of the screen, tiles that move included.
    calm_seconds:     30,
    // How much the screen is dimmed, in percent: 0 is not at all, 100 is black. The bottom row is never dimmed.
    dim:              0,
    // A pause that lasts this long leaves the screen to the name of the display, which changes place.
    saver_minutes:    30,
    // And what was played stays this long on screen after the music stops, before that name.
    stop_minutes:     10,
    // The address of a MusicCast amplifier whose sound mode is shown; "" without one.
    amplifier:        "",
    // The meter drawn from the sound of the file being played: one of VISUALISATIONS.
    visualisation:    "spectrum",
    // The key of each source that asks for an account; "" without one. They
    // are kept with the settings, on the machine, never in the repository.
    accounts:         { discogs: "", genius: "", setlistfm: "", acoustid: "" },
};

const ROON_DISPLAYS = ["off", "on", "all", "queue"];
const VISUALISATIONS = ["off", "spectrum", "sphere", "vu", "needles"];

// No key of these sources is longer; anything longer is a mistake.
const MAX_KEY_LENGTH = 200;

// A host name or an address, with a port or without.
const HOST = /^[A-Za-z0-9.:[\]-]{0,100}$/;

const LIMITS = {
    chars_per_second: [5, 40],
    picture_seconds:  [5, 120],
    calm_seconds:     [10, 600],
    dim:              [0, 100],
    saver_minutes:    [1, 600],
    stop_minutes:     [1, 600],
};

// The saved settings, completed with the default of each setting they lack.
function complete(saved) {
    const settings = Object.assign({}, DEFAULTS, saved);
    settings.sources = Object.assign({}, DEFAULTS.sources, saved && saved.sources);
    // Only the accounts that still exist: a source may be given up after its place was saved.
    settings.accounts = {};
    for (const account of Object.keys(DEFAULTS.accounts)) settings.accounts[account] = (saved && saved.accounts && saved.accounts[account]) || "";
    return settings;
}

/*
 * Applies changes asked on the settings page to the settings. Returns the new
 * settings, or throws an Error that says which value is refused. A setting
 * that does not exist is refused too: nothing is stored that nothing reads.
 */
function change(settings, changes) {
    const changed = complete(settings);
    for (const [name, value] of Object.entries(changes)) {
        if (name === "roon_display") {
            if (!ROON_DISPLAYS.includes(value)) throw new Error("roon_display must be one of " + ROON_DISPLAYS.join(", "));
            changed.roon_display = value;
        } else if (name === "visualisation") {
            if (!VISUALISATIONS.includes(value)) throw new Error("visualisation must be one of " + VISUALISATIONS.join(", "));
            changed.visualisation = value;
        } else if (name === "amplifier") {
            if (typeof value !== "string" || !HOST.test(value.trim())) throw new Error("amplifier must be a host name or an address");
            changed.amplifier = value.trim();
        } else if (name === "sources") {
            for (const [source, enabled] of Object.entries(value)) {
                if (!(source in DEFAULTS.sources)) throw new Error("Unknown source: " + source);
                if (typeof enabled !== "boolean") throw new Error("Source " + source + " must be true or false");
                changed.sources[source] = enabled;
            }
        } else if (name === "accounts") {
            for (const [account, key] of Object.entries(value)) {
                if (!(account in DEFAULTS.accounts)) throw new Error("Unknown account: " + account);
                if (typeof key !== "string" || key.length > MAX_KEY_LENGTH) throw new Error("The key of " + account + " must be a text of at most " + MAX_KEY_LENGTH + " characters");
                changed.accounts[account] = key.trim();
            }
        } else if (name in LIMITS) {
            const [min, max] = LIMITS[name];
            if (!Number.isInteger(value) || value < min || value > max) throw new Error(name + " must be a whole number between " + min + " and " + max);
            changed[name] = value;
        } else {
            throw new Error("Unknown setting: " + name);
        }
    }
    return changed;
}

module.exports = { DEFAULTS, LIMITS, VISUALISATIONS, complete, change };
