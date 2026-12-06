/*
 * Wikimedia Commons: the address, the author and the licence of pictures.
 */

"use strict";

const API = "https://commons.wikimedia.org/w/api.php";
// Wide enough for a tile of two squares on a 4K screen.
const WIDTH = 1920;
const SHOWN = /^image\/(jpeg|png|svg\+xml)$/;

// The author is given as HTML, often a link.
function withoutMarkup(html) {
    return html.replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();
}

/*
 * wanted: [ { file, score, caption } ] as wikidata.pictures() gives them.
 * Resolves with picture items; a file that Commons does not know is left out.
 */
async function items(get, wanted, signal) {
    if (!wanted.length) return [];
    const titles = wanted.map((picture) => "File:" + picture.file);
    const answer = await get(API + "?action=query&titles=" + encodeURIComponent(titles.join("|")) +
        "&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=" + WIDTH +
        "&iiextmetadatafilter=Artist|LicenseShortName&format=json&formatversion=2", signal);

    // Commons answers with its own spelling of each title ("_" becomes " ").
    const spelled = {};
    for (const change of answer.query.normalized || []) spelled[change.to] = change.from;

    const found = [];
    for (const page of answer.query.pages) {
        const info = page.imageinfo && page.imageinfo[0];
        if (!info || !SHOWN.test(info.mime)) continue;
        const asked = wanted[titles.indexOf(spelled[page.title] || page.title)];
        // A file that is a redirect comes back under another name: without what was asked there is no caption.
        if (!asked) continue;
        const meta  = info.extmetadata || {};
        found.push({
            kind: "picture", score: asked.score, caption: asked.caption,
            url: info.thumburl, width: info.thumbwidth, height: info.thumbheight,
            author:  meta.Artist ? withoutMarkup(meta.Artist.value) : "",
            licence: meta.LicenseShortName ? meta.LicenseShortName.value : "",
            source: "Wikimedia Commons", link: info.descriptionurl,
        });
    }
    return found;
}

module.exports = { items, withoutMarkup };
