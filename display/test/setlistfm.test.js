"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");

const { items } = require("../setlistfm");
const { fixture, fakeGet } = require("./helpers");

// The 20 latest concerts of Amy Winehouse, recorded on 2026-12-06 and cut down to the fields that are read.
const AMY = { id: "dfe9a7c4-8cf2-47f4-9dcb-d233c2b86ec3", name: "Amy Winehouse" };
// Each test asks about another artist: the concerts of the last one are kept.
let count = 0;
const artist = () => ({ id: AMY.id + "-" + count++, name: AMY.name });
const routes = () => [["api.setlist.fm/rest/1.0/artist/", fixture("setlistfm-setlists")]];

test("the latest concert with the song is told, with how many of the latest concerts had it", async () => {
    const found = await items(fakeGet(routes()), artist(), "You Know I'm No Good");
    assert.match(found[0].text, /^Of the last 20 concerts of Amy Winehouse, \d+ had this song\. The latest was on 18 June 2011 at Kalemegdan Park, Belgrade, Serbia\.$/);
    assert.equal(found[0].source, "setlist.fm");
    assert.ok(found[0].link.startsWith("https://www.setlist.fm/setlist/amy-winehouse/2011/kalemegdan-park-belgrade-serbia-"));
});

test("what was noted about the song on a night is told, each note once", async () => {
    const found = (await items(fakeGet(routes()), artist(), "Rehab")).map((item) => item.text);
    assert.ok(found.includes("On 12 June 2011 at 100 Club, London, United Kingdom, about this song: Final performance."));
    assert.equal(new Set(found).size, found.length);
    assert.ok(found.length <= 3);
});

test("a song that none of the latest concerts had gives nothing", async () => {
    assert.deepEqual(await items(fakeGet(routes()), artist(), "A song never played"), []);
});

test("an artist setlist.fm has no concert of gives nothing, and is not a failure", async () => {
    assert.deepEqual(await items(fakeGet([]), artist(), "Rehab"), []);
});

test("the concerts of an artist are asked once for all the tracks of an album, and again after a failure", async () => {
    const one = artist();
    const get = fakeGet(routes());
    await items(get, one, "Rehab");
    await items(get, one, "Back to Black");
    assert.equal(get.asked.length, 1);

    const other = artist();
    const down  = Object.assign(new Error("HTTP 500 from api.setlist.fm"), { status: 500 });
    await assert.rejects(items(fakeGet([["api.setlist.fm", down]]), other, "Rehab"), /500/);
    assert.ok((await items(fakeGet(routes()), other, "Rehab")).length > 0);
});
