"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");

const { Queue } = require("../queue");

// An item of the queue as Roon Server 2.75 sends it.
const item = (id, title, length = 200, album = "The Album") => ({
    queue_item_id: id, length: length, image_key: "053b22beb100e956bfbbdf9645ed5654",
    one_line: { line1: title + " - The Band" }, two_line: { line1: title, line2: "The Band" },
    three_line: { line1: title, line2: "The Band", line3: album },
});
const track = (title, length = 200, album = "The Album") => ({ title: title, artists: "The Band", album: album, length: length });
const titles = (tracks) => tracks.map((one) => one.title);

test("what comes next is Roon's queue without the track being played", () => {
    const queue = new Queue();
    queue.apply("Subscribed", { items: [item(1, "One"), item(2, "Two"), item(3, "Three")] });
    queue.play(track("One"));
    const shown = queue.describe();
    assert.deepEqual(shown.current, track("One"));
    assert.deepEqual(titles(shown.next), ["Two", "Three"]);
    assert.deepEqual(shown.played, []);
});

test("the queue follows what Roon removes from it and inserts in it", () => {
    const queue = new Queue();
    queue.apply("Subscribed", { items: [item(1, "One"), item(2, "Two"), item(3, "Three")] });
    queue.apply("Changed", { changes: [{ operation: "remove", index: 0, count: 1 }] });
    queue.apply("Changed", { changes: [{ operation: "insert", index: 1, items: [item(4, "Four")] }] });
    queue.play(track("Two"));
    assert.deepEqual(titles(queue.describe().next), ["Four", "Three"]);
});

test("a change of the queue that is not known is an error", () => {
    const queue = new Queue();
    assert.throws(() => queue.apply("Changed", { changes: [{ operation: "shuffle" }] }), /Unknown change of the queue: shuffle/);
});

test("the tracks played are kept as they go by, for the album being played only", () => {
    const queue = new Queue();
    queue.play(track("Old", 100, "Another album"));
    queue.play(track("One"));
    queue.play(track("One"));
    queue.play(track("Two"));
    queue.play(track("Three"));
    assert.deepEqual(titles(queue.describe().played), ["One", "Two"]);
    assert.equal(queue.describe().current.title, "Three");
});

const SONGS = { played: [{ title: "One", length: 200 }], current: { title: "Two", length: 200 }, next: [{ title: "Three", length: 200 }] };

test("an album played in its order is listed from its folder", () => {
    const queue = new Queue();
    queue.apply("Subscribed", { items: [item(2, "Two"), item(3, "A work in three parts", 600)] });
    queue.play(track("Two"));
    assert.equal(queue.shown(SONGS), SONGS);
});

test("a playlist is listed as Roon's queue, with the tracks played from other albums", () => {
    const queue = new Queue();
    queue.apply("Subscribed", { items: [item(1, "Before", 200, "Another Album"), item(2, "Two"), item(3, "After", 200, "A Third Album")] });
    queue.play(track("Before", 200, "Another Album"));
    queue.apply("Changed", { changes: [{ operation: "remove", index: 0, count: 1 }] });
    queue.play(track("Two"));
    const shown = queue.shown(SONGS);
    assert.deepEqual(titles(shown.played), ["Before"]);
    assert.deepEqual(shown.current, track("Two"));
    assert.deepEqual(titles(shown.next), ["After"]);
});

test("the last song of an album is still listed with its album, whatever follows", () => {
    const queue = new Queue();
    queue.apply("Subscribed", { items: [item(3, "Three"), item(4, "After", 200, "Another Album")] });
    queue.play(track("Three"));
    const last = { played: SONGS.played, current: { title: "Three", length: 200 }, next: [] };
    assert.equal(queue.shown(last), last);
});

test("without the songs of a folder, Roon's queue is listed", () => {
    const queue = new Queue();
    queue.apply("Subscribed", { items: [item(1, "One"), item(2, "Two")] });
    queue.play(track("One"));
    assert.deepEqual(titles(queue.shown(null).next), ["Two"]);
    assert.deepEqual(new Queue().shown(null), { played: [], current: null, next: [] });
});

test("when nothing plays, nothing is shown", () => {
    const queue = new Queue();
    queue.apply("Subscribed", { items: [item(1, "One")] });
    assert.equal(queue.play(track("One")), true);
    assert.equal(queue.play(track("One")), false);
    assert.equal(queue.play(null), true);
    assert.deepEqual(queue.describe(), { played: [], current: null, next: [] });
});
