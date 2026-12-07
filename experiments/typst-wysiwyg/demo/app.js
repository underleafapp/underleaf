// The page view: plain contentEditable text, laid out entirely by Typst.
// After every edit the model goes to the worker; Typst returns, for each block,
// the page and baseline it starts at and where each line begins. The page then
// forces those breaks (a "\A" before each line) and puts each block on its
// baseline. The caret, selection, IME and spellcheck stay the browser's.
import { SPEC, TEXT_W } from "./typst-source.js";

const PX = 4 / 3; // css px per pt
const PAGE_GAP = 24; // pt between sheets
const pageTop = (p) => (p - 1) * (SPEC.pageH + PAGE_GAP);

const $ = (id) => document.getElementById(id);
const flow = $("flow");
const sheets = $("sheets");
const overlay = $("overlay");

let blocks = await (await fetch("/doc.json")).json(); // [{id, kind, text}]
const layout = new Map(); // id -> {page, y, lines: [{start, width, hyphen, page, y, x}]}
const els = new Map(); // id -> element
let nextId = 0;
const newId = () => `n${nextId++}`;
let justify = false;
let pages = 0;
let seq = 0;
let appliedSeq = 0;
const sentAt = new Map(); // seq -> time of the edit that caused it
let composing = false;
const stats = [];
window.__stats = stats;

const worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
const workerReady = new Promise((resolve) => {
  worker.addEventListener("message", function once(e) {
    if (e.data.type !== "ready") return;
    $("s-init").textContent = `${e.data.initMs} ms`;
    worker.removeEventListener("message", once);
    resolve();
  });
});

// ---------- requests ----------

function requestLayout() {
  seq++;
  sentAt.set(seq, performance.now());
  worker.postMessage({ type: "layout", seq, justify, blocks });
}

let firstLayout;
const firstLayoutDone = new Promise((r) => (firstLayout = r));

worker.onmessage = (e) => {
  const m = e.data;
  if (m.type === "layout") {
    if (m.seq !== seq) return; // the text changed since; a newer layout is coming
    apply(m);
    firstLayout();
  } else if (m.type === "pdf") {
    const url = URL.createObjectURL(new Blob([m.pdf], { type: "application/pdf" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "typst-page-view.pdf" });
    a.click();
    $("pdf").disabled = false;
    $("status").textContent = `PDF written in ${Math.round(m.ms)} ms`;
  } else if (m.type === "error") {
    $("status").textContent = `Typst: ${m.message}`;
  }
};

// ---------- rendering ----------

const lineHeights = {};
const baselineOffset = {}; // kind -> pt from block top to first baseline

/** Line pitch per kind, taken from Typst's own baselines. */
function learnLineHeights(res) {
  for (const lb of res.blocks) {
    const kind = blocks.find((b) => b.id === lb.id)?.kind;
    if (!kind || lineHeights[kind] || lb.lines.length < 2 || lb.lines[1].page !== lb.lines[0].page) continue;
    lineHeights[kind] = lb.lines[1].y - lb.lines[0].y;
    flow.style.setProperty(`--lh-${kind}`, `${lineHeights[kind]}pt`);
  }
  // Measure where the first baseline sits in a block of each kind.
  for (const kind of ["p", "li", "h1", "h2"]) {
    const probe = document.createElement("div");
    probe.className = `blk ${kind}`;
    probe.style.visibility = "hidden";
    probe.innerHTML = '<span style="display:inline-block;width:0;height:0"></span>x';
    flow.appendChild(probe);
    const mark = probe.firstChild.getBoundingClientRect().bottom;
    baselineOffset[kind] = (mark - probe.getBoundingClientRect().top) / PX;
    probe.remove();
  }
}

function makeBlock(b) {
  const el = document.createElement("div");
  el.dataset.id = b.id;
  els.set(b.id, el);
  return el;
}

function renderBlock(el, b, lay) {
  el.className = `blk ${b.kind}`;
  el.textContent = "";
  if (!b.text) {
    el.appendChild(document.createElement("br"));
    return;
  }
  const lines = lay?.lines?.length ? lay.lines : [{ start: 0 }];
  lines.forEach((l, i) => {
    const start = i === 0 ? 0 : l.start;
    const end = i + 1 < lines.length ? lines[i + 1].start : b.text.length;
    const s = document.createElement("span");
    s.className = "ln";
    if (i > 0) s.classList.add("br");
    if (l.hyphen) s.classList.add("hy");
    s.textContent = b.text.slice(start, end);
    el.appendChild(s);
  });
  if (justify) spaceLines(el, b.kind);
}

let hyphenW = null;
/** Justified text: stretch (or shrink) each line's spaces so it ends at the margin. */
function spaceLines(el, kind) {
  const spans = [...el.querySelectorAll(".ln")];
  const avail = (TEXT_W - (kind === "li" ? 1.5 * SPEC.bodyPt : 0)) * PX;
  if (hyphenW === null) {
    const probe = document.createElement("span");
    probe.textContent = "-";
    el.appendChild(probe);
    hyphenW = probe.getBoundingClientRect().width;
    probe.remove();
  }
  spans.forEach((s, i) => {
    s.style.wordSpacing = "";
    if (i === spans.length - 1) return;
    const text = s.textContent;
    const trimmed = text.trim();
    const gaps = (trimmed.match(/ /g) ?? []).length;
    if (!gaps) return;
    const r = document.createRange();
    const node = s.firstChild;
    r.setStart(node, text.length - text.trimStart().length);
    r.setEnd(node, text.trimEnd().length);
    const rects = [...r.getClientRects()];
    let w = Math.max(...rects.map((q) => q.right)) - Math.min(...rects.map((q) => q.left));
    if (s.classList.contains("hy")) w += hyphenW;
    s.style.wordSpacing = `${(avail - w) / gaps}px`;
  });
}

const signature = (b, lay) => `${justify}|${b.text}|${lay.lines.map((l) => `${l.start}${l.hyphen ? "-" : ""}`).join(",")}`;

function placeBlock(el, b, lay) {
  el.style.top = `${pageTop(lay.page) + lay.y - baselineOffset[b.kind]}pt`;
}

function apply(res) {
  appliedSeq = res.seq;
  if (!Object.keys(baselineOffset).length) learnLineHeights(res);
  const active = activeBlock();
  const caret = active ? caretOffset(active) : null;
  let activeRerendered = false;
  const byId = new Map(blocks.map((b) => [b.id, b]));
  for (const lay of res.blocks) {
    const b = byId.get(lay.id);
    const el = els.get(lay.id);
    if (!b || !el) continue;
    layout.set(lay.id, lay);
    const sig = signature(b, lay);
    if (el.dataset.sig !== sig || el.classList.contains("interim")) {
      if (composing && el === active) continue; // never touch text under an IME
      renderBlock(el, b, lay);
      el.dataset.sig = sig;
      if (el === active) activeRerendered = true;
    }
    placeBlock(el, b, lay);
  }
  if (activeRerendered && caret !== null) setCaret(active, caret);
  if (res.pages !== pages) drawSheets(res.pages);
  if ($("lines").checked) drawOverlay();

  const total = performance.now() - (sentAt.get(res.seq) ?? performance.now());
  sentAt.clear();
  stats.push({ layoutMs: res.layoutMs, readMs: res.readMs, sourceMs: res.sourceMs, totalMs: total });
  showStats();
}

function drawSheets(n) {
  pages = n;
  sheets.textContent = "";
  for (let p = 1; p <= n; p++) {
    const s = document.createElement("div");
    s.className = "sheet";
    s.style.top = `${pageTop(p)}pt`;
    s.innerHTML = `<div class="num">${p}</div>`;
    sheets.appendChild(s);
  }
  $("desk").style.height = `${pageTop(n + 1) - PAGE_GAP}pt`;
  $("s-pages").textContent = n;
}

function drawOverlay() {
  overlay.textContent = "";
  for (const lay of layout.values()) {
    for (const l of lay.lines) {
      const d = document.createElement("div");
      d.style.cssText = `left:${l.x}pt;top:${pageTop(l.page) + l.y}pt;width:${l.width}pt`;
      const e = document.createElement("div");
      e.className = "edge";
      e.style.cssText = `left:${l.x + l.width}pt;top:${pageTop(l.page) + l.y - 8}pt`;
      overlay.append(d, e);
    }
  }
}

const median = (xs) => [...xs].sort((a, b) => a - b)[xs.length >> 1];
function showStats() {
  const recent = stats.slice(-30);
  const f = (k) => `${median(recent.map((s) => s[k])).toFixed(1)} ms`;
  $("s-layout").textContent = f("layoutMs");
  $("s-read").textContent = f("readMs");
  $("s-total").textContent = stats.length > 1 ? f("totalMs") : "type to measure";
}

// ---------- caret ----------

function activeBlock() {
  const sel = getSelection();
  if (!sel.rangeCount) return null;
  const n = sel.getRangeAt(0).startContainer;
  return (n.nodeType === 1 ? n : n.parentElement)?.closest(".blk") ?? null;
}

function offsetIn(el, node, offset) {
  const r = document.createRange();
  r.selectNodeContents(el);
  r.setEnd(node, offset);
  return r.toString().length;
}

function caretOffset(el) {
  const sel = getSelection();
  if (!sel.rangeCount) return null;
  const r = sel.getRangeAt(0);
  return el.contains(r.startContainer) ? offsetIn(el, r.startContainer, r.startOffset) : null;
}

function setCaret(el, offset) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let left = offset;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const len = n.textContent.length;
    // At a line boundary, keep the caret at the start of the next line.
    if (left < len || (left === len && !walker.nextNode())) {
      getSelection().collapse(n, left);
      return;
    }
    walker.previousNode();
    left -= len;
  }
  getSelection().collapse(el, 0);
}

/** {block index, char offset} for a DOM point. */
function pointOf(node, offset) {
  const el = (node.nodeType === 1 ? node : node.parentElement)?.closest(".blk");
  if (!el) return null;
  return { i: blocks.findIndex((b) => b.id === el.dataset.id), off: offsetIn(el, node, offset) };
}

// ---------- editing ----------

const domText = (el) => el.textContent.replace(/ /g, " ");

function rerender(indices) {
  for (const i of indices) {
    const b = blocks[i];
    const el = els.get(b.id) ?? makeBlock(b);
    if (!el.isConnected) {
      const next = blocks[i + 1] && els.get(blocks[i + 1].id);
      flow.insertBefore(el, next?.isConnected ? next : null);
      const prev = blocks[i - 1] && els.get(blocks[i - 1].id);
      if (prev) el.style.top = prev.style.top; // until Typst places it
    }
    renderBlock(el, b, null);
    el.classList.add("interim");
    el.dataset.sig = "";
  }
}

function removeBlock(i) {
  const [b] = blocks.splice(i, 1);
  els.get(b.id)?.remove();
  els.delete(b.id);
  layout.delete(b.id);
}

/** Replaces the selection [a, b] with `text`; newlines start new blocks. */
function replaceRange(a, b, text) {
  const first = blocks[a.i];
  const last = blocks[b.i];
  const before = first.text.slice(0, a.off);
  const after = last.text.slice(b.off);
  for (let k = b.i; k > a.i; k--) removeBlock(k);
  const parts = text.split(/\r?\n/);
  first.text = before + parts[0];
  const touched = [a.i];
  let caretBlock = a.i;
  let caretOff = first.text.length;
  for (let k = 1; k < parts.length; k++) {
    const nb = { id: newId(), kind: first.kind === "li" ? "li" : "p", text: parts[k] };
    blocks.splice(a.i + k, 0, nb);
    touched.push(a.i + k);
    caretBlock = a.i + k;
    caretOff = parts[k].length;
  }
  blocks[caretBlock].text += after;
  rerender(touched);
  setCaret(els.get(blocks[caretBlock].id), caretOff);
  requestLayout();
}

flow.addEventListener("beforeinput", (e) => {
  const sel = getSelection();
  if (!sel.rangeCount) return;
  const r = sel.getRangeAt(0);
  const a = pointOf(r.startContainer, r.startOffset);
  const b = pointOf(r.endContainer, r.endOffset);
  if (!a || !b || a.i < 0 || b.i < 0) return e.preventDefault();
  const crossBlock = a.i !== b.i;
  const t = e.inputType;

  if (t === "insertParagraph" || t === "insertLineBreak") {
    e.preventDefault();
    return replaceRange(a, b, "\n");
  }
  if (t === "insertFromPaste" || t === "insertFromDrop") {
    e.preventDefault();
    return replaceRange(a, b, e.dataTransfer?.getData("text/plain") ?? "");
  }
  if (crossBlock) {
    e.preventDefault();
    return replaceRange(a, b, t === "insertText" ? (e.data ?? "") : "");
  }
  if (t === "deleteContentBackward" && a.off === 0 && b.off === 0 && a.i > 0) {
    // Join with the previous block.
    e.preventDefault();
    return replaceRange({ i: a.i - 1, off: blocks[a.i - 1].text.length }, a, "");
  }
  if (t === "deleteContentForward" && a.off === blocks[a.i].text.length && a.i + 1 < blocks.length) {
    e.preventDefault();
    return replaceRange(a, { i: a.i + 1, off: 0 }, "");
  }
  // Everything else is the browser's own editing, inside one block.
});

flow.addEventListener("input", () => {
  const el = activeBlock();
  if (!el) return;
  const b = blocks.find((x) => x.id === el.dataset.id);
  if (!b) return;
  b.text = domText(el);
  el.classList.add("interim");
  requestLayout();
});
flow.addEventListener("compositionstart", () => (composing = true));
flow.addEventListener("compositionend", () => {
  composing = false;
  requestLayout();
});

// ---------- controls ----------

$("justify").addEventListener("change", (e) => {
  justify = e.target.checked;
  requestLayout();
});
$("lines").addEventListener("change", (e) => (e.target.checked ? drawOverlay() : (overlay.textContent = "")));
$("pdf").addEventListener("click", () => {
  $("pdf").disabled = true;
  $("status").textContent = "Writing PDF…";
  worker.postMessage({ type: "pdf", justify, blocks });
});

// ---------- checks (used by bench.ts) ----------

/** Compares the browser's line starts with Typst's for every block. */
window.__verify = () => {
  let ok = 0;
  const bad = [];
  for (const b of blocks) {
    const el = els.get(b.id);
    const lay = layout.get(b.id);
    if (!el || !lay || !b.text) { ok++; continue; }
    const starts = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let offset = 0;
    let lastTop = -Infinity;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const t = n.textContent;
      for (let i = 0; i < t.length; i++) {
        if (t[i] === " ") continue;
        range.setStart(n, i);
        range.setEnd(n, i + 1);
        const rect = range.getClientRects()[0];
        if (rect && rect.top > lastTop + 1) {
          starts.push(offset + i);
          lastTop = rect.top;
        }
      }
      offset += t.length;
    }
    const want = lay.lines.map((l) => l.start);
    if (starts.join() === want.join()) ok++;
    else if (bad.length < 5) bad.push({ id: b.id, dom: starts, typst: want });
  }
  return { ok, total: blocks.length, bad };
};
// Idle: the newest request has been laid out and applied.
window.__idle = () => appliedSeq === seq && !document.querySelector(".blk.interim");
window.__blocks = () => blocks;

// ---------- start ----------

for (const b of blocks) {
  const el = makeBlock(b);
  el.className = `blk ${b.kind}`;
  flow.appendChild(el);
}
for (const b of blocks) nextId = Math.max(nextId, Number(b.id.slice(1)) + 1 || 0);
await workerReady;
requestLayout();
await firstLayoutDone;
$("loading").remove();
$("hud").hidden = false;
window.__ready = true;
