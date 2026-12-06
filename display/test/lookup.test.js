"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");

const { lookup } = require("../lookup");
const { fakeGet, fixture, recordedRoutes, TRACK } = require("./helpers");

async function run(routes, track, sources, sound) {
    const get = fakeGet(routes);
    const items = [];
    const errors = [];
    const via = await lookup(get, track || TRACK, {}, (item) => items.push(item), (what, error) => errors.push(what + ": " + error.message), new AbortController().signal, sources, sound);
    return { get, items, errors, via };
}

test("a track gives facts, passages and pictures from the song and its artist", async () => {
    const { items, errors, via } = await run(recordedRoutes());
    assert.equal(via, "name and length");

    const sources = new Set(items.map((item) => item.source));
    assert.ok(sources.has("Wikidata"));
    assert.ok(sources.has("Wikimedia Commons"));
    assert.ok(sources.has("Wikipedia, “You Know I'm No Good”"));
    assert.ok(items.some((item) => item.text === "Cause of death of Amy Winehouse: alcohol intoxication."));
    assert.ok(items.some((item) => item.kind === "picture" && item.author === "Rama"));
    for (const item of items) {
        assert.ok(item.kind === "text" || item.kind === "picture");
        assert.equal(typeof item.score, "number");
        assert.ok(item.link.startsWith("https://"));
    }
    // The album and the artist have no recorded article here: each is reported, and stops nothing.
    assert.deepEqual(errors.sort(), ["album: HTTP 404 from test", "artist Amy Winehouse, Wikipedia: HTTP 404 from test"]);
});

test("a source that fails does not stop the others", async () => {
    const down = new Error("HTTP 500 from www.wikidata.org");
    down.status = 500;
    const { items, errors } = await run([["wikidata.org", down], ...recordedRoutes()]);
    assert.deepEqual(items, []);
    assert.ok(errors.includes("song: HTTP 500 from www.wikidata.org"));
    assert.ok(errors.includes("artist Amy Winehouse: HTTP 500 from www.wikidata.org"));

    const wikipediaDown = await run([["wikipedia.org", down], ...recordedRoutes()]);
    assert.ok(wikipediaDown.items.some((item) => item.source === "Wikidata"));
    assert.ok(wikipediaDown.items.some((item) => item.kind === "picture"));
    assert.ok(!wikipediaDown.items.some((item) => item.source.startsWith("Wikipedia")));
});

test("a track that is not identified gives nothing and asks nothing more", async () => {
    const { get, items, errors, via } = await run(recordedRoutes(), { ...TRACK, length: 120 });
    assert.equal(via, null);
    assert.deepEqual(items, []);
    assert.deepEqual(errors, []);
    assert.equal(get.asked.length, 1);
});

test("MusicBrainz failing is an error for the caller", async () => {
    const down = new Error("HTTP 503 from musicbrainz.org");
    down.status = 503;
    await assert.rejects(run([["musicbrainz.org", down]]), /503/);
});

test("nothing is reported for a track that was left meanwhile", async () => {
    const get = fakeGet(recordedRoutes());
    const controller = new AbortController();
    const errors = [];
    const failing = async (url) => {
        const answer = await get(url);
        if (url.includes("wikidata.org")) {
            controller.abort();
            throw new DOMException("This operation was aborted", "AbortError");
        }
        return answer;
    };
    await lookup(failing, TRACK, {}, () => {}, (what) => errors.push(what), controller.signal);
    assert.deepEqual(errors, []);
});

test("a source switched off is not asked and gives nothing", async () => {
    const get = fakeGet(recordedRoutes());
    const items = [];
    await lookup(get, TRACK, {}, (item) => items.push(item), () => {}, new AbortController().signal, { wikidata: true, wikipedia: false, commons: false });
    assert.ok(items.length > 0);
    assert.ok(items.every((item) => item.source === "Wikidata"));
    assert.ok(!get.asked.some((url) => /wikipedia\.org|commons\.wikimedia\.org/.test(url)));
});

test("Discogs is asked about the album only when it is among the sources", async () => {
    const routes = [["api.discogs.com/masters/", fixture("discogs-master")], ["api.discogs.com/releases/", fixture("discogs-release")], ...recordedRoutes()];
    const without = await run(routes);
    assert.ok(!without.get.asked.some((url) => url.includes("discogs")));

    const withIt = await run(routes, TRACK, { wikidata: true, wikipedia: true, commons: true, discogs: true });
    assert.ok(withIt.items.some((item) => item.source === "Discogs" && item.text.startsWith("On this track: Ian Hendrickson-Smith")));
});

test("a track that its names do not identify is identified by the sound of its file, when there is a key for it", async () => {
    const unknown = { ...TRACK, title: "A title MusicBrainz does not have" };
    const heard   = fixture("acoustid-lookup");
    heard.results[0].recordings = [{ id: "the-recording", releasegroups: [] }];
    const routes  = [["api.acoustid.org", heard], ["/ws/2/recording?query=", { recordings: [] }], ...recordedRoutes()];
    const sound   = async () => ({ fingerprint: "AQAD", duration: 257 });

    assert.equal((await run(routes, unknown, undefined, sound)).via, null);
    const identified = await run(routes, unknown, { wikidata: true, wikipedia: true, commons: true, acoustid: "key" }, sound);
    assert.equal(identified.via, "sound of the file");
    assert.ok(identified.get.asked.some((url) => url.includes("/ws/2/recording/the-recording")));
});

test("AcoustID failing leaves the names to identify the track", async () => {
    const down = new Error("HTTP 500 from api.acoustid.org");
    const { via, errors } = await run([["api.acoustid.org", down], ...recordedRoutes()], TRACK,
        { wikidata: true, wikipedia: true, commons: true, acoustid: "key" }, async () => ({ fingerprint: "AQAD", duration: 257 }));
    assert.equal(via, "name and length");
    assert.ok(errors.includes("sound of the file: HTTP 500 from api.acoustid.org"));
});

test("Genius and setlist.fm are asked only when they are among the sources", async () => {
    const routes = [["api.genius.com/search", fixture("genius-search")], ["api.genius.com/songs/", fixture("genius-song")],
        ["api.genius.com/referents", fixture("genius-referents")], ["api.setlist.fm", fixture("setlistfm-setlists")], ...recordedRoutes()];
    const without = await run(routes);
    assert.ok(!without.get.asked.some((url) => url.includes("genius") || url.includes("setlist")));

    const withThem = await run(routes, TRACK, { wikidata: true, wikipedia: true, commons: true, genius: "key", setlistfm: "key" });
    assert.ok(withThem.items.some((item) => item.source === "Genius"));
    assert.ok(withThem.items.some((item) => item.source === "setlist.fm"));
});
