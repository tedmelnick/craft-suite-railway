/** Commands this relay refuses to pass on: anything that quits an app, closes or
 *  reverts what is open, or loses work for good (undo history, recovery copies,
 *  saved presets, all settings). Deletes that can be undone (layer.delete,
 *  slide.delete ...) are allowed.
 *
 *  Many app commands carry other commands inside them: command.batch,
 *  engine.batch, action.batch, command.run, ui.command, ui.menu.invoke, macros,
 *  recorded actions, script text, CADCraft's command line. checkCall() looks
 *  inside the parameters too, at any depth.
 *
 *  Limits, on purpose: raw clicks and key presses (ui.click, ui.key, ui.text)
 *  can't be judged here, and script text is only searched for the obvious
 *  spellings. The page's read-only mode blocks all of those.
 *
 *  KEEP IN STEP with the copy in bridge/adapters.js (the page checks again);
 *  server/test/denylist.mjs runs both over the same commands. Owners can add
 *  patterns with the DENYLIST env var (comma-separated, case-insensitive
 *  substrings of a command id). */

const DEFAULT_PATTERNS = [
  "project.close", "document.close", "close.project", "file.close",
  "library.delete", "delete.library", "photo.delete", "photos.delete",
  "library.wipe", "library.clear", "catalog.delete",
  "file.delete", "delete.file",
  "history.clear", "undo.all",
  "library.remove", "reject.delete",
  "composition.delete.all", "project.revert",
];

/** Matched against the lower-cased command id. */
const RULES: RegExp[] = [
  /(^|[._:])quit/,
  /(bulk|all)\.(overwrite|replace|delete)/,
  /^(control:)?close(all)?$/,                                         // CADCraft
  /(^|[.:])(session|package|window|app|doc|activedocument)\.close($|all|other|presentation)/,
  /(^|[.:])(file|session|document|doc|activedocument)\.revert/,
  /(clear|purge|delete)_?(undo|histor)/,                              // edit.clearHistory, edit.purgeUndo
  /histor(y|ies)\.(clear|delete|purge)/,
  /(^|[.:])edit\.purge/,
  /recovery\.discard|discardrecovery|collab\.forgetfile|version\.delete/,
  /(^|[.:])storage\.clear|runshutdownscripts/,
  /(^|[.:])(session|project)\.new$/,                                            // SoundCraft, TextureCraft: replaces what is open
  /(^|[.:])(prefs|shortcuts)\.reset$/,
  /presets?\w*\.(delete|remove)|(delete|remove)\w*preset|(^|[.:])templates\.delete/,
];

/** Commands that lose work only in one app (elsewhere the same id is harmless). */
const APP_RULES: Record<string, RegExp> = {
  // These replace the open project, unsaved changes and undo history included. The app.* ones are
  // their spellings in script text. Found by running every EffectCraft 0.27 command, so look again when it
  // is updated. file.importProject adds a project to the open one and can be undone.
  effectcraft: /(^|[.:])(file\.(newproject|opendemoproject|open|openrecent)|templates\.create)$|^app\.(open|newproject)$/,
  // The same in the other apps that hold one project (tested with FilmCraft 0.21, TextureCraft 0.3 and
  // MaterialCraft 0.1: look again when one is updated). FilmCraft has no command that adds a project.
  filmcraft: /(^|[.:])file\.(newproject|newprojectfromtemplate|opendemoproject|open)$/,
  texturecraft: /(^|[.:])(file\.new|project\.sample)$/,
  materialcraft: /(^|[.:])file\.newatomicsample$/,       // replaces the active package; file.newPackage adds one
  // Every set in the Actions panel, or the chosen ones, gone with no undo step (see addsOnly).
  vectorcraft: /(^|[.:])ui\.actionset\.(clear|reset|replace|delete)$/,
  wordcraft: /(^|[.:])defaults\.reset$/,      // deletes the user's Normal template
  // file.open_in_easyprint uploads the model to an outside company; the Assistant can be pointed at
  // an outside service and told to act without asking; ui.menuPick (which takes a menu label) and
  // ui.intent press things by name, past these rules; the rest lose saved files or work for good.
  solidcraft: /(^|[.:])(file\.(open_in_easyprint|trash)|doc\.recovery_discard|document\.import|settings\.profile\.delete)$|(^|[.:])(ui\.(agent_chat|menupick|intent)$|assistant\.)/,
};

/** Commands that lose work only when asked in a certain way.
 *  FilmCraft: an import with replace empties the project first, even when the import then fails.
 *  SoundCraft: a score export with no path crashes the browser build, and unsaved work with it.
 *  SolidCraft: in its own tab (new_tab: true) file.new and doc.open leave the open design alone;
 *  otherwise they replace it, unsaved changes and undo history included. */
function appParams(c: string, p: Record<string, unknown>, app: string): string | null {
  if (app === "filmcraft" && /(^|[.:])file\.import$/.test(c) && p.replace !== undefined && p.replace !== null && p.replace !== false) return `${c} with replace (it would empty the open project)`;
  if (app === "soundcraft") {
    if (/(^|[.:])file\.(export_sibelius|send_to_sibelius|print_score)$/.test(c) && (typeof p.path !== "string" || !p.path)) return `${c} without a path (it would crash the app)`;
    // Menu items go by their label here. The other two score items ask for a file first.
    if (/(^|[.:])ui\.menu\.invoke$/.test(c) && /sendto\W*sibelius/.test(String(p.path ?? "").toLowerCase().replace(/\s+/g, ""))) return `${c} for Send To Sibelius (it would crash the app); use file.export_sibelius with a path`;
  }
  if (app !== "solidcraft") return null;
  if (/(^|[.:])(file\.new|doc\.open)$/.test(c) && p.new_tab !== true) return `${c} without new_tab: true (it would replace the open design)`;
  if (/(^|[.:])ui\.(documents|window)$/.test(c)) {
    if (/^(close|quit)/i.test(String(p.action ?? ""))) return `${c} with ${p.action}`;
    if (p.answer === "dont_save" || (p.discard_row !== undefined && p.discard_row !== null)) return `${c} without saving`;
  }
  return null;
}

/** VectorCraft's Reset Actions in append mode only adds a set, so it is allowed. */
function addsOnly(c: string, params: unknown, app: string): boolean {
  return app === "vectorcraft" && /(^|[.:])ui\.actionset\.reset$/.test(c)
    && !!params && typeof params === "object" && !Array.isArray(params) && (params as Record<string, unknown>).mode === "append";
}

const ID_KEYS = new Set(["command", "commandid", "cmd", "id", "method"]);
const LIST_KEYS = new Set(["commands", "steps"]);
const SCRIPT_COMMAND = /(^|[._:])(script|lisp)([._]|$)|scripts?\.browse|(run|new|install|check)script|(^|[.:])cmdline\.|plugin\.run/;
// Here every word can start a command, because a space acts as Enter.
const COMMAND_LINE = /(^|[.:])cmdline\.|^(control:)?script$/;
const MAX_DEPTH = 40;

export class Denylist {
  private extra: string[];

  constructor(extraCsv = "") {
    this.extra = extraCsv.split(",").map((p) => p.trim().toLowerCase()).filter(Boolean);
  }

  /** Checks one command id. Returns what matched, or null if it is allowed. */
  check(command: string, app = "", params: unknown = null): string | null {
    const c = String(command ?? "").trim().toLowerCase();
    const hit = DEFAULT_PATTERNS.find((p) => c.includes(p)) ?? this.extra.find((p) => c.includes(p));
    if (hit) return hit;
    if (RULES.some((r) => r.test(c))) return c;
    const own = Object.hasOwn(APP_RULES, app) ? APP_RULES[app] : null;
    if (!own?.test(c) || addsOnly(c, params, app)) return null;
    if (app === "filmcraft") return `${c}; it replaces the open project for good, so the user has to do it in the app`;
    return app === "effectcraft" && /open(recent)?$/.test(c) ? `${c}; file.importProject adds a project to the open one instead` : c;
  }

  /** Checks a file on its way into an app. EffectCraft and FilmCraft open their own project files in
   *  place of the open project, for good. Every other file type is added to what is open. */
  checkImport(name: unknown, url: unknown, app = ""): string | null {
    const type = app === "effectcraft" ? "ecproj" : app === "filmcraft" ? "fcproj" : null;
    if (!type) return null;
    return importNames(name, url).some((n) => new RegExp(`\\.${type}\\s*$`, "i").test(n)) ? `an .${type} file replaces the open project` : null;
  }

  /** Checks a command and everything its parameters would run. */
  checkCall(command: string, params: unknown, app = ""): string | null {
    const outer = this.check(command, app, params);
    if (outer) return outer;
    const c = String(command ?? "").trim().toLowerCase();
    const how = appParams(c, params && typeof params === "object" && !Array.isArray(params) ? params as Record<string, unknown> : {}, app);
    if (how) return how;
    if (params && typeof params === "object" && !Array.isArray(params)) {
      const p = params as Record<string, unknown>;
      const word = (v: unknown) => String(v).toLowerCase();
      if ((p.discard !== undefined && p.discard !== false && p.discard !== null) || word(p.action) === "discard" || word(p.option) === "discard") return `${c} with discard`;
      if (p.save === false && /close/.test(c)) return `${c} without saving`;
    }
    return this.walk(params, app, kindOf(c), 0);
  }

  private walk(value: unknown, app: string, script: ScriptKind, depth: number): string | null {
    if (depth > MAX_DEPTH) return "parameters nested too deeply to check";
    if (typeof value === "string") {
      if (/^\s*[[{]/.test(value)) {           // JSON passed as text
        let inner: unknown;
        try { inner = JSON.parse(value); } catch { inner = undefined; }
        if (inner !== undefined) { const hit = this.walk(inner, app, script, depth + 1); if (hit) return hit; }
      }
      return script ? this.scanScript(value, app, script) : null;
    }
    if (!value || typeof value !== "object") return null;
    if (Array.isArray(value)) {
      // A recorded step can be written [commandId, params].
      if (value.length === 2 && typeof value[0] === "string" && value[1] && typeof value[1] === "object") {
        const hit = this.checkCall(value[0], value[1], app);
        if (hit) return hit;
      }
      for (const v of value) { const hit = this.walk(v, app, script, depth + 1); if (hit) return hit; }
      return null;
    }
    const obj = value as Record<string, unknown>;
    for (const key of Object.keys(obj)) {
      const v = obj[key], k = key.toLowerCase();
      if (ID_KEYS.has(k) && typeof v === "string") {
        // Only this step's own params belong to it; the loop below walks the rest.
        const hit = this.checkCall(v, obj.params && typeof obj.params === "object" && depth < MAX_DEPTH ? shallow(obj.params) : null, app)
          ?? (kindOf(v.toLowerCase()) ? this.walk(obj.params, app, kindOf(v.toLowerCase()), depth + 1) : null);
        if (hit) return hit;
      } else if (LIST_KEYS.has(k) && Array.isArray(v)) {
        for (const s of v) if (typeof s === "string") { const hit = this.check(s, app); if (hit) return hit; }
      }
      const hit = this.walk(v, app, script, depth + 1);
      if (hit) return hit;
    }
    return null;
  }

  /** Script or command-line text: look for denied ids and plain quit/close words. */
  private scanScript(text: string, app: string, kind: ScriptKind): string | null {
    const texts = [text];
    if (text.length >= 8 && text.length % 4 === 0 && /^[A-Za-z0-9+/]+=*$/.test(text)) texts.push(Buffer.from(text, "base64").toString("latin1"));
    for (const t of texts) {
      for (const m of t.matchAll(/[A-Za-z]\w*(?:\s*\.\s*\w+)+/g)) {
        const id = m[0].replace(/\s+/g, "");
        if (opensTextFile(id, t.slice(m.index + m[0].length), app)) continue;
        const hit = this.check(id, app);
        if (hit) return hit;
      }
      const m = t.match(/\]\s*\.\s*(quit|close|revert)\b/i) ?? t.match(/["'`]\s*[_.]*(quit|exit|close|closeall|revert)\s*["'`]/i)
        ?? t.match(kind === "line" ? /(?:^|[\s;(])[_.'-]*(quit|exit|close|closeall)(?=$|[\s;)])/i : /(?:^|[\r\n;])\s*(quit|exit|close|closeall)\s*(?=$|[\r\n;])/i);
      if (m) return `${m[1].toLowerCase()} in script or command-line text${kind === "line" && /^close$/i.test(m[1]) ? "; to close a polyline type c instead" : ""}`;
    }
    return null;
  }
}

/** In an EffectCraft script, file.open("r") is how a script reads a text file. The command is always quoted. */
function opensTextFile(id: string, rest: string, app: string): boolean {
  return app === "effectcraft" && /^file\.open$/i.test(id) && /^\s*\(/.test(rest);
}

/** The names a file could arrive under: the one given, or else what its address ends with. */
function importNames(name: unknown, url: unknown): string[] {
  if (typeof name === "string" && name) return [name];
  if (typeof url !== "string") return [];
  const ends = [url, url.split(/[?#]/)[0]];
  // Reading an address drops tabs, line breaks and stray characters at its ends, so look at what is left too.
  try { const u = new URL(url); ends.push(u.href, u.pathname); } catch { /* not an address */ }
  return ends.concat(ends.map((u) => { try { return decodeURIComponent(u); } catch { return u; } }));
}

type ScriptKind = false | "text" | "line";
function kindOf(command: string): ScriptKind {
  return COMMAND_LINE.test(command) ? "line" : SCRIPT_COMMAND.test(command) ? "text" : false;
}

/** The step's params without nested containers: checkCall only needs its flags here. */
function shallow(params: object): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(params)) if (v === null || typeof v !== "object") out[k] = v;
  return out;
}
