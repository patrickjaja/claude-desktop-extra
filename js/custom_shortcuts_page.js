/*
 * custom_shortcuts_page.js - page-side action executor for Custom Shortcuts
 * (issues #350, #352).
 *
 * Embedded by patches/community/add_feature_custom_shortcuts.nim into
 * js/custom_shortcuts_main.js and executed via webContents.executeJavaScript()
 * on claude.ai / claude.com / app://localhost (non-setup) views that carry
 * window.cdbExtra.
 *
 * Exposes window.__cdbCustomShortcuts:
 *   trigger(actionId, opts)      -> Promise<{ ok, action, detail?, reason? }>
 *   notice(text, isError)        -> true (one line on screen, for the main process)
 *   isRecordingShortcut()        -> boolean
 *   state()                      -> diagnostic snapshot
 *
 * Anchors (derived from ion-dist 5.11492.5, Code tab Read Aloud from 6.28899.6;
 * inventoried in baseline/CUSTOM_SHORTCUTS_ANCHORS.md):
 *   - Read Aloud: found, judged and pressed by the shared chat helper
 *       (window.__cdbChat, js/chat_page_kit_page.js; its anchors are in
 *       baseline/CHAT_FEATURES_ANCHORS.md). Own anchors, only to wake a
 *       control that is not drawn yet:
 *       [data-testid="message-actions"][data-deferred],
 *       [data-cds="MessageActions"][data-deferred], [data-message-actions]
 *       [data-press-renders-now] on the Read Aloud button, [data-transcript-tail-turn]
 *   - Own messages: the helper's row functions, [data-autoscroll-container] with its
 *       scroll-padding-top, and the page's GrowthBook client for flag 2149681774
 *   - Voice Mode:
 *       button[aria-label="Use voice mode"]
 *       React fiber props: qR ({ state, onStart, onEnd, onCancel, onToggleMute }),
 *       xR ({ onPrimaryClick, items })
 *   - Send Now (queued messages):
 *       button[data-testid="awaiting-turn-send-now"]
 *       React fiber props: onSendNow / onSendNowChord
 *   - Recording guard:
 *       [data-keyboard-shortcut-input]
 *
 * Every missing anchor degrades cleanly to a short floating notice and a
 * deduped [cdb-shortcuts] warning (console.warn + cdbExtra.diag) — never throws.
 */
(function () {
  "use strict";

  if (window.__cdbCustomShortcuts && window.__cdbCustomShortcuts._installed) {
    return "custom-shortcuts: already installed";
  }

  var api = window.cdbExtra;
  if (!api || typeof api.diag !== "function") {
    return "custom-shortcuts: skipped, no cdbExtra in this view";
  }

  var SETTINGS_DIALOG_SEL = '[role="dialog"]';
  var DEFERRED_ACTIONS_SEL =
    '[data-testid="message-actions"][data-deferred], [data-cds="MessageActions"][data-deferred], ' +
    '[data-message-actions]:has(> button.sr-only)'; // the Code tab's form of it
  var ACTIONS_BOX_SEL = '[data-testid="message-actions"], [data-cds="MessageActions"]';
  var TAIL_TURN_SEL = "[data-transcript-tail-turn]";
  var VOICE_BTN_SEL = 'button[aria-label="Use voice mode"]';
  var SEND_NOW_SEL = 'button[data-testid="awaiting-turn-send-now"]';
  var RECORDING_INPUT_SEL = "[data-keyboard-shortcut-input]";

  var MAX_FIBER_HOPS = 25;
  // A control gets its state up to 0.8 s after its row (2026-12-29).
  var DRAWN_WAIT_MS = 1200;
  var NEW_CHAT_POLL_MS = 60;
  var NEW_CHAT_TIMEOUT_MS = 4500;
  var VOICE_MISTAP_SETTLE_MS = 400;

  var warned = {};
  function warnOnce(key, msg) {
    if (warned[key]) return;
    warned[key] = true;
    var line = "[cdb-shortcuts] " + key + ": " + msg;
    try { console.warn(line); } catch (e) {}
    try { api.diag(line); } catch (e2) {}
  }

  var toastEl = null;
  var toastTimer = null;
  function showNotice(text, isError) {
    try {
      if (!document.body) return;
      if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
      if (!toastEl || !toastEl.isConnected) {
        toastEl = document.createElement("div");
        toastEl.className = "cdb-sc-toast";
        toastEl.setAttribute("role", "status");
        toastEl.setAttribute("aria-live", "polite");
        toastEl.style.cssText = [
          "position:fixed",
          "right:22px",
          "bottom:22px",
          "z-index:2147483647",
          "max-width:min(360px,80vw)",
          "padding:9px 14px",
          "border-radius:10px",
          "font-size:12px",
          "line-height:1.4",
          "pointer-events:none",
          "box-shadow:0 8px 24px rgba(0,0,0,0.22)",
          "backdrop-filter:blur(12px)",
          "transition:opacity 0.16s ease",
          "opacity:0"
        ].join(";");
        document.body.appendChild(toastEl);
      }
      toastEl.style.background = "var(--cds-surface-popover, rgba(24,24,28,0.92))";
      toastEl.style.color = "var(--cds-text-primary, #f4f4f6)";
      toastEl.style.border = isError
        ? "1px solid rgba(229, 72, 77, 0.7)"
        : "1px solid var(--cds-border, rgba(160,160,175,0.28))";
      toastEl.textContent = String(text || "");
      void toastEl.offsetWidth;
      toastEl.style.opacity = "1";
      toastTimer = setTimeout(function () {
        if (toastEl) toastEl.style.opacity = "0";
      }, 2400);
    } catch (e) {}
  }

  // Upstream's recorders record while they have the focus. Ours (.cdbx-sc-pill) only
  // after a click or Enter: they keep the focus afterwards, and a redraw gives it back.
  function isRecordingShortcut() {
    try {
      var ae = document.activeElement;
      var input = ae && typeof ae.closest === "function" ? ae.closest(RECORDING_INPUT_SEL) : null;
      return !!input && (!input.classList.contains("cdbx-sc-pill") || input.classList.contains("cdbx-sc-recording"));
    } catch (e) {
      return false;
    }
  }

  // Keep main's before-input-event / globalShortcut suppression in sync
  // whenever ANY shortcut recorder input in the view (both ours and
  // upstream's Desktop app ones) takes or drops focus. Always emit true on
  // focusin so redraws that detach the prior focused pill never leave main out
  // of sync.
  // An input that is taken out of the page tells nobody, so it is looked after as long
  // as main believes in a recording.
  var lastRecordingNotified = false, recordingWatch = null;
  function notifyRecording(active) {
    var next = active === true;
    lastRecordingNotified = next;
    if (recordingWatch) { clearInterval(recordingWatch); recordingWatch = null; }
    if (next) recordingWatch = setInterval(function () { if (document.hidden || !isRecordingShortcut()) notifyRecording(false); }, 200);
    try {
      if (typeof api.customShortcutsRecording === "function") {
        api.customShortcutsRecording(next);
      }
    } catch (e) {}
  }
  try {
    document.addEventListener("focusin", function () {
      if (isRecordingShortcut()) notifyRecording(true);
      else if (lastRecordingNotified) notifyRecording(false);
    }, true);
    document.addEventListener("focusout", function () {
      setTimeout(function () {
        if (!isRecordingShortcut() && lastRecordingNotified) notifyRecording(false);
      }, 0);
    }, true);
    ["blur", "pagehide"].forEach(function (type) {
      window.addEventListener(type, function () {
        if (lastRecordingNotified) notifyRecording(false);
      });
    });
  } catch (e) {}

  function fiberOf(node) {
    if (!node || typeof node !== "object") return null;
    try {
      var keys = Object.keys(node);
      for (var i = 0; i < keys.length; i++) {
        if (keys[i].indexOf("__reactFiber$") === 0 || keys[i].indexOf("__reactInternalInstance$") === 0) {
          return node[keys[i]];
        }
      }
    } catch (e) {}
    return null;
  }

  function findFiberAncestorProps(node, predicate) {
    var f = fiberOf(node);
    for (var i = 0; f && i < MAX_FIBER_HOPS; i++, f = f.return) {
      var p = f.memoizedProps;
      if (p && typeof p === "object" && predicate(p)) return p;
    }
    return null;
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    try {
      var cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") return false;
      var r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    } catch (e) {
      return true;
    }
  }

  // --- Read Aloud ------------------------------------------------------------
  // The shared helper decides which reply is meant, whether it is finished and
  // whether its control may be pressed; the main process loads it with this script.
  function chatHelper() {
    var kit = window.__cdbChat;
    return kit && kit.version >= 9 ? kit : null;
  }

  // "playing" / "loading" of a control that may belong to a page behind another tab.
  function activeStateOf(btn) {
    return /^loading/.test(btn.getAttribute("data-state") || "") ? "loading" : "playing";
  }

  // Read Aloud buttons upstream has not drawn yet (rows from history).
  function placeholders(kit) {
    return kit.sel.readAloud.split(",").map(function (s) { return s + "[data-press-renders-now]"; }).join(",");
  }

  // What upstream shows for this reply in place of its action buttons until the
  // pointer comes near.
  function sleepingParts(kit, reply) {
    return Array.prototype.filter.call(
      (reply.root || document).querySelectorAll(DEFERRED_ACTIONS_SEL + ", " + placeholders(kit)),
      function (el) {
        // The helper counts whatever stands around a single reply as its own, the user's
        // message with its action bar included.
        if (!el.closest(kit.sel.row + ", " + kit.sel.tail)) return false;
        var owner = kit.replyOf(el);
        return !!owner && owner.el === reply.el;
      });
  }

  // Hover, as a pointer would. A deferred bar also has a stand-in button that only
  // shows the actions; a Read Aloud placeholder is never clicked, because what a click
  // on one starts was not measured.
  function wake(el) {
    var prevFocus = document.activeElement;
    var deferred = el.matches(DEFERRED_ACTIONS_SEL);
    var bar = deferred ? el : el.closest(ACTIONS_BOX_SEL) || el;
    try {
      el.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, cancelable: true }));
      el.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, cancelable: true }));
      bar.dispatchEvent(new PointerEvent("pointerenter", { bubbles: false, cancelable: false }));
      // Code tab tail outlet: upstream marks it reached on pointerenter of the tail turn.
      var tailTurn = el.closest(TAIL_TURN_SEL);
      if (tailTurn) tailTurn.dispatchEvent(new PointerEvent("pointerenter", { bubbles: false, cancelable: false }));
    } catch (e) {}
    if (deferred) {
      try {
        var srBtn = el.querySelector("button.sr-only, button");
        if (srBtn && !srBtn.disabled) srBtn.click();
      } catch (e2) {}
    }
    try {
      if (prevFocus && prevFocus !== document.activeElement && typeof prevFocus.focus === "function") {
        prevFocus.focus({ preventScroll: true });
      }
    } catch (e3) {}
  }

  // Resolves with the first true answer of test(), asked now, on every change inside
  // the nodes, and a last time after ms.
  function waitForChange(nodes, ms, test) {
    return new Promise(function (resolve) {
      var hit = test();
      if (hit) { resolve(hit); return; }
      var timer = 0;
      var mo = new MutationObserver(function () { finish(test()); });
      function finish(value, last) {
        if (!value && !last) return;
        mo.disconnect();
        clearTimeout(timer);
        resolve(value || null);
      }
      nodes.forEach(function (n) {
        mo.observe(n, {
          childList: true, subtree: true, attributes: true,
          attributeFilter: ["data-state", "data-press-renders-now", "data-deferred", "aria-label", "aria-disabled", "disabled"]
        });
      });
      timer = setTimeout(function () { finish(test(), true); }, ms);
    });
  }

  function readAloudResult(ok, key, value) {
    var out = { ok: ok, action: "readAloud" };
    out[key] = value;
    return out;
  }
  function readAloudMissing(key, what) {
    warnOnce(key, what);
    showNotice("Read Aloud is not available on this message");
    return readAloudResult(false, "reason", "missing-button");
  }

  // Presses an idle control or resumes a paused one. The answer names the state the
  // control has then. "clicked:idle" means upstream did not start within the wait: a
  // refusal of its own (limit, no connection) is shown by upstream itself. The user asked
  // for this press, so a call that is merely not ruled out does not stop it.
  function pressReadAloud(kit, btn, detail) {
    var before = kit.readAloud.info(btn);
    if (before.state === "paused") {
      btn.click();
    } else {
      // manual: a control whose state cannot be told (Code tab, another language) is pressed
      // too, because the user sees and hears what it does.
      var p = kit.readAloud.press(btn, { manual: true });
      if (!p.pressed) {
        if (p.reason === "voice-call") {
          showNotice("Read Aloud is not available during a voice call");
          return Promise.resolve(readAloudResult(false, "reason", "voice-call"));
        }
        if (p.reason === "writing") {
          showNotice("Wait for Claude to finish responding");
          return Promise.resolve(readAloudResult(false, "reason", "streaming"));
        }
        return Promise.resolve(readAloudMissing("read-aloud-refused", "the control cannot be pressed: " + p.reason));
      }
    }
    if (detail) return Promise.resolve(readAloudResult(true, "detail", detail));
    return waitForChange([btn], DRAWN_WAIT_MS, function () {
      var s = kit.readAloud.state(btn);
      return s !== before.state ? s : "";
    }).then(function (s) {
      s = s || before.state;
      return readAloudResult(true, "detail", "clicked:" + (s === "unavailable" ? "unknown" : s));
    });
  }

  // A second key press while the first still waits for its control joins it: two clicks
  // would start and pause at once.
  var readAloudWait = null;
  function triggerReadAloud() {
    if (readAloudWait) return readAloudWait;
    var kit = chatHelper();
    if (!kit) {
      warnOnce("chat-helper-missing", "window.__cdbChat is not in this page");
      showNotice("Read Aloud shortcut is not ready in this window. Reload it and try again.");
      return Promise.resolve(readAloudResult(false, "reason", "no-helper"));
    }

    // 1. Something plays or loads: toggle it, also in a chat behind another tab.
    var active = kit.readAloud.active({ hidden: true });
    if (active && !active.disabled) {
      var st = activeStateOf(active);
      active.click();
      return Promise.resolve(readAloudResult(true, "detail", "toggled-active:" + st));
    }

    // 2. The newest finished reply. One that is still being written is never read.
    var hit = kit.readAloud.newest({ finished: true });
    // The newest reply can be scrolled out of the page while its control stays below the
    // list (Code tab). Only a control that is known to be the newest reply's is taken; an
    // older reply that happens to be drawn is never read in its place.
    var last = kit.newestReply();
    if (!last || last.newestDrawn === false) {
      var tail = kit.readAloud.tail({ root: last && last.root });
      if (tail && tail.newest) return pressReadAloud(kit, tail.button, "");
      // A control below the list is a finished reply's, so there is one to scroll to.
      if (last || tail) {
        showNotice("Scroll down to the latest reply first");
        return Promise.resolve(readAloudResult(false, "reason", "newest-not-drawn"));
      }
    }
    if (!hit) {
      var writing = !!last;
      showNotice(writing ? "Wait for Claude to finish responding" : "No Claude reply to read aloud in this view");
      return Promise.resolve(readAloudResult(false, "reason", writing ? "streaming" : "no-message"));
    }
    var reply = hit.reply;
    // A control that is drawn, whatever its state.
    function drawn() {
      var b = kit.readAloud.find(reply);
      return b && kit.readAloud.info(b).reason !== "not-drawn" ? b : null;
    }
    var direct = drawn();
    if (direct) return pressReadAloud(kit, direct, "");

    // 3. Not drawn yet: wake what stands in for it and wait for the real control.
    var asleep = sleepingParts(kit, reply);
    var deferred = asleep.some(function (el) { return el.matches(DEFERRED_ACTIONS_SEL); });
    var places = reply.rows.map(function (row) { return row.parentElement || row; });
    if (reply.newest && reply.root) {
      places = places.concat(Array.prototype.slice.call(reply.root.querySelectorAll(kit.sel.tail)));
    }
    var waiting = waitForChange(places, DRAWN_WAIT_MS, drawn);
    asleep.forEach(wake);
    readAloudWait = waiting.then(function (btn) {
      readAloudWait = null;
      if (btn) return pressReadAloud(kit, btn, deferred ? "clicked-after-hydrate" : "");
      return asleep.length
        ? readAloudMissing("read-aloud-missing-after-hydrate", "the Read Aloud button stayed undrawn after a hover")
        : readAloudMissing("read-aloud-missing", "a finished reply has neither a Read Aloud button nor deferred actions");
    });
    return readAloudWait;
  }

  function closeSettingsIfOpen() {
    try {
      var dialogs = document.querySelectorAll(SETTINGS_DIALOG_SEL);
      for (var i = 0; i < dialogs.length; i++) {
        var dlg = dialogs[i];
        var isSettings = !!(dlg.querySelector('nav[aria-label="Settings"], .cdbx-item, [data-testid="general-settings"]'));
        if (!isSettings) continue;
        var closeBtn = dlg.querySelector('button[aria-label="Close"], button[aria-label="close"]');
        if (closeBtn && !closeBtn.disabled) {
          closeBtn.click();
          return true;
        }
        // Fallback: dispatch Escape on dialog.
        dlg.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
        return true;
      }
    } catch (e) {}
    return false;
  }

  function isVoiceUnsupportedRoute() {
    var p = "";
    try { p = String(location.pathname || ""); } catch (e) {}
    return /^\/(code|epitaxy|cowork)(\/|$)/.test(p);
  }

  function findActiveVoiceBar() {
    var btns = document.querySelectorAll("button");
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      if (!isVisible(b)) continue;
      var props = findFiberAncestorProps(b, function (p) {
        return (p.state === "active" || p.state === "connecting") &&
          (typeof p.onEnd === "function" || typeof p.onCancel === "function");
      });
      if (props) return { btn: b, props: props };
    }
    // DOM fallback if fiber props changed: look for Stop/Cancel voice pill next to held-voice-mode-button or Mic mute button.
    var stopLabels = ["Stop", "Cancel", "End voice mode"];
    for (var j = 0; j < btns.length; j++) {
      var bj = btns[j];
      if (bj.disabled || !isVisible(bj)) continue;
      var txt = (bj.textContent || "").trim();
      var aria = (bj.getAttribute("aria-label") || "").trim();
      if (stopLabels.indexOf(txt) >= 0 || aria === "End voice mode") {
        // Confirm it belongs to a voice bar (sibling or ancestor has Turn off/on microphone or audio-visualizer bars).
        var parent = bj.parentElement && bj.parentElement.parentElement;
        if (parent && parent.querySelector('button[aria-label="Turn off microphone"], button[aria-label="Turn on microphone"], [data-testid="held-voice-mode-button"], [data-testid="held-voice-control"]')) {
          warnOnce("voice-active-dom-fallback", "matched active voice bar via DOM fallback");
          return { btn: bj, props: null };
        }
      }
    }
    return null;
  }

  function findReactElementInTree(node, predicate, depth) {
    if (!node || depth > 12) return null;
    if (Array.isArray(node)) {
      for (var i = 0; i < node.length; i++) {
        var hit = findReactElementInTree(node[i], predicate, depth + 1);
        if (hit) return hit;
      }
      return null;
    }
    if (typeof node !== "object") return null;
    var p = node.props;
    if (p && typeof p === "object") {
      if (predicate(node)) return node;
      if (p.children) return findReactElementInTree(p.children, predicate, depth + 1);
    }
    return null;
  }

  function findIdleVoiceStarter() {
    // 1. Direct qR idle pill (fiber props state === "idle" && onStart).
    var btns = document.querySelectorAll("button");
    for (var i = 0; i < btns.length; i++) {
      var bi = btns[i];
      if (bi.disabled || !isVisible(bi)) continue;
      var qrProps = findFiberAncestorProps(bi, function (p) {
        return p.state === "idle" && typeof p.onStart === "function";
      });
      if (qrProps) {
        return { kind: "qr", btn: bi, props: qrProps };
      }
    }

    // 2. Direct "Use voice mode" button (standalone OR or split button pinned to voice).
    var direct = document.querySelectorAll(VOICE_BTN_SEL);
    for (var j = 0; j < direct.length; j++) {
      if (!direct[j].disabled && isVisible(direct[j])) {
        return { kind: "direct", btn: direct[j] };
      }
    }

    // 3. Split / compact Voice input button (xR) when Dictate is currently pinned.
    for (var k = 0; k < btns.length; k++) {
      var bk = btns[k];
      if (bk.disabled || !isVisible(bk)) continue;
      var xrProps = findFiberAncestorProps(bk, function (p) {
        return "items" in p && ("onPrimaryClick" in p || p.menuLabel === "Voice input" || p.menuLabel === "Microphone");
      });
      if (xrProps && xrProps.items) {
        // Compact menu carries a direct "Phone" Voice mode item whose onClick is handleStartVoice.
        var phoneItem = findReactElementInTree(xrProps.items, function (el) {
          return el.props && el.props.icon === "Phone" && typeof el.props.onClick === "function";
        }, 0);
        if (phoneItem) {
          return { kind: "item-click", onClick: phoneItem.props.onClick };
        }
        // Split menu carries a "Voice" radio item that pins voice as the primary button.
        var voiceRadio = findReactElementInTree(xrProps.items, function (el) {
          return el.props && el.props.icon === "Voice" && typeof el.props.onClick === "function";
        }, 0);
        if (voiceRadio) {
          return { kind: "pin-then-start", pinVoice: voiceRadio.props.onClick, btn: bk };
        }
      }
    }
    return null;
  }

  function invokeStarterOnce(starter) {
    if (!starter) return Promise.resolve(false);
    if (starter.kind === "qr" && starter.props && typeof starter.props.onStart === "function") {
      starter.props.onStart();
      return Promise.resolve(true);
    }
    if (starter.kind === "item-click" && typeof starter.onClick === "function") {
      starter.onClick();
      return Promise.resolve(true);
    }
    if (starter.kind === "pin-then-start") {
      starter.pinVoice();
      return new Promise(function (resolve) {
        setTimeout(function () {
          var next = findIdleVoiceStarter();
          if (next && next.kind !== "pin-then-start") {
            invokeStarterOnce(next).then(resolve);
          } else {
            resolve(false);
          }
        }, 50);
      });
    }
    if (starter.btn && !starter.btn.disabled) {
      starter.btn.click();
      return Promise.resolve(true);
    }
    return Promise.resolve(false);
  }

  function startVoiceInComposer(bypassMistap) {
    var starter = findIdleVoiceStarter();
    if (!starter) return Promise.resolve(false);
    var needsSettle = bypassMistap || starter.kind === "pin-then-start";
    return invokeStarterOnce(starter).then(function (didInvoke) {
      if (!didInvoke) return false;
      if (!needsSettle) return true;
      // ER() enforces a 350 ms mistap suppression window after composer mount
      // or when pinning Voice flips startsVoice -> true.
      // Check shortly after click; if voice mode stayed idle, retry once after the window.
      return new Promise(function (resolve) {
        setTimeout(function () {
          if (findActiveVoiceBar()) { resolve(true); return; }
          setTimeout(function () {
            if (findActiveVoiceBar()) { resolve(true); return; }
            var retryStarter = findIdleVoiceStarter();
            if (!retryStarter) { resolve(false); return; }
            invokeStarterOnce(retryStarter).then(function (ok2) { resolve(ok2); });
          }, VOICE_MISTAP_SETTLE_MS);
        }, 60);
      });
    });
  }

  function stopActiveVoiceBar(active) {
    if (!active) return false;
    try {
      if (active.props) {
        if (active.props.state === "active" && typeof active.props.onEnd === "function") {
          active.props.onEnd();
          return true;
        }
        if (active.props.state === "connecting" && typeof active.props.onCancel === "function") {
          active.props.onCancel();
          return true;
        }
      }
      if (active.btn && !active.btn.disabled) {
        active.btn.click();
        return true;
      }
    } catch (e) {}
    return false;
  }

  function triggerVoiceMode() {
    closeSettingsIfOpen();
    var active = findActiveVoiceBar();
    if (active) {
      if (stopActiveVoiceBar(active)) {
        return Promise.resolve({ ok: true, action: "voiceMode", detail: "stopped" });
      }
      warnOnce("voice-stop-failed", "failed to trigger active Voice mode stop control");
      return Promise.resolve({ ok: false, action: "voiceMode", reason: "stop-failed" });
    }

    if (isVoiceUnsupportedRoute()) {
      showNotice("Voice mode is only available in Chat");
      return Promise.resolve({ ok: false, action: "voiceMode", reason: "unsupported-route" });
    }

    return startVoiceInComposer(false).then(function (started) {
      if (started) return { ok: true, action: "voiceMode", detail: "started" };
      warnOnce("voice-button-missing", "no Voice mode trigger found in current view");
      showNotice("Voice mode is not available in this view");
      return { ok: false, action: "voiceMode", reason: "missing-button" };
    });
  }

  function clickNewChatFallback() {
    var selectors = [
      'a[href="/new"]',
      'a[href="/new/"]',
      '[data-testid="new-chat-trigger"]',
      'button[aria-label="New chat"]',
      'a[aria-label="New chat"]'
    ];
    for (var i = 0; i < selectors.length; i++) {
      var el = document.querySelector(selectors[i]);
      if (el && !el.disabled && isVisible(el)) {
        el.click();
        return true;
      }
    }
    return false;
  }

  function isNewChatReady() {
    var path = "";
    try { path = String(location.pathname || ""); } catch (e) {}
    if (path !== "/new" && path !== "/") return false;
    if (findActiveVoiceBar()) return false;
    return !!findIdleVoiceStarter();
  }

  function waitForNewChatAndStart(opts) {
    var startedAt = Date.now();
    var navigatedByMain = !!(opts && opts.navigatedByMain);
    var stoppedActive = !!(opts && opts.stoppedActive);

    // If we are already in a clean empty /new composer with no conversation turns
    // and did not just trigger an active voice bar teardown, start immediately. Without the
    // shared helper nobody can tell, so a new chat is opened.
    var kit = chatHelper();
    if (!stoppedActive && isNewChatReady() && kit && !document.querySelector(kit.sel.row)) {
      return startVoiceInComposer(true).then(function (ok) {
        if (ok) return { ok: true, action: "newVoiceChat", detail: "started-in-new" };
        showNotice("Voice mode is not available in this view");
        return { ok: false, action: "newVoiceChat", reason: "missing-button" };
      });
    }

    if (!navigatedByMain) {
      if (!clickNewChatFallback()) {
        warnOnce("new-chat-nav-missing", "no navigation dispatcher or New chat link available");
      }
    }

    return new Promise(function (resolve) {
      function poll() {
        if (isNewChatReady()) {
          // Wait briefly past ER's 350 ms mistap window after /new composer mounts.
          setTimeout(function () {
            startVoiceInComposer(true).then(function (ok) {
              if (ok) {
                resolve({ ok: true, action: "newVoiceChat", detail: "started" });
              } else {
                warnOnce("new-voice-button-missing", "Voice mode trigger missing on /new");
                showNotice("Voice mode is not available in this view");
                resolve({ ok: false, action: "newVoiceChat", reason: "missing-button" });
              }
            });
          }, VOICE_MISTAP_SETTLE_MS);
          return;
        }
        if (Date.now() - startedAt >= NEW_CHAT_TIMEOUT_MS) {
          warnOnce("new-chat-timeout", "timed out waiting for /new Voice mode composer");
          showNotice("Timed out opening a new voice chat", true);
          resolve({ ok: false, action: "newVoiceChat", reason: "timeout" });
          return;
        }
        setTimeout(poll, NEW_CHAT_POLL_MS);
      }
      setTimeout(poll, NEW_CHAT_POLL_MS);
    });
  }

  function triggerNewVoiceChat(opts) {
    closeSettingsIfOpen();
    var active = findActiveVoiceBar();
    var stoppedActive = stopActiveVoiceBar(active);
    var nextOpts = Object.assign({}, opts || {}, { stoppedActive: stoppedActive });
    return waitForNewChatAndStart(nextOpts);
  }

  function isSettingsDialogEl(el) {
    if (!el || typeof el.closest !== "function") return false;
    try {
      var dlg = el.closest(SETTINGS_DIALOG_SEL);
      if (!dlg) return false;
      return !!(dlg.querySelector('nav[aria-label="Settings"], .cdbx-item, [data-testid="general-settings"]'));
    } catch (e) {
      return false;
    }
  }

  function isButtonBusy(btn) {
    if (!btn) return false;
    return btn.getAttribute("aria-busy") === "true" || btn.getAttribute("data-busy") === "true";
  }

  function isButtonDisabled(btn) {
    if (!btn) return true;
    return !!btn.disabled || btn.getAttribute("aria-disabled") === "true";
  }

  function buttonLabelWithoutKbd(btn) {
    if (!btn) return "";
    try {
      if (!btn.querySelector("kbd")) return (btn.textContent || "").trim();
      var clone = btn.cloneNode(true);
      var kbds = clone.querySelectorAll("kbd");
      for (var i = 0; i < kbds.length; i++) kbds[i].remove();
      return (clone.textContent || "").trim();
    } catch (e) {
      return (btn.textContent || "").trim();
    }
  }

  function findSendNowCandidate() {
    // 1. Primary upstream selector: cf7fce8a8 renders data-testid="awaiting-turn-send-now"
    //    on Code, Cowork, and Chat queued-message "Send now" / "Send N now" buttons.
    var direct = document.querySelectorAll(SEND_NOW_SEL);
    var sawBusy = false;
    var sawDisabled = false;
    for (var i = direct.length - 1; i >= 0; i--) {
      var b = direct[i];
      if (!isVisible(b) || isSettingsDialogEl(b)) continue;
      if (isButtonBusy(b)) { sawBusy = true; continue; }
      if (isButtonDisabled(b)) { sawDisabled = true; continue; }
      return { btn: b, source: "testid" };
    }
    if (sawBusy) return { btn: null, reason: "busy" };
    if (sawDisabled) return { btn: null, reason: "disabled" };

    // 2. Fallback: React fiber props (onSendNow) paired with button-level marker
    //    or "Send [N] now" label (never clicks sibling row buttons like Remove),
    //    or plain visible "Send [N] now" button (also covers held-message banners).
    var labelRe = /^Send(?:\s+\d+)?\s+now$/i;
    var btns = document.querySelectorAll("button");
    var fiberHit = null;
    var labelHit = null;
    for (var j = btns.length - 1; j >= 0; j--) {
      var bj = btns[j];
      if (!isVisible(bj) || isSettingsDialogEl(bj)) continue;
      var lbl = buttonLabelWithoutKbd(bj);
      var hasSendMarker = bj.hasAttribute("data-press-renders-now") ||
        bj.hasAttribute("data-transcript-continues-turn");
      var matchesLabel = labelRe.test(lbl);
      if (!hasSendMarker && !matchesLabel) continue;
      var props = findFiberAncestorProps(bj, function (p) {
        return typeof p.onSendNow === "function";
      });
      if (props) {
        if (isButtonBusy(bj)) { sawBusy = true; continue; }
        if (isButtonDisabled(bj)) { sawDisabled = true; continue; }
        if (!fiberHit) fiberHit = bj;
        continue;
      }
      if (matchesLabel) {
        if (isButtonBusy(bj)) { sawBusy = true; continue; }
        if (isButtonDisabled(bj)) { sawDisabled = true; continue; }
        if (!labelHit) labelHit = bj;
      }
    }
    if (fiberHit) {
      warnOnce("send-now-fiber-fallback", "matched Send now button via fiber props");
      return { btn: fiberHit, source: "fiber" };
    }
    if (labelHit) {
      warnOnce("send-now-label-fallback", "matched Send now button via label fallback");
      return { btn: labelHit, source: "label" };
    }
    if (sawBusy) return { btn: null, reason: "busy" };
    if (sawDisabled) return { btn: null, reason: "disabled" };
    return { btn: null, reason: "no-queued-message" };
  }

  function triggerSendNow() {
    var hit = findSendNowCandidate();
    if (hit.btn) {
      hit.btn.click();
      return Promise.resolve({ ok: true, action: "sendNow", detail: "clicked:" + hit.source });
    }
    if (hit.reason === "busy") {
      showNotice("Queued message is already being sent");
      return Promise.resolve({ ok: false, action: "sendNow", reason: "busy" });
    }
    if (hit.reason === "disabled") {
      showNotice("Send now is currently unavailable");
      return Promise.resolve({ ok: false, action: "sendNow", reason: "disabled" });
    }
    showNotice("No queued message ready to send now");
    return Promise.resolve({ ok: false, action: "sendNow", reason: "no-queued-message" });
  }

  // --- own messages, export, notices for the main process -----------------------
  var onceSaid = {};
  function noticeOnce(key, text) {
    if (onceSaid[key]) return;
    onceSaid[key] = true;
    showNotice(text);
  }
  function answer(ok, action, reason, detail) {
    var out = { ok: ok, action: action };
    if (reason) out.reason = reason;
    if (detail) out.detail = detail;
    return Promise.resolve(out);
  }
  function withoutHelper(action) {
    warnOnce("chat-helper-missing", "window.__cdbChat is not in this page");
    showNotice("This shortcut is not ready in this window. Reload it and try again.");
    return answer(false, action, "no-helper");
  }

  // Anthropic has jump keys of its own (Alt+Up, Alt+Down), behind this feature flag.
  // Where they are on, ours step aside. "on", "off", or "unknown": the page's flags are
  // not there (yet). They come from the server, so an empty list is no answer.
  var UPSTREAM_JUMP_FLAG = "2149681774"; // ccd_prompt_jump
  function upstreamJumps(kit) {
    function client(v) {
      return v && typeof v === "object" && typeof v.isOn === "function" && typeof v.getFeatures === "function" ? v : null;
    }
    var gb = kit.fiberFind(function (p) { return client(p.growthbook) || (p.value && client(p.value.growthbook)); });
    try {
      if (gb && Object.keys(gb.getFeatures() || {}).length) return gb.isOn(UPSTREAM_JUMP_FLAG) === true ? "on" : "off";
    } catch (e) {}
    return "unknown";
  }
  // Counts as off when it cannot be read: the flag was off wherever it was seen, and a
  // moved anchor must not take these two actions away from everybody.
  function upstreamJumpsOn(kit) {
    var is = upstreamJumps(kit);
    if (is === "unknown") warnOnce("feature-flags", "the page's feature flags could not be read; its own jump keys count as off");
    return is === "on";
  }

  // The row to go to, by upstream's own rule: a message counts as "here" while its start
  // is inside the band where a jump puts it, 12 px either way. One whose start is above
  // that band is "above", also when its end is still on screen: going back returns to its
  // start first. Rows that are not drawn are judged by their place in the list.
  function ownMessageTarget(list, top, dir) {
    var scroller = list[top].el && list[top].el.closest("[data-autoscroll-container]");
    if (!scroller) return null;
    var from = scroller.getBoundingClientRect().top;
    var to = from + (parseFloat(getComputedStyle(scroller).scrollPaddingTop) || 0);
    if (dir === "next" && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= 12) return null;
    var above = null;
    for (var i = 0; i < list.length; i++) {
      if (list[i].sender !== "human" || !list[i].ids.length) continue;
      var y = list[i].el ? list[i].el.getBoundingClientRect().top : i < top ? -Infinity : Infinity;
      if (y < from - 12) above = list[i];
      else if (y > to + 12) return dir === "next" ? list[i] : above;
    }
    return dir === "next" ? null : above;
  }

  function triggerOwnMessage(action, dir) {
    var kit = chatHelper();
    if (!kit) return withoutHelper(action);
    // Asked first, on every page: upstream's keys work in the Code tab too, and only this
    // answer makes the main process let them through.
    if (upstreamJumpsOn(kit)) {
      noticeOnce("upstream-keys", "Claude's own jump keys are active: Alt+Up and Alt+Down");
      return answer(false, action, "upstream-keys");
    }
    if (kit.routeKind() !== "chat") {
      showNotice("Works in chats");
      return answer(false, action, "not-a-chat");
    }
    if (!kit.transcript()) return answer(false, action, "no-messages");
    var list = kit.rows.list();
    if (!list) {
      noticeOnce("row-api", "The messages of this chat could not be found");
      return answer(false, action, "no-rows");
    }
    var top = kit.rows.top();
    var target = top === null ? null : ownMessageTarget(list, top, dir);
    if (!target) return answer(false, action, "nothing-to-go-to");
    // By message id: the index can be another one by now.
    var r = kit.rows.scrollTo(target.ids[0], { align: "start" });
    return answer(r.ok, action, r.reason);
  }

  function triggerExportChat() {
    var kit = chatHelper();
    if (!kit) return withoutHelper("exportChat");
    var r = kit.command("chat-export", "open");
    if (r.ok) {
      // The dialog, or a notice of its own when there is nothing to export.
      var said = r.result && r.result.reason;
      return answer(!said, "exportChat", said ? String(said) : "");
    }
    showNotice(r.reason === "off"
      ? "Export a chat is switched off (Settings -> Extra -> Community -> Chat)"
      : "Export a chat did not open");
    return answer(false, "exportChat", r.reason);
  }

  function trigger(actionId, opts) {
    if (actionId === "prevOwnMessage") return triggerOwnMessage(actionId, "prev");
    if (actionId === "nextOwnMessage") return triggerOwnMessage(actionId, "next");
    if (actionId === "exportChat") return triggerExportChat();
    if (actionId === "readAloud") return triggerReadAloud();
    if (actionId === "voiceMode") return triggerVoiceMode();
    if (actionId === "newVoiceChat") return triggerNewVoiceChat(opts);
    if (actionId === "sendNow") return triggerSendNow();
    return Promise.resolve({ ok: false, action: String(actionId || ""), reason: "unknown-action" });
  }

  window.__cdbCustomShortcuts = {
    _installed: true,
    trigger: trigger,
    // For the main process, which asks before it takes Alt+Up or Alt+Down from the page.
    upstreamJumps: function () { var kit = chatHelper(); return kit ? upstreamJumps(kit) : "unknown"; },
    // For the main process: one line on screen.
    notice: function (text, isError) { showNotice(text, isError === true); return true; },
    isRecordingShortcut: isRecordingShortcut,
    state: function () {
      var kit = chatHelper(), playing = 0;
      var msgs = kit ? document.querySelectorAll(kit.sel.row) : [];
      var readBtns = kit ? document.querySelectorAll(kit.sel.readAloud) : [];
      var sendNowBtns = document.querySelectorAll(SEND_NOW_SEL);
      for (var i = 0; kit && i < readBtns.length; i++) {
        if (kit.readAloud.state(readBtns[i]) === "playing") playing++;
      }
      return {
        path: String((location && location.pathname) || ""),
        recording: isRecordingShortcut(),
        chatHelper: kit ? kit.version : 0,
        assistantMessages: msgs.length,
        readAloudButtons: readBtns.length,
        readAloudPlaying: playing,
        voiceActive: !!findActiveVoiceBar(),
        voiceIdleAvailable: !!findIdleVoiceStarter(),
        sendNowButtons: sendNowBtns.length,
        sendNowAvailable: !!findSendNowCandidate().btn
      };
    }
  };

  return "custom-shortcuts: installed";
})();
