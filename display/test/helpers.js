"use strict";

const fs   = require("node:fs");
const path = require("node:path");

const fixture = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", name + ".json"), "utf8"));

/*
 * A web client that answers from recorded answers. routes is a list of
 * [text found in the address, answer]; an answer that is an Error is thrown.
 * The addresses asked are kept in `asked`.
 */
function fakeGet(routes) {
    const get = async (url) => {
        get.asked.push(url);
        const route = routes.find(([part]) => decodeURIComponent(url).includes(part));
        if (!route) {
            const error = new Error("HTTP 404 from test");
            error.status = 404;
            throw error;
        }
        if (route[1] instanceof Error) throw route[1];
        return route[1];
    };
    get.asked = [];
    return get;
}

// The answers recorded on 2026-12-05 for "You Know I'm No Good" by Amy Winehouse.
function recordedRoutes() {
    return [
        ["/ws/2/recording?query=",                               fixture("mb-search")],
        ["/ws/2/recording/",                                     fixture("mb-recording")],
        ["/ws/2/work/",                                          fixture("mb-work")],
        ["/ws/2/artist/",                                        fixture("mb-artist")],
        ["/ws/2/release-group?query=",                           fixture("mb-rg-search")],
        ["/ws/2/release-group/",                                 fixture("mb-release-group")],
        ["ids=Q2472285&props=claims",                            fixture("wd-song")],
        ["ids=Q15897&props=claims",                              fixture("wd-artist")],
        ["props=labels&",                                        fixture("wd-labels")],
        ["titles=You Know I'm No Good",                          fixture("wp-song")],
        ["commons.wikimedia.org",                                fixture("commons-images")],
    ];
}

const TRACK = { title: "You Know I'm No Good", artists: "Amy Winehouse", album: "Back To Black (Multichannel 7.1 from Atmos)", length: 257 };

module.exports = { fixture, fakeGet, recordedRoutes, TRACK };
