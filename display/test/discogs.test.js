"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");

const { items, masterOf } = require("../discogs");
const { fixture, fakeGet } = require("./helpers");

// The answers recorded on 2026-12-06 for "Back To Black" by Amy Winehouse, cut down to the fields that are read.
const routes = () => [["/masters/51256", fixture("discogs-master")], ["/releases/825438", fixture("discogs-release")]];
const ALBUM  = fixture("mb-release-group");

const texts = async (title) => (await items(fakeGet(routes()), ALBUM, title)).map((item) => item.text);

test("the album is found by the address MusicBrainz gives, not by its name", async () => {
    assert.equal(masterOf(ALBUM), "51256");
    assert.equal(masterOf({ relations: [{ type: "discogs", url: { resource: "https://www.discogs.com/release/825438" } }] }), null);
    assert.equal(masterOf({}), null);

    const get = fakeGet(routes());
    assert.deepEqual(await items(get, {}, "Rehab"), []);
    assert.deepEqual(get.asked, []);
});

test("those who play on the track are named, not those who recorded or arranged it", async () => {
    const found = await texts("You Know I'm No Good");
    assert.equal(found[0], "On this track: Ian Hendrickson-Smith (baritone saxophone), Nick Movshon (bass guitar), Homer Steinweiss (drums), " +
        "Binky Griptite (guitar), Thomas Brenneck (guitar), Victor Axelrod (piano, electric piano [wurlitzer], handclaps), " +
        "Neal Sugarman (tenor saxophone), Dave Guy (trumpet).");
});

test("a long list of musicians is cut to what can be read, and says how many are left out", async () => {
    const line = (await texts("Rehab"))[0];
    assert.ok(line.length <= 340);
    assert.ok(line.endsWith(", and 25 more."));
    // Names as the sleeve prints them, without the number Discogs adds to namesakes.
    assert.ok(line.includes("Chris Davies (alto saxophone)"));
    assert.ok(!/\(\d+\)/.test(line));
});

test("a note about one track is shown with that track only, without Discogs' marks", async () => {
    const note = "This track contains a sample interpolation of Ain't No Mountain High Enough written by Nickolas Ashford and Valerie Simpson.";
    assert.ok((await texts("Tears Dry On Their Own")).includes(note));
    assert.ok(!(await texts("Rehab")).some((text) => text.includes("sample interpolation")));
});

test("notes about the object and its rights are left out", async () => {
    for (const title of ["Rehab", "Tears Dry On Their Own"]) {
        for (const text of await texts(title)) assert.ok(!/Made in|published by|Enhanced/i.test(text), text);
    }
});

test("the studios of the album are told, also for a track Discogs does not list", async () => {
    assert.deepEqual(await texts("A song that is not on the sleeve"),
        ["The album was recorded at Dapking Studios, Chung King Studios, Metropolis Studios, Daptone Studios, Allido Sound and Instrument Zoo."]);
});

test("every item names Discogs and links to the release", async () => {
    for (const item of await items(fakeGet(routes()), ALBUM, "Rehab")) {
        assert.equal(item.kind, "text");
        assert.equal(item.source, "Discogs");
        assert.equal(item.link, "https://www.discogs.com/release/825438-Amy-Winehouse-Back-To-Black");
        assert.equal(typeof item.score, "number");
    }
});
