/*
 * The sound as a globe of light: a sphere of triangles that turns slowly, and
 * streaks of light that leave it all around, each as long as its band of the
 * spectrum is loud.
 */

"use strict";

(function() {

// How many times each edge of the twenty-sided solid is cut: 92 corners, 270 edges, 180 triangles.
const CUTS = 3;
const TILT = 0.45;
// The globe turns once in so many beats of the music, at the pace of this many beats a minute while none is known.
const BEATS_A_TURN = 48;
const USUAL_TEMPO  = 70;
// The tempo is the usual time between the last beats found; those closer or further apart than this are not counted.
const BEATS_KEPT  = 12;
const BEAT_MIN_MS = 300;
const BEAT_MAX_MS = 1500;
// The streaks of a corner: how many, how far apart, and how far the longest goes, in radii of the globe.
const STREAKS = 9;
const SPREAD  = 0.06;
const REACH   = 0.6;
// Without sound the globe is this small, compared with its size in the loudest sound; the mean
// height of the spectrum goes from QUIET, a murmur, to LOUD.
const TINY  = 0.2;
const QUIET = 0.25;
const LOUD  = 0.7;
// A beat makes the whole globe swell by this much.
const SWELL = 0.3;
// The spectrum comes 21 times a second and the screen is drawn 60 times: each value is followed
// like a weight on a spring, which never jumps. This is how stiff the spring is, in 1/s.
const FOLLOW = 22;
// What a band usually is is learnt over this long.
const USUAL_MS = 1500;
// A beat: the low half of the spectrum rising at once, by more than it usually rises and by this much at least.
const BEAT_BANDS = 12;
const BEAT_OVER  = 1.6;
const BEAT_LEAST = 0.15;
const BEAT_FADE_MS = 200;
// The swell of a beat must not come late: its spring is stiffer.
const BEAT_FOLLOW = 45;
// A streak is as long as its band stands above what it usually is, and a little as it is loud.
const HIT_GAIN   = 5;
const LOUD_SHARE = 0.3;
// A ring leaves the globe at each beat, and fades as it grows for this long.
const RING_MS    = 700;
const RING_FROM  = 0.5;

const unit = (point) => { const length = Math.hypot(...point); return point.map((value) => value / length); };

/*
 * The corners, edges and triangles of a sphere made of the triangles of a
 * twenty-sided solid, each cut into smaller ones:
 * { corners: [[x, y, z]], edges: [[corner, corner]], triangles: [[corner, corner, corner]] }.
 */
function globe(cuts) {
    const golden = (1 + Math.sqrt(5)) / 2;
    const tops = [[-1, golden, 0], [1, golden, 0], [-1, -golden, 0], [1, -golden, 0], [0, -1, golden], [0, 1, golden],
        [0, -1, -golden], [0, 1, -golden], [golden, 0, -1], [golden, 0, 1], [-golden, 0, -1], [-golden, 0, 1]].map(unit);
    const sides = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
        [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    const corners = [], known = new Map(), edges = new Map(), triangles = [];
    // Corners shared by two sides are made once.
    const corner = (point) => {
        const key = point.map((value) => value.toFixed(5)).join(" ");
        if (!known.has(key)) { known.set(key, corners.length); corners.push(point); }
        return known.get(key);
    };
    const edge = (a, b) => edges.set(Math.min(a, b) + " " + Math.max(a, b), [a, b]);
    for (const [a, b, c] of sides) {
        // The corner at "right" steps towards b and "up" steps towards c, from a.
        const at = (right, up) => corner(unit([0, 1, 2].map((axis) =>
            tops[a][axis] + (tops[b][axis] - tops[a][axis]) * right / cuts + (tops[c][axis] - tops[a][axis]) * up / cuts)));
        for (let up = 0; up < cuts; up++) {
            for (let right = 0; right < cuts - up; right++) {
                const one = at(right, up), two = at(right + 1, up), three = at(right, up + 1);
                triangles.push([one, two, three]);
                edge(one, two); edge(two, three); edge(three, one);
                if (right + up < cuts - 1) triangles.push([two, at(right + 1, up + 1), three]);
            }
        }
    }
    return { corners: corners, edges: Array.from(edges.values()), triangles: triangles };
}

const GLOBE = globe(CUTS);
// For each streak of each corner: a step aside from the corner, and how much of the reach it takes. Made once: the streaks do not flicker.
const scatter = (seed) => { const value = Math.sin(seed * 12.9898) * 43758.5453; return value - Math.floor(value); };
const ASIDE = GLOBE.corners.map((unused, index) => Array.from({ length: STREAKS }, (alsoUnused, streak) => ({
    x: (scatter(index * 31 + streak * 7 + 1) - 0.5) * 2 * SPREAD,
    y: (scatter(index * 17 + streak * 13 + 2) - 0.5) * 2 * SPREAD,
    reach: 0.4 + 0.6 * scatter(index * 5 + streak * 3 + 3),
})));

// What moves, kept from one picture to the next.
const moving = { level: [], speed: [], usual: [], given: null, rise: 0, clock: 0, beats: [], tempo: USUAL_TEMPO,
    beat: 0, swell: 0, swellSpeed: 0, loud: 0, loudSpeed: 0, turn: 0, rings: [] };

// A weight on a spring that goes to a value without passing it, that long after: returns [place, speed].
// Worked out exactly, not step by step: a long time between two pictures must not throw the weight away.
function spring(place, speed, towards, seconds, stiff = FOLLOW) {
    const away = place - towards, drift = speed + stiff * away, fade = Math.exp(-stiff * seconds);
    return [towards + (away + drift * seconds) * fade, (drift - stiff * (away + drift * seconds)) * fade];
}

/*
 * context: of a canvas, cleared
 * bands:   the spectrum as it was last given, each band from 0 to 1
 * elapsed: milliseconds since the picture before
 * colours: { lights: [three colours], wire }, as "#rrggbb"
 */
function draw(context, width, height, bands, elapsed, colours) {
    const seconds = elapsed / 1000;
    const learnt  = 1 - Math.exp(-elapsed / USUAL_MS);
    bands.forEach((band, index) => {
        if (moving.level[index] === undefined) Object.assign(moving, { level: [...moving.level, band], speed: [...moving.speed, 0], usual: [...moving.usual, band] });
        [moving.level[index], moving.speed[index]] = spring(moving.level[index], moving.speed[index], band, seconds);
        moving.usual[index] += (band - moving.usual[index]) * learnt;
    });
    const level = moving.level;
    const whole = level.reduce((sum, band) => sum + band, 0) / level.length;

    // A beat is looked for each time the spectrum is given anew.
    moving.clock += elapsed;
    if (bands !== moving.given) {
        const before = moving.given || bands;
        let rise = 0;
        for (let index = 0; index < BEAT_BANDS; index++) rise += Math.max(0, bands[index] - before[index]);
        moving.given = bands;
        const last = moving.beats[moving.beats.length - 1];
        if (rise > BEAT_LEAST && rise > moving.rise * BEAT_OVER && (last === undefined || moving.clock - last > BEAT_MIN_MS)) {
            moving.beat = Math.min(1, 0.4 + rise);
            moving.rings.push({ age: 0, strength: moving.beat });
            moving.beats = [...moving.beats, moving.clock].slice(-BEATS_KEPT);
            const between = moving.beats.slice(1).map((at, index) => at - moving.beats[index]).filter((ms) => ms <= BEAT_MAX_MS).sort((a, b) => a - b);
            if (between.length >= 3) moving.tempo += (60000 / between[between.length >> 1] - moving.tempo) * 0.3;
        }
        moving.rise += (rise - moving.rise) * 0.1;
    }
    moving.beat *= Math.exp(-elapsed / BEAT_FADE_MS);
    [moving.swell, moving.swellSpeed] = spring(moving.swell, moving.swellSpeed, moving.beat, seconds, BEAT_FOLLOW);
    [moving.loud, moving.loudSpeed]   = spring(moving.loud, moving.loudSpeed, Math.min(1, Math.max(0, (whole - QUIET) / (LOUD - QUIET))), seconds);
    moving.turn += seconds * 2 * Math.PI * moving.tempo / 60 / BEATS_A_TURN;

    // The longest streaks of the largest globe end at the edge of the tile.
    const radius = Math.min(width, height) * 0.215 * (TINY + (1 - TINY) * moving.loud) * (1 + SWELL * moving.swell);
    const cosTurn = Math.cos(moving.turn), sinTurn = Math.sin(moving.turn), cosTilt = Math.cos(TILT), sinTilt = Math.sin(TILT);
    // Each corner as the screen sees it: x to the right, y down, z towards the viewer; in radii.
    const seen = GLOBE.corners.map(([x, y, z]) => {
        const turnedX = x * cosTurn + z * sinTurn, turnedZ = z * cosTurn - x * sinTurn;
        return [turnedX, y * cosTilt - turnedZ * sinTilt, y * sinTilt + turnedZ * cosTilt];
    });
    const lights = colours.lights;

    context.save();
    context.translate(width / 2, height / 2);
    context.globalCompositeOperation = "lighter";
    context.lineCap = "round";

    // The rings of the last beats.
    moving.rings = moving.rings.filter((ring) => (ring.age += elapsed) < RING_MS);
    for (const ring of moving.rings) {
        const grown = ring.age / RING_MS;
        context.globalAlpha = ring.strength * 0.6 * (1 - grown) * (1 - grown);
        context.strokeStyle = lights[0];
        context.lineWidth = radius * 0.03 * (1 - grown) + 1;
        context.beginPath();
        context.arc(0, 0, radius * (1 + RING_FROM * grown), 0, 2 * Math.PI);
        context.stroke();
    }

    // The light around the globe, brighter as the sound is louder and at each beat.
    const halo = context.createRadialGradient(0, 0, radius * 0.85, 0, 0, radius * 1.3);
    halo.addColorStop(0, lights[1] + "00");
    halo.addColorStop(0.45, lights[1]);
    halo.addColorStop(1, lights[2] + "00");
    context.globalAlpha = Math.min(1, 0.12 + 0.35 * whole + 0.5 * moving.swell);
    context.fillStyle = halo;
    context.beginPath();
    context.arc(0, 0, radius * 1.3, 0, 2 * Math.PI);
    context.fill();

    // How far a band stands out: above what it usually is, and a little as it is loud.
    const out = (index) => Math.min(1.2, Math.max(0, HIT_GAIN * (level[index] - moving.usual[index])) + LOUD_SHARE * level[index]);

    // The triangles that face the viewer light up when their band stands out.
    GLOBE.triangles.forEach((triangle, index) => {
        const stands = out(index % level.length);
        const depth  = (seen[triangle[0]][2] + seen[triangle[1]][2] + seen[triangle[2]][2]) / 3;
        if (stands < 0.4 || depth < 0) return;
        context.globalAlpha = Math.min(0.6, (stands - 0.4) * 0.8 * depth);
        context.fillStyle = lights[index % lights.length];
        context.beginPath();
        triangle.forEach((corner, place) => context[place ? "lineTo" : "moveTo"](seen[corner][0] * radius, seen[corner][1] * radius));
        context.fill();
    });

    // The edges, fainter at the back: drawn in a few strokes, by depth.
    context.strokeStyle = colours.wire;
    context.lineWidth = Math.max(1, radius * 0.008);
    for (const [from, to, alpha] of [[-1, -0.3, 0.18], [-0.3, 0.3, 0.45], [0.3, 1.01, 0.95]]) {
        context.globalAlpha = alpha;
        context.beginPath();
        for (const [a, b] of GLOBE.edges) {
            const depth = (seen[a][2] + seen[b][2]) / 2;
            if (depth < from || depth >= to) continue;
            context.moveTo(seen[a][0] * radius, seen[a][1] * radius);
            context.lineTo(seen[b][0] * radius, seen[b][1] * radius);
        }
        context.stroke();
    }

    // The streaks: from each corner straight away from the centre, as far as its band stands out.
    context.lineWidth = Math.max(1, radius * 0.012);
    seen.forEach(([x, y, z], index) => {
        const stands = out((index * 7) % level.length);
        if (stands < 0.03) return;
        context.globalAlpha = Math.min(1, 0.35 + 0.65 * stands) * (z < 0 ? 0.6 : 1);
        context.strokeStyle = lights[index % lights.length];
        context.beginPath();
        for (const aside of ASIDE[index]) {
            const far = 1.04 + REACH * stands * aside.reach, near = far - 0.15 * stands - 0.02;
            context.moveTo((x * near + aside.x) * radius, (y * near + aside.y) * radius);
            context.lineTo((x * far + aside.x) * radius, (y * far + aside.y) * radius);
        }
        context.stroke();
    });
    context.restore();
}

const exported = { draw, globe, spring };
if (typeof module !== "undefined") module.exports = exported;
else window.Sphere = exported;

})();
