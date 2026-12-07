/*
 * Where each tile goes.
 *
 * The tiles share a grid of 4 by 2 big squares. Each tile takes a rectangle of
 * whole squares, each square belongs to exactly one tile, and no square stays
 * empty. Every way of doing so is tried and the one that suits the contents
 * best is kept: there are few enough.
 *
 * Used by the page and, for its tests, by Node.js.
 */

"use strict";

(function() {

const COLUMNS = 4;
const ROWS    = 2;

// A text longer than this wants more than one square.
const LONG_TEXT = 160;
// A picture wider or taller than this, compared with a square, wants two squares in a row or in a column.
const WIDE = 1.25;
const TALL = 0.8;
// From these widths on, compared with the height, a picture wants three squares in a row, then four.
const PANORAMA_3 = 2.5;
const PANORAMA_4 = 3.5;
// How many lines of a list a square holds (see #queue in display.css).
const ROWS_PER_SQUARE = 9;
// From this many lines on, a list may take two squares.
const VERY_LONG_LIST = 2 * ROWS_PER_SQUARE;
// What a tile gains by staying where it is: a tile that is being read does not move for a small gain elsewhere.
const STAYS = 3;

/*
 * How well each shape suits a tile, as { "<columns>x<rows>": score }. A shape
 * that is not listed is never given to the tile.
 *
 * tile: { id, kind, ... }
 *   kind "cover":   always square; large when there is room, small when the others need it
 *   kind "title":   the names of the track
 *   kind "text":    { length } in characters
 *   kind "picture": { aspect }, its width divided by its height
 *   kind "list":    { rows }, the number of lines of the list; { tall } when it takes a whole column
 *   kind "frame":   another page, made for a wide screen; { whole } when it takes all the room there is
 *   kind "visual":  the meters of the sound; { wide } when they are many dials, { square } when they are a globe
 */
function shapes(tile) {
    switch (tile.kind) {
    case "cover":
        // Small as soon as there is something to tell: the room goes to the contents.
        return { "1x1": 8, "2x2": 2 };
    case "title":
        return { "2x1": 8, "1x1": 7, "3x1": 6, "1x2": 5, "2x2": 5, "4x1": 4, "3x2": 2 };
    case "text":
        return tile.length > LONG_TEXT
            ? { "2x1": 8, "2x2": 8, "3x1": 7, "3x2": 7, "1x2": 7, "4x1": 6, "1x1": 3 }
            : { "1x1": 7, "2x1": 7, "1x2": 5, "3x1": 5, "2x2": 5, "4x1": 4, "3x2": 4 };
    case "picture":
        // The rectangle has the shape of the picture: two squares in a row for a landscape, three or four for a
        // panorama, two in a column for a portrait. A single square is the last resort, when nothing else fits.
        if (tile.aspect >= PANORAMA_4) return { "4x1": 10, "3x1": 7, "2x1": 5, "1x1": 1 };
        if (tile.aspect >= PANORAMA_3) return { "3x1": 10, "2x1": 7, "4x1": 5, "1x1": 1 };
        if (tile.aspect > WIDE)        return { "2x1": 10, "1x1": 1 };
        if (tile.aspect < TALL)        return { "1x2": 10, "1x1": 1 };
        return { "2x2": 8, "1x1": 6 };
    case "list":
        // One square: of a list too long for it, the songs nearest to the one played are shown. A column of
        // two squares is worth its room only for a very long list, and even then only when nothing else wants it.
        if (tile.tall) return { "1x2": 1 };
        return tile.rows > VERY_LONG_LIST ? { "1x2": 7, "1x1": 6 } : { "1x1": 8 };
    case "visual":
        // Many dials need two squares in a row: they get them before the other tiles get more than one.
        if (tile.wide) return { "2x1": 14, "3x1": 6, "1x1": 2 };
        // A globe is round: a square, large when nothing else wants the room.
        if (tile.square) return { "1x1": 8, "2x2": 6 };
        // Meters are wide rather than tall.
        return { "2x1": 8, "1x1": 6, "3x1": 5, "4x1": 4 };
    case "frame":
        if (tile.whole) return { "4x2": 1, "3x2": 1 };
        return { "2x1": 8, "2x2": 7, "1x1": 3 };
    default:
        throw new Error("Unknown kind of tile: " + tile.kind);
    }
}

const same = (a, b) => a && b && a.column === b.column && a.row === b.row && a.columns === b.columns && a.rows === b.rows;

/*
 * tiles:    the tiles to place, the most important first
 * previous: the placement in force, { id: { column, row, columns, rows } }, or {} when there is none
 *
 * Returns { id: { column, row, columns, rows } }, columns and rows counted
 * from 0. When the tiles cannot fill the grid together, the least important
 * ones are left out, and are absent from what is returned.
 */
function place(tiles, previous = {}) {
    for (let count = tiles.length; count > 0; count--) {
        const placed = best(tiles.slice(0, count), previous);
        if (placed) return placed;
    }
    return {};
}

function best(tiles, previous) {
    const suits = tiles.map(shapes);
    const taken = Array(COLUMNS * ROWS).fill(false);
    const current = {};
    let found = null;

    function fits(column, row, columns, rows) {
        if (column + columns > COLUMNS || row + rows > ROWS) return false;
        for (let r = row; r < row + rows; r++) {
            for (let c = column; c < column + columns; c++) if (taken[r * COLUMNS + c]) return false;
        }
        return true;
    }

    function mark(column, row, columns, rows, value) {
        for (let r = row; r < row + rows; r++) {
            for (let c = column; c < column + columns; c++) taken[r * COLUMNS + c] = value;
        }
    }

    function fill(score, left) {
        const free = taken.indexOf(false);
        if (free === -1) {
            // Every square is taken: the placement counts only when every tile is placed.
            if (left === 0 && (!found || score > found.score)) found = { score, placed: Object.assign({}, current) };
            return;
        }
        const column = free % COLUMNS, row = Math.floor(free / COLUMNS);
        tiles.forEach((tile, index) => {
            if (current[tile.id]) return;
            // The cover is always in the top left corner, where the eye looks for it.
            if (tile.kind === "cover" && free !== 0) return;
            for (const [shape, suit] of Object.entries(suits[index])) {
                const [columns, rows] = shape.split("x").map(Number);
                if (!fits(column, row, columns, rows)) continue;
                const rectangle = { column, row, columns, rows };
                mark(column, row, columns, rows, true);
                current[tile.id] = rectangle;
                fill(score + suit + (same(rectangle, previous[tile.id]) ? STAYS : 0), left - 1);
                delete current[tile.id];
                mark(column, row, columns, rows, false);
            }
        });
    }

    fill(0, tiles.length);
    return found && found.placed;
}

const exported = { place, same, COLUMNS, ROWS, ROWS_PER_SQUARE };
if (typeof module !== "undefined") module.exports = exported;
else window.Layout = exported;

})();
