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
  { window, location: { pathname: "/", search: "", hash: "" }, document: { addEventListener() {} }, atob, URLSearchParams, console });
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

ok("EffectCraft's file.newProject (replaces the open project) is refused there only", !!relay("file.newProject", {}, "effectcraft") && !!page("file.newProject", {}, "effectcraft") && !relay("file.newProject", {}, "filmcraft"));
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
