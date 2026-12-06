/*
 * MusicBrainz: which recording is this track, and what it links to.
 *
 * MusicBrainz is the hub. Once the recording is known, the song, the artists
 * and the album are reached by identifier, and each of them gives its Wikidata
 * identifier.
 */

"use strict";

const { plain, withoutBrackets, sameName, list } = require("./text");

const API = "https://musicbrainz.org/ws/2/";
const LENGTH_TOLERANCE_MS = 3000;
const RECORDING_INC = "artist-credits+work-rels+place-rels";

// A quote or a backslash would end the phrase in the search syntax.
const phrase = (text) => '"' + text.replace(/["\\]/g, " ") + '"';

const closeInLength = (recording, track) =>
    !track.length || (recording.length && Math.abs(recording.length - track.length * 1000) <= LENGTH_TOLERANCE_MS);

function lookup(get, kind, id, inc, signal) {
    return get(API + kind + "/" + encodeURIComponent(id) + "?inc=" + inc + "&fmt=json", signal);
}

// A lookup that finds nothing is an answer, not a failure.
async function orNull(promise) {
    try {
        return await promise;
    } catch (error) {
        if (error.status === 404 || error.status === 400) return null;
        throw error;
    }
}

async function searchByName(get, track, signal) {
    const artists = track.artists.split(" / ").map(plain);
    let query     = "recording:" + phrase(withoutBrackets(track.title)) + " AND artist:" + phrase(track.artists.split(" / ")[0]);
    // A song played on stage for decades has hundreds of recordings, and the search gives the first 25 only.
    if (track.length) query += " AND dur:[" + (track.length * 1000 - LENGTH_TOLERANCE_MS) + " TO " + (track.length * 1000 + LENGTH_TOLERANCE_MS) + "]";
    const found   = await get(API + "recording?query=" + encodeURIComponent(query) + "&limit=25&fmt=json", signal);

    const matches = found.recordings.filter((recording) =>
        sameName(recording.title, track.title) &&
        recording["artist-credit"].some((credit) => artists.includes(plain(credit.name))) &&
        closeInLength(recording, track));

    // Several recordings of one song by one artist with one length are usual
    // (remasters, compilations); the one released on this album is preferred.
    const onAlbum = matches.find((recording) =>
        (recording.releases || []).some((release) => sameName(release.title, track.album)));
    return onAlbum || matches[0] || null;
}

/*
 * track: { title, artists, album, length } as Roon gives them.
 * tags:  the tags of the file, or {} when there is no file.
 *
 * bySound: resolves with the identifier of the recording that has the sound of
 *          the file, or null; absent when the sound cannot be asked about.
 *
 * From sure to unsure: the identifier in the file, the ISRC in the file, the
 * sound of the file, then the names. Resolves with { recording, via } or with null: nothing is better
 * than a wrong recording.
 */
async function identify(get, track, tags, signal, bySound) {
    if (tags.musicbrainz_trackid) {
        const recording = await orNull(lookup(get, "recording", tags.musicbrainz_trackid, RECORDING_INC, signal));
        if (recording) return { recording: recording, via: "identifier in the file" };
    }
    if (tags.isrc) {
        const found = await orNull(lookup(get, "isrc", tags.isrc, "artist-credits", signal));
        if (found && found.recordings.length) {
            const best = found.recordings.find((recording) => closeInLength(recording, track)) || found.recordings[0];
            return { recording: await lookup(get, "recording", best.id, RECORDING_INC, signal), via: "ISRC in the file" };
        }
    }
    const heard = bySound ? await bySound() : null;
    if (heard) {
        const recording = await orNull(lookup(get, "recording", heard, RECORDING_INC, signal));
        if (recording) return { recording: recording, via: "sound of the file" };
    }
    if (track.title && track.artists) {
        const found = await searchByName(get, track, signal);
        if (found) return { recording: await lookup(get, "recording", found.id, RECORDING_INC, signal), via: "name and length" };
    }
    return null;
}

// The songs this recording is a performance of.
function worksOf(recording) {
    return recording.relations.filter((relation) => relation.type === "performance" && relation.work).map((relation) => relation.work);
}

function artistsOf(recording) {
    return recording["artist-credit"].map((credit) => credit.artist);
}

const lookupWork   = (get, id, signal) => lookup(get, "work", id, "artist-rels+work-rels+url-rels", signal);
const lookupArtist = (get, id, signal) => lookup(get, "artist", id, "url-rels", signal);

/*
 * The album, by its name among the releases of this artist. An album and a
 * single often share a name: the album is preferred.
 */
async function findAlbum(get, artistId, albumTitle, signal) {
    const query = "releasegroup:" + phrase(withoutBrackets(albumTitle)) + " AND arid:" + artistId;
    const found = await get(API + "release-group?query=" + encodeURIComponent(query) + "&limit=10&fmt=json", signal);
    const same  = found["release-groups"].filter((group) => sameName(group.title, albumTitle));
    const album = same.find((group) => group["primary-type"] === "Album") || same[0];
    return album ? lookup(get, "release-group", album.id, "url-rels", signal) : null;
}

// "Q15897", or null when the entry has no link to Wikidata.
function wikidataId(entity) {
    const link = (entity.relations || []).find((relation) => relation.type === "wikidata");
    return link ? link.url.resource.split("/").pop() : null;
}

const year = (relation) => (relation.begin ? relation.begin.slice(0, 4) : null);

/*
 * What MusicBrainz itself says about the recording that is worth a line.
 * work is the song as lookupWork() gave it, or null.
 */
function facts(recording, work) {
    const items = [];
    const add = (score, text) => items.push({
        kind: "text", score: score, text: text, source: "MusicBrainz",
        link: "https://musicbrainz.org/recording/" + recording.id,
    });
    const performers = artistsOf(recording).map((artist) => artist.id);
    const performance = recording.relations.find((relation) => relation.type === "performance");
    const attributes  = performance ? performance.attributes : [];

    if (work) {
        const writers = work.relations
            .filter((relation) => ["composer", "lyricist", "writer"].includes(relation.type) && relation.artist)
            .map((relation) => relation.artist);
        const names   = [...new Set(writers.map((writer) => writer.name))];
        const byOther = writers.length > 0 && !writers.some((writer) => performers.includes(writer.id));
        if (attributes.includes("cover") && names.length) add(55, "This is a cover. The song was written by " + list(names) + ".");
        else if (byOther)                                 add(40, "The performers did not write this song: it is by " + list(names) + ".");
    }

    for (const relation of recording.relations) {
        if (relation.type === "recorded at" && relation.place) {
            add(45, (attributes.includes("live") ? "Recorded live at " : "Recorded at ") + relation.place.name +
                (year(relation) ? " in " + year(relation) : "") + ".");
        }
    }
    return items;
}

module.exports = { identify, worksOf, artistsOf, lookupWork, lookupArtist, findAlbum, wikidataId, facts };
