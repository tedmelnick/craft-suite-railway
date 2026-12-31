/* The denylist, checked in two places that must agree:
 *  - the relay (src/denylist.ts, built to dist/denylist.js)
 *  - the page (bridge/adapters.js, window.CraftRelayDenied)
 * Command ids are real ones, read from each app's own command list (Dec 2026). */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { Denylist } from "../dist/denylist.js";

let passed = 0, failed = 0;
function ok(name, cond, extra = "") {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name} ${extra}`); }
}

const window = { };
vm.runInNewContext(readFileSync(fileURLToPath(new URL("../../bridge/adapters.js", import.meta.url)), "utf8"),
  { window, location: { pathname: "/", search: "", hash: "" }, document: { addEventListener() {} }, atob, URL, URLSearchParams, console });
const page = window.CraftRelayDenied;
const list = new Denylist();
const relay = (c, p, app) => (list.checkCall ? list.checkCall(c, p, app) : list.check(c));
const show = (c, p) => c + (p ? " " + JSON.stringify(p) : "");

const denied = [
  // quit, close, revert
  ["app.quit"], ["ui.quit"], ["file.close"], ["file.closeAll"], ["file.close_all"], ["close"], ["closeall"], ["session.close"],
  ["package.close"], ["package.closeAll"], ["window.close"], ["ui.window.close"], ["app.closePresentation"], ["file.closeAllOtherProjects"],
  ["file.revert"], ["session.revert"], ["File.Revert"], [" file.revert "], ["control:package.close"],
  // work lost for good
  ["edit.clearHistory"], ["edit.purgeUndo"], ["edit.purge"], ["edit.purge.histories"], ["history.deleteRedoable"], ["history.deleteState"],
  ["file.recovery.discard"], ["file.discardRecovery"], ["version.delete"], ["collab.forgetFile"], ["storage.clear"],
  ["session.new"], ["project.new"], ["prefs.reset"], ["shortcuts.reset"], ["brush.presets.delete"], ["comp.deletePreset"], ["templates.delete"],
  ["drawingrecovery", { action: "discard" }], ["package.closeX", { discard: true }], ["bclose", { save: false }], ["refclose", { option: "discard" }],
  // carried inside other commands
  ["command.batch", { commands: [{ command: "node.create" }, { command: "file.revert" }] }],
  ["command.batch", { steps: [{ id: "layer.add.fill" }, { id: "project.new" }] }],
  ["command.batch", { commands: [{ command: "command.batch", params: { commands: [{ command: "file.close" }] } }] }],
  ["engine.batch", { steps: [{ command: "file.revert" }] }],
  ["action.batch", { commands: [{ command: "edit.clearHistory" }] }],
  ["file.automate.batch", { steps: [["layer.new.layer", {}], ["file.revert", {}]] }],
  ["engine.execute", { command: "app.quit" }], ["command.run", { id: "file.close" }], ["ui.command", { id: "file.revert" }],
  ["ui.command", { command: "file.close_all" }], ["ui.menu.invoke", { id: "file.revert" }], ["ui.menu.invoke", { command: "closeall" }],
  ["command.run", { id: "bclose", params: { save: false } }],
  ["tools.macros", { define: { name: "m", steps: [{ command: "file.close" }] } }],
  ["automate.newScript", { name: "s", commands: [{ command: "file.close" }] }],
  ["command.batch", { commands: '[{"command":"file.revert"}]' }],
  // script text and CADCraft's command line
  ["script.run", { text: 'layer.new {}\nfile.revert {}' }], ["script.run", { code: "app.project.close(2)" }], ["script.run", { source: "app.documents[0].close()" }],
  ["script.run", { code: "app . quit ()" }], ["command.run", { id: "script.run", params: { code: "app.quit()" } }],
  ["file.scripts.browse", { script: "file.revert {}" }], ["cmdline.input", { text: "CLOSE" }], ["cmdline.input", { text: "_.quit" }],
  ["cmdline.script", { text: "line 0,0 1,1\n\ncloseall\n" }], ["cmdline.input", { text: "line 0,0 1,1  close" }], ["lisp", { code: '(command "_.close")' }],
  ["script", { data: Buffer.from("circle 0,0 5\ncloseall\n").toString("base64") }],
];
for (const [c, p] of denied) {
  ok(`refused by both: ${show(c, p)}`, !!relay(c, p) && !!page(c, p), `relay ${relay(c, p)}, page ${page(c, p)}`);
}

const allowed = [
  // edits and deletes that can be undone
  ["layer.delete"], ["slide.delete"], ["edit.clear"], ["edit.delete"], ["erase"], ["track.delete"], ["text.exit"], ["path.close"], ["shape.closePath"],
  ["window.panel.close"], ["library.close"], ["ui.dialog.close"], ["essential.revert"], ["clip.remix.revert"], ["history.list"], ["file.new"], ["file.newProject"], ["project.newFolder"],
  ["file.save"], ["prefs.set", { path: "x" }], ["layer.add", { name: "Quit smoking" }], ["node.create", { id: "mosquito" }], ["text.insert", { text: "please close the door, then quit" }],
  ["ui.text", { text: "close" }], ["ui.click", { x: 1, y: 2 }], ["ui.key", { key: "enter" }], ["bclose", { save: true }],
  ["command.batch", { commands: [{ command: "node.create", params: { name: "close" } }, { command: "edit.delete" }] }],
  ["cmdline.input", { text: "pline 0,0 5,0 5,5 c" }], ["cmdline.input", { text: "circle 0,0 5" }], ["script.run", { code: "var c = app.project.activeItem; c.layers.add(s); path.closed = true;" }],
  ["paint.brush", { points: [[1, 2, 0.5], [3, 4, 0.5]] }],
];
for (const [c, p] of allowed) {
  ok(`allowed by both: ${show(c, p)}`, relay(c, p) === null && page(c, p) === null, `relay ${relay(c, p)}, page ${page(c, p)}`);
}

ok("EffectCraft's file.newProject (replaces the open project) is refused there only", !!relay("file.newProject", {}, "effectcraft") && !!page("file.newProject", {}, "effectcraft") && !relay("file.newProject", {}, "vectorcraft"));
// Each app's own rules: [app, refused, allowed].
const own = [
  ["effectcraft", [
    ["file.openDemoProject"], ["file.open", { path: "/b.ecproj" }], ["file.openRecent", { index: 0 }], ["File.OpenRecent", { path: "/b.ecproj" }], ["control:file.open", {}], ["templates.create", { id: "lower-third" }], ["engine.batch", { steps: [{ command: "templates.create", params: { path: "/a.ectemplate" } }] }],
    ["engine.batch", { steps: [{ command: "comp.new" }, { command: "file.open", params: { path: "/b.ecproj" } }] }], ["file.runScript", { steps: [{ command: "file.openDemoProject" }] }],
    ["script.run", { code: 'app.open(new File("/b.ecproj"));' }], ["script.run", { code: "app.newProject()" }], ["script.run", { code: 'run("file.open", {})' }],
  ], [
    ["file.importProject", { path: "/b.ecproj" }], ["file.import", { paths: ["/a.png"] }], ["comp.open", { comp: 1 }], ["footage.open", { item: 1 }], ["prefs.open"], ["file.save", { path: "/a.ecproj" }],
    ["file.newFromTemplate"], ["templates.list"], ["templates.saveAs", { name: "Mine" }], ["script.run", { code: 'var file = new File("/a.txt"); file.open("r"); file.read();' }],
  ]],
  ["vectorcraft", [
    ["ui.actionSet.clear"], ["ui.actionSet.replace", { data: "{}" }], ["ui.actionSet.delete", { sets: [0] }], ["ui.actionSet.reset"], ["ui.actionSet.reset", { mode: "replace" }], ["ui.actionSet.reset", { mode: "Append" }],
    ["action.batch", { commands: [{ command: "ui.actionSet.reset", params: { mode: "replace" } }] }], ["action.batch", { commands: ["ui.actionSet.reset"] }],
  ], [
    ["ui.actionSet.reset", { mode: "append" }], ["action.batch", { commands: [{ command: "ui.actionSet.reset", params: { mode: "append" } }] }],
    ["ui.actionSet.load", { data: "{}" }], ["ui.actionSet.save", { set: 0 }], ["ui.actionSet.duplicate"], ["ui.action.play"], ["file.open", { path: "/a.svg" }],
  ]],
  ["filmcraft", [
    ["file.newProject", { name: "A" }], ["file.open", { path: "/a.fcproj" }], ["File.Open"], ["control:file.open"], ["file.openDemoProject"], ["file.newProjectFromTemplate", { template: "/t.fcproj" }], ["file.newProjectFromTemplate", { template: "/t.fcproj", force: true }],
    ["file.import", { paths: ["/a.png"], replace: true }], ["file.import", { paths: [], replace: "true" }], ["file.import", { paths: [], replace: 1 }],
    ["command.batch", { commands: [{ command: "file.newBin" }, { command: "file.import", params: { paths: ["/a.png"], replace: true } }] }], ["command.batch", { steps: [["file.openDemoProject", {}]] }], ["ui.menu.invoke", { id: "file.newProject" }],
  ], [
    ["file.import", { paths: ["/a.png"] }], ["file.import", { paths: ["/a.png"], replace: false }], ["file.import", { paths: ["/a.png"], replace: null }], ["file.newBin", { name: "A" }], ["file.save", { path: "/a.fcproj" }],
    ["file.saveAsTemplate", { name: "A" }], ["file.templates"], ["sequence.open", { item: 1 }], ["project.inspect"], ["mediaBrowser.import", { paths: ["/a.png"] }],
  ]],
  ["texturecraft", [["project.sample"], ["file.new"], ["project.new", { mesh: "cube" }], ["ui.menu.invoke", { id: "project.sample" }], ["engine.batch", { commands: [{ command: "project.sample" }] }]], [["layer.add.paint"], ["textureSet.select", { ts: 1 }], ["file.save"], ["edit.undo"]]],
  ["materialcraft", [["file.newAtomicSample"], ["ui.menu.invoke", { id: "file.newAtomicSample" }], ["engine.batch", { commands: [{ command: "file.newAtomicSample" }] }]], [["file.newPackage", { name: "A" }], ["file.new", { name: "A" }], ["graph.delete", { graph: 0 }]]],
  ["soundcraft", [
    ["file.export_sibelius"], ["file.send_to_sibelius", {}], ["file.print_score", { path: null }], ["file.print_score", { path: "" }], ["file.export_sibelius", { path: 1 }], ["File.Print_Score"], ["ui.menu.invoke", { path: "File > Send To... > Sibelius" }],
    ["ui.menu.invoke", { path: "file>send to…>sibelius" }], ["ui.menu.invoke", { id: "file.send_to_sibelius" }], ["command.batch", { commands: [{ command: "track.new" }, { command: "file.print_score" }] }],
  ], [
    ["file.export_sibelius", { path: "/a.musicxml" }], ["file.send_to_sibelius", { path: "/a.musicxml" }], ["file.print_score", { path: "/a.svg" }], ["command.batch", { commands: [{ command: "file.print_score", params: { path: "/a.svg" } }] }],
    ["ui.menu.invoke", { path: "File > Export > Sibelius..." }], ["ui.menu.invoke", { path: "File > Print Score..." }], ["track.new", { name: "Sibelius" }],
  ]],
  ["wordcraft", [["defaults.reset"], ["command.batch", { commands: [{ command: "defaults.reset" }] }]], [["para.reset"], ["picture.reset"], ["file.open", { path: "/a.docx" }]]],
];
for (const [app, no, yes] of own) {
  for (const [c, p] of no) ok(`${app}, refused by both: ${show(c, p)}`, !!relay(c, p, app) && !!page(c, p, app), `relay ${relay(c, p, app)}, page ${page(c, p, app)}`);
  for (const [c, p] of yes) ok(`${app}, allowed by both: ${show(c, p)}`, relay(c, p, app) === null && page(c, p, app) === null, `relay ${relay(c, p, app)}, page ${page(c, p, app)}`);
}
ok("those rules leave other apps alone", ["file.open", "file.openRecent", "file.newProject", "ui.actionSet.clear", "defaults.reset", "project.sample", "file.newAtomicSample", "file.print_score"].every((c) => relay(c, {}, "gridcraft") === null && page(c, {}, "gridcraft") === null));
ok("... file.import with replace too", relay("file.import", { replace: true }, "photocraft") === null && page("file.import", { replace: true }, "photocraft") === null);
ok("DENYLIST still refuses Reset Actions in append mode", !!new Denylist("ui.actionset").checkCall("ui.actionSet.reset", { mode: "append" }, "vectorcraft"));

// put_file: a dropped .ecproj replaces EffectCraft's open project. [name, url, refused]
const files = [
  ["a.ecproj", null, true], ["A.ECPROJ", null, true], ["a.ecproj ", null, true], [null, "https://shelf/a.ecproj", true], [null, "https://x.example/a.ecproj?sig=1", true], [null, "https://x.example/get?f=/a.ecproj", true],
  [null, "https://x.example/a%2Eecproj", true], ["", "https://shelf/a.ecproj", true], ["a.ecproj", "https://shelf/a.bin", true],
  [null, "https://shelf/a.ecp\troj", true], [null, "https://shelf/a.ec\r\nproj", true], [null, "https://shelf/a.ecproj\u0001", true], [null, "https://shelf/a.ecp%0", false],
  ["a.ecprojx", null, false], ["a.png", null, false], ["project.bin", "https://shelf/a.ecproj", false], [null, "https://shelf/a.mp4", false], [null, "https://x.example/%E0%A4%A", false], [null, null, false],
];
for (const [name, url, no] of files) {
  const a = list.checkImport(name, url, "effectcraft"), b = window.CraftRelayDeniedImport(name, url, "effectcraft");
  ok(`EffectCraft, put_file ${no ? "refused" : "allowed"} by both: ${JSON.stringify([name, url])}`, !!a === no && !!b === no, `relay ${a}, page ${b}`);
}
for (const [name, url, no] of files) {
  const film = (s) => (s === null ? null : s.replace(/ecp/g, "fcp").replace(/ECP/g, "FCP").replace(/\.ec\r/, ".fc\r").replace("%2Eecp", "%2Efcp"));
  const a = list.checkImport(film(name), film(url), "filmcraft"), b = window.CraftRelayDeniedImport(film(name), film(url), "filmcraft");
  ok(`FilmCraft, put_file ${no ? "refused" : "allowed"} by both: ${JSON.stringify([film(name), film(url)])}`, !!a === no && !!b === no, `relay ${a}, page ${b}`);
}
ok("put_file takes an .fcproj name in other apps", list.checkImport("a.fcproj", null, "effectcraft") === null && window.CraftRelayDeniedImport("a.fcproj", null, "effectcraft") === null);
ok("put_file takes an .ecproj name in other apps", list.checkImport("a.ecproj", null, "filmcraft") === null && window.CraftRelayDeniedImport("a.ecproj", null, "filmcraft") === null);

const solidDenied = [
  ["file.open_in_easyprint", { consent: true }], ["engine.batch", { commands: [{ command: "solid.box" }, { command: "file.open_in_easyprint", params: { consent: true } }] }],
  ["ui.start", { command: "file.open_in_easyprint" }], ["ui.agent_chat", { permissions: "all" }], ["control:ui.agent_chat", {}], ["assistant.send", { text: "hi" }],
  ["ui.menuPick", { item: "Open with EasyPrint" }], ["control:ui.menuPick", { item: "x" }], ["ui.intent", { node: "status/units", act: "activate" }],
  ["file.trash", { path: "/opfs/a.sc" }], ["document.import", { text: "{}" }], ["file.revert_saved"], ["app.quit", { force: true }], ["document.close"],
  ["file.new"], ["file.new", { name: "A" }], ["file.new", { new_tab: "true" }], ["doc.open", { path: "/opfs/a.sc" }], ["engine.execute", { command: "file.new" }],
  ["engine.script", { commands: [{ command: "doc.open", params: { path: "/opfs/a.sc" } }] }], ["doc.recovery_discard", { all: true }], ["ui.recover", { action: "discard" }],
  ["ui.documents", { action: "close", force: true }], ["ui.documents", { action: "close_all" }], ["ui.documents", { answer: "dont_save" }], ["ui.window", { action: "close" }],
];
for (const [c, p] of solidDenied) ok(`SolidCraft, refused by both: ${show(c, p)}`, !!relay(c, p, "solidcraft") && !!page(c, p, "solidcraft"), `relay ${relay(c, p, "solidcraft")}, page ${page(c, p, "solidcraft")}`);
const solidAllowed = [
  ["file.new", { new_tab: true }], ["doc.open", { path: "/opfs/a.sc", new_tab: true }], ["engine.execute", { command: "file.new", params: { new_tab: true } }],
  ["solid.box", { length: 1 }], ["timeline.delete", { feature: 1 }], ["component.delete"], ["file.export", { path: "/downloads/a.step" }], ["file.save_as", { path: "/opfs/a.sc" }],
  ["ui.documents", { action: "switch", index: 0 }], ["ui.window", { action: "maximize" }], ["document.export"], ["sketch.group.close"],
];
for (const [c, p] of solidAllowed) ok(`SolidCraft, allowed by both: ${show(c, p)}`, relay(c, p, "solidcraft") === null && page(c, p, "solidcraft") === null, `relay ${relay(c, p, "solidcraft")}, page ${page(c, p, "solidcraft")}`);
ok("the SolidCraft rules leave other apps alone", ["file.new", "doc.open", "document.import"].every((c) => relay(c, {}, "gridcraft") === null && page(c, {}, "gridcraft") === null));
let deep = { command: "file.close" }; for (let i = 0; i < 60; i++) deep = { a: deep };
ok("parameters nested too deeply to check are refused", !!relay("x.y", deep) && !!page("x.y", deep));
ok("DENYLIST adds patterns, inside batches too", !!new Denylist("export.all").checkCall?.("command.batch", { commands: [{ command: "export.all" }] }));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
