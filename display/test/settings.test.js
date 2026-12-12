"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");

const { DEFAULTS, complete, change } = require("../settings");

test("settings saved by an earlier version get the defaults they lack", () => {
    const settings = complete({ zone: { output_id: "17aa", name: "Living room" }, sources: { commons: false } });
    assert.deepEqual(settings.zone, { output_id: "17aa", name: "Living room" });
    assert.equal(settings.roon_display, "off");
    assert.deepEqual(settings.sources, { wikidata: true, wikipedia: true, commons: false });
    assert.equal(settings.chars_per_second, 14);
    assert.deepEqual(complete(null), DEFAULTS);
});

test("a change keeps what it does not name, and does not touch the settings it was given", () => {
    const before = complete({ zone: { name: "Living room" } });
    const after  = change(before, { roon_display: "on", sources: { wikipedia: false }, picture_seconds: 30 });
    assert.equal(after.roon_display, "on");
    assert.deepEqual(after.sources, { wikidata: true, wikipedia: false, commons: true });
    assert.equal(after.picture_seconds, 30);
    assert.deepEqual(after.zone, { name: "Living room" });
    assert.equal(before.roon_display, "off");
    assert.equal(before.sources.wikipedia, true);
});

test("a value out of its limits, of the wrong kind or for an unknown setting is refused", () => {
    const settings = complete(null);
    assert.throws(() => change(settings, { roon_display: "yes" }), /roon_display/);
    assert.throws(() => change(settings, { chars_per_second: 4 }), /between 5 and 40/);
    assert.throws(() => change(settings, { chars_per_second: 12.5 }), /whole number/);
    assert.throws(() => change(settings, { picture_seconds: "20" }), /whole number/);
    assert.throws(() => change(settings, { sources: { discogs: true } }), /Unknown source: discogs/);
    assert.throws(() => change(settings, { sources: { commons: "no" } }), /true or false/);
    assert.throws(() => change(settings, { zone: null }), /Unknown setting: zone/);
});

test("the key of an account is kept, trimmed, and removed by an empty one", () => {
    const changed = change(DEFAULTS, { accounts: { discogs: "  abc123 " } });
    assert.equal(changed.accounts.discogs, "abc123");
    assert.equal(changed.accounts.genius, "");
    assert.equal(change(changed, { accounts: { discogs: "" } }).accounts.discogs, "");
});

test("a key that is not a short text, or for an account that does not exist, is refused", () => {
    assert.throws(() => change(DEFAULTS, { accounts: { discogs: 12 } }), /key of discogs/);
    assert.throws(() => change(DEFAULTS, { accounts: { discogs: "x".repeat(201) } }), /key of discogs/);
    assert.throws(() => change(DEFAULTS, { accounts: { myspace: "abc" } }), /Unknown account: myspace/);
});

test("settings saved before the accounts existed get them empty", () => {
    assert.deepEqual(complete({ zone: null }).accounts, DEFAULTS.accounts);
});

test("the saved place of an account that exists no more is dropped", () => {
    const settings = complete({ accounts: { lastfm: "", discogs: "abc" } });
    assert.equal("lastfm" in settings.accounts, false);
    assert.equal(settings.accounts.discogs, "abc");
});

test("the meter is one of those that exist", () => {
    assert.equal(complete({}).visualisation, "spectrum");
    assert.equal(change(DEFAULTS, { visualisation: "vu" }).visualisation, "vu");
    assert.equal(change(DEFAULTS, { visualisation: "off" }).visualisation, "off");
    assert.equal(change(DEFAULTS, { visualisation: "needles" }).visualisation, "needles");
    assert.equal(change(DEFAULTS, { visualisation: "sphere" }).visualisation, "sphere");
    assert.equal(complete({}).amplifier, "");
    assert.equal(change(DEFAULTS, { amplifier: " amp.example " }).amplifier, "amp.example");
    assert.throws(() => change(DEFAULTS, { amplifier: "amp.example/path?x" }), /amplifier must be/);
    assert.throws(() => change(DEFAULTS, { visualisation: "fireworks" }), /visualisation must be one of/);
});

test("Roon's own display can be asked for in the place of all the tiles", () => {
    assert.equal(change(complete(null), { roon_display: "all" }).roon_display, "all");
});

test("the delay of the screen saver is a setting, with limits", () => {
    const settings = complete(null);
    assert.equal(settings.saver_minutes, 30);
    assert.equal(change(settings, { saver_minutes: 5 }).saver_minutes, 5);
    assert.throws(() => change(settings, { saver_minutes: 0 }), /between 1 and 600/);
});

test("how long what was played stays after the music stops is a setting, with limits", () => {
    const settings = complete(null);
    assert.equal(settings.stop_minutes, 10);
    assert.equal(change(settings, { stop_minutes: 3 }).stop_minutes, 3);
    assert.throws(() => change(settings, { stop_minutes: 0 }), /between 1 and 600/);
});

test("the screen is not dimmed unless asked, from nothing to black", () => {
    const settings = complete(null);
    assert.equal(settings.dim, 0);
    assert.equal(change(settings, { dim: 100 }).dim, 100);
    assert.throws(() => change(settings, { dim: 101 }), /between 0 and 100/);
});
