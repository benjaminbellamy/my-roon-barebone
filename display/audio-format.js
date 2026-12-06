/*
 * The format of the sound: what the file holds, and what leaves the machine.
 *
 * Roon's API says nothing of it. The format of the file is read from the file
 * (see track-file.js); the format sent to the audio output is read from the
 * kernel, which describes each sound device that is open under /proc/asound.
 * Both may be missing: a stream has no file, and nothing is open when nothing
 * plays.
 */

"use strict";

const fs   = require("node:fs");
const path = require("node:path");

const SOUND_DEVICES = "/proc/asound";
// The sample rate of a CD; DSD rates are counted in multiples of it ("DSD64").
const CD_RATE = 44100;

const LAYOUTS = { 1: "Mono", 2: "Stereo", 6: "5.1", 8: "7.1" };

/*
 * The format of the first playback device that is open: { rate, channels },
 * or null when none is.
 */
function readOutput(directory = SOUND_DEVICES) {
    for (const card of fs.readdirSync(directory).filter((name) => /^card\d+$/.test(name)).sort()) {
        for (const device of fs.readdirSync(path.join(directory, card)).filter((name) => /^pcm\d+p$/.test(name)).sort()) {
            const subdevices = path.join(directory, card, device);
            for (const subdevice of fs.readdirSync(subdevices).filter((name) => /^sub\d+$/.test(name)).sort()) {
                const text = fs.readFileSync(path.join(subdevices, subdevice, "hw_params"), "utf8");
                const rate     = /^rate: (\d+)/m.exec(text);
                const channels = /^channels: (\d+)/m.exec(text);
                // A device that is not open says "closed" and nothing else.
                if (rate && channels) return { rate: Number(rate[1]), channels: Number(channels[1]) };
            }
        }
    }
    return null;
}

// 44100 gives "44.1 kHz", 96000 "96 kHz".
function kilohertz(rate) {
    return (rate / 1000).toFixed(1).replace(/\.0$/, "") + " kHz";
}

const rateOf     = (rate) => ({ icon: "rate", label: kilohertz(rate) });
const channelsOf = (channels) => ({ icon: "speakers", channels: channels, label: LAYOUTS[channels] || channels + " channels" });

/*
 * source: { codec, rate, bits, channels } or null
 * output: { rate, channels } or null
 *
 * Returns what the bottom row shows, in order: [ { icon, label } ], where icon
 * names a drawing of icons.js. The loudspeakers also carry { channels }.
 * What leaves the machine is shown, after an arrow, only where it differs from
 * the file.
 */
function describeFormat(source, output) {
    if (!source) return output ? [ rateOf(output.rate), channelsOf(output.channels) ] : [];

    const parts = [ { icon: "file", label: source.codec.toUpperCase() } ];
    // One bit per sample is DSD, named after its rate: 2822400 Hz is 64 times that of a CD.
    const dsd = source.bits === 1;
    if (dsd) {
        parts.push({ icon: "dsd", label: "DSD" + Math.round(source.rate / CD_RATE) });
    } else {
        if (source.bits) parts.push({ icon: "bits", label: source.bits + " bit" });
        parts.push(rateOf(source.rate));
    }
    parts.push(channelsOf(source.channels));

    if (output && (output.rate !== source.rate || output.channels !== source.channels)) {
        parts.push({ icon: "arrow", label: "" });
        // DSD that leaves at another rate was converted: the rate alone would read as that of the file.
        if (output.rate !== source.rate)         parts.push({ icon: "rate", label: (dsd ? "PCM " : "") + kilohertz(output.rate) });
        if (output.channels !== source.channels) parts.push(channelsOf(output.channels));
    }
    return parts;
}

const ORIGINS = { library: { icon: "library", label: "Library" }, qobuz: { icon: "stream", label: "Qobuz" } };

// What the bottom row shows for where the music comes from (see originOf() of track-file.js), as [ { icon, label } ]: nothing when it is not known.
const describeOrigin = (origin) => (ORIGINS[origin] ? [ ORIGINS[origin] ] : []);

module.exports = { readOutput, describeFormat, describeOrigin };
