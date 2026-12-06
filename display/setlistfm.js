/*
 * setlist.fm: the concerts where the song was played, and what was noted
 * about it on those nights.
 *
 * Only the latest concerts of the artist are read: one request per artist,
 * whatever the number of concerts.
 */

"use strict";

const { sameName } = require("./text");

const API = "https://api.setlist.fm/rest/1.0/";
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const MAX_NOTES = 2;
// A note shorter than this ("acoustic") says too little alone.
const MIN_NOTE_CHARS = 12;
const SCORE = { note: 50, played: 40 };

// The concerts of the last artist asked: the tracks of an album follow each other, and ask for the same ones.
let kept = { artist: null, concerts: null };

// "18-06-2011" is 18 June 2011.
function day(eventDate) {
    const [date, month, year] = eventDate.split("-").map(Number);
    return date + " " + MONTHS[month - 1] + " " + year;
}

const place = (concert) => concert.venue.name + ", " + concert.venue.city.name + ", " + concert.venue.city.country.name;

/*
 * artist: { id, name } as MusicBrainz gives them; setlist.fm uses the same identifiers
 * title:  the title of the track
 */
async function items(get, artist, title, signal) {
    if (kept.artist !== artist.id) {
        kept = { artist: artist.id, concerts: get(API + "artist/" + artist.id + "/setlists?p=1", signal).then((answer) => answer.setlist, (error) => {
            // An artist setlist.fm has no concert of is an answer, not a failure.
            if (error.status === 404) return [];
            throw error;
        }) };
        // A failure is not kept: the next track asks again.
        kept.concerts.catch(() => { kept = { artist: null, concerts: null }; });
    }
    const concerts = await kept.concerts;

    // Each concert where the song was played, with the song as it was noted that night. A song played from a tape does not count.
    const played = [];
    for (const concert of concerts) {
        const song = concert.sets.set.flatMap((set) => set.song).find((sung) => !sung.tape && sameName(sung.name, title));
        if (song) played.push({ concert, song });
    }
    if (!played.length) return [];

    const made = [];
    const add = (score, text, concert) => made.push({ kind: "text", score: score, text: text, source: "setlist.fm", link: concert.url });

    const latest = played[0].concert;
    add(SCORE.played, "Of the last " + concerts.length + " concerts of " + artist.name + ", " + played.length + " had this song. The latest was on " +
        day(latest.eventDate) + " at " + place(latest) + ".", latest);

    const noted = new Set();
    for (const { concert, song } of played) {
        if (!song.info || song.info.length < MIN_NOTE_CHARS || noted.has(song.info) || noted.size >= MAX_NOTES) continue;
        noted.add(song.info);
        add(SCORE.note, "On " + day(concert.eventDate) + " at " + place(concert) + ", about this song: " + song.info + ".", concert);
    }
    return made;
}

module.exports = { items };
