"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");

const { songsAround } = require("../album");

const FOLDER = "/music/The Band/The Album";
const probe = async (file) => ({ duration: 200.4, tags: file.includes("untitled") ? {} : { title: "Song of " + file.slice(FOLDER.length + 1, FOLDER.length + 3) } });

test("the songs of the album are the audio files of the folder, in the order of their names", async () => {
    const list = async () => ["10 - j.flac", "2 - b.flac", "cover.jpg", "1 - a.flac", "booklet.pdf"];
    const album = await songsAround(FOLDER + "/2 - b.flac", probe, list);
    assert.deepEqual(album, {
        played: [{ title: "Song of 1 ", length: 200 }], current: { title: "Song of 2 ", length: 200 }, next: [{ title: "Song of 10", length: 200 }],
    });
});

test("a file without a title is listed under its name", async () => {
    const list = async () => ["01 untitled.dsf", "02 other.dsf"];
    const album = await songsAround(FOLDER + "/02 other.dsf", probe, list);
    assert.equal(album.played[0].title, "01 untitled");
});

test("a file alone, or a folder that is not an album, gives no list", async () => {
    assert.equal(await songsAround(FOLDER + "/1 - a.flac", probe, async () => ["1 - a.flac", "cover.jpg"]), null);
    const many = Array.from({ length: 101 }, (unused, index) => index + ".flac");
    assert.equal(await songsAround(FOLDER + "/1.flac", probe, async () => many), null);
});

test("the files of an album are read once, whatever the number of its songs played", async () => {
    let probes = 0;
    const counting = async (file) => { probes++; return probe(file); };
    const list = async () => ["1 - c.flac", "2 - d.flac", "3 - e.flac"];
    await songsAround("/music/Other/1 - c.flac", counting, list);
    const second = await songsAround("/music/Other/2 - d.flac", counting, list);
    assert.equal(probes, 3);
    assert.equal(second.played.length, 1);
});

test("the files are read a few at a time, and the list keeps the order of the names", async () => {
    const names = Array.from({ length: 10 }, (unused, index) => (index + 1) + ".flac");
    let running = 0, most = 0;
    const slow = async (file) => {
        most = Math.max(most, ++running);
        await new Promise((resolve) => setTimeout(resolve, 5));
        running--;
        return { duration: 100, tags: { title: file.slice(file.lastIndexOf("/") + 1) } };
    };
    const album = await songsAround("/music/Other/1.flac", slow, async () => names);
    assert.equal(most, 4);
    assert.deepEqual([album.current, ...album.next].map((song) => song.title), names);
});
