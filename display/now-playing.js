/*
 * Turns a zone, as Roon describes it, into what the page shows.
 */

"use strict";

/*
 * Returns:
 *   {
 *     state:  "playing" | "paused" | "loading" | "stopped",
 *     track:  { title, artists, album, length, position, image_key, artist_image_keys } or null,
 *     volume: { value, min, max, muted } or null,
 *   }
 * or null when there is no zone.
 */
function describeZone(zone) {
    if (!zone) return null;

    let track = null;
    if (zone.now_playing) {
        const lines = zone.now_playing.three_line;
        track = {
            title:    lines.line1,
            artists:  lines.line2 || "",
            album:    lines.line3 || "",
            // Roon gives no length for a radio stream, and no position while a track loads.
            length:   zone.now_playing.length || 0,
            position: zone.now_playing.seek_position || 0,
            image_key:         zone.now_playing.image_key || null,
            artist_image_keys: zone.now_playing.artist_image_keys || [],
        };
    }

    // A zone has a volume only when one of its outputs has a volume control.
    let volume = null;
    const output = (zone.outputs || []).find((candidate) => candidate.volume && typeof candidate.volume.value === "number");
    if (output) {
        volume = {
            value: output.volume.value,
            min:   output.volume.min,
            max:   output.volume.max,
            muted: output.volume.is_muted === true,
        };
    }

    return { state: zone.state, track: track, volume: volume };
}

/*
 * What is sent to the page: the zone, and what the settings ask the page to show.
 */
function describeDisplay(zone, settings) {
    const state = describeZone(zone);
    if (state) {
        state.roon_display = settings.roon_display !== "off";
        state.roon_alone   = settings.roon_display === "all";
        state.roon_queue   = settings.roon_display === "queue";
        state.calm_seconds = settings.calm_seconds;
        state.dim = settings.dim;
        state.saver_minutes = settings.saver_minutes;
        state.stop_minutes  = settings.stop_minutes;
    }
    return state;
}

module.exports = { describeZone, describeDisplay };
