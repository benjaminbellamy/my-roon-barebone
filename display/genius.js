/*
 * Genius: what its readers explain about the lines of a song, and the songs
 * it borrows from.
 *
 * Genius has no identifier that MusicBrainz knows: the song is searched by
 * name, and kept only when its title and its artist are those of the track.
 */

"use strict";

const { plain, withoutBrackets, sameName } = require("./text");

const API = "https://api.genius.com/";

// A line must be readable on a TV in one go.
const MAX_CHARS = 340;
const MIN_CHARS = 60;
const MAX_ANNOTATIONS = 4;
// What the song takes from another one, and how it is told.
const BORROWS = { samples: "samples", interpolates: "borrows from", cover_of: "is a cover of" };

const SCORE = { borrows: 55, annotation: 35, description: 30 };
// Readers vote for the explanations they find good: up to this much is added to the score.
const VOTES_MAX_BONUS = 20;
const VOTES_PER_POINT = 5;

// Genius writes non-breaking spaces inside names.
const spaced = (text) => text.replace(/ /g, " ").replace(/\s+/g, " ").trim();

/*
 * track: { title, artists } as Roon gives them
 *
 * Resolves with the items, [] when Genius does not have this song.
 */
async function items(get, track, signal) {
    const artists = track.artists.split(" / ").map(plain);
    const query   = withoutBrackets(track.title) + " " + track.artists.split(" / ")[0];
    const found   = await get(API + "search?q=" + encodeURIComponent(query), signal);
    const hit     = found.response.hits.find((candidate) => candidate.type === "song" &&
        sameName(candidate.result.title, track.title) && artists.includes(plain(candidate.result.primary_artist.name)));
    if (!hit) return [];

    const [about, explained] = await Promise.all([
        get(API + "songs/" + hit.result.id + "?text_format=plain", signal),
        get(API + "referents?song_id=" + hit.result.id + "&text_format=plain&per_page=20", signal),
    ]);
    const song = about.response.song;

    const made = [];
    const add = (score, text) => made.push({ kind: "text", score: score, text: text, source: "Genius", link: song.url });

    for (const relationship of song.song_relationships || []) {
        const verb = BORROWS[relationship.relationship_type];
        // Another version by the same artist is not a borrowing.
        const others = relationship.songs.filter((other) => plain(other.primary_artist.name) !== plain(song.primary_artist.name));
        for (const other of verb ? others : []) {
            add(SCORE.borrows, "This song " + verb + " “" + spaced(other.title) + "” by " + spaced(other.primary_artist.name) + ".");
        }
    }

    const annotations = [];
    for (const referent of explained.response.referents) {
        const annotation = referent.annotations[0];
        // Only what the editors of Genius accepted, or the artist confirmed.
        if (!annotation || !(annotation.state === "accepted" || annotation.verified)) continue;
        const text = "“" + spaced(referent.fragment.replace(/\n/g, " / ")) + "” " + spaced(annotation.body.plain);
        if (text.length > MAX_CHARS) continue;
        annotations.push({ votes: annotation.votes_total, text: text });
    }
    annotations.sort((a, b) => b.votes - a.votes);
    for (const annotation of annotations.slice(0, MAX_ANNOTATIONS)) {
        add(SCORE.annotation + Math.min(VOTES_MAX_BONUS, Math.floor(Math.max(0, annotation.votes) / VOTES_PER_POINT)), annotation.text);
    }

    for (const paragraph of ((song.description && song.description.plain) || "").split(/\n\s*\n/).map(spaced)) {
        if (paragraph.length >= MIN_CHARS && paragraph.length <= MAX_CHARS) add(SCORE.description, paragraph);
    }
    return made;
}

module.exports = { items };
