"use strict";

const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { EventEmitter } = require("node:events");
const { test } = require("node:test");

const { Visualiser, analyse, channelNames, FRAME, RATE, BANDS } = require("../visualiser");

const tone = (hertz, amplitude) => Float64Array.from({ length: FRAME }, (unused, index) => amplitude * Math.sin(2 * Math.PI * hertz * index / RATE));
const silence = new Float64Array(FRAME);

test("silence is flat, and a full tone fills its meter", () => {
    const quiet = analyse([silence, silence]);
    assert.deepEqual(quiet.levels, [0, 0]);
    assert.equal(quiet.bands.length, BANDS);
    assert.ok(quiet.bands.every((band) => band === 0));

    const loud = analyse([tone(1000, 1), silence]);
    assert.equal(loud.levels[0], 1);
    assert.equal(loud.levels[1], 0);
    // The mean loudness of a full tone is 3 decibels under its peak, of the 60 that are drawn.
    assert.equal(loud.power[0], 0.95);
    assert.equal(loud.power[1], 0);
});

test("a sound cut at the loudest possible for several samples in a row is told, on its channel", () => {
    const cut = Float64Array.from(tone(200, 3), (sample) => Math.max(-1, Math.min(1, sample)));
    assert.deepEqual(analyse([cut, tone(200, 0.5)]).clipped, [true, false]);
    // A full tone only touches the top.
    assert.deepEqual(analyse([tone(1000, 1), silence]).clipped, [false, false]);
});

test("a tone shows in the band of its pitch: low on the left, high on the right", () => {
    const loudest = (hertz) => {
        const bands = analyse([tone(hertz, 0.5), tone(hertz, 0.5)]).bands;
        return bands.indexOf(Math.max(...bands));
    };
    assert.ok(loudest(100) < loudest(1000));
    assert.ok(loudest(1000) < loudest(5000));
    // Far from the tone there is close to nothing.
    const bands = analyse([tone(1000, 0.5), tone(1000, 0.5)]).bands;
    assert.ok(bands[0] < 0.2 && bands[BANDS - 1] < 0.2);
    assert.ok(Math.max(...bands) > 0.8);
});

test("a sound ten times quieter is lower by the same step each time", () => {
    const level = (amplitude) => analyse([tone(1000, amplitude), silence]).levels[0];
    assert.ok(Math.abs((level(1) - level(0.1)) - (level(0.1) - level(0.01))) < 0.02);
});

// A decoder that is not started: what was asked of it is kept. The clock is moved by hand.
function fakeRun() {
    const started = [];
    const clock = { ms: 0 };
    const run = (command, args) => {
        const decoder = new EventEmitter();
        decoder.stdout = new EventEmitter();
        decoder.stdout.paused = false;
        decoder.stdout.pause  = () => { decoder.stdout.paused = true; };
        decoder.stdout.resume = () => { decoder.stdout.paused = false; };
        decoder.args = args;
        decoder.killed = false;
        decoder.kill = () => { decoder.killed = true; };
        started.push(decoder);
        return decoder;
    };
    return { run, started, clock, now: () => clock.ms };
}

const FRAME_MS = 1000 * FRAME / RATE;
// Frames of sound, each one louder than the one before: the level tells which one was drawn.
function sound(frames) {
    const bytes = Buffer.alloc(frames * FRAME * 4);
    for (let frame = 0; frame < frames; frame++) bytes.writeInt16LE(1000 * (frame + 1), frame * FRAME * 4);
    return bytes;
}
const levelOf = (frame) => analyse([Float64Array.of(1000 * (frame + 1) / 32768), silence.subarray(0, 1)]).levels[0];

test("the file is decoded from Roon's position, ahead of the music, and each picture comes when its sound is played", (t) => {
    const { run, started, clock, now } = fakeRun();
    const frames = [];
    const visualiser = new Visualiser((frame) => frames.push(frame), run, now);
    t.after(() => visualiser.stop());
    visualiser.follow("/music/a.flac", 42);
    assert.equal(started[0].args[started[0].args.indexOf("-ss") + 1], "42");
    assert.ok(started[0].args.includes("/music/a.flac") && !started[0].args.includes("-re"));

    // Ten frames are decoded at once, in two pieces: none is drawn before its sound is played.
    const bytes = sound(10);
    started[0].stdout.emit("data", bytes.subarray(0, 1000));
    started[0].stdout.emit("data", bytes.subarray(1000));
    visualiser.draw();
    assert.equal(frames.length, 0);

    clock.ms = FRAME_MS * 1.5;
    visualiser.draw();
    assert.equal(frames.length, 1);
    assert.equal(frames[0].levels[0], levelOf(0));

    // Drawing again at the same moment gives nothing new.
    visualiser.draw();
    assert.equal(frames.length, 1);

    // After a hold-up, the frames whose sound has gone by are left out.
    clock.ms = FRAME_MS * 5.5;
    visualiser.draw();
    assert.equal(frames.length, 2);
    assert.equal(frames[1].levels[0], levelOf(4));
});

test("a decoder that starts late catches up: the picture is the one of the sound played now", (t) => {
    const { run, started, clock, now } = fakeRun();
    const frames = [];
    const visualiser = new Visualiser((frame) => frames.push(frame), run, now);
    t.after(() => visualiser.stop());
    visualiser.follow("/music/a.flac", 0);
    clock.ms = FRAME_MS * 8.5;
    visualiser.draw();
    assert.equal(frames.length, 0);
    started[0].stdout.emit("data", sound(20));
    visualiser.draw();
    assert.equal(frames[0].levels[0], levelOf(7));
});

test("the decoder waits when two seconds of sound are ready, and goes on as the music uses them", (t) => {
    const { run, started, clock, now } = fakeRun();
    const visualiser = new Visualiser(() => {}, run, now);
    t.after(() => visualiser.stop());
    visualiser.follow("/music/a.flac", 0);
    started[0].stdout.emit("data", sound(30));
    assert.ok(!started[0].stdout.paused);
    started[0].stdout.emit("data", sound(30));
    assert.ok(started[0].stdout.paused);
    clock.ms = FRAME_MS * 30;
    visualiser.draw();
    assert.ok(!started[0].stdout.paused);
});

test("Roon's seconds set the picture on the sound: a second told earlier than expected moves it forward", (t) => {
    const { run, started, clock, now } = fakeRun();
    const visualiser = new Visualiser(() => {}, run, now);
    t.after(() => visualiser.stop());
    // Started in the middle of second 10.
    visualiser.follow("/music/a.flac", 10);
    clock.ms = 400;
    visualiser.follow("/music/a.flac", 11);
    assert.equal(visualiser.position(), 11);
    // A second told late changes nothing.
    clock.ms = 1500;
    visualiser.follow("/music/a.flac", 12);
    assert.equal(visualiser.position(), 12.1);
    assert.equal(started.length, 1);
});

test("a position told before its sound, as after a seek, is put right by the seconds that follow", (t) => {
    const { run, started, clock, now } = fakeRun();
    const visualiser = new Visualiser(() => {}, run, now);
    t.after(() => visualiser.stop());
    // Roon tells the place it seeks to at once; the sound only starts about half a second later.
    visualiser.follow("/music/a.flac", 10);
    clock.ms = 1470;
    visualiser.follow("/music/a.flac", 11);
    clock.ms = 2480;
    visualiser.follow("/music/a.flac", 12);
    // Two late seconds may be chance.
    assert.equal(visualiser.position(), 12.48);
    clock.ms = 3470;
    visualiser.follow("/music/a.flac", 13);
    // Three in a row are not: the least late of them is the true one.
    assert.equal(visualiser.position(), 13);
    assert.equal(started.length, 1);
});

test("the decoding goes on while Roon's position follows it, and starts again after a seek or another track", (t) => {
    const { run, started, now } = fakeRun();
    const visualiser = new Visualiser(() => {}, run, now);
    t.after(() => visualiser.stop());
    visualiser.follow("/music/a.flac", 10);
    visualiser.follow("/music/a.flac", 11);
    assert.equal(started.length, 1);

    visualiser.follow("/music/a.flac", 90);
    assert.equal(started.length, 2);
    assert.ok(started[0].killed);

    visualiser.follow("/music/b.flac", 0);
    assert.equal(started.length, 3);
});

test("without a file the pictures stop, and the page is told", () => {
    const { run, started, clock, now } = fakeRun();
    const frames = [];
    const visualiser = new Visualiser((frame) => frames.push(frame), run, now);
    visualiser.follow("/music/a.flac", 0);
    assert.ok(visualiser.running);
    visualiser.follow(null, 0);
    assert.ok(started[0].killed);
    assert.ok(!visualiser.running);
    assert.deepEqual(frames, [null]);

    // The end of the file stops them too, once what was decoded is drawn.
    visualiser.follow("/music/a.flac", 0);
    started[1].stdout.emit("data", sound(2));
    started[1].emit("close");
    assert.ok(visualiser.running);
    clock.ms += FRAME_MS * 5;
    visualiser.draw();
    assert.ok(!visualiser.running);
    assert.equal(frames[frames.length - 1], null);
});

test("a decoder that does not listen to a polite request to stop is stopped all the same", async () => {
    // ffmpeg waiting to write its sound, which is not read any more, does not end when asked to: this stands in for it.
    let decoder;
    const run = (command, args, options) => {
        decoder = spawn("sh", ["-c", "trap '' TERM; while :; do sleep 0.1; done"], options);
        return decoder;
    };
    const visualiser = new Visualiser(() => {}, run);
    visualiser.follow("/music/a.flac", 0);
    // The shell has to be up, and deaf, before it is told to stop.
    await new Promise((resolve) => setTimeout(resolve, 300));
    const ended = new Promise((resolve) => decoder.on("exit", resolve));
    visualiser.stop();
    const outcome = await Promise.race([ended.then(() => "ended"), new Promise((resolve) => setTimeout(resolve, 2000, "still running"))]);
    if (outcome !== "ended") decoder.kill("SIGKILL");
    assert.equal(outcome, "ended");
});

test("a file in several channels is measured channel by channel, each under the name of its loudspeaker", (t) => {
    const { run, started, clock, now } = fakeRun();
    const frames = [];
    const visualiser = new Visualiser((frame) => frames.push(frame), run, now);
    t.after(() => visualiser.stop());
    visualiser.follow("/music/surround.flac", 0, 6);
    assert.equal(started[0].args[started[0].args.indexOf("-ac") + 1], "6");
    assert.deepEqual(channelNames(6), ["L", "R", "C", "LFE", "Ls", "Rs"]);

    // Two frames of six channels, with sound on the fourth only.
    const bytes = Buffer.alloc(2 * FRAME * 6 * 2);
    for (let index = 0; index < 2 * FRAME; index++) bytes.writeInt16LE(16384, (index * 6 + 3) * 2);
    started[0].stdout.emit("data", bytes);
    clock.ms = FRAME_MS * 1.5;
    visualiser.draw();
    assert.equal(frames[0].levels.length, 6);
    assert.ok(frames[0].levels[3] > 0.8);
    assert.deepEqual(frames[0].levels.filter((level) => level === 0).length, 5);
    assert.equal(frames[0].power.length, 6);
    assert.equal(frames[0].clipped.length, 6);
});

test("so many channels that no meter can be drawn for each are mixed down to two", () => {
    const { run, started, now } = fakeRun();
    const visualiser = new Visualiser(() => {}, run, now);
    visualiser.follow("/music/many.flac", 0, 16);
    assert.equal(started[0].args[started[0].args.indexOf("-ac") + 1], "2");
    assert.deepEqual(channelNames(16), ["L", "R"]);
    visualiser.stop();
});
