/*
 * prefs_presets_main.js - main-process half of the instruction presets, injected
 * by patches/community/add_feature_prefs_presets.nim. It registers the page
 * script (js/prefs_presets_page.js) with the chat page kit. The page gets no list, only
 * a number that changes with it. It writes no config and sends no request.
 *
 * Config: "preferencePresets": { "enabled": true, "presets": [{ "name", "text" }] }
 * in claude-desktop-extra.jsonc / .json. Off unless "enabled" is exactly true.
 *
 * globalThis.__cdbPrefsPresets (Linux only, look it up at call time) holds the rule for
 * the settings page, so that there is one:
 *   LIMITS       { presets, name, text, total }: name, text and total (all texts together)
 *                in characters (code points)
 *   check(list)  { ok: true, presets } ready to be written, or
 *                { ok: false, index, field, error }: index -1 for the list itself, field
 *                "list", "entry", "name" or "text". Only name and text are taken over:
 *                any other key of an entry is dropped without a word
 *   read()       { enabled, presets, leftOut, problem }: what is set now, .jsonc before
 *                .json; leftOut entries are in the file and unusable. problem is null, or
 *                says that this answer is NOT an empty, writable store (leftOut is then at
 *                least 1): "not-an-object" (the key holds something else), "not-a-list"
 *                (its "presets" does) or "no-reader" (the chat page kit is missing)
 * It has no writer.
 *
 * An entry the page cannot use is left out and counted in claude-patches.log
 * ("[prefs-presets] ..."), never with its name or its text. Linux only.
 */
;/*__CDB_PREFS_PRESETS__*/(function () {
  "use strict";
  if (typeof process === "undefined" || process.platform !== "linux") return;

  var KEY = "preferencePresets";
  var MAX_PRESETS = 50, MAX_NAME = 80, MAX_TEXT = 32768; // the last two in code points
  // All texts together. The kit reads the whole file at every page load.
  var MAX_TOTAL = 262144;
  var own = Object.prototype.hasOwnProperty;

  // Runs while a page is being filled, long after "ready"; a line that finds no log
  // sink is tried again with the next page.
  var said = Object.create(null);
  function logOnce(m) {
    if (said[m] || typeof globalThis.__cdbDiag !== "function") return;
    said[m] = true;
    try { globalThis.__cdbDiag("[prefs-presets] " + m); } catch (e) {}
  }

  function isObject(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
  function fits(s, max) {
    return s.length <= max || (s.length <= max * 2 && Array.from(s).length <= max);
  }
  function count(s) {
    var pairs = s.match(/[\ud800-\udbff][\udc00-\udfff]/g);
    return s.length - (pairs ? pairs.length : 0);
  }
  // Why an entry cannot be used, or null. `names` holds the names before it.
  function problemOf(p, names) {
    if (!isObject(p) || !own.call(p, "name") || !own.call(p, "text")) return { field: "entry", error: "a preset needs a name and a text" };
    if (typeof p.name !== "string" || !p.name.trim()) return { field: "name", error: "a preset needs a name" };
    if (!fits(p.name.trim(), MAX_NAME)) return { field: "name", error: "a name has at most " + MAX_NAME + " characters" };
    if (names.has(p.name.trim())) return { field: "name", error: "this name is used twice" };
    if (typeof p.text !== "string") return { field: "text", error: "the text of a preset must be text" };
    if (!fits(p.text, MAX_TEXT)) return { field: "text", error: "a text has at most " + MAX_TEXT + " characters" };
    return null;
  }
  function listOf(v) { return isObject(v) && own.call(v, "presets") ? v.presets : []; }
  function usable(list) {
    var out = [], names = new Set(), total = 0;
    if (!Array.isArray(list)) return out;
    list.forEach(function (p) {
      if (out.length >= MAX_PRESETS || problemOf(p, names)) return;
      var size = count(p.text), name = p.name.trim();
      if (total + size > MAX_TOTAL) return;
      total += size;
      names.add(name);
      out.push({ name: name, text: p.text });
    });
    return out;
  }
  function cleanPresets(v) {
    var list = listOf(v), out = usable(list);
    if (!Array.isArray(list)) logOnce("\"presets\" is not a list, ignored");
    else if (out.length < list.length) {
      logOnce((list.length - out.length) + " of " + list.length + " presets left out (no name or text, name used twice or over " +
        MAX_NAME + " characters, text over " + MAX_TEXT + " characters, all texts together over " +
        MAX_TOTAL + " characters, or more than " + MAX_PRESETS + " presets)");
    }
    return out;
  }
  function isOn(v) { return isObject(v) && own.call(v, "enabled") && v.enabled === true; }

  var last = "", rev = 0;
  function check(list) {
    function no(index, field, error) { return { ok: false, index: index, field: field, error: error }; }
    if (!Array.isArray(list)) return no(-1, "list", "the presets must be a list");
    if (list.length > MAX_PRESETS) return no(-1, "list", "there can be at most " + MAX_PRESETS + " presets");
    var out = [], names = new Set(), total = 0;
    for (var i = 0; i < list.length; i++) {
      var bad = problemOf(list[i], names);
      if (bad) return no(i, bad.field, bad.error);
      var name = list[i].name.trim();
      names.add(name);
      total += count(list[i].text);
      out.push({ name: name, text: list[i].text });
    }
    if (total > MAX_TOTAL) return no(-1, "list", "the texts of all presets together can have at most " + MAX_TOTAL + " characters (now " + total + ")");
    return { ok: true, presets: out };
  }
  function read() {
    var kit = globalThis.__cdbPageFeature, v, problem = null;
    try { v = kit.read(KEY); } catch (e) { problem = "no-reader"; }
    var list = listOf(v), out = usable(list);
    if (!problem && v !== undefined && !isObject(v)) problem = "not-an-object";
    if (!problem && !Array.isArray(list)) problem = "not-a-list";
    return { enabled: isOn(v), presets: out, leftOut: problem ? 1 : list.length - out.length, problem: problem };
  }
  globalThis.__cdbPrefsPresets = Object.freeze({
    LIMITS: Object.freeze({ presets: MAX_PRESETS, name: MAX_NAME, text: MAX_TEXT, total: MAX_TOTAL }), check: check, read: read
  });

  (globalThis.__cdbPageFeatureQ = globalThis.__cdbPageFeatureQ || []).push({
    id: "prefs-presets",
    key: KEY,
    hosts: "1p",
    // Replaced by the patch with the page script as an escaped string.
    src: "__CDB_PREFS_PRESETS_PAGE_SRC__",
    isOn: isOn,
    // The page is told that the list changed, not what is in it: it reads the list through
    // the Extra bridge when the menu is opened.
    opts: function (v) {
      var now = JSON.stringify(cleanPresets(v));
      if (now !== last) { last = now; rev++; }
      return { rev: rev };
    }
  });
})();
