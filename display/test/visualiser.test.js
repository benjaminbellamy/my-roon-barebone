"use strict";

const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { test } = require("node:test");

const { Visualiser, analyse, FRAME, RATE, BANDS } = require("../visualiser");

const tone = (hertz, amplitude) => Float64Array.from({ length: FRAME }, (unused, index) => amplitude * Math.sin(2 * Math.PI * hertz * index / RATE));
const silence = new Float64Array(FRAME);

test("silence is flat, and a full tone fills its meter", () => {
    const quiet = analyse(silence, silence);
    assert.deepEqual(quiet.levels, [0, 0]);
    assert.equal(quiet.bands.length, BANDS);
    assert.ok(quiet.bands.every((band) => band === 0));

    const loud = analyse(tone(1000, 1), silence);
    assert.equal(loud.levels[0], 1);
    assert.equal(loud.levels[1], 0);
    // The mean loudness of a full tone is 3 decibels under its peak, of the 60 that are drawn.
    assert.equal(loud.power[0], 0.95);
    assert.equal(loud.power[1], 0);
});

test("a sound cut at the loudest possible for several samples in a row is told, on its channel", () => {
    const cut = Float64Array.from(tone(200, 3), (sample) => Math.max(-1, Math.min(1, sample)));
    assert.deepEqual(analyse(cut, tone(200, 0.5)).clipped, [true, false]);
    // A full tone only touches the top.
    assert.deepEqual(analyse(tone(1000, 1), silence).clipped, [false, false]);
});

test("a tone shows in the band of its pitch: low on the left, high on the right", () => {
    const loudest = (hertz) => {
        const bands = analyse(tone(hertz, 0.5), tone(hertz, 0.5)).bands;
        return bands.indexOf(Math.max(...bands));
    };
    assert.ok(loudest(100) < loudest(1000));
    assert.ok(loudest(1000) < loudest(5000));
    // Far from the tone there is close to nothing.
    const bands = analyse(tone(1000, 0.5), tone(1000, 0.5)).bands;
    assert.ok(bands[0] < 0.2 && bands[BANDS - 1] < 0.2);
    assert.ok(Math.max(...bands) > 0.8);
});

test("a sound ten times quieter is lower by the same step each time", () => {
    const level = (amplitude) => analyse(tone(1000, amplitude), silence).levels[0];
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
const levelOf = (frame) => analyse(Float64Array.of(1000 * (frame + 1) / 32768), silence.subarray(0, 1)).levels[0];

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
