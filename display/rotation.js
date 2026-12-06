/*
 * Decides what is on screen now, among the items received so far.
 *
 * There are two places: one for a text, one for a picture. The screen changes
 * seldom: never twice in less than the calm time of the settings, and never
 * in that time before the end of a track. At each change, a place whose item has been there long
 * enough to be read takes the best item not shown yet; when all have been
 * shown, they come back in turn.
 */

"use strict";

const { DEFAULTS } = require("./settings");

// The least time between two changes of the screen, and the time before the end of a track when nothing changes any more.
const calm = (timing) => timing.calm_seconds * 1000;
// The first items of a track are awaited a moment, so that a text and a picture arrive together.
const GATHER_MS = 3000;
// What was shown for an earlier track (the story of the album, the photo of
// the artist) comes after what has not been shown yet.
const ALREADY_TOLD_PENALTY = 50;
const REMEMBERED = 500;

// timing: { chars_per_second, picture_seconds, calm_seconds }, as in the settings.
function readingTime(item, timing = DEFAULTS) {
    const needed = item.kind === "picture" ? timing.picture_seconds * 1000 : Math.round(1000 * item.text.length / timing.chars_per_second);
    return Math.max(calm(timing), needed);
}

class Place {
    constructor() {
        this.clear();
    }

    clear() {
        this.items = [];
        this.shown = null;
        // How long the item shown still has to stay.
        this.left  = 0;
        this.shows = new Map();
        this.ranks = new Map();
        this.turn  = 0;
    }

    // rank: the score of the item, lowered when it was already shown for an earlier track.
    add(item, rank) {
        this.items.push(item);
        this.ranks.set(item, rank);
    }

    // Shows the next item when there is one. Returns whether the place changed.
    next(timing) {
        // Not shown yet before shown already; then the best score; among items already shown, the one seen longest ago.
        const others = this.items.filter((item) => item !== this.shown);
        if (!others.length) return false;
        const seen = (item) => this.shows.get(item) || 0;
        others.sort((a, b) => (seen(a) > 0) - (seen(b) > 0) || (seen(a) ? seen(a) - seen(b) : this.ranks.get(b) - this.ranks.get(a)));

        this.shown = others[0];
        this.left  = readingTime(this.shown, timing);
        this.shows.set(this.shown, ++this.turn);
        return true;
    }
}

const keyOf = (item) => (item.kind === "picture" ? item.url : item.text);

/*
 * publish({ text, picture }) is called each time what is on screen changes;
 * each is an item or null.
 * timing() gives the reading speed in force (see readingTime).
 * remaining() gives the milliseconds left before the end of the track, or
 * null when that is not known.
 */
class Rotation {
    constructor(publish, timing = () => DEFAULTS, remaining = () => null) {
        this.publish   = publish;
        this.timing    = timing;
        this.remaining = remaining;
        this.places = { text: new Place(), picture: new Place() };
        this.seen   = new Set();
        // What has been on screen since the service started, oldest first.
        this.told   = new Set();
        this.timer  = null;
    }

    remember(item) {
        if (!item) return;
        this.told.add(keyOf(item));
        if (this.told.size > REMEMBERED) this.told.delete(this.told.values().next().value);
    }

    shown() {
        return { text: this.places.text.shown, picture: this.places.picture.shown };
    }

    add(item) {
        // Two sources, or two articles, may tell the same thing.
        const key = keyOf(item);
        if (this.seen.has(key)) return;
        this.seen.add(key);
        this.places[item.kind].add(item, this.told.has(key) ? item.score - ALREADY_TOLD_PENALTY : item.score);
        // Nothing is planned only when nothing has been shown yet.
        if (!this.timer) this.wait(GATHER_MS);
    }

    wait(ms) {
        this.timer = setTimeout(() => this.change(ms), ms);
    }

    // waited: the time since the last call.
    change(waited) {
        const timing = this.timing();
        const left = this.remaining();
        // Too close to the end: the screen stays as it is until the next track.
        if (left !== null && left < calm(timing)) return;

        const before = this.shown();
        let changed = false;
        for (const place of Object.values(this.places)) {
            place.left -= waited;
            if (place.left <= 0 && place.next(timing)) changed = true;
        }
        if (changed) {
            // What leaves the screen has been told.
            const now = this.shown();
            if (before.text !== now.text)       this.remember(before.text);
            if (before.picture !== now.picture) this.remember(before.picture);
            this.publish(now);
        }

        // Next: when the first item on screen has been read, and not before the calm time.
        const waits = Object.values(this.places).filter((place) => place.shown).map((place) => place.left);
        this.wait(Math.max(calm(timing), Math.min(...waits)));
    }

    // A new track: nothing of the previous one stays, but what it showed is remembered.
    clear() {
        clearTimeout(this.timer);
        this.timer = null;
        this.remember(this.places.text.shown);
        this.remember(this.places.picture.shown);
        this.places.text.clear();
        this.places.picture.clear();
        this.seen.clear();
        this.publish(this.shown());
    }
}

module.exports = { Rotation, readingTime, GATHER_MS };
