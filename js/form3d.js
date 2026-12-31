/* ===== v69 3D Form: TalktoFit 3D Exercises (MIT) viewer + ANVIL-only 3D Library =====
 * Player: js/vendor/talktofit-player.js (TalktoFit web player + three.js, bundled, loaded on first open).
 * Catalog: js/vendor/talktofit-catalog.js (680 exercises, bundled so the library works offline).
 * 3D data (clips/rigs/skins/equipment) is fetched on demand from jsDelivr, pinned to tag v2.0.2, and kept in
 * Cache Storage "anvil-3d-assets-v1" so a viewed exercise plays offline. Nothing here touches saved workout data. */
const F3D_TAG = "v2.0.2";
const F3D_DATA = `https://cdn.jsdelivr.net/gh/cihataykas/talktofit-3d-exercises@${F3D_TAG}/data`;
const F3D_CACHE = "anvil-3d-assets-v1";

/** ANVIL / TITAN / EMBER lift id → TalktoFit exercise id. Lifts without a matching 3D exercise are left out (no button). */
const FORM3D_MAP = {
  // ANVIL (13 of 15; no match: psoas-situp-single, lmr). bext remains available as an add-on.
  squat: "barbell-squat", bench: "barbell-bench-press", row: "barbell-bent-over-row", "rev-hyper": "reverse-hyperextension",
  rdl: "barbell-romanian-deadlift", ohp: "barbell-overhead-press", copenhagen: "copenhagen-plank", "band-abd": "band-hip-abduction",
  heaves: "pull-ups", lunge: "bulgarian-split-squat", cossack: "cossack-squat", bext: "back-extension",
  jefferson: "barbell-spinal-jefferson-curl", "face-pull": "band-high-face-pull",
  // TITAN (9 of 9)
  "tp-squat": "barbell-squat", "tp-bench": "barbell-bench-press", "tp-row": "barbell-bent-over-row", "tp-deadbug": "dead-bug",
  "tp-rdl": "barbell-romanian-deadlift", "tp-press": "barbell-overhead-press", "tp-lunge": "bodyweight-reverse-lunge",
  "tp-heaves": "pull-ups", "tp-plank": "front-plank-on-elbows",
  // EMBER (exact matches only)
  "em-squat": "barbell-squat", "em-bench": "barbell-bench-press", "em-row": "barbell-bent-over-row", "em-cossack": "cossack-squat",
  "em-deadbug": "dead-bug", "em-bss": "bulgarian-split-squat", "em-press": "barbell-overhead-press", "em-heaves": "pull-ups",
  "em-plank": "front-plank-on-elbows",
};
function form3dIdFor(ex){
  if (!ex || ex.mobility || state.mobile) return null;
  if (!["anvil", "titan", "ember"].includes(state.programId)) return null;
  return FORM3D_MAP[ex.id] || null;
}
function form3dButtonHtml(ex){
  const id = form3dIdFor(ex);
  return id ? `<button type="button" class="f3d-btn" data-act="form3d" data-ttf="${esc(id)}" aria-label="3D Form for ${esc(ex.name)}">3D Form</button>` : "";
}

const f3d = { catalog: null, byId: null, player: null, scriptP: null, open: false, ttf: null, sex: "male", speed: 1, playing: true, mistake: null, wrong: false, muscle: 0, token: 0, cached: false, fromLibrary: false };

function f3dCatalog(){
  if (!f3d.catalog) {
    f3d.catalog = (typeof TTF_CATALOG !== "undefined" ? TTF_CATALOG : []).map(([id, name, muscles, mistakes]) => ({ id, name, muscles: muscles.map(([n, s]) => ({ name: n, share: s })), mistakes: mistakes.map(([id, label, region]) => ({ id, label, region })) }));
    f3d.byId = new Map(f3d.catalog.map(e => [e.id, e]));
  }
  return f3d.catalog;
}
function f3dDefaultSex(){ return state.programId === "ember" ? "female" : "male"; }

/** Serve TalktoFit data cache-first from our own bucket, and keep fresh downloads there. */
function f3dInstallFetchCache(){
  if (window.__f3dFetch || typeof caches === "undefined") return;
  window.__f3dFetch = true;
  const orig = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : (input && input.url) || "";
    if (!url.startsWith(F3D_DATA + "/")) return orig(input, init);
    let cache = null;
    try { cache = await caches.open(F3D_CACHE); const hit = await cache.match(url); if (hit) return hit; } catch {}
    const res = await orig(input, init);
    if (cache && res.ok) { try { await cache.put(url, res.clone()); } catch {} }
    return res;
  };
}
async function f3dIsCached(id, sex){
  try { const c = await caches.open(F3D_CACHE); return !!(await c.match(`${F3D_DATA}/clips/${id}-${sex}.bin`)); } catch { return false; }
}
function f3dLoadScript(){
  if (window.TalkToFit3D) return Promise.resolve();
  if (!f3d.scriptP) f3d.scriptP = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = `js/vendor/talktofit-player.js?v=${APP_VERSION}`;
    s.onload = () => resolve();
    s.onerror = () => { f3d.scriptP = null; reject(new Error("3D player failed to load")); };
    document.head.appendChild(s);
  });
  return f3d.scriptP;
}

function f3dEnsureModal(){
  let m = document.getElementById("f3d-modal");
  if (m) return m;
  m = document.createElement("div");
  m.id = "f3d-modal";
  m.className = "f3d-modal";
  m.setAttribute("role", "dialog");
  m.setAttribute("aria-modal", "true");
  m.setAttribute("aria-label", "3D Form");
  m.hidden = true;
  m.innerHTML = `<div class="f3d-inner">
    <div class="f3d-head"><div><p class="tiny" style="margin:0">3D Form</p><h2 data-f3d-name></h2></div>
      <button type="button" class="icon-btn" data-f3d="close" aria-label="Close 3D Form">✕</button></div>
    <div class="f3d-stage"><canvas data-f3d-canvas></canvas><p class="f3d-msg" data-f3d-msg hidden></p></div>
    <div class="f3d-status"><span data-f3d-cache></span><span class="muted">Drag to turn · pinch to zoom</span></div>
    <div class="f3d-ctl">
      <button type="button" data-f3d="play">Pause</button>
      <span class="f3d-seg" role="group" aria-label="Speed"><button type="button" data-f3d="speed" data-v="0.5">0.5×</button><button type="button" data-f3d="speed" data-v="1">1×</button></span>
      <span class="f3d-seg" role="group" aria-label="Body"><button type="button" data-f3d="sex" data-v="male">Male</button><button type="button" data-f3d="sex" data-v="female">Female</button></span>
    </div>
    <div class="f3d-chips" data-f3d-forms></div>
    <p class="tiny f3d-lab" data-f3d-mistakes-lab hidden>Common mistakes</p>
    <div class="f3d-chips" data-f3d-mistakes></div>
    <p class="tiny f3d-lab">Muscles</p>
    <div class="f3d-chips" data-f3d-muscles></div>
    <p class="f3d-credit">3D by TalktoFit 3D Exercises · MIT</p>
  </div>`;
  document.body.appendChild(m);
  m.addEventListener("click", f3dOnClick);
  return m;
}

function f3dOnClick(e){
  const b = e.target.closest("[data-f3d]");
  if (!b) { if (e.target.id === "f3d-modal") close3dForm(); return; }
  const act = b.dataset.f3d;
  if (act === "close") close3dForm();
  else if (act === "play") { if (!f3d.player) return; if (f3d.player.playing) f3d.player.pause(); else f3d.player.play(); f3d.playing = f3d.player.playing; f3dSyncButtons(); }
  else if (act === "speed") { f3d.speed = Number(b.dataset.v); if (f3d.player) f3d.player.speed = f3d.speed; f3dSyncButtons(); }
  else if (act === "sex") { if (b.dataset.v !== f3d.sex) { f3d.sex = b.dataset.v; f3dLoad(); } }
  else if (act === "correct") { f3d.mistake = null; f3d.wrong = false; f3d.player?.compare(null); f3dSyncButtons(); }
  else if (act === "mistake") {
    const ex = f3d.byId.get(f3d.ttf), mk = ex?.mistakes[Number(b.dataset.i)];
    if (!mk) return;
    f3d.mistake = mk; f3d.wrong = true; f3d.player?.compare({ id: mk.id, region: mk.region }, true); f3dSyncButtons();
  }
  else if (act === "muscle") { const i = Number(b.dataset.i); f3d.muscle = f3d.muscle === i ? 0 : i; f3d.player?.select(f3d.muscle); f3dSyncButtons(); }
}

function f3dSyncButtons(){
  const m = document.getElementById("f3d-modal");
  if (!m) return;
  m.querySelector('[data-f3d="play"]').textContent = f3d.playing ? "Pause" : "Play";
  m.querySelectorAll('[data-f3d="speed"]').forEach(b => b.classList.toggle("on", Number(b.dataset.v) === f3d.speed));
  m.querySelectorAll('[data-f3d="sex"]').forEach(b => b.classList.toggle("on", b.dataset.v === f3d.sex));
  m.querySelectorAll('[data-f3d="correct"]').forEach(b => b.classList.toggle("on", !f3d.mistake));
  m.querySelectorAll('[data-f3d="mistake"]').forEach(b => { const ex = f3d.byId.get(f3d.ttf); b.classList.toggle("on", !!f3d.mistake && ex?.mistakes[Number(b.dataset.i)]?.id === f3d.mistake.id); });
  m.querySelectorAll('[data-f3d="muscle"]').forEach(b => b.classList.toggle("on", Number(b.dataset.i) === f3d.muscle));
  m.querySelector("[data-f3d-cache]").textContent = f3d.cached ? "✓ Cached offline" : "";
}

function f3dRenderInfo(){
  const m = document.getElementById("f3d-modal");
  const ex = f3d.byId.get(f3d.ttf);
  m.querySelector("[data-f3d-name]").textContent = ex ? ex.name : f3d.ttf;
  const forms = m.querySelector("[data-f3d-forms]"), mist = m.querySelector("[data-f3d-mistakes]");
  forms.innerHTML = ex && ex.mistakes.length ? `<button type="button" data-f3d="correct">Correct Form</button>` : "";
  mist.innerHTML = ex ? ex.mistakes.map((mk, i) => `<button type="button" data-f3d="mistake" data-i="${i}">${esc(mk.label)}</button>`).join("") : "";
  m.querySelector("[data-f3d-mistakes-lab]").hidden = !(ex && ex.mistakes.length);
  m.querySelector("[data-f3d-muscles]").innerHTML = ex ? ex.muscles.map((mu, i) => `<button type="button" data-f3d="muscle" data-i="${i + 1}">${esc(mu.name)}</button>`).join("") : "";
}

async function open3dForm(ttfId, opts = {}){
  f3dCatalog();
  const m = f3dEnsureModal();
  f3d.open = true;
  f3d.ttf = ttfId;
  f3d.fromLibrary = !!opts.fromLibrary;
  f3d.sex = f3dDefaultSex();
  f3d.speed = 1; f3d.playing = true; f3d.mistake = null; f3d.wrong = false; f3d.muscle = 0; f3d.cached = false;
  m.hidden = false;
  document.body.classList.add("f3d-lock");
  f3dRenderInfo();
  f3dSyncButtons();
  await f3dLoad();
}

function close3dForm(){
  const m = document.getElementById("f3d-modal");
  f3d.open = false;
  f3d.token++;
  if (f3d.player) { try { f3d.player.pause(); } catch {} }
  if (m) m.hidden = true;
  document.body.classList.remove("f3d-lock");
}

async function f3dLoad(){
  const m = document.getElementById("f3d-modal");
  const msg = m.querySelector("[data-f3d-msg]");
  const token = ++f3d.token;
  const ex = f3d.byId.get(f3d.ttf);
  msg.hidden = false; msg.textContent = "Loading 3D…";
  f3d.cached = false; f3dSyncButtons();
  try {
    f3dInstallFetchCache();
    const wasCached = await f3dIsCached(f3d.ttf, f3d.sex);
    await f3dLoadScript();
    if (token !== f3d.token) return;
    if (!f3d.player) {
      const accent = getComputedStyle(document.documentElement).getPropertyValue("--primary").trim() || "#ff4d1c";
      f3d.player = new TalkToFit3D.ExercisePlayer(m.querySelector("[data-f3d-canvas]"), { data: F3D_DATA, accent, background: null });
    } else {
      f3d.player.setColors(getComputedStyle(document.documentElement).getPropertyValue("--primary").trim() || "#ff4d1c", null);
    }
    const ok = await f3d.player.load(f3d.ttf, f3d.sex, ex ? ex.muscles.map(x => x.share) : []);
    if (token !== f3d.token || ok === false) return;
    f3d.player.speed = f3d.speed;
    f3d.player.play(); f3d.playing = true;
    f3d.player.select(0);
    f3d.cached = await f3dIsCached(f3d.ttf, f3d.sex);
    if (!wasCached && !f3d.cached) f3d.cached = false;
    msg.hidden = true;
    f3dSyncButtons();
    m.dataset.f3dLoaded = f3d.ttf;
  } catch (err) {
    if (token !== f3d.token || (err && err.name === "AbortError")) return;
    msg.hidden = false;
    msg.textContent = navigator.onLine === false ? "Not saved offline yet — connect once to load this 3D exercise." : "Couldn’t load the 3D exercise. Check your connection and try again.";
  }
}

/* ---------- ANVIL-only 3D Library (browse + preview, never changes the program) ---------- */
function render3dLibrary(){
  const all = f3dCatalog();
  const q = String(ui.f3dQuery || "").toLowerCase().split(/\s+/).filter(Boolean);
  const muscle = ui.f3dMuscle || "";
  const shown = all.filter(e => q.every(w => e.name.toLowerCase().includes(w)) && (!muscle || e.muscles.some(x => x.name === muscle)));
  const muscles = [...new Set(all.flatMap(e => e.muscles.map(x => x.name)))].sort();
  return `<section class="panel f3d-lib" data-f3d-library>
    <p class="tiny">3D Library (${all.length})</p>
    <p class="note" style="margin:.35rem 0 .6rem">Every TalktoFit 3D exercise. Browse and preview only — your program doesn’t change.</p>
    <input type="search" class="f3d-search" data-f3d-search placeholder="Search exercises" value="${esc(ui.f3dQuery || "")}" aria-label="Search 3D exercises">
    <select class="progress-select f3d-muscle" data-f3d-muscle aria-label="Filter by muscle"><option value="">All muscles</option>${muscles.map(n => `<option value="${esc(n)}"${n === muscle ? " selected" : ""}>${esc(n)}</option>`).join("")}</select>
    <p class="note" data-f3d-count style="margin:.5rem 0">${shown.length === 1 ? "1 exercise" : `${shown.length} exercises`}</p>
    <div class="f3d-list" data-f3d-list>${shown.map(e => `<button type="button" class="f3d-item" data-act="form3d-lib" data-ttf="${esc(e.id)}"><span>${esc(e.name)}</span><small>${esc(e.muscles.slice(0, 2).map(x => x.name).join(" · "))}</small></button>`).join("")}</div>
  </section>`;
}
function f3dRefreshLibraryList(){
  const host = document.querySelector("[data-f3d-library]");
  if (!host) return;
  const tmp = document.createElement("div");
  tmp.innerHTML = render3dLibrary();
  host.querySelector("[data-f3d-count]").textContent = tmp.querySelector("[data-f3d-count]").textContent;
  host.querySelector("[data-f3d-list]").innerHTML = tmp.querySelector("[data-f3d-list]").innerHTML;
}
document.addEventListener("input", (e) => {
  if (e.target && e.target.matches && e.target.matches("[data-f3d-search]")) { ui.f3dQuery = e.target.value; f3dRefreshLibraryList(); }
});
document.addEventListener("change", (e) => {
  if (e.target && e.target.matches && e.target.matches("[data-f3d-muscle]")) { ui.f3dMuscle = e.target.value; f3dRefreshLibraryList(); }
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && f3d.open) close3dForm(); });
