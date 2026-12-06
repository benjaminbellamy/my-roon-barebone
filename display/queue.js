/*
 * The tracks around the one being played: those played before it, and those
 * that Roon will play after it.
 *
 * Roon gives its queue, which starts with the track being played and holds
 * what comes next. It forgets a track once it is played: the tracks played are
 * kept here, as they go by.
 */

"use strict";

const PLAYED_KEPT = 30;

const describe = (item) => ({ title: item.three_line.line1, artists: item.three_line.line2 || "", album: item.three_line.line3 || "", length: item.length || 0 });

class Queue {
    constructor() {
        // The queue as Roon keeps it: the track being played first.
        this.items  = [];
        this.played = [];
        // The track being played, as the page shows it.
        this.current = null;
    }

    /*
     * Takes a message of Roon's queue subscription: the whole queue
     * ("Subscribed"), then its changes ("Changed"), as seen from Roon Server
     * 2.75: { items } or { changes: [ { operation: "remove", index, count } |
     * { operation: "insert", index, items } ] }.
     */
    apply(response, message) {
        if (response === "Subscribed") {
            this.items = message.items || [];
        } else if (response === "Changed") {
            if (message.items) this.items = message.items;
            for (const change of message.changes || []) {
                if (change.operation === "remove")      this.items.splice(change.index, change.count);
                else if (change.operation === "insert") this.items.splice(change.index, 0, ...change.items);
                else throw new Error("Unknown change of the queue: " + change.operation);
            }
        } else {
            // "Unsubscribed", or an error: the queue is not known any more.
            this.items = [];
        }
    }

    /*
     * Tells which track is being played, { title, artists, album, length } or
     * null. The track it replaces goes to the tracks played. Returns whether
     * the track changed.
     */
    play(track) {
        const same = (a, b) => a && b && a.title === b.title && a.artists === b.artists && a.album === b.album && a.length === b.length;
        if (same(track, this.current) || (!track && !this.current)) return false;
        if (this.current) {
            this.played.push(this.current);
            this.played = this.played.slice(-PLAYED_KEPT);
        }
        this.current = track ? { title: track.title, artists: track.artists, album: track.album, length: track.length } : null;
        return true;
    }

    /*
     * What the page shows: { played, current, next }, each track as
     * { title, artists, album, length }. Only the tracks played from the album
     * of the current one are given: the tile tells where one is in an album,
     * not what was listened to during the day.
     */
    describe() {
        if (!this.current) return { played: [], current: null, next: [] };
        const next = this.items.map(describe);
        // Roon's queue starts with the track being played.
        if (next.length && next[0].title === this.current.title && next[0].length === this.current.length) next.shift();

        const played = [];
        for (const track of this.played.slice().reverse()) {
            if (track.album !== this.current.album) break;
            played.unshift(track);
        }
        return { played: played, current: this.current, next: next };
    }
}

module.exports = { Queue };
