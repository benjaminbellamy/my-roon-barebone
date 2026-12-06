"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");

const { Rotation, readingTime, GATHER_MS } = require("../rotation");
const { DEFAULTS } = require("../settings");

const CALM_MS = DEFAULTS.calm_seconds * 1000;

const text    = (words, score) => ({ kind: "text", text: words, score: score });
const picture = (url, score) => ({ kind: "picture", url: url, score: score });

// timing and remaining are as Rotation takes them; without them the defaults are used.
function rotation(context, timing, remaining) {
    context.mock.timers.enable({ apis: ["setTimeout"] });
    const published = [];
    const shown = () => published[published.length - 1];
    return { rotation: new Rotation((state) => published.push(state), timing, remaining), published, shown, tick: (ms) => context.mock.timers.tick(ms) };
}

test("an item stays at least the calm time, and longer when it takes longer to read", () => {
    assert.equal(CALM_MS, 30000);
    assert.equal(readingTime(text("Short.", 1)), 30000);
    assert.equal(readingTime(text("x".repeat(560), 1)), 40000);
    assert.equal(readingTime(picture("a", 1)), 30000);
    assert.equal(readingTime(picture("a", 1), { chars_per_second: 14, picture_seconds: 45, calm_seconds: 30 }), 45000);
    assert.equal(readingTime(text("x".repeat(560), 1), { chars_per_second: 7, picture_seconds: 20, calm_seconds: 30 }), 80000);
});

test("the first items are awaited a moment, then the best text and the best picture come together", (context) => {
    const { rotation: shownItems, published, shown, tick } = rotation(context);
    const fact  = text("A fact.", 10);
    const best  = text("A better fact.", 50);
    const photo = picture("https://example.org/a.jpg", 50);
    shownItems.add(fact);
    tick(GATHER_MS - 1);
    shownItems.add(best);
    shownItems.add(photo);
    assert.equal(published.length, 0);
    tick(1);
    assert.equal(published.length, 1);
    assert.deepEqual(shown(), { text: best, picture: photo });
});

test("the screen never changes twice in less than the calm time", (context) => {
    const { rotation: shownItems, published, tick } = rotation(context);
    shownItems.add(text("Fact A.", 30));
    tick(GATHER_MS);
    // Everything that arrives afterwards waits, even for a place that is empty.
    shownItems.add(picture("https://example.org/a.jpg", 50));
    shownItems.add(text("Fact B.", 90));
    tick(CALM_MS - 1);
    assert.equal(published.length, 1);
    tick(1);
    assert.equal(published.length, 2);
    for (let second = 0; second < 600; second++) {
        const before = published.length;
        tick(1000);
        if (published.length > before) {
            tick(CALM_MS - 1);
            assert.equal(published.length, before + 1);
        }
    }
});

test("nothing changes in the last moments of a track", (context) => {
    let left = 100000;
    const { rotation: shownItems, published, shown, tick } = rotation(context, undefined, () => left);
    const a = text("Fact A.", 30);
    shownItems.add(a);
    shownItems.add(text("Fact B.", 20));
    tick(GATHER_MS);
    assert.equal(shown().text, a);
    left = CALM_MS - 1;
    tick(10 * CALM_MS);
    assert.equal(published.length, 1);
});

test("among the items waiting, the best score is shown next", (context) => {
    const { rotation: shownItems, shown, tick } = rotation(context);
    const first = text("First fact.", 90);
    const dull  = text("Dull fact.", 20);
    const good  = text("Good fact.", 80);
    shownItems.add(first);
    shownItems.add(dull);
    shownItems.add(good);
    tick(GATHER_MS);
    assert.equal(shown().text, first);
    tick(CALM_MS);
    assert.equal(shown().text, good);
    tick(CALM_MS);
    assert.equal(shown().text, dull);
});

test("when all have been shown they come back in turn, and a new one goes first", (context) => {
    const { rotation: shownItems, shown, tick } = rotation(context);
    const a = text("Fact A.", 30);
    const b = text("Fact B.", 20);
    shownItems.add(a);
    shownItems.add(b);
    tick(GATHER_MS);
    tick(CALM_MS);
    assert.equal(shown().text, b);
    tick(CALM_MS);
    assert.equal(shown().text, a);
    const late = text("Late fact.", 5);
    shownItems.add(late);
    tick(CALM_MS);
    assert.equal(shown().text, late);
    tick(CALM_MS);
    assert.equal(shown().text, b);
});

test("a single item stays, without being published again", (context) => {
    const { rotation: shownItems, published, tick } = rotation(context);
    shownItems.add(text("Only fact.", 10));
    tick(10 * CALM_MS);
    assert.equal(published.length, 1);
});

test("a long text keeps its place while the picture beside it changes", (context) => {
    const { rotation: shownItems, shown, tick } = rotation(context);
    // 840 characters at 14 a second: a minute.
    const long  = text("x".repeat(840), 50);
    const other = text("Another fact.", 5);
    const first = picture("https://example.org/a.jpg", 50);
    const second = picture("https://example.org/b.jpg", 40);
    for (const item of [long, other, first, second]) shownItems.add(item);
    tick(GATHER_MS);
    assert.deepEqual(shown(), { text: long, picture: first });
    tick(CALM_MS);
    assert.deepEqual(shown(), { text: long, picture: second });
    tick(CALM_MS);
    assert.equal(shown().text, other);
});

test("the same text or picture from two sources is shown once", (context) => {
    const { rotation: shownItems, published, tick } = rotation(context);
    shownItems.add(text("Same fact.", 10));
    shownItems.add(text("Same fact.", 50));
    shownItems.add(picture("https://example.org/a.jpg", 50));
    shownItems.add(picture("https://example.org/a.jpg", 50));
    tick(10 * CALM_MS);
    assert.equal(published.length, 1);
});

test("a new track clears everything, and nothing of the old one comes back", (context) => {
    const { rotation: shownItems, shown, published, tick } = rotation(context);
    shownItems.add(text("Old fact.", 10));
    shownItems.add(text("Other old fact.", 10));
    tick(GATHER_MS);
    shownItems.clear();
    assert.deepEqual(shown(), { text: null, picture: null });
    const count = published.length;
    tick(10 * CALM_MS);
    assert.equal(published.length, count);
    const fresh = text("Old fact.", 10);
    shownItems.add(fresh);
    tick(GATHER_MS);
    assert.equal(shown().text, fresh);
});

test("what was shown for an earlier track comes after what is new", (context) => {
    const { rotation: shownItems, shown, tick } = rotation(context);
    shownItems.add(text("The story of the album.", 90));
    shownItems.add(text("Never shown for the first track.", 80));
    tick(GATHER_MS);
    shownItems.clear();

    // The next track of the same album brings the same story, and one of its own.
    shownItems.add(text("The story of the album.", 90));
    shownItems.add(text("Never shown for the first track.", 80));
    shownItems.add(text("The story of this song.", 60));
    tick(GATHER_MS);
    assert.equal(shown().text.text, "Never shown for the first track.");
    tick(CALM_MS);
    assert.equal(shown().text.text, "The story of this song.");
    tick(CALM_MS);
    assert.equal(shown().text.text, "The story of the album.");
});
