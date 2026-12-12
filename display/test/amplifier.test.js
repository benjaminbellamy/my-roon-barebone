"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");

const { soundMode, describeMode, reshapes, setStraight, rearSpeakers, describeRear, silentSpeakers } = require("../amplifier");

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

// What the amplifier answers about its wireless rear loudspeakers, each with its role and its status.
const distribution = (...linked) => ({ response_code: 0, role: "none", mc_surround: { role: "master_multi_main", status: "working",
    slave_info: linked.map(([role, status]) => ({ role: role, status: status })) } });

test("each wireless rear loudspeaker is told to play when the amplifier lists it as working", () => {
    assert.deepEqual(describeRear(distribution(["slave_surround_l", "working"], ["slave_surround_r", "working"])), { left: true, right: true });
    assert.deepEqual(describeRear(distribution(["slave_surround_l", "working"])), { left: true, right: false });
    assert.deepEqual(describeRear(distribution(["slave_surround_l", "working"], ["slave_surround_r", "establishing"])), { left: true, right: false });
    assert.deepEqual(describeRear(distribution()), { left: false, right: false });
});

test("an amplifier that knows no wireless rear loudspeakers has none to tell about", () => {
    assert.equal(describeRear({ response_code: 0, role: "none" }), null);
    assert.throws(() => describeRear({ response_code: 3 }), /code 3/);
});

test("the rear loudspeakers are asked of the amplifier alone", async () => {
    const asked = [];
    const rear = await rearSpeakers("amp.example", async (address) => {
        asked.push(address);
        return { ok: true, json: async () => distribution(["slave_surround_r", "working"]) };
    });
    assert.deepEqual(rear, { left: false, right: true });
    assert.deepEqual(asked, ["http://amp.example/YamahaExtendedControl/v1/dist/getDistributionInfo"]);
});

test("in Straight and Direct, the loudspeakers of the channels the music lacks stay silent", () => {
    assert.deepEqual(silentSpeakers("Straight", ["L", "R"]), { centre: true, rear: true });
    assert.deepEqual(silentSpeakers("Direct", ["L", "R"]), { centre: true, rear: true });
    assert.deepEqual(silentSpeakers("Straight", ["L", "R", "C", "LFE", "Ls", "Rs"]), { centre: false, rear: false });
    assert.deepEqual(silentSpeakers("Straight", ["L", "R", "Ls", "Rs"]), { centre: true, rear: false });
});

test("a mode that spreads the sound, or music whose channels are not known, leaves no loudspeaker silent", () => {
    assert.deepEqual(silentSpeakers("7ch Stereo", ["L", "R"]), { centre: false, rear: false });
    assert.deepEqual(silentSpeakers("Straight", null), { centre: false, rear: false });
    assert.deepEqual(silentSpeakers(null, ["L", "R"]), { centre: false, rear: false });
});
