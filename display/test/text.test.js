"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");

const { plain, withoutBrackets, sameName, list } = require("../text");

test("names compare whatever the case, the accents and the quotes", () => {
    assert.equal(plain("You Know I’m No Good"), plain("you know i'm no good"));
    assert.equal(plain("En Rêvalité"), "en revalite");
    assert.ok(sameName("Dogs (2018 Remix)", "Dogs (2018 remix)"));
});

test("what is between brackets is not part of the name", () => {
    assert.equal(withoutBrackets("Back To Black (Multichannel 7.1 from Atmos)"), "Back To Black");
    assert.equal(withoutBrackets("Reprise [Deluxe]"), "Reprise");
    assert.ok(sameName("Back To Black (Multichannel 7.1 from Atmos)", "Back to Black"));
    assert.ok(!sameName("Back to Black", "Back to Black: B‐Sides"));
});

test("a name that is only brackets is kept", () => {
    assert.equal(withoutBrackets("(What's the Story) Morning Glory?"), "Morning Glory?");
    assert.equal(withoutBrackets("(Untitled)"), "(Untitled)");
});

test("lists read as a sentence", () => {
    assert.equal(list(["A"]), "A");
    assert.equal(list(["A", "B"]), "A and B");
    assert.equal(list(["A", "B", "C"]), "A, B and C");
});

test("an album named with its edition after a dot is that album", () => {
    assert.ok(sameName("The Dark Side of the Moon · 50th Anniversary · Multichannel", "The Dark Side of the Moon"));
    assert.ok(!sameName("The Dark Side of the Moon · 50th Anniversary", "The Wall"));
});
