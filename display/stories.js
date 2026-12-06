/*
 * Finds, in the text of a Wikipedia article, the few passages worth showing.
 *
 * "Awkward and unexpected" is a judgement; these are rules that approximate
 * it. A passage scores by the section it comes from, by words that often come
 * with a story, and loses points when it reads like a chart report.
 */

"use strict";

const { plain } = require("./text");

// A passage must be readable on a TV in one go.
const MAX_STORY_CHARS = 340;
const MIN_STORY_CHARS = 60;
const MIN_SCORE = 30;
const UNKNOWN_SECTION = 30;
const LEAD = 25;

// Sections never read: lists, tables, references.
const SKIPPED = /^(track listings?|charts?|weekly charts|year-end charts|decade-end charts|all-time charts|certifications?|certifications and sales|personnel|credits|credits and personnel|references|notes|footnotes|citations|sources|discography|selected discography|partial discography|recordings|selected recordings|awards|awards and nominations|accolades|release history|see also|external links|further reading|bibliography|filmography|tours|formats|formats and track listings?|members|band members|videography|works)$/;

const SECTIONS = [
    [60, /background|recording|writing|composition|production|inspiration|origin|development|conception|controvers|legal|lawsuit|legacy|trivia|popular culture|in media|artwork|cover art|packaging|title|lyrics|meaning|death|personal life|incident|arrest|feud|censor|ban|history|aftermath|plagiarism/],
    [35, /music video|early life|career|live|cover versions|other versions|artistry|style|influence|release|promotion/],
    [20, /reception|commercial performance|critical/],
];

// Words that often come with something unexpected.
const TELLING = /\b(accident|accidentally|banned|ban|lawsuit|sued|arrest|arrested|refused|originally|mistake|mistakenly|rumou?rs?|allegedly|controvers\w+|drunk|fired|stolen|stole|secretly|improvis\w+|one take|first take|despite|ironically|unusual|unusually|censored|hoax|legend|feud|prison|jail|dream|dreamt|bet|joke|prank|protest|scandal|plagiari\w+|forgot|forgotten|unaware|by chance|coincidence|inspired by|nicknamed?|never|only|reluctan\w+|hated|disliked|regret\w*|apologi\w+|overdose|funeral|haunted|ghost|kidnap\w+|smuggl\w+|bootleg|disguise\w*|pseudonym|uncredited|rejected|abandoned|lost|destroyed|burned|fire|flood|broke|bankrupt|fine[ds]?|court|trial|rehab)\b/gi;
const TELLING_BONUS = 12;
const TELLING_MAX = 36;

// Chart reports and sales figures are filler.
const FILLER = /\b(peaked|peaking|charted|debuted at number|number[- ](one|two|three|\d+)|top (ten|\d+)|billboard|certified|certification|platinum|copies|weeks on|chart|charts|units|streams)\b/i;
const FILLER_PENALTY = 40;
const MENTION_BONUS = 25;

const ABBREVIATION = /(?:\b(?:Mr|Mrs|Ms|Dr|St|Jr|Sr|vs|No|Vol|feat|ft|Inc|Ltd|Co|Bros|Prof|Gen|Col|Lt|Sgt|c|ca|approx|e\.g|i\.e)|\b[A-Z])\.$/;

// [ { heading, score, paragraphs } ]; skipped sections are left out.
function sections(text) {
    const found = [];
    // The score of each open heading by level, so that "Recording" gives its score to "Sessions" under it.
    const inherited = [];
    let current = { heading: "", score: LEAD, lines: [] };
    found.push(current);

    for (const line of text.split("\n")) {
        const heading = /^(=+)\s*(.+?)\s*=+\s*$/.exec(line);
        if (!heading) {
            if (current && line.trim()) current.lines.push(line.trim());
            continue;
        }
        const level = heading[1].length;
        const name  = heading[2].toLowerCase();
        inherited.length = level;

        const own = SECTIONS.find(([, pattern]) => pattern.test(name));
        if (SKIPPED.test(name)) {
            inherited[level] = null;
        } else {
            const above = inherited.slice(0, level).reverse().find((score) => score !== undefined);
            inherited[level] = own ? own[0] : (above === undefined ? UNKNOWN_SECTION : above);
        }
        // A section under a skipped one is skipped too.
        const skipped = inherited.slice(0, level + 1).includes(null);
        current = skipped ? null : { heading: heading[2], score: inherited[level], lines: [] };
        if (current) found.push(current);
    }
    return found.map((section) => ({ heading: section.heading, score: section.score, paragraphs: section.lines }));
}

function sentences(paragraph) {
    const pieces = paragraph.split(/(?<=[.!?]["”’)]?)\s+(?=["“(]?[A-Z0-9])/);
    const joined = [];
    for (const piece of pieces) {
        // "Mr." and "J." do not end a sentence.
        if (joined.length && ABBREVIATION.test(joined[joined.length - 1])) joined[joined.length - 1] += " " + piece;
        else joined.push(piece);
    }
    return joined;
}

// Consecutive sentences of a paragraph, grouped into passages that fit the screen.
function passages(paragraph) {
    const groups = [];
    let group = "";
    for (const sentence of sentences(paragraph)) {
        if (sentence.length > MAX_STORY_CHARS) {
            if (group) groups.push(group);
            group = "";
        } else if (group && (group + " " + sentence).length > MAX_STORY_CHARS) {
            groups.push(group);
            group = sentence;
        } else {
            group = group ? group + " " + sentence : sentence;
        }
    }
    if (group) groups.push(group);
    return groups.filter((passage) => passage.length >= MIN_STORY_CHARS);
}

/*
 * text:     the plain text of the article, with its "== Heading ==" lines.
 * mentions: names that make a passage about what is playing (the title of the
 *           track, for the article of its artist or of its album). Empty for
 *           the article of the song itself, where everything is about it.
 * limit:    how many passages to keep.
 *
 * Returns [ { text, score, section } ], best first.
 */
function stories(text, mentions, limit) {
    const wanted = mentions.map(plain).filter((name) => name.length > 3);
    const found = [];
    for (const section of sections(text)) {
        for (const paragraph of section.paragraphs) {
            for (const passage of passages(paragraph)) {
                let score = section.score;
                score += Math.min(TELLING_MAX, (passage.match(TELLING) || []).length * TELLING_BONUS);
                if (FILLER.test(passage)) score -= FILLER_PENALTY;
                if (wanted.some((name) => plain(passage).includes(name))) score += MENTION_BONUS;
                if (score >= MIN_SCORE) found.push({ text: passage, score: score, section: section.heading });
            }
        }
    }
    return found.sort((a, b) => b.score - a.score).slice(0, limit);
}

module.exports = { sections, sentences, passages, stories };
