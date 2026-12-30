/*
 * settings-writer.mjs - one set of checks for every module that rewrites
 * claude-desktop-extra.json(c): the file keeps its permission bits and stays a
 * symlink, and the one-time .cdb-bak copy is never wider than its source.
 *
 * `fresh()` returns { dir, write }: an empty userData dir and a call that makes
 * the module's REAL writer change the settings file there, resolving to the
 * writer's { ok } result.
 */
import fs, { chmodSync, existsSync, linkSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync,
         rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Text in a value that looks like JSON punctuation, and real trailing commas around it.
const TEXTS = { list: "Lists end in ,] or ,} here", quote: 'a",] b', slash: "C:\\\\", url: "https://x//y,} /* ,] */ // z", gap: "x, \t ] , }", br: "one,\n] two" };
const TRICKY = "{\r\n  \"keepMe\": 1, // mine ,]\r\n  \"texts\": " + JSON.stringify(TEXTS) + ",\r\n  \"list\": [\"a\",],\r\n" +
  "  \"deep\": {\"x\": [1, {\"y\": \"z ,}\",},/* ,} */],\r\n  },\r\n}\r\n";
const KEPT = { keepMe: 1, texts: TEXTS, list: ["a"], deep: { x: [1, { y: "z ,}" }] } };

// One comment and trailing-comma stripper: only what is outside a string goes.
export function checkStripper(ok, label, strip) {
  let got = "";
  try { got = JSON.stringify(JSON.parse(strip(TRICKY))); } catch (e) { got = "threw: " + e.message; }
  ok(got === JSON.stringify(KEPT), label + ": a comma before ] or } inside a string stays, a trailing one goes" + (got === JSON.stringify(KEPT) ? "" : " -> " + got));
}
// The stripper `name` out of a source file, on one line or closed at its own indent.
export function stripperIn(source, name) {
  const m = source.match(new RegExp("^([ \\t]*)function " + name + "\\(s\\) ?\\{(?:[^\\n]*\\}$|\\n[\\s\\S]*?\\n\\1\\}$)", "m"));
  if (!m) throw new Error("no function " + name + "(s)");
  return new Function("return " + m[0].trim())();
}
export const TRICKY_TEXT = TRICKY, TRICKY_KEPT = KEPT;

export async function checkSettingsWriter({ label, ok, fresh, file = "claude-desktop-extra.json", backup = true }) {
  const SEED = '{"keepMe":1}\n';
  const COMMENTED = '// mine\n{"keepMe":1}\n';
  const mode = (p) => statSync(p).mode & 0o777;
  const text = (p) => (existsSync(p) ? readFileSync(p, "utf8") : null);
  const seed = (p, m, body = SEED) => { writeFileSync(p, body); chmodSync(p, m); };
  const changed = (p, body = SEED) => text(p) !== null && text(p) !== body && text(p).includes("keepMe");
  const tree = (d) => readdirSync(d, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? tree(join(d, e.name)).map((n) => e.name + "/" + n) : [e.name])).sort();
  const noTmp = (d) => !tree(d).some((n) => n.endsWith(".cdb-tmp"));
  const isLink = (p, to) => lstatSync(p).isSymbolicLink() && readlinkSync(p) === to;
  const made = [];
  const run = async (name, body) => {
    const w = fresh();
    made.push(w.dir);
    let good = false, note = "";
    try { good = await body(w.dir, join(w.dir, file), w.write); }
    catch (e) { note = " (threw: " + e.message + ")"; }
    ok(good === true, label + ": " + name + note);
  };
  const umask = process.umask(0o022);
  try {
    for (const m of [0o600, 0o640, 0o664]) {
      await run("a " + m.toString(8) + " file keeps its mode", async (dir, p, write) => {
        seed(p, m);
        const r = await write();
        return r.ok === true && changed(p) && mode(p) === m && noTmp(dir);
      });
    }
    await run("stored text with ,] and ,} inside is kept, real trailing commas go", async (dir, p, write) => {
      seed(p, 0o600, TRICKY);
      const r = await write();
      // One writer edits the .jsonc in place and leaves its comments.
      const now = JSON.parse(text(p).replace(/("(?:[^"\\]|\\.)*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m, q) => q || "")
        .replace(/("(?:[^"\\]|\\.)*")|,(\s*[}\]])/g, (m, q, close) => q || close));
      return r.ok === true && text(p) !== TRICKY && Object.keys(KEPT).every((k) => JSON.stringify(now[k]) === JSON.stringify(KEPT[k]));
    });
    await run("a new file gets the default mode", async (dir, p, write) => {
      const r = await write();
      return r.ok === true && mode(p) === 0o644;
    });
    await run("a symlinked file stays a link and its target is written", async (dir, p, write) => {
      mkdirSync(join(dir, "dot"));
      seed(join(dir, "dot", "real"), 0o600);
      symlinkSync("dot/real", p);
      // A temp file next to the link (EXDEV on real setups) would hit this.
      mkdirSync(p + ".cdb-tmp");
      const r = await write();
      return r.ok === true && isLink(p, "dot/real") && changed(join(dir, "dot", "real")) &&
        mode(join(dir, "dot", "real")) === 0o600 && noTmp(dir);
    });
    await run("a dangling link gets its target created", async (dir, p, write) => {
      mkdirSync(join(dir, "dot"));
      symlinkSync("dot/new", p);
      const r = await write();
      return r.ok === true && isLink(p, "dot/new") && text(join(dir, "dot", "new")) !== null && noTmp(dir);
    });
    await run("a dangling link without a parent directory fails and stays", async (dir, p, write) => {
      symlinkSync("gone/new", p);
      const r = await write();
      return r.ok === false && isLink(p, "gone/new") && !existsSync(join(dir, "gone")) && noTmp(dir);
    });
    await run("a leftover 644 temp file is not written into", async (dir, p, write) => {
      seed(p, 0o600);
      seed(p + ".cdb-tmp", 0o644, "stale");
      linkSync(p + ".cdb-tmp", join(dir, "peek"));
      const r = await write();
      return r.ok === true && changed(p) && mode(p) === 0o600 && text(join(dir, "peek")) === "stale" && noTmp(dir);
    });
    await run("a leftover read-only temp file does not block the save", async (dir, p, write) => {
      seed(p, 0o600);
      seed(p + ".cdb-tmp", 0o400, "stale");
      const r = await write();
      return r.ok === true && changed(p) && mode(p) === 0o600 && noTmp(dir);
    });
    await run("a leftover temp link is not followed", async (dir, p, write) => {
      seed(p, 0o600);
      seed(join(dir, "other"), 0o644, "other");
      symlinkSync("other", p + ".cdb-tmp");
      const r = await write();
      return r.ok === true && changed(p) && lstatSync(p).isFile() && text(join(dir, "other")) === "other" && noTmp(dir);
    });
    for (const exists of [false, true]) {
      await run((exists ? "a" : "a dangling") + " link through a directory link and .. resolves as the kernel does", async (dir, p, write) => {
        mkdirSync(join(dir, "far", "sub"), { recursive: true });
        symlinkSync("far/sub", join(dir, "dl"));
        if (exists) seed(join(dir, "far", "new"), 0o600);
        symlinkSync("dl/../new", p);
        const r = await write();
        return r.ok === true && isLink(p, "dl/../new") && text(join(dir, "far", "new")) !== null &&
          (!exists || changed(join(dir, "far", "new"))) && !existsSync(join(dir, "new")) && noTmp(dir);
      });
    }
    await run("a relative link in a linked userData directory resolves from the real one", async (dir, p, write) => {
      const far = dir + "-far";
      made.push(far);
      mkdirSync(join(far, "userData"), { recursive: true });
      mkdirSync(join(far, "dot"));
      rmSync(dir, { recursive: true, force: true });
      symlinkSync(join(far, "userData"), dir);
      symlinkSync("../dot/new", p);
      const r = await write();
      return r.ok === true && isLink(p, "../dot/new") && text(join(far, "dot", "new")) !== null;
    });
    await run("a failed rename leaves no temp file and the file as it was", async (dir, p, write) => {
      seed(p, 0o600);
      const rename = fs.renameSync;
      fs.renameSync = () => { throw Object.assign(new Error("EXDEV"), { code: "EXDEV" }); };
      try {
        const r = await write();
        return r.ok === false && text(p) === SEED && noTmp(dir);
      } finally { fs.renameSync = rename; }
    });
    await run("an unreadable mode becomes 600", async (dir, p, write) => {
      seed(p, 0o640);
      const stat = fs.statSync;
      fs.statSync = (f, ...rest) => {
        if (f === p) throw Object.assign(new Error("EACCES"), { code: "EACCES" });
        return stat(f, ...rest);
      };
      try {
        const r = await write();
        fs.statSync = stat;
        return r.ok === true && changed(p) && mode(p) === 0o600;
      } finally { fs.statSync = stat; }
    });
    await run("an existing wider .cdb-bak is narrowed, its content kept", async (dir, p, write) => {
      seed(p, 0o600);
      seed(p + ".cdb-bak", 0o644, "old copy");
      const r = await write();
      return r.ok === true && mode(p + ".cdb-bak") === 0o600 && text(p + ".cdb-bak") === "old copy";
    });
    await run("a narrower .cdb-bak is not widened", async (dir, p, write) => {
      seed(p, 0o644);
      seed(p + ".cdb-bak", 0o400, "old copy");
      const r = await write();
      return r.ok === true && mode(p + ".cdb-bak") === 0o400;
    });
    // Root may write anywhere, so the two read-only cases prove nothing there.
    if (process.getuid() !== 0) {
      for (const [what, dirMode, fileMode] of [["directory", 0o555, 0o644], ["file", 0o755, 0o444]]) {
        await run("a link to a read-only " + what + " fails and changes nothing", async (dir, p, write) => {
          const dot = join(dir, "dot");
          mkdirSync(dot);
          seed(join(dot, "real"), fileMode);
          chmodSync(dot, dirMode);
          symlinkSync("dot/real", p);
          try {
            const r = await write();
            return r.ok === false && isLink(p, "dot/real") && text(join(dot, "real")) === SEED &&
              mode(join(dot, "real")) === fileMode && tree(dot).join() === "real" && noTmp(dir);
          } finally { chmodSync(dot, 0o755); }
        });
      }
    }
    if (backup) {
      for (const m of [0o600, 0o664]) {
        await run("the .cdb-bak copy of a " + m.toString(8) + " file has its mode", async (dir, p, write) => {
          seed(p, m, COMMENTED);
          const r = await write();
          return r.ok === true && text(p + ".cdb-bak") === COMMENTED && mode(p + ".cdb-bak") === m;
        });
      }
      await run("the .cdb-bak copy is made when the path cannot be resolved", async (dir, p, write) => {
        seed(p, 0o600, COMMENTED);
        const native = fs.realpathSync.native;
        fs.realpathSync.native = (f, ...rest) => {
          if (f === p) throw new Error("no realpath");
          return native(f, ...rest);
        };
        try {
          const r = await write();
          return r.ok === true && text(p + ".cdb-bak") === COMMENTED && mode(p + ".cdb-bak") === 0o600;
        } finally { fs.realpathSync.native = native; }
      });
      await run("the .cdb-bak copy of a symlinked file sits next to the real file", async (dir, p, write) => {
        mkdirSync(join(dir, "dot"));
        const real = join(dir, "dot", "real");
        seed(real, 0o600, COMMENTED);
        symlinkSync("dot/real", p);
        const r = await write();
        return r.ok === true && text(real + ".cdb-bak") === COMMENTED && mode(real + ".cdb-bak") === 0o600 &&
          !existsSync(p + ".cdb-bak");
      });
    }
  } finally {
    process.umask(umask);
    made.forEach((d) => rmSync(d, { recursive: true, force: true }));
  }
}
