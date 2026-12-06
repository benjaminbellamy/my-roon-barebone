"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");

const { palette, contrast, toHsl, toRgb } = require("../public/palette");

const rgb = (hexColour) => [1, 3, 5].map((start) => parseInt(hexColour.slice(start, start + 2), 16));
const hueOf = (hexColour) => toHsl(rgb(hexColour))[0] * 360;
const fill = (colour, count) => Array.from({ length: count }, () => colour);

// A pseudo-random cover, the same at each run.
function noise(seed, count) {
    let state = seed;
    const next = () => (state = (state * 1103515245 + 12345) % 2147483648) % 256;
    return Array.from({ length: count }, () => [next(), next(), next()]);
}

test("colour conversions go there and back", () => {
    for (const colour of [[255, 0, 0], [12, 200, 90], [30, 30, 30], [250, 250, 250], [0, 0, 255]]) {
        const back = toRgb(toHsl(colour));
        for (let channel = 0; channel < 3; channel++) assert.ok(Math.abs(back[channel] - colour[channel]) <= 1, colour.join());
    }
});

test("contrast is 21 between black and white, 1 between a colour and itself", () => {
    assert.equal(Math.round(contrast([0, 0, 0], [255, 255, 255])), 21);
    assert.equal(contrast([10, 120, 200], [10, 120, 200]), 1);
});

test("the page takes the hue most present in the cover, and stays dark", () => {
    const colours = palette([...fill([200, 30, 30], 700), ...fill([30, 60, 200], 200), ...fill([255, 255, 255], 124)]);
    const hue = hueOf(colours.background);
    assert.ok(hue < 15 || hue > 345, "background hue " + hue);
    assert.ok(toHsl(rgb(colours.background))[2] < 0.15);
    assert.ok(toHsl(rgb(colours.tile))[2] > toHsl(rgb(colours.background))[2]);
});

test("a black and white cover gives a neutral page", () => {
    const colours = palette([...fill([20, 20, 20], 500), ...fill([230, 230, 230], 500), ...fill([128, 128, 128], 24)]);
    for (const name of ["background", "tile", "text", "dim"]) assert.equal(toHsl(rgb(colours[name]))[1], 0, name);
});

test("text and dim text are readable on the background, whatever the cover", () => {
    const covers = [
        fill([255, 255, 255], 1024), fill([0, 0, 0], 1024), fill([255, 240, 0], 1024), fill([10, 10, 80], 1024),
        [...fill([250, 250, 250], 900), ...fill([255, 0, 0], 124)],
        noise(1, 1024), noise(2, 1024), noise(3, 1024), noise(4, 1024),
    ];
    for (const cover of covers) {
        const colours = palette(cover);
        for (const name of ["text", "dim"]) {
            assert.ok(contrast(rgb(colours[name]), rgb(colours.background)) >= 4.5, name + " on " + colours.background);
        }
        assert.ok(contrast(rgb(colours.text), rgb(colours.tile)) >= 4.5);
    }
});

test("the same cover gives the same colours", () => {
    assert.deepEqual(palette(noise(7, 1024)), palette(noise(7, 1024)));
});
