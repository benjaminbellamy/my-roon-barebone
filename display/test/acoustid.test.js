"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");

const { recordingId } = require("../acoustid");
const { fixture, fakeGet } = require("./helpers");

// The answer recorded on 2026-12-06 for a file of Bach's concerto BWV 1043 that carries no identifier.
const ask = (answer, album) => {
    const get = fakeGet([["api.acoustid.org", answer]]);
    return recordingId(get, "key", "AQADfingerprint", 212.35, album).then((id) => ({ id, asked: get.asked }));
};

test("among the recordings with the sound of the file, the one of the album is kept", async () => {
    const { id, asked } = await ask(fixture("acoustid-lookup"), "J.S.Bach: Solo & Double Violin Concertos");
    assert.equal(id, "ee3734e9-2b98-4cbe-b083-26776391fdea");
    assert.ok(asked[0].includes("client=key") && asked[0].includes("duration=212") && asked[0].includes("fingerprint=AQADfingerprint"));
});

test("without the album among them, the first recording with that sound is kept", async () => {
    assert.equal((await ask(fixture("acoustid-lookup"), "Another name")).id, "b5aa5cd7-2645-4822-be9d-e6e2ded7da3c");
    assert.equal((await ask(fixture("acoustid-lookup"), "")).id, "b5aa5cd7-2645-4822-be9d-e6e2ded7da3c");
});

test("a sound that only resembles a recording identifies nothing", async () => {
    const weak = fixture("acoustid-lookup");
    weak.results[0].score = 0.6;
    assert.equal((await ask(weak, "Solo & Double Violin Concertos")).id, null);
    assert.equal((await ask({ status: "ok", results: [] }, "x")).id, null);
    assert.equal((await ask({ status: "ok", results: [{ id: "a", score: 0.99 }] }, "x")).id, null);
});
