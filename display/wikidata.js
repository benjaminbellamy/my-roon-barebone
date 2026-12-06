/*
 * Wikidata: structured facts about an artist, a song or an album, and the
 * names of their pictures on Wikimedia Commons.
 *
 * The page is not a data sheet. Each property below has a score: what few
 * entries have, or what one does not expect, scores high; a place of birth or
 * a producer scores low and is only shown when nothing better waits.
 */

"use strict";

const { plain, list } = require("./text");

const API = "https://www.wikidata.org/w/api.php";
const ENTITIES_PER_REQUEST = 50;
// A sentence listing twenty names is not read on a TV: only the first ones are told.
const MAX_VALUES = 4;

// property: [score, sentence]. {s} is the subject, {v} the values.
const PROPERTIES = {
    P138:  [80, "{s} is named after {v}."],
    P825:  [80, "{s} is dedicated to {v}."],
    P941:  [75, "{s} was inspired by {v}."],
    P144:  [70, "{s} is based on {v}."],
    P547:  [70, "{s} commemorates {v}."],
    P1399: [75, "{s} was convicted of {v}."],
    P1050: [65, "{s} lived with {v}."],
    P509:  [60, "Cause of death of {s}: {v}."],
    P1196: [55, "Manner of death of {s}: {v}."],
    P1449: [65, "{s} is also known as {v}."],
    P742:  [50, "{s} has also used the name {v}."],
    P1477: [45, "The birth name of {s} is {v}."],
    P1038: [60, "{s} is a relative of {v}."],
    P3373: [50, "{s} is a sibling of {v}."],
    P26:   [45, "{s} married {v}."],
    P451:  [45, "{s} was the partner of {v}."],
    P22:   [40, "The father of {s} is {v}."],
    P25:   [40, "The mother of {s} is {v}."],
    P641:  [60, "{s} practised {v}."],
    P1576: [60, "Lifestyle of {s}: {v}."],
    P552:  [55, "Handedness of {s}: {v}."],
    P241:  [60, "{s} served in the {v}."],
    P102:  [55, "{s} was a member of the {v}."],
    P39:   [60, "{s} held the position of {v}."],
    P1441: [55, "{s} can be heard in {v}."],
    P4969: [50, "{s} gave rise to {v}."],
    P921:  [55, "{s} is about {v}."],
    P180:  [50, "{s} depicts {v}."],
    P4647: [50, "{s} was first performed at {v}."],
    P1191: [35, "{s} was first performed on {v}."],
    P737:  [40, "{s} was influenced by {v}."],
    P119:  [45, "{s} is buried at {v}."],
    P20:   [35, "{s} died in {v}."],
    P69:   [35, "{s} studied at {v}."],
    P483:  [40, "{s} was recorded at {v}."],
    P740:  [30, "{s} was formed in {v}."],
    P826:  [25, "{s} is in {v}."],
    P19:   [20, "{s} was born in {v}."],
    P162:  [15, "{s} was produced by {v}."],
};

// Occupations every musician has; any other one is worth telling.
const MUSICAL = /sing|music|song|compos|guitar|bass|drum|pian|keyboard|rapper|vocal|record producer|disc jockey|dj|band|artist|lyric|instrument|conduct|violin|cell|saxophon|trumpet|organ|arranger|audio|performer|recording/;
const OCCUPATION = "P106";

// Pictures: [property, score, caption]
const PICTURES = [
    ["P18",   50, ""],
    ["P1442", 60, "Grave of {s}"],
    ["P109",  45, "Signature of {s}"],
    ["P154",  35, "Logo of {s}"],
];

async function fetchEntities(get, ids, props, signal) {
    const entities = {};
    for (let start = 0; start < ids.length; start += ENTITIES_PER_REQUEST) {
        const answer = await get(API + "?action=wbgetentities&ids=" + ids.slice(start, start + ENTITIES_PER_REQUEST).join("|") +
            "&props=" + props + "&languages=en&sitefilter=enwiki&format=json", signal);
        Object.assign(entities, answer.entities);
    }
    return entities;
}

// The entity with its statements, its English name and its English Wikipedia article.
async function fetchEntity(get, id, signal) {
    return (await fetchEntities(get, [id], "claims|labels|sitelinks", signal))[id];
}

/*
 * The values of a property that are worth showing: not the deprecated ones,
 * and only the preferred ones when some are marked so.
 */
function values(entity, property) {
    const statements = (entity.claims[property] || [])
        .filter((statement) => statement.rank !== "deprecated" && statement.mainsnak.snaktype === "value");
    const preferred = statements.filter((statement) => statement.rank === "preferred");
    return (preferred.length ? preferred : statements).map((statement) => statement.mainsnak.datavalue);
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// Text of a value, or null when it needs the name of another entity (see names).
function render(value, names) {
    switch (value.type) {
    case "wikibase-entityid":
        return names[value.value.id] || null;
    case "monolingualtext":
        return value.value.text;
    case "string":
        return value.value;
    case "time": {
        // "+1983-09-14T00:00:00Z"; precision 11 is the day, 10 the month, 9 the year.
        const [, y, m, d] = /^[+-](\d+)-(\d\d)-(\d\d)/.exec(value.value.time);
        if (value.value.precision >= 11) return Number(d) + " " + MONTHS[Number(m) - 1] + " " + Number(y);
        if (value.value.precision === 10) return MONTHS[Number(m) - 1] + " " + Number(y);
        return String(Number(y));
    }
    default:
        return null;
    }
}

const label = (entity) => (entity.labels.en ? entity.labels.en.value : null);

/*
 * The facts about one entity, as items. The names of the entities they mention
 * are asked in one more request.
 */
async function facts(get, entity, signal) {
    const subject = label(entity);
    if (!subject) return [];

    const wanted = [...Object.keys(PROPERTIES), OCCUPATION].filter((property) => entity.claims[property]);
    const mentioned = new Set();
    for (const property of wanted) {
        for (const value of values(entity, property)) {
            if (value.type === "wikibase-entityid") mentioned.add(value.value.id);
        }
    }
    const names = {};
    const others = await fetchEntities(get, [...mentioned], "labels", signal);
    for (const [id, other] of Object.entries(others)) {
        const name = other.labels && label(other);
        if (name) names[id] = name;
    }

    const items = [];
    const add = (score, sentence, texts) => {
        // "The birth name of Moby is Moby" tells nothing.
        const told = [...new Set(texts)].filter((text) => text && plain(text) !== plain(subject));
        if (!told.length) return;
        items.push({
            kind: "text", score: score,
            text: sentence.replace("{s}", subject).replace("{v}", list(told.slice(0, MAX_VALUES))),
            source: "Wikidata", link: "https://www.wikidata.org/wiki/" + entity.id,
        });
    };
    for (const property of wanted) {
        const texts = values(entity, property).map((value) => render(value, names));
        if (property === OCCUPATION) add(50, "{s} has also worked as {v}.", texts.filter((text) => text && !MUSICAL.test(text.toLowerCase())));
        else                         add(PROPERTIES[property][0], PROPERTIES[property][1], texts);
    }
    return items;
}

/*
 * The pictures of the entity on Wikimedia Commons:
 * [ { file, score, caption } ], file being the name on Commons.
 */
function pictures(entity) {
    const subject = label(entity) || "";
    const found = [];
    for (const [property, score, caption] of PICTURES) {
        for (const value of values(entity, property)) {
            found.push({ file: value.value, score: score, caption: caption.replace("{s}", subject) || subject });
        }
    }
    return found;
}

// The title of the English Wikipedia article, or null.
function article(entity) {
    return entity.sitelinks && entity.sitelinks.enwiki ? entity.sitelinks.enwiki.title : null;
}

module.exports = { fetchEntity, facts, pictures, article };
