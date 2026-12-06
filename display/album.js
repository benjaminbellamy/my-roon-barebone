/*
 * The songs of the album being played, from the folder of the file.
 *
 * Roon's queue gives a work in several parts ("Instrumentals", 51 minutes) as
 * one item. The files of an album are side by side in a folder, one song each,
 * in the order of their names: that folder is the list of songs.
 */

"use strict";

const fs   = require("node:fs/promises");
const path = require("node:path");

const AUDIO = /\.(flac|dsf|dff|wav|aiff?|m4a|mp3|ogg|opus|ape|wv)$/i;
// A folder with more files than this is not an album.
const MAX_SONGS = 100;

const PROBES_AT_ONCE = 4;
// The songs of the folder listed last: every track of an album asks for the same list.
let listed = { key: null, songs: [] };

/*
 * file:      the path of the file being played
 * probeFile: resolves with { duration, tags } for a path (see track-file.js)
 * list:      resolves with the names in a folder
 *
 * Resolves with { played, current, next }, the songs of the folder before the
 * file, the file itself and the songs after it, each as { title, length }; or
 * with null when the folder does not look like an album.
 */
async function songsAround(file, probeFile, list = fs.readdir) {
    const folder = path.dirname(file);
    const names  = (await list(folder)).filter((name) => AUDIO.test(name))
        .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
    const current = names.indexOf(path.basename(file));
    if (current === -1 || names.length < 2 || names.length > MAX_SONGS) return null;

    const key = folder + "\n" + names.join("\n");
    if (key !== listed.key) {
        const songs = [];
        // A few at a time: one after the other the list comes seconds after the
        // track, and a hundred programs started at once would disturb the player.
        for (let first = 0; first < names.length; first += PROBES_AT_ONCE) {
            const probed = await Promise.all(names.slice(first, first + PROBES_AT_ONCE).map((name) => probeFile(path.join(folder, name))));
            // A file without a title tag is listed under its name.
            probed.forEach((file, index) => songs.push({ title: file.tags.title || names[first + index].replace(AUDIO, ""), length: Math.round(file.duration) }));
        }
        listed = { key: key, songs: songs };
    }
    const songs = listed.songs;
    return { played: songs.slice(0, current), current: songs[current], next: songs.slice(current + 1) };
}

module.exports = { songsAround };
