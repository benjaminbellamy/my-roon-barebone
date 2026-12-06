/*
 * Wikipedia: the text of an article, and the passages of it worth showing.
 */

"use strict";

const { stories } = require("./stories");

const API = "https://en.wikipedia.org/w/api.php";

/*
 * title:    the title of the article on the English Wikipedia.
 * mentions, limit: see stories().
 * weight:   added to every score; the article of the song counts more than
 *           the article of its artist.
 */
async function items(get, title, mentions, limit, weight, signal) {
    const answer = await get(API + "?action=query&prop=extracts&explaintext=1&redirects=1&titles=" +
        encodeURIComponent(title) + "&format=json&formatversion=2", signal);
    const page = answer.query.pages[0];
    if (!page.extract) return [];

    const link = "https://en.wikipedia.org/wiki/" + encodeURIComponent(page.title.replace(/ /g, "_"));
    return stories(page.extract, mentions, limit).map((story) => ({
        kind: "text", score: story.score + weight, text: story.text,
        source: "Wikipedia, “" + page.title + "”", link: link, licence: "CC BY-SA 4.0",
    }));
}

module.exports = { items };
