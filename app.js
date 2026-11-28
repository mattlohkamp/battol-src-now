const API_BATTLE = id => `https://battleofthebits.com/api/v1/battle/load/${id}`;
const APICurrentBattlesURL = "https://battleofthebits.com/api/v1/battle/current";
const BITPACK_URL = (id, filename) =>
  `https://battleofthebits.com/player/BitPackDonload/${id}/${encodeURIComponent(filename).replace(/%20/g, "+")}`;
// Icons come from BotB itself: per-format PNGs, and a sprite sheet for the battle subtypes.
const SUBTYPE_ICON_CLASS = { OHB: "sub-ohb", "2HB": "sub-2hb", "4HB": "sub-4hb", XHB: "sub-xhb" };
const subtypeIconHTML = subtype =>
  `<span class="sub-icon ${SUBTYPE_ICON_CLASS[subtype] || "sub-xhb"}" aria-hidden="true"></span>`;
const formatIconURL = slug => `https://battleofthebits.com/disk/icons/formats/${encodeURIComponent(slug)}.png`;
const formatIconHTML = slug => `<span class="fmt-icon" style="background-image: url('${formatIconURL(slug)}')" aria-hidden="true"></span>`;

const XHB_TYPE = "3";
// Each supported format has templates/<slug>/project.dnm
const SUPPORTED_FORMATS = ["nsf"];
const templateURL = slug => `templates/${slug}/project.dnm`;

const $ = id => document.getElementById(id);
let battle = null;

const MAX_TITLE_LEN = 100;

// ASCII-only, no Windows-reserved characters, short enough for MAX_PATH.
function sanitizeTitle(title) {
  return String(title)
    .normalize("NFKD")                     // café -> cafe + combining accent
    .replace(/[^\x20-\x7E]/g, "")          // drop remaining non-ASCII and control chars
    .replace(/[\\/:*?"<>|]/g, "")          // Windows-reserved characters
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_TITLE_LEN)
    .replace(/[. ]+$/, "");                // no trailing dots or spaces
}

function folderName(b) {
  const title = sanitizeTitle(b.title);
  return `BotB #${b.id} ${b.subtype}${title ? " " + title : ""} (${b.format})`;
}

function battleIdFromUrl(text) {
  const m = text.match(/\/Battle\/(\d+)/);
  return m ? m[1] : null;
}

// The entry window is the only reliable length signal: OHB is 1h, 2HB 2h, 4HB 4h.
// Anything else (or no entry window) is a plain XHB.
const SUBTYPE_BY_HOURS = { 1: "OHB", 2: "2HB", 4: "4HB" };
function subtypeFromEntry(entry) {
  if (!entry || entry.start == null || entry.end == null) return "XHB";
  const hours = (entry.end - entry.start) / 3600;
  return SUBTYPE_BY_HOURS[hours] || "XHB";
}

function bitpackEntry(b) {
  return (b.period_data || []).find(p => p.type === "entry") || (b.period_data || [])[0] || null;
}

function showError(msg) {
  $("status").className = "error";
  $("status").textContent = msg;
}

function selectBattle(data) {
  const entry = bitpackEntry(data);
  battle = {
    id: data.id,
    title: data.title,
    type: String(data.type),
    format: (data.format_tokens || [])[0] || "",
    bitpack: entry && entry.bitpack ? entry.bitpack : null,
    bitpackStart: entry ? entry.start : null, // Unix seconds, timezone-proof
    bitpackDone: entry ? !!entry.done : false,
    subtype: subtypeFromEntry(entry),
    host: data.hosts_names || "",
    url: data.url || `https://battleofthebits.com/arena/Battle/${data.id}`,
  };
  $("status").className = "muted";
  $("status").textContent = "";
  render(battle);
}

// The selected battle card sits right under the list; created once, refilled per selection.
const battleCard = document.createElement("div");
$("battleList").after(battleCard);

function resetSteps() {
  battleCard.innerHTML = "";
  $("step2").hidden = true;
  $("step3").hidden = true;
}

let requestToken = 0; // only the newest lookup may update the page

async function lookupById(id, { push = true } = {}) {
  const token = ++requestToken;
  resetSteps();
  $("status").className = "muted";
  $("status").textContent = "Looking up battle…";
  try {
    const res = await fetch(API_BATTLE(id));
    const data = await res.json();
    if (token !== requestToken) return; // a newer lookup has started
    if (!data || !data.id) return showError("Battle not found.");
    openBattle(data, null, { push });
  } catch (e) {
    if (token !== requestToken) return;
    showError("Couldn't reach the Battle of the Bits API: " + e.message);
  }
}

// Look up automatically once typing or pasting has paused, so partial input doesn't fire requests.
const URL_DEBOUNCE_MS = 400;
let urlTimer = null;

function onUrlChanged() {
  const text = $("url").value.trim();
  if (!text) {
    requestToken++; // cancel any pending lookup
    return;
  }
  const id = battleIdFromUrl(text);
  if (!id) return showError("That doesn't look like a battle URL.");
  if (battle && String(battle.id) === id) return; // already showing this battle
  lookupById(id);
}

// The URL slot is a button until clicked, then becomes a focused input.
function showUrlInput(value = "") {
  $("urlButton").hidden = true;
  $("url").hidden = false;
  if (value) $("url").value = value;
}

function showUrlButton() {
  $("url").hidden = true;
  $("urlButton").hidden = false;
}

$("urlButton").addEventListener("click", () => {
  showUrlInput();
  $("url").focus();
});

$("url").addEventListener("blur", () => {
  if (!$("url").value.trim()) showUrlButton();
});

$("url").addEventListener("keydown", e => {
  if (e.key === "Escape") {
    $("url").value = "";
    requestToken++; // cancel any pending lookup
    $("url").blur();
  }
});

$("url").addEventListener("input", () => {
  clearTimeout(urlTimer);
  urlTimer = setTimeout(onUrlChanged, URL_DEBOUNCE_MS);
});

// Current and upcoming battles (upcoming ones come back with period "warmup").
async function loadBattleList() {
  const list = $("battleList");
  $("refreshBtn").disabled = true;
  list.className = "battle-list muted";
  list.textContent = "Loading battles…";
  try {
    const res = await fetch(APICurrentBattlesURL);
    const battles = await res.json();
    const nsfXHBs = battles.filter(b => String(b.type) === XHB_TYPE && SUPPORTED_FORMATS.some(f => (b.format_tokens || []).includes(f)));
    list.className = "battle-list";
    list.textContent = "";
    if (nsfXHBs.length === 0) {
      list.className = "battle-list muted";
      list.textContent = "No current or upcoming NSF battles.";
      return;
    }
    for (const [i, b] of nsfXHBs.entries()) {
      const btn = makeBattleButton(b, () => openBattle(b, btn.getBoundingClientRect()));
      btn.classList.add("battle-enter");
      btn.style.animationDelay = `${(i + 1) * 120}ms`; // after the paste button; boom, boom, boom…
      list.appendChild(btn);
    }
  } catch (e) {
    list.className = "error";
    list.textContent = "Couldn't load the battle list: " + e.message;
  } finally {
    $("refreshBtn").disabled = false;
  }
}
// One builder for every battle button, in the list and in the selected header.
function makeBattleButton(b, onClick) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.classList.add("slot", "battle-btn");
  const thumb = document.createElement("img");
  thumb.className = "thumb";
  thumb.alt = "";
  thumb.loading = "lazy";
  thumb.src = b.cover_art_url;
  thumb.onerror = () => thumb.remove();
  const title = document.createElement("span");
  title.className = "battle-title";
  title.textContent = b.title;
  const meta = document.createElement("span");
  meta.className = "meta";
  const small = document.createElement("small");
  const subtype = subtypeFromEntry(bitpackEntry(b));
  small.innerHTML = `${subtypeIconHTML(subtype)}${subtype} · #${b.id} · ${escapeHtml(b.period === "warmup" ? "upcoming" : b.period || "")}`;
  const who = document.createElement("small");
  who.innerHTML = `${formatIconHTML(b.format)}${escapeHtml(b.format)} · hosted by ${escapeHtml(b.hosts_names)}`;
  meta.append(title, small, who);
  btn.append(thumb, meta);
  if (onClick) btn.addEventListener("click", onClick);
  return btn;
}

// Selection state lives in the URL as ?battle-id=<id>, the same id the BotB API uses.
const URL_PARAM = "battle-id";
const getURLBattleId = () => new URLSearchParams(location.search).get(URL_PARAM);
const isSelected = () => document.body.classList.contains("battle-selected");

function setURLBattle(id) {
  const url = new URL(location.href);
  if (id) url.searchParams.set(URL_PARAM, id);
  else url.searchParams.delete(URL_PARAM);
  if (url.href !== location.href) history.pushState({ battleId: id }, "", url);
}

function openBattle(data, fromRect, { push = true } = {}) {
  selectBattle(data);
  if (push) setURLBattle(data.id);
  enterSelected(data, fromRect);
}

// Selected mode: the battle's button slides up to the top of the card, and the rest of the list goes away.
function enterSelected(data, fromRect) {
  const slot = $("selectedSlot");
  slot.innerHTML = "";
  const wrap = document.createElement("div");
  wrap.className = "selected-wrap";
  const btn = makeBattleButton(data);
  btn.classList.add("selected-btn");
  btn.tabIndex = -1;
  const close = document.createElement("button");
  close.type = "button";
  close.className = "close-btn";
  close.setAttribute("aria-label", "Close battle");
  close.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
  close.addEventListener("click", closeSelected);
  wrap.append(btn, close);
  slot.appendChild(wrap);
  document.body.classList.add("battle-selected");
  if (fromRect) {
    const r = btn.getBoundingClientRect();
    btn.animate(
      [{ transform: `translate(${fromRect.left - r.left}px, ${fromRect.top - r.top}px)` }, { transform: "none" }],
      { duration: 450, easing: "cubic-bezier(.2, .8, .2, 1)" }
    );
  }
}

function exitSelected() {
  requestToken++; // cancel any pending lookup
  clearTimeout(urlTimer);
  document.body.classList.remove("battle-selected");
  $("selectedSlot").innerHTML = "";
  battle = null;
  resetSteps();
  $("status").className = "muted";
  $("status").textContent = "";
  $("url").value = "";
  showUrlButton();
}

function closeSelected() {
  exitSelected();
  setURLBattle(null);
}

// The URL is the source of truth: back/forward and deep links both land here.
function applyURLState() {
  const id = getURLBattleId();
  if (!id) return exitSelected();
  if (isSelected() && battle && String(battle.id) === id) return;
  lookupById(id, { push: false });
}

window.addEventListener("popstate", applyURLState);
$("refreshBtn").addEventListener("click", () => loadBattleList());
loadBattleList();
applyURLState();

function render(b) {
  const warnings = [];
  if (b.type !== XHB_TYPE) warnings.push("This battle type isn't supported.");
  if (!SUPPORTED_FORMATS.includes(b.format)) warnings.push(`Format "${b.format}" has no template yet; supported: ${SUPPORTED_FORMATS.join(", ")}.`);
  battleCard.innerHTML = warnings.map(w => `<p class="error">${escapeHtml(w)}</p>`).join("");
  $("zipName").textContent = `${folderName(b)}.zip`;
  prepareZipLink(b);
  $("step2").hidden = false;
  $("step3").hidden = false;

  const btn = $("bitpackBtn");
  const note = $("bitpackNote");
  if (!b.bitpack) {
    note.textContent = "No bitpack listed for this battle.";
    btn.hidden = true;
    return;
  }
  // Released once the entry period has started (or the battle is marked done).
  const available = b.bitpackDone || (b.bitpackStart != null && Date.now() / 1000 >= b.bitpackStart);
  note.textContent = available ? "" : "Available once the battle starts.";
  btn.hidden = false;
  btn.textContent = `Download Bitpack "${b.bitpack}"`;
  btn.disabled = !available;
  btn.className = available ? "" : "unavailable";
  btn.onclick = () => window.open(BITPACK_URL(b.id, b.bitpack), "_blank", "noopener");
}

// Builds the zip for a battle: a folder holding the template and a README.
async function buildZip(b) {
  const zip = new JSZip();
  const folder = zip.folder(folderName(b));
  const res = await fetch(templateURL(b.format));
  if (!res.ok) throw new Error(`No template found for format "${b.format}".`);
  folder.file("project.dnm", await res.arrayBuffer());
  const hostProfile = `https://battleofthebits.com/barracks/Profile/${encodeURIComponent(b.host)}/`;
  const lines = [b.url, `${b.title} (${b.format})`, `${b.host} ${hostProfile}`];
  if (b.bitpack) lines.push(`Bitpack: ${BITPACK_URL(b.id, b.bitpack)}`);
  const readme = lines.join("\n") + "\n";
  folder.file("README.txt", readme);
  return zip.generateAsync({ type: "blob" });
}

// The zip card is a real link to a blob URL, so click and "Save link as" both work.
let zipURL = null;
async function prepareZipLink(b) {
  const link = $("zipCard");
  link.removeAttribute("href");
  try {
    const blob = await buildZip(b);
    if (battle !== b) return; // the user picked another battle while this was building
    if (zipURL) URL.revokeObjectURL(zipURL);
    zipURL = URL.createObjectURL(blob);
    link.href = zipURL;
    link.download = `${folderName(b)}.zip`;
  } catch (e) {
    showError(e.message);
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
