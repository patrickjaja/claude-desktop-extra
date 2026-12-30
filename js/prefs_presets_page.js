/*
 * prefs_presets_page.js - a small "Presets" button beside Anthropic's
 * "Instructions for Claude" field (Settings, page "personalization") that swaps
 * the account's text for one of the user's saved texts. Run by the chat page kit
 * (js/chat_page_kit_main.js) through js/prefs_presets_main.js.
 *
 * The text belongs to the account: a switch changes it on all devices. So a
 * request that writes leaves this file only after a click on an entry of our own
 * menu, and only past every check in choose() below.
 *
 * Next to our button sits a field that SAVES ITSELF when the focus leaves its form
 * with a changed text. Hence the focus rules:
 *   - opened with the mouse, the menu takes no focus at all: the press is
 *     cancelled on the button and inside the menu, focus() is never called, and
 *     the field keeps the focus and its draft;
 *   - opened with the keyboard the focus is on our button already (the user moved
 *     it there), so it goes on into the menu, and back to the button on closing;
 *   - the question before a loss cannot be answered by the presses that led to it, see
 *     "calm" below;
 *   - Escape is taken at the window while the menu is open, so that it closes the
 *     menu and not Settings.
 * The field is read and never written to. Upstream's bridge to this computer's Cowork
 * instructions is read as well, and never written to.
 *
 * Every anchor is remote claude.ai code; which ones were seen on the live page and which
 * only in the 20.3155.2 bundle: baseline/PREFS_PRESETS_ANCHORS.md. A missing one
 * draws nothing and warns "[cdb-prefs-presets] <key>: ..." once per page. No name,
 * no preset text and no account text goes into a log line, only lengths.
 *
 * ES5 only, ASCII only.
 */
(function () {
  "use strict";

  var OURS = "data-cdb-prefs-presets";
  var FIELD = "textarea#conversation-preferences";
  var ROW = "[data-settings-row]";
  var TEXT = "[data-settings-text]";
  var TITLE = "[data-settings-group-title]";
  var SURFACE = TITLE + "," + FIELD;
  var NAV = '[data-testid="personalization-settings"] [aria-current="page"]';
  var PAGE = /^(?:\/|#)settings\/personalization\/?$/;
  var API = "/api/account_profile";
  var CHANGED = "instructions_changed_since_read";
  var PROFILE_KEY = ["account_profile"];
  var PROVIDER_HOPS = 5000;  // the query client's provider is near the root
  var GIVE_UP_MS = 3000;     // no sign of the new text in the field: the end of the wait
  var DEFAULT_LIMIT = 32768; // code points of the trimmed text; upstream's own fallback
  var DEBOUNCE_MS = 80;
  var MISSING_MS = 4000;     // the page may still be loading the profile
  var TIMEOUT_MS = 30000;    // so that a request without an answer does not lock the menu
  var BRIDGE_MS = 5000;      // the same for the bridge
  var CALM_MS = 600;         // longer than a double-click
  var LONG_MS = 7000;
  var WHERE = "Settings -> Extra -> Community -> Chat";
  var UNCLEAR = "claude.ai did not answer as expected. Close and reopen Settings to see whether the text was saved.";

  // The list is not handed to the page with the switch: it is read when the menu opens and
  // kept in here until the settings page is left.
  var kit = null, warn = null, presets = [];
  // Lines about normal events. Everything else means that the page, the bridge or the
  // server was not as expected and goes out as a warning, which is what a report is read for.
  var NORMAL = { "applied": 1, "applied-draft": 1, "applied-elsewhere": 1, "already-active": 1, "write-changed": 1,
    "write-network": 1, "read-network": 1, "read-none": 1, "refused-busy": 1, "refused-no-field": 1, "refused-disabled": 1,
    "refused-draft": 1, "refused-account": 1, "refused-too-long": 1 };
  var life = 0;        // goes up at start and stop: a late answer knows it is late
  var busy = false;    // from a choice until its last answer, also across stop and start
  var outdated = null; // { el, was }: a field left on an old text that we could not renew

  // --- small things --------------------------------------------------------------------
  function el(tag, css, text) {
    var n = document.createElement(tag);
    if (css) n.style.cssText = css;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function lines(s) { return String(s).replace(/\r\n?/g, "\n"); } // as a textarea holds them
  // The server stores a text without its trailing blanks (measured: two spaces), and its
  // answer and the field show what it stored. What it does with leading blanks was not
  // measured. So a preset is SENT as it is, what is stored is taken from the answer, and
  // blanks at either end never count when a preset is compared with the account's text:
  // two presets that differ in nothing else are one text for us.
  function same(a, b) { return lines(a).trim() === lines(b).trim(); }
  // For the field against the account's text: only trailing blanks do not count.
  function shows(field, text) { return lines(field.value).trimEnd() === lines(text).trimEnd(); }
  function size(s) { return Array.from(s.trim()).length; }
  // A normal event goes to claude-patches.log only (which drops repeated lines), a warning
  // to the console, claude.ai-web.log and claude-patches.log, once per page and key.
  function log(key, what) {
    if (NORMAL[key] !== 1) { warn(key, what); return; }
    try {
      var bridge = window.cdbExtra;
      if (bridge && typeof bridge.diag === "function") {
        Promise.resolve(bridge.diag("[cdb-prefs-presets] " + key + ": " + what)).then(null, function () {});
      }
    } catch (e) {}
  }
  function say(key, text, what, bad) {
    log(key, what);
    kit.notice(text, { ms: LONG_MS, error: bad !== false });
  }

  // --- the field ------------------------------------------------------------------------
  function shownFields() {
    return Array.prototype.filter.call(document.querySelectorAll(FIELD), kit.shown);
  }
  function findField() { return shownFields()[0] || null; }
  // Upstream draws "Save changes" only while the text is changed.
  function hasSave(field) {
    var box = field.closest("form") || field.closest(ROW);
    return !!(box && box.querySelector('button[type="submit"]'));
  }
  // The checks that need no answer from the server. They run at the choice, again after
  // the read and again right before the write: the user can type in between.
  function fieldAllows() {
    var fields = shownFields();
    if (!fields.length) {
      say("refused-no-field", "The Instructions field is not open. Nothing was changed.", "no field at the choice");
      return null;
    }
    // Upstream disables it for the organization's policy only.
    if (fields.some(function (f) { return f.matches(":disabled"); })) {
      say("refused-disabled", "These instructions cannot be changed here. Your organization may have locked them.", "the field is disabled");
      return null;
    }
    // The button also stays while upstream is still saving.
    if (fields.some(hasSave)) {
      say("refused-draft", "Save or discard your changes first. If they are being saved right now, wait a moment.", "the field holds a draft");
      return null;
    }
    return fields[0];
  }

  // --- the page's own copy of the profile -------------------------------------------------
  // The field shows what the page's query client holds under ["account_profile", <account>]
  // and does not load it again by itself (measured: no request on visibilitychange). Left
  // on the old text it is a trap: leaving it unchanged sends nothing, but an edit in it
  // goes out on leaving. The live page sends the old text along as the base (seen
  // 2026-12-30; the bundle of 20.3155.2 sent none), but whether the server refuses an old
  // base is not known. If it does not, the edit replaces what we have saved. So the page's
  // copy is renewed the way upstream does it after a save of its own. No client, or not
  // exactly one such entry on the screen: nothing is put there.
  function isClient(c) {
    return !!c && typeof c === "object" && typeof c.getQueryCache === "function" && typeof c.setQueryData === "function" &&
      typeof c.cancelQueries === "function" && typeof c.invalidateQueries === "function";
  }
  function pageClient() {
    var field = findField();
    // The provider's component has it as `client`, its context as `value`.
    var hit = field && kit.fiberProps(field, function (p) { return isClient(p.client) || isClient(p.value); }, PROVIDER_HOPS)[0];
    if (!hit) { log("page-client", "no query client above the field"); return null; }
    return isClient(hit.client) ? hit.client : hit.value;
  }
  // The one profile in use on the screen, or null.
  function pageEntry(client) {
    var hits = client.getQueryCache().findAll({ queryKey: PROFILE_KEY }).filter(function (q) {
      var d = q.state && q.state.data;
      return !!d && typeof d === "object" && "conversation_preferences" in d && q.isActive();
    });
    if (hits.length === 1) return hits[0];
    log("page-profile", hits.length + " profiles in use in the page");
    return null;
  }
  // Its key holds the account's id: which account is on the screen, "" for unknown.
  function accountKey() {
    try {
      var client = pageClient(), entry = client && pageEntry(client);
      return entry ? JSON.stringify(entry.queryKey) : "";
    } catch (e) { return ""; }
  }
  function otherAccount(was) {
    var now = was && accountKey();
    return !!now && now !== was;
  }
  // Asks the page to load the profile again: true when it could be asked. A clean field
  // then follows, a draft stays.
  function reload() {
    try {
      var client = pageClient();
      if (!client) return false;
      Promise.resolve(client.invalidateQueries({ queryKey: PROFILE_KEY })).then(null, function () {});
      return true;
    } catch (e) { log("page-client", "invalidateQueries failed"); return false; }
  }
  // Puts the server's answer to our save into the page's copy: the text and, as upstream
  // does, the two Cowork fields when the answer has them. Only into the entry of the
  // account the save was made for. True when it was put there.
  function renew(profile, account) {
    try {
      var client = pageClient(), entry = client && pageEntry(client);
      if (!entry || JSON.stringify(entry.queryKey) !== account) return false;
      // A read that began before our save would put the old text back.
      if (entry.state.fetchStatus !== "idle") client.cancelQueries({ queryKey: PROFILE_KEY });
      client.setQueryData(entry.queryKey, function (old) {
        var next = Object.assign({}, old);
        ["conversation_preferences", "cowork_instructions_union", "cowork_global_instructions"].forEach(function (k) {
          if (k in profile) next[k] = profile[k];
        });
        return next;
      });
      return true;
    } catch (e) { log("page-profile", "could not be renewed"); return false; }
  }
  // Looks at the field itself, whatever the steps above reported: "yes", "draft" (the user
  // typed in the meantime), "elsewhere" (it is another account's field now) or "no". The
  // sign is a mutation: React writes a new text into the textarea's own content as well,
  // and a draft draws the Save button. `expected`: is there anything to wait for?
  // GIVE_UP_MS only ends a wait without a sign, and not while the window is hidden: a
  // hidden page may draw later.
  function fieldShows(text, c, expected) {
    return new Promise(function (done) {
      var timer = null, seen = new MutationObserver(function () { look(false); });
      function end(what) {
        seen.disconnect();
        clearTimeout(timer);
        document.removeEventListener("visibilitychange", wait);
        done(what);
      }
      function look(last) {
        if (off(c)) { end("off"); return; }
        var field = findField();
        if (!field) end("yes"); // Settings was closed: it loads the profile when it opens
        else if (otherAccount(c.account)) end("elsewhere"); // can show a moment after the answer
        else if (hasSave(field)) end("draft");
        else if (shows(field, text)) end("yes");
        else if (last) end("no");
      }
      function wait() {
        clearTimeout(timer);
        timer = setTimeout(function () { if (document.visibilityState !== "hidden") look(true); }, GIVE_UP_MS);
      }
      seen.observe(document.body, { childList: true, subtree: true, characterData: true });
      document.addEventListener("visibilitychange", wait);
      if (expected) wait();
      look(!expected);
    });
  }
  // As long as an old text stands in the field, our button says so. The observer of the
  // settings page takes the mark away when the field follows later after all.
  function markOutdated(field) { outdated = field && field.isConnected ? { el: field, was: lines(field.value) } : null; label(); }
  function isOutdated() {
    return !!outdated && outdated.el.isConnected && (lines(outdated.el.value) === outdated.was || hasSave(outdated.el));
  }

  // The checks once more, with the server's text known. A field that shows another text
  // without a Save button is outdated, or its button moved: both refuse.
  function fieldMatches(field, text) {
    if (shows(field, text)) return true;
    var asked = reload(); // so that the next choice can work
    if (!asked) markOutdated(field);
    say("refused-other-text", "The field does not show your account's current text. " + (asked ?
      "Save or discard your changes, then choose again. If this comes back, close and reopen Settings." :
      "Do not edit it. Close and reopen Settings, then choose again."),
      "field " + field.value.length + ", account " + text.length + " characters");
    return false;
  }

  // --- requests -------------------------------------------------------------------------
  // Always resolves: { status, raw } or { status: 0 } without an answer.
  function send(method, body) {
    var none = { status: 0, raw: "" };
    return new Promise(function (done) {
      var stop = typeof AbortController === "function" ? new AbortController() : null;
      var timer = setTimeout(function () { done(none); if (stop) stop.abort(); }, TIMEOUT_MS);
      function end(r) { clearTimeout(timer); done(r); }
      var o = { method: method, credentials: "same-origin", cache: "no-store" };
      if (stop) o.signal = stop.signal;
      if (body) { o.headers = { "Content-Type": "application/json" }; o.body = JSON.stringify(body); }
      Promise.resolve().then(function () { return window.fetch(API, o); }).then(function (r) {
        return r.text().then(function (raw) { end({ status: r.status, raw: raw }); });
      }).then(null, function () { end(none); });
    });
  }
  function parse(raw) {
    try { var v = JSON.parse(raw); return v && typeof v === "object" && !Array.isArray(v) ? v : null; } catch (e) { return null; }
  }
  // { ok: true, text, union, cowork, coworkUnset, limit } or { ok: false, key, say, what }
  function readProfile() {
    return send("GET").then(function (r) {
      if (!r.status) return { ok: false, key: "read-network", say: "claude.ai could not be reached. Nothing was changed.", what: "no answer" };
      if (r.status === 404) return { ok: false, key: "read-none", say: "Your account has no saved instructions yet. Save any text in the field once, then presets work.", what: "HTTP 404" };
      if (r.status !== 200) return { ok: false, key: "read-http", say: "claude.ai answered with HTTP " + r.status + ". Nothing was changed.", what: "HTTP " + r.status };
      var p = parse(r.raw);
      var text = p && p.conversation_preferences === null ? "" : p && p.conversation_preferences;
      var union = !!p && p.cowork_instructions_union === true;
      var unset = !!p && (p.cowork_global_instructions === null || p.cowork_global_instructions === undefined);
      var cowork = unset ? "" : p && p.cowork_global_instructions;
      if (typeof text !== "string" || (union && typeof cowork !== "string")) {
        return { ok: false, key: "read-shape", say: "claude.ai sent your instructions in an unknown form. Nothing was changed.", what: "no usable conversation_preferences" };
      }
      var max = p.conversation_preferences_cloud_max_chars;
      return {
        ok: true, text: text, union: union, cowork: union ? cowork : "", coworkUnset: union && unset,
        limit: typeof max === "number" && max > 0 && Math.floor(max) === max ? max : DEFAULT_LIMIT
      };
    });
  }
  // { list } or { why }. The Extra bridge is in the main window, where Settings is.
  function readPresets() {
    return new Promise(function (done) {
      var timer = setTimeout(function () { end({ why: "no answer" }); }, BRIDGE_MS);
      function end(r) { clearTimeout(timer); done(r); }
      Promise.resolve().then(function () {
        var bridge = window.cdbExtra;
        if (!bridge || typeof bridge.prefsPresetsRead !== "function") return { why: "no cdbExtra.prefsPresetsRead" };
        return Promise.resolve(bridge.prefsPresetsRead()).then(function (r) {
          if (!r || r.ok !== true || !Array.isArray(r.presets)) return { why: "refused" };
          return { list: r.presets.filter(function (p) { return !!p && typeof p.name === "string" && typeof p.text === "string"; }) };
        });
      }).then(end, function () { end({ why: "failed" }); });
    });
  }
  // Cowork's text on this computer, "" for none, null for unknown. The account's field is
  // null as long as nothing was ever written there; upstream then still offers to import
  // the local text, and may empty it once the account has a value.
  function readLocalCowork() {
    return new Promise(function (done) {
      var timer = setTimeout(function () { end(null, "no answer"); }, BRIDGE_MS);
      function end(text, why) {
        clearTimeout(timer);
        if (why) log("cowork-local", why);
        done(text);
      }
      Promise.resolve().then(function () {
        var bridge = window["claude.web"] && window["claude.web"].CoworkMemory;
        if (!bridge || typeof bridge.readGlobalMemory !== "function") { end(null, "no CoworkMemory.readGlobalMemory"); return; }
        return Promise.resolve(bridge.readGlobalMemory()).then(function (v) {
          if (v === null) end(""); // no file
          else if (typeof v === "string") end(v);
          else end(null, "answered with " + typeof v);
        });
      }).then(null, function () { end(null, "failed"); });
    });
  }
  function sha256(text) {
    return Promise.resolve().then(function () {
      return window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    }).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) { return (b < 16 ? "0" : "") + b.toString(16); }).join("");
    });
  }
  function writeBody(text, profile) {
    var body = { conversation_preferences: text, base_conversation_preferences: profile.text };
    // Never set (null, or a field we were not given): there is no text of Cowork's to
    // account for, so nothing about it is said. Upstream sends the hash of "" here.
    if (!profile.union || profile.coworkUnset) return Promise.resolve(body);
    return sha256(profile.cowork).then(function (hex) {
      body.cowork_instructions_union = true;
      body.cowork_global_instructions_sha256 = hex;
      return body;
    });
  }

  // --- applying a preset ------------------------------------------------------------------
  // What a switch would destroy, as sentences for the question; "" for nothing. With
  // "cowork_instructions_union" a save stands for both texts, so Cowork's own text counts
  // when neither the current text nor the new one contains it. `local` is the answer of
  // readLocalCowork, undefined where the account's own field answers.
  function losses(profile, local, next) {
    var out = [];
    if (profile.text.trim() && !presets.some(function (p) { return same(p.text, profile.text); })) out.push("They are not saved as a preset.");
    var cowork = local === undefined ? profile.cowork : local;
    if (cowork === null) out.push("The Cowork instructions on this computer could not be checked and may be lost.");
    else {
      cowork = lines(cowork).trim();
      if (cowork && lines(profile.text).indexOf(cowork) < 0 && lines(next).indexOf(cowork) < 0) {
        out.push("Your Cowork global instructions are not in them or in this preset and may be lost.");
      }
    }
    return out.join(" ");
  }
  function stamp(profile, local) { return JSON.stringify([profile.text, profile.cowork, local === undefined ? 0 : local]); }

  // `agreed` is the stamp of the texts the user agreed to lose. Everything is read
  // again after the question: another text in the account asks again. The menu or question
  // stays until the end, see hold().
  function off(c) { return c.life !== life; }
  function gone(c) { return off(c) || c.cancelled; }
  function choose(preset, agreed) {
    if (!kit) return; // switched off
    var c = current = hold();
    if (busy) { say("refused-busy", "A preset is being applied. Please wait.", "a second choice while one is under way"); finish(c); return; }
    if (!fieldAllows()) { finish(c); return; }
    busy = true;
    c.account = accountKey();
    readProfile().then(function (profile) {
      if (gone(c)) return null;
      if (!profile.ok) { say(profile.key, profile.say, profile.what); return null; }
      var field = fieldAllows();
      if (!field || !fieldMatches(field, profile.text)) return null;
      if (same(preset.text, profile.text)) { say("already-active", "Already active.", "same text, nothing sent", false); return null; }
      var over = size(preset.text) - profile.limit;
      if (over > 0) {
        say("refused-too-long", "This preset is too long: " + size(preset.text) + " characters, " + over + " over your account's limit of " + profile.limit + ". Nothing was changed.",
          over + " over " + profile.limit);
        return null;
      }
      return (profile.coworkUnset ? readLocalCowork() : Promise.resolve(undefined)).then(function (local) {
        if (gone(c)) return null;
        var lost = losses(profile, local, preset.text);
        if (lost && agreed !== stamp(profile, local)) { openAsk(preset, lost, stamp(profile, local)); return null; }
        return write(preset, profile, c);
      });
    }).then(null, function (e) {
      if (!off(c)) say("error", "The preset could not be applied. Close and reopen Settings to see your current text.", String((e && e.name) || "error"));
    }).then(function () { busy = false; finish(c); });
  }
  function write(preset, profile, c) {
    return writeBody(preset.text, profile).then(function (body) {
      if (gone(c)) return null;
      var now = fieldAllows(); // the reads and the hash took a moment
      if (!now || !fieldMatches(now, profile.text)) return null;
      if (otherAccount(c.account)) {
        say("refused-account", "Another account is open now. Nothing was changed.", "the account changed during the choice");
        return null;
      }
      c.account = c.account || accountKey();
      return send("PUT", body).then(function (r) { return off(c) ? null : written(r, preset, profile, c); }); // told also after Escape
    }, function () {
      if (!gone(c)) say("refused-hash", "The change could not be prepared. Nothing was changed.", "SHA-256 failed");
    });
  }
  // Asks for a fresh copy; where the page cannot be asked, the field may be outdated now.
  function reloadOrMark() {
    var asked = reload();
    if (!asked) markOutdated(findField());
    return asked;
  }
  // " <error code>" of a refusal for the log; only what looks like a code, never a text.
  function codeOf(raw) {
    var p = parse(raw), e = p && p.error, d = e && e.details;
    var code = (d && (d.error_code || d.errorCode)) || (e && (e.error_code || e.type)) || (p && p.error_code);
    return typeof code === "string" && /^[a-z][a-z0-9_]{0,59}$/.test(code) ? " " + code : "";
  }
  function written(r, preset, profile, c) {
    if (!r.status || r.status >= 500) { // a gateway can fail after the server has saved
      reloadOrMark();
      say(r.status ? "write-http" : "write-network", UNCLEAR, r.status ? "HTTP " + r.status : "no answer");
    } else if (r.status >= 400 && r.raw.indexOf(CHANGED) >= 0) {
      var again = reloadOrMark(); // the field shows the old text, and choose() would refuse that
      say("write-changed", "Your instructions were changed somewhere else in the meantime. Nothing was replaced. " +
        (again ? "Choose again." : "Close and reopen Settings, then choose again."), "HTTP " + r.status + codeOf(r.raw));
      if (again) c.then = openMenu;
    } else if (r.status === 403 || (r.status >= 400 && r.raw.indexOf("permission_error") >= 0)) {
      say("write-refused", "claude.ai refused the change. Your organization may have locked these instructions.", "HTTP " + r.status + codeOf(r.raw));
    } else if (r.status >= 400) {
      // Any other refusal, a 409 of another kind included: choosing again would be refused
      // the same way, so nothing invites to it.
      say("write-http", "claude.ai refused the change (HTTP " + r.status + "). Nothing was saved.", "HTTP " + r.status + codeOf(r.raw));
    } else if (r.status < 200 || r.status > 299) {
      say("write-http", "claude.ai answered with HTTP " + r.status + ". The text was not saved.", "HTTP " + r.status);
    } else {
      var p = parse(r.raw);
      if (!p || typeof p.conversation_preferences !== "string" || !same(p.conversation_preferences, preset.text)) {
        reloadOrMark();
        say("write-shape", "claude.ai did not confirm the new text. Close and reopen Settings to check it.", "HTTP " + r.status + ", another answer than expected");
        return null;
      }
      log("applied", p.conversation_preferences.length + " characters stored, " + preset.text.length + " sent");
      if (profile.coworkUnset && typeof p.cowork_global_instructions === "string") {
        log("cowork-set", "Cowork's instructions were never set before this save and are now a text of " + p.cowork_global_instructions.length + " characters");
      }
      var expected = renew(p, c.account) || (!otherAccount(c.account) && reload());
      return fieldShows(p.conversation_preferences, c, expected).then(function (how) {
        if (off(c)) return;
        if (how === "yes") kit.notice("Saved. New chats use this text.", { ms: LONG_MS });
        else if (how === "draft") {
          say("applied-draft", "Saved. But the field holds changes of yours: saving them would replace this preset. Discard them to keep it.", "typed while the preset was saved");
        } else if (how === "elsewhere") {
          say("applied-elsewhere", "Saved to the account that was open when you chose the preset. Another account is open now.", "the account changed during the save");
        } else {
          markOutdated(findField());
          say("applied-outdated", "Saved. But the field still shows the old text, and an edit there would replace this preset. Close and reopen Settings first.", "the field did not follow");
        }
      });
    }
    return null;
  }

  // --- the menu -----------------------------------------------------------------------------
  var button = null, popup = null, opened = 0;
  var PLAIN = "margin:0;border:0;font:inherit;color:inherit;text-align:left;cursor:pointer;border-radius:6px;";
  var NOTE = "padding:6px 8px;opacity:.75";

  function hasFocus(n) { return !!n && !!document.activeElement && n.contains(document.activeElement); }
  function items() { return popup ? Array.prototype.slice.call(popup.querySelectorAll("button")) : []; }
  function light(b, on) { b.style.background = on ? "color-mix(in srgb,currentColor 12%,transparent)" : "transparent"; }
  function entry(role, label, run) {
    var b = el("button", PLAIN + "display:flex;gap:8px;align-items:center;width:100%;padding:6px 8px;background:transparent");
    b.type = "button";
    b.tabIndex = -1;
    if (role) b.setAttribute("role", role);
    b.appendChild(el("span", "flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap", label));
    b.addEventListener("mouseenter", function () { light(b, true); });
    b.addEventListener("mouseleave", function () { light(b, false); });
    b.addEventListener("focus", function () { light(b, true); });
    b.addEventListener("blur", function () { light(b, false); });
    // Only a press of the user's: an entry and "Replace" lead to a write. A press by an
    // assistive tool is one, a click() of a script is not.
    b.addEventListener("click", function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      if (!ev.isTrusted) { log("refused-script", "a press that no user made"); return; }
      if (!held) run();
    });
    return b;
  }

  function place() {
    if (!popup || !button) return;
    var b = button.getBoundingClientRect(), p = popup.getBoundingClientRect();
    var top = b.bottom + 6;
    if (top + p.height > window.innerHeight - 8) top = Math.max(8, b.top - p.height - 6);
    popup.style.top = top + "px";
    popup.style.left = Math.max(8, Math.min(b.right - p.width, window.innerWidth - p.width - 8)) + "px";
  }
  // The question opens where the menu was, while the user may still be double-clicking or
  // holding a key. So it takes an answer only from a press that began on its button after
  // CALM_MS on the screen without any press; an early press starts that time anew. Until
  // then the buttons are dimmed and a press outside does not close it either.
  var calm = true, calmTimer = null, painted = true;
  function dim(on) {
    items().forEach(function (b) {
      b.style.opacity = on ? ".5" : "";
      if (on) b.setAttribute("aria-disabled", "true"); else b.removeAttribute("aria-disabled");
    });
  }
  function unrest() {
    calm = false;
    clearTimeout(calmTimer);
    if (painted) calmTimer = setTimeout(function () {
      calm = true;
      if (held) release(held); else dim(false);
    }, CALM_MS);
  }
  function onPress(ev) { if (!calm || (held && popup.contains(ev.target))) unrest(); }
  // The time starts with the second frame: then the first one is on the screen. A hidden
  // window draws no frames, so there it starts once the window is shown.
  function awaitPaint() {
    var mine = popup;
    painted = false;
    dim(true);
    unrest();
    window.requestAnimationFrame(function () {
      window.requestAnimationFrame(function () {
        if (popup !== mine) return;
        painted = true;
        unrest();
      });
    });
  }

  // A choice keeps its menu (or question) where it is, dimmed and without effect, until it
  // has ended AND no press came for CALM_MS: the second click of a double-click would
  // otherwise fall through to a setting of the page. Closing it by hand before the write
  // is sent calls the choice off.
  var held = null, current = null; // current: the last choice, also without a menu
  function hold() {
    var c = { life: life, cancelled: false, done: false, then: null };
    if (popup) { held = c; dim(true); unrest(); }
    return c;
  }
  function release(c) {
    if (!c.done || !calm) return;
    closePopup();
    if (c.then) c.then();
  }
  function finish(c) {
    c.done = true;
    if (held === c) release(c);
    else if (c.then && !popup && !off(c)) c.then();
  }
  function dismiss() {
    if (held) held.cancelled = true;
    closePopup();
  }
  // The list was changed in the settings: a menu, a question or a choice speaks of the old
  // one. A write that was sent already is not called back, and its outcome is still told.
  function forget() {
    if (current) current.cancelled = true;
    opening++;
    loading = false;
    presets = [];
    closePopup();
  }
  function answer(label, run) {
    var pressed = false;
    var b = entry("", label, function () {
      if (!pressed) return;
      pressed = false;
      run();
    });
    b.style.border = "1px solid var(--cds-border,#55555e)";
    b.style.textAlign = "center";
    b.addEventListener("pointerdown", function (ev) { pressed = calm && ev.isTrusted; });
    b.addEventListener("keydown", function (ev) { pressed = calm && ev.isTrusted; });
    return b;
  }
  function isPressKey(ev) { return ev.key === "Enter" || ev.key === " "; }

  function onOutside(ev) {
    var t = ev.target;
    if (!calm) return;
    if (popup && !popup.contains(t) && !(button && button.contains(t))) dismiss();
  }
  function onKey(ev) {
    if (!popup || ev.isComposing) return;
    if (ev.key === "Escape") {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      dismiss();
      return;
    }
    if (!hasFocus(popup)) return; // the keys belong to the field
    // A held key repeats: it would go through menu, question and button by itself.
    if (isPressKey(ev) && (ev.repeat || !calm)) {
      ev.preventDefault();
      ev.stopPropagation();
      if (!ev.repeat) unrest();
      return;
    }
    if (ev.key === "Tab") { dismiss(); return; } // from our button to its neighbour
    var list = items(), at = list.indexOf(document.activeElement), to = -1;
    if (ev.key === "ArrowDown") to = (at + 1) % list.length;
    else if (ev.key === "ArrowUp") to = (at - 1 + list.length) % list.length;
    else if (ev.key === "Home") to = 0;
    else if (ev.key === "End") to = list.length - 1;
    if (to < 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    list[to].focus();
  }
  function closePopup() {
    if (!popup) return;
    var back = hasFocus(popup), old = popup;
    popup = null;
    opened++;
    clearTimeout(calmTimer);
    calm = painted = true;
    held = null;
    window.removeEventListener("pointerdown", onPress, true);
    document.removeEventListener("mousedown", onOutside, true);
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("resize", place);
    document.removeEventListener("scroll", place, true);
    // Only a focus that was in the menu goes back; one in the field stays there.
    if (back && button && button.isConnected) button.focus({ preventScroll: true });
    old.remove();
    if (button) button.setAttribute("aria-expanded", "false");
  }
  // `first` gets the focus only when the user is on our button with the keyboard.
  function openPopup(content, first) {
    closePopup();
    if (!button || !button.isConnected) return false;
    popup = el("div", "position:fixed;top:0;left:0;z-index:2147483646;box-sizing:border-box;width:min(300px,calc(100vw - 16px));" +
      "max-height:min(420px,70vh);overflow:auto;padding:5px;border-radius:10px;font-size:13px;line-height:1.4;pointer-events:auto;" +
      "box-shadow:0 8px 24px rgba(0,0,0,.22);background:var(--cds-surface-popover,#18181c);" +
      "color:var(--cds-text-primary,#f4f4f6);border:1px solid var(--cds-border,#55555e)");
    popup.setAttribute(OURS, "popup");
    content.forEach(function (n) { popup.appendChild(n); });
    popup.addEventListener("mousedown", function (ev) { ev.preventDefault(); });
    document.body.appendChild(popup);
    place();
    window.addEventListener("pointerdown", onPress, true);
    document.addEventListener("mousedown", onOutside, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", place);
    document.addEventListener("scroll", place, true);
    button.setAttribute("aria-expanded", "true");
    if (first && document.activeElement === button) first.focus({ preventScroll: true });
    return true;
  }

  var opening = 0, loading = false;
  function openMenu() {
    label();
    var mine = ++opening;
    loading = true;
    readPresets().then(function (r) {
      if (mine !== opening) return; // pressed again, changed or left in the meantime
      loading = false;
      if (r.list) { presets = r.list; drawMenu(); }
      else say("presets-unread", "Your presets could not be read. Nothing was changed.", r.why);
    });
  }
  function drawMenu() {
    var where = el("div", NOTE + ";font-size:12px", "Edit presets in " + WHERE);
    if (!presets.length) { openPopup([where]); return; }
    var menu = el("div"), note = el("div", NOTE + ";display:none"), rows = [];
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", "Instruction presets");
    note.setAttribute("role", "status");
    presets.forEach(function (p) {
      var b = entry("menuitemradio", p.name, function () { choose(p, ""); });
      b.title = p.name;
      b.setAttribute("aria-checked", "false");
      if (!p.text.trim()) b.appendChild(el("span", "flex:none;font-size:12px;opacity:.75", "clears the text"));
      var tick = el("span", "flex:none;visibility:hidden", "\u2713");
      tick.setAttribute("aria-hidden", "true");
      b.appendChild(tick);
      rows.push({ b: b, tick: tick, text: p.text });
      menu.appendChild(b);
    });
    if (!openPopup([menu, note, where], rows[0].b)) return;
    var mine = opened;
    // Only to show what is active; a choice reads again.
    readProfile().then(function (profile) {
      if (!popup || mine !== opened) return;
      var hit = false;
      rows.forEach(function (r) {
        if (!profile.ok || !same(r.text, profile.text)) return;
        hit = true;
        r.b.setAttribute("aria-checked", "true");
        r.tick.style.visibility = "visible";
      });
      if (!profile.ok) { log(profile.key, profile.what); note.textContent = "The current text could not be read."; }
      else if (!hit && profile.text.trim()) note.textContent = "Current text is not saved as a preset";
      note.style.display = note.textContent ? "" : "none";
      place();
    });
  }
  function openAsk(preset, lost, agreed) {
    var ask = el("div", "padding:6px 8px", "Replace the current instructions?" + (preset.text.trim() ? " " : " This preset clears them. ") + lost +
      " To keep the text, cancel and add it as a preset in " + WHERE + ".");
    var row = el("div", "display:flex;gap:6px;padding:4px 3px");
    var yes = answer("Replace", function () { choose(preset, agreed); });
    var no = answer("Cancel", closePopup);
    row.appendChild(yes);
    row.appendChild(no);
    ask.id = "cdb-prefs-presets-ask";
    row.setAttribute("role", "group");
    row.setAttribute("aria-labelledby", ask.id);
    ask.setAttribute("role", "status");
    if (openPopup([ask, row], no)) awaitPaint();
    else say("ask-no-button", "Nothing was changed. Choose the preset again.", "the button was gone when the question was due");
  }

  // --- the button ----------------------------------------------------------------------------
  function makeButton() {
    var b = el("button", PLAIN + "display:inline-flex;flex:none;align-self:flex-start;align-items:center;gap:5px;padding:3px 7px;" +
      "background:transparent;font-size:12px;line-height:1.4;white-space:nowrap");
    b.type = "button";
    b.setAttribute(OURS, "button");
    b.setAttribute("aria-haspopup", "true");
    b.setAttribute("aria-expanded", "false");
    b.appendChild(kit.mark());
    b.appendChild(el("span", "", "Presets"));
    b.addEventListener("mousedown", function (ev) { ev.preventDefault(); });
    b.addEventListener("click", function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      if (popup) dismiss();
      else if (loading) { opening++; loading = false; }
      else openMenu();
    });
    b.addEventListener("keydown", function (ev) {
      if (ev.repeat && isPressKey(ev)) ev.preventDefault();
      if (ev.key !== "ArrowDown") return;
      ev.preventDefault();
      ev.stopPropagation();
      if (!held) openMenu();
    });
    return b;
  }
  function label() {
    if (!button) return;
    var old = isOutdated();
    var tip = old ? "The field shows an old text. Close and reopen Settings before you edit it." : "Instruction presets (Claude Desktop Extra)";
    var text = old ? "Presets - reopen Settings" : "Presets";
    if (button.lastChild.textContent !== text) button.lastChild.textContent = text;
    if (button.title !== tip) { button.title = tip; button.setAttribute("aria-label", old ? "Presets. " + tip : tip); }
  }
  function removeButton() {
    closePopup();
    if (button) button.remove();
    button = null;
  }
  // Where the button goes: { host, after } or null.
  function placeFor(field) {
    var row = field.closest(ROW);
    var text = row && row.querySelector(TEXT);
    if (text) return { host: text.parentNode, after: null };
    var section = field.closest("section");
    var title = section && section.querySelector(TITLE);
    if (!title || !title.parentNode) return null;
    log("row-text", "no [data-settings-text] in the field's row, the button stands after the group title");
    return { host: title.parentNode, after: title };
  }
  function onPage() {
    var test = location.protocol === "file:" && document.documentElement.getAttribute("data-cdb-test-path");
    return PAGE.test(test || location.pathname) || PAGE.test(location.hash) || !!document.querySelector(NAV);
  }
  // Is a page of Anthropic's settings on the screen? One of our Extra pages leaves the
  // address as it was and hides Anthropic's page, field and all, without removing it.
  function panelShown() { return Array.prototype.some.call(document.querySelectorAll(TITLE), kit.shown); }
  function whatIsMissing() {
    var field = findField();
    if (field) return field.disabled || placeFor(field) ? "" : "place";
    return onPage() && panelShown() ? "field" : "";
  }

  var missing = null;
  function draw() {
    var field = findField();
    // Locked by the organization: nothing of ours.
    var at = field && !field.disabled ? placeFor(field) : null;
    if (!at) {
      removeButton();
      if (!missing && whatIsMissing()) missing = setTimeout(function () {
        missing = null;
        var key = whatIsMissing();
        if (key === "field") log("field", "no " + FIELD + " on the personalization page (also when the organization turned an empty text off, or when it did not load)");
        if (key === "place") log("place", "no place for the button beside the field");
      }, MISSING_MS);
      return;
    }
    if (missing) { clearTimeout(missing); missing = null; }
    if (!button) button = makeButton();
    label();
    var right = at.after ? at.after.nextSibling === button : at.host.lastChild === button;
    if (!right) at.host.insertBefore(button, at.after ? at.after.nextSibling : null);
    if (popup) place();
  }

  // --- observers -------------------------------------------------------------------------------
  // `outer` answers only "did a settings surface come or go"; `inner` follows the open one.
  var outer = null, inner = null, watched = null, outerTimer = null, innerTimer = null;
  function ours(n) { return n.nodeType === 1 && n.hasAttribute(OURS); }
  function foreign(records) {
    return records.some(function (r) {
      if (r.target.nodeType === 1 && r.target.closest("[" + OURS + "]")) return false;
      if (r.type === "attributes") return true;
      return Array.prototype.some.call(r.addedNodes, function (n) { return !ours(n); }) ||
        Array.prototype.some.call(r.removedNodes, function () { return true; });
    });
  }
  function leave() {
    if (inner) inner.disconnect();
    inner = watched = null;
    clearTimeout(innerTimer);
    clearTimeout(missing);
    innerTimer = missing = outdated = null;
    opening++;
    loading = false;
    presets = [];
    removeButton();
  }
  function look() {
    if (watched && watched.isConnected && watched.querySelector(SURFACE)) return;
    if (watched) leave();
    var s = document.querySelector(SURFACE);
    if (!s) return;
    watched = s.closest('[role="dialog"]') || s.closest("main") || document.body;
    inner = new MutationObserver(function (records) {
      if (innerTimer || !foreign(records)) return;
      innerTimer = setTimeout(function () { innerTimer = null; look(); if (watched) draw(); }, DEBOUNCE_MS);
    });
    inner.observe(watched, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
    draw();
  }

  window.__cdbChat.define("prefs-presets", {
    // opts holds a number that changes with the list, never the list.
    start: function (k) {
      kit = k;
      warn = k.warner("prefs-presets");
      life++;
      outer = new MutationObserver(function (records) {
        if (outerTimer || !foreign(records)) return;
        outerTimer = setTimeout(function () { outerTimer = null; look(); }, DEBOUNCE_MS);
      });
      outer.observe(document.body, { childList: true, subtree: true });
      look();
    },
    update: forget,
    stop: function () {
      life++;
      if (outer) outer.disconnect();
      outer = null;
      clearTimeout(outerTimer);
      outerTimer = null;
      leave();
      kit = null;
    }
  });
})();
