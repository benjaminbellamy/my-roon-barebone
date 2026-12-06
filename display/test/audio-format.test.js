"use strict";

const assert = require("node:assert/strict");
const fs     = require("node:fs");
const os     = require("node:os");
const path   = require("node:path");
const { test } = require("node:test");

const { readOutput, describeFormat, describeOrigin } = require("../audio-format");

// As the kernel writes it for an open device (Linux 7.0), and for a closed one.
const OPEN   = "access: RW_INTERLEAVED\nformat: S32_LE\nsubformat: STD\nchannels: 6\nrate: 96000 (96000/1)\nperiod_size: 1920\nbuffer_size: 3840\n";
const CLOSED = "closed\n";

function soundDevices(devices, run) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "roon-display-test-"));
    try {
        for (const [device, content] of Object.entries(devices)) {
            fs.mkdirSync(path.join(directory, device), { recursive: true });
            fs.writeFileSync(path.join(directory, device, "hw_params"), content);
        }
        run(directory);
    } finally {
        fs.rmSync(directory, { recursive: true });
    }
}

test("the format of the output is that of the playback device that is open", () => {
    soundDevices({ "card0/pcm0c/sub0": OPEN.replace("96000", "8000"), "card0/pcm3p/sub0": CLOSED, "card0/pcm7p/sub0": OPEN }, (directory) => {
        assert.deepEqual(readOutput(directory), { rate: 96000, channels: 6 });
    });
});

test("there is no output format when no device is open", () => {
    soundDevices({ "card0/pcm3p/sub0": CLOSED }, (directory) => {
        assert.equal(readOutput(directory), null);
    });
});

const labels = (parts) => parts.map((part) => part.icon + (part.label ? ":" + part.label : ""));

test("a file sent as it is shows its own format only", () => {
    assert.deepEqual(labels(describeFormat({ codec: "Flac", rate: 96000, bits: 24, channels: 6 }, { rate: 96000, channels: 6 })),
        ["file:FLAC", "bits:24 bit", "rate:96 kHz", "speakers:5.1"]);
    assert.deepEqual(labels(describeFormat({ codec: "Flac", rate: 44100, bits: 16, channels: 2 }, null)),
        ["file:FLAC", "bits:16 bit", "rate:44.1 kHz", "speakers:Stereo"]);
});

test("what the output receives is shown where it differs from the file", () => {
    assert.deepEqual(labels(describeFormat({ codec: "Flac", rate: 48000, bits: 24, channels: 8 }, { rate: 48000, channels: 6 })),
        ["file:FLAC", "bits:24 bit", "rate:48 kHz", "speakers:7.1", "arrow", "speakers:5.1"]);
});

test("one bit per sample is DSD, named after its rate", () => {
    assert.deepEqual(labels(describeFormat({ codec: "Dsf", rate: 2822400, bits: 1, channels: 2 }, { rate: 176400, channels: 2 })),
        ["file:DSF", "dsd:DSD64", "speakers:Stereo", "arrow", "rate:PCM 176.4 kHz"]);
});

test("a format without a fixed number of bits shows none", () => {
    assert.deepEqual(labels(describeFormat({ codec: "mp3", rate: 44100, bits: null, channels: 2 }, null)), ["file:MP3", "rate:44.1 kHz", "speakers:Stereo"]);
});

test("without the file, only what the output receives is shown", () => {
    assert.deepEqual(labels(describeFormat(null, { rate: 44100, channels: 2 })), ["rate:44.1 kHz", "speakers:Stereo"]);
    assert.deepEqual(describeFormat(null, null), []);
});

test("the loudspeakers carry the number of channels, for their drawing", () => {
    assert.equal(describeFormat(null, { rate: 48000, channels: 4 })[1].channels, 4);
    assert.equal(describeFormat(null, { rate: 48000, channels: 4 })[1].label, "4 channels");
});

test("the origin of the music is shown when it is known", () => {
    assert.deepEqual(describeOrigin("library"), [{ icon: "library", label: "Library" }]);
    assert.deepEqual(describeOrigin("qobuz"), [{ icon: "stream", label: "Qobuz" }]);
    assert.deepEqual(describeOrigin(null), []);
});
