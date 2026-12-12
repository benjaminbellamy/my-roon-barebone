/*
 * The small drawings of the bottom row. Each is drawn in a square of 24 units
 * and takes the colour of the text around it.
 */

"use strict";

(function() {

const SVG = "http://www.w3.org/2000/svg";

const DRAWINGS = {
    // A shelf of records: the music comes from the library.
    library: '<path d="M5 4v16"/><path d="M9 4v16"/><path d="M13 5l5 15"/><path d="M3 20h18"/>',
    // A cloud: the music comes from a streaming service.
    stream: '<path d="M7 18a4 4 0 0 1-.6-7.950A6 6 0 0 1 18 9.500a4.250 4.250 0 0 1 0 8.500z"/>',
    // A sheet with a folded corner: the format of the file.
    file:   '<path d="M6 3h8l5 5v13H6z"/><path d="M14 3v5h5"/>',
    // Steps: how finely each sample is measured.
    bits:   '<path d="M3 19h4v-4h4v-4h4V7h4V4"/>',
    // A wave: how many samples a second.
    rate:   '<path d="M2 12c2.5-9 5-9 7.5 0s5 9 7.5 0 2.500-4.500 5-4.500"/>',
    // A single bit: DSD.
    dsd:    '<path d="M3 17h3V7h3v10h2V7h5v10h2V7h3"/>',
    // What is played is not what is sent to the output.
    arrow:  '<path d="M4 12h15"/><path d="M14 7l5 5-5 5"/>',
    // A listener in the sound of loudspeakers all around: the sound mode of the amplifier.
    mode:   '<circle class="solid" cx="12" cy="12" r="2"/><path d="M8 8a5.700 5.700 0 0 0 0 8"/><path d="M16 8a5.700 5.700 0 0 1 0 8"/><path d="M5 5a10 10 0 0 0 0 14"/><path d="M19 5a10 10 0 0 1 0 14"/>',
    // What the zone does, as Roon tells it.
    playing: '<path class="solid" d="M7 5l12 7-12 7z"/>',
    paused:  '<path class="solid" d="M6 5h4v14H6z"/><path class="solid" d="M14 5h4v14h-4z"/>',
    stopped: '<path class="solid" d="M6 6h12v12H6z"/>',
    // A turn that is not finished: the track is being fetched.
    loading: '<path d="M12 4a8 8 0 1 0 8 8"/>',
    volume: '<path class="solid" d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 9a4 4 0 0 1 0 6"/><path d="M18.500 6.500a8 8 0 0 1 0 11"/>',
    muted:  '<path class="solid" d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 9l5 6"/><path d="M21 9l-5 6"/>',
};

// Where each loudspeaker stands around the listener, seen from above; the last one of "5.1" and "7.1" is the subwoofer.
const SPEAKERS = {
    1: [ [12, 5] ],
    2: [ [5, 6], [19, 6] ],
    6: [ [5, 6], [19, 6], [12, 4], [4, 19], [20, 19], [7, 11] ],
    8: [ [5, 6], [19, 6], [12, 4], [3, 13], [21, 13], [6, 20], [18, 20], [7, 9] ],
};
const SUBWOOFER_FROM = 6;
// The listener is a head and shoulders in a thin outline, so that it is not taken for one more loudspeaker.
const LISTENER = '<g stroke-width="1"><circle cx="12" cy="12.500" r="1.200"/><path d="M9.200 16.500a2.800 2.800 0 0 1 5.600 0"/></g>';

function svg(content) {
    const icon = document.createElementNS(SVG, "svg");
    icon.setAttribute("viewBox", "0 0 24 24");
    icon.setAttribute("class", "icon");
    icon.innerHTML = content;
    return icon;
}

// name: one of the drawings above.
function icon(name) {
    return svg(DRAWINGS[name]);
}

// The loudspeakers of a layout of that many channels, or null for a layout that has no drawing.
function speakers(channels) {
    const places = SPEAKERS[channels];
    if (!places) return null;
    let content = LISTENER;
    places.forEach(([x, y], index) => {
        const subwoofer = channels >= SUBWOOFER_FROM && index === places.length - 1;
        content += subwoofer
            ? '<rect class="solid" x="' + (x - 1.5) + '" y="' + (y - 1.5) + '" width="3" height="3"/>'
            : '<circle class="solid" cx="' + x + '" cy="' + y + '" r="2"/>';
    });
    return svg(content);
}

// The loudspeakers around the listener. The three in front and the subwoofer are wired; each of the two
// wireless ones behind is a dot when it is linked, a cross when it is not, whatever is played.
// silent: { centre, rear }, the loudspeakers that the music leaves silent: they are drawn dim.
function rear(left, right, silent) {
    const front = SPEAKERS[6].slice(0, 3).map(([x, y], index) =>
        '<circle class="solid' + (index === 2 && silent.centre ? " idle" : "") + '" cx="' + x + '" cy="' + y + '" r="2"/>').join("");
    const one = (x, linked) => linked
        ? '<circle class="solid' + (silent.rear ? " idle" : "") + '" cx="' + x + '" cy="19" r="2"/>'
        : '<path class="lost" d="M' + (x - 2) + ' 17l4 4"/><path class="lost" d="M' + (x + 2) + ' 17l-4 4"/>';
    const [x, y] = SPEAKERS[6][5];
    const subwoofer = '<rect class="solid" x="' + (x - 1.5) + '" y="' + (y - 1.5) + '" width="3" height="3"/>';
    return svg(LISTENER + front + subwoofer + one(4, left) + one(20, right));
}

window.Icons = { icon, speakers, rear };

})();
