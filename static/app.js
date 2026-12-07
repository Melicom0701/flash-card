// ===================== helpers =====================
const $ = (s) => document.querySelector(s);
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/** Render segments as <ruby> (with furigana) or plain text (without). */
function renderSegments(segments, withFurigana) {
  return (segments || [])
    .map((s) =>
      withFurigana && s.reading ? `<ruby>${esc(s.text)}<rt>${esc(s.reading)}</rt></ruby>` : esc(s.text)
    )
    .join("");
}

// ===================== pitch accent =====================
const SMALL_KANA = "ゃゅょぁぃぅぇぉゎャュョァィゥェォヮ";
/** Split kana into morae: small ゃゅょ etc. join the previous kana; っ ー ん count as their own mora. */
function splitMora(kana) {
  const out = [];
  for (const ch of kana) {
    if (SMALL_KANA.includes(ch) && out.length) out[out.length - 1] += ch;
    else out.push(ch);
  }
  return out;
}
function pitchType(n, len) {
  if (n === 0) return "Heiban 平板";
  if (n === 1) return "Atamadaka 頭高";
  if (n === len) return "Odaka 尾高";
  return "Nakadaka 中高";
}
/**
 * Draw the pitch of `reading` with downstep `n` (NHK notation):
 * high morae get an overline, rises/falls get a vertical stroke, plus a particle mora (が)
 * so heiban (particle stays high) and odaka (particle drops) look different.
 */
function pitchGraph(reading, n) {
  const m = splitMora(reading);
  const isHigh = (i) => (n === 1 ? i === 0 : i > 0 && (n === 0 || i < n));
  const cells = m.map((mora, i) => {
    const cls = ["m"];
    if (isHigh(i)) cls.push("h");
    if (isHigh(i) && i > 0 && !isHigh(i - 1)) cls.push("up");
    if (n > 0 && i === n - 1) cls.push("down");
    return `<span class="${cls.join(" ")}">${esc(mora)}</span>`;
  });
  cells.push(`<span class="m particle${n === 0 ? " h" : ""}">が</span>`);
  return `<span class="pitch-graph">${cells.join("")}</span>`;
}
function pitchHtml(c, compact = false) {
  const list = Array.isArray(c.pitch) ? c.pitch : c.pitch != null && c.pitch !== "" ? [c.pitch] : [];
  if (!c.reading || !list.length) return "";
  const n = Number(list[0]);
  const len = splitMora(c.reading).length;
  const nums = list.map((x) => `[${x}]`).join(" ");
  const est = c.pitch_estimated ? `<span class="pitch-est" title="Không có trong từ điển, ước lượng theo quy tắc trọng âm từ ghép">≈ ước lượng</span>` : "";
  if (compact) return `${pitchGraph(c.reading, n)} <span class="pitch-num">${nums}</span>`;
  return `<div class="pitch">${pitchGraph(c.reading, n)}
    <div class="pitch-meta"><span class="pitch-num">${nums}</span> ${pitchType(n, len)} ${est}</div></div>`;
}

// ===================== Hán Việt =====================
const KANJI_RE = /[㐀-䶿一-鿿豈-﫿々]/;
/** Pair each kanji with its Hán Việt syllable when the counts match, else show the whole string. */
function hanVietHtml(c) {
  if (!c.han_viet) return "";
  const kanji = [...c.word].filter((ch) => KANJI_RE.test(ch));
  const syll = c.han_viet.trim().split(/\s+/);
  const body =
    kanji.length && kanji.length === syll.length
      ? kanji.map((k, i) => `<span class="hv-pair"><span class="hv-k">${esc(k)}</span><span class="hv-s">${esc(syll[i])}</span></span>`).join("")
      : `<span class="hv-s">${esc(c.han_viet)}</span>`;
  return `<div class="hanviet" title="Âm Hán Việt">${body}</div>`;
}

// ===================== progress (stored in this browser) =====================
// cards.json holds only card content; review progress lives in localStorage:
//   { [cardId]: { box: 0..5, due: epochMs, hard: 0..5, lapses: n } }
const PROGRESS_KEY = "flashcard.progress";
const PROGRESS_FIELDS = ["box", "due", "hard", "lapses"];
let progress = {};
try { progress = JSON.parse(localStorage.getItem(PROGRESS_KEY)) || {}; } catch (e) { progress = {}; }

function saveProgress() {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
  } catch (e) {
    console.error("Không lưu được tiến độ vào trình duyệt:", e);
  }
}

/** Apply a review to card `c` (Leitner boxes; hard cards get shorter intervals). */
function review(c, remembered) {
  const intervals = [0, 1, 3, 7, 14, 30]; // days per box
  const hard = c.hard || 0;
  let days;
  if (remembered) {
    c.box = Math.min((c.box || 0) + 1, 5);
    c.hard = Math.max(0, hard - 1);
    days = intervals[c.box] / (1 + c.hard);
  } else {
    c.box = 0;
    c.hard = Math.min(5, hard + 1);
    c.lapses = (c.lapses || 0) + 1;
    days = 0;
  }
  c.due = Math.round(Date.now() + days * 86400000);
  progress[c.id] = Object.fromEntries(PROGRESS_FIELDS.map((k) => [k, c[k] || 0]));
  saveProgress();
  renderDecks();
}

// ===================== pronunciation (Web Speech API) =====================
const VOICE_KEY = "flashcard.voiceURI";
let jaVoices = [];
let jaVoice = null;

/** Rank Japanese voices: neural/premium voices sound much more natural than the default ones. */
function voiceScore(v) {
  const n = v.name;
  let s = 0;
  if (/Natural|Neural/i.test(n)) s += 100; // Edge: Microsoft Nanami/Keita Online (Natural)
  if (/Premium/i.test(n)) s += 90; // macOS downloadable premium voices
  if (/Enhanced|拡張/i.test(n)) s += 80; // macOS enhanced voices
  if (/Google/i.test(n)) s += 70; // Chrome: Google 日本語
  if (/Siri/i.test(n)) s += 60;
  if (/Kyoko|Otoya|O-?ren|Hattori|Nanami|Keita|Ayumi|Haruka/i.test(n)) s += 20;
  if (/Eddy|Flo|Grandma|Grandpa|Reed|Rocko|Sandy|Shelley/i.test(n)) s -= 50; // novelty voices
  return s;
}

// Online fallback: phones often have no Japanese voice, and the browser then reads Japanese with the
// default (e.g. Vietnamese) voice. Google Translate's TTS plays through <audio>, so it works everywhere.
const ONLINE_VOICE = "__google_online__";
const ONLINE_MAX = 190; // the endpoint rejects long text, so long sentences are split into chunks
let useOnline = false;
// iPhone/iPad always ship a Japanese voice (Kyoko), even when the voice list is empty or late to load,
// so there the device voice is the default and the online one is only used when picked explicitly.
const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const HAS_TTS = "speechSynthesis" in window;

function loadVoices() {
  jaVoices = "speechSynthesis" in window
    ? speechSynthesis
        .getVoices()
        .filter((v) => v.lang.replace("_", "-").toLowerCase().startsWith("ja"))
        .sort((a, b) => voiceScore(b) - voiceScore(a))
    : [];
  let saved = null;
  try { saved = localStorage.getItem(VOICE_KEY); } catch (e) {}
  jaVoice = saved === ONLINE_VOICE ? null : jaVoices.find((v) => v.voiceURI === saved) || jaVoices[0] || null;
  useOnline = saved === ONLINE_VOICE || (!jaVoice && !(IS_IOS && HAS_TTS));
  const sel = $("#voice");
  sel.innerHTML =
    jaVoices
      .map((v) => `<option value="${esc(v.voiceURI)}">${esc(v.name)}${v.localService ? "" : " · online"}</option>`)
      .join("") +
    (!jaVoices.length && IS_IOS && HAS_TTS ? `<option value="">Giọng của máy (日本語)</option>` : "") +
    `<option value="${ONLINE_VOICE}">Google 日本語 · online (cần mạng)</option>`;
  sel.value = useOnline ? ONLINE_VOICE : jaVoice ? jaVoice.voiceURI : "";
}

loadVoices();
// iOS Safari often returns an empty list at first and does not always fire voiceschanged
[250, 1000, 3000].forEach((ms) => setTimeout(() => { if (!jaVoices.length) loadVoices(); }, ms));
if ("speechSynthesis" in window) speechSynthesis.onvoiceschanged = loadVoices;
$("#voice").addEventListener("change", (e) => {
  useOnline = e.target.value === ONLINE_VOICE;
  jaVoice = useOnline ? null : jaVoices.find((v) => v.voiceURI === e.target.value) || null;
  if (!jaVoice && !(IS_IOS && HAS_TTS)) useOnline = true;
  try { localStorage.setItem(VOICE_KEY, e.target.value); } catch (err) {}
  speak("こんにちは。よろしくお願いします。"); // preview
});

// ---- button state ----
let speakingBtn = null;
function setBtnState(btn) {
  if (speakingBtn && speakingBtn !== btn) speakingBtn.classList.remove("playing");
  speakingBtn = btn || null;
  if (btn) btn.classList.add("playing");
}
function clearBtn(btn) {
  if (btn) btn.classList.remove("playing");
  if (speakingBtn === btn) speakingBtn = null;
}

let speakTimer = null;
// One shared <audio>: iOS Safari only lets an element play without a tap once a tap has started it,
// so reusing it keeps chunked sentences and auto-speak on card change working after the first tap.
const player = new Audio();
// The endpoint refuses requests with a foreign Referer. <audio> has no referrerPolicy of its own,
// so this relies on <meta name="referrer"> in index.html and the Referrer-Policy header in _headers.
player.preload = "auto";
let audioToken = 0;

/** Stop whatever is playing (speech synthesis or online audio). */
function stopSpeaking() {
  clearTimeout(speakTimer);
  audioToken++;
  player.onended = player.onerror = null;
  player.pause();
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  if (speakingBtn) clearBtn(speakingBtn);
}

/** Split long text at Japanese punctuation so every chunk fits the online TTS limit. */
function chunkText(text) {
  const parts = text.match(/[^。、！？!?]+[。、！？!?]*/g) || [text];
  const out = [];
  let cur = "";
  for (const p of parts) {
    if ((cur + p).length > ONLINE_MAX && cur) { out.push(cur); cur = ""; }
    cur += p;
    while (cur.length > ONLINE_MAX) { out.push(cur.slice(0, ONLINE_MAX)); cur = cur.slice(ONLINE_MAX); }
  }
  if (cur) out.push(cur);
  return out;
}

function speakOnline(text, rate, btn) {
  const token = audioToken;
  const chunks = chunkText(text);
  let i = 0;
  const playNext = () => {
    if (token !== audioToken) return;
    if (i >= chunks.length) { clearBtn(btn); return; }
    const a = player;
    a.src = "https://translate.google.com/translate_tts?ie=UTF-8&tl=ja&client=tw-ob&q=" + encodeURIComponent(chunks[i++]);
    // a new src resets playbackRate to defaultPlaybackRate, so set both
    a.defaultPlaybackRate = a.playbackRate = rate < 0.8 ? 0.75 : 1;
    a.onended = playNext;
    a.onerror = () => {
      clearBtn(btn);
      if (token !== audioToken) return;
      // The online voice is unreliable: switch to the device voice for good when there is one.
      if (HAS_TTS && (jaVoices.length || IS_IOS)) {
        useOnline = false;
        jaVoice = jaVoices[0] || null;
        try { localStorage.removeItem(VOICE_KEY); } catch (e) {}
        loadVoices();
        speak(text, rate, btn);
        return;
      }
      alert("Không phát được giọng online và máy này không có giọng tiếng Nhật. Hãy cài giọng tiếng Nhật trong phần cài đặt của máy.");
    };
    a.play().then(() => setBtnState(btn)).catch(() => clearBtn(btn));
  };
  playNext();
}

function speak(text, rate = 0.9, btn = null) {
  const wasBusy = "speechSynthesis" in window && (speechSynthesis.speaking || speechSynthesis.pending);
  stopSpeaking();
  if (useOnline || !HAS_TTS) return speakOnline(text, rate, btn);
  if (!jaVoices.length) loadVoices(); // the list may have arrived since page load
  const u = new SpeechSynthesisUtterance(text);
  u.lang = jaVoice ? jaVoice.lang : "ja-JP";
  u.rate = rate;
  if (jaVoice) u.voice = jaVoice;
  u.onstart = () => setBtnState(btn);
  u.onend = u.onerror = () => clearBtn(btn);
  speechSynthesis.resume(); // Chrome can get stuck "paused" after being idle
  // Chrome may drop an utterance queued right after cancel(); wait a tick if something was playing
  if (wasBusy) speakTimer = setTimeout(() => speechSynthesis.speak(u), 80);
  else speechSynthesis.speak(u);
}
// ---- copy word to clipboard ----
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch (e) {
    const ta = Object.assign(document.createElement("textarea"), { value: text });
    ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove();
  }
}
document.addEventListener(
  "click",
  async (e) => {
    const btn = e.target.closest("[data-copy]");
    if (!btn) return;
    e.stopPropagation();
    e.preventDefault();
    await copyText(btn.dataset.copy);
    const old = btn.innerHTML;
    btn.classList.add("copied");
    btn.innerHTML = btn.classList.contains("icon-btn") ? "✓" : "✓ Đã copy";
    clearTimeout(btn._t);
    btn._t = setTimeout(() => { btn.innerHTML = old; btn.classList.remove("copied"); }, 1200);
  },
  true
);

// Speak buttons: handled in the capture phase so the click never reaches the card (no flip)
document.addEventListener(
  "click",
  (e) => {
    const btn = e.target.closest("[data-speak]");
    if (!btn) return;
    e.stopPropagation();
    e.preventDefault();
    speak(btn.dataset.speak, btn.dataset.slow ? 0.6 : 0.9, btn);
  },
  true
);

// ===================== state =====================
let cards = [];
let session = { list: [], idx: -1, current: null, side: "jp", remembered: new Set(), hardSet: new Set(), busy: false };

async function loadCards() {
  try {
    const res = await fetch("cards.json", { cache: "no-cache" });
    if (!res.ok) throw new Error(res.status + " " + res.statusText);
    cards = (await res.json()).map((c) => ({ ...c, deck: c.deck || NO_DECK, ...(progress[c.id] || {}) }));
  } catch (e) {
    cards = [];
    showEmpty("❌ Không tải được <b>cards.json</b>: " + esc(e.message));
  }
  const names = deckNames();
  // "Tất cả bộ" is only offered when there are 2+ decks; otherwise fall back to the first deck
  const valid = names.includes(currentDeck) || (currentDeck === ALL_DECKS && names.length > 1);
  if (!valid) currentDeck = names[0] || ALL_DECKS;
  renderDecks();
  renderList();
}

// ===================== decks =====================
// Each card has a `deck` (e.g. "EMS"). The selected deck filters both the study session and the list.
const DECK_KEY = "flashcard.deck";
const ALL_DECKS = "*";
const NO_DECK = "Chưa phân bộ";
const MASTERED_BOX = 3; // remembered at least 3 times in a row → counted as "đã thuộc"
let currentDeck = ALL_DECKS;
try { currentDeck = localStorage.getItem(DECK_KEY) || ALL_DECKS; } catch (e) {}

/** Deck names in the order they first appear in cards.json. */
function deckNames() {
  return [...new Set(cards.map((c) => c.deck))];
}
function deckCards(deck = currentDeck) {
  return deck === ALL_DECKS ? cards : cards.filter((c) => c.deck === deck);
}
function deckLabel(deck = currentDeck) {
  return deck === ALL_DECKS ? "Tất cả bộ" : deck;
}
function deckStats(list) {
  const now = Date.now();
  return {
    total: list.length,
    due: list.filter((c) => (c.due || 0) <= now).length,
    hard: list.filter((c) => (c.hard || 0) > 0).length,
    mastered: list.filter((c) => (c.box || 0) >= MASTERED_BOX).length,
  };
}

function deckTileHtml(deck) {
  const st = deckStats(deckCards(deck));
  const pct = st.total ? Math.round((st.mastered / st.total) * 100) : 0;
  const active = deck === currentDeck;
  return `
    <button class="deck-tile${active ? " active" : ""}" data-deck="${esc(deck)}" role="radio" aria-checked="${active}">
      <span class="deck-name">${esc(deckLabel(deck))}</span>
      <span class="deck-total">${st.total} thẻ</span>
      <span class="deck-stats">
        <span class="${st.due ? "due" : ""}">${st.due} đến hạn</span>
        ${st.hard ? `<span class="ko">🔥 ${st.hard} khó</span>` : ""}
      </span>
      <span class="deck-bar" title="Đã thuộc ${st.mastered}/${st.total} (nhớ liên tiếp từ ${MASTERED_BOX} lần)"><span style="width:${pct}%"></span></span>
      <span class="deck-pct">Đã thuộc ${pct}%</span>
    </button>`;
}

function renderDecks() {
  const names = deckNames();
  const tiles = names.length > 1 ? [...names, ALL_DECKS] : names;
  $("#decks").innerHTML = tiles.length ? tiles.map(deckTileHtml).join("") : `<p class="muted">Chưa có bộ nào.</p>`;
  const n = deckCards().length;
  $("#count").textContent = n ? `(${n})` : "";
  $("#deck-current").textContent = names.length ? `Đang chọn: ${deckLabel()}` : "";
}

$("#decks").addEventListener("click", (e) => {
  const tile = e.target.closest("[data-deck]");
  if (!tile || tile.dataset.deck === currentDeck) return;
  currentDeck = tile.dataset.deck;
  try { localStorage.setItem(DECK_KEY, currentDeck); } catch (err) {}
  stopSpeaking();
  renderDecks();
  renderList();
  showEmpty(`Bộ <b>${esc(deckLabel())}</b>: ${deckCards().length} thẻ. Nhấn <b>Bắt đầu</b> để học.`);
});

// ===================== tabs =====================
document.querySelectorAll(".tab").forEach((t) =>
  t.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((x) => x.classList.toggle("active", x === t));
    document.querySelectorAll(".panel").forEach((p) => p.classList.toggle("active", p.id === "tab-" + t.dataset.tab));
  })
);

// ===================== study =====================
// Session = ordered list of entries {card, side, extra}; `idx` points at the visible one.
// ← / → move along the list, ↑ = remembered, ↓ = hard (card is re-inserted a few cards later).

/** Order cards randomly, but harder cards tend to come first. */
function weightedOrder(pool) {
  return pool
    .map((c) => ({ c, k: Math.random() / (1 + (c.hard || 0)) }))
    .sort((a, b) => a.k - b.k)
    .map((x) => x.c);
}
function pickSide() {
  const dir = $("#direction").value;
  return dir === "mix" ? (Math.random() < 0.5 ? "jp" : "vn") : dir;
}
function insertAt(pos, entry) {
  session.list.splice(Math.min(pos, session.list.length), 0, entry);
}

$("#start").addEventListener("click", () => startSession());

function startSession(scope = $("#scope").value) {
  $("#scope").value = scope;
  const now = Date.now();
  const source = deckCards();
  const pool =
    scope === "due" ? source.filter((c) => (c.due || 0) <= now)
    : scope === "hard" ? source.filter((c) => (c.hard || 0) > 0)
    : source.slice();
  if (!pool.length) {
    const where = `trong bộ <b>${esc(deckLabel())}</b>`;
    const msg = !source.length
      ? `Chưa có thẻ nào ${where}. Thêm từ vào <b>static/cards.json</b> bằng <code>add_cards.py --deck</code>.`
      : scope === "hard"
      ? `👍 Không có thẻ khó nào ${where}.`
      : `🎉 Không còn thẻ nào đến hạn ${where}. Chọn phạm vi <b>Tất cả thẻ</b> để ôn thêm.`;
    return showEmpty(msg);
  }
  const list = weightedOrder(pool).map((card) => ({ card, side: pickSide() }));
  // Hard cards get extra appearances later in the session (1 extra for hard 1–2, 2 extras for hard ≥3)
  pool.forEach((card) => {
    const extras = card.hard >= 3 ? 2 : card.hard > 0 ? 1 : 0;
    for (let i = 0; i < extras; i++) {
      const first = list.findIndex((e) => e.card === card);
      const pos = first + 4 + Math.floor(Math.random() * Math.max(1, list.length - first - 4));
      list.splice(Math.min(pos, list.length), 0, { card, side: pickSide(), extra: true });
    }
  });
  session = { list, idx: -1, remembered: new Set(), hardSet: new Set(), busy: false, total: pool.length };
  show(0);
}

function showEmpty(html) {
  $("#empty").innerHTML = html;
  $("#empty").classList.remove("hidden");
  $("#card").classList.add("hidden");
  $("#nav").classList.add("hidden");
  $("#progress").textContent = "";
  session.current = null;
}

function finish() {
  const hard = session.hardSet.size;
  showEmpty(
    `✅ Hoàn thành lượt học! Đã nhớ <b>${session.remembered.size}</b> thẻ` +
      (hard ? `, <b>${hard}</b> thẻ khó.<br><br><button class="primary" data-restart="hard">Ôn lại thẻ khó</button>` : ".")
  );
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-restart]");
  if (b) startSession(b.dataset.restart);
});

function show(i) {
  // Skip extra appearances of cards already remembered in this session
  while (i < session.list.length && session.list[i].extra && session.remembered.has(session.list[i].card.id)) {
    session.list.splice(i, 1);
  }
  if (i >= session.list.length) return finish();
  if (i < 0) return;
  session.idx = i;
  const { card, side } = session.list[i];
  session.current = card;
  session.side = side;
  renderCard(card, side);
  updateProgress();
}

function updateProgress() {
  const { idx, list, remembered, hardSet } = session;
  const pct = Math.round(((idx + 1) / list.length) * 100);
  $("#progress").innerHTML =
    `<div class="progress-text"><span><b>${esc(deckLabel())}</b> · Thẻ ${idx + 1}/${list.length}</span>` +
    `<span><span class="ok">↑ nhớ ${remembered.size}</span> · <span class="ko">↓ khó ${hardSet.size}</span></span></div>` +
    `<div class="progress-bar"><span style="width:${pct}%"></span></div>`;
  $("#btn-prev").disabled = idx <= 0;
}

function renderCard(c, side) {
  const card = $("#card");
  // Reset to front instantly (no flip animation), so the new card's answer is never revealed
  card.classList.add("no-anim");
  card.classList.remove("flipped", "out-up", "out-down", "out-left", "out-right");
  void card.offsetWidth; // force reflow
  requestAnimationFrame(() => card.classList.remove("no-anim"));
  $("#empty").classList.add("hidden");
  card.classList.remove("hidden");
  $("#nav").classList.remove("hidden");
  const hardBadge = c.hard ? `<span class="badge-hard" title="Số lần đánh dấu khó">🔥 Khó ${c.hard}</span>` : "";

  // ---- FRONT: no furigana ----
  if (side === "jp") {
    $("#front").innerHTML = `
      <span class="label">Tiếng Nhật · ${esc(c.deck)}</span>${hardBadge}
      <div class="word">${esc(c.word)}</div>
      <div>
        <button class="speak" data-speak="${esc(c.reading || c.word)}">🔊 Phát âm</button>
        <button class="speak" data-copy="${esc(c.word)}">📋 Copy</button>
      </div>
      <div class="tap">Nhấn để lật thẻ</div>`;
  } else {
    $("#front").innerHTML = `
      <span class="label">Tiếng Việt · ${esc(c.deck)}</span>${hardBadge}
      <div class="meaning-big">${esc(c.meaning)}</div>
      ${c.word_type ? `<div class="tags"><span class="tag">${esc(c.word_type)}</span></div>` : ""}
      <div class="tap">Từ tiếng Nhật là gì? Nhấn để lật thẻ</div>`;
  }

  // ---- BACK: with furigana ----
  $("#back").innerHTML = hardBadge + backHtml(c);
}

function backHtml(c) {
  const tags = [c.word_type, c.jlpt].filter(Boolean);
  return `
    <div class="word">${renderSegments(c.word_segments, true)}</div>
    ${hanVietHtml(c)}
    ${pitchHtml(c) || `<div class="reading-line jp">${esc(c.reading)}</div>`}
    ${c.romaji ? `<div class="reading-line">${esc(c.romaji)}</div>` : ""}
    <div>
      <button class="speak" data-speak="${esc(c.reading || c.word)}">🔊 Phát âm</button>
      <button class="speak" data-speak="${esc(c.reading || c.word)}" data-slow="1">🐢 Chậm</button>
      <button class="speak" data-copy="${esc(c.word)}">📋 Copy</button>
    </div>
    <div class="meaning">${esc(c.meaning)}</div>
    <div class="tags">${tags.map((t) => `<span class="tag">${esc(t)}</span>`).join("")}</div>
    ${
      c.example
        ? `<div class="example">
            <div class="example-jp">${renderSegments(c.example_segments, true)}</div>
            <div class="example-vn">${esc(c.example_meaning)}</div>
            <button class="speak" data-speak="${esc(c.example)}">🔊 Nghe câu ví dụ</button>
          </div>`
        : ""
    }`;
}

function flip() {
  if (!session.current) return;
  $("#card").classList.toggle("flipped");
}
let suppressClick = false;
$("#card").addEventListener("click", (e) => {
  if (suppressClick) return (suppressClick = false);
  if (e.target.closest("button")) return; // never flip from a button
  if (window.getSelection().toString()) return; // user is selecting text
  flip();
});

/** Short exit animation, then run `then`. Ignores input while animating. */
function animateOut(dir, then) {
  if (session.busy) return;
  session.busy = true;
  stopSpeaking();
  $("#card").classList.add("out-" + dir);
  setTimeout(() => {
    session.busy = false;
    then();
  }, 170);
}

function goNext() {
  if (!session.current) return;
  animateOut("left", () => show(session.idx + 1));
}
function goPrev() {
  if (!session.current || session.idx <= 0) return;
  animateOut("right", () => show(session.idx - 1));
}

function rate(remembered) {
  const c = session.current;
  if (!c || session.busy) return;
  if (remembered) {
    session.remembered.add(c.id);
    session.hardSet.delete(c.id);
  } else {
    session.remembered.delete(c.id);
    session.hardSet.add(c.id);
    // Bring it back soon: ~3 cards later, and again ~10 cards later if it is very hard
    insertAt(session.idx + 4, { card: c, side: pickSide() });
    if ((c.hard || 0) + 1 >= 3) insertAt(session.idx + 11, { card: c, side: pickSide() });
  }
  review(c, remembered);
  animateOut(remembered ? "up" : "down", () => show(session.idx + 1));
}

$("#btn-prev").addEventListener("click", goPrev);
$("#btn-next").addEventListener("click", goNext);
$("#btn-good").addEventListener("click", () => rate(true));
$("#btn-hard").addEventListener("click", () => rate(false));

// ---- swipe on touch screens ----
// Only horizontal swipes are gestures (← / →). Vertical movement is always left to page scrolling,
// so reading a long back side can never be mistaken for "đã nhớ" / "khó" (use the buttons for that).
let touchStart = null;
$("#card").addEventListener("touchstart", (e) => {
  if (e.touches.length > 1) return (touchStart = null);
  const t = e.touches[0];
  touchStart = { x: t.clientX, y: t.clientY, scrollY: window.scrollY, time: Date.now() };
}, { passive: true });
$("#card").addEventListener("touchcancel", () => (touchStart = null), { passive: true });
$("#card").addEventListener("touchend", (e) => {
  if (!touchStart) return;
  const t = e.changedTouches[0];
  const dx = t.clientX - touchStart.x;
  const dy = t.clientY - touchStart.y;
  const scrolled = Math.abs(window.scrollY - touchStart.scrollY) > 2;
  const slow = Date.now() - touchStart.time > 800;
  touchStart = null;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 10) return; // a tap: let the click flip the card
  // Any real movement is not a tap: don't flip on the click that follows
  suppressClick = true;
  setTimeout(() => (suppressClick = false), 400);
  if (scrolled || slow) return;
  if (Math.abs(dx) < 60 || Math.abs(dx) < 2 * Math.abs(dy)) return; // not a clear horizontal swipe
  dx < 0 ? goNext() : goPrev();
});

document.addEventListener("keydown", (e) => {
  if (!$("#tab-study").classList.contains("active")) return;
  if (["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const c = session.current;
  const keys = {
    ArrowLeft: goPrev,
    ArrowRight: goNext,
    ArrowUp: () => rate(true),
    ArrowDown: () => rate(false),
    2: () => rate(true),
    1: () => rate(false),
  };
  if (keys[e.key]) { e.preventDefault(); keys[e.key](); }
  else if (e.code === "Space" || e.key === "Enter") { e.preventDefault(); flip(); }
  else if (e.key.toLowerCase() === "p" && c) {
    // On VN-front, don't reveal pronunciation before flipping
    if (session.side === "jp" || $("#card").classList.contains("flipped")) {
      const face = $("#card").classList.contains("flipped") ? "#back" : "#front";
      speak(c.reading || c.word, 0.9, document.querySelector(`${face} [data-speak]`));
    }
  }
});

// ===================== list =====================
function itemHtml(c) {
  return `
    <div class="item" data-id="${esc(c.id)}">
      <div class="actions">
        <button class="icon-btn" data-speak="${esc(c.reading || c.word)}" title="Phát âm">🔊</button>
        <button class="icon-btn" data-copy="${esc(c.word)}" title="Copy từ">📋</button>
      </div>
      <div class="word">${renderSegments(c.word_segments, true)}</div>
      ${c.pitch != null ? `<div class="small jp list-pitch">${pitchHtml(c, true)}</div>` : ""}
      <div class="meaning">${esc(c.meaning)}</div>
      <div class="small">${[currentDeck === ALL_DECKS && c.deck, c.word_type, c.jlpt, c.han_viet && c.han_viet.toUpperCase()].filter(Boolean).map(esc).join(" · ")}${c.hard ? ` · <span class="ko">🔥 khó ${c.hard}</span>` : ""}</div>
      ${c.example ? `<div class="small jp" style="margin-top:6px">${esc(c.example)}</div>` : ""}
    </div>`;
}

function renderList() {
  const q = $("#search").value.trim().toLowerCase();
  const filtered = deckCards()
    .filter((c) => !q || [c.word, c.reading, c.romaji, c.meaning, c.han_viet].some((f) => (f || "").toLowerCase().includes(q)))
    .sort((a, b) => b.created - a.created);
  $("#list").innerHTML = filtered.length
    ? filtered.map(itemHtml).join("")
    : `<p class="muted">Không có thẻ nào.</p>`;
}
$("#search").addEventListener("input", renderList);

// ===================== backup: export / import progress =====================
$("#export").addEventListener("click", () => {
  const data = { app: "flashcard", version: 1, exported: new Date().toISOString(), progress };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const a = Object.assign(document.createElement("a"), {
    href: URL.createObjectURL(blob),
    download: `flashcard-progress-${new Date().toISOString().slice(0, 10)}.json`,
  });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

$("#import").addEventListener("click", () => $("#import-file").click());
$("#import-file").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const incoming = data.progress || data;
    if (typeof incoming !== "object" || Array.isArray(incoming)) throw new Error("Sai định dạng file");
    const n = Object.keys(incoming).length;
    if (!confirm(`Nhập tiến độ của ${n} thẻ? Tiến độ hiện tại của các thẻ này sẽ bị ghi đè.`)) return;
    Object.assign(progress, incoming);
    saveProgress();
    await loadCards();
    alert(`✅ Đã nhập tiến độ của ${n} thẻ.`);
  } catch (err) {
    alert("❌ Không đọc được file: " + err.message);
  }
});

loadCards();
