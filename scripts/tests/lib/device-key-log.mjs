/*
 * scripts/tests/fixtures/device-key-log.tsv as log files, for the two readers that have
 * to agree: __cdbEx_cusKeyState in js/extra_settings_main.js (test-cu-status-main.mjs)
 * and _diag_key_state in scripts/claude-desktop-launcher.sh (test-launcher-diagnose.mjs).
 */
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const START = "[info] Starting app {";
const SECOND = "[info] Quit requested before 'ready'; not creating the main window";
const WINDOW = 512 * 1024; // what both read of main.log for the last connect frame

export const keyLogCases = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures", "device-key-log.tsv"), "utf8")
  .split("\n").filter((x) => x && x[0] !== "#").map((x) => {
    const [want, name, ...lines] = x.split("\t");
    return { want, name, lines, cut: lines.includes("@cut"), killed: lines.includes("@killed") };
  });

// Writes main.log (at `file`) and the rotated main1.log, ... of one case. Time stamps:
// `begin` for the start of the run that counts, `now` for its other lines, `old` for the
// runs before it.
export function writeKeyLog(file, kase, { now, begin: started, old }) {
  const lines = kase.lines[0] === "@nostart" ? kase.lines.slice(1) : [START, ...kase.lines];
  // The starts that are no second one: a quit line takes the latest start away.
  const real = [];
  lines.forEach((x, i) => {
    if (x === START && lines[i - 1] !== "@killed") real.push(i);
    if (x === SECOND) real.pop();
  });
  const begin = real.length ? real[real.length - 1] : -1;
  const files = [""];
  let eol = "\n", last = "";
  lines.forEach((x, i) => {
    const stamp = i < begin ? old : i === begin ? started : now;
    const filler = `${stamp} [info] [process-memory] trigger=interval\n`;
    const top = files.length - 1;
    if (x === "@killed") return;
    if (x === "@crlf") eol = "\r\n";
    else if (x === "@rotate") files.push("");
    else if (x === "@pad") files[top] += filler.repeat(Math.ceil((WINDOW + 4096) / filler.length));
    else if (x === "@cut") {
      const left = WINDOW - (last.length - 5);
      files[top] += filler.repeat(Math.floor(left / filler.length) - 1);
      files[top] += "x".repeat(left - (Math.floor(left / filler.length) - 1) * filler.length - 1) + "\n";
    } else files[top] += (last = (/^ /.test(x) ? x : `${stamp} ${x}`) + eol);
  });
  for (let n = 0; n < 6; n++) {
    const f = n ? file.replace(/\.log$/, n + ".log") : file, text = files[files.length - 1 - n];
    if (text === undefined) rmSync(f, { force: true });
    else writeFileSync(f, text);
  }
}
