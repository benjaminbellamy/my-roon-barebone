"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");

const { createClient } = require("../fetch-json");

const answer = (status, body, headers) => ({ ok: status === 200, status: status, json: async () => body, headers: new Headers(headers) });

function client(responses, intervals) {
    const log = [];
    const get = createClient({
        userAgent: "test-agent/1.0 ( https://example.org )",
        intervals: intervals || {},
        fetch: async (url, options) => {
            log.push({ fetch: url, headers: options.headers });
            return responses.shift();
        },
        sleep: async (ms) => { log.push({ sleep: ms }); },
    });
    return { get, log };
}

test("every request names the program", async () => {
    const { get, log } = client([answer(200, { ok: true })]);
    assert.deepEqual(await get("https://one.example/a"), { ok: true });
    assert.equal(log[0].headers["User-Agent"], "test-agent/1.0 ( https://example.org )");
});

test("requests to one host follow each other, with the pause that host asks for", async () => {
    const { get, log } = client([answer(200, 1), answer(200, 2), answer(200, 3)], { "slow.example": 1100 });
    const results = await Promise.all([get("https://slow.example/a"), get("https://slow.example/b"), get("https://other.example/c")]);
    assert.deepEqual(results.sort(), [1, 2, 3]);

    const slow = log.filter((entry) => entry.sleep === 1100 || (entry.fetch && entry.fetch.includes("slow.example")));
    assert.deepEqual(slow.map((entry) => entry.fetch || entry.sleep), ["https://slow.example/a", 1100, "https://slow.example/b", 1100]);
});

test("a host that says it is busy is asked again, three times at most, each time later", async () => {
    const { get, log } = client([answer(503), answer(429), answer(200, "third time")]);
    assert.equal(await get("https://busy.example/a"), "third time");
    assert.equal(log.filter((entry) => entry.fetch).length, 3);
    assert.deepEqual(log.filter((entry) => entry.sleep).map((entry) => entry.sleep), [2000, 5000]);

    const still = client([answer(503), answer(503), answer(503), answer(503)]);
    await assert.rejects(still.get("https://busy.example/a"), { message: "HTTP 503 from busy.example", status: 503 });
    assert.equal(still.log.filter((entry) => entry.fetch).length, 4);
});

test("the wait a busy host asks for is respected, within reason", async () => {
    const { get, log } = client([answer(503, null, { "Retry-After": "10" }), answer(503, null, { "Retry-After": "3600" }), answer(200, "done")]);
    assert.equal(await get("https://busy.example/a"), "done");
    assert.deepEqual(log.filter((entry) => entry.sleep).map((entry) => entry.sleep), [10000, 5000]);
});

test("another error is reported at once, with its status", async () => {
    const { get, log } = client([answer(404)]);
    await assert.rejects(get("https://one.example/missing"), { status: 404 });
    assert.equal(log.filter((entry) => entry.fetch).length, 1);
});

test("a failed request does not block the next ones to the same host", async () => {
    const { get } = client([answer(404), answer(200, "next")]);
    await assert.rejects(get("https://one.example/a"));
    assert.equal(await get("https://one.example/b"), "next");
});

test("a request given up while it waits is not sent", async () => {
    const { get, log } = client([answer(200, 1)], { "slow.example": 1100 });
    const controller = new AbortController();
    const first  = get("https://slow.example/a");
    const second = get("https://slow.example/b", controller.signal);
    controller.abort();
    await first;
    await assert.rejects(second, { name: "AbortError" });
    assert.equal(log.filter((entry) => entry.fetch).length, 1);
});

test("the outcome of each request is reported, by host", async () => {
    const results = [];
    const get = createClient({
        userAgent: "test-agent/1.0",
        fetch: async (url) => (url.includes("down") ? answer(500) : answer(200, {})),
        sleep: async () => {},
        onResult: (host, error) => results.push(host + ": " + (error ? error.message : "ok")),
    });
    await get("https://up.example/a");
    await assert.rejects(get("https://down.example/a"));
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(results, ["up.example: ok", "down.example: HTTP 500 from down.example"]);
});

test("a host that asks for a key gets it, and the other hosts do not", async () => {
    const log = [];
    const get = createClient({
        userAgent: "test-agent/1.0 ( https://example.org )",
        headers: (host) => (host === "keyed.example" ? { Authorization: "token=abc" } : {}),
        fetch: async (url, options) => {
            log.push(options.headers);
            return answer(200, {});
        },
    });
    await get("https://keyed.example/a");
    await get("https://open.example/a");
    assert.equal(log[0].Authorization, "token=abc");
    assert.equal(log[0]["User-Agent"], "test-agent/1.0 ( https://example.org )");
    assert.equal("Authorization" in log[1], false);
});
