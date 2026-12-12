"use strict";

const element = (id) => document.getElementById(id);

function clock(seconds) {
    const minutes = Math.floor(seconds / 60);
    return minutes + ":" + String(Math.floor(seconds % 60)).padStart(2, "0");
}

// Roon serves its own display page on the same machine as this one.
const ROON_DISPLAY_URL = "http://" + location.hostname + ":9330/display/";

// The side, in pixels, of the small copy of the cover whose colours are read.
const SAMPLE = 32;
// The colours of the cover that the globe of light is drawn in (see palette.js).
let coverLights = ["#f2f2f2", "#bdbdbd", "#8f8f8f"];

// Gives the page the colours of the cover, once it is loaded.
element("cover").addEventListener("load", () => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SAMPLE;
    const context = canvas.getContext("2d");
    context.drawImage(element("cover"), 0, 0, SAMPLE, SAMPLE);
    const data = context.getImageData(0, 0, SAMPLE, SAMPLE).data;
    const pixels = [];
    for (let index = 0; index < data.length; index += 4) pixels.push([data[index], data[index + 1], data[index + 2]]);

    const colours = Palette.palette(pixels);
    const style = document.documentElement.style;
    style.setProperty("--background", colours.background);
    style.setProperty("--tile", colours.tile);
    style.setProperty("--text", colours.text);
    style.setProperty("--text-dim", colours.dim);
    coverLights = colours.lights;
});

/*
 * What the page has to show. Each message of the server changes it, and
 * request() then brings the screen to it, one transition at a time.
 */
const wanted = {
    track:        false,  // something is playing
    roon:         false,  // the settings ask for Roon's own page in a tile
    roonAlone:    false,  // and in the place of all the other tiles
    roonQueue:    false,  // or with only the queue next to it
    nothingFound: false,  // the lookup of the track ended with nothing to show
    text:         null,   // the text item to show
    picture:      null,   // the picture item to show, once its file is loaded
    aspect:       1,      // the width of that picture divided by its height
    queue:        null,   // { played, current, next } when there are tracks around the one played
    visual:       false,  // the sound of the track can be drawn
    visualWide:   false,  // as a dial for each of more than two channels
    visualSquare: false,  // as a globe
};
// The meter to draw: one of the VISUALISATIONS of settings.js. One takes the place of the other without a move.
let meter = "off";
// The name of the loudspeaker of each channel that is measured.
let meterNames = [];

const TILES = ["cover", "title", "story", "picture", "queue", "visual", "roon"];
const CELLS_PER_SQUARE = 4;
// The time of a fade, and of a move; display.css takes them from here.
const FADE_MS = 700;
const MOVE_MS = 1600;
document.documentElement.style.setProperty("--fade", FADE_MS + "ms");
document.documentElement.style.setProperty("--move", MOVE_MS + "ms");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// The tiles to place for that content, the most important first.
function tilesFor(content) {
    if (!content.track) return [];
    if (content.roonAlone) return [{ id: "roon", kind: "frame", whole: true }];
    if (content.roonQueue) {
        const frame = { id: "roon", kind: "frame", whole: true };
        return content.queue ? [frame, { id: "queue", kind: "list", tall: true }] : [frame];
    }
    const tiles = [{ id: "cover", kind: "cover" }, { id: "title", kind: "title" }];
    // With nothing to tell about the track, Roon's own page has something to show.
    if (content.roon || content.nothingFound) tiles.push({ id: "roon", kind: "frame" });
    if (content.text)    tiles.push({ id: "story", kind: "text", length: content.text.text.length });
    if (content.picture) tiles.push({ id: "picture", kind: "picture", aspect: content.aspect });
    if (content.queue)   tiles.push({ id: "queue", kind: "list", rows: content.queue.played.length + 1 + content.queue.next.length });
    if (content.visual) tiles.push({ id: "visual", kind: "visual", wide: content.visualWide, square: content.visualSquare });
    return tiles;
}

// What a tile shows at that place, as a text that changes when the tile has to be filled again.
function contentOf(id, content, place) {
    if (id === "story")   return content.text ? content.text.text : "";
    if (id === "picture") return content.picture ? content.picture.url : "";
    // The list is cut to the height of its tile.
    if (id === "queue")   return JSON.stringify([content.queue, place.rows]);
    return "";
}

// place: where the tile is going, for what depends on its size.
function fill(id, content, place) {
    if (id === "story") {
        element("story").textContent        = content.text ? content.text.text : "";
        element("story-source").textContent = content.text ? content.text.source : "";
    } else if (id === "picture") {
        const picture = content.picture;
        if (picture) element("picture").src = picture.url;
        else         element("picture").removeAttribute("src");
        element("picture-credit").textContent = picture ? [ picture.caption, picture.author, picture.licence ].filter(Boolean).join(" · ") : "";
    } else if (id === "queue") {
        fillQueue(content.queue, place);
    }
}

function row(track, current) {
    const line = document.createElement("li");
    if (current) line.className = "current";
    const title = document.createElement("span");
    title.textContent = track.title;
    const length = document.createElement("span");
    length.textContent = track.length ? clock(track.length) : "";
    line.append(title, length);
    return line;
}

// The lines that fit the tile, around the track being played: of a long album, the nearest songs are listed.
function fillQueue(queue, place) {
    const list = element("queue");
    list.replaceChildren();
    if (!queue) return;
    const rows = [ ...queue.played.map((track) => row(track)), row(queue.current, true), ...queue.next.map((track) => row(track)) ];
    const fits  = Layout.ROWS_PER_SQUARE * place.rows + (place.rows - 1) * 3;
    const first = Math.max(0, Math.min(queue.played.length - Math.floor(fits / 3), rows.length - fits));
    list.append(...rows.slice(first, first + fits));
}

// The place of each tile on screen, as layout.js gives it.
let places = {};
// What each tile on screen shows (see contentOf).
let filled = {};

const sameSize = (a, b) => a.columns === b.columns && a.rows === b.rows;

// The title is written whole: smaller, down to half its size, as long as the names are higher than their tile.
const SMALLEST_TITLE = 0.5;
const TITLE_STEP     = 0.05;
function fitTitle() {
    const tile  = element("tile-title");
    const names = tile.querySelector(".names");
    // Measured from the top: what spills above a box is not counted in its height.
    names.style.justifyContent = "flex-start";
    let fit = 1;
    tile.style.setProperty("--fit", fit);
    while (names.scrollHeight > names.clientHeight && fit > SMALLEST_TITLE) {
        fit -= TITLE_STEP;
        tile.style.setProperty("--fit", fit);
    }
    names.style.justifyContent = "";
}

// The font of the page comes after its first text, and is wider than the one it replaces.
document.fonts.addEventListener("loadingdone", fitTitle);
document.fonts.addEventListener("loadingdone", () => {
    fittedBar = "";
    fitBar();
});

function put(tile, place) {
    const cells = (count) => "calc(var(--cell) * " + count * CELLS_PER_SQUARE + ")";
    Object.assign(tile.style, { left: cells(place.column), top: cells(place.row), width: cells(place.columns), height: cells(place.rows) });
    tile.classList.toggle("narrow", place.columns === 1);
    tile.classList.toggle("tall", place.rows === 2);
    tile.classList.toggle("large", place.columns >= 2 && place.rows === 2);
}

/*
 * Brings the screen to that content, in three movements: what leaves, changes
 * its content or changes its size fades out; what only changes its place
 * slides to it; what is new or was faded fades in. A tile is never resized
 * while it is visible: its text would be laid out again at each step.
 */
async function transition(content) {
    const next = Layout.place(tilesFor(content), places);
    const shownAt = (id) => contentOf(id, content, next[id]);

    const fading = TILES.filter((id) => places[id] && (!next[id] || !sameSize(places[id], next[id]) || shownAt(id) !== filled[id]));
    for (const id of fading) element("tile-" + id).classList.add("fading");
    if (fading.length) await sleep(FADE_MS);

    // The frame is emptied when it is not shown, so that Roon's page does not keep running unseen.
    const frame = element("roon");
    if (next.roon && !frame.hasAttribute("src")) frame.src = ROON_DISPLAY_URL;
    if (!next.roon) frame.removeAttribute("src");

    let moving = false;
    for (const id of TILES) {
        const tile = element("tile-" + id);
        if (!next[id]) {
            tile.classList.add("absent");
            continue;
        }
        if (shownAt(id) !== filled[id]) {
            fill(id, content, next[id]);
            filled[id] = shownAt(id);
        }
        const slides = places[id] && !fading.includes(id) && !Layout.same(places[id], next[id]);
        const before = slides ? tile.getBoundingClientRect() : null;
        put(tile, next[id]);
        if (slides) {
            // The tile is already at its new place; it is drawn at the old one, then let go.
            const after = tile.getBoundingClientRect();
            tile.style.transition = "none";
            tile.style.transform  = "translate(" + (before.left - after.left) + "px, " + (before.top - after.top) + "px)";
            tile.getBoundingClientRect();
            tile.style.transition = "";
            tile.style.transform  = "";
            moving = true;
        }
        tile.classList.remove("absent");
        // Measured once the tile is laid out: an absent one has no height.
        if (id === "title") fitTitle();
    }
    for (const id of TILES) element("tile-" + id).classList.remove("fading");
    places = next;
    await sleep(moving ? MOVE_MS : FADE_MS);
}

// Whether bringing the screen to that content puts a tile in, takes one away or moves one.
function moves(content) {
    const next = Layout.place(tilesFor(content), places);
    return TILES.some((id) => Boolean(places[id]) !== Boolean(next[id]) || (places[id] && !Layout.same(places[id], next[id])));
}

let busy = false;
let shownKey = "";
// The least time between two transitions, from the settings.
let calmMs = 30000;
// What is known of a new track comes in pieces in its first seconds: the tiles are placed in one
// transition when its first story or picture is here, and after this time when none has come.
const SETTLE_MOST_MS = 15000;
let settling = null;

// A new track: the screen stays as it is until settled().
function settle() {
    clearTimeout(settling);
    settling = setTimeout(() => { settling = null; }, SETTLE_MOST_MS);
    requestIn(SETTLE_MOST_MS);
}

// What is told first about the new track is here: the tiles take their places now.
function settled() {
    if (!settling) return;
    clearTimeout(settling);
    settling = null;
    requestIn(0);
}
// No transition starts before this moment.
let calmUntil = 0;
let waiting = null;

/*
 * Starts a transition when the screen is not what is wanted, and when the
 * screen has been still long enough; what is asked before that is done then.
 */
function request() {
    if (busy) return;
    const key = JSON.stringify(wanted);
    if (key === shownKey) return;
    clearTimeout(waiting);
    const early = calmUntil - Date.now();
    // A tile filled again where it is moves nothing: only what moves tiles waits.
    const moving = moves(JSON.parse(key));
    if (early > 0 && moving) {
        waiting = setTimeout(request, early);
        return;
    }
    busy = true;
    transition(JSON.parse(key)).finally(() => {
        shownKey = key;
        busy = false;
        if (sooner !== null)  calmUntil = sooner;
        else if (moving)      calmUntil = Date.now() + calmMs;
        sooner = null;
        request();
    });
}

// The moment asked by requestIn() during a transition.
let sooner = null;

// The next transition is awaited that long, whatever the last one was: for what must not wait the calm time.
function requestIn(ms) {
    calmUntil = Date.now() + ms;
    if (busy) sooner = calmUntil;
    request();
}

function badge(drawing, label) {
    const span = document.createElement("span");
    span.className = "badge";
    if (drawing) span.append(drawing);
    if (label)   span.append(label);
    return span;
}

let shownFormat = "";

// format: [ { icon, label, channels } ] as audio-format.js gives it.
// The bottom row is never cut: it is written smaller, down to this, as long as it is wider than the screen.
const SMALLEST_BAR = 0.6;
const BAR_STEP     = 0.02;
let fittedBar = "";

function fitBar() {
    const bar = element("bar");
    // What sets the width of the row: its texts and how many drawings it has; of the position, which changes
    // every second, only how many figures it has.
    const key = [ element("position").textContent.length, bar.querySelectorAll("svg").length,
        ...["length", "format", "sound-mode", "volume"].map((id) => element(id).textContent) ].join("|");
    if (key === fittedBar) return;
    fittedBar = key;
    let fit = 1;
    bar.style.setProperty("--bar-fit", fit);
    while (bar.scrollWidth > bar.clientWidth && fit > SMALLEST_BAR) {
        fit -= BAR_STEP;
        bar.style.setProperty("--bar-fit", fit);
    }
}

function showFormat(format) {
    const key = JSON.stringify(format);
    if (key === shownFormat) return;
    shownFormat = key;
    element("format").replaceChildren(...format.map((part) =>
        badge(part.icon === "speakers" ? Icons.speakers(part.channels) : Icons.icon(part.icon), part.label)));
}

// With nothing playing the name of the display is always on screen, and changes place: a picture that stays marks a screen.
const IDLE_STAY_MS = 30000;
const IDLE_FADE_MS = 2000;
document.documentElement.style.setProperty("--idle-fade", IDLE_FADE_MS + "ms");
let idleTimer = null;

function idle(on) {
    if (on === (idleTimer !== null)) return;
    const name = element("idle");
    clearTimeout(idleTimer);
    idleTimer = null;
    name.classList.remove("shown");
    if (!on) return;
    const appear = () => {
        name.style.left = Math.random() * (innerWidth - name.offsetWidth) + "px";
        name.style.top  = Math.random() * (innerHeight - name.offsetHeight) + "px";
        name.classList.add("shown");
        idleTimer = setTimeout(() => {
            name.classList.remove("shown");
            idleTimer = setTimeout(appear, IDLE_FADE_MS);
        }, IDLE_FADE_MS + IDLE_STAY_MS);
    };
    appear();
}

// What was written to the page last, for what changes less often than once a second.
let shownNames  = "";
let shownImage  = null;
let shownVolume = "";
let shownState  = "";
let shownMode   = "";
let shownRear   = "";

// Music that stays paused or stopped leaves the screen to the name of the display, after a while.
let resting    = false;
let restTimer  = null;
// What the timer counts: "paused" or "stopped".
let restFor    = null;
let lastGiven  = null;
// The last state with a track: it stays on screen for a while after the music stops.
let lastPlayed = null;

// Called once a second while a track plays: only the position is written each time.
function show(given) {
    lastGiven = given;
    const stopped = !(given && given.track);
    if (!stopped) lastPlayed = given;
    const state = stopped && lastPlayed ? Object.assign({}, lastPlayed, { state: "stopped" }) : given;
    const still = state && state.track && (state.state === "paused" || state.state === "stopped") ? state.state : null;
    const wakes = resting && !still;
    if (still !== restFor) {
        clearTimeout(restTimer);
        restTimer = null;
        restFor   = still;
        // A pause that ends in a stop stays at rest.
        if (!still) resting = false;
        else if (!resting) {
            restTimer = setTimeout(() => {
                resting = true;
                show(lastGiven);
            }, (still === "paused" ? state.saver_minutes : state.stop_minutes) * 60000);
        }
    }
    const track = state && !resting && state.track;
    document.body.classList.toggle("hidden", !track);
    idle(!track);
    const roon   = Boolean(track && state.roon_display);
    const alone  = Boolean(track && state.roon_alone);
    const queued = Boolean(track && state.roon_queue);
    meter = (track && state.visual) || "off";
    meterNames = (state && state.meter_channels) || [];
    if (state) calmMs = state.calm_seconds * 1000;
    if (given) document.documentElement.style.setProperty("--lit", 1 - given.dim / 100);
    // The screen that leaves, and what was just asked on the settings page, do not wait.
    const appears = !wanted.track && Boolean(track);
    const now     = !appears && (wanted.track !== Boolean(track) || wanted.roon !== roon || wanted.roonAlone !== alone || wanted.roonQueue !== queued);
    wanted.track  = Boolean(track);
    wanted.roon   = roon;
    wanted.roonAlone = alone;
    wanted.roonQueue = queued;
    wanted.visual = meter !== "off";
    wanted.visualWide = meter === "needles" && meterNames.length > 2;
    wanted.visualSquare = meter === "sphere";
    // The screen that appears waits for what is known of the track, as at each new track;
    // after a long pause all of it is known already.
    if (appears && !wakes)  settle();
    else if (now || wakes)  requestIn(0);
    else          request();
    if (!track) return;

    if (state.state !== shownState) {
        shownState = state.state;
        element("state").replaceChildren(Icons.icon(state.state));
    }

    const names = JSON.stringify([track.title, track.artists, track.album, track.length]);
    if (names !== shownNames) {
        // Another track: what was told about the one before goes at once, and the rest follows in one transition.
        for (const id of ["story", "picture"]) element("tile-" + id).classList.add("fading");
        settle();
        shownNames = names;
        element("title").textContent   = track.title;
        element("artists").textContent = track.artists;
        element("album").textContent   = track.album;
        fitTitle();
        element("length").textContent  = track.length ? clock(track.length) : "";
    }

    if (track.image_key !== shownImage) {
        shownImage = track.image_key;
        if (track.image_key) element("cover").src = "/image/" + track.image_key;
        else                 element("cover").removeAttribute("src");
    }

    element("position").textContent = clock(track.position);
    element("elapsed").style.width  = track.length ? (100 * track.position / track.length) + "%" : "0";

    showFormat(state.format || []);
    if ((state.sound_mode || "") !== shownMode) {
        shownMode = state.sound_mode || "";
        element("sound-mode").replaceChildren(...(shownMode ? [badge(Icons.icon("mode"), shownMode)] : []));
    }

    const rear   = state.rear_speakers || null;
    const silent = state.silent_speakers || { centre: false, rear: false };
    if (JSON.stringify([rear, silent]) !== shownRear) {
        shownRear = JSON.stringify([rear, silent]);
        element("rear").replaceChildren(...(rear ? [Icons.rear(rear.left, rear.right, silent)] : []));
    }

    const volume = state.volume;
    if (JSON.stringify(volume) !== shownVolume) {
        shownVolume = JSON.stringify(volume);
        element("volume").classList.toggle("hidden", !volume);
        if (volume) {
            element("volume").classList.toggle("muted", volume.muted);
            element("volume-icon").replaceChildren(Icons.icon(volume.muted ? "muted" : "volume"));
            element("volume-label").textContent = volume.muted ? "" : volume.value;
            element("volume-level").style.width = (100 * (volume.value - volume.min) / (volume.max - volume.min)) + "%";
        }
    }
    fitBar();
}

// What the server decided to show about the track: a text, a picture, both or none.
function showAbout(shown) {
    wanted.nothingFound = Boolean(shown.nothing_found);
    wanted.text = shown.text;

    const picture = shown.picture;
    if (!picture) {
        wanted.picture = null;
    } else if (!wanted.picture || wanted.picture.url !== picture.url) {
        // The tile gets its place once the shape of the picture is known. A picture that does not load is not shown.
        const loading = new Image();
        loading.onload = () => {
            wanted.picture = picture;
            wanted.aspect  = loading.naturalWidth / loading.naturalHeight;
            settled();
            request();
        };
        // Without its picture the track is placed all the same.
        loading.onerror = settled;
        loading.src = picture.url;
        request();
        return;
    }
    if (shown.text || shown.nothing_found) settled();
    request();
}

// The tracks around the one being played; a track alone needs no list.
function showQueue(queue) {
    wanted.queue = queue.current && (queue.played.length || queue.next.length) ? queue : null;
    request();
}

// The browser opens the stream again by itself when the server restarts.
// The meters move at the pace of the screen, towards what the last frame of sound says: a bar rises
// almost at once and comes down slowly, as on a real meter, and a needle is heavy.
const BAR_RISE_MS     = 25;
const BAR_FALL_PER_S  = 1.1;
const NEEDLE_MS       = 90;
// How long the lamp of a dial stays lit after its needle went past PEAK_MARK, or after a sound cut at the loudest possible.
const PEAK_HOLD_MS    = 600;
// How long a lamp takes to light up and to go out: it does not blink.
const PEAK_RISE_MS    = 40;
const PEAK_FADE_MS    = 150;
// What the meters show now, each value from 0 to 1; the last frame of sound; when each lamp goes out, and how lit it is, from 0 to 1.
let meters    = [];
let sound     = null;
let peakUntil = [];
let lamps     = [];
// How long the meters are still drawn after the sound stops, to come to rest; when sound was last here; the spectrum of silence.
const REST_MS    = 2000;
let soundAt      = 0;
const REST_BANDS = new Array(24).fill(0);
let animating = false;
let drawnAt   = 0;

// A VU meter with a needle. Its scale is in decibels around the loudness of a
// loud record, here 12 decibels under the loudest possible; the needle moves
// with the voltage, as on a real one, so the marks get wider to the right.
const FLOOR_DB    = -60;
const ZERO_VU_DB  = -12;
const DIAL_MARKS  = [-20, -10, -7, -5, -3, -2, -1, 0, 1, 2, 3];
const DIAL_NAMED  = [-20, -10, -7, -5, -3, 0, 3];
// The scale and the writing are a brown between orange and grey, so that the black needle stands out on them.
const DIAL_INK    = "#6f4b2c";
const DIAL_NEEDLE = "#0a0a0a";
const DIAL_RED    = "#c8281e";
const DIAL_FACE   = "#ebe6cf";
// The scale takes two thirds of the width of a dial, and bends by a quarter of its height, whatever
// the shape of the dial. All lengths are in heights of the dial.
const SCALE_TOP   = 0.37;
const SCALE_BEND  = 0.25;
const SCALE_REACH = 0.33;

// For a dial of that size: the radius of the circle the scale is an arc of, how far down its
// centre is, where the needle turns, and half of the angle of the arc.
function dialOf(wide, tall) {
    const reach  = SCALE_REACH * wide / tall;
    const radius = (reach * reach + SCALE_BEND * SCALE_BEND) / (2 * SCALE_BEND);
    return { radius: radius, foot: SCALE_TOP + radius, half: Math.asin(reach / radius) };
}
// The needle turns on the centre of the scale, under the dial. Of the round cap on it, only the top is
// seen: this much, in heights of the dial.
const CAP_SEEN = 0.05;
const TOP_VOLTS   = Math.pow(10, 3 / 20);

// Where the needle is, from 0 at rest to 1 at +3, for a loudness as visualiser.js gives it.
const needleOf = (power) => Math.min(1.04, Math.pow(10, (FLOOR_DB * (1 - power) - ZERO_VU_DB) / 20) / TOP_VOLTS);
const needleOfMark = (decibels) => Math.pow(10, decibels / 20) / TOP_VOLTS;
// The lamp of a dial lights when its needle goes past this mark of the scale.
const PEAK_MARK = 2;

// The point that far beyond the scale of a dial of that size drawn at 0, 0, for a needle place from 0 to 1.
function onDial(wide, tall, place, beyond) {
    const dial  = dialOf(wide, tall);
    const angle = -dial.half + place * 2 * dial.half;
    return [wide / 2 + Math.sin(angle) * (dial.radius + beyond) * tall, (dial.foot - Math.cos(angle) * (dial.radius + beyond)) * tall];
}

// The dials without their needles, by size: drawn once, they are copied at each picture.
const faces = new Map();

// name: the loudspeaker the dial is for, written in its corner.
function faceOf(wide, tall, name) {
    const key = wide + "x" + tall + " " + name;
    if (faces.has(key)) return faces.get(key);
    const face = document.createElement("canvas");
    Object.assign(face, { width: Math.ceil(wide), height: Math.ceil(tall) });
    const context = face.getContext("2d");
    const dial = dialOf(wide, tall);
    const at = (place, beyond) => onDial(wide, tall, place, beyond);
    const arc = (from, to, beyond, thick, colour) => {
        context.strokeStyle = colour;
        context.lineWidth = thick * tall;
        context.beginPath();
        context.arc(wide / 2, tall * dial.foot, (dial.radius + beyond) * tall, -Math.PI / 2 - dial.half + from * 2 * dial.half, -Math.PI / 2 - dial.half + to * 2 * dial.half);
        context.stroke();
    };

    context.beginPath();
    context.roundRect(0, 0, wide, tall, tall * 0.05);
    context.fillStyle = DIAL_FACE;
    context.fill();

    const zero = needleOfMark(0);
    arc(0, zero, 0, 0.012, DIAL_INK);
    // The red zone, under the line of the scale.
    arc(zero, 1, -0.03, 0.06, DIAL_RED);
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.font = Math.round(tall * 0.1) + "px Lato, sans-serif";
    for (const mark of DIAL_MARKS) {
        const place = needleOfMark(mark), named = DIAL_NAMED.includes(mark), colour = mark >= 0 ? DIAL_RED : DIAL_INK;
        context.strokeStyle = colour;
        context.lineWidth = tall * (named ? 0.018 : 0.01);
        context.beginPath();
        context.moveTo(...at(place, 0));
        context.lineTo(...at(place, (named ? 0.1 : 0.07)));
        context.stroke();
        if (named) {
            context.fillStyle = colour;
            context.fillText(String(Math.abs(mark)), ...at(place, 0.19));
        }
    }
    context.fillStyle = DIAL_INK;
    context.fillText("−", ...at(-0.04, 0.19));
    context.fillStyle = DIAL_RED;
    context.fillText("+", ...at(1.08, 0.19));
    context.fillStyle = DIAL_INK;
    context.font = Math.round(tall * 0.15) + "px Lato, sans-serif";
    context.fillText("VU", wide / 2, tall * 0.68);
    context.font = Math.round(tall * 0.055) + "px Lato, sans-serif";
    context.fillText("PEAK", wide - tall * 0.25, tall * 0.85);
    context.font = Math.round(tall * 0.1) + "px Lato, sans-serif";
    context.textAlign = "left";
    context.fillText(name, tall * 0.125, tall * 0.85);

    // Dials of sizes that are no longer drawn are not kept.
    if (faces.size >= 16) faces.clear();
    faces.set(key, face);
    return face;
}

// The width of a dial divided by its height is kept between these: fatter or flatter, it no longer looks like a dial.
const FATTEST  = 1.6;
const FLATTEST = 3.2;
// Tiles less wide than this, for their height, have the two dials of a stereo sound one above the other.
const BESIDE_FROM = 1.8;
// The loudspeakers of each side, from the front to the back; the others are in the middle.
const LEFT_NAMES  = ["L", "Ls", "Lb"];
const RIGHT_NAMES = ["R", "Rs", "Rb"];

/*
 * Where the dial of each loudspeaker is: rows from top to bottom, each with
 * the index of a channel, or null for an empty place, in every column. The
 * left and right loudspeakers are on their side, from the front to the back;
 * the centre is between the front ones, the subwoofer under it.
 *
 * shape: the width of the tile divided by its height.
 */
function dialRows(names, count, shape) {
    const known  = names.slice(0, count);
    const side   = (wanted) => wanted.map((name) => known.indexOf(name)).filter((channel) => channel !== -1);
    const left   = side(LEFT_NAMES), right = side(RIGHT_NAMES);
    const middle = known.map((name, channel) => channel).filter((channel) => !left.includes(channel) && !right.includes(channel));
    if (!middle.length && count === 2 && shape < BESIDE_FROM) return [[left[0]], [right[0]]];
    const sides = Math.max(left.length, right.length);
    const at = (list, line) => (line < list.length ? list[line] : null);
    return Array.from({ length: Math.max(sides, middle.length) }, (unused, line) =>
        [...(sides ? [at(left, line)] : []), ...(middle.length ? [at(middle, line)] : []), ...(sides ? [at(right, line)] : [])]);
}

// The name of the display, as it is written in roon-display.svg.
const nameDrawing = new Image();
nameDrawing.src = "/roon-display.svg";
let nameDrawn = { key: "", canvas: null };

// The name that wide in that colour, as a canvas: drawn once, it is copied at each picture. Null until the drawing is loaded.
function nameIn(wide, colour) {
    if (!nameDrawing.complete || !nameDrawing.naturalWidth) return null;
    const key = wide + " " + colour;
    if (nameDrawn.key !== key) {
        const canvas = document.createElement("canvas");
        canvas.width  = wide;
        canvas.height = Math.round(wide * nameDrawing.naturalHeight / nameDrawing.naturalWidth);
        const context = canvas.getContext("2d");
        context.drawImage(nameDrawing, 0, 0, canvas.width, canvas.height);
        // The drawing is black: only its shape is kept, filled with the colour.
        context.globalCompositeOperation = "source-in";
        context.fillStyle = colour;
        context.fillRect(0, 0, canvas.width, canvas.height);
        nameDrawn = { key: key, canvas: canvas };
    }
    return nameDrawn.canvas;
}

// needle: from 0 to 1 (see needleOf); peak: how lit the lamp is, from 0 to 1; name: as for faceOf().
function drawDial(context, left, top, wide, tall, needle, peak, name) {
    context.save();
    context.globalAlpha = 1;
    context.translate(left, top);
    context.drawImage(faceOf(wide, tall, name), 0, 0);

    context.beginPath();
    context.arc(wide - tall * 0.25, tall * 0.72, tall * 0.04, 0, 2 * Math.PI);
    context.fillStyle = "#7a1f18";
    context.fill();
    // The lit lamp and its glow, over the dark one.
    context.globalAlpha = peak;
    context.fillStyle = "#ff3b2a";
    context.shadowColor = "#ff3b2a";
    context.shadowBlur = tall * 0.12;
    context.fill();
    context.shadowBlur = 0;
    context.globalAlpha = 1;

    // The needle turns on the centre of the scale, under the dial: only the very top of its round cap is seen.
    const foot = dialOf(wide, tall).foot;
    context.beginPath();
    context.rect(0, 0, wide, tall);
    context.clip();
    context.strokeStyle = DIAL_NEEDLE;
    context.lineWidth = tall * 0.012;
    context.beginPath();
    context.moveTo(wide / 2, tall * foot);
    context.lineTo(...onDial(wide, tall, needle, 0.14));
    context.stroke();
    context.beginPath();
    context.arc(wide / 2, tall * foot, tall * (foot - 1 + CAP_SEEN), 0, 2 * Math.PI);
    context.fillStyle = DIAL_NEEDLE;
    context.fill();
    context.restore();
}

/*
 * frame: { levels: [left, right], power: [left, right], clipped: [left, right], bands: [...] } as visualiser.js gives it, or null when the sound stops.
 * The meters are drawn at each picture of the screen while there is sound, and until they are at rest after it: the page is still when the music is.
 */
function drawMeters(frame) {
    sound = frame;
    if (!frame) return;
    frame.clipped.forEach((clipped, index) => {
        if (clipped) peakUntil[index] = performance.now() + PEAK_HOLD_MS;
    });
    if (!animating) {
        animating = true;
        drawnAt = performance.now();
        requestAnimationFrame(animate);
    }
}

// now: the time of this picture of the screen, as the browser gives it.
function animate(now) {
    const canvas = element("visual");
    if (meter === "off" || element("tile-visual").classList.contains("absent")) {
        meters = [];
        canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
        animating = false;
        return;
    }
    // Without sound, as in a pause or between two tracks, the meter stays, and comes to rest: then the page is still.
    if (sound) soundAt = now;
    else if (now - soundAt > REST_MS) {
        animating = false;
        return;
    }
    const frame = sound || { power: meterNames.map(() => 0), levels: meterNames.map(() => 0), clipped: meterNames.map(() => false), bands: REST_BANDS };
    requestAnimationFrame(animate);
    // After a hold-up the meters do not jump.
    const elapsed = Math.min(100, now - drawnAt);
    drawnAt = now;
    const towards = (rate) => 1 - Math.exp(-elapsed / rate);
    if (meter === "needles") {
        // A sound cut at the loudest possible sends the needle to the end of the red.
        meters = frame.power.map((value, index) => (meters[index] || 0) + ((frame.clipped[index] ? 1 : needleOf(value)) - (meters[index] || 0)) * towards(NEEDLE_MS));
    } else {
        const values = meter === "vu" ? frame.levels : frame.bands;
        meters = values.map((value, index) => {
            const shown = meters[index] || 0;
            return value > shown ? shown + (value - shown) * towards(BAR_RISE_MS) : Math.max(value, shown - BAR_FALL_PER_S * elapsed / 1000);
        });
    }

    // The canvas has the pixels of its place on the screen.
    // The globe is made of light, not of sharp lines: half of the pixels each way are enough, and the browser has four times less to do.
    const fine  = meter === "sphere" ? devicePixelRatio / 2 : devicePixelRatio;
    const width = Math.round(canvas.clientWidth * fine), height = Math.round(canvas.clientHeight * fine);
    // Not laid out yet: a canvas given no pixel would keep none.
    if (!width || !height) return;
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    const context = canvas.getContext("2d");
    context.clearRect(0, 0, width, height);
    context.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--text");
    context.globalAlpha = 0.85;

    const count = meters.length;
    if (meter === "needles") {
        // The dials take the whole tile, all of the same size: their shape comes from the room there is, within what still looks like a dial.
        const gap     = Math.round(Math.min(width, height) * 0.05);
        const rows    = dialRows(meterNames, count, width / height);
        const columns = rows[0].length;
        const tall = Math.floor(Math.min((height - gap * (rows.length - 1)) / rows.length, (width - gap * (columns - 1)) / columns / FATTEST));
        const wide = Math.floor(Math.min((width - gap * (columns - 1)) / columns, FLATTEST * tall));
        const left = Math.round((width - columns * wide - gap * (columns - 1)) / 2);
        const top  = Math.round((height - rows.length * tall - gap * (rows.length - 1)) / 2);
        lamps = meters.map((unused, channel) => {
            if (meters[channel] > needleOfMark(PEAK_MARK)) peakUntil[channel] = now + PEAK_HOLD_MS;
            const lit = lamps[channel] || 0;
            return now < (peakUntil[channel] || 0) ? Math.min(1, lit + elapsed / PEAK_RISE_MS) : Math.max(0, lit - elapsed / PEAK_FADE_MS);
        });
        // The first place left empty gets the name of the display, and no other: it is on the screen once.
        let named = false;
        rows.forEach((row, line) => row.forEach((channel, place) => {
            if (channel === null) {
                const name = named ? null : nameIn(Math.round(wide * 0.7), context.fillStyle);
                named = true;
                if (name) context.drawImage(name, left + place * (wide + gap) + Math.round((wide - name.width) / 2), top + line * (tall + gap) + Math.round((tall - name.height) / 2));
                return;
            }
            drawDial(context, left + place * (wide + gap), top + line * (tall + gap), wide, tall, meters[channel], lamps[channel], meterNames[channel] || "");
        }));
    } else if (meter === "sphere") {
        Sphere.draw(context, width, height, frame.bands, elapsed, { lights: coverLights, wire: context.fillStyle });
    } else if (meter === "vu") {
        // One thin bar a channel, from left to right, each on the faint line of its full length, after the name of its loudspeaker.
        const thick = Math.min(height / 10, height / (count * 2.5));
        const names = thick * 5;
        context.font = Math.round(thick * 1.5) + "px Lato, sans-serif";
        context.textBaseline = "middle";
        // In the order of the dials.
        dialRows(meterNames, count, 2).flat().filter((channel) => channel !== null).forEach((channel, index) => {
            const value = meters[channel];
            const top = height / 2 + (index - count / 2) * thick * 2.5 + thick * 0.75;
            context.globalAlpha = 0.85;
            context.fillText(meterNames[channel] || "", 0, top + thick / 2);
            for (const [length, alpha] of [[width - names, 0.15], [Math.max(thick, (width - names) * value), 0.85]]) {
                context.globalAlpha = alpha;
                context.beginPath();
                context.roundRect(names, top, length, thick, thick / 2);
                context.fill();
            }
        });
    } else {
        // One bar a band, the low sounds on the left.
        const step = width / count, thick = step * 0.6;
        meters.forEach((value, index) => {
            const tall = Math.max(thick, height * value);
            context.beginPath();
            context.roundRect(step * index + (step - thick) / 2, height - tall, thick, tall, thick / 2);
            context.fill();
        });
    }
}

const events = new EventSource("/events");
events.onmessage = (event) => show(JSON.parse(event.data));
events.addEventListener("shown", (event) => showAbout(JSON.parse(event.data)));
events.addEventListener("queue", (event) => showQueue(JSON.parse(event.data)));
events.addEventListener("levels", (event) => drawMeters(JSON.parse(event.data)));
