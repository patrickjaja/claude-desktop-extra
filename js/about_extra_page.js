/*
 * about_extra_page.js - renderer half of the About Claude Extra identity card.
 * Evaluated inside about.html via webContents.executeJavaScript() by
 * js/about_extra_main.js. Must be valid standalone JS (node --check).
 */
(function (info) {
  "use strict";

  var SVG_NS = "http://www.w3.org/2000/svg";
  var CARD_ID = "cdb-about-extra-card";

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (typeof text === "string") node.textContent = text;
    return node;
  }

  function makeSvg(viewBox, pathAttrsList) {
    var svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", viewBox);
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    for (var i = 0; i < pathAttrsList.length; i++) {
      var spec = pathAttrsList[i];
      var elem = document.createElementNS(SVG_NS, spec.tag || "path");
      var keys = Object.keys(spec);
      for (var j = 0; j < keys.length; j++) {
        var k = keys[j];
        if (k !== "tag") elem.setAttribute(k, spec[k]);
      }
      svg.appendChild(elem);
    }
    return svg;
  }

  function githubIcon() {
    return makeSvg("0 0 16 16", [
      {
        fill: "currentColor",
        d: "M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z"
      }
    ]);
  }

  function globeIcon() {
    return makeSvg("0 0 16 16", [
      {
        tag: "circle",
        cx: "8",
        cy: "8",
        r: "6.5",
        fill: "none",
        stroke: "currentColor",
        "stroke-width": "1.3"
      },
      {
        fill: "none",
        stroke: "currentColor",
        "stroke-width": "1.2",
        d: "M1.8 8h12.4M8 1.5c1.9 1.8 2.8 4 2.8 6.5S9.9 12.7 8 14.5C6.1 12.7 5.2 10.5 5.2 8S6.1 3.3 8 1.5Z"
      }
    ]);
  }

  function findAboutRoot() {
    var h2 = document.querySelector("h2");
    if (h2 && h2.parentElement) return h2.parentElement;
    return document.querySelector("div.flex.flex-col.items-center");
  }

  function formatLabelText(data) {
    var tag = (data && data.tag) || "";
    var fmt = data && data.formatLabel;
    if (tag && fmt) return tag + " \u00b7 " + fmt;
    return tag || "claude-desktop-extra";
  }

  function formatCopyText(data) {
    var tag = (data && data.tag) || "";
    var fmt = data && data.formatLabel;
    if (tag && fmt) return "claude-desktop-extra " + tag + " (" + fmt + ")";
    if (tag) return "claude-desktop-extra " + tag;
    return "claude-desktop-extra";
  }

  function makeLink(label, url, iconNode) {
    var a = el("a", "cdb-about-link");
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.appendChild(iconNode);
    a.appendChild(el("span", "", label));
    return a;
  }

  function mountOrUpdate(root, data) {
    root.classList.add("cdb-about-root-patched");
    var existing = document.getElementById(CARD_ID);
    var label = formatLabelText(data);
    var copyVal = formatCopyText(data);

    if (existing) {
      var btnEx = existing.querySelector(".cdb-about-build-btn");
      if (btnEx) {
        btnEx.textContent = label;
        btnEx.setAttribute("data-copy-text", copyVal);
        btnEx.setAttribute("aria-label", "Copy build info " + label);
      }
      return existing;
    }

    var card = el("section", "nc-no-drag");
    card.id = CARD_ID;
    card.setAttribute("aria-label", "Claude Desktop Extra");

    var hdr = el("div", "cdb-about-header");
    hdr.appendChild(el("div", "cdb-about-title cdb-about-rainbow", "Claude Desktop Extra"));
    hdr.appendChild(el("div", "cdb-about-subtitle", "Community Linux repackage"));
    card.appendChild(hdr);

    var copyTimer = null;
    var buildBtn = el("button", "cdb-about-build-btn", label);
    buildBtn.type = "button";
    buildBtn.setAttribute("data-copy-text", copyVal);
    buildBtn.setAttribute("aria-label", "Copy build info " + label);
    buildBtn.addEventListener("click", function () {
      var textToCopy = buildBtn.getAttribute("data-copy-text") || copyVal;
      var finish = function () {
        if (copyTimer) clearTimeout(copyTimer);
        buildBtn.textContent = "Copied build info";
        copyTimer = setTimeout(function () {
          buildBtn.textContent = label;
          copyTimer = null;
        }, 2000);
      };
      try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
          navigator.clipboard.writeText(textToCopy).then(finish).catch(function () {});
        }
      } catch (_) {}
    });
    card.appendChild(buildBtn);

    var links = el("div", "cdb-about-links");
    links.appendChild(makeLink("GitHub", data.repoUrl, githubIcon()));
    links.appendChild(makeLink("Website", data.siteUrl, globeIcon()));
    card.appendChild(links);

    root.appendChild(card);
    return card;
  }

  function measureHeight(root) {
    var rH = root ? root.scrollHeight : 0;
    var dH = document.documentElement ? document.documentElement.scrollHeight : 0;
    return Math.ceil(Math.max(rH, dH));
  }

  return new Promise(function (resolve) {
    var settled = false;
    function finish(root) {
      if (settled) return;
      settled = true;
      mountOrUpdate(root, info || {});
      var raf = typeof requestAnimationFrame === "function"
        ? requestAnimationFrame
        : function (fn) { return setTimeout(fn, 0); };
      raf(function () {
        raf(function () {
          resolve({ ok: true, targetHeight: measureHeight(root) });
        });
      });
    }

    var root = findAboutRoot();
    if (root) {
      finish(root);
      return;
    }

    var target = document.body || document.documentElement;
    if (!target || typeof MutationObserver !== "function") {
      resolve({ ok: false, reason: "no-root" });
      return;
    }

    var timer = null;
    var obs = new MutationObserver(function () {
      var found = findAboutRoot();
      if (found) {
        obs.disconnect();
        if (timer) clearTimeout(timer);
        finish(found);
      }
    });
    obs.observe(target, { childList: true, subtree: true });
    timer = setTimeout(function () {
      obs.disconnect();
      if (!settled) {
        settled = true;
        resolve({ ok: false, reason: "timeout" });
      }
    }, 5000);
  });
})
