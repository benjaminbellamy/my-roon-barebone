/*
 * The colours of the page, taken from the album cover.
 *
 * The background is always dark, whatever the cover: the page is shown for
 * hours on a TV in a living room. It takes the hue most present in the cover,
 * and the dim text is adjusted until it is readable on it. No colour of the
 * cover is used at full strength: a vivid one, a yellow for instance, was ugly
 * as text.
 *
 * Used by the page and, for its tests, by Node.js.
 */

"use strict";

(function() {

const HUE_BINS = 12;
// Below this saturation, or outside these lightnesses, a pixel is grey, black or white: it has no hue to give.
const MIN_SATURATION = 0.2;
const MIN_LIGHTNESS  = 0.12;
const MAX_LIGHTNESS  = 0.9;
// Contrast asked between text and what is behind it (WCAG, normal text).
const MIN_CONTRAST = 4.5;
// How many colours are kept for what is drawn in light, and the share of the coloured pixels a hue needs to be one.
const LIGHTS      = 3;
const LIGHT_SHARE = 0.08;

function toHsl([r, g, b]) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (max + min) / 2;
    if (max === min) return [0, 0, l];
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    let h;
    if (max === r)      h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else                h = ((r - g) / d + 4) / 6;
    return [h, s, l];
}

function toRgb([h, s, l]) {
    const channel = (t) => {
        t = (t + 1) % 1;
        const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
        const p = 2 * l - q;
        if (t < 1 / 6) return p + (q - p) * 6 * t;
        if (t < 1 / 2) return q;
        if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
        return p;
    };
    return [channel(h + 1 / 3), channel(h), channel(h - 1 / 3)].map((value) => Math.round(value * 255));
}

function luminance(rgb) {
    const [r, g, b] = rgb.map((value) => {
        value /= 255;
        return value <= 0.03928 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
    const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y);
    return (light + 0.05) / (dark + 0.05);
}

const hex = (rgb) => "#" + rgb.map((value) => value.toString(16).padStart(2, "0")).join("");

// The colour is made lighter, step by step, until it can be read on the background.
function readableOn(background, hsl) {
    let [h, s, l] = hsl;
    while (contrast(toRgb([h, s, l]), background) < MIN_CONTRAST && l < 1) l = Math.min(1, l + 0.02);
    return toRgb([h, s, l]);
}

/*
 * pixels: [ [r, g, b], ... ], a small version of the cover.
 * Returns { background, tile, text, dim } as "#rrggbb", and { lights }, three
 * of them: the colours of the cover at full strength, for what is drawn in
 * light and is not read.
 */
function palette(pixels) {
    // The pixels that have a hue, sorted by hue.
    const bins = Array.from({ length: HUE_BINS }, () => ({ count: 0, hue: 0, saturation: 0 }));
    for (const pixel of pixels) {
        const [h, s, l] = toHsl(pixel);
        if (s < MIN_SATURATION || l < MIN_LIGHTNESS || l > MAX_LIGHTNESS) continue;
        const bin = bins[Math.min(HUE_BINS - 1, Math.floor(h * HUE_BINS))];
        bin.count++;
        bin.hue += h;
        bin.saturation += s;
    }
    const coloured = bins.filter((bin) => bin.count > 0);
    const total    = coloured.reduce((sum, bin) => sum + bin.count, 0);

    // A cover in black and white, or nearly: a neutral page.
    if (total < pixels.length * 0.03) {
        const background = toRgb([0, 0, 0.07]);
        return {
            background: hex(background), tile: hex(toRgb([0, 0, 0.12])),
            text: hex(toRgb([0, 0, 0.95])), dim: hex(readableOn(background, [0, 0, 0.6])),
            lights: [0.95, 0.74, 0.56].map((lightness) => hex(toRgb([0, 0, lightness]))),
        };
    }

    const dominant = coloured.reduce((best, bin) => (bin.count > best.count ? bin : best));
    const hue = dominant.hue / dominant.count;
    // A cover that is all colour gives a tinted page, a cover with a touch of colour a nearly neutral one.
    const tint = Math.min(0.45, (dominant.saturation / dominant.count) * Math.min(1, 3 * dominant.count / pixels.length));

    // The hues most present, each bright enough to shine on the dark page. A cover of one hue gives it in three lights.
    const present = coloured.filter((bin) => bin.count >= total * LIGHT_SHARE).sort((a, b) => b.count - a.count).slice(0, LIGHTS);
    const lights  = Array.from({ length: LIGHTS }, (unused, index) => {
        const bin = present[index % present.length];
        const again = Math.floor(index / present.length);
        return hex(toRgb([bin.hue / bin.count, Math.max(0.6, bin.saturation / bin.count), 0.62 + 0.12 * again]));
    });

    const background = toRgb([hue, tint, 0.08]);
    return {
        lights:     lights,
        background: hex(background),
        tile:       hex(toRgb([hue, tint, 0.14])),
        text:       hex(toRgb([hue, 0.12, 0.95])),
        dim:        hex(readableOn(background, [hue, 0.15, 0.62])),
    };
}

const exported = { palette, contrast, toHsl, toRgb };
if (typeof module !== "undefined") module.exports = exported;
else window.Palette = exported;

})();
