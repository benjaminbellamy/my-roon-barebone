/*
 * Everything that is looked up when a track starts.
 *
 * The recording is identified first. Then the song, the artists and the album
 * are followed in parallel, and each item is handed over the moment its source
 * answers: what comes first is shown first.
 */

"use strict";

const musicbrainz = require("./musicbrainz");
const wikidata    = require("./wikidata");
const wikipedia   = require("./wikipedia");
const commons     = require("./commons");
const discogs     = require("./discogs");
const genius      = require("./genius");
const setlistfm   = require("./setlistfm");
const acoustid    = require("./acoustid");

// How many artists of a track are followed: a track credited to ten people would ask for ten articles.
const MAX_ARTISTS = 2;
// Passages kept per article, and what the kind of article adds to their score.
const ARTICLES = {
    song:   { limit: 6, weight: 15 },
    album:  { limit: 4, weight: 5 },
    artist: { limit: 4, weight: 0 },
};

/*
 * get:     the web client (see fetch-json.js)
 * track:   { title, artists, album, length }
 * tags:    the tags of the file, {} without a file
 * onItem:  called with each item
 * onError: called with (what was being looked up, error); the other branches go on
 * signal:  aborts everything when the track changes
 * sources: { wikidata, wikipedia, commons, discogs, genius, setlistfm }, false for a source not to ask;
 *          acoustid: the key of that account, or nothing
 * sound:   resolves with { fingerprint, duration } of the file; absent without a file
 *
 * Resolves when everything has answered, with how the track was identified
 * ("ISRC in the file"...) or null when it was not.
 */
async function lookup(get, track, tags, onItem, onError, signal, sources = { wikidata: true, wikipedia: true, commons: true }, sound) {
    // One branch failing (a source down, an entry without article) must not stop the others.
    const branch = (what, work) => work().catch((error) => {
        if (!signal.aborted) onError(what, error);
    });

    // AcoustID failing leaves the names to identify the track.
    const bySound = sources.acoustid && sound
        ? () => branch("sound of the file", async () => {
            const heard = await sound();
            return acoustid.recordingId(get, sources.acoustid, heard.fingerprint, heard.duration, track.album, signal);
        })
        : undefined;
    const found = await musicbrainz.identify(get, track, tags, signal, bySound);
    if (!found) return null;
    const recording = found.recording;

    // What Wikidata, Wikipedia and Commons have about one entry of MusicBrainz.
    const follow = (what, kind, entity) => branch(what, async () => {
        const id = musicbrainz.wikidataId(entity);
        if (!id) return;
        const entry = await wikidata.fetchEntity(get, id, signal);

        const mentions = kind === "song" ? [] : [track.title];
        const title    = wikidata.article(entry);
        await Promise.all([
            branch(what + ", Wikidata", async () => {
                if (sources.wikidata) (await wikidata.facts(get, entry, signal)).forEach(onItem);
            }),
            branch(what + ", Commons", async () => {
                if (sources.commons) (await commons.items(get, wikidata.pictures(entry), signal)).forEach(onItem);
            }),
            branch(what + ", Wikipedia", async () => {
                if (!title || !sources.wikipedia) return;
                const { limit, weight } = ARTICLES[kind];
                (await wikipedia.items(get, title, mentions, limit, weight, signal)).forEach(onItem);
            }),
        ]);
    });

    const works   = musicbrainz.worksOf(recording);
    const artists = musicbrainz.artistsOf(recording).slice(0, MAX_ARTISTS);

    await Promise.all([
        branch("song", async () => {
            const work = works.length ? await musicbrainz.lookupWork(get, works[0].id, signal) : null;
            musicbrainz.facts(recording, work).forEach(onItem);
            if (work) await follow("song", "song", work);
        }),
        ...artists.map((artist) => branch("artist " + artist.name, async () => {
            await follow("artist " + artist.name, "artist", await musicbrainz.lookupArtist(get, artist.id, signal));
        })),
        branch("Genius", async () => {
            if (sources.genius) (await genius.items(get, track, signal)).forEach(onItem);
        }),
        branch("setlist.fm", async () => {
            if (sources.setlistfm && artists.length) (await setlistfm.items(get, artists[0], track.title, signal)).forEach(onItem);
        }),
        branch("album", async () => {
            if (!track.album || !artists.length) return;
            const album = await musicbrainz.findAlbum(get, artists[0].id, track.album, signal);
            if (!album) return;
            await Promise.all([
                follow("album", "album", album),
                branch("album, Discogs", async () => {
                    if (sources.discogs) (await discogs.items(get, album, track.title, signal)).forEach(onItem);
                }),
            ]);
        }),
    ]);
    return found.via;
}

module.exports = { lookup };
