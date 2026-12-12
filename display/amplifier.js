/*
 * The sound mode of the amplifier: how it spreads what it receives over its
 * loudspeakers, and whether its wireless rear loudspeakers are linked. Roon
 * knows neither; an amplifier of the MusicCast family tells them over the
 * local network, to who asks.
 */

"use strict";

const TIMEOUT_MS = 1500;

// "7ch_stereo" as the amplifier names it: "7ch Stereo" as its own screen writes it.
const nameOf = (program) => program.split("_").map((word) => word.replace(/^[a-z]/, (letter) => letter.toUpperCase())).join(" ");

// status: what the amplifier answers. Returns the name of the mode, or null when the amplifier is off.
function describeMode(status) {
    if (status.response_code !== 0) throw new Error("The amplifier answered code " + status.response_code);
    if (status.power !== "on") return null;
    // Direct goes around the sound programs, whichever is chosen.
    if (status.direct) return "Direct";
    return status.sound_program ? nameOf(status.sound_program) : null;
}

// host: the address of the amplifier. Resolves as describeMode() returns.
async function soundMode(host, fetchImpl = fetch) {
    const response = await fetchImpl("http://" + host + "/YamahaExtendedControl/v1/main/getStatus", { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error("HTTP " + response.status + " from the amplifier");
    return describeMode(await response.json());
}

// Whether that mode, as describeMode() names it, spreads the sound over other loudspeakers than those it was recorded for.
const reshapes = (mode) => mode !== null && mode !== "Straight" && mode !== "Direct";

// Asks the amplifier to play each channel on its own loudspeaker, as recorded.
async function setStraight(host, fetchImpl = fetch) {
    const response = await fetchImpl("http://" + host + "/YamahaExtendedControl/v1/main/setSoundProgram?program=straight", { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error("HTTP " + response.status + " from the amplifier");
    const answer = await response.json();
    if (answer.response_code !== 0) throw new Error("The amplifier answered code " + answer.response_code);
}

// A wireless rear loudspeaker that plays, as the amplifier tells it.
const REAR_ROLES   = { left: "slave_surround_l", right: "slave_surround_r" };
const REAR_PLAYING = "working";

/*
 * distribution: what the amplifier answers about the loudspeakers linked to it.
 * Returns { left, right }, whether each wireless rear loudspeaker is linked and
 * plays, or null for an amplifier that knows no wireless rear loudspeakers.
 */
function describeRear(distribution) {
    if (distribution.response_code !== 0) throw new Error("The amplifier answered code " + distribution.response_code);
    const surround = distribution.mc_surround;
    if (!surround) return null;
    const plays = (role) => (surround.slave_info || []).some((linked) => linked.role === role && linked.status === REAR_PLAYING);
    return { left: plays(REAR_ROLES.left), right: plays(REAR_ROLES.right) };
}

// host: the address of the amplifier; the loudspeakers themselves are not asked. Resolves as describeRear() returns.
async function rearSpeakers(host, fetchImpl = fetch) {
    const response = await fetchImpl("http://" + host + "/YamahaExtendedControl/v1/dist/getDistributionInfo", { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error("HTTP " + response.status + " from the amplifier");
    return describeRear(await response.json());
}

const REAR_CHANNELS = ["Ls", "Rs", "Lb", "Rb", "Cs"];

/*
 * mode:  as describeMode() names it, or null when it is not known
 * names: the loudspeaker of each channel of the music (see visualiser.js), or null when they are not known
 *
 * Returns { centre, rear }: whether those loudspeakers stay silent. In Straight
 * and Direct each channel goes to its own loudspeaker, and nothing to the
 * others; any other mode spreads the sound over all of them.
 */
function silentSpeakers(mode, names) {
    if (!names || (mode !== "Straight" && mode !== "Direct")) return { centre: false, rear: false };
    return { centre: !names.includes("C"), rear: !names.some((name) => REAR_CHANNELS.includes(name)) };
}

module.exports = { soundMode, describeMode, reshapes, setStraight, rearSpeakers, describeRear, silentSpeakers };
