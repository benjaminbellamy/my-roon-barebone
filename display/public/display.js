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
});

/*
 * What the page has to show. Each message of the server changes it, and
 * request() then brings the screen to it, one transition at a time.
 */
const wanted = {
    track:        false,  // something is playing
    roon:         false,  // the settings ask for Roon's own page in a tile
    nothingFound: false,  // the lookup of the track ended with nothing to show
    text:         null,   // the text item to show
    picture:      null,   // the picture item to show, once its file is loaded
    aspect:       1,      // the width of that picture divided by its height
    queue:        null,   // { played, current, next } when there are tracks around the one played
    visual:       false,  // the sound of the track can be drawn
};
// The meter to draw: "off", "spectrum" or "vu". One takes the place of the other without a move.
let meter = "off";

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
    const tiles = [{ id: "cover", kind: "cover" }, { id: "title", kind: "title" }];
    // With nothing to tell about the track, Roon's own page has something to show.
    if (content.roon || content.nothingFound) tiles.push({ id: "roon", kind: "frame" });
    if (content.text)    tiles.push({ id: "story", kind: "text", length: content.text.text.length });
    if (content.picture) tiles.push({ id: "picture", kind: "picture", aspect: content.aspect });
    if (content.queue)   tiles.push({ id: "queue", kind: "list", rows: content.queue.played.length + 1 + content.queue.next.length });
    if (content.visual) tiles.push({ id: "visual", kind: "visual" });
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
function showFormat(format) {
    const key = JSON.stringify(format);
    if (key === shownFormat) return;
    shownFormat = key;
    element("format").replaceChildren(...format.map((part) =>
        badge(part.icon === "speakers" ? Icons.speakers(part.channels) : Icons.icon(part.icon), part.label)));
}

// What was written to the page last, for what changes less often than once a second.
let shownNames  = "";
let shownImage  = null;
let shownVolume = "";
let shownMode   = "";

// Called once a second while a track plays: only the position is written each time.
function show(state) {
    const track = state && state.track;
    document.body.classList.toggle("hidden", !track);
    const roon   = Boolean(track && state.roon_display);
    meter = (track && state.visual) || "off";
    if (state) calmMs = state.calm_seconds * 1000;
    // The screen that leaves, and what was just asked on the settings page, do not wait.
    const appears = !wanted.track && Boolean(track);
    const now     = !appears && (wanted.track !== Boolean(track) || wanted.roon !== roon);
    wanted.track  = Boolean(track);
    wanted.roon   = roon;
    wanted.visual = meter !== "off";
    // The screen that appears waits for what is known of the track, as at each new track.
    if (appears)  settle();
    else if (now) requestIn(0);
    else          request();
    if (!track) return;

    const names = JSON.stringify([track.title, track.artists, track.album, track.length]);
    if (names !== shownNames) {
        // Another track: what was told about the one before goes at once, and the rest follows in one transition.
        for (const id of ["story", "picture"]) element("tile-" + id).classList.add("fading");
        settle();
        shownNames = names;
        element("title").textContent   = track.title;
        element("artists").textContent = track.artists;
        element("album").textContent   = track.album;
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
// How long the lamp of a dial stays lit after a sound cut at the loudest possible.
const PEAK_HOLD_MS    = 600;
// What the meters show now, each value from 0 to 1; the last frame of sound; when each lamp goes out.
let meters    = [];
let sound     = null;
let peakUntil = [0, 0];
let animating = false;
let drawnAt   = 0;

// A VU meter with a needle. Its scale is in decibels around the loudness of a
// loud record, here 12 decibels under the loudest possible; the needle moves
// with the voltage, as on a real one, so the marks get wider to the right.
const FLOOR_DB    = -60;
const ZERO_VU_DB  = -12;
const DIAL_SHAPE  = 2.5;
const DIAL_MARKS  = [-20, -10, -7, -5, -3, -2, -1, 0, 1, 2, 3];
const DIAL_NAMED  = [-20, -10, -7, -5, -3, 0, 3];
const DIAL_INK    = "#1c1b18";
const DIAL_RED    = "#c8281e";
const DIAL_FACE   = "#ebe6cf";
// The foot of the needle is under the dial, out of sight; all lengths are in heights of the dial.
const DIAL_FOOT   = 1.87;
const DIAL_RADIUS = 1.5;
// Half of the angle the needle sweeps, from the left end of the scale to +3.
const DIAL_HALF   = 0.58;
const TOP_VOLTS   = Math.pow(10, 3 / 20);

// Where the needle is, from 0 at rest to 1 at +3, for a loudness as visualiser.js gives it.
const needleOf = (power) => Math.min(1.04, Math.pow(10, (FLOOR_DB * (1 - power) - ZERO_VU_DB) / 20) / TOP_VOLTS);
const needleOfMark = (decibels) => Math.pow(10, decibels / 20) / TOP_VOLTS;

// The point at that distance from the foot of the needle of a dial of that size drawn at 0, 0, for a needle place from 0 to 1.
function onDial(wide, tall, place, distance) {
    const angle = -DIAL_HALF + place * 2 * DIAL_HALF;
    return [wide / 2 + Math.sin(angle) * distance * tall, tall * DIAL_FOOT - Math.cos(angle) * distance * tall];
}

// The dials without their needles, by size: drawn once, they are copied at each picture.
const faces = new Map();

function faceOf(wide, tall) {
    const key = wide + "x" + tall;
    if (faces.has(key)) return faces.get(key);
    const face = document.createElement("canvas");
    Object.assign(face, { width: Math.ceil(wide), height: Math.ceil(tall) });
    const context = face.getContext("2d");
    const at = (place, distance) => onDial(wide, tall, place, distance);
    const arc = (from, to, distance, thick, colour) => {
        context.strokeStyle = colour;
        context.lineWidth = thick * tall;
        context.beginPath();
        context.arc(wide / 2, tall * DIAL_FOOT, distance * tall, -Math.PI / 2 - DIAL_HALF + from * 2 * DIAL_HALF, -Math.PI / 2 - DIAL_HALF + to * 2 * DIAL_HALF);
        context.stroke();
    };

    context.beginPath();
    context.roundRect(0, 0, wide, tall, tall * 0.05);
    context.fillStyle = DIAL_FACE;
    context.fill();

    const zero = needleOfMark(0);
    arc(0, zero, DIAL_RADIUS, 0.012, DIAL_INK);
    // The red zone, under the line of the scale.
    arc(zero, 1, DIAL_RADIUS - 0.03, 0.06, DIAL_RED);
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.font = Math.round(tall * 0.1) + "px Lato, sans-serif";
    for (const mark of DIAL_MARKS) {
        const place = needleOfMark(mark), named = DIAL_NAMED.includes(mark), colour = mark >= 0 ? DIAL_RED : DIAL_INK;
        context.strokeStyle = colour;
        context.lineWidth = tall * (named ? 0.018 : 0.01);
        context.beginPath();
        context.moveTo(...at(place, DIAL_RADIUS));
        context.lineTo(...at(place, DIAL_RADIUS + (named ? 0.1 : 0.07)));
        context.stroke();
        if (named) {
            context.fillStyle = colour;
            context.fillText(String(Math.abs(mark)), ...at(place, DIAL_RADIUS + 0.19));
        }
    }
    context.fillStyle = DIAL_INK;
    context.fillText("−", ...at(-0.04, DIAL_RADIUS + 0.19));
    context.fillStyle = DIAL_RED;
    context.fillText("+", ...at(1.08, DIAL_RADIUS + 0.19));
    context.fillStyle = DIAL_INK;
    context.font = Math.round(tall * 0.15) + "px Lato, sans-serif";
    context.fillText("VU", wide / 2, tall * 0.68);
    context.font = Math.round(tall * 0.055) + "px Lato, sans-serif";
    context.fillText("PEAK", wide * 0.9, tall * 0.85);

    // Dials of sizes that are no longer drawn are not kept.
    if (faces.size >= 4) faces.clear();
    faces.set(key, face);
    return face;
}

// needle: from 0 to 1 (see needleOf); peak: whether the lamp is lit.
function drawDial(context, left, top, wide, tall, needle, peak) {
    context.save();
    context.globalAlpha = 1;
    context.translate(left, top);
    context.drawImage(faceOf(wide, tall), 0, 0);

    context.beginPath();
    context.arc(wide * 0.9, tall * 0.72, tall * 0.04, 0, 2 * Math.PI);
    context.fillStyle = peak ? "#ff3b2a" : "#7a1f18";
    context.shadowColor = "#ff3b2a";
    context.shadowBlur = peak ? tall * 0.12 : 0;
    context.fill();
    context.shadowBlur = 0;

    // The needle comes from under the dial.
    context.beginPath();
    context.rect(0, 0, wide, tall);
    context.clip();
    context.strokeStyle = DIAL_INK;
    context.lineWidth = tall * 0.012;
    context.beginPath();
    context.moveTo(wide / 2, tall * DIAL_FOOT);
    context.lineTo(...onDial(wide, tall, needle, DIAL_RADIUS + 0.14));
    context.stroke();
    context.restore();
}

/*
 * frame: { levels: [left, right], power: [left, right], clipped: [left, right], bands: [...] } as visualiser.js gives it, or null when the sound stops.
 * The meters are drawn at each picture of the screen while there is sound, and not at all without: the page is still when the music is.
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
    if (!sound || meter === "off" || element("tile-visual").classList.contains("absent")) {
        // A pause leaves no bar standing.
        meters = [];
        canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
        animating = false;
        return;
    }
    requestAnimationFrame(animate);
    // After a hold-up the meters do not jump.
    const elapsed = Math.min(100, now - drawnAt);
    drawnAt = now;
    const towards = (rate) => 1 - Math.exp(-elapsed / rate);
    if (meter === "needles") {
        // A sound cut at the loudest possible sends the needle to the end of the red.
        meters = sound.power.map((value, index) => (meters[index] || 0) + ((sound.clipped[index] ? 1 : needleOf(value)) - (meters[index] || 0)) * towards(NEEDLE_MS));
    } else {
        const values = meter === "vu" ? sound.levels : sound.bands;
        meters = values.map((value, index) => {
            const shown = meters[index] || 0;
            return value > shown ? shown + (value - shown) * towards(BAR_RISE_MS) : Math.max(value, shown - BAR_FALL_PER_S * elapsed / 1000);
        });
    }

    // The canvas has the pixels of its place on the screen.
    const width = Math.round(canvas.clientWidth * devicePixelRatio), height = Math.round(canvas.clientHeight * devicePixelRatio);
    // Not laid out yet: a canvas given no pixel would keep none.
    if (!width || !height) return;
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    const context = canvas.getContext("2d");
    context.clearRect(0, 0, width, height);
    context.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--text");
    context.globalAlpha = 0.85;

    const count = meters.length;
    if (meter === "needles") {
        // Two dials of the shape of a real one, side by side when the tile is wide.
        const beside = width > height * 1.4;
        const gap    = Math.min(width, height) * 0.06;
        const wide   = Math.floor(Math.min(beside ? (width - gap) / 2 : width, (beside ? height : (height - gap) / 2) * DIAL_SHAPE));
        const tall   = Math.floor(wide / DIAL_SHAPE);
        const left   = Math.round((width - (beside ? 2 * wide + gap : wide)) / 2), top = Math.round((height - (beside ? tall : 2 * tall + gap)) / 2);
        meters.forEach((value, index) =>
            drawDial(context, left + (beside ? Math.round(index * (wide + gap)) : 0), top + (beside ? 0 : Math.round(index * (tall + gap))), wide, tall, value, now < peakUntil[index]));
    } else if (meter === "vu") {
        // One thin bar a channel, from left to right, each on the faint line of its full length.
        const thick = height / 10;
        meters.forEach((value, index) => {
            const top = height / 2 + (index - count / 2) * thick * 2.5 + thick * 0.75;
            for (const [length, alpha] of [[width, 0.15], [Math.max(thick, width * value), 0.85]]) {
                context.globalAlpha = alpha;
                context.beginPath();
                context.roundRect(0, top, length, thick, thick / 2);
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
