"use strict";

const assert = require("node:assert/strict");
const fs     = require("node:fs");
const os     = require("node:os");
const path   = require("node:path");
const { test } = require("node:test");

const { parseLogLine, RoonLog, soundOf, findFile, originOf } = require("../track-file");

// Lines as Roon Server 2.75 writes them, with the storage identifier shortened.
const PLAYING  = "12/05 19:14:22 [Local 12/05 20:14:22] Info: [Living room] [zoneplayer] Playing: /mnt/RoonStorage_ab12/The Beatles/Abbey Road (2019 Mix, Multichannel)/01 - Come Together.flac";
const QUEUEING = "12/05 19:14:22 [Local 12/05 20:14:22] Info: [Living room] [zoneplayer] Queueing: /mnt/RoonStorage_ab12/The Beatles/Abbey Road (2019 Mix, Multichannel)/02 - Something.flac";
const STREAM   = "12/05 17:02:11 [Local 12/05 18:02:11] Info: [Living room] [zoneplayer] Queueing: https://streaming.example/file?id=1";
const OTHER    = "12/05 19:14:22 [Local 12/05 20:14:22] Trace: [zoneplayer] stopped";

const COME_TOGETHER = "/mnt/RoonStorage_ab12/The Beatles/Abbey Road (2019 Mix, Multichannel)/01 - Come Together.flac";
const SOMETHING     = "/mnt/RoonStorage_ab12/The Beatles/Abbey Road (2019 Mix, Multichannel)/02 - Something.flac";

test("the path of a local file is read from the lines that name one", () => {
    assert.equal(parseLogLine(PLAYING), COME_TOGETHER);
    assert.equal(parseLogLine(QUEUEING), SOMETHING);
    assert.equal(parseLogLine(STREAM), null);
    assert.equal(parseLogLine(OTHER), null);
});

function temporaryLog(run) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "roon-display-test-"));
    const file = path.join(directory, "RoonServer_log.txt");
    try {
        run(file);
    } finally {
        fs.rmSync(directory, { recursive: true });
    }
}

test("the log is read as it grows, each path once, the last played last", () => {
    temporaryLog((file) => {
        fs.writeFileSync(file, OTHER + "\n" + PLAYING + "\n");
        const log = new RoonLog(file);
        assert.deepEqual(log.refresh(), [COME_TOGETHER]);

        // A line still being written is read when it is complete.
        fs.appendFileSync(file, QUEUEING.slice(0, 80));
        assert.deepEqual(log.refresh(), [COME_TOGETHER]);
        fs.appendFileSync(file, QUEUEING.slice(80) + "\n" + PLAYING + "\n");
        assert.deepEqual(log.refresh(), [SOMETHING, COME_TOGETHER]);
    });
});

test("the log tells what the last track started is played from", () => {
    temporaryLog((file) => {
        const stream = "https://streaming-qobuz-std.example/file?id=1";
        fs.writeFileSync(file, PLAYING + "\n" + QUEUEING + "\n");
        const log = new RoonLog(file);
        log.refresh();
        // A track that is only prepared has not started.
        assert.equal(log.started, COME_TOGETHER);
        fs.appendFileSync(file, PLAYING.replace(COME_TOGETHER, stream) + "\n");
        log.refresh();
        assert.equal(log.started, stream);
    });
});

test("a track comes from the library when its file is found, from a streaming service when Roon started a stream of it", () => {
    assert.equal(originOf({ path: COME_TOGETHER }, COME_TOGETHER), "library");
    assert.equal(originOf(null, "https://streaming-qobuz-std.example/file?id=1"), "qobuz");
    // Nothing is said of a stream of a service that is not known, of a file that was not found, or without a log.
    assert.equal(originOf(null, "https://streaming.example/file?id=1"), null);
    assert.equal(originOf(null, COME_TOGETHER), null);
    assert.equal(originOf(null, null), null);
});

test("what Roon wrote at the end of a log file, just before starting a new one, is not lost", () => {
    temporaryLog((file) => {
        fs.writeFileSync(file, OTHER + "\n" + OTHER + "\n" + OTHER + "\n");
        const log = new RoonLog(file);
        log.refresh();
        // A track starts, and Roon starts a new file at once: the lines that name the files end the old one.
        fs.appendFileSync(file, PLAYING + "\n" + QUEUEING + "\n");
        fs.renameSync(file, file.replace(/\.txt$/, ".01.txt"));
        fs.writeFileSync(file, OTHER + "\n");
        assert.deepEqual(log.refresh(), [COME_TOGETHER, SOMETHING]);
        assert.equal(log.started, COME_TOGETHER);
    });
});

test("a new log file is read from its start", () => {
    temporaryLog((file) => {
        fs.writeFileSync(file, OTHER + "\n" + OTHER + "\n" + PLAYING + "\n");
        const log = new RoonLog(file);
        log.refresh();
        fs.writeFileSync(file, QUEUEING + "\n");
        assert.deepEqual(log.refresh(), [COME_TOGETHER, SOMETHING]);
    });
});

test("a missing log is an error, not an empty answer", () => {
    assert.throws(() => new RoonLog("/nonexistent/RoonServer_log.txt").refresh(), /ENOENT/);
});

const files = {
    [COME_TOGETHER]: { path: COME_TOGETHER, duration: 259.9, tags: { title: "Come Together", isrc: "GBAYE0601690" } },
    [SOMETHING]:     { path: SOMETHING,     duration: 182.3, tags: { title: "Something" } },
};
const probe = async (file) => files[file];

test("the file of the track has its title and its length", async () => {
    const track = { title: "Come Together", length: 260 };
    assert.equal(await findFile(track, [COME_TOGETHER, SOMETHING], probe), files[COME_TOGETHER]);
});

test("Roon's length may be a few seconds away from the file's", async () => {
    assert.equal(await findFile({ title: "Come Together", length: 257 }, [COME_TOGETHER, SOMETHING], probe), files[COME_TOGETHER]);
    assert.equal(await findFile({ title: "Come Together", length: 253 }, [COME_TOGETHER, SOMETHING], probe), null);
});

test("a file with the right title and another length is not the track", async () => {
    assert.equal(await findFile({ title: "Come Together", length: 200 }, [COME_TOGETHER, SOMETHING], probe), null);
});

test("a streamed track has no file", async () => {
    assert.equal(await findFile({ title: "Blackbird", length: 138 }, [COME_TOGETHER, SOMETHING], probe), null);
    assert.equal(await findFile({ title: "Blackbird", length: 138 }, [], probe), null);
});

test("the sound of a file is read from what ffprobe says of it", () => {
    // As ffprobe 7 describes a FLAC file in 5.1, a DSD file and an MP3 file.
    assert.deepEqual(soundOf({ codec_name: "flac", sample_rate: "96000", channels: 6, bits_per_sample: 0, bits_per_raw_sample: "24" }, "flac"),
        { codec: "flac", rate: 96000, bits: 24, channels: 6 });
    assert.deepEqual(soundOf({ codec_name: "dsd_lsbf_planar", sample_rate: "352800", channels: 6, bits_per_sample: 8 }, "dsf"),
        { codec: "dsf", rate: 2822400, bits: 1, channels: 6 });
    assert.deepEqual(soundOf({ codec_name: "mp3", sample_rate: "44100", channels: 2, bits_per_sample: 0 }, "mp3"),
        { codec: "mp3", rate: 44100, bits: null, channels: 2 });
});

test("at start, the file Roon wrote before is read too: the track being played may be named there", () => {
    temporaryLog((file) => {
        fs.writeFileSync(file.replace(/\.txt$/, ".01.txt"), PLAYING + "\n");
        fs.writeFileSync(file, OTHER + "\n");
        const log = new RoonLog(file);
        assert.deepEqual(log.refresh(), [COME_TOGETHER]);
        fs.appendFileSync(file, QUEUEING + "\n");
        assert.deepEqual(log.refresh(), [COME_TOGETHER, SOMETHING]);
    });
});
