/*
 * Asks web services for JSON, politely: every request names this program, and
 * requests to one host follow each other at the pace that host asks for.
 */

"use strict";

const TIMEOUT_MS = 15000;
// MusicBrainz answers 503 and Wikimedia 429 to a client that goes too fast.
const BUSY = [429, 503];
// Patient: a track lasts minutes, and a lookup given up shows nothing at all.
const RETRY_DELAYS_MS = [2000, 5000, 15000];
const MAX_RETRY_AFTER_S = 60;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/*
 * options:
 *   userAgent  sent with every request
 *   intervals  { host: milliseconds between the starts of two requests }
 *   headers    called with the host; returns the headers that host asks for besides, such as the key of an account
 *   onResult   called with (host, error or null) when a request ends
 *   fetch, sleep  replaced in tests
 *
 * Returns get(url, signal), which resolves with the decoded JSON and rejects
 * with an Error that carries the HTTP status in `status`.
 */
function createClient(options) {
    const fetchImpl = options.fetch || fetch;
    const sleep     = options.sleep || wait;
    const queues    = new Map();

    async function request(url, signal) {
        for (let attempt = 0; ; attempt++) {
            const response = await fetchImpl(url, {
                headers: Object.assign({ "User-Agent": options.userAgent, "Accept": "application/json" },
                    options.headers ? options.headers(new URL(url).host) : {}),
                signal:  signal ? AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]) : AbortSignal.timeout(TIMEOUT_MS),
            });
            if (response.ok) return response.json();
            if (!BUSY.includes(response.status) || attempt >= RETRY_DELAYS_MS.length) {
                const error = new Error("HTTP " + response.status + " from " + new URL(url).host);
                error.status = response.status;
                throw error;
            }
            // The host may say how long to wait.
            const asked = Number(response.headers.get("Retry-After"));
            await sleep(asked > 0 && asked <= MAX_RETRY_AFTER_S ? Math.max(asked * 1000, RETRY_DELAYS_MS[attempt]) : RETRY_DELAYS_MS[attempt]);
        }
    }

    return function get(url, signal) {
        const host     = new URL(url).host;
        const interval = (options.intervals || {})[host] || 0;
        const previous = queues.get(host) || Promise.resolve();

        const result = previous.then(() => {
            // A request given up while it waited is not sent.
            if (signal) signal.throwIfAborted();
            return request(url, signal);
        });
        if (options.onResult) {
            result.then(() => options.onResult(host, null), (error) => {
                // A request given up because the track changed says nothing about the host.
                if (!signal || !signal.aborted) options.onResult(host, error);
            });
        }
        // The next request waits for this one to end, whatever its outcome, then for the interval.
        queues.set(host, result.then(() => sleep(interval), () => sleep(interval)));
        return result;
    };
}

module.exports = { createClient };
