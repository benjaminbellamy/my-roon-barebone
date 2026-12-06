"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");

const musicbrainz = require("../musicbrainz");
const { fixture, fakeGet, recordedRoutes, TRACK } = require("./helpers");

const RECORDING = "69fe6ae9-a7d7-42ff-aade-eaf9adfd8350";

test("the identifier in the file is used first, and nothing is searched", async () => {
    const get = fakeGet(recordedRoutes());
    const found = await musicbrainz.identify(get, TRACK, { musicbrainz_trackid: RECORDING, isrc: "GBN9Y1800013" });
    assert.equal(found.via, "identifier in the file");
    assert.equal(found.recording.title, "You Know I’m No Good");
    assert.equal(get.asked.length, 1);
    assert.match(get.asked[0], new RegExp("/recording/" + RECORDING));
});

test("the ISRC in the file comes next", async () => {
    const get = fakeGet([["/ws/2/isrc/GBN9Y1800013", fixture("mb-isrc")], ...recordedRoutes()]);
    const found = await musicbrainz.identify(get, { title: "Dogs (2018 Remix)", artists: "Pink Floyd", album: "Animals", length: 1024 }, { isrc: "GBN9Y1800013" });
    assert.equal(found.via, "ISRC in the file");
    assert.match(get.asked[1], /\/recording\/9c3ba1f6-09f3-486c-9039-840e5568e93f/);
});

test("an identifier or an ISRC that MusicBrainz does not know falls back on the names", async () => {
    const unknown = new Error("HTTP 404 from musicbrainz.org");
    unknown.status = 404;
    const get = fakeGet([["/ws/2/recording/00000000", unknown], ["/ws/2/isrc/", unknown], ...recordedRoutes()]);
    const found = await musicbrainz.identify(get, TRACK, { musicbrainz_trackid: "00000000-0000-0000-0000-000000000000", isrc: "XX0000000000" });
    assert.equal(found.via, "name and length");
});

test("by name, the recording has the same title, artist and length, and is the one of the album when there is one", async () => {
    const get = fakeGet(recordedRoutes());
    const found = await musicbrainz.identify(get, TRACK, {});
    assert.equal(found.via, "name and length");
    // Among the recordings of that length, the one released on "Back to Black".
    assert.match(get.asked[1], /\/recording\/[0-9a-f-]{36}\?inc=/);
    const chosen = fixture("mb-search").recordings.find((recording) => get.asked[1].includes(recording.id));
    assert.ok(chosen.releases.some((release) => release.title === "Back to Black"));
    assert.ok(Math.abs(chosen.length - 257000) <= 3000);
});

test("a recording of another length is not the track", async () => {
    const get = fakeGet(recordedRoutes());
    assert.equal(await musicbrainz.identify(get, { ...TRACK, length: 120 }, {}), null);
});

test("a recording by another artist is not the track", async () => {
    const get = fakeGet(recordedRoutes());
    assert.equal(await musicbrainz.identify(get, { ...TRACK, artists: "Arctic Monkeys" }, {}), null);
});

test("one of several artists of the track is enough", async () => {
    const get = fakeGet(recordedRoutes());
    assert.ok(await musicbrainz.identify(get, { ...TRACK, artists: "Amy Winehouse / Mark Ronson" }, {}));
});

test("a source that fails is an error, not an unknown track", async () => {
    const down = new Error("HTTP 503 from musicbrainz.org");
    down.status = 503;
    await assert.rejects(musicbrainz.identify(fakeGet([["/ws/2/", down]]), TRACK, {}), /503/);
});

test("the song, the artists and the Wikidata identifiers are read from the entries", () => {
    const recording = fixture("mb-recording");
    assert.deepEqual(musicbrainz.worksOf(recording).map((work) => work.title), ["You Know I’m No Good"]);
    assert.deepEqual(musicbrainz.artistsOf(recording).map((artist) => artist.name), ["Amy Winehouse"]);
    assert.equal(musicbrainz.wikidataId(fixture("mb-work")), "Q2472285");
    assert.equal(musicbrainz.wikidataId(fixture("mb-artist")), "Q15897");
    assert.equal(musicbrainz.wikidataId(recording), null);
});

test("the album is preferred to the single of the same name", async () => {
    const get = fakeGet(recordedRoutes());
    const album = await musicbrainz.findAlbum(get, "dfe9a7c4-8cf2-47f4-9dcb-d233c2b86ec3", TRACK.album);
    assert.equal(musicbrainz.wikidataId(album), "Q156670");
    assert.match(get.asked[1], /\/release-group\/6eac2e57/);
});

test("an album MusicBrainz does not have gives nothing", async () => {
    const get = fakeGet(recordedRoutes());
    assert.equal(await musicbrainz.findAlbum(get, "dfe9a7c4-8cf2-47f4-9dcb-d233c2b86ec3", "Lioness: Hidden Treasures"), null);
});

test("a song written by its performer is not worth a line", () => {
    assert.deepEqual(musicbrainz.facts(fixture("mb-recording"), fixture("mb-work")), []);
});

// Relations shaped as MusicBrainz gave them on 2026-12-05 for a live recording.
function liveRecording() {
    const recording = fixture("mb-recording");
    recording.relations[0].attributes = ["live", "cover"];
    recording.relations.push({ type: "recorded at", "target-type": "place", direction: "backward", begin: "1998-05-24", attributes: [], place: { id: "p1", name: "Haigh Hall" } });
    return recording;
}

test("a cover, its writers and the place of a live recording are told", () => {
    const work = fixture("mb-work");
    for (const relation of work.relations) {
        if (relation.artist) relation.artist = { id: "someone-else", name: "Someone Else" };
    }
    const texts = musicbrainz.facts(liveRecording(), work).map((item) => item.text);
    assert.deepEqual(texts, [
        "This is a cover. The song was written by Someone Else.",
        "Recorded live at Haigh Hall in 1998.",
    ]);
});

test("the search asks only for recordings of about the length of the track", async () => {
    const get = fakeGet(recordedRoutes());
    await musicbrainz.identify(get, TRACK, {});
    assert.match(decodeURIComponent(get.asked[0]), /AND dur:\[254000 TO 260000\]/);
});

test("the album Roon names with an edition after its title is that album", async () => {
    // Two recordings of the same length: a concert first, then the one of the album.
    const recording = (id, release) => ({ id: id, title: "Money", length: 377000, "artist-credit": [{ name: "Pink Floyd" }], releases: [{ title: release }] });
    const get = fakeGet([
        ["/ws/2/recording?query=", { recordings: [ recording("live", "Live at Boston Music Hall"), recording("album", "The Dark Side of the Moon") ] }],
        ["/ws/2/recording/album",  { id: "album" }],
    ]);
    const found = await musicbrainz.identify(get, { title: "Money", artists: "Pink Floyd", album: "The Dark Side of the Moon · 50th Anniversary · Multichannel", length: 377 }, {});
    assert.equal(found.recording.id, "album");
});
