"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");

const { sections, sentences, passages, stories } = require("../stories");
const { fixture } = require("./helpers");

const ARTICLE = [
    "Example is a song by Someone. It was released in 1970 as a single.",
    "",
    "== Background ==",
    "The song was written in ten minutes after the singer was arrested for stealing a boat, an episode he later called a mistake. He never played it on stage again.",
    "",
    "=== Sessions ===",
    "The band recorded it in a disused swimming pool because the studio had burned down the week before.",
    "",
    "== Commercial performance ==",
    "The single peaked at number three on the Billboard chart and was certified platinum after selling two million copies worldwide.",
    "",
    "== Track listing ==",
    "A long enough sentence that would otherwise be kept as a passage of this article, in a list section.",
    "",
    "=== Vinyl ===",
    "Another long enough sentence under a section that is itself under a list section of the article.",
    "",
    "== The other version ==",
    "A band from another town recorded the song again in 1980 and changed all the words of the second verse.",
].join("\n");

test("list and reference sections are skipped, with what is under them", () => {
    assert.deepEqual(sections(ARTICLE).map((section) => section.heading), ["", "Background", "Sessions", "Commercial performance", "The other version"]);
});

test("a section gives its score to the sections under it, an unknown one gets a middle score", () => {
    const scores = Object.fromEntries(sections(ARTICLE).map((section) => [section.heading, section.score]));
    assert.equal(scores.Sessions, scores.Background);
    assert.ok(scores.Background > scores["The other version"]);
    assert.ok(scores["The other version"] > scores["Commercial performance"]);
});

test("sentences are split at their end, not at an abbreviation or an initial", () => {
    assert.deepEqual(sentences("Produced by Mr. Jones and J. Smith in the U.S. market. It sold well! \"Why?\" Nobody knows."), [
        "Produced by Mr. Jones and J. Smith in the U.S. market.", "It sold well!", "\"Why?\"", "Nobody knows.",
    ]);
});

test("passages fit the screen: sentences are grouped, a sentence too long is dropped", () => {
    const long = "A".repeat(200) + ".";
    const tooLong = "B".repeat(400) + ".";
    const found = passages([long, long, tooLong, "Short one here, long enough to be kept as a passage of its own, yes."].join(" "));
    assert.equal(found.length, 3);
    for (const passage of found) assert.ok(passage.length <= 340);
    assert.ok(!found.some((passage) => passage.includes("BBB")));
});

test("the story with telling words comes first, the chart report is not kept", () => {
    const found = stories(ARTICLE, [], 10);
    assert.match(found[0].text, /arrested for stealing a boat/);
    assert.equal(found[0].section, "Background");
    assert.ok(found.some((story) => /swimming pool/.test(story.text)));
    assert.ok(!found.some((story) => /peaked at number three/.test(story.text)));
    assert.ok(!found.some((story) => /list section/.test(story.text)));
});

test("in the article of an artist, a passage that names the track comes first", () => {
    const article = "== Career ==\nThe first album was recorded in Paris during a long winter with a small band.\n\nThe second album opens with Example Song, which the band recorded in one afternoon.";
    const found = stories(article, ["Example Song"], 10);
    assert.match(found[0].text, /Example Song/);
    assert.ok(found[0].score > found[1].score);
});

test("only the asked number of passages is kept, best first", () => {
    const found = stories(ARTICLE, [], 2);
    assert.equal(found.length, 2);
    assert.ok(found[0].score >= found[1].score);
});

test("a real article gives passages, none from its charts or track listings", () => {
    const text = fixture("wp-song").query.pages[0].extract;
    const found = stories(text, [], 6);
    assert.equal(found.length, 6);
    const kept = new Set(found.map((story) => story.section));
    for (const heading of ["Track listings", "Charts", "Certifications", "Release history", "References"]) assert.ok(!kept.has(heading), heading);
    assert.ok(found.some((story) => /Mad Men|Ghostface Killah|Phil Griffin/.test(story.text)));
});
