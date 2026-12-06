/*
 * Comparing names that are written differently from one database to another.
 */

"use strict";

/*
 * "Dogs (2018 Remix)" and "Dogs (2018 remix)", "I’m" and "I'm", "Rêvalité"
 * and "Revalite" compare equal.
 */
function plain(text) {
    return text
        .normalize("NFKD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
}

// "Back To Black (Multichannel 7.1 from Atmos)" is the album "Back To Black", and
// "The Dark Side of the Moon · 50th Anniversary · Multichannel" is "The Dark Side of the Moon".
function withoutBrackets(text) {
    return text.replace(/\s*[([][^)\]]*[)\]]/g, "").split(" · ")[0].trim() || text;
}

function sameName(a, b) {
    return plain(withoutBrackets(a)) === plain(withoutBrackets(b));
}

// "A, B and C"
function list(names) {
    if (names.length <= 1) return names.join("");
    return names.slice(0, -1).join(", ") + " and " + names[names.length - 1];
}

module.exports = { plain, withoutBrackets, sameName, list };
