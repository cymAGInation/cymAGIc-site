/* cymAGIc page editor.
   Open the site with ?edit on the end (cymagic.galaxyfrog.org/?edit).
   Click any text and type. Click an image to swap it. Hover a section to move or hide it.
   Colors are in the toolbar. Save writes index.html back to GitHub (or downloads it if
   GitHub isn't connected). The page's own code and layout are never touched: only the
   words, links, images, colors and section order you change are written back. */
(() => {
'use strict';
const REPO = 'cymAGInation/cymAGIc-site', BRANCH = 'main', FILE = 'index.html';
const TOKEN_KEY = 'cyed-token';
const EDITABLE = 'h1,h2,h3,h4,h5,h6,p,li,figcaption,a,span,div,em,strong,small,blockquote';
const SKIP_INSIDE = 'script,style,table,button,label,select,textarea,svg,canvas,[data-cyed]';
const ALLOWED = { B: [], STRONG: [], I: [], EM: [], BR: [], A: ['href', 'class'], SPAN: ['class'] };
const SECTION_TAGS = ['HEADER', 'SECTION', 'FOOTER', 'MAIN', 'ASIDE'];

const store = {
  get() { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; } },
  set(v) { try { v ? localStorage.setItem(TOKEN_KEY, v) : localStorage.removeItem(TOKEN_KEY); } catch {} },
};
let token = store.get();
let srcDoc = null, sha = null;
let paths = new WeakMap();          // live element -> its path in the page as loaded
let dirty = new Set();              // edited text blocks
let attrEdits = new Map();          // element -> {attr: value}
let colorEdits = {};
let sectionOps = [];
let sectionsOk = false;

/* ---------- helpers ---------- */
const $ = (tag, props = {}, ...kids) => {
  const el = Object.assign(document.createElement(tag), props);
  el.dataset.cyed = '';
  for (const k of kids) el.append(k);
  return el;
};
const norm = s => (s || '').replace(/\s+/g, ' ').trim();
const pathOf = el => { const p = []; while (el && el !== document.body) { const par = el.parentElement; if (!par) return null; p.unshift([...par.children].indexOf(el)); el = par; } return el ? p : null; };
const byPath = (doc, p) => { let el = doc.body; for (const i of p) { el = el && el.children[i]; } return el || null; };
const directText = el => [...el.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim());
const sections = root => [...root.children].filter(c => SECTION_TAGS.includes(c.tagName) && !c.hasAttribute('data-cyed'));
const b64 = bytes => { let r = ''; for (let i = 0; i < bytes.length; i += 0x8000) r += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(r); };
const unb64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)));

async function gh(path, opts = {}) {
  const r = await fetch('https://api.github.com/repos/' + REPO + path, {
    ...opts,
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', ...(opts.headers || {}) },
  });
  if (!r.ok) {
    const t = await r.text();
    throw new Error(r.status === 401 ? 'GitHub rejected the token (401). Reconnect with a new one.'
      : r.status === 404 ? 'GitHub says not found (404). The token may not have access to ' + REPO + '.'
      : r.status === 409 ? 'Someone else changed the page since you opened it (409). Reload and redo your edit.'
      : 'GitHub error ' + r.status + ': ' + t.slice(0, 160));
  }
  return r.json();
}

/* sanitize edited HTML down to text, line breaks, bold/italic, links and spans */
function clean(node) {
  for (const ch of [...node.childNodes]) {
    if (ch.nodeType === 8) { ch.remove(); continue; }
    if (ch.nodeType !== 1) continue;
    clean(ch);
    const tag = ch.tagName;
    if (tag === 'DIV' || tag === 'P') { ch.before(document.createElement('br')); ch.replaceWith(...ch.childNodes); continue; }
    if (!(tag in ALLOWED)) { ch.replaceWith(...ch.childNodes); continue; }
    for (const a of [...ch.attributes]) if (!ALLOWED[tag].includes(a.name)) ch.removeAttribute(a.name);
    if (tag === 'A' && /^\s*javascript:/i.test(ch.getAttribute('href') || '')) ch.removeAttribute('href');
  }
  return node;
}
const cleanHTML = html => {
  const t = document.createElement('template'); t.innerHTML = html; clean(t.content);
  const d = document.createElement('div'); d.append(t.content); return d.innerHTML;
};

/* ---------- UI ---------- */
const css = $('style', { textContent: `
html.cyed body{padding-top:58px}
html.cyed [data-ed]{cursor:text;outline:1px dashed transparent;outline-offset:3px;border-radius:3px}
html.cyed [data-ed]:hover{outline-color:rgba(194,58,143,.55)}
html.cyed [data-ed]:focus{outline:2px solid #C23A8F;outline-offset:3px}
html.cyed img:not([data-cyed]){cursor:pointer}
html.cyed img:not([data-cyed]):hover{outline:3px solid #2437B8;outline-offset:2px}
html.cyed body > [hidden]:not([data-cyed]){display:block!important;opacity:.3}
html.cyed [data-hide]:not([data-cyed]){opacity:.3;outline:2px dashed #C23A8F;outline-offset:-2px}
[data-cyed].cyed-bar,[data-cyed].cyed-bar *{all:revert;box-sizing:border-box;font:13px/1.3 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
[data-cyed].cyed-bar{position:fixed;inset:0 0 auto 0;z-index:2147483000;background:#16215C;color:#fff;display:flex;align-items:center;gap:10px;padding:10px 14px;flex-wrap:wrap;box-shadow:0 2px 12px rgba(0,0,0,.25)}
[data-cyed].cyed-bar b{font-weight:700;margin-right:4px}
[data-cyed].cyed-bar .cyed-msg{flex:1;min-width:160px;opacity:.85}
@media (max-width:640px){[data-cyed].cyed-bar .cyed-msg{order:9;flex-basis:100%;font-size:12px}}
[data-cyed].cyed-bar button{background:#fff;color:#16215C;border:0;border-radius:999px;padding:7px 14px;cursor:pointer;font-weight:600}
[data-cyed].cyed-bar button.cyed-pri{background:#C23A8F;color:#fff}
[data-cyed].cyed-bar button:disabled{opacity:.45;cursor:default}
[data-cyed].cyed-pop,[data-cyed].cyed-pop *{all:revert;box-sizing:border-box;font:13px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#16215C}
[data-cyed].cyed-pop{position:fixed;top:calc(var(--cyed-bar,58px) + 4px);right:14px;z-index:2147483001;background:#fff;border:1px solid #C9D3D6;border-radius:12px;padding:14px;width:min(360px,calc(100vw - 28px));box-shadow:0 12px 40px rgba(22,33,92,.25);max-height:calc(100vh - 80px);overflow:auto}
[data-cyed].cyed-pop h4{margin:0 0 8px;font-weight:700;font-size:14px}
[data-cyed].cyed-pop label{display:block;margin:8px 0 4px;font-weight:600}
[data-cyed].cyed-pop input[type=text],[data-cyed].cyed-pop input[type=password]{width:100%;padding:7px 9px;border:1px solid #C9D3D6;border-radius:8px}
[data-cyed].cyed-pop .cyed-row{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:6px 0}
[data-cyed].cyed-pop button{background:#16215C;color:#fff;border:0;border-radius:999px;padding:7px 14px;cursor:pointer;margin:10px 6px 0 0}
[data-cyed].cyed-pop button.cyed-ghost{background:#EEF2EF;color:#16215C}
[data-cyed].cyed-pop p{margin:6px 0}
[data-cyed].cyed-pop ol{margin:6px 0;padding-left:20px}
[data-cyed].cyed-sec,[data-cyed].cyed-sec *{all:revert;font:12px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
[data-cyed].cyed-sec{position:absolute;z-index:2147482999;display:flex;gap:4px;background:#16215C;border-radius:999px;padding:4px}
[data-cyed].cyed-sec button{background:#fff;color:#16215C;border:0;border-radius:999px;padding:6px 10px;cursor:pointer;font-weight:600}
` });

const msg = $('span', { className: 'cyed-msg' });
const btnColors = $('button', { textContent: 'Colors' });
const btnGit = $('button');
const btnSave = $('button', { className: 'cyed-pri', textContent: 'Save' });
const btnDone = $('button', { textContent: 'Done' });
const bar = $('div', { className: 'cyed-bar' }, $('b', { textContent: 'Editing' }), msg, btnColors, btnGit, btnSave, btnDone);
const secBar = $('div', { className: 'cyed-sec', hidden: true });
let pop = null;

const say = t => { msg.textContent = t; };
const unsaved = () => dirty.size || attrEdits.size || Object.keys(colorEdits).length || sectionOps.length;
function refresh() {
  btnGit.textContent = token ? 'GitHub ✓' : 'Connect GitHub';
  btnSave.textContent = token ? 'Save' : 'Download';
  btnSave.disabled = !srcDoc || !unsaved();
}
function closePop() { if (pop) { pop.remove(); pop = null; } }
function openPop(...kids) { closePop(); pop = $('div', { className: 'cyed-pop' }, ...kids); document.body.append(pop); return pop; }
const closeBtn = () => $('button', { className: 'cyed-ghost', textContent: 'Close', onclick: closePop });

/* ---------- loading the page source ---------- */
async function loadSource() {
  let text;
  if (token) {
    const f = await gh('/contents/' + FILE + '?ref=' + BRANCH);
    sha = f.sha; text = unb64(f.content);
  } else {
    const r = await fetch(FILE + '?cyed=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) throw new Error('Could not load ' + FILE + ' (' + r.status + ')');
    text = await r.text(); sha = null;
  }
  srcDoc = new DOMParser().parseFromString(text, 'text/html');
}

function mapPage() {
  paths = new WeakMap(); dirty = new Set(); attrEdits = new Map(); colorEdits = {}; sectionOps = [];
  for (const el of document.body.querySelectorAll('*')) {
    if (el.closest('[data-cyed]')) continue;
    const p = pathOf(el); if (p) paths.set(el, p);
  }
  let ok = 0, stale = 0;
  for (const el of document.body.querySelectorAll(EDITABLE)) {
    if (el.hasAttribute('data-ed')) continue;
    if (el.closest(SKIP_INSIDE) || el.id || el.querySelector('[id]')) continue;
    if (!directText(el) || (el.parentElement && el.parentElement.closest('[data-ed]'))) continue;
    const src = byPath(srcDoc, paths.get(el) || []);
    if (!src) continue;                                   // made by the page's script, not in the file
    if (src.tagName !== el.tagName || norm(src.textContent) !== norm(el.textContent)) { stale++; continue; }
    el.setAttribute('data-ed', ''); el.contentEditable = 'true'; el.spellcheck = true; ok++;
  }
  // Button labels: plain-text buttons whose words are in the file (not written by the page's script).
  for (const el of document.body.querySelectorAll('button')) {
    if (el.hasAttribute('data-ed') || el.closest('[data-cyed]') || el.children.length || !norm(el.textContent)) continue;
    const src = byPath(srcDoc, paths.get(el) || []);
    if (!src || src.tagName !== 'BUTTON' || norm(src.textContent) !== norm(el.textContent)) continue;
    el.setAttribute('data-ed', ''); el.contentEditable = 'true'; el.spellcheck = true; ok++;
    unlockButton(el);
  }
  sectionsOk = sections(document.body).length === sections(srcDoc.body).length;
  return { ok, stale };
}

// A disabled button can't be clicked into, so while editing it is enabled on screen only
// (the file keeps its disabled, since only the words are written back).
const btnWatch = new MutationObserver(ms => { for (const m of ms) if (m.target.disabled && m.target.hasAttribute('data-ed')) m.target.disabled = false; });
function unlockButton(b) { b.disabled = false; btnWatch.observe(b, { attributes: true, attributeFilter: ['disabled'] }); }

async function start() {
  say('Loading the page…'); refresh();
  try { await loadSource(); }
  catch (e) { say(e.message); return; }
  const { ok, stale } = mapPage();
  say(stale > 2
    ? `The live page is a few seconds behind GitHub (${stale} bits don't match yet). Reload in a minute before editing those.`
    : `${ok} pieces of text are editable. Click any of them and type. Click an image to swap it.`);
  refresh();
}

/* ---------- editing events ---------- */
document.addEventListener('click', e => {
  const t = e.target;
  if (t.closest('[data-cyed]')) return;
  const img = t.closest('img');
  if (img) { e.preventDefault(); imagePanel(img); return; }
  const a = t.closest('a');
  if (a) { e.preventDefault(); linkPanel(a); }
  if (t.closest('button')) { e.preventDefault(); e.stopPropagation(); }
  if (!a && pop && !t.closest('[data-ed]')) closePop();
}, true);

document.addEventListener('input', e => {
  const ed = e.target.closest && e.target.closest('[data-ed]');
  if (ed) { dirty.add(ed); refresh(); say('Unsaved changes.'); }
}, true);

document.addEventListener('keydown', e => {
  const ed = e.target.closest && e.target.closest('[data-ed]');
  if (!ed) return;
  if (ed.tagName === 'BUTTON') {                          // a button would press itself on Space/Enter
    if (e.key === ' ') { e.preventDefault(); document.execCommand('insertText', false, ' '); }
    if (e.key === 'Enter') { e.preventDefault(); ed.blur(); }
    if (e.key === 'Escape') ed.blur();
    return;
  }
  if (e.key === 'Enter') { e.preventDefault(); document.execCommand('insertLineBreak'); }
  if (e.key === 'Escape') { e.target.blur(); }
}, true);

document.addEventListener('paste', e => {
  const ed = e.target.closest && e.target.closest('[data-ed]');
  if (!ed) return;
  e.preventDefault();
  document.execCommand('insertText', false, (e.clipboardData || window.clipboardData).getData('text/plain'));
}, true);

function setAttr(el, name, value) {
  el.setAttribute(name, value);
  const ed = el.closest('[data-ed]');
  if (ed && ed !== el) dirty.add(ed);                     // the link lives inside an edited block
  else attrEdits.set(el, { ...(attrEdits.get(el) || {}), [name]: value });
  refresh(); say('Unsaved changes.');
}

function linkPanel(a) {
  const href = $('input', { type: 'text', value: a.getAttribute('href') || '' });
  href.oninput = () => setAttr(a, 'href', href.value.trim());
  openPop($('h4', { textContent: 'Link' }),
    $('p', { textContent: a.hasAttribute('data-ed') || a.closest('[data-ed]') ? 'Edit the words on the page directly. This is where the link goes:' : 'Where this link goes:' }),
    href, $('div', {}, closeBtn()));
  href.focus();
}

function imagePanel(img) {
  const url = $('input', { type: 'text', value: img.getAttribute('src') || '' });
  const alt = $('input', { type: 'text', value: img.getAttribute('alt') || '' });
  const file = $('input', { type: 'file', accept: 'image/*' });
  const note = $('p');
  url.oninput = () => setAttr(img, 'src', url.value.trim());
  alt.oninput = () => setAttr(img, 'alt', alt.value);
  file.onchange = async () => {
    const f = file.files[0]; if (!f) return;
    if (!token) { note.textContent = 'Connect GitHub first to upload. Or paste an image link above.'; return; }
    if (f.size > 5e6) { note.textContent = 'That file is over 5 MB. Please use a smaller one.'; return; }
    const name = 'images/' + Date.now() + '-' + f.name.toLowerCase().replace(/[^a-z0-9.\-]+/g, '-');
    note.textContent = 'Uploading…';
    try {
      await gh('/contents/' + name, { method: 'PUT', body: JSON.stringify({
        message: 'Upload ' + name + ' (page editor)', branch: BRANCH,
        content: b64(new Uint8Array(await f.arrayBuffer())) }) });
      setAttr(img, 'src', name); url.value = name;
      img.src = URL.createObjectURL(f);                   // preview now; the file goes live after Save
      note.textContent = 'Uploaded. Press Save to put it on the page.';
    } catch (e) { note.textContent = e.message; }
  };
  openPop($('h4', { textContent: 'Image' }),
    $('label', { textContent: 'Upload a new image' }), file,
    $('label', { textContent: 'Or paste an image link' }), url,
    $('label', { textContent: 'Description (for screen readers)' }), alt,
    note, $('div', {}, closeBtn()));
}

/* ---------- sections: move up / down / hide ---------- */
let hoverSec = null;
document.addEventListener('mouseover', e => {
  if (!sectionsOk || e.target.closest('[data-cyed]')) return;
  const s = e.target.closest('body > *');
  if (!s || !SECTION_TAGS.includes(s.tagName) || s === hoverSec) return;
  hoverSec = s; placeSecBar();
}, true);
function placeSecBar() {
  if (!hoverSec) return;
  const r = hoverSec.getBoundingClientRect();
  secBar.style.top = (r.top + scrollY + 8) + 'px';
  secBar.style.left = Math.max(8, r.right + scrollX - 230) + 'px';
  secBar.replaceChildren(
    $('button', { textContent: '↑ Up', onclick: () => moveSec(-1) }),
    $('button', { textContent: '↓ Down', onclick: () => moveSec(1) }),
    $('button', { textContent: isOff(hoverSec) ? 'Show' : 'Hide', onclick: toggleSec }));
  secBar.hidden = false;
}
function moveSec(d) {
  const list = sections(document.body), i = list.indexOf(hoverSec), j = i + d;
  if (i < 0 || j < 0 || j >= list.length) return;
  if (d < 0) list[j].before(hoverSec); else list[j].after(hoverSec);
  sectionOps.push({ op: 'move', i, j });
  refresh(); say('Unsaved changes.'); placeSecBar();
  hoverSec.scrollIntoView({ block: 'start', behavior: 'smooth' });
}
// Hidden sections carry data-hide (the page's <style id="cy-hide"> hides them; the builder uses the same mark).
// Older ones may still carry hidden.
const isOff = el => el.hasAttribute('data-hide') || el.hidden;
function setOff(el, off) { if (off) el.setAttribute('data-hide', ''); else { el.removeAttribute('data-hide'); el.removeAttribute('hidden'); } }
function toggleSec() {
  const i = sections(document.body).indexOf(hoverSec), off = !isOff(hoverSec);
  setOff(hoverSec, off);
  sectionOps.push({ op: 'hide', i, value: off });
  refresh(); say(off ? 'Section hidden (shown faded while you edit). Unsaved.' : 'Section shown. Unsaved.');
  placeSecBar();
}

/* ---------- colors ---------- */
function rootColors() {
  const st = srcDoc && srcDoc.querySelector('style'); if (!st) return [];
  const m = st.textContent.match(/:root\s*\{[^}]*\}/); if (!m) return [];
  return [...m[0].matchAll(/--([\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})\b/g)].map(x => [x[1], x[2]]);
}
btnColors.onclick = () => {
  const vars = rootColors();
  if (!vars.length) { say('No page colors found to edit.'); return; }
  const rows = vars.map(([name, val]) => {
    const now = colorEdits[name] || val;
    const inp = $('input', { type: 'color', value: now.length === 4 ? '#' + [...now.slice(1)].map(c => c + c).join('') : now.slice(0, 7) });
    inp.oninput = () => { document.documentElement.style.setProperty('--' + name, inp.value); colorEdits[name] = inp.value; refresh(); say('Unsaved changes.'); };
    return $('div', { className: 'cyed-row' }, $('span', { textContent: name }), inp);
  });
  openPop($('h4', { textContent: 'Page colors' }), ...rows, $('div', {}, closeBtn()));
};

/* ---------- GitHub connection ---------- */
btnGit.onclick = () => {
  const inp = $('input', { type: 'password', placeholder: 'github_pat_…', value: '' });
  const note = $('p');
  const connect = $('button', { textContent: 'Connect', onclick: async () => {
    const v = inp.value.trim(); if (!v) return;
    token = v; note.textContent = 'Checking…';
    try { await loadSource(); store.set(token); mapPage(); closePop(); say('Connected. Save now writes straight to the live site.'); }
    catch (e) { token = store.get(); note.textContent = e.message; }
    refresh();
  } });
  const forget = $('button', { className: 'cyed-ghost', textContent: 'Disconnect', onclick: () => { store.set(''); token = ''; closePop(); refresh(); say('Disconnected. Save now downloads the file instead.'); } });
  const link = $('a', { href: 'https://github.com/settings/personal-access-tokens/new', target: '_blank', rel: 'noopener', textContent: 'Make a token on GitHub' });
  openPop($('h4', { textContent: 'Connect GitHub (one time)' }),
    $('p', {}, 'So Save can update the site. ', link, ':'),
    $('ol', {},
      $('li', { textContent: 'Repository access: Only select repositories → cymAGIc-site' }),
      $('li', { textContent: 'Permissions → Repository → Contents: Read and write' }),
      $('li', { textContent: 'Generate, copy it, paste it here.' })),
    $('p', { textContent: 'It is stored only in this browser.' }),
    inp, note, $('div', {}, connect, token ? forget : '', closeBtn()));
  inp.focus();
};

/* ---------- save ---------- */
function buildHTML() {
  for (const el of dirty) {
    const src = byPath(srcDoc, paths.get(el) || []);
    if (src) src.innerHTML = cleanHTML(el.innerHTML);
  }
  for (const [el, attrs] of attrEdits) {
    const src = byPath(srcDoc, paths.get(el) || []);
    if (src && src.tagName === el.tagName) for (const [k, v] of Object.entries(attrs)) src.setAttribute(k, v);
  }
  const st = srcDoc.querySelector('style');
  if (st && Object.keys(colorEdits).length) {
    st.textContent = st.textContent.replace(/:root\s*\{[^}]*\}/, block => {
      for (const [name, val] of Object.entries(colorEdits)) block = block.replace(new RegExp('(--' + name + '\\s*:\\s*)#[0-9a-fA-F]{3,8}\\b'), '$1' + val);
      return block;
    });
  }
  for (const s of sectionOps) {
    const list = sections(srcDoc.body);
    if (s.op === 'move') { if (s.j < s.i) list[s.j].before(list[s.i]); else list[s.j].after(list[s.i]); }
    if (s.op === 'hide') setOff(list[s.i], s.value);
  }
  return '<!DOCTYPE html>\n' + srcDoc.documentElement.outerHTML + '\n';
}

btnSave.onclick = async () => {
  if (!srcDoc || !unsaved()) return;
  if (document.activeElement) document.activeElement.blur();
  const html = buildHTML();
  if (!token) {
    const a = $('a', { href: URL.createObjectURL(new Blob([html], { type: 'text/html' })), download: FILE });
    document.body.append(a); a.click(); a.remove();
    say('Downloaded the edited index.html. Connect GitHub to save straight to the site.');
  } else {
    btnSave.disabled = true; say('Saving to GitHub…');
    try {
      const r = await gh('/contents/' + FILE, { method: 'PUT', body: JSON.stringify({
        message: 'Edit page (page editor)', branch: BRANCH, sha,
        content: b64(new TextEncoder().encode(html)) }) });
      sha = r.content.sha;
      say('Saved. The live site updates in about a minute.');
    } catch (e) { say(e.message); refresh(); return; }
  }
  srcDoc = new DOMParser().parseFromString(html, 'text/html');
  for (const el of document.querySelectorAll('[data-ed]')) { el.removeAttribute('data-ed'); el.removeAttribute('contenteditable'); }
  mapPage(); refresh();
};

btnDone.onclick = () => {
  if (unsaved() && !confirm('You have unsaved changes. Leave without saving?')) return;
  dirty.clear(); attrEdits.clear(); colorEdits = {}; sectionOps = [];
  location.href = location.pathname + location.hash;
};
addEventListener('beforeunload', e => { if (unsaved()) { e.preventDefault(); e.returnValue = ''; } });
addEventListener('scroll', () => { if (!secBar.hidden) placeSecBar(); }, { passive: true });

document.head.append(css);
document.documentElement.classList.add('cyed');
const hideRule = document.getElementById('cy-hide');
if (hideRule) hideRule.disabled = true;           // show hidden blocks (faded) while editing
document.body.append(bar, secBar);
new ResizeObserver(() => {
  const h = bar.offsetHeight;
  document.body.style.paddingTop = h + 'px';
  document.documentElement.style.setProperty('--cyed-bar', h + 'px');
}).observe(bar);
start();
})();
