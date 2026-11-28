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

// ?mock: use the sample battles in mock.js instead of the live API, for layout testing.
const MOCK = new URLSearchParams(location.search).has("mock");
// ?mock&hang: battle lookups never answer, to try the loading timeout.
const MOCK_HANG = new URLSearchParams(location.search).has("hang");
const mockDelay = data => new Promise(resolve => setTimeout(() => resolve(data), 900));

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

// One battle from the load API (or the mock). Resolves to null when there's no such battle.
async function fetchBattle(id) {
  if (MOCK && MOCK_HANG) return new Promise(() => {});
  const data = MOCK
    ? MOCK_BATTLES.find(b => b.id === String(id))
    : await (await fetch(API_BATTLE(id))).json();
  return data && data.id ? data : null;
}

function showMessage(msg) {
  $("status").className = "muted";
  $("status").textContent = msg;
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
    const data = await fetchBattle(id);
    if (token !== requestToken) return; // a newer lookup has started
    if (!data || !data.id) return failDeepLink("Battle not found.");
    openBattle(data, null, { push });
  } catch (e) {
    if (token !== requestToken) return;
    failDeepLink("Couldn't reach the Battle of the Bits API: " + e.message);
  }
}

// Paste dialog: the paste button opens a modal with the URL input. A valid battle URL selects
// that battle straight away and closes the dialog; anything else shows a message inside it.
const VALIDATE_DELAY_MS = 400;
let validateTimer = null;
let validateToken = 0; // only the newest check may act

const pasteDialog = $("pasteDialog");

function setPasteStatus(msg, kind = "muted") {
  $("pasteStatus").className = kind;
  $("pasteStatus").textContent = msg;
}

function openPasteDialog() {
  setPasteStatus("");
  if (!pasteDialog.open) pasteDialog.showModal();
  $("url").focus();
}

function closePasteDialog() {
  validateToken++; // any check still running is now stale
  clearTimeout(validateTimer);
  pasteDialog.close();
}

// Runs however the dialog closes (cancel, Escape, or a successful paste).
pasteDialog.addEventListener("close", () => {
  validateToken++;
  clearTimeout(validateTimer);
  $("url").value = "";
  setPasteStatus("");
});

async function validateUrl() {
  const token = validateToken;
  const text = $("url").value.trim();
  if (!text) return;
  const id = battleIdFromUrl(text);
  if (!id) return setPasteStatus("That doesn't look like a battle URL.", "error");
  setPasteStatus("Checking battle…");
  try {
    const data = await fetchBattle(id);
    if (token !== validateToken) return;
    if (!data) return setPasteStatus("No battle found at that URL.", "error");
    closePasteDialog();
    openBattle(data, null, { push: true });
  } catch (e) {
    if (token !== validateToken) return;
    setPasteStatus("Couldn't reach the Battle of the Bits API: " + e.message, "error");
  }
}

// Typing waits for a pause, so partial URLs don't each fire a request. Enter checks straight away.
function onUrlTyped() {
  validateToken++;
  clearTimeout(validateTimer);
  setPasteStatus("");
  validateTimer = setTimeout(validateUrl, VALIDATE_DELAY_MS);
}

$("urlButton").addEventListener("click", openPasteDialog);
// A click outside the content (the backdrop) closes the dialog.
pasteDialog.addEventListener("click", e => {
  if (e.target === pasteDialog) closePasteDialog();
});
$("url").addEventListener("input", onUrlTyped);
$("url").addEventListener("keydown", e => {
  if (e.key === "Enter") {
    e.preventDefault();
    clearTimeout(validateTimer);
    validateUrl();
  }
});

// Stands in for battle buttons while the list loads: dashed, with a question block where the art goes.
function makePlaceholder(text = "Supplicating server...") {
  const el = document.createElement("div");
  el.className = "slot battle-btn placeholder battle-enter";
  el.style.animationDelay = "120ms"; // just after the paste slot
  el.setAttribute("aria-busy", "true");
  const block = document.createElement("span");
  block.className = "thumb qblock";
  block.setAttribute("aria-hidden", "true");
  block.innerHTML = `<span class="q">?</span><span class="coin"><span class="boon-icon" aria-hidden="true"></span></span>`; // BotB's boon icon
  const label = document.createElement("span");
  label.className = "battle-title";
  label.textContent = text;
  el.append(block, label);
  return el;
}

// Current and upcoming battles (upcoming ones come back with period "warmup").
async function loadBattleList() {
  const list = $("battleList");
  $("refreshBtn").disabled = true;
  list.className = "battle-list";
  list.replaceChildren(makePlaceholder());
  try {
    const battles = MOCK
      ? await mockDelay(MOCK_BATTLES)
      : await (await fetch(APICurrentBattlesURL)).json();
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
// One builder for every battle button: list entries (buttons) and the selected header (a block with links).
const formatLyceumURL = slug => `https://battleofthebits.com/lyceum/View/${encodeURIComponent(slug)}+%28format%29`;
const profileURL = name => `https://battleofthebits.com/barracks/Profile/${encodeURIComponent(name)}/`;

function makeBattleButton(b, onClick, { links = false } = {}) {
  const btn = document.createElement(onClick ? "button" : "div");
  if (onClick) btn.type = "button";
  btn.classList.add("slot", "battle-btn");
  const thumb = document.createElement("img");
  thumb.className = "thumb";
  thumb.alt = "";
  thumb.loading = "lazy";
  thumb.src = b.cover_art_url;
  thumb.onerror = () => thumb.remove();
  const title = document.createElement(links ? "a" : "span");
  title.className = "battle-title";
  title.textContent = b.title;
  if (links) {
    title.href = b.url || `https://battleofthebits.com/arena/Battle/${b.id}`;
    title.target = "_blank";
    title.rel = "noopener";
    title.insertAdjacentHTML("beforeend", `<svg class="ext-icon" viewBox="0 0 24 24" aria-label="opens in a new tab" role="img"><use href="icons.svg#external"/></svg>`);
  }
  const meta = document.createElement("span");
  meta.className = "meta";
  // One line: subtype · id · period · format · host. Raw API data has format_tokens, not format.
  const small = document.createElement("small");
  const subtype = subtypeFromEntry(bitpackEntry(b));
  const format = (b.format_tokens || [])[0] || b.format || "";
  const period = b.period === "warmup" ? "upcoming" : b.period || "";
  const host = escapeHtml(b.hosts_names || "");
  const formatInner = `${formatIconHTML(format)}${escapeHtml(format)}`;
  const formatHTML = links && format
    ? `<a href="${formatLyceumURL(format)}" target="_blank" rel="noopener">${formatInner}</a>`
    : formatInner;
  const hostHTML = links && b.hosts_names
    ? `<a href="${profileURL(b.hosts_names)}" target="_blank" rel="noopener">${host}</a>`
    : host;
  small.innerHTML =
    `<span class="nowrap">${subtypeIconHTML(subtype)}${subtype}</span> · #${b.id}` +
    (period ? ` · ${escapeHtml(period)}` : "") +
    ` · <span class="nowrap">${formatHTML}</span>` +
    ` · hosted by ${hostHTML}`;
  meta.append(title, small);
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
  clearLoadTimers();
  const slot = $("selectedSlot");
  slot.innerHTML = "";
  const wrap = document.createElement("div");
  wrap.className = "selected-wrap";
  const btn = makeBattleButton(data, null, { links: true });
  btn.classList.add("selected-btn");
  btn.tabIndex = -1;
  const close = document.createElement("button");
  close.type = "button";
  close.className = "close-btn";
  close.setAttribute("aria-label", "Close battle");
  close.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><use href="icons.svg#close"/></svg>`;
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
  clearLoadTimers();
  requestToken++; // cancel any pending lookup
  document.body.classList.remove("battle-selected");
  $("selectedSlot").innerHTML = "";
  battle = null;
  resetSteps();
  $("status").className = "muted";
  $("status").textContent = "";
}

function closeSelected() {
  exitSelected();
  setURLBattle(null);
}

// Loading view for a deep link: the placeholder sits in the header slot with an X to back out.
// After 15s it says it's still waiting; after 30s it gives up and returns to the list.
let loadTimers = [];
function clearLoadTimers() {
  loadTimers.forEach(clearTimeout);
  loadTimers = [];
}

function makeCloseButton() {
  const close = document.createElement("button");
  close.type = "button";
  close.className = "close-btn";
  close.setAttribute("aria-label", "Close battle");
  close.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><use href="icons.svg#close"/></svg>`;
  close.addEventListener("click", closeSelected);
  return close;
}

function showLoadingHeader(id) {
  clearLoadTimers();
  const label = makePlaceholder(`Supplicating server for battol #${id}...`);
  const wrap = document.createElement("div");
  wrap.className = "selected-wrap";
  wrap.append(label, makeCloseButton());
  $("selectedSlot").replaceChildren(wrap);
  loadTimers.push(setTimeout(() => {
    label.querySelector(".battle-title").textContent = `Still waiting for battol #${id}...`;
  }, 15000));
  loadTimers.push(setTimeout(() => failDeepLink(`Timed out loading battol #${id}.`), 30000));
}

// A battle that can't be loaded: back to the list, with the message, and the parameter dropped.
function failDeepLink(msg) {
  exitSelected();
  const url = new URL(location.href);
  url.searchParams.delete(URL_PARAM);
  history.replaceState(history.state, "", url);
  showError(msg);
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
const deepLinkId = getURLBattleId();
if (deepLinkId) showLoadingHeader(deepLinkId);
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

  const card = $("bitpackCard");
  const note = $("bitpackNote");
  if (!b.bitpack) {
    card.hidden = true;
    note.textContent = "No bitpack listed for this battle.";
    return;
  }
  card.hidden = false;
  $("bitpackName").textContent = b.bitpack;
  // Released once the entry period has started (or the battle is marked done).
  const available = b.bitpackDone || (b.bitpackStart != null && Date.now() / 1000 >= b.bitpackStart);
  note.textContent = "";
  $("bitpackTitle").textContent = available
    ? "Download bitpack"
    : "Download bitpack · Available once the battle starts.";
  // The link goes to BotB's download page, so the user's own login does the fetch.
  // Unreleased: no href, and the card is faded and inert (see .zip-card:not([href])).
  if (available) {
    card.href = BITPACK_URL(b.id, b.bitpack);
    card.target = "_blank";
    card.rel = "noopener";
  } else {
    card.removeAttribute("href");
  }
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

// Animate the card's height whenever its content changes size (loading, list, selected).
// The card's height is pinned to the old value, then transitions to the new one.
(function animateCardHeight() {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const card = document.querySelector(".app-card");
  let last = card.offsetHeight;
  let animating = false;
  let timer = null;
  new ResizeObserver(() => {
    if (animating) return; // our own frames: ignore until the animation settles
    const now = card.offsetHeight;
    if (Math.abs(now - last) < 2) return;
    const from = last;
    last = now;
    animating = true;
    card.style.overflow = "hidden";
    card.style.height = from + "px";
    void card.offsetHeight; // commit the starting height before transitioning
    card.style.transition = "height .45s cubic-bezier(.2, .8, .2, 1)";
    card.style.height = now + "px";
    clearTimeout(timer);
    timer = setTimeout(() => {
      card.style.transition = "";
      card.style.height = "";
      card.style.overflow = "";
      animating = false;
      last = card.offsetHeight; // catch any change made while animating
    }, 480);
  }).observe(card);
})();
