"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");

const commons = require("../commons");
const { fakeGet, recordedRoutes } = require("./helpers");

const WANTED = [
    { file: "Amy Winehouse f5048439.jpg", score: 50, caption: "Amy Winehouse" },
    { file: "Amy Winehouse sig.svg", score: 45, caption: "Signature of Amy Winehouse" },
    { file: "This file does not exist 12345.jpg", score: 50, caption: "Nothing" },
];

test("pictures come with their address, size, author and licence", async () => {
    const get = fakeGet(recordedRoutes());
    const items = await commons.items(get, WANTED);
    assert.equal(get.asked.length, 1);

    const photo = items.find((item) => item.caption === "Amy Winehouse");
    assert.equal(photo.kind, "picture");
    assert.equal(photo.score, 50);
    assert.match(photo.url, /^https:\/\/[a-z.]+wikimedia\.org\/.*Amy_Winehouse_f5048439\.jpg/);
    assert.ok(photo.width > 0 && photo.height > 0);
    assert.equal(photo.author, "Rama");
    assert.equal(photo.licence, "CC BY-SA 2.0 fr");
    assert.match(photo.link, /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);

    const signature = items.find((item) => item.caption === "Signature of Amy Winehouse");
    assert.equal(signature.licence, "Public domain");
});

test("a file Commons does not have is left out", async () => {
    const items = await commons.items(fakeGet(recordedRoutes()), WANTED);
    assert.equal(items.length, 2);
});

test("nothing is asked when there is no picture", async () => {
    const get = fakeGet([]);
    assert.deepEqual(await commons.items(get, []), []);
    assert.deepEqual(get.asked, []);
});

test("the author is given without its markup", () => {
    assert.equal(commons.withoutMarkup('<a href="//commons.wikimedia.org/wiki/User:Rama" title="User:Rama">Rama</a>'), "Rama");
    assert.equal(commons.withoutMarkup("Smith &amp; Jones\n<br>Studio"), "Smith & Jones Studio");
});
