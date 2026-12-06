"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");

const wikidata = require("../wikidata");
const { fixture, fakeGet, recordedRoutes } = require("./helpers");

const artist = () => fixture("wd-artist").entities.Q15897;
const song   = () => fixture("wd-song").entities.Q2472285;

test("an entity is asked with its statements, its name and its article", async () => {
    const get = fakeGet(recordedRoutes());
    const entity = await wikidata.fetchEntity(get, "Q15897");
    assert.equal(entity.id, "Q15897");
    assert.match(get.asked[0], /ids=Q15897&props=claims\|labels\|sitelinks&languages=en&sitefilter=enwiki/);
    assert.equal(wikidata.article(entity), "Amy Winehouse");
});

test("facts are sentences, the unexpected ones scored above the plain ones", async () => {
    const items = await wikidata.facts(fakeGet(recordedRoutes()), artist());
    const byText = Object.fromEntries(items.map((item) => [item.text, item.score]));

    assert.ok("The birth name of Amy Winehouse is Amy Jade Winehouse." in byText);
    assert.ok("Amy Winehouse married Blake Fielder-Civil." in byText);
    assert.ok("Cause of death of Amy Winehouse: alcohol intoxication." in byText);
    const born = items.find((item) => /was born in/.test(item.text));
    const died = items.find((item) => /^Cause of death/.test(item.text));
    assert.ok(died.score > born.score);
    for (const item of items) {
        assert.equal(item.kind, "text");
        assert.equal(item.source, "Wikidata");
        assert.equal(item.link, "https://www.wikidata.org/wiki/Q15897");
    }
});

test("the occupations of every musician are not told", async () => {
    const items = await wikidata.facts(fakeGet(recordedRoutes()), artist());
    assert.equal(items.find((item) => /has also worked as/.test(item.text)), undefined);
});

test("an occupation outside music is told", async () => {
    const entity = artist();
    entity.claims.P106[0].mainsnak.datavalue.value.id = "Q999";
    const routes = [["props=labels&", { entities: { Q999: { labels: { en: { value: "beekeeper" } } } } }]];
    const items = await wikidata.facts(fakeGet(routes), entity);
    assert.deepEqual(items.map((item) => item.text).filter((text) => /worked/.test(text)), ["Amy Winehouse has also worked as beekeeper."]);
});

test("a long list is cut to its first names", async () => {
    const items = await wikidata.facts(fakeGet(recordedRoutes()), artist());
    const conditions = items.find((item) => /lived with/.test(item.text));
    assert.equal(conditions.text.split(/, | and /).length, 4);
});

test("a value whose name is unknown, or that only repeats the subject, is left out", async () => {
    const entity = artist();
    entity.claims = { P1477: entity.claims.P1477, P26: entity.claims.P26 };
    entity.claims.P1477[0].mainsnak.datavalue.value.text = "Amy Winehouse";
    // No name comes back for the spouse.
    assert.deepEqual(await wikidata.facts(fakeGet([["props=labels&", { entities: {} }]]), entity), []);
});

test("deprecated statements are ignored and preferred ones win", async () => {
    const entity = artist();
    const first  = entity.claims.P1477[0];
    const second = JSON.parse(JSON.stringify(first));
    second.mainsnak.datavalue.value.text = "Wrong Name";
    second.rank = "deprecated";
    const third = JSON.parse(JSON.stringify(first));
    third.mainsnak.datavalue.value.text = "Preferred Name";
    third.rank = "preferred";
    entity.claims = { P1477: [first, second, third] };
    const items = await wikidata.facts(fakeGet([]), entity);
    assert.deepEqual(items.map((item) => item.text), ["The birth name of Amy Winehouse is Preferred Name."]);
});

test("dates are written in words, to the precision known", async () => {
    const entity = song();
    entity.claims = { P1191: [{ rank: "normal", mainsnak: { snaktype: "value", datavalue: { type: "time", value: { time: "+2006-10-27T00:00:00Z", precision: 11 } } } }] };
    assert.deepEqual((await wikidata.facts(fakeGet([]), entity)).map((item) => item.text), ["You Know I'm No Good was first performed on 27 October 2006."]);
    entity.claims.P1191[0].mainsnak.datavalue.value = { time: "+2006-00-00T00:00:00Z", precision: 9 };
    assert.deepEqual((await wikidata.facts(fakeGet([]), entity)).map((item) => item.text), ["You Know I'm No Good was first performed on 2006."]);
});

test("the pictures of an entity are named, with a caption", () => {
    assert.deepEqual(wikidata.pictures(artist()).map((picture) => [picture.file, picture.caption]).slice(-1), [["Amy Winehouse sig.svg", "Signature of Amy Winehouse"]]);
    assert.equal(wikidata.pictures(artist())[0].caption, "Amy Winehouse");
    assert.deepEqual(wikidata.pictures(song()), []);
});

test("an entity without English article has none", () => {
    const entity = song();
    entity.sitelinks = {};
    assert.equal(wikidata.article(entity), null);
});
