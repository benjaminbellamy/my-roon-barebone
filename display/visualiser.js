/*
 * What the sound looks like, for the meters of the page.
 *
 * Roon gives no sound, and keeps the sound card for itself: nothing can be
 * heard on this machine. So the file that Roon plays is decoded a second
 * time, from the position Roon reports. The sound that goes to the amplifier
 * is not touched. Roon gives its position in whole seconds: the moment a
 * second starts is what sets the picture on the sound. A streamed track,
 * which has no file, has no picture.
 */

"use strict";

const { spawn } = require("node:child_process");

// Enough for the meters: frequencies up to 11 kHz, in stereo.
const RATE = 22050;
// Samples per picture: 21 pictures a second.
const FRAME = 1024;
const BYTES_PER_FRAME = FRAME * 2 * 2;
const FRAME_MS = 1000 * FRAME / RATE;
const BANDS = 24;
const LOWEST_HZ = 40;
const HIGHEST_HZ = 10000;
// The quietest sound drawn, in decibels under the loudest possible.
const FLOOR_DB = -60;
// Roon's position and ours may differ by this much before the decoding is started again.
const DRIFT_S = 1.5;
// How much sound is decoded before the music gets to it: two seconds.
const AHEAD_BYTES = 2 * RATE * 2 * 2;
// A record is cut at the loudest possible when this many samples in a row are
// at it. The sound is decoded at a lower rate than the record, which rounds
// the cut: "at it" is within one hundredth.
const CLIP_LEVEL = 0.99;
const CLIP_RUN   = 3;

// Music spreads its loudness over all the bands: each one is far under the whole, and is drawn this many times higher.
const BAND_GAIN = 8;

// The edges of the bands in the spectrum, each band as wide as the next for the ear.
const EDGES = Array.from({ length: BANDS + 1 }, (unused, index) =>
    Math.round(LOWEST_HZ * Math.pow(HIGHEST_HZ / LOWEST_HZ, index / BANDS) * FRAME / RATE));
const WINDOW = Float64Array.from({ length: FRAME }, (unused, index) => 0.5 - 0.5 * Math.cos(2 * Math.PI * index / (FRAME - 1)));

// From 0, silence, to 1, the loudest possible.
const height = (amplitude) => Math.min(1, Math.max(0, 1 - 20 * Math.log10(Math.max(amplitude, 1e-9)) / FLOOR_DB));

// The Fourier transform of real samples, in place: real and imaginary hold the result. The length is a power of two.
function transform(real, imaginary) {
    const size = real.length;
    for (let index = 1, swapped = 0; index < size; index++) {
        let bit = size >> 1;
        for (; swapped & bit; bit >>= 1) swapped ^= bit;
        swapped ^= bit;
        if (index < swapped) {
            [real[index], real[swapped]] = [real[swapped], real[index]];
            [imaginary[index], imaginary[swapped]] = [imaginary[swapped], imaginary[index]];
        }
    }
    for (let length = 2; length <= size; length <<= 1) {
        const angle = -2 * Math.PI / length;
        for (let start = 0; start < size; start += length) {
            for (let step = 0; step < length / 2; step++) {
                const cos = Math.cos(angle * step), sin = Math.sin(angle * step);
                const even = start + step, odd = even + length / 2;
                const re = real[odd] * cos - imaginary[odd] * sin;
                const im = real[odd] * sin + imaginary[odd] * cos;
                real[odd] = real[even] - re;
                imaginary[odd] = imaginary[even] - im;
                real[even] += re;
                imaginary[even] += im;
            }
        }
    }
}

/*
 * left, right: FRAME samples each, from -1 to 1.
 *
 * Returns { levels: [left, right], power: [left, right], clipped: [left, right], bands: [...] },
 * every number from 0 to 1, rounded: they are sent many times a second. levels
 * are the peaks, as a bar meter shows them; power is the mean loudness, which
 * is what moves the needle of a VU meter; clipped tells whether the sound was
 * cut at the loudest possible.
 */
function analyse(left, right) {
    const round = (value) => Math.round(value * 100) / 100;
    const peak  = (samples) => samples.reduce((highest, sample) => Math.max(highest, Math.abs(sample)), 0);
    const clips = (samples) => {
        let run = 0;
        for (const sample of samples) {
            run = Math.abs(sample) >= CLIP_LEVEL ? run + 1 : 0;
            if (run === CLIP_RUN) return true;
        }
        return false;
    };
    const mean  = (samples) => Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);

    const real = Float64Array.from(left, (sample, index) => (sample + right[index]) / 2 * WINDOW[index]);
    const imaginary = new Float64Array(FRAME);
    transform(real, imaginary);

    const bands = [];
    for (let band = 0; band < BANDS; band++) {
        let loudest = 0;
        for (let bin = EDGES[band]; bin < Math.max(EDGES[band + 1], EDGES[band] + 1); bin++) {
            loudest = Math.max(loudest, Math.hypot(real[bin], imaginary[bin]));
        }
        // A full-scale tone gives FRAME / 4 in its bin, with this window.
        bands.push(round(height(BAND_GAIN * loudest / (FRAME / 4))));
    }
    return {
        levels: [round(height(peak(left))), round(height(peak(right)))],
        power:  [round(height(mean(left))), round(height(mean(right)))],
        clipped: [clips(left), clips(right)],
        bands:   bands,
    };
}

/*
 * Follows the track being played and calls onFrame with what analyse() gives,
 * as the music goes; onFrame(null) when the pictures stop.
 *
 * The file is decoded ahead of the music, and each picture is given at the
 * moment its sound is played: a decoder that follows the music by itself takes
 * up to a second to start, and its pictures stay late by as much.
 */
class Visualiser {
    constructor(onFrame, run = spawn, now = Date.now) {
        this.onFrame = onFrame;
        this.run = run;
        this.now = now;
        this.decoder = null;
        this.path = null;
    }

    // Where the music is in the file, in seconds.
    position() {
        return this.startedAt + (this.now() - this.startedOn) / 1000;
    }

    get running() {
        return this.decoder !== null;
    }

    /*
     * path:     the file being played, or null when there is none or nothing must be drawn
     * position: where Roon is in it, in whole seconds
     */
    follow(path, position) {
        if (!path) {
            this.stop();
            return;
        }
        if (this.decoder && path === this.path) {
            if (position === this.reported) return;
            this.reported = position;
            const behind = position - this.position();
            if (Math.abs(behind) <= DRIFT_S) {
                // Roon tells a second when it starts, or later, never before: the earliest telling is the true one.
                if (behind > 0) this.startedAt += behind;
                return;
            }
        }
        this.stop();
        this.path = path;
        this.reported = position;
        this.startedAt = position;
        this.startedOn = this.now();
        this.decodedFrom = position;
        this.waiting = Buffer.alloc(0);
        // The frame of the file that starts this.waiting, and the last one that was drawn.
        this.first = 0;
        this.drawn = -1;

        const decoder = this.run("ffmpeg", ["-v", "error", "-ss", String(position), "-i", path, "-map", "a:0",
            "-ac", "2", "-ar", String(RATE), "-f", "s16le", "-"], { stdio: ["ignore", "pipe", "inherit"] });
        this.decoder = decoder;
        decoder.stdout.on("data", (chunk) => {
            if (this.decoder !== decoder) return;
            this.waiting = Buffer.concat([this.waiting, chunk]);
            // The decoder is much faster than the music: it waits when enough is ready.
            if (this.waiting.length > AHEAD_BYTES) decoder.stdout.pause();
        });
        // The end of the file: what is decoded is still to be drawn.
        decoder.on("close", () => {
            if (this.decoder === decoder) this.ended = true;
        });
        decoder.on("error", (error) => console.error("The sound is not decoded for the meters: " + error.message));
        this.ended = false;
        this.plan();
    }

    // Plans draw() for the moment the sound of the next frame is all played: each picture is given on time, at an even pace.
    plan() {
        const next = this.drawn + 2;
        const due  = this.startedOn + (this.decodedFrom - this.startedAt + next * FRAME / RATE) * 1000;
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.draw(), Math.max(1, due - this.now()));
    }

    // Gives the picture of the sound being played now, when it was not given yet.
    draw() {
        clearTimeout(this.timer);
        // The last frame whose sound is all played.
        const wanted = Math.floor((this.position() - this.decodedFrom) * RATE / FRAME) - 1;
        const ready  = this.first + Math.floor(this.waiting.length / BYTES_PER_FRAME) - 1;
        const frame  = Math.min(wanted, ready);
        if (frame > this.drawn) {
            const start = (frame - this.first) * BYTES_PER_FRAME;
            const left = new Float64Array(FRAME), right = new Float64Array(FRAME);
            for (let index = 0; index < FRAME; index++) {
                left[index]  = this.waiting.readInt16LE(start + index * 4) / 32768;
                right[index] = this.waiting.readInt16LE(start + index * 4 + 2) / 32768;
            }
            this.waiting = this.waiting.subarray(start + BYTES_PER_FRAME);
            this.first = frame + 1;
            this.drawn = frame;
            this.onFrame(analyse(left, right));
        }
        if (this.ended && wanted > ready) {
            this.stop();
            return;
        }
        if (this.waiting.length <= AHEAD_BYTES) this.decoder.stdout.resume();
        // A frame that is not decoded yet is asked for again shortly.
        if (wanted > ready) this.timer = setTimeout(() => this.draw(), FRAME_MS / 4);
        else this.plan();
    }

    stop() {
        if (!this.decoder) return;
        const decoder = this.decoder;
        this.decoder = null;
        this.path = null;
        this.waiting = null;
        clearTimeout(this.timer);
        decoder.kill();
        this.onFrame(null);
    }
}

module.exports = { Visualiser, analyse, FRAME, RATE, BANDS };
