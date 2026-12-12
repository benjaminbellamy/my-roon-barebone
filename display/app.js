/*
 * Roon display: a "now playing" page for one Roon zone, made to be shown
 * fullscreen on a TV.
 */

"use strict";

const RoonApi          = require("node-roon-api");
const RoonApiImage     = require("node-roon-api-image");
const RoonApiSettings  = require("node-roon-api-settings");
const RoonApiStatus    = require("node-roon-api-status");
const RoonApiTransport = require("node-roon-api-transport");

const { songsAround }            = require("./album");
const { readOutput, describeFormat, describeOrigin } = require("./audio-format");
const { createClient }          = require("./fetch-json");
const { lookup }                = require("./lookup");
const { describeDisplay }       = require("./now-playing");
const { Queue }                 = require("./queue");
const { Rotation }              = require("./rotation");
const display_settings          = require("./settings");
const { RoonLog, probe, fingerprint, findFile, originOf } = require("./track-file");
const { Visualiser, channelNames } = require("./visualiser");
const { soundMode, reshapes, setStraight, rearSpeakers, silentSpeakers } = require("./amplifier");
const { createDisplayServer }   = require("./web");
const { version }               = require("./package.json");

// Roon Server names in its log the files it plays (see track-file.js).
const ROON_LOG = "/var/roon/RoonServer/Logs/RoonServer_log.txt";
// A track skipped at once is not looked up; and Roon needs a moment to write its log.
const LOOKUP_DELAY_MS = 1500;
// How many tracks to come are asked from Roon: more than a tile can list.
const QUEUE_ITEMS = 30;

// The sources, as the settings page lists them, and the least time between two requests to each.
const SOURCES = [
    // MusicBrainz refuses more than one request per second.
    { id: "musicbrainz", name: "MusicBrainz",       host: "musicbrainz.org",       interval: 1100 },
    { id: "wikidata",    name: "Wikidata",          host: "www.wikidata.org",      interval: 200 },
    { id: "wikipedia",   name: "Wikipedia",         host: "en.wikipedia.org",      interval: 200 },
    { id: "commons",     name: "Wikimedia Commons", host: "commons.wikimedia.org", interval: 200 },
    // 60 requests a minute for a client with a key, as the answers of Discogs say.
    { id: "discogs",     name: "Discogs",           host: "api.discogs.com",       interval: 1100 },
    { id: "genius",      name: "Genius",            host: "api.genius.com",        interval: 300 },
    // setlist.fm and AcoustID refuse more than a few requests per second.
    { id: "setlistfm",   name: "Setlist.fm",        host: "api.setlist.fm",        interval: 1100 },
    { id: "acoustid",    name: "AcoustID",          host: "api.acoustid.org",      interval: 500 },
];
// How each source with an account takes its key. AcoustID takes it in the address (see acoustid.js).
const KEY_HEADERS = {
    "api.discogs.com": (accounts) => ({ Authorization: "Discogs token=" + accounts.discogs }),
    "api.genius.com":  (accounts) => ({ Authorization: "Bearer " + accounts.genius }),
    "api.setlist.fm":  (accounts) => ({ "x-api-key": accounts.setlistfm }),
};
// The sources that ask for an account: what each would bring, and the page where its key is created.
const ACCOUNTS = [
    { id: "discogs",         name: "Discogs",         brings: "Who plays on the track, studios and sleeve notes", create: "https://www.discogs.com/settings/developers" },
    { id: "genius",          name: "Genius",          brings: "Explanations of the lyrics, samples",             create: "https://genius.com/api-clients" },
    { id: "setlistfm",       name: "Setlist.fm",      brings: "Latest concerts with the song",      create: "https://www.setlist.fm/settings/apps" },
    { id: "acoustid",        name: "AcoustID",        brings: "Identifies a file by its sound",          create: "https://acoustid.org/new-application" },
];
// host: { at, error } for the last request sent to it.
const last_answers = {};

// MusicBrainz and the Wikimedia projects ask each program to name itself and
// to give a way to reach its author.
const get = createClient({
    onResult: (host, error) => { last_answers[host] = { at: new Date().toISOString(), error: error ? error.message : null }; },
    userAgent: "my-roon-barebone-display/" + version + " ( https://github.com/benjaminbellamy/my-roon-barebone )",
    intervals: Object.fromEntries(SOURCES.map((source) => [source.host, source.interval])),
    headers:   (host) => (KEY_HEADERS[host] ? KEY_HEADERS[host](settings.accounts) : {}),
});

// The page is also looked at from other machines of the local network; the
// firewall decides which ones can reach it.
const PORT = 9420;

let core;

// The Roon library keeps the pairing token and the settings in config.json,
// in the working directory. That directory must be writable, or the extension
// registers as a new one at each start.
const roon = new RoonApi({
    extension_id:    "ovh.bellamy.roon-display",
    display_name:    "Roon Display",
    display_version: version,
    publisher:       "Benjamin Bellamy",
    email:           "benjamin@castopod.org",
    website:         "https://github.com/benjaminbellamy/my-roon-barebone",
    log_level:       "none",

    core_paired: function(core_) {
        core = core_;
        core.services.RoonApiTransport.subscribe_zones(publish_zone);
        follow_queue();
        report_status();
    },
    core_unpaired: function() {
        core = undefined;
        // The subscription went with the connection.
        queue_subscription = null;
        publish_zone();
    },
});

let settings = display_settings.complete(roon.load_config("settings"));

function make_layout(values) {
    return {
        // Only what the form of the extension in Roon shows.
        values:    { zone: values.zone, roon_display: values.roon_display },
        layout:    [
            { type: "zone", title: "Zone", setting: "zone" },
            {
                type:     "dropdown",
                title:    "Roon's own display",
                subtitle: "Show Roon's display page in one of the tiles, in the place of all of them, or with only the queue next to it",
                values:   [ { title: "None", value: "off" }, { title: "One tile", value: "on" }, { title: "All tiles", value: "all" }, { title: "With the queue", value: "queue" } ],
                setting:  "roon_display",
            },
        ],
        has_error: false,
    };
}

const svc_settings = new RoonApiSettings(roon, {
    get_settings: function(cb) {
        cb(make_layout(settings));
    },
    save_settings: function(req, isdryrun, new_settings) {
        const layout = make_layout(new_settings.values);
        req.send_complete("Success", { settings: layout });

        if (!isdryrun) {
            // Roon sends back the values of its own form; the other settings are kept.
            settings = Object.assign({}, settings, { zone: layout.values.zone, roon_display: layout.values.roon_display });
            svc_settings.update_settings(make_layout(settings));
            roon.save_config("settings", settings);
            report_status();
            follow_queue();
            publish_zone();
        }
    },
});

const svc_status = new RoonApiStatus(roon);

function report_status() {
    if (settings.zone) svc_status.set_status("Showing " + settings.zone.name, false);
    else               svc_status.set_status("Choose a zone in the settings of this extension", true);
}

const admin = {
    state: function() {
        return {
            // With the keys of the accounts: the settings page shows them on request.
            settings: settings,
            accounts: ACCOUNTS,
            limits:   display_settings.LIMITS,
            sources:  SOURCES.map((source) => ({ id: source.id, name: source.name, status: last_answers[source.host] || null })),
            track:    followed.track ? { title: followed.track.title, artists: followed.track.artists, identified: followed.identified, items: followed.items } : null,
        };
    },
    change: function(changes) {
        settings = display_settings.change(settings, changes);
        roon.save_config("settings", settings);
        // The form of the extension in Roon shows the same values.
        svc_settings.update_settings(make_layout(settings));
        publish_zone();
    },
};

const display = createDisplayServer(function(image_key, callback) {
    if (!core) {
        callback("not connected to Roon");
        return;
    }
    // The cover fills at most a square of 8 cells of 240 pixels on a 4K screen.
    core.services.RoonApiImage.get_image(image_key, { scale: "fit", width: 1920, height: 1920, format: "image/jpeg" }, callback);
}, admin);

// What the page shows about the track, and whether the lookup ended with nothing to show.
function publish_shown() {
    display.publish(Object.assign({ nothing_found: followed.finished && followed.items === 0 }, rotation.shown()), "shown");
}

// The milliseconds left in the track, or null for what has no known length (a radio).
function remaining() {
    const track = playing && playing.track;
    return track && track.length ? (track.length - track.position) * 1000 : null;
}

const rotation = new Rotation(publish_shown, () => settings, remaining);
const roon_log = new RoonLog(ROON_LOG);

// The track being looked up: its names, what stops its lookup, and what came of it.
// album: the songs around the track (see album.js); null when its folder gives none, undefined until that is known.
const following = (key, track) => ({ key: key, track: track, timer: null, abort: null, identified: null, items: 0, finished: false, located: !track, file: null, origin: null, format: null, album: track ? undefined : null });
let followed = following(null, null);

function follow_track(track) {
    const key = track ? [ track.title, track.artists, track.album, track.length ].join("\n") : null;
    if (key === followed.key) return;

    clearTimeout(followed.timer);
    if (followed.abort) followed.abort.abort();
    followed = following(key, track);
    rotation.clear();

    if (!track) return;
    followed.abort = new AbortController();
    const signal = followed.abort.signal;
    followed.timer = setTimeout(() => look_up(track, signal, followed), LOOKUP_DELAY_MS);
}

/*
 * Asks again for the file of the track being followed, when the first search
 * found none. Roon names a file in its log when it starts to play it: a track
 * that was paused when this service started is not named there until then.
 */
function locate_again(outcome) {
    setTimeout(async () => {
        if (followed !== outcome || outcome.file) return;
        try {
            const file = await findFile(outcome.track, roon_log.refresh(), probe);
            if (!file || followed !== outcome) return;
            outcome.origin = originOf(file, roon_log.started);
            outcome.file   = file.path;
            outcome.format = file.sound;
            publish_zone();
        } catch (error) {
            console.error("No file found for \"" + outcome.track.title + "\": " + error.message);
        }
    }, LOOKUP_DELAY_MS);
}

async function look_up(track, signal, outcome) {
    // Without the file the track is still looked up, by its names.
    let tags = {};
    let file = null;
    try {
        file = await findFile(track, roon_log.refresh(), probe);
    } catch (error) {
        console.error("No file found for \"" + track.title + "\": " + error.message);
    }
    outcome.located = true;
    outcome.origin = originOf(file, roon_log.started);
    if (file) {
        tags = file.tags;
        outcome.file   = file.path;
        outcome.format = file.sound;
    }
    // A paused track brings no news from Roon: its origin and its format are shown now.
    if (outcome.origin && !signal.aborted) publish_zone();
    // The songs of the album are listed aside: the lookup does not wait for them.
    (file ? songsAround(file.path, probe) : Promise.resolve(null))
        .catch((error) => {
            console.error("Songs of the album not listed: " + error.message);
            return null;
        })
        .then((album) => {
            if (signal.aborted) return;
            outcome.album = album;
            publish_queue();
        });

    try {
        const via = await lookup(get, track, tags,
            (item) => {
                if (signal.aborted) return;
                outcome.items++;
                rotation.add(item);
            },
            (what, error) => console.error("Lookup of " + what + " failed: " + error.message),
            // A source with an account is asked as soon as its key is here.
            signal, Object.assign({}, settings.accounts, settings.sources),
            file ? async () => ({ fingerprint: await fingerprint(file.path), duration: file.duration }) : undefined);
        outcome.identified = via;
        console.log(via ? "\"" + track.title + "\" identified by " + via : "\"" + track.title + "\" not identified");
    } catch (error) {
        if (!signal.aborted) console.error("Lookup of \"" + track.title + "\" failed: " + error.message);
    }
    if (signal.aborted) return;
    outcome.finished = true;
    publish_shown();
}

const queue = new Queue();
let queue_subscription = null;
let queue_sent = "";

function publish_queue() {
    // Until the folder of the track is known the list stays as it is: Roon's
    // queue, which groups songs into works, would flash by at each track.
    if (followed.album === undefined) return;
    const described = queue.shown(followed.album);
    // Roon tells of changes that do not show in what is listed.
    const text = JSON.stringify(described);
    if (text === queue_sent) return;
    queue_sent = text;
    display.publish(described, "queue");
}

// Asks Roon for the queue of the zone chosen; again when another zone is chosen.
function follow_queue() {
    if (queue_subscription) queue_subscription.unsubscribe();
    queue_subscription = null;
    if (!core || !settings.zone) return;
    queue_subscription = core.services.RoonApiTransport.subscribe_queue(settings.zone, QUEUE_ITEMS, (response, message) => {
        try {
            queue.apply(response, message);
        } catch (error) {
            console.error("Queue not followed: " + error.message);
        }
        publish_queue();
    });
}

// What was sent to the page last.
let playing = null;

// Called at each change of any zone, and once a second while one plays.
// The meters of the page: null when the sound stops.
const visualiser = new Visualiser((frame) => display.publish(frame, "levels"));

// The sound mode of the amplifier, asked while a track is shown; null when it is not known.
const AMPLIFIER_REFRESH_MS = 2000;
let amplifier_mode  = null;
// Whether each wireless rear loudspeaker of the amplifier plays (see amplifier.js); null when not known.
let amplifier_rear  = null;
let amplifier_error = null;
let amplifier_asked = false;
// The track in several channels for which the mode was last looked at: it is
// set once, when the track starts, and a mode chosen by hand afterwards stays.
let straightened = null;

async function ask_amplifier() {
    if (amplifier_asked) return;
    const host = playing && playing.track ? settings.amplifier : "";
    let mode = null, rear = null, failure = null;
    if (host) {
        amplifier_asked = true;
        try {
            mode = await soundMode(host);
            rear = await rearSpeakers(host);
            // Music in several channels is played as recorded, each channel on its loudspeaker.
            const several = playing && playing.state === "playing" && followed.format && followed.format.channels > 2;
            if (several && mode !== null && straightened !== followed.key) {
                straightened = followed.key;
                if (reshapes(mode)) {
                    await setStraight(host);
                    console.log("Amplifier set to Straight for \"" + followed.track.title + "\", in " + followed.format.channels + " channels (it was on " + mode + ")");
                    mode = "Straight";
                }
            }
        } catch (error) {
            failure = error.message;
        }
        amplifier_asked = false;
    }
    // Said once, not every two seconds, while the amplifier does not answer.
    if (failure && failure !== amplifier_error) console.error("The amplifier does not tell its sound mode: " + failure);
    amplifier_error = failure;
    if (mode === amplifier_mode && JSON.stringify(rear) === JSON.stringify(amplifier_rear)) return;
    amplifier_mode = mode;
    amplifier_rear = rear;
    publish_zone();
}
setInterval(ask_amplifier, AMPLIFIER_REFRESH_MS);

function publish_zone() {
    if (!core || !settings.zone) {
        playing = null;
        visualiser.follow(null);
        display.publish(null);
        if (queue.play(null)) publish_queue();
        follow_track(null);
        return;
    }
    const state = describeDisplay(core.services.RoonApiTransport.zone_by_object(settings.zone), settings);
    follow_track(state ? state.track : null);
    // The sound is drawn while it plays, when the file it comes from is known. The
    // meter keeps its tile during a pause: a tile that leaves moves the others.
    const drawn = state && state.state === "playing" && settings.visualisation !== "off" && followed.file;
    visualiser.follow(drawn ? followed.file : null, drawn ? state.track.position : 0, drawn ? followed.format.channels : 2);
    if (state && state.track) {
        const output = readOutput();
        state.format = [ ...describeOrigin(followed.origin), ...describeFormat(followed.format, output) ];
        if (followed.located) {
            state.visual = followed.file ? settings.visualisation : "off";
            // The name of the loudspeaker of each meter.
            if (followed.file) state.meter_channels = channelNames(followed.format.channels);
        } else if (playing && playing.track) {
            // The file of a track that starts is not known yet: the meter of the track before
            // stays, at rest. A tile taken away to be put back a moment later moves the others twice.
            state.visual = playing.visual === "off" ? "off" : settings.visualisation;
            if (playing.meter_channels) state.meter_channels = playing.meter_channels;
        } else {
            state.visual = "off";
        }
        state.sound_mode = amplifier_mode;
        state.rear_speakers = amplifier_rear;
        // The channels of the file; of a streamed track, those sent to the amplifier.
        const channels = followed.format ? followed.format.channels : output && output.channels;
        state.silent_speakers = silentSpeakers(amplifier_mode, channels ? channelNames(channels) : null);
    }
    const starts = state && state.state === "playing" && !(playing && playing.state === "playing");
    if (starts && followed.located && !followed.file) locate_again(followed);
    playing = state;
    display.publish(state);
    if (queue.play(state ? state.track : null)) publish_queue();
}

roon.init_services({
    required_services: [ RoonApiTransport, RoonApiImage ],
    provided_services: [ svc_settings, svc_status ],
});

display.server.listen(PORT);
roon.start_discovery();
