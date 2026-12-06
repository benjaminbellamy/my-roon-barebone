/*
 * AcoustID: which recording a file is, by its sound. For the files that carry
 * no identifier and whose names MusicBrainz does not find, as often with
 * classical music.
 */

"use strict";

const { plain } = require("./text");

const API = "https://api.acoustid.org/v2/lookup";
// Under this, the sound only resembles the recording.
const MIN_SCORE = 0.9;

/*
 * key:         the key of the account; AcoustID takes it in the address
 * fingerprint: as Chromaprint computes it (see track-file.js)
 * duration:    of the file, in seconds
 * album:       as Roon names it; among the recordings with that sound, the one of that album is preferred
 *
 * Resolves with the identifier of the recording at MusicBrainz, or null.
 */
async function recordingId(get, key, fingerprint, duration, album, signal) {
    const answer = await get(API + "?client=" + encodeURIComponent(key) + "&meta=recordings+releasegroups&duration=" + Math.round(duration) +
        "&fingerprint=" + fingerprint, signal);
    const result = answer.results.find((found) => found.score >= MIN_SCORE && found.recordings && found.recordings.length);
    if (!result) return null;
    // "J.S.Bach: Solo & Double Violin Concertos" is the album "Solo & Double Violin Concertos".
    const onAlbum = result.recordings.find((recording) =>
        (recording.releasegroups || []).some((group) => group.title && (" " + plain(album || "") + " ").includes(" " + plain(group.title) + " ")));
    return (onAlbum || result.recordings[0]).id;
}

module.exports = { recordingId };
