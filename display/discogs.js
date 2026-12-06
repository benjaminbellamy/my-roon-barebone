/*
 * Discogs: what the sleeve of the album says. Who plays on the track, where
 * the album was recorded, and the notes of the release.
 *
 * Asked with the key of the user's account (see fetch-json.js for how it is
 * sent). MusicBrainz gives the address of the album at Discogs: nothing is
 * searched by name.
 */

"use strict";

const { sameName, list } = require("./text");

const API = "https://api.discogs.com/";

// A line must be readable on a TV in one go.
const MAX_CHARS = 340;
const MIN_NOTE_CHARS = 40;
// Credits that are not about playing or singing.
const NOT_PLAYING = /^(arranged|conductor|contractor|leader|engineer|recorded|mixed|mastered|producer|co-producer|executive|written|lyrics|music by|composed|programmed|design|art direction|artwork|photography|management|a&r|liner notes|coordinator|edited|remix|technician|supervised)/i;
// Notes that only describe the object or its rights.
const DULL_NOTE = /published by|publishing|made in|printed in|manufactured|distributed|marketed|barcode|matrix|catalog|℗|©|copyright|licen[sc]ed|enhanced|jewel case|digipak|booklet|sticker|sleeve|packag|website|www\.|pressing|runout|all rights/i;

const SCORE = { track_note: 50, musicians: 45, studios: 40, note: 35 };

// "51256", or null: the album as MusicBrainz gave it, with its links.
function masterOf(album) {
    const link = (album.relations || []).find((relation) => relation.type === "discogs" && /\/master\/\d+/.test(relation.url.resource));
    return link ? link.url.resource.match(/\/master\/(\d+)/)[1] : null;
}

// Discogs numbers the people who share a name: "Mike Smith (3)".
const person = (credit) => (credit.anv || credit.name).replace(/ \(\d+\)$/, "");

// The notes are written with marks of Discogs' own: links are kept as their text. A paragraph with a mark that
// names an entry only by its number cannot be read, and gives null.
function readable(paragraph) {
    const text = paragraph
        .replace(/\[url=[^\]]*\]([^[]*)\[\/url\]/g, "$1")
        .replace(/\[[al]=([^\]]+)\]/g, "$1")
        .replace(/\[\/?[biu]\]/g, "")
        .replace(/\s+/g, " ").trim();
    return /\[[a-z]=?\d+\]/i.test(text) ? null : text;
}

function musicians(entry) {
    const playing = (entry.extraartists || []).filter((credit) => !NOT_PLAYING.test(credit.role));
    if (!playing.length) return null;
    const names = playing.map((credit) => person(credit) + " (" + credit.role.toLowerCase() + ")");
    let kept = names.length;
    const text = () => "On this track: " + names.slice(0, kept).join(", ") +
        (kept < names.length ? ", and " + (names.length - kept) + " more." : ".");
    while (kept > 1 && text().length > MAX_CHARS) kept--;
    return text().length <= MAX_CHARS ? text() : null;
}

/*
 * album: the album as musicbrainz.findAlbum() gave it
 * title: the title of the track being played
 *
 * Resolves with the items, [] when MusicBrainz knows no Discogs entry for the album.
 */
async function items(get, album, title, signal) {
    const master = masterOf(album);
    if (!master) return [];
    const release = await get(API + "releases/" + (await get(API + "masters/" + master, signal)).main_release, signal);

    const found = [];
    const add = (score, text) => found.push({ kind: "text", score: score, text: text, source: "Discogs", link: release.uri });

    const tracks = release.tracklist.filter((entry) => entry.type_ === "track");
    const entry  = tracks.find((track) => sameName(track.title, title));
    const credits = entry && musicians(entry);
    if (credits) add(SCORE.musicians, credits);

    const studios = [...new Set((release.companies || []).filter((company) => company.entity_type_name === "Recorded At").map((company) => company.name))];
    if (studios.length) add(SCORE.studios, "The album was recorded at " + list(studios) + ".");

    for (const paragraph of (release.notes || "").split(/\n\s*\n/)) {
        // Who published what is told after the story, and is not part of it.
        const text = (readable(paragraph) || "").replace(/ Published by .*$/, "");
        if (text.length < MIN_NOTE_CHARS || text.length > MAX_CHARS || DULL_NOTE.test(text)) continue;
        // A note about one track is shown with that track only; one about several tracks is not read.
        const about = text.match(/^Track (\d+) /);
        if (about) {
            if (entry && about[1] === entry.position) add(SCORE.track_note, text.replace(about[0], "This track "));
        } else if (!/\btracks? \d/i.test(text)) {
            add(SCORE.note, text);
        }
    }
    return found;
}

module.exports = { items, masterOf };
