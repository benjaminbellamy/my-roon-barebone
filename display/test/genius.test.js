"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");

const { items } = require("../genius");
const { fixture, fakeGet, TRACK } = require("./helpers");

// The answers recorded on 2026-12-06 for "You Know I'm No Good" by Amy Winehouse, cut down to the fields that are read.
const routes = () => [["/search?", fixture("genius-search")], ["/songs/88356", fixture("genius-song")], ["/referents?song_id=88356", fixture("genius-referents")]];

test("the song is the one with the title and the artist of the track, not the first one found", async () => {
    const search = fixture("genius-search");
    search.response.hits.reverse();
    const found = await items(fakeGet([["/search?", search], ...routes().slice(1)]), TRACK);
    assert.ok(found.length > 0);

    const get = fakeGet(routes());
    assert.deepEqual(await items(get, { ...TRACK, artists: "Somebody Else" }), []);
    assert.equal(get.asked.length, 1);
});

test("explanations the editors accepted are shown with the line they explain, the most voted first", async () => {
    const found = (await items(fakeGet(routes()), TRACK)).filter((item) => item.text.startsWith("“"));
    assert.equal(found[0].text, "“You tear men down like Roger Moore” A reference to the late James Bond actor, Sir Roger Moore, " +
        "who would in a Bond manner tear down and defeat his enemies.");
    assert.ok(found[0].score > found[1].score);
    // Not accepted by the editors, though voted for.
    assert.ok(!found.some((item) => item.text.includes("Jamaica and Spain")));
    // Too long to be read on the screen.
    assert.ok(!found.some((item) => item.text.includes("chips and pita")));
    for (const item of found) assert.ok(item.text.length <= 340);
});

test("a song that borrows from another says so, and another version by the same artist does not count", async () => {
    const song = fixture("genius-song");
    song.response.song.song_relationships.find((relationship) => relationship.relationship_type === "samples").songs =
        [{ title: "Ain’t No Mountain High Enough", primary_artist: { name: "Marvin Gaye & Tammi Terrell" } }];
    const found = await items(fakeGet([["/songs/88356", song], ...routes()]), TRACK);
    assert.ok(found.some((item) => item.text === "This song samples “Ain’t No Mountain High Enough” by Marvin Gaye & Tammi Terrell." && item.score === 55));
    // The recorded song "interpolates" its own demo version.
    assert.ok(!found.some((item) => item.text.includes("Demo Version")));
});

test("the paragraphs of the description that can be read on the screen are kept", async () => {
    const found = await items(fakeGet(routes()), TRACK);
    assert.ok(found.some((item) => item.score === 30 && item.text.startsWith("The song was the second single from 2006’s Back to Black")));
    for (const item of found) {
        assert.equal(item.source, "Genius");
        assert.equal(item.link, "https://genius.com/Amy-winehouse-you-know-im-no-good-lyrics");
    }
});
