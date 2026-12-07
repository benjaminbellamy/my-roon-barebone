"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");

const { place, COLUMNS, ROWS } = require("../public/layout");

const COVER   = { id: "cover", kind: "cover" };
const TITLE   = { id: "title", kind: "title" };
const ROON    = { id: "roon", kind: "frame" };
const SHORT   = { id: "story", kind: "text", length: 90 };
const LONG    = { id: "story", kind: "text", length: 320 };
const WIDE    = { id: "picture", kind: "picture", aspect: 1.5 };
const TALL    = { id: "picture", kind: "picture", aspect: 0.7 };
const SQUARE  = { id: "picture", kind: "picture", aspect: 1 };
const QUEUE   = { id: "queue", kind: "list", rows: 12 };
const ENDLESS = { id: "queue", kind: "list", rows: 40 };
const FEW     = { id: "queue", kind: "list", rows: 4 };

// How many tiles hold each square of the grid.
function coverage(placed) {
    const squares = Array(COLUMNS * ROWS).fill(0);
    for (const { column, row, columns, rows } of Object.values(placed)) {
        assert.ok(column >= 0 && row >= 0 && column + columns <= COLUMNS && row + rows <= ROWS, "a tile leaves the grid");
        for (let r = row; r < row + rows; r++) {
            for (let c = column; c < column + columns; c++) squares[r * COLUMNS + c]++;
        }
    }
    return squares;
}

// Every set of tiles the page can ask for: cover and title, then any of the others.
function everySet() {
    const sets = [];
    for (const roon of [[], [ROON]]) {
        for (const story of [[], [SHORT], [LONG]]) {
            for (const picture of [[], [WIDE], [TALL], [SQUARE]]) {
                for (const queue of [[], [QUEUE], [FEW], [ENDLESS]]) sets.push([COVER, TITLE, ...roon, ...story, ...picture, ...queue]);
            }
        }
    }
    return sets;
}

test("whatever is shown, no tile is on another and no square is empty", () => {
    for (const tiles of everySet()) {
        const placed = place(tiles);
        assert.deepEqual(coverage(placed), Array(COLUMNS * ROWS).fill(1), tiles.map((tile) => tile.id + (tile.length || tile.aspect || "")).join(" "));
    }
});

test("whatever is shown, every tile has a place", () => {
    for (const tiles of everySet()) {
        assert.deepEqual(Object.keys(place(tiles)).sort(), tiles.map((tile) => tile.id).sort());
    }
});

test("the cover is always square, in the top left corner", () => {
    for (const tiles of everySet()) {
        const cover = place(tiles).cover;
        assert.equal(cover.columns, cover.rows);
        assert.deepEqual([cover.column, cover.row], [0, 0]);
    }
});

test("alone with the names, the cover takes half the screen", () => {
    assert.deepEqual(place([COVER, TITLE]), {
        cover: { column: 0, row: 0, columns: 2, rows: 2 },
        title: { column: 2, row: 0, columns: 2, rows: 2 },
    });
});

test("the cover shrinks when a long text and a wide picture need the room", () => {
    const placed = place([COVER, TITLE, LONG, WIDE]);
    assert.equal(placed.cover.columns, 1);
    assert.ok(placed.story.columns * placed.story.rows >= 2);
    assert.deepEqual([placed.picture.columns, placed.picture.rows], [2, 1]);
});

test("a panorama gets three squares in a row, or four", () => {
    const three = place([COVER, TITLE, { id: "picture", kind: "picture", aspect: 3 }]).picture;
    assert.deepEqual([three.columns, three.rows], [3, 1]);
    const four = place([COVER, TITLE, LONG, { id: "picture", kind: "picture", aspect: 4 }]).picture;
    assert.deepEqual([four.columns, four.rows], [4, 1]);
});

test("a landscape or a portrait keeps its shape whatever else is shown", () => {
    for (const others of [[], [SHORT], [LONG], [ROON], [ROON, SHORT], [ROON, LONG], [QUEUE], [LONG, QUEUE], [ROON, LONG, QUEUE]]) {
        const wide = place([COVER, TITLE, ...others, WIDE]).picture;
        assert.deepEqual([wide.columns, wide.rows], [2, 1]);
        const tall = place([COVER, TITLE, ...others, TALL]).picture;
        assert.deepEqual([tall.columns, tall.rows], [1, 2]);
    }
});

test("a tall picture gets a column, a wide one a row", () => {
    const tall = place([COVER, TITLE, TALL]).picture;
    assert.deepEqual([tall.columns, tall.rows], [1, 2]);
    const wide = place([COVER, TITLE, WIDE]).picture;
    assert.deepEqual([wide.columns, wide.rows], [2, 1]);
});

test("when a picture arrives, the cover stays where it is", () => {
    const before = place([COVER, TITLE, SHORT]);
    const after  = place([COVER, TITLE, SHORT, SQUARE], before);
    assert.deepEqual(after.cover, before.cover);
});

test("between two placements that suit the contents as well, the one in force is kept", () => {
    // The names and a short text can swap their places at no cost.
    const first   = place([COVER, TITLE, ROON]);
    const swapped = { cover: first.cover, title: first.roon, roon: first.title };
    assert.deepEqual(place([COVER, TITLE, ROON], swapped), swapped);
    assert.deepEqual(place([COVER, TITLE, ROON], first), first);
});

test("tiles that cannot fill the grid together leave out the least important", () => {
    // Eight pictures fill the grid, a square each: a ninth has no room.
    const pictures = ["a", "b", "c", "d", "e", "f", "g", "h", "i"].map((id) => ({ id: id, kind: "picture", aspect: 1 }));
    const placed = place(pictures);
    assert.deepEqual(Object.keys(placed).sort(), ["a", "b", "c", "d", "e", "f", "g", "h"]);
    assert.deepEqual(coverage(placed), Array(COLUMNS * ROWS).fill(1));
});

test("the cover comes back to the top left corner, even from a placement where it was elsewhere", () => {
    const elsewhere = {
        roon:  { column: 0, row: 0, columns: 2, rows: 1 },
        title: { column: 0, row: 1, columns: 2, rows: 1 },
        cover: { column: 2, row: 0, columns: 2, rows: 2 },
    };
    const cover = place([COVER, TITLE, ROON], elsewhere).cover;
    assert.deepEqual([cover.column, cover.row], [0, 0]);
});

test("the list of songs takes one square, whatever else is shown, unless it is very long", () => {
    for (const tiles of everySet()) {
        const queue = tiles.find((tile) => tile.id === "queue");
        if (!queue || queue === ENDLESS) continue;
        const placed = place(tiles).queue;
        assert.deepEqual([placed.columns, placed.rows], [1, 1]);
    }
    // A very long list may take a column of two squares, and nothing wider.
    for (const tiles of everySet().filter((set) => set.includes(ENDLESS))) assert.equal(place(tiles).queue.columns, 1);
});

test("the dials of a sound in many channels get two squares in a row, whatever the other tiles", () => {
    const DIALS = { id: "visual", kind: "visual", wide: true };
    for (const tiles of everySet()) {
        const placed = place([...tiles, DIALS]);
        if (!placed.visual) continue;
        assert.deepEqual([placed.visual.columns, placed.visual.rows], [2, 1], JSON.stringify(tiles.map((tile) => tile.id + ":" + tile.kind)));
    }
});

test("a globe gets a square, whatever the other tiles", () => {
    const GLOBE = { id: "visual", kind: "visual", square: true };
    for (const tiles of everySet()) {
        const placed = place([...tiles, GLOBE]);
        if (placed.visual) assert.equal(placed.visual.columns, placed.visual.rows);
    }
    assert.ok(place([COVER, TITLE, GLOBE]).visual);
});

test("the meters of the sound get a place of whole squares like any tile, wide when there is room", () => {
    const VISUAL = { id: "visual", kind: "visual" };
    const alone = place([COVER, TITLE, VISUAL]);
    assert.ok(alone.visual.columns >= 2 && alone.visual.rows === 1);
    for (const tiles of everySet()) {
        const placed = place([...tiles, VISUAL]);
        const squares = Object.values(placed).reduce((sum, tile) => sum + tile.columns * tile.rows, 0);
        assert.equal(squares, COLUMNS * ROWS);
    }
});

test("Roon's page alone takes the whole grid", () => {
    assert.deepEqual(place([{ id: "roon", kind: "frame", whole: true }]), { roon: { column: 0, row: 0, columns: COLUMNS, rows: ROWS } });
});

test("Roon's page with only the queue leaves it the last column", () => {
    assert.deepEqual(place([{ id: "roon", kind: "frame", whole: true }, { id: "queue", kind: "list", tall: true }]), {
        roon:  { column: 0, row: 0, columns: COLUMNS - 1, rows: ROWS },
        queue: { column: COLUMNS - 1, row: 0, columns: 1, rows: ROWS },
    });
});
