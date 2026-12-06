"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");

const { soundMode, describeMode, reshapes, setStraight } = require("../amplifier");

const status = (changes) => Object.assign({ response_code: 0, power: "on", sound_program: "straight", direct: false }, changes);

test("the mode is the sound program, written as on the amplifier", () => {
    assert.equal(describeMode(status({})), "Straight");
    assert.equal(describeMode(status({ sound_program: "7ch_stereo" })), "7ch Stereo");
    assert.equal(describeMode(status({ sound_program: "cellar_club" })), "Cellar Club");
});

test("direct goes before the sound program, and an amplifier that is off has no mode", () => {
    assert.equal(describeMode(status({ direct: true, sound_program: "7ch_stereo" })), "Direct");
    assert.equal(describeMode(status({ power: "standby" })), null);
});

test("an answer that is an error is not taken for a mode", async () => {
    assert.throws(() => describeMode({ response_code: 3 }), /code 3/);
    await assert.rejects(soundMode("amp.example", async () => ({ ok: false, status: 404 })), /HTTP 404/);
});

test("the amplifier is asked for the status of its main zone", async () => {
    let asked = null;
    const mode = await soundMode("amp.example", async (url) => {
        asked = url;
        return { ok: true, json: async () => status({ sound_program: "2ch_stereo" }) };
    });
    assert.equal(asked, "http://amp.example/YamahaExtendedControl/v1/main/getStatus");
    assert.equal(mode, "2ch Stereo");
});

test("only a mode that spreads the sound differently is to be changed for music in several channels", () => {
    assert.ok(reshapes("7ch Stereo"));
    assert.ok(reshapes("Cellar Club"));
    assert.ok(!reshapes("Straight"));
    // Direct was chosen on purpose, and plays the channels as recorded too.
    assert.ok(!reshapes("Direct"));
    assert.ok(!reshapes(null));
});

test("the amplifier is asked for Straight, and its refusal is an error", async () => {
    let asked = null;
    await setStraight("amp.example", async (url) => {
        asked = url;
        return { ok: true, json: async () => ({ response_code: 0 }) };
    });
    assert.equal(asked, "http://amp.example/YamahaExtendedControl/v1/main/setSoundProgram?program=straight");
    await assert.rejects(setStraight("amp.example", async () => ({ ok: true, json: async () => ({ response_code: 4 }) })), /code 4/);
});
