/* __CDB_WAVEFORM_CANVAS_PAGE__
 * Page script for patches/linux/fix_dictation_waveform_wayland.nim (#408).
 * Executed through the main frame's executeJavaScript() on dom-ready by
 * js/waveform_canvas_main.js, in every app page and every pop-out window, on
 * native Wayland only.
 *
 * claude.ai's dictation waveform draws its first size on a canvas clone passed
 * through transferControlToOffscreen(), with a main-thread
 * getContext("2d", {willReadFrequently: true}). With some GPU drivers that
 * combination shows as a solid black bar until the size changes. The waveform
 * only draws (clearRect, arc, fill) and never reads pixels back, so asking for
 * a GPU-backed context instead loses nothing.
 *
 * This wraps only HTMLCanvasElement.prototype.transferControlToOffscreen. The
 * returned surface gets its own getContext which turns willReadFrequently off
 * for a "2d" request that asked for it with `true`, and passes everything else
 * through. The options are handed over as a proxy, so every other key is read
 * from the caller's object exactly as the engine would read it.
 * OffscreenCanvas.prototype and canvases that were never transferred are not
 * touched. Every realm has its own HTMLCanvasElement, hence one run per window.
 *
 * The completion value is a status string the main process logs.
 */
(function () {
  var W = window;
  try {
    if (W.__cdbWaveformCanvas) return "already";
    var proto = W.HTMLCanvasElement && W.HTMLCanvasElement.prototype;
    var nativeTransfer = proto && proto.transferControlToOffscreen;
    if (typeof nativeTransfer !== "function") return "unsupported";
    var logged = false;

    var wrapSurface = function (surface) {
      var nativeGetContext = surface.getContext;
      if (typeof nativeGetContext !== "function") return;
      Object.defineProperty(surface, "getContext", {
        configurable: true,
        enumerable: false,
        writable: true,
        value: function getContext(type, options) {
          var args = arguments;
          var rewritten = false;
          try {
            if (type === "2d" && options && options.willReadFrequently === true) {
              // The caller's object may be frozen or reused, and a copy would
              // lose inherited, getter and non-enumerable keys.
              var view = new Proxy({}, {
                get: function (_t, key) {
                  return key === "willReadFrequently" ? false : options[key];
                },
              });
              args = Array.prototype.slice.call(arguments);
              args[1] = view;
              rewritten = true;
            }
          } catch (e) {
            args = arguments;
            rewritten = false;
          }
          var context = nativeGetContext.apply(this, args);
          if (rewritten && !logged) {
            logged = true;
            try {
              // warn: claude.ai-web.log keeps nothing below it.
              console.warn("[cdb-waveform] dictation waveform: drawing the transferred canvas through the GPU path (Wayland fix)");
            } catch (e) {}
          }
          return context;
        },
      });
    };

    proto.transferControlToOffscreen = function transferControlToOffscreen() {
      var surface = nativeTransfer.apply(this, arguments);
      try {
        wrapSurface(surface);
      } catch (e) {
        // The native surface goes back untouched.
      }
      return surface;
    };
    W.__cdbWaveformCanvas = true;
    return "installed";
  } catch (e) {
    return "unsupported";
  }
})();
