"use strict";

const element = (id) => document.getElementById(id);

// The settings that are numbers, each with limits.
const NUMBERS = ["calm_seconds", "chars_per_second", "picture_seconds", "saver_minutes", "stop_minutes", "dim"];

// A line of text in an element of its own.
function span(text, className) {
    const made = document.createElement("span");
    made.textContent = text;
    if (className) made.className = className;
    return made;
}

// The title of a row with a second line under it.
function label(title, ...under) {
    const made = span("", "label");
    made.append(title, ...under);
    return made;
}

function lastAnswer(status) {
    if (!status) return span("Not asked yet", "subtitle");
    const time = new Date(status.at).toLocaleTimeString();
    return status.error ? span("Failed at " + time + ": " + status.error, "subtitle failing") : span("Answered at " + time, "subtitle ok");
}

function show(state) {
    element("message").textContent = "";

    const track = state.track;
    element("now-title").textContent = track ? track.title + " — " + track.artists : "Nothing is playing.";
    element("now").textContent = track
        ? (track.identified ? "Identified by " + track.identified + "." : "Not identified, or still being looked up.") +
          " " + track.items + " item" + (track.items === 1 ? "" : "s") + " found."
        : "";

    const rows = element("sources");
    rows.replaceChildren();
    for (const source of state.sources) {
        const row = document.createElement("label");
        row.className = "row";
        row.append(label(source.name, lastAnswer(source.status)));
        if (source.id in state.settings.sources) {
            const box = document.createElement("input");
            box.type = "checkbox";
            box.checked = state.settings.sources[source.id];
            box.addEventListener("change", () => save({ sources: { [source.id]: box.checked } }));
            row.append(box);
        } else {
            row.append(span(source.id in state.settings.accounts ? "With its key" : "Always", "dim"));
        }
        rows.append(row);
    }

    showAccounts(state);

    element("roon_display").value = state.settings.roon_display;
    if (document.activeElement !== element("visualisation")) element("visualisation").value = state.settings.visualisation;
    if (document.activeElement !== element("amplifier")) element("amplifier").value = state.settings.amplifier;
    for (const name of NUMBERS) {
        // A value being typed is not replaced by the periodic refresh.
        if (document.activeElement !== element(name)) element(name).value = state.settings[name];
        element(name).min = state.limits[name][0];
        element(name).max = state.limits[name][1];
    }
    element("calm_limits").textContent    = state.limits.calm_seconds.join(" to ");
    element("chars_limits").textContent   = state.limits.chars_per_second.join(" to ");
    element("picture_limits").textContent = state.limits.picture_seconds.join(" to ");
    element("saver_limits").textContent   = state.limits.saver_minutes.join(" to ");
    element("stop_limits").textContent    = state.limits.stop_minutes.join(" to ");
    element("dim_limits").textContent     = state.limits.dim.join(" to ");
    element("zone").textContent = state.settings.zone ? "Now: " + state.settings.zone.name + "." : "None is chosen yet.";
}

function button(text, action) {
    const made = document.createElement("button");
    made.textContent = text;
    made.addEventListener("click", action);
    return made;
}

// The drawings of the buttons that have no room for words, each in a square of 24 units.
const DRAWINGS = {
    // An eye: what is hidden will be shown.
    shown:  '<path d="M2 12s3.600-6.500 10-6.500S22 12 22 12s-3.600 6.500-10 6.500S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    // An eye struck out: what is shown will be hidden.
    hidden: '<path d="M2 12s3.600-6.500 10-6.500S22 12 22 12s-3.600 6.500-10 6.500S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path d="M4 4l16 16"/>',
    // A bin.
    bin:    '<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v6"/><path d="M14 11v6"/>',
};

// Gives a button a drawing, and the words it stands for to those who cannot see it.
function draw(made, drawing, words) {
    made.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + DRAWINGS[drawing] + "</svg>";
    made.title = words;
    made.setAttribute("aria-label", words);
}

function iconButton(drawing, words, action) {
    const made = button("", action);
    made.classList.add("icon");
    draw(made, drawing, words);
    return made;
}

// Resolves with whether the deletion was confirmed in the dialog.
function confirmDelete(name) {
    const dialog = element("confirm");
    element("confirm-title").textContent = "Delete the key of " + name + "?";
    return new Promise((resolve) => {
        dialog.addEventListener("close", () => resolve(dialog.returnValue === "delete"), { once: true });
        dialog.returnValue = "cancel";
        dialog.showModal();
    });
}

// The rows are built once: a key being typed is not wiped by the periodic refresh.
function showAccounts(state) {
    const rows = element("accounts");
    for (const account of state.accounts) {
        let row = element("account-" + account.id);
        if (!row) {
            row = document.createElement("div");
            row.id = "account-" + account.id;
            row.className = "row account";

            const link = document.createElement("a");
            link.href = account.create;
            link.target = "_blank";
            link.rel = "noopener";
            link.textContent = "Create a key";
            const under = span("", "subtitle");
            under.append(account.brings + ". ", link);

            const input = document.createElement("input");
            input.type = "password";
            input.autocomplete = "off";
            input.setAttribute("aria-label", "Key of " + account.name);
            // Typed, and not saved yet: the refresh leaves the field alone.
            input.addEventListener("input", () => { input.dataset.typed = "yes"; });
            // Saved when the field is left, or Enter pressed: not at each character of a key being typed.
            input.addEventListener("change", async () => {
                delete input.dataset.typed;
                // An empty field is not a way to remove a key: that is what "Delete key" is for.
                if (input.value.trim()) await save({ accounts: { [account.id]: input.value } });
                else                    await load();
            });

            const reveal = iconButton("shown", "Show key", () => {
                input.type = input.type === "password" ? "text" : "password";
                draw(reveal, input.type === "password" ? "shown" : "hidden", input.type === "password" ? "Show key" : "Hide key");
            });
            const remove = iconButton("bin", "Delete key", async () => {
                if (!await confirmDelete(account.name)) return;
                delete input.dataset.typed;
                await save({ accounts: { [account.id]: "" } });
            });
            remove.classList.add("destructive");

            const entry = span("", "entry");
            entry.append(input, reveal, remove);
            row.append(label(account.name, under, span("", "subtitle status")), entry);
            rows.append(row);
        }
        const saved = state.settings.accounts[account.id];
        const input = row.querySelector("input");
        if (!input.dataset.typed) input.value = saved;
        row.querySelector(".destructive").disabled = !saved;
        row.querySelector(".status").textContent = saved ? "A key is saved." : "No key yet.";
        row.querySelector(".status").className = "subtitle status " + (saved ? "ok" : "");
    }
}

async function load() {
    const response = await fetch("/settings/state");
    show(await response.json());
}

// A change is applied at once; a refused one is explained and the real values are shown again.
async function save(changes) {
    const response = await fetch("/settings/change", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(changes),
    });
    const answer = await response.json();
    if (response.ok) {
        show(answer);
    } else {
        await load();
        element("message").textContent = answer.error;
    }
}

element("roon_display").addEventListener("change", (event) => save({ roon_display: event.target.value }));
element("visualisation").addEventListener("change", (event) => save({ visualisation: event.target.value }));
element("amplifier").addEventListener("change", (event) => save({ amplifier: event.target.value }));
for (const name of NUMBERS) {
    element(name).addEventListener("change", (event) => save({ [name]: Number(event.target.value) }));
}

// The preview is the real page, at the size of a 1080p screen, scaled to fit.
function scalePreview() {
    element("preview").firstElementChild.style.transform = "scale(" + element("preview").clientWidth / element("preview").firstElementChild.offsetWidth + ")";
}
window.addEventListener("resize", scalePreview);
scalePreview();

// The theme is a taste of who looks at this page, on this device: it stays in the browser.
function applyTheme(theme) {
    if (theme === "auto") delete document.documentElement.dataset.theme;
    else                  document.documentElement.dataset.theme = theme;
}
const theme = ["light", "dark"].includes(localStorage.getItem("theme")) ? localStorage.getItem("theme") : "auto";
applyTheme(theme);
for (const choice of document.querySelectorAll("#theme input")) {
    choice.checked = choice.value === theme;
    choice.addEventListener("change", () => {
        localStorage.setItem("theme", choice.value);
        applyTheme(choice.value);
    });
}

load();
// The state of the sources and the track change without this page asking for it.
setInterval(load, 5000);
