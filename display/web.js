/*
 * The web server of the display: the page, its files, the covers, a stream of
 * events that tells the page what is playing, and the settings page.
 */

"use strict";

const fs   = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const PUBLIC_DIR = path.join(__dirname, "public");

// The only files served. Anything else is refused: no path is built from a request.
const FILES = {
    "/":            { file: "index.html",  type: "text/html; charset=utf-8" },
    "/display.css": { file: "display.css", type: "text/css; charset=utf-8" },
    "/display.js":  { file: "display.js",  type: "text/javascript; charset=utf-8" },
    "/palette.js":  { file: "palette.js",  type: "text/javascript; charset=utf-8" },
    "/layout.js":   { file: "layout.js",   type: "text/javascript; charset=utf-8" },
    "/icons.js":    { file: "icons.js",    type: "text/javascript; charset=utf-8" },
    "/sphere.js":   { file: "sphere.js",   type: "text/javascript; charset=utf-8" },
    "/icon.svg":    { file: "icon.svg",    type: "image/svg+xml" },
    "/roon-display.svg": { file: "roon-display.svg", type: "image/svg+xml" },
    "/settings":    { file: "settings.html", type: "text/html; charset=utf-8" },
    "/settings.js": { file: "settings.js",   type: "text/javascript; charset=utf-8" },
    // What a phone needs to install the settings page as an application.
    "/manifest.webmanifest": { file: "manifest.webmanifest", type: "application/manifest+json" },
    "/icon-192.png": { file: "icon-192.png", type: "image/png" },
    "/icon-512.png": { file: "icon-512.png", type: "image/png" },
};

const IMAGE_PATH = /^\/image\/([0-9a-f]{32})$/;
// Settings are a few short values.
const MAX_BODY_BYTES = 16 * 1024;

function sendJson(response, status, data) {
    response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify(data));
}

/*
 * Reads the changes sent by the settings page and applies them.
 *
 * Only JSON is accepted: a page of another website cannot make a browser send
 * JSON here without this server allowing it, which it never does.
 */
function changeSettings(request, response, admin) {
    if (!/^application\/json\b/.test(request.headers["content-type"] || "")) {
        sendJson(response, 415, { error: "Settings are sent as application/json" });
        return;
    }
    const chunks = [];
    let size = 0;
    request.on("data", (chunk) => {
        size += chunk.length;
        if (size <= MAX_BODY_BYTES) chunks.push(chunk);
    });
    request.on("end", () => {
        if (size > MAX_BODY_BYTES) {
            sendJson(response, 413, { error: "Too much data" });
            return;
        }
        let changes;
        try {
            changes = JSON.parse(Buffer.concat(chunks).toString("utf8"));
            if (changes === null || typeof changes !== "object" || Array.isArray(changes)) throw new Error("Settings are sent as an object");
            admin.change(changes);
        } catch (error) {
            // What was sent is refused, and the page is told why.
            sendJson(response, 400, { error: error.message });
            return;
        }
        sendJson(response, 200, admin.state());
    });
}

/*
 * getImage(image_key, callback(error, content_type, body)) fetches a picture from Roon.
 * admin: { state() gives what the settings page shows, change(changes) applies
 *          new settings or throws an Error that says what is refused }
 *
 * Returns { server, publish }: publish(state) sends the state to every open
 * page, and to each page that opens later. publish(data, name) does the same
 * for another kind of event, which the page receives under that name.
 */
function createDisplayServer(getImage, admin) {
    const pages = new Set();
    let lastState = null;
    const lastNamed = new Map();

    function send(response, state, name) {
        response.write((name ? "event: " + name + "\n" : "") + "data: " + JSON.stringify(state) + "\n\n");
    }

    const server = http.createServer((request, response) => {
        const url = new URL(request.url, "http://localhost").pathname;

        if (request.method === "POST" && url === "/settings/change") {
            changeSettings(request, response, admin);
        } else if (request.method !== "GET") {
            response.writeHead(405).end();
        } else if (url === "/admin") {
            // The address the settings page had first: bookmarks and installed shortcuts still name it.
            response.writeHead(301, { Location: "/settings" }).end();
        } else if (url === "/settings/state") {
            sendJson(response, 200, admin.state());
        } else if (url === "/events") {
            response.writeHead(200, {
                "Content-Type":  "text/event-stream",
                "Cache-Control": "no-store",
            });
            send(response, lastState);
            for (const [name, data] of lastNamed) send(response, data, name);
            pages.add(response);
            request.on("close", () => pages.delete(response));
        } else if (url in FILES) {
            fs.readFile(path.join(PUBLIC_DIR, FILES[url].file), (error, body) => {
                if (error) throw error;
                response.writeHead(200, { "Content-Type": FILES[url].type, "Cache-Control": "no-store" }).end(body);
            });
        } else if (IMAGE_PATH.test(url)) {
            getImage(IMAGE_PATH.exec(url)[1], (error, contentType, body) => {
                if (error) {
                    response.writeHead(502, { "Content-Type": "text/plain" }).end("Roon gave no image: " + error);
                    return;
                }
                // A key always names the same picture.
                response.writeHead(200, { "Content-Type": contentType, "Cache-Control": "max-age=31536000, immutable" }).end(body);
            });
        } else {
            response.writeHead(404).end();
        }
    });

    function publish(state, name) {
        if (name) lastNamed.set(name, state);
        else      lastState = state;
        for (const page of pages) send(page, state, name);
    }

    return { server, publish };
}

module.exports = { createDisplayServer };
