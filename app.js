const API_BATTLE = id => `https://battleofthebits.com/api/v1/battle/load/${id}`;
const APICurrentBattlesURL = "https://battleofthebits.com/api/v1/battle/current";
const BITPACK_URL = (id, filename) =>
  `https://battleofthebits.com/player/BitPackDonload/${id}/${encodeURIComponent(filename).replace(/%20/g, "+")}`;
// icons/ has our own copies of BotB's icons, since its sprite sheet moves whenever it changes.
const SUBTYPE_ICON_CLASS = { Major: "sub-major", OHB: "sub-ohb", "2HB": "sub-2hb", "4HB": "sub-4hb", XHB: "sub-xhb" };
const subtypeIconHTML = subtype =>
  `<span class="sub-icon ${SUBTYPE_ICON_CLASS[subtype] || "sub-xhb"}" aria-hidden="true"></span>`;
const formatIconHTML = slug =>
  `<img class="fmt-icon" src="icons/formats/${encodeURIComponent(slug)}.png" data-format="${escapeHtml(slug)}" alt="">`;
// A format added to BotB since our copies were made gets its icon from there.
// (Image errors don't bubble, so this listens on the way down.)
document.addEventListener("error", ({ target }) => {
  if (!target.matches?.("img.fmt-icon[data-format]")) return;
  const slug = target.dataset.format;
  target.removeAttribute("data-format"); // only try once
  target.src = `https://battleofthebits.com/disk/icons/formats/${encodeURIComponent(slug)}.png`;
}, true);

// ?mock: use the sample battles in mock.js instead of the live API, for layout testing.
const MOCK = new URLSearchParams(location.search).has("mock");
// ?mock&hang: battle lookups never answer, to try the loading timeout.
const MOCK_HANG = new URLSearchParams(location.search).has("hang");
const mockDelay = data => new Promise(resolve => setTimeout(() => resolve(data), 900));

const MAJOR_TYPE = "0";
const XHB_TYPE = "3";
const SUPPORTED_TYPES = [MAJOR_TYPE, XHB_TYPE];
// The folders under templates/ say which files each format gets. On the live site GitHub's API
// lists them; in local development the dev server does.
const LOCAL_DEV = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
const TEMPLATE_TREE_URL = "https://api.github.com/repos/mattlohkamp/battol-src-now/git/trees/main?recursive=1";
const TEMPLATE_CACHE_MS = 10 * 60 * 1000;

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

// The " (format)" ending of a download's name. A major only gets one when it has one or two formats
// (typically a battle format and its art format); XHBs are named after their first.
function formatSuffix(b) {
  if (String(b.type) !== MAJOR_TYPE) return ` (${b.format})`;
  const count = b.formats.length;
  return count === 1 || count === 2 ? ` (${b.formats.join(", ")})` : "";
}

function folderName(b) {
  const title = sanitizeTitle(b.title);
  const leg = b.leg ? ` - ${sanitizeTitle(b.leg)}` : ""; // one round of a multi-leg battle
  const suffix = formatSuffix(b);
  // Advent days are titled "Day X (format)"; Grand Prix rounds are named just "format".
  const builtIn = title.endsWith(suffix.trim()) || leg.endsWith(suffix.trim()) || suffix === ` (${b.leg})`;
  return `BotB #${b.id} ${b.subtype}${title ? " " + title : ""}${leg}${builtIn ? "" : suffix}`;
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

// An upcoming battle (period "warmup") comes with no period_data, and no bitpack until it starts.
// Its start is only given as a server-local time string and as seconds from the moment of the
// request, so the start is rebuilt from the latter, anchored at `at` (when it was fetched, in ms).
// The result gets one synthetic entry period, so the rest of the code treats it like any battle.
function withWarmupPeriod(b, at) {
  if (!b || b.period !== "warmup" || (b.period_data || []).length) return b;
  const seconds = Number(b.period_end_seconds);
  if (!Number.isFinite(seconds)) return b;
  const start = Math.round(at / 1000 + seconds);
  const parse = t => Date.parse(String(t).replace(" ", "T") + "Z"); // same zone both sides: only the gap counts
  const length = (parse(b.end) - parse(b.start)) / 1000;
  const end = start + (length > 0 ? length : 3600);
  return { ...b, period_data: [{ type: "entry", start, end }], bitpackPending: true };
}

function bitpackEntry(b) {
  return (b.period_data || []).find(p => p.type === "entry") || (b.period_data || [])[0] || null;
}

// How many entries a battle has: its own count, or the sum of its periods'.
function entryCountOf(b) {
  const own = Number(b.entry_count);
  if (own > 0) return own;
  return (b.period_data || []).reduce((sum, p) => sum + (Number(p.entry_count) || 0), 0);
}

// "Major" for majors; XHBs are named after their length.
function subtypeOf(b) {
  return String(b.type) === MAJOR_TYPE ? "Major" : subtypeFromEntry(bitpackEntry(b));
}

// When the battle opens: its earliest period, in Unix seconds (null if there are no periods).
function startOf(b) {
  const starts = (b.period_data || []).map(p => p.start).filter(s => s != null);
  return starts.length ? Math.min(...starts) : null;
}

// "YYYY-MM-DD H:MMPM" in the viewer's own timezone. The current year and ":00" minutes
// are left out, as is a midnight time unless keepMidnight is set (XHBs, where hours matter).
function dateLabel(seconds, now, keepMidnight = false) {
  const d = new Date(seconds * 1000);
  const pad = n => String(n).padStart(2, "0");
  const year = d.getFullYear() === new Date(now * 1000).getFullYear() ? "" : `${d.getFullYear()}-`;
  const day = `${year}${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  if (!keepMidnight && d.getHours() === 0 && d.getMinutes() === 0) return day;
  const mins = d.getMinutes() ? `:${pad(d.getMinutes())}` : "";
  const time = `${d.getHours() % 12 || 12}${mins}${d.getHours() < 12 ? "AM" : "PM"}`;
  return `${day} ${time}`;
}

// "1d 6hr 12m": the time left until a moment.
function countdownLabel(seconds, now) {
  const minutes = Math.max(0, Math.ceil((seconds - now) / 60)); // "1m" until the moment itself
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes / 60) % 24;
  const parts = [];
  if (days) parts.push(`${days}d`);
  if (days || hours) parts.push(`${hours}hr`);
  parts.push(`${minutes % 60}m`);
  return parts.join(" ");
}

// Where a battle is now, worked out from its period times (battle/load has no "period" field).
//   upcoming: before the start, or between rounds; `until` is when the next round opens
//   entry/bit: a round is open; `until` is when it closes
//   vote: every round has closed; `until` is when the last tally happens
//   completed: `start` is when it opened
function battleState(b, now = Date.now() / 1000) {
  const periods = (b.period_data || []).filter(p => p.start != null && p.end != null);
  if (!periods.length) return null;
  const open = periods.filter(p => p.start <= now && now < p.end);
  if (open.length) {
    const next = open.reduce((a, p) => (p.end < a.end ? p : a)); // the one closing first
    return { name: next.type || "entry", until: next.end };
  }
  const ahead = periods.filter(p => p.start > now).map(p => p.start);
  if (ahead.length) return { name: "upcoming", until: Math.min(...ahead) };
  const end = Math.max(...periods.map(p => p.tally || p.end));
  if (now < end) return { name: "vote", until: end };
  return { name: "completed", start: startOf(b), end };
}

// The period and time details of a battle's line:
//   upcoming: countdown and start · entry: time left · vote: time left, majors only
//   completed: when it started
function whenLabel(b, now = Date.now() / 1000) {
  const state = battleState(b, now);
  if (!state) return "";
  let time = "";
  const date = seconds => dateLabel(seconds, now, String(b.type) === XHB_TYPE);
  if (state.name === "completed") time = date(state.start);
  else if (state.name === "upcoming") time = `${countdownLabel(state.until, now)} (${date(state.until)})`;
  else if (state.name !== "vote" || String(b.type) === MAJOR_TYPE) time = countdownLabel(state.until, now);
  return [state.name, time].filter(Boolean).join(" ");
}

// A battle's legs (its rounds, including any bit period) in the order they open.
function legsOf(b) {
  return (b.period_data || [])
    .filter(p => p.start != null && p.end != null)
    .sort((a, b) => a.start - b.start);
}

// One leg's time: upcoming (countdown and start), open (time left), or completed (when it started).
function legState(leg, now = Date.now() / 1000) {
  if (now < leg.start) return "upcoming";
  return now < leg.end ? "current" : "past";
}

function legLabel(leg, keepMidnight, now = Date.now() / 1000) {
  const date = seconds => dateLabel(seconds, now, keepMidnight);
  const state = legState(leg, now);
  if (state === "upcoming") return `upcoming ${countdownLabel(leg.start, now)} (${date(leg.start)})`;
  if (state === "current") return `${leg.type || "entry"} ${countdownLabel(leg.end, now)}`;
  return `completed ${date(leg.start)}`;
}

// API responses are kept in localStorage so reloads don't keep asking BotB for the same thing.
// (Images need no help: BotB lets the browser keep them for a week.)
const CACHE_PREFIX = "battol:";
const CACHE_MS = 5 * 60 * 1000;
const COMPLETED_CACHE_MS = 7 * 24 * 60 * 60 * 1000; // finished battles rarely change

function readCache(url) {
  try {
    return JSON.parse(localStorage.getItem(CACHE_PREFIX + url));
  } catch {
    return null; // storage blocked, or a damaged entry
  }
}

function writeCache(url, entry) {
  try {
    localStorage.setItem(CACHE_PREFIX + url, JSON.stringify(entry));
  } catch {
    // storage blocked or full: carry on without caching
  }
}

// The response for url as { at, data }, from the cache while it's young enough. Only responses
// that pass `valid` are stored. `maxAge` gets the cached entry, so its lifetime can depend on it.
async function cachedJSON(url, { valid, maxAge = () => CACHE_MS, fresh = false }) {
  const hit = fresh ? null : readCache(url);
  if (hit && Date.now() - hit.at < maxAge(hit)) return hit;
  const res = await fetch(url);
  const entry = { at: Date.now(), data: await res.json() };
  if (res.ok && valid(entry.data)) writeCache(url, entry);
  return entry;
}

// A battle that was already over when it was fetched can be kept much longer.
const battleMaxAge = ({ at, data }) =>
  battleState(data, at / 1000)?.name === "completed" ? COMPLETED_CACHE_MS : CACHE_MS;

// Works out each format's files from the repo's file list. A folder in templates/ is named for
// one format, or for several separated by spaces. A format gets the files of its shared folders,
// then those of its own folder on top. Returns a Map of format -> { files, clash }, where files
// maps each path in the zip to a path in the repo, and clash is a path two shared folders both have.
function templatesFromTree(tree) {
  const found = [];
  for (const { path, type } of tree) {
    const parts = path.split("/");
    if (type !== "blob" || parts[0] !== "templates" || parts.length < 3) continue;
    // GitHub Pages doesn't serve names starting with "." or "_"
    if (parts.some(p => p.startsWith(".") || p.startsWith("_"))) continue;
    const names = parts[1].split(" ").filter(Boolean);
    found.push({ path, names, zipPath: parts.slice(2).join("/") });
  }
  found.sort((a, b) => (a.names.length === 1) - (b.names.length === 1)); // own folders last

  const formats = new Map();
  for (const { path, names, zipPath } of found) {
    for (const name of names) {
      if (!formats.has(name)) formats.set(name, { files: new Map(), clash: null });
      const format = formats.get(name);
      if (names.length > 1 && format.files.has(zipPath)) format.clash = zipPath;
      format.files.set(zipPath, path);
    }
  }
  return formats;
}

// The files in a folder and its subfolders, read from the dev server's folder listing pages
// (browser-sync --directory). A folder with an index.html shows that page instead of a listing.
async function localTree(dir) {
  const url = `${templateURL(dir)}/`;
  const res = await fetch(url, { cache: "no-store", headers: { Accept: "text/html" } });
  const page = new DOMParser().parseFromString(await res.text(), "text/html");
  const links = [...page.querySelectorAll("a.icon")];
  if (!res.ok || !links.some(a => a.title === "..")) {
    throw new Error(`No folder listing for "${dir}". Run the site with .\\dev.`);
  }
  const found = await Promise.all(links.filter(a => a.title !== "..").map(a => {
    const path = `${dir}/${a.title}`;
    return a.classList.contains("icon-directory") ? localTree(path) : [{ path, type: "blob" }];
  }));
  return found.flat();
}

// The file list from GitHub is cached for a few minutes, since it allows 60 requests an hour.
// If it can't be fetched, an older copy is used.
async function gitHubTree() {
  const valid = d => Array.isArray(d?.tree) && !d.truncated;
  const entry = await cachedJSON(TEMPLATE_TREE_URL, { valid, maxAge: () => TEMPLATE_CACHE_MS })
    .catch(() => null);
  const data = valid(entry?.data) ? entry.data : readCache(TEMPLATE_TREE_URL)?.data;
  if (!data) throw new Error("Couldn't get the template list from GitHub. Try again later.");
  return data.tree;
}

let templateRequest = null; // shared by callers that ask while one is running
function loadTemplates() {
  templateRequest ??= (LOCAL_DEV ? localTree("templates") : gitHubTree())
    .then(templatesFromTree)
    .finally(() => { templateRequest = null; });
  return templateRequest;
}

// One battle from the load API (or the mock). Resolves to null when there's no such battle.
async function fetchBattle(id) {
  if (MOCK && MOCK_HANG) return new Promise(() => {});
  const data = MOCK
    ? withWarmupPeriod(MOCK_BATTLES.find(b => b.id === String(id)), Date.now())
    : await cachedJSON(API_BATTLE(id), { valid: d => !!(d && d.id), maxAge: battleMaxAge })
      .then(({ at, data }) => withWarmupPeriod(data, at));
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

// Entries per format that the battle data already gives: a round with one format has its own count.
function knownCountsOf(data) {
  const counts = {};
  const formats = data.format_tokens || [];
  if (formats.length === 1 && data.entry_count != null) counts[formats[0]] = Number(data.entry_count) || 0;
  for (const p of data.period_data || []) {
    if ((p.formats || []).length === 1 && p.entry_count != null) counts[p.formats[0]] = Number(p.entry_count) || 0;
  }
  return counts;
}

function selectBattle(data) {
  const entry = bitpackEntry(data);
  battle = {
    id: data.id,
    title: data.title,
    type: String(data.type),
    format: (data.format_tokens || [])[0] || "",
    formats: data.format_tokens || [],
    legCount: legsOf(data).length,
    bitpack: entry && entry.bitpack ? entry.bitpack : null,
    bitpackStart: entry ? entry.start : null, // Unix seconds, timezone-proof
    bitpackDone: entry ? !!entry.done : false,
    bitpackPending: !!data.bitpackPending, // upcoming: the bitpack isn't published until the start
    completed: battleState(data)?.name === "completed",
    past: ["vote", "completed"].includes(battleState(data)?.name), // no zip or bitpack card: just a bitpack link
    knownCounts: knownCountsOf(data), // entries per format, where the API already says
    subtype: subtypeOf(data),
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
  clearLegs();
  $("step2").hidden = true;
  $("step3").hidden = true;
  $("stepResults").hidden = true;
  $("resultsList").replaceChildren();
  $("awardsBox").hidden = true;
  $("awardsList").replaceChildren();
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

const ENTER_STAGGER_MS = 60; // between one battle button starting to appear and the next

// Stands in for battle buttons while the list loads: dashed, with a question block where the art goes.
function makePlaceholder(text = "Supplicating server...") {
  const el = document.createElement("div");
  el.className = "slot battle-btn placeholder battle-enter";
  el.style.animationDelay = `${ENTER_STAGGER_MS}ms`; // just after the paste slot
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
// `fresh` skips the cache.
let listLoadedAt = 0; // when the list on screen was fetched; 0 while there's none
let listLoading = false;

// Called whenever the list comes into view: loads it if it's missing or has gone stale.
function showList() {
  if (!listLoading && Date.now() - listLoadedAt >= CACHE_MS) loadBattleList();
}

async function loadBattleList({ fresh = false } = {}) {
  const list = $("battleList");
  listLoading = true;
  listLoadedAt = 0;
  $("refreshBtn").disabled = true;
  list.className = "battle-list";
  list.replaceChildren(makePlaceholder());
  try {
    const { at, data: battles } = MOCK
      ? { at: Date.now(), data: await mockDelay(MOCK_BATTLES) }
      : await cachedJSON(APICurrentBattlesURL, { valid: Array.isArray, fresh });
    // Upcoming battles first (the soonest at the top), then the open ones, then those in voting;
    // within each group, the earliest start first.
    const nowSec = at / 1000;
    const rank = b => {
      const name = battleState(b, nowSec)?.name;
      return name === "upcoming" ? 0 : name === "vote" ? 2 : 1;
    };
    const listed = battles
      .map(b => withWarmupPeriod(b, at))
      .filter(b => SUPPORTED_TYPES.includes(String(b.type)))
      .sort((a, b) => rank(a) - rank(b) || startOf(a) - startOf(b));
    listLoadedAt = at;
    list.className = "battle-list";
    list.textContent = "";
    if (listed.length === 0) {
      list.className = "battle-list muted";
      list.textContent = "No current or upcoming battles.";
      return;
    }
    for (const [i, b] of listed.entries()) {
      const btn = makeBattleButton(b, () => openBattle(b, btn.getBoundingClientRect()));
      btn.classList.add("battle-enter");
      btn.style.animationDelay = `${(i + 1) * ENTER_STAGGER_MS}ms`; // after the paste button; boom, boom, boom…
      list.appendChild(btn);
    }
  } catch (e) {
    list.className = "error";
    list.textContent = "Couldn't load the battle list: " + e.message;
  } finally {
    listLoading = false;
    $("refreshBtn").disabled = false;
  }
}
// One builder for every battle button: list entries (buttons) and the selected header (a block with links).
const formatLyceumURL = slug => `https://battleofthebits.com/lyceum/View/${encodeURIComponent(slug)}+%28format%29`;
const profileURL = name => `https://battleofthebits.com/barracks/Profile/${encodeURIComponent(name)}/`;

// Keeps a button's details on one line: formats that don't fit are folded into "(+x)".
// If even that is too wide (a narrow screen), the line wraps so the other details stay visible.
// In the selected header (.expanded) nothing is folded away: a format list that doesn't fit on
// the first line starts on its own line instead.
function fitFormats(line) {
  if (line.classList.contains("expanded")) return stackFormats(line);
  const items = line.querySelectorAll(".fmt");
  const more = line.querySelector(".fmt-more");
  if (!more || !line.clientWidth) return; // no formats, or not on screen
  const overflows = () => line.scrollWidth > line.clientWidth;
  const show = count => {
    items.forEach((item, i) => { item.hidden = i >= count; });
    more.textContent = `(+${items.length - count})`;
    more.hidden = count === items.length;
  };
  line.classList.remove("wraps");
  show(items.length);
  if (!overflows()) return;
  // Each check makes the browser lay the page out again, so search by halves: about 7 checks for
  // 100 formats, where dropping one at a time took about 100.
  let fits = 0;
  let low = 1;
  let high = items.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    show(middle);
    if (overflows()) high = middle - 1;
    else {
      fits = middle;
      low = middle + 1;
    }
  }
  show(fits);
  if (overflows()) line.classList.add("wraps");
}

function stackFormats(line) {
  if (!line.clientWidth) return; // not on screen
  line.classList.remove("stacked");
  line.classList.add("measuring"); // everything on one line, to see whether it fits
  const tooWide = line.scrollWidth > line.clientWidth;
  line.classList.remove("measuring");
  line.classList.toggle("stacked", tooWide);
}

// Refits when a line's width changes, including when it first appears.
const fittedWidths = new WeakMap();
const formatFitter = new ResizeObserver(entries => {
  for (const { target } of entries) {
    if (fittedWidths.get(target) === target.clientWidth) continue; // only the height changed
    fittedWidths.set(target, target.clientWidth);
    fitFormats(target);
  }
});

// The label as HTML, with its leading period word wrapped so each period can be styled.
// A bit period is open for submissions too, so it's styled like entry.
function whenHTML(label) {
  const [name, ...rest] = label.split(" ");
  const style = name === "bit" ? "entry" : name;
  // A finished one leads with its date: "2025-12-01 ✓ completed"
  if (name === "completed") return [...rest.map(escapeHtml), `<span class="state state-completed">completed</span>`].join(" ");
  return [`<span class="state state-${escapeHtml(style)}">${escapeHtml(name)}</span>`, ...rest.map(escapeHtml)].join(" ");
}

// Keeps the times current, checking every second so each change shows as it happens. A label can
// change width, so its line is refitted.
const labelSources = new WeakMap(); // .when element -> function returning its current label
function updateTimes() {
  for (const el of document.querySelectorAll(".when")) {
    const label = labelSources.get(el)();
    if (el.textContent === label) continue;
    el.innerHTML = whenHTML(label);
    fitFormats(el.closest(".details"));
  }
  // The single-leg bitpack card unlocks when its battle starts.
  if (battle && battle.legCount <= 1 && battle.bitpack) {
    const card = $("bitpackCard");
    const released = isReleased(battle.bitpackStart, battle.bitpackDone);
    if (released !== card.hasAttribute("href")) setBitpackLink(card, $("bitpackTitle"), battle, released, "battle");
  }
}
setInterval(updateTimes, 1000);
// Background tabs run timers slowly, so catch up as soon as the page is looked at again.
document.addEventListener("visibilitychange", () => { if (!document.hidden) updateTimes(); });

// Format names with their icons. With links they go to the Lyceum, spaced so the list can wrap.
function formatListHTML(formats, links) {
  return formats.map(format => {
    const inner = `${formatIconHTML(format)}${escapeHtml(format)}`;
    return links
      ? `<a class="fmt" href="${formatLyceumURL(format)}" target="_blank" rel="noopener">${inner}</a>`
      : `<span class="fmt">${inner}</span>`;
  }).join(links ? " " : "");
}

// A download card like the ones for single-leg battles: a box holding the download link, and
// room under it for a note. The note is outside the link so opening it never starts a download.
function makeCard(icon, label) {
  const box = document.createElement("div");
  box.className = "zip-box";
  const card = document.createElement("a");
  card.className = "zip-card";
  card.setAttribute("aria-label", label);
  card.innerHTML =
    `<div class="zip-banner"></div><div class="zip-body">` +
    `<svg class="zip-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="icons.svg#${icon}"/></svg>` +
    `<ul class="zip-files"></ul></div>`;
  const note = document.createElement("div");
  note.className = "zip-note";
  box.append(card, note);
  return { box, card, note, banner: card.querySelector(".zip-banner"), list: card.querySelector(".zip-files") };
}

// Blob URLs of the leg zips on screen, released when the legs are cleared.
let legZipURLs = [];
function clearLegs() {
  legZipURLs.forEach(url => URL.revokeObjectURL(url));
  legZipURLs = [];
  $("legs").replaceChildren();
}

// One leg's zip and bitpack cards. `b` is the battle narrowed to that leg. The zip is only built
// when asked for, so a long calendar doesn't build every day's up front.
function makeLegDownloads(leg, b) {
  const body = document.createElement("div");
  body.className = "leg-body";
  const past = legState(leg) === "past"; // a round that has closed keeps only its bitpack link, in its header
  const zip = makeCard("zip", "Download project zip");
  if (!past) {
    zip.banner.textContent = `${folderName(b)}.zip`;
    showZipContents(zip.list, zip.note, b.formats);
    body.append(zip.box);
  }

  if (past && b.completed) body.append(makeResultsList(b.formats, b.knownCounts, true)); // showResults fills in the medals

  let refresh = () => {};
  if (past) {
    // nothing more: see bitpackLinkHTML
  } else if (b.bitpack || b.type === MAJOR_TYPE) {
    const pack = makeCard("file", "Download bitpack");
    const name = document.createElement("li");
    pack.list.append(name);
    if (b.bitpack) {
      name.textContent = b.bitpack;
      refresh = () => setBitpackLink(pack.card, pack.banner, b, isReleased(leg.start, leg.done), "round");
      refresh();
    } else {
      setPromptLink(pack.card, pack.banner, name, b);
    }
    body.append(pack.box);
  } else {
    const note = document.createElement("p");
    note.className = "muted";
    note.textContent = "No bitpack listed for this round.";
    body.append(note);
  }

  let started = false;
  const prepare = async () => {
    if (started || past) return;
    started = true;
    try {
      const blob = await buildZip(b);
      if (!body.isConnected) return; // the battle was closed or changed meanwhile
      const url = URL.createObjectURL(blob);
      legZipURLs.push(url);
      zip.card.href = url;
      zip.card.download = `${folderName(b)}.zip`;
    } catch (e) {
      started = false; // reopening the round tries again
      const error = document.createElement("p");
      error.className = "error";
      error.textContent = e.message;
      body.append(error);
    }
  };
  return { body, prepare, refresh };
}

// A collapsible section per leg: its name tagged with its formats, then its time; inside, its
// downloads. Formats that don't fit beside the name drop to their own line, as in the header.
// A leg that's open for entries starts expanded. One that has closed while the battle still runs has
// nothing inside until there are results, so it's a plain row.
function makeLeg(leg, number, keepMidnight) {
  const el = document.createElement("li");
  el.className = `leg leg-${legState(leg)}`;
  const label = leg.name || `Round ${number}`; // the API sends false or "" for unnamed rounds
  const formatList = leg.formats || [];
  const entries = Number(leg.entry_count) || 0;
  const title = document.createElement("div");
  title.className = "leg-title details expanded";
  const formats = formatListHTML(formatList, true);
  title.innerHTML =
    `<span class="leg-name">${escapeHtml(label)}</span>` +
    (formats ? `<span class="fmt-sep"> </span><span class="formats">${formats}</span>` : "") +
    (entries ? `<span class="leg-count">${entriesLabel(entries, legState(leg) === "current")}</span>` : "");
  const line = document.createElement("small");
  line.className = "details";
  line.innerHTML = `<span class="nowrap when">${whenHTML(legLabel(leg, keepMidnight))}</span>`;

  const downloads = makeLegDownloads(leg, {
    ...battle,
    leg: label,
    format: formatList[0] || "",
    formats: formatList,
    bitpack: leg.bitpack || null,
  });
  labelSources.set(line.firstChild, () => {
    el.className = `leg leg-${legState(leg)}`;
    downloads.refresh(); // the bitpack unlocks when the leg starts
    return legLabel(leg, keepMidnight);
  });

  const closed = legState(leg) === "past" && !battle.completed;
  const summary = document.createElement(closed ? "div" : "summary");
  summary.append(title, line);
  if (legState(leg) === "past" && leg.bitpack) {
    summary.insertAdjacentHTML("beforeend", bitpackLinkHTML(battle.id, leg.bitpack, "leg-bitpack"));
  }
  if (closed) {
    summary.className = "leg-closed";
    el.append(summary);
  } else {
    const section = document.createElement("details");
    section.append(summary, downloads.body);
    section.addEventListener("toggle", () => { if (section.open) downloads.prepare(); });
    section.open = legState(leg) === "current";
    el.append(section);
  }
  formatFitter.observe(title);
  return el;
}

// Battles with a single leg say everything in their header, so they get no list.
// `battle` must already be the selected one: the leg downloads are built from it.
function renderLegs(b) {
  clearLegs();
  const legs = legsOf(b);
  if (legs.length < 2) return;
  $("legs").append(...legs.map((leg, i) => makeLeg(leg, i + 1, String(b.type) === XHB_TYPE)));
  // A zip needs its section on the page before it can be attached.
  $("legs").querySelectorAll("details[open]").forEach(s => s.dispatchEvent(new Event("toggle")));
}

// "Bitpack: <icon> filename" with the filename linked, for battles and rounds that are over.
function bitpackLinkHTML(id, filename, className) {
  return `<div class="${className}">Bitpack: <svg class="inline-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="icons.svg#file"/></svg> ` +
    `<a href="${escapeHtml(BITPACK_URL(id, filename))}" target="_blank" rel="noopener">${escapeHtml(filename)}</a></div>`;
}

function makeBattleButton(b, onClick, { links = false } = {}) {
  const btn = document.createElement(onClick ? "button" : "div");
  if (onClick) btn.type = "button";
  btn.classList.add("slot", "battle-btn");
  const thumb = document.createElement("img");
  thumb.className = "thumb";
  thumb.alt = "";
  thumb.loading = "lazy";
  thumb.decoding = "async"; // big cover art mustn't stall the fly-in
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
  // One line: subtype · host · period and time · formats.
  const small = document.createElement("small");
  small.className = links ? "details expanded" : "details"; // the selected header shows every format
  const subtype = subtypeOf(b);
  const host = escapeHtml(b.hosts_names || "");
  const formatsHTML = formatListHTML(b.format_tokens || [], links);
  // The list view folds what doesn't fit into this counter.
  const moreHTML = links ? "" : `<span class="fmt-more" hidden></span>`;
  const hostHTML = links && b.hosts_names
    ? `<a href="${profileURL(b.hosts_names)}" target="_blank" rel="noopener">${host}</a>`
    : host;
  const when = whenLabel(b);
  const entries = entryCountOf(b);
  // Fixed-size details first; the formats come last.
  small.innerHTML =
    `<span class="nowrap">${subtypeIconHTML(subtype)}${subtype}</span>` +
    (host ? ` · ${hostHTML}` : "") +
    (when ? ` · <span class="nowrap when">${whenHTML(when)}</span>` : "") +
    (entries ? ` · <span class="nowrap">${entriesLabel(entries, ["entry", "bit"].includes(battleState(b)?.name))}</span>` : "") +
    (formatsHTML ? `<span class="fmt-sep"> · </span><span class="formats">${formatsHTML}${moreHTML}</span>` : "");
  const whenEl = small.querySelector(".when");
  if (whenEl) labelSources.set(whenEl, () => whenLabel(b));
  meta.append(title, small);
  // A battle that's over has no download card, just a link to its bitpack. (Rounds have their own.)
  const pack = bitpackEntry(b);
  if (links && pack && pack.bitpack && legsOf(b).length < 2 && ["vote", "completed"].includes(battleState(b)?.name)) {
    meta.insertAdjacentHTML("beforeend", bitpackLinkHTML(b.id, pack.bitpack, "bitpack-line"));
  }
  formatFitter.observe(small);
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
  renderLegs(data);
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
  showList();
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
$("refreshBtn").addEventListener("click", () => loadBattleList({ fresh: true }));
const deepLinkId = getURLBattleId();
if (deepLinkId) showLoadingHeader(deepLinkId);
applyURLState(); // loads the list too, unless a battle link goes straight to a battle

// Fills in a zip card once the template list is in. `current` says whether the card still wants it.
async function showZipContents(list, note, formats, current = () => true) {
  let templates;
  try {
    templates = await loadTemplates();
  } catch {
    return; // building the zip reports the problem
  }
  if (!current()) return;
  list.replaceChildren(...zipFileItems(formats, templates));
  note.replaceChildren(...zipMissingNote(formats, templates));
  moreItems.set(list, makeMoreItem(list));
  delete list.dataset.expanded;
  fitFiles(list);
  fileFitter.observe(list);
}

// A very long file list is cut to MAX_FILE_LINES, ending in a "+X more" button that shows the
// rest. Lists only slightly over are left whole.
const MAX_FILE_LINES = 10;
const SPARE_FILE_LINES = 2;
const moreItems = new WeakMap(); // file list -> the list item holding its button

function makeMoreItem(list) {
  const item = document.createElement("li");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "zip-more";
  button.addEventListener("click", e => {
    e.preventDefault(); // it sits inside the card's link: don't download
    list.dataset.expanded = "";
    fitFiles(list);
  });
  item.append(button);
  return item;
}

function fitFiles(list) {
  const more = moreItems.get(list);
  if (!more || !list.clientWidth) return; // not filled in, or not on screen
  const items = [...list.children].filter(item => item !== more);
  const lineHeight = parseFloat(getComputedStyle(list).lineHeight);
  const tallerThan = lines => list.offsetHeight > (lines + .5) * lineHeight;
  const show = count => {
    items.forEach((item, i) => { item.hidden = i >= count; });
    if (count === items.length) return more.remove();
    more.firstChild.textContent = `+${items.length - count} more`;
    list.append(more);
  };
  show(items.length);
  if ("expanded" in list.dataset || !tallerThan(MAX_FILE_LINES + SPARE_FILE_LINES)) return;
  // Search by halves for the most files that fit.
  let low = 1;
  let high = items.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    show(middle);
    if (tallerThan(MAX_FILE_LINES)) high = middle - 1;
    else low = middle;
  }
  show(low);
}

// Refits when a list's width changes, including when it first appears.
const fittedListWidths = new WeakMap();
const fileFitter = new ResizeObserver(entries => {
  for (const { target } of entries) {
    if (fittedListWidths.get(target) === target.clientWidth) continue; // only the height changed
    fittedListWidths.set(target, target.clientWidth);
    fitFiles(target);
  }
});

// The files listed on a zip card. Several formats each have their own folder.
function zipFileItems(formats, templates) {
  const multi = formats.length > 1;
  const files = formats.flatMap(f => [...(templates.get(f)?.files.keys() || [])].map(p => (multi ? `${f}/` : "") + p));
  const names = [...files, "README.txt"];
  return names.map(name => {
    const li = document.createElement("li");
    li.textContent = name;
    return li;
  });
}

// The note that follows the files when formats have no template. Several are summed up in a
// collapsed section that lists them all. Empty when every format has one.
function zipMissingNote(formats, templates) {
  const missing = formats.filter(f => !templates.has(f));
  if (!missing.length) return [];
  const others = missing.length - 1;
  if (!others) {
    const note = document.createElement("div");
    note.textContent = `(no template defined for ${missing[0]})`;
    return [note];
  }
  const section = document.createElement("details");
  const summary = document.createElement("summary");
  summary.textContent = `(no template defined for ${missing[0]} and ${others} ${others === 1 ? "other" : "others"})`;
  const all = document.createElement("div");
  all.textContent = missing.join(", ");
  section.append(summary, all);
  return [section];
}

// A major may give its prompt in the battle description, which the API doesn't include,
// so without a bitpack, point to the page that has it.
const promptURL = b => `${b.url}/InfoRules`;

// Turns a bitpack card into that link, or back.
function setCardKind(card, icon, label) {
  card.setAttribute("aria-label", label);
  card.querySelector("use").setAttribute("href", `icons.svg#${icon}`);
}

function setPromptLink(card, banner, item, b) {
  setCardKind(card, "external", "Open battle page");
  banner.textContent = "Battle page";
  item.textContent = "Check the battle page for the prompt or rules.";
  card.href = promptURL(b);
  card.target = "_blank";
  card.rel = "noopener";
}

// A bitpack is released once its period has started (or is marked done).
const isReleased = (start, done) => !!done || (start != null && Date.now() / 1000 >= start);

// The link goes to BotB's download page, so the user's own login does the fetch.
// Unreleased: no href, and the card is faded and inert (see .zip-card:not([href])).
function setBitpackLink(card, banner, b, available, opens) {
  banner.textContent = available ? "Download bitpack" : `Download bitpack · Available once the ${opens} starts.`;
  if (available) {
    card.href = BITPACK_URL(b.id, b.bitpack);
    card.target = "_blank";
    card.rel = "noopener";
  } else {
    card.removeAttribute("href");
  }
}

function render(b) {
  const warnings = [];
  if (!SUPPORTED_TYPES.includes(b.type)) warnings.push("This battle type isn't supported.");
  battleCard.innerHTML = warnings.map(w => `<p class="error">${escapeHtml(w)}</p>`).join("");
  const multiLeg = b.legCount > 1; // downloads are listed with each round instead
  // The zip and the bitpack card are for preparing for a battle or taking part in one; once the
  // entries are closed, the bitpack is only a link in the header (see makeBattleButton).
  $("step2").hidden = multiLeg || b.past;
  $("step3").hidden = multiLeg || b.past;
  if (b.completed) showResults(b);
  if (multiLeg) return;
  if (!b.past) {
    $("zipName").textContent = `${folderName(b)}.zip`;
    $("zipFiles").replaceChildren();
    $("zipNote").replaceChildren();
    showZipContents($("zipFiles"), $("zipNote"), b.formats, () => battle === b);
    prepareZipLink(b);
  }

  const card = $("bitpackCard");
  const note = $("bitpackNote");
  const prompt = !b.bitpack && b.type === MAJOR_TYPE;
  $("bitpackBox").hidden = !b.bitpack && !prompt;
  note.textContent = b.bitpack || prompt ? ""
    : b.bitpackPending ? "The bitpack will be available once the battle starts."
    : "No bitpack listed for this battle.";
  if (prompt) setPromptLink(card, $("bitpackTitle"), $("bitpackName"), b);
  if (!b.bitpack) return;
  setCardKind(card, "file", "Download bitpack");
  $("bitpackName").textContent = b.bitpack;
  setBitpackLink(card, $("bitpackTitle"), b, isReleased(b.bitpackStart, b.bitpackDone), "battle");
}

// Results of a finished battle, shown in place of the project zip. The page renders at once from
// what the battle data already says (its formats and some counts), then the entries are fetched
// and tallied per format: how many, who took gold, silver and bronze, and the tin cans.
// A single-round battle lists its formats in a Results section; a battle in rounds shows each
// round's formats inside that round, with the special awards in a section of their own.
// BotB only lets guests list entries with the POST form of the API, 500 at a time.
const ENTRIES_URL = "https://battleofthebits.com/api/v1/entry/list";
const ENTRIES_PAGE = 500;
const MEDALS = { g: "🥇", s: "🥈", b: "🥉" };
const RESULTS_KEY = id => `${CACHE_PREFIX}results5:${id}`;

async function fetchEntries(id) {
  const all = [];
  for (let page = 0; ; page++) {
    const body = new URLSearchParams({
      "conditions[0][property]": "battle_id",
      "conditions[0][operator]": "=",
      "conditions[0][operand]": String(id),
      sort: "id",
    });
    const res = await fetch(`${ENTRIES_URL}/${page}/${ENTRIES_PAGE}`, { method: "POST", body });
    const data = await res.json().catch(() => null);
    if (!res.ok || !Array.isArray(data)) throw new Error("BotB wouldn't list the entries.");
    all.push(...data);
    if (data.length < ENTRIES_PAGE) return all;
  }
}

// Each entry's trophies come as icon markup. Medals for a format are named for it
// (trophy_nsf_g; XHBs use trophy_ohc_g and the like), special awards are numbered (trophy_2_3_s,
// titled "<battle> Silver <award>"), and tin cans say how many they are. A shadow can is the
// 8th place, just short of the tin cans; it has no icon, so it's worked out from the order.
function summarizeEntries(entries) {
  const formats = {};
  const awards = {};
  const blank = () => ({ g: [], s: [], b: [] });
  for (const e of entries.slice().sort((x, y) => (Number(x.rank) || 1e9) - (Number(y.rank) || 1e9))) {
    const format = e.format_token || "";
    const f = formats[format] || (formats[format] = { count: 0, cans: 0, canned: [], ...blank() });
    f.count++;
    const names = (e.authors || []).map(a => ({ name: a.name, url: a.profile_url || profileURL(a.name) }));
    const who = {
      title: e.title || "(untitled)",
      by: names.length ? names : (e.authors_display ? [{ name: e.authors_display, url: "" }] : []),
      url: e.profile_url || (e.id ? `https://battleofthebits.com/arena/Entry/${e.id}/` : ""), // the entry page, not its file
    };
    if (f.count === 8) f.shadow = who; // entries come best first, so the 8th in a format is its shadow can
    const html = e.trophy_display || "";
    for (const m of html.matchAll(/icons-trophiez-trophy_([\w-]+)_([gsb])\s[^>]*?title="([^"]*)"/g)) {
      const [, key, medal, title] = m;
      if (/^\d+_\d+$/.test(key)) {
        const name = (title.match(/\b(?:Gold|Silver|Bronze)\s+(.+)$/) || [])[1] || "Award";
        (awards[name] || (awards[name] = blank()))[medal].push(who);
      } else {
        f[medal].push(who);
      }
    }
    let cans = 0;
    for (const m of html.matchAll(/icons-tincan[^>]*?title="(\d+) tincans?"/g)) cans += Number(m[1]);
    if (cans) {
      f.cans += cans;
      f.canned.push({ ...who, cans }); // a can can come from the format, a voting category or the overall ranking
    }
  }
  return { formats, awards };
}

// Made-up entries for ?mock, shaped like the API's.
function mockEntries(b) {
  const trophy = (key, medal, title) =>
    `<div class="botb-icon icons-trophiez-trophy_${key}_${medal} " title="${title}"></div>`;
  const people = ["puke7", "Lasertooth", "kleeder"];
  return b.formats.flatMap((format, i) => Array.from({ length: 3 + i * 2 }, (_, n) => ({
    format_token: format,
    rank: String(n + 1 + i * 10),
    title: `Mock ${format} entry ${n + 1}`,
    authors: [{ name: people[n % 3] }],
    authors_display: people[n % 3],
    id: String(90000 + i * 10 + n),
    profile_url: `https://battleofthebits.com/arena/Entry/mock/${90000 + i * 10 + n}/`,
    trophy_display: n < 3 ? trophy(format, "gsb"[n], `${b.title} ${["Gold", "Silver", "Bronze"][n]} ${format}`)
      : n === 3 ? `<div class="botb-icon icons-tincan " title="${n - 2} tincans"></div>` : "",
  })));
}

async function loadResults(b) {
  const cached = readCache(RESULTS_KEY(b.id));
  if (cached && Date.now() - cached.at < COMPLETED_CACHE_MS) return cached.data;
  const entries = MOCK ? await mockDelay(mockEntries(b)) : await fetchEntries(b.id);
  const summary = summarizeEntries(entries);
  if (!MOCK) writeCache(RESULTS_KEY(b.id), { at: Date.now(), data: summary });
  return summary;
}

// "12 entries", or "12 entries so far" while the entry period is still open
const entriesLabel = (n, open = false) => `${n} ${n === 1 ? "entry" : "entries"}${open ? " so far" : ""}`;

function medalsHTML(group) {
  const link = (url, text) => url
    ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener">${escapeHtml(text)}</a>` : escapeHtml(text);
  const line = (icon, w, title = "", cls = "") =>
    `<li><span${cls ? ` class="${cls}"` : ""}${title ? ` title="${title}"` : ""}>${icon}</span> ${link(w.url, w.title)}` +
    (w.by.length ? ` <span class="by">by ${w.by.map(a => link(a.url, a.name)).join(", ")}</span>` : "") +
    `</li>`;
  const medals = ["g", "s", "b"].flatMap(medal => group[medal].map(w => line(MEDALS[medal], w)));
  for (const w of group.canned || []) medals.push(line(w.cans > 1 ? `🥫×${w.cans}` : "🥫", w, w.cans > 1 ? `${w.cans} tin cans` : "tin can"));
  if (group.shadow) medals.push(line("🥫", group.shadow, "shadow can: 8th place", "shadow-can"));
  return medals.join("");
}

// A row per format with what's known so far; fillRows completes them.
function resultRowsHTML(formats, knownCounts) {
  return formats.map(format => {
    const known = knownCounts[format];
    return `<li class="result" data-format="${escapeHtml(format)}"><div class="result-head">` +
      `${formatListHTML([format], true)}<span class="result-count">${known == null ? "" : entriesLabel(known)}</span>` +
      `</div><ul class="result-medals"></ul></li>`;
  }).join("");
}

// `bare` is for inside a round: no cards, and a round with a single format drops the format's own
// row heading, since the round's header already says it.
function makeResultsList(formats, knownCounts, bare = false) {
  const list = document.createElement("ul");
  list.className = `results loading${bare ? " bare" : ""}${bare && formats.length === 1 ? " single" : ""}`;
  list.innerHTML = resultRowsHTML(formats, knownCounts);
  return list;
}

function fillRows(list, summary) {
  list.classList.remove("loading");
  for (const row of list.querySelectorAll(".result[data-format]")) {
    const f = summary.formats[row.dataset.format] || { count: 0, cans: 0, canned: [], g: [], s: [], b: [] };
    const count = row.querySelector(".result-count");
    count.textContent = entriesLabel(f.count);
    row.querySelector(".result-medals").innerHTML = medalsHTML(f);
  }
}

function showResults(b) {
  const section = $("stepResults");
  const list = $("resultsList");
  const status = $("resultsStatus");
  const inRounds = b.legCount > 1; // the rows are in the rounds, made by makeLegDownloads
  section.hidden = inRounds;
  status.className = "muted";
  status.textContent = inRounds ? "" : "Loading results…";
  list.classList.toggle("loading", !inRounds);
  if (!inRounds) list.innerHTML = resultRowsHTML(b.formats, b.knownCounts);
  loadResults(b).then(summary => {
    if (battle !== b) return; // another battle was picked meanwhile
    status.textContent = "";
    if (!inRounds) {
      // a format the battle data didn't list still gets its row
      const missing = Object.keys(summary.formats).filter(f => !b.formats.includes(f));
      list.insertAdjacentHTML("beforeend", resultRowsHTML(missing, {}));
      fillRows(list, summary);
    }
    $("legs").querySelectorAll(".results").forEach(l => fillRows(l, summary));
    // the special awards go at the top, above the rounds
    const awards = Object.entries(summary.awards);
    if (awards.length) {
      $("awardsList").innerHTML = awards.map(([name, group]) =>
        `<li class="result"><div class="result-head">${escapeHtml(name)}</div>` +
        `<ul class="result-medals">${medalsHTML(group)}</ul></li>`).join("");
      $("awardsBox").hidden = false;
    }
  }).catch(e => {
    if (battle !== b) return;
    list.classList.remove("loading");
    $("legs").querySelectorAll(".results").forEach(l => l.classList.remove("loading"));
    section.hidden = false;
    status.className = "error";
    status.textContent = `Couldn't load the results: ${e.message} `;
    const link = document.createElement("a");
    link.href = b.url;
    link.target = "_blank";
    link.rel = "noopener";
    link.textContent = "See them on BotB.";
    status.append(link);
  });
}

// Builds the zip for a battle: a folder holding a README, plus the format's template files if any.
// A battle with several formats gets a subfolder for each, holding that format's files.
// A format without a template gets a note instead: in the README, or in its subfolder's own README.
const missingNote = f => `No project source files defined for format "${f}"`;

const templateURL = path => path.split("/").map(encodeURIComponent).join("/");

async function addTemplate(folder, format, { files, clash }) {
  if (clash) throw new Error(`Two shared template folders for "${format}" both have "${clash}".`);
  await Promise.all([...files].map(async ([zipPath, path]) => {
    const res = await fetch(templateURL(path));
    if (!res.ok) throw new Error(`Couldn't load "${path}" for format "${format}".`);
    folder.file(zipPath, await res.arrayBuffer());
  }));
}

async function buildZip(b) {
  const templates = await loadTemplates();
  const zip = new JSZip();
  const folder = zip.folder(folderName(b));
  const hostProfile = `https://battleofthebits.com/barracks/Profile/${encodeURIComponent(b.host)}/`;
  const title = b.leg ? `${b.title} - ${b.leg}` : b.title;
  const tag = `(${b.format})`;
  const lines = [b.url, title.endsWith(tag) || b.leg === b.format ? title : `${title} ${tag}`, `${b.host} ${hostProfile}`];
  if (b.bitpack) lines.push(`Bitpack: ${BITPACK_URL(b.id, b.bitpack)}`);
  else if (b.type === MAJOR_TYPE) lines.push(`Check the battle page (${promptURL(b)}) for the prompt or rules.`);
  if (b.formats.length > 1) {
    for (const f of b.formats) {
      const sub = folder.folder(f);
      if (templates.has(f)) await addTemplate(sub, f, templates.get(f));
      else sub.file("README.txt", missingNote(f) + "\n");
    }
  } else {
    for (const f of b.formats) {
      if (templates.has(f)) await addTemplate(folder, f, templates.get(f));
      else lines.push(missingNote(f));
    }
  }
  folder.file("README.txt", lines.join("\n") + "\n");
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
