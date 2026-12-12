"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");

const { describeZone, describeDisplay } = require("../now-playing");

// A zone as Roon Server 2.75 sends it, with identifiers shortened.
function zone() {
    return {
        zone_id: "16aa",
        display_name: "Living room",
        outputs: [{
            output_id: "17aa",
            zone_id: "16aa",
            display_name: "Living room",
            volume: { type: "number", min: 0, max: 100, value: 44, step: 1, is_muted: false, hard_limit_min: 0, hard_limit_max: 100, soft_limit: 100 },
        }],
        state: "playing",
        is_next_allowed: true,
        now_playing: {
            seek_position: 12,
            length: 193,
            one_line:   { line1: "Just Friends - Amy Winehouse" },
            two_line:   { line1: "Just Friends", line2: "Amy Winehouse" },
            three_line: { line1: "Just Friends", line2: "Amy Winehouse", line3: "Back To Black" },
            image_key: "8b18bce33dfffdbc64a8df473c0c85d8",
            artist_image_keys: ["a5ab3beae06f2b7ec72177ed861d461e"],
        },
    };
}

test("a playing zone gives the track, the position and the volume", () => {
    assert.deepEqual(describeZone(zone()), {
        state: "playing",
        track: {
            title: "Just Friends", artists: "Amy Winehouse", album: "Back To Black",
            length: 193, position: 12,
            image_key: "8b18bce33dfffdbc64a8df473c0c85d8",
            artist_image_keys: ["a5ab3beae06f2b7ec72177ed861d461e"],
        },
        volume: { value: 44, min: 0, max: 100, muted: false },
    });
});

test("no zone gives nothing", () => {
    assert.equal(describeZone(undefined), null);
});

test("a stopped zone has no track but keeps its volume", () => {
    const stopped = zone();
    stopped.state = "stopped";
    delete stopped.now_playing;
    assert.deepEqual(describeZone(stopped), { state: "stopped", track: null, volume: { value: 44, min: 0, max: 100, muted: false } });
});

test("a zone without volume control has no volume", () => {
    const fixed = zone();
    delete fixed.outputs[0].volume;
    assert.equal(describeZone(fixed).volume, null);
});

test("a muted output is reported as muted", () => {
    const muted = zone();
    muted.outputs[0].volume.is_muted = true;
    assert.equal(describeZone(muted).volume.muted, true);
});

test("a track with only a title, no length and no pictures is still described", () => {
    const radio = zone();
    radio.now_playing = { three_line: { line1: "Some radio" } };
    assert.deepEqual(describeZone(radio).track, {
        title: "Some radio", artists: "", album: "", length: 0, position: 0, image_key: null, artist_image_keys: [],
    });
});

test("Roon's own display is shown only when the settings ask for it", () => {
    assert.equal(describeDisplay(zone(), { roon_display: "on" }).roon_display, true);
    assert.equal(describeDisplay(zone(), { roon_display: "off" }).roon_display, false);
    assert.equal(describeDisplay(undefined, { roon_display: "on" }), null);
});

test("Roon's own display is shown alone only when the settings ask for all the tiles", () => {
    assert.equal(describeDisplay(zone(), { roon_display: "all" }).roon_display, true);
    assert.equal(describeDisplay(zone(), { roon_display: "all" }).roon_alone, true);
    assert.equal(describeDisplay(zone(), { roon_display: "on" }).roon_alone, false);
});

test("Roon's own display is shown with only the queue when the settings ask for it", () => {
    assert.equal(describeDisplay(zone(), { roon_display: "queue" }).roon_display, true);
    assert.equal(describeDisplay(zone(), { roon_display: "queue" }).roon_queue, true);
    assert.equal(describeDisplay(zone(), { roon_display: "queue" }).roon_alone, false);
    assert.equal(describeDisplay(zone(), { roon_display: "all" }).roon_queue, false);
});

test("the page is told after how long a pause leaves the screen to the screen saver", () => {
    assert.equal(describeDisplay(zone(), { roon_display: "off", saver_minutes: 30 }).saver_minutes, 30);
});

test("the page is told how long what was played stays after the music stops", () => {
    assert.equal(describeDisplay(zone(), { roon_display: "off", stop_minutes: 10 }).stop_minutes, 10);
});

test("the page is told how much the screen is dimmed", () => {
    assert.equal(describeDisplay(zone(), { roon_display: "off", dim: 40 }).dim, 40);
});
