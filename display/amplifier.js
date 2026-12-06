/*
 * The sound mode of the amplifier: how it spreads what it receives over its
 * loudspeakers. Roon does not know it; an amplifier of the MusicCast family
 * tells it over the local network, to who asks.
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

module.exports = { soundMode, describeMode, reshapes, setStraight };
