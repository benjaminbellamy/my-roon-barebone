/*
 * Finds the file of the track being played, and the identifiers it carries.
 *
 * Roon's API gives names only. Roon Server writes in its log the path of each
 * local file it plays, and the display runs on the same machine. The log is not
 * an interface: its wording may change with any update of Roon, so everything
 * here may find nothing, and the caller must do without.
 */

"use strict";

const fs = require("node:fs");
const { execFile } = require("node:child_process");

const { sameName } = require("./text");

const PLAYED = /\[zoneplayer\] (?:Playing|Queueing): (\/.+)$/;
// What Roon starts to play: the path of a file, or the address of a stream.
const STARTED = /\[zoneplayer\] Playing: (.+)$/;
// The streaming services known by the host of their streams, as seen in the log.
const SERVICES = [ [/qobuz/, "qobuz"] ];
// At start, enough of the log to find the track that is already playing. Roon
// names a file when the track before it starts, and writes about a megabyte
// every five minutes: half an hour of it.
const TAIL_BYTES = 8 * 1024 * 1024;
const REMEMBERED_PATHS = 12;
// Roon gave 210 s for a file of 212.35 s: the title must match too, among the few files played last.
const LENGTH_TOLERANCE_S = 5;
const TAGS = /^(musicbrainz_trackid|musicbrainz_artistid|musicbrainz_albumid|isrc|title)$/;

function parseLogLine(line) {
    const found = PLAYED.exec(line);
    return found ? found[1] : null;
}

/*
 * Reads what Roon appended to its log since the last call.
 */
class RoonLog {
    // before: the file Roon wrote before this one, which holds the track being played when Roon has just started a new file.
    constructor(file, before = file.replace(/\.txt$/, ".01.txt")) {
        this.file     = file;
        this.before   = before;
        this.position = null;
        this.rest     = "";
        this.paths    = [];
        // What the last track that started is played from: a path or an address, as Roon wrote it.
        this.started  = null;
    }

    // Returns the paths of the files Roon played or prepared last, oldest first.
    refresh() {
        const size = fs.statSync(this.file).size;
        if (this.position === null && fs.existsSync(this.before)) this.read(this.before, Math.max(0, fs.statSync(this.before).size - TAIL_BYTES), fs.statSync(this.before).size);
        // Roon starts a new file when the log is full. What it wrote at the end of the old one since the last
        // call is read first: a track that starts at that moment is named there.
        if (this.position !== null && size < this.position && fs.existsSync(this.before)) {
            const end = fs.statSync(this.before).size;
            if (end > this.position) this.read(this.before, this.position, end, this.rest);
        }
        if (this.position === null || size < this.position) {
            this.position = Math.max(0, size - TAIL_BYTES);
            this.rest     = "";
        }
        // After hours without a track, only the end of what Roon wrote since is worth reading.
        if (size - this.position > TAIL_BYTES) {
            this.position = size - TAIL_BYTES;
            this.rest     = "";
        }
        if (size > this.position) {
            this.rest = this.read(this.file, this.position, size, this.rest);
            this.position = size;
        }
        return this.paths;
    }

    // Takes the paths named in a part of a file, after the piece of a line left by the part before. Returns the piece of a line it ends with.
    read(file, from, to, rest = "") {
        const buffer = Buffer.alloc(to - from);
        const handle = fs.openSync(file, "r");
        try {
            fs.readSync(handle, buffer, 0, buffer.length, from);
        } finally {
            fs.closeSync(handle);
        }
        const lines = (rest + buffer.toString("utf8")).split("\n");
        const last  = lines.pop();
        for (const line of lines) {
            const started = STARTED.exec(line.trimEnd());
            if (started) this.started = started[1];
            const path = parseLogLine(line.trimEnd());
            if (!path) continue;
            this.paths = this.paths.filter((known) => known !== path);
            this.paths.push(path);
        }
        this.paths = this.paths.slice(-REMEMBERED_PATHS);
        return last;
    }
}

/*
 * What ffprobe says of the sound of a file, as { codec, rate, bits, channels }.
 * bits is null when the format has no fixed number of bits per sample (MP3, AAC).
 */
function soundOf(stream, container) {
    // ffprobe counts DSD in bytes: 352800 a second is 2822400 one-bit samples a second.
    if (stream.codec_name.startsWith("dsd_")) {
        return { codec: container, rate: Number(stream.sample_rate) * 8, bits: 1, channels: stream.channels };
    }
    const bits = Number(stream.bits_per_raw_sample) || stream.bits_per_sample || null;
    return { codec: stream.codec_name, rate: Number(stream.sample_rate), bits: bits, channels: stream.channels };
}

// Resolves with { path, duration, tags, sound } where tags has lower-case names and sound is as soundOf() gives it.
function probe(path) {
    return new Promise((resolve, reject) => {
        const wanted = "format=duration,format_name:format_tags:stream=codec_name,sample_rate,channels,bits_per_sample,bits_per_raw_sample";
        execFile("ffprobe", ["-v", "error", "-select_streams", "a:0", "-show_entries", wanted, "-of", "json", path], (error, stdout) => {
            if (error) {
                reject(error);
                return;
            }
            const probed = JSON.parse(stdout);
            const format = probed.format;
            const tags   = {};
            for (const [name, value] of Object.entries(format.tags || {})) {
                if (TAGS.test(name.toLowerCase())) tags[name.toLowerCase()] = value;
            }
            resolve({ path: path, duration: Number(format.duration), tags: tags, sound: soundOf(probed.streams[0], format.format_name) });
        });
    });
}

/*
 * Among the files Roon played last, the one that is this track: same title and
 * same length. Resolves with what probe() gave for it, or with null.
 */
async function findFile(track, paths, probeFile) {
    // A radio has no length, and no file.
    if (!track.length) return null;
    for (const path of paths.slice().reverse()) {
        const file = await probeFile(path);
        if (!file.tags.title || !sameName(file.tags.title, track.title)) continue;
        if (Math.abs(file.duration - track.length) > LENGTH_TOLERANCE_S) continue;
        return file;
    }
    return null;
}

/*
 * Where the track being played comes from: "library" for a file of the
 * library, the name of a streaming service ("qobuz") for a stream of it, or
 * null when nothing tells.
 *
 * file:    what findFile() gave for the track
 * started: what Roon's log says the last track started is played from
 */
function originOf(file, started) {
    if (file) return "library";
    if (!started || !URL.canParse(started)) return null;
    const host = new URL(started).hostname;
    const service = SERVICES.find(([pattern]) => pattern.test(host));
    return service ? service[1] : null;
}

// The fingerprint of the sound of a file, as AcoustID takes it. The first two minutes are enough.
function fingerprint(path) {
    return new Promise((resolve, reject) => {
        execFile("ffmpeg", ["-v", "error", "-t", "120", "-i", path, "-map", "a:0", "-ac", "2", "-f", "chromaprint", "-fp_format", "base64", "-"],
            (error, stdout) => (error ? reject(error) : resolve(stdout.trim())));
    });
}

module.exports = { parseLogLine, RoonLog, soundOf, probe, fingerprint, findFile, originOf };
