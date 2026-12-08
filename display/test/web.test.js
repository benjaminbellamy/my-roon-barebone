"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");

const { createDisplayServer } = require("../web");

const KEY = "8b18bce33dfffdbc64a8df473c0c85d8";

async function withServer(getImage, run) {
    const display = createDisplayServer(getImage);
    await new Promise((resolve) => display.server.listen(0, "127.0.0.1", resolve));
    const base = "http://127.0.0.1:" + display.server.address().port;
    try {
        await run(base, display);
    } finally {
        display.server.closeAllConnections();
        await new Promise((resolve) => display.server.close(resolve));
    }
}

// Reads events from the stream until `count` have arrived.
async function readEvents(base, count, afterFirst) {
    const response = await fetch(base + "/events");
    assert.equal(response.headers.get("content-type"), "text/event-stream");
    const reader = response.body.getReader();
    const events = [];
    let text = "";
    while (events.length < count) {
        const { value } = await reader.read();
        text += Buffer.from(value).toString();
        let end;
        while ((end = text.indexOf("\n\n")) >= 0) {
            events.push(JSON.parse(text.slice(0, end).replace(/^data: /, "")));
            text = text.slice(end + 2);
            if (events.length === 1 && afterFirst) afterFirst();
        }
    }
    await reader.cancel();
    return events;
}

test("the page and its files are served", async () => {
    await withServer(() => {}, async (base) => {
        const page = await fetch(base + "/");
        assert.equal(page.status, 200);
        assert.match(await page.text(), /<script src="\/display\.js">/);
        assert.equal((await fetch(base + "/display.css")).headers.get("content-type"), "text/css; charset=utf-8");
        assert.equal((await fetch(base + "/display.js")).status, 200);
        assert.equal((await fetch(base + "/palette.js")).status, 200);
        assert.equal((await fetch(base + "/sphere.js")).status, 200);
        assert.equal((await fetch(base + "/roon-display.svg")).headers.get("content-type"), "image/svg+xml");

        // The settings page can be installed as an application: its manifest names icons that are served.
        const manifest = await fetch(base + "/manifest.webmanifest");
        assert.equal(manifest.headers.get("content-type"), "application/manifest+json");
        const described = await manifest.json();
        assert.equal(described.start_url, "/settings");
        assert.equal(described.display, "standalone");
        for (const icon of described.icons) {
            const served = await fetch(base + icon.src);
            assert.equal(served.status, 200);
            assert.equal(served.headers.get("content-type"), icon.type);
        }
    });
});

test("nothing else is served, whatever the path", async () => {
    await withServer(() => {}, async (base) => {
        for (const path of ["/app.js", "/../app.js", "/%2e%2e/package.json", "/public/index.html", "/image/../../etc/passwd", "/image/short"]) {
            assert.equal((await fetch(base + path)).status, 404, path);
        }
        assert.equal((await fetch(base + "/", { method: "POST" })).status, 405);
    });
});

test("a page that opens gets the last state, then each new one", async () => {
    await withServer(() => {}, async (base, display) => {
        display.publish({ state: "playing", track: { title: "First" } });
        const events = await readEvents(base, 2, () => display.publish({ state: "paused", track: { title: "First" } }));
        assert.deepEqual(events.map((event) => event.state), ["playing", "paused"]);
    });
});

test("a page that opens before anything is known gets null", async () => {
    await withServer(() => {}, async (base) => {
        assert.deepEqual(await readEvents(base, 1), [null]);
    });
});

test("a cover is fetched from Roon by its key", async () => {
    const asked = [];
    const getImage = (key, callback) => { asked.push(key); callback(false, "image/jpeg", Buffer.from("picture")); };
    await withServer(getImage, async (base) => {
        const response = await fetch(base + "/image/" + KEY);
        assert.equal(response.status, 200);
        assert.equal(response.headers.get("content-type"), "image/jpeg");
        assert.equal(await response.text(), "picture");
        assert.deepEqual(asked, [KEY]);
    });
});

test("a cover Roon does not give is an error, not an empty picture", async () => {
    await withServer((key, callback) => callback("NotFound"), async (base) => {
        assert.equal((await fetch(base + "/image/" + KEY)).status, 502);
    });
});

// Reads the raw text of the stream until it contains `count` events.
async function readRaw(base, count) {
    const reader = (await fetch(base + "/events")).body.getReader();
    let text = "";
    while (text.split("\n\n").length <= count) text += Buffer.from((await reader.read()).value).toString();
    await reader.cancel();
    return text.split("\n\n").slice(0, count);
}

test("a named event is sent under its name, and again to a page that opens later", async () => {
    await withServer(() => {}, async (base, display) => {
        display.publish({ text: { text: "A fact." }, picture: null }, "shown");
        display.publish({ state: "playing" });
        const events = await readRaw(base, 2);
        assert.deepEqual(events, [
            'data: {"state":"playing"}',
            'event: shown\ndata: {"text":{"text":"A fact."},"picture":null}',
        ]);
    });
});

// An admin that keeps one setting and refuses values that are not numbers.
function fakeAdmin() {
    const admin = {
        value: 1,
        state: () => ({ settings: { value: admin.value } }),
        change: (changes) => {
            if (typeof changes.value !== "number") throw new Error("value must be a number");
            admin.value = changes.value;
        },
    };
    return admin;
}

async function withAdmin(run) {
    const admin = fakeAdmin();
    const display = createDisplayServer(() => {}, admin);
    await new Promise((resolve) => display.server.listen(0, "127.0.0.1", resolve));
    try {
        await run("http://127.0.0.1:" + display.server.address().port, admin);
    } finally {
        display.server.closeAllConnections();
        await new Promise((resolve) => display.server.close(resolve));
    }
}

const post = (base, body, type) => fetch(base + "/settings/change", { method: "POST", headers: { "Content-Type": type || "application/json" }, body: body });

test("the settings page is served, with the state it shows", async () => {
    await withAdmin(async (base) => {
        assert.match(await (await fetch(base + "/settings")).text(), /<script src="\/settings\.js">/);
        assert.equal((await fetch(base + "/settings.js")).status, 200);
        assert.equal((await fetch(base + "/icon.svg")).headers.get("content-type"), "image/svg+xml");
        assert.deepEqual(await (await fetch(base + "/settings/state")).json(), { settings: { value: 1 } });
    });
});

test("a change of settings is applied and the new state comes back", async () => {
    await withAdmin(async (base, admin) => {
        const response = await post(base, JSON.stringify({ value: 7 }));
        assert.equal(response.status, 200);
        assert.deepEqual(await response.json(), { settings: { value: 7 } });
        assert.equal(admin.value, 7);
    });
});

test("a refused change says why and changes nothing", async () => {
    await withAdmin(async (base, admin) => {
        const refused = await post(base, JSON.stringify({ value: "seven" }));
        assert.equal(refused.status, 400);
        assert.deepEqual(await refused.json(), { error: "value must be a number" });
        assert.equal((await post(base, "not json")).status, 400);
        assert.equal((await post(base, "[1]")).status, 400);
        assert.equal((await post(base, "null")).status, 400);
        assert.equal(admin.value, 1);
    });
});

test("settings are only accepted as JSON, and in a small amount", async () => {
    await withAdmin(async (base, admin) => {
        // What a form on another website could send.
        assert.equal((await post(base, JSON.stringify({ value: 7 }), "text/plain")).status, 415);
        assert.equal((await post(base, "value=7", "application/x-www-form-urlencoded")).status, 415);
        assert.equal((await post(base, JSON.stringify({ value: 7, padding: "x".repeat(20000) }))).status, 413);
        assert.equal(admin.value, 1);
    });
});

test("the first address of the settings page leads to the new one", async () => {
    await withAdmin(async (base) => {
        const response = await fetch(base + "/admin", { redirect: "manual" });
        assert.equal(response.status, 301);
        assert.equal(response.headers.get("location"), "/settings");
    });
});
