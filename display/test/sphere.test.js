"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");

const { globe, spring } = require("../public/sphere");

test("the globe is a closed sphere of triangles: every corner on it, every edge between two triangles", () => {
    const { corners, edges, triangles } = globe(3);
    assert.equal(corners.length, 92);
    assert.equal(edges.length, 270);
    assert.equal(triangles.length, 180);
    for (const corner of corners) assert.ok(Math.abs(Math.hypot(...corner) - 1) < 1e-9);
    const sides = new Map();
    for (const [a, b, c] of triangles) {
        for (const [from, to] of [[a, b], [b, c], [c, a]]) {
            const key = Math.min(from, to) + " " + Math.max(from, to);
            sides.set(key, (sides.get(key) || 0) + 1);
        }
    }
    assert.equal(sides.size, edges.length);
    for (const count of sides.values()) assert.equal(count, 2);
});

test("a value followed on a spring gets there without jumping, however long the pictures are apart", () => {
    // Many short steps and a few long ones end at the same place.
    let fine = [0, 0], coarse = [0, 0];
    for (let step = 0; step < 100; step++) fine = spring(fine[0], fine[1], 1, 0.002);
    for (let step = 0; step < 2; step++) coarse = spring(coarse[0], coarse[1], 1, 0.1);
    assert.ok(Math.abs(fine[0] - coarse[0]) < 1e-9);
    assert.ok(fine[0] > 0.9 && fine[0] <= 1);
    // A very long step lands on the value, not beyond.
    assert.ok(Math.abs(spring(0, 0, 1, 5)[0] - 1) < 1e-6);
});
