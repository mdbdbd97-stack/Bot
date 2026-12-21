const QUESTIONS_URL = "./data/questions.json";
const HINT_DURATION_MS = 40000; // 40 ثانية بين كل تلميح
const ANSWER_DURATION_MS = 10000;
const HINT_POINTS = [50, 30, 15];

// رابط قاعدة بيانات Firebase Realtime Database (بدون / في النهاية)
const FIREBASE_DB_URL = "https://botq-1e13f-default-rtdb.asia-southeast1.firebasedatabase.app";

// محول مزامنة الغرفة (Firebase Realtime Database مع احتياط BroadcastChannel)
const ROOM_SYNC = {
  channel: null,
  source: null,
  lastRemoteTs: 0,

  connect(roomCode, onState) {
    this.disconnect();
    const safeRoom = encodeURIComponent(roomCode);

    if (FIREBASE_DB_URL) {
      const url = `${FIREBASE_DB_URL}/rooms/${safeRoom}.json`;
      this.source = new EventSource(url);

      const handlePayload = (raw) => {
        if (!raw || raw === "null") return;
        try {
          const data = typeof raw === "string" ? JSON.parse(raw) : raw;
          if (!data || !data.updatedAt || data.updatedAt <= this.lastRemoteTs) return;
          this.lastRemoteTs = data.updatedAt;
          onState(data);
        } catch (_) {}
      };

      this.source.addEventListener("put", (e) => {
        try {
          const parsed = JSON.parse(e.data);
          handlePayload(parsed?.data);
        } catch (_) {}
      });

      this.source.addEventListener("patch", (e) => {
        try {
          const parsed = JSON.parse(e.data);
          handlePayload(parsed?.data);
        } catch (_) {}
      });
    } else {
      this.channel = new BroadcastChannel(`bot_challenge_${roomCode}`);
      this.channel.onmessage = (e) => {
        if (e.data?.type === "SYNC" && e.data.state) onState(e.data.state);
      };
    }
  },

  async send(roomCode, stateObj) {
    const payload = { ...stateObj, updatedAt: Date.now() };
    this.lastRemoteTs = payload.updatedAt;

    if (FIREBASE_DB_URL) {
      const safeRoom = encodeURIComponent(roomCode);
      await fetch(`${FIREBASE_DB_URL}/rooms/${safeRoom}.json`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      }).catch(() => {});
    } else if (this.channel) {
      this.channel.postMessage({ type: "SYNC", state: payload });
    }
  },

  disconnect() {
    if (this.source) { this.source.close(); this.source = null; }
    if (this.channel) { this.channel.close(); this.channel = null; }
  }
};

async function showRewardedAd() {
  if (window.Capacitor?.Plugins?.AdMob) {
    try {
      await window.Capacitor.Plugins.AdMob.prepareRewardVideoAd({
        adId: "ca-app-pub-XXXXXXXXXXXXXXXX/YYYYYYYYYY"
      });
      const res = await window.Capacitor.Plugins.AdMob.showRewardVideoAd();
      return Boolean(res?.type || res);
    } catch (_) {
      return false;
    }
  }

  return new Promise((resolve) => {
    const modal = document.getElementById("adModal");
    const countdown = document.getElementById("adCountdown");
    const claimBtn = document.getElementById("adClaimBtn");
    const cancelBtn = document.getElementById("adCancelBtn");
    let left = 4;
    claimBtn.disabled = true;
    countdown.textContent = `يرجى الانتظار ${left} ثوانٍ...`;
    modal.classList.remove("hidden-screen");

    const timer = setInterval(() => {
      left -= 1;
      if (left > 0) countdown.textContent = `يرجى الانتظار ${left} ثوانٍ...`;
      else {
        clearInterval(timer);
        countdown.textContent = "اكتمل الإعلان! افتح التلميح الإضافي.";
        claimBtn.disabled = false;
      }
    }, 1000);

    const done = (ok) => {
      clearInterval(timer);
      modal.classList.add("hidden-screen");
      claimBtn.onclick = null;
      cancelBtn.onclick = null;
      resolve(ok);
    };
    claimBtn.onclick = () => done(true);
    cancelBtn.onclick = () => done(false);
  });
}

let wordBank = [];
let soundEnabled = true;
let audioCtx = null;

function initAudio() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!audioCtx && AC) audioCtx = new AC();
  if (audioCtx?.state === "suspended") audioCtx.resume();
}

function playTone(freq, type, dur, delay = 0, gainVal = 0.14) {
  if (!soundEnabled || !audioCtx) return;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, audioCtx.currentTime + delay);
  gain.gain.setValueAtTime(gainVal, audioCtx.currentTime + delay);
  gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + delay + dur);
  osc.connect(gain); gain.connect(audioCtx.destination);
  osc.start(audioCtx.currentTime + delay);
  osc.stop(audioCtx.currentTime + delay + dur);
}

const sfx = {
  buzzer: () => { initAudio(); playTone(520, "triangle", 0.12, 0, 0.2); playTone(740, "triangle", 0.18, 0.06, 0.2); },
  hint: () => { initAudio(); playTone(440, "sine", 0.12, 0, 0.09); },
  correct: () => { initAudio(); playTone(523.25, "triangle", 0.15, 0, 0.2); playTone(659.25, "triangle", 0.15, 0.11, 0.2); playTone(783.99, "triangle", 0.28, 0.22, 0.22); },
  wrong: () => { initAudio(); playTone(240, "sawtooth", 0.18, 0, 0.14); playTone(185, "sawtooth", 0.28, 0.14, 0.14); },
  win: () => { initAudio(); [523.25, 659.25, 783.99, 1046.5].forEach((n, i) => playTone(n, "triangle", 0.25, i * 0.12, 0.22)); }
};

function normalizeArabic(text) {
  if (!text) return "";
  return text.trim()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي")
    .replace(/ؤ/g, "و").replace(/ئ/g, "ي")
    .replace(/[^\u0621-\u064A0-9a-zA-Z\s]/g, "").replace(/\s+/g, " ")
    .split(" ").map(w => (w.length > 3 && w.startsWith("ال") ? w.slice(2) : w)).join(" ").trim();
}

function isCorrectGuess(input, item) {
  const guess = normalizeArabic(input);
  if (guess.length < 2) return false;
  return [item.word, ...(item.aliases || [])].map(normalizeArabic).includes(guess);
}

const state = {
  roomCode: "TEAM77",
  p1Name: "الفريق 1", p2Name: "الفريق 2",
  p1Score: 0, p2Score: 0,
  totalRounds: 5, currentRound: 0,
  wordQueue: [], currentWordObj: null,
  revealedHints: 0, extraHintUsed: false,
  hintTimeLeft: HINT_DURATION_MS, hintInterval: null,
  answerTimeLeft: ANSWER_DURATION_MS, answerInterval: null,
  activePlayer: null, lockedPlayers: { 1: false, 2: false },
  roundActive: false, roundEnded: false, nextRoundTimeout: null
};

const el = (id) => document.getElementById(id);
const showScreen = (s) => {
  ["startScreen", "gameScreen", "resultScreen"].forEach(id => el(id).classList.add("hidden-screen"));
  el(s).classList.remove("hidden-screen");
};

function clearTimers() {
  clearInterval(state.hintInterval); state.hintInterval = null;
  clearInterval(state.answerInterval); state.answerInterval = null;
  clearTimeout(state.nextRoundTimeout); state.nextRoundTimeout = null;
}

function shuffleArray(arr) {
  const c = [...arr];
  for (let i = c.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [c[i], c[j]] = [c[j], c[i]];
  }
  return c;
}

async function loadBank() {
  const res = await fetch(QUESTIONS_URL, { cache: "no-store" });
  if (!res.ok) throw new Error("تعذر تحميل ملف data/questions.json");
  const data = await res.json();
  wordBank = Array.isArray(data) ? data : (data.words || []);
  const cats = [...new Set(wordBank.map(w => w.category).filter(Boolean))];
  const sel = el("categorySelect");
  cats.forEach(c => {
    const opt = document.createElement("option");
    opt.value = c; opt.textContent = c;
    sel.appendChild(opt);
  });
}

function updateScoresUI() {
  el("p1Score").textContent = state.p1Score;
  el("p2Score").textContent = state.p2Score;
}

function updateBuzzersUI() {
  const canBuzz = state.roundActive && !state.roundEnded && state.activePlayer === null;
  el("p1BuzzerBtn").disabled = !canBuzz || state.lockedPlayers[1];
  el("p2BuzzerBtn").disabled = !canBuzz || state.lockedPlayers[2];
  el("p1StatusBadge").textContent = state.lockedPlayers[1] ? "🔒 مقفل" : "";
  el("p2StatusBadge").textContent = state.lockedPlayers[2] ? "🔒 مقفل" : "";
}

function syncSnapshot() {
  ROOM_SYNC.send(state.roomCode, {
    roomCode: state.roomCode,
    p1Name: state.p1Name,
    p2Name: state.p2Name,
    p1Score: state.p1Score,
    p2Score: state.p2Score,
    currentRound: state.currentRound,
    totalRounds: state.totalRounds,
    category: state.currentWordObj?.category || "",
    revealedHints: state.revealedHints,
    hints: (state.currentWordObj?.hints || []).slice(0, state.revealedHints),
    lockedPlayers: state.lockedPlayers,
    roundEnded: state.roundEnded
  });
}

function renderHintCard(idx, text, extra = false) {
  const colors = [
    "border-emerald-500/40 bg-emerald-500/10 text-emerald-100",
    "border-amber-500/40 bg-amber-500/10 text-amber-100",
    "border-sky-500/40 bg-sky-500/10 text-sky-100"
  ];
  const card = document.createElement("div");
  card.className = `animate-hint rounded-2xl border p-3.5 sm:p-4 ${extra ? "border-violet-400/50 bg-violet-500/15 text-violet-100" : colors[idx]}`;
  card.innerHTML = `<div class="text-[11px] font-extrabold opacity-80 mb-1">${extra ? "تلميح إضافي (إعلان)" : `تلميح ${idx + 1} (${HINT_POINTS[idx]} نقطة)`}</div><div class="text-sm sm:text-lg font-bold">${text}</div>`;
  el("hintsContainer").appendChild(card);
}

function applyRemoteState(remote) {
  if (!remote) return;
  state.p1Name = remote.p1Name || state.p1Name;
  state.p2Name = remote.p2Name || state.p2Name;
  state.p1Score = Number(remote.p1Score ?? state.p1Score);
  state.p2Score = Number(remote.p2Score ?? state.p2Score);
  state.currentRound = Number(remote.currentRound ?? state.currentRound);
  state.totalRounds = Number(remote.totalRounds ?? state.totalRounds);
  state.lockedPlayers = remote.lockedPlayers || state.lockedPlayers;
  state.roundEnded = Boolean(remote.roundEnded);

  ["p1DisplayName", "p1BuzzerName", "finalP1Name"].forEach(id => el(id).textContent = state.p1Name);
  ["p2DisplayName", "p2BuzzerName", "finalP2Name"].forEach(id => el(id).textContent = state.p2Name);
  el("activeRoomLabel").textContent = remote.roomCode || state.roomCode;
  el("currentRoundText").textContent = Math.max(1, state.currentRound);
  el("totalRoundsText").textContent = state.totalRounds;
  if (remote.category) el("categoryBadge").textContent = remote.category;
  updateScoresUI();
  updateBuzzersUI();

  if (Array.isArray(remote.hints) && remote.hints.length > state.revealedHints) {
    for (let i = state.revealedHints; i < remote.hints.length; i++) {
      renderHintCard(i, remote.hints[i]);
    }
    state.revealedHints = remote.hints.length;
    el("currentPointsValue").textContent = HINT_POINTS[Math.min(2, state.revealedHints - 1)];
    el("botStateText").textContent = `يعرض التلميح ${state.revealedHints} من 3`;
  }
}

function startNewMatch() {
  initAudio(); clearTimers();
  state.roomCode = (el("roomCodeInput").value || "TEAM77").trim().toUpperCase();
  state.p1Name = el("p1NameInput").value.trim() || "الفريق 1";
  state.p2Name = el("p2NameInput").value.trim() || "الفريق 2";
  state.p1Score = 0; state.p2Score = 0; state.currentRound = 0;

  const cat = el("categorySelect").value;
  const pool = cat === "مختلط" ? wordBank : wordBank.filter(w => w.category === cat);
  if (!pool.length) { el("lobbyError").textContent = "لا توجد أسئلة في هذا التصنيف."; return; }
  el("lobbyError").textContent = "";

  state.wordQueue = shuffleArray(pool).slice(0, Math.min(state.totalRounds, pool.length));
  state.totalRounds = state.wordQueue.length;

  ["p1DisplayName", "p1BuzzerName", "finalP1Name"].forEach(id => el(id).textContent = state.p1Name);
  ["p2DisplayName", "p2BuzzerName", "finalP2Name"].forEach(id => el(id).textContent = state.p2Name);
  el("activeRoomLabel").textContent = state.roomCode;
  el("totalRoundsText").textContent = state.totalRounds;
  updateScoresUI();

  ROOM_SYNC.connect(state.roomCode, applyRemoteState);

  showScreen("gameScreen");
  startNextRound();
}

function startNextRound() {
  clearTimers();
  state.currentRound++;
  if (state.currentRound > state.totalRounds) { endMatch(); return; }

  state.currentWordObj = state.wordQueue[state.currentRound - 1];
  state.revealedHints = 0; state.extraHintUsed = false;
  state.lockedPlayers = { 1: false, 2: false };
  state.activePlayer = null; state.roundActive = true; state.roundEnded = false;

  el("currentRoundText").textContent = state.currentRound;
  el("categoryBadge").textContent = state.currentWordObj.category || "عام";
  el("hintsContainer").innerHTML = "";
  el("roundFeedbackBox").classList.add("hidden-screen");
  el("answerOverlay").classList.add("hidden-screen");
  el("extraHintBtn").disabled = false;
  updateBuzzersUI();
  revealNextHint();
}

function revealNextHint() {
  if (state.roundEnded || state.revealedHints >= 3) return;
  const idx = state.revealedHints++;
  renderHintCard(idx, state.currentWordObj.hints[idx]);
  el("currentPointsValue").textContent = HINT_POINTS[idx];
  el("botStateText").textContent = `يعرض التلميح ${state.revealedHints} من 3`;
  sfx.hint();
  syncSnapshot();
  state.hintTimeLeft = HINT_DURATION_MS;
  startHintTimer();
}

function startHintTimer() {
  clearInterval(state.hintInterval);
  el("hintTimerLabel").textContent = state.revealedHints < 3 ? "التلميح التالي خلال..." : "الفرصة الأخيرة...";
  el("hintTimerSeconds").textContent = Math.ceil(state.hintTimeLeft / 1000) + "ث";
  state.hintInterval = setInterval(() => {
    if (state.activePlayer !== null || state.roundEnded) return;
    state.hintTimeLeft -= 100;
    el("hintProgressBar").style.width = Math.max(0, (state.hintTimeLeft / HINT_DURATION_MS) * 100) + "%";
    el("hintTimerSeconds").textContent = Math.ceil(Math.max(0, state.hintTimeLeft) / 1000) + "ث";
    if (state.hintTimeLeft <= 0) {
      clearInterval(state.hintInterval); state.hintInterval = null;
      if (state.revealedHints < 3) revealNextHint();
      else finishRound(null, `انتهى الوقت! الإجابة: "${state.currentWordObj.word}"`);
    }
  }, 100);
}

function triggerBuzzer(playerNum) {
  if (!state.roundActive || state.roundEnded || state.activePlayer !== null || state.lockedPlayers[playerNum]) return;
  sfx.buzzer();
  state.activePlayer = playerNum;
  clearInterval(state.hintInterval); state.hintInterval = null;
  updateBuzzersUI();

  const name = playerNum === 1 ? state.p1Name : state.p2Name;
  el("activePlayerTag").textContent = `🔔 دور: ${name}`;
  el("activePlayerTag").className = playerNum === 1
    ? "px-4 py-1.5 rounded-full text-sm font-black mb-3 bg-cyan-500/20 text-cyan-300 border border-cyan-500/40"
    : "px-4 py-1.5 rounded-full text-sm font-black mb-3 bg-rose-500/20 text-rose-300 border border-rose-500/40";

  el("answerInput").value = "";
  el("answerOverlay").classList.remove("hidden-screen");
  setTimeout(() => el("answerInput").focus(), 50);

  state.answerTimeLeft = ANSWER_DURATION_MS;
  el("answerProgressBar").style.width = "100%";
  el("answerTimerText").textContent = "10 ث";
  state.answerInterval = setInterval(() => {
    state.answerTimeLeft -= 100;
    el("answerProgressBar").style.width = Math.max(0, (state.answerTimeLeft / ANSWER_DURATION_MS) * 100) + "%";
    el("answerTimerText").textContent = Math.ceil(Math.max(0, state.answerTimeLeft) / 1000) + " ث";
    if (state.answerTimeLeft <= 0) handleWrong(playerNum, "انتهى وقت الإجابة!");
  }, 100);
}

function handleWrong(playerNum, msg) {
  clearInterval(state.answerInterval); state.answerInterval = null;
  sfx.wrong();
  state.lockedPlayers[playerNum] = true; state.activePlayer = null;
  el("answerOverlay").classList.add("hidden-screen");
  updateBuzzersUI();
  syncSnapshot();
  if (state.lockedPlayers[1] && state.lockedPlayers[2]) {
    finishRound(null, `لم يصب أي فريق! الإجابة: "${state.currentWordObj.word}"`);
  } else {
    startHintTimer();
  }
}

function finishRound(winner, msg) {
  clearTimers();
  state.roundEnded = true; state.roundActive = false; state.activePlayer = null;
  updateBuzzersUI(); syncSnapshot();
  const box = el("roundFeedbackBox");
  box.classList.remove("hidden-screen", "bg-emerald-500/15", "border-emerald-500/40", "bg-slate-800/80", "border-slate-600");
  box.classList.add(winner ? "bg-emerald-500/15" : "bg-slate-800/80", winner ? "border-emerald-500/40" : "border-slate-600");
  el("feedbackTitle").textContent = winner ? `🎉 ${msg}` : `⏱️ ${msg}`;
  el("feedbackSub").textContent = "استعد للجولة التالية...";
  state.nextRoundTimeout = setTimeout(startNextRound, 2800);
}

function endMatch() {
  clearTimers(); sfx.win(); showScreen("resultScreen");
  el("finalP1Score").textContent = state.p1Score;
  el("finalP2Score").textContent = state.p2Score;
  if (state.p1Score > state.p2Score) el("winnerTitle").textContent = `الفائز: ${state.p1Name}!`;
  else if (state.p2Score > state.p1Score) el("winnerTitle").textContent = `الفائز: ${state.p2Name}!`;
  else el("winnerTitle").textContent = "تعادل مثير!";
  el("winnerSubtitle").textContent = `النتيجة النهائية: ${state.p1Score} — ${state.p2Score}`;
}

el("soundToggleBtn").addEventListener("click", () => {
  soundEnabled = !soundEnabled;
  el("soundIcon").textContent = soundEnabled ? "🔊" : "🔇";
  el("soundLabel").textContent = soundEnabled ? "الصوت: يعمل" : "الصوت: مكتوم";
});
document.querySelectorAll(".round-choice").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".round-choice").forEach(b => b.className = "round-choice flex-1 py-2 rounded-lg text-sm font-bold text-slate-300 cursor-pointer");
    btn.className = "round-choice flex-1 py-2 rounded-lg text-sm font-bold bg-violet-600 text-white cursor-pointer";
    state.totalRounds = parseInt(btn.dataset.rounds, 10);
  });
});
el("startGameBtn").addEventListener("click", startNewMatch);
el("playAgainBtn").addEventListener("click", startNewMatch);
el("changeNamesBtn").addEventListener("click", () => { clearTimers(); showScreen("startScreen"); });
el("p1BuzzerBtn").addEventListener("click", () => triggerBuzzer(1));
el("p2BuzzerBtn").addEventListener("click", () => triggerBuzzer(2));
el("extraHintBtn").addEventListener("click", async () => {
  if (state.extraHintUsed || !state.roundActive || state.roundEnded) return;
  const ok = await showRewardedAd();
  if (!ok) return;
  state.extraHintUsed = true;
  el("extraHintBtn").disabled = true;
  renderHintCard(2, `أول حرف: "${state.currentWordObj.word.trim()[0]}" — عدد الحروف: ${state.currentWordObj.word.trim().length}`, true);
});
el("answerForm").addEventListener("submit", (e) => {
  e.preventDefault();
  if (state.activePlayer === null || state.roundEnded) return;
  const guess = el("answerInput").value.trim();
  const p = state.activePlayer;
  if (isCorrectGuess(guess, state.currentWordObj)) {
    clearInterval(state.answerInterval); state.answerInterval = null;
    el("answerOverlay").classList.add("hidden-screen");
    const pts = HINT_POINTS[Math.min(2, state.revealedHints - 1)];
    if (p === 1) state.p1Score += pts; else state.p2Score += pts;
    updateScoresUI(); sfx.correct();
    finishRound(p, `إجابة صحيحة من ${p === 1 ? state.p1Name : state.p2Name}! (+${pts})`);
  } else {
    handleWrong(p, "إجابة خاطئة!");
  }
});
window.addEventListener("keydown", (e) => {
  if (el("gameScreen").classList.contains("hidden-screen") || document.activeElement === el("answerInput")) return;
  const k = e.key.toLowerCase();
  if (k === "a" || k === "ش") triggerBuzzer(1);
  if (k === "l" || k === "م") triggerBuzzer(2);
});
loadBank().catch(err => { el("lobbyError").textContent = err.message; });
