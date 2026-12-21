const QUESTIONS_URL = "./data/questions.json";

// محول مزامنة الغرف:
// حالياً يستخدم BroadcastChannel للتجربة المحلية؛ استبدله بـ Firebase/Supabase للنشر الحقيقي
const ROOM_SYNC_ADAPTER = {
  channel: null,
  connect(roomCode, onRemoteState) {
    if (this.channel) this.channel.close();
    this.channel = new BroadcastChannel(`word_challenge_${roomCode}`);
    this.channel.onmessage = (event) => {
      if (event.data?.type === "STATE_SYNC") onRemoteState(event.data.payload);
    };
  },
  publish(payload) {
    if (this.channel) this.channel.postMessage({ type: "STATE_SYNC", payload });
  }
};

// طبقة الإعلان (AdMob Rewarded في التطبيق، أو محاكاة في المتصفح)
async function showRewardedAdForFourthOption() {
  // إذا كنت مغلفاً بـ Capacitor/Cordova مع AdMob Rewarded، استدعِ SDK هنا
  // وأرجِع true فقط عند حدث المكافأة (rewarded).
  if (window.Capacitor?.Plugins?.AdMob) {
    try {
      await window.Capacitor.Plugins.AdMob.prepareRewardVideoAd({
        adId: "ca-app-pub-XXXXXXXXXXXXXXXX/YYYYYYYYYY" // ضع Rewarded Ad Unit ID هنا
      });
      const result = await window.Capacitor.Plugins.AdMob.showRewardVideoAd();
      return Boolean(result?.type || result);
    } catch (_) {
      return false;
    }
  }

  return new Promise((resolve) => {
    const modal = document.getElementById("ad-modal");
    const countdownEl = document.getElementById("ad-countdown");
    const claimBtn = document.getElementById("ad-claim-btn");
    const cancelBtn = document.getElementById("ad-cancel-btn");

    let left = 4;
    claimBtn.disabled = true;
    countdownEl.textContent = `يرجى الانتظار ${left} ثوانٍ...`;
    modal.classList.remove("hidden");

    const interval = setInterval(() => {
      left -= 1;
      if (left > 0) {
        countdownEl.textContent = `يرجى الانتظار ${left} ثوانٍ...`;
      } else {
        clearInterval(interval);
        countdownEl.textContent = "اكتمل الإعلان! يمكنك فتح الاحتمال 4.";
        claimBtn.disabled = false;
      }
    }, 1000);

    const cleanup = (result) => {
      clearInterval(interval);
      modal.classList.add("hidden");
      claimBtn.onclick = null;
      cancelBtn.onclick = null;
      resolve(result);
    };

    claimBtn.onclick = () => cleanup(true);
    cancelBtn.onclick = () => cleanup(false);
  });
}

let bank = null;
let roomState = {
  roomCode: "TEAM77",
  myTeam: "teamA",
  deck: [],
  qIndex: 0,
  scores: { teamA: 0, teamB: 0 },
  buzzedTeam: null,
  fourthUnlocked: false,
  answered: false,
  feedback: ""
};

async function loadQuestionBank() {
  const res = await fetch(QUESTIONS_URL, { cache: "no-store" });
  if (!res.ok) throw new Error("تعذر تحميل ملف الأسئلة");
  return res.json();
}

function buildDeck(category, difficulty) {
  const categories = category === "مختلط" ? Object.keys(bank) : [category];
  const deck = [];
  for (const cat of categories) {
    const items = bank[cat]?.[difficulty] || bank[cat]?.["متوسط"] || [];
    for (const q of items) deck.push({ ...q, category: cat });
  }
  return deck.sort(() => Math.random() - 0.5);
}

function broadcastAndRender() {
  ROOM_SYNC_ADAPTER.publish(roomState);
  renderGame();
}

function renderGame() {
  const q = roomState.deck[roomState.qIndex];
  if (!q) return;

  document.getElementById("active-room").textContent = roomState.roomCode;
  document.getElementById("active-team").textContent = roomState.myTeam === "teamA" ? "الفريق A" : "الفريق B";
  document.getElementById("q-index").textContent = roomState.qIndex + 1;
  document.getElementById("q-total").textContent = roomState.deck.length;
  document.getElementById("score-a").textContent = roomState.scores.teamA;
  document.getElementById("score-b").textContent = roomState.scores.teamB;

  const hintsList = document.getElementById("hints-list");
  hintsList.innerHTML = "";
  (q.hints || []).forEach((h) => {
    const li = document.createElement("li");
    li.textContent = h;
    hintsList.appendChild(li);
  });

  const buzzLocked = Boolean(roomState.buzzedTeam) || roomState.answered;
  document.getElementById("buzz-a").disabled = buzzLocked;
  document.getElementById("buzz-b").disabled = buzzLocked;

  const optionsBox = document.getElementById("options-box");
  optionsBox.innerHTML = "";
  (q.options || []).slice(0, 4).forEach((opt, idx) => {
    const btn = document.createElement("button");
    btn.className = "option-btn";

    const isFourthLocked = idx === 3 && !roomState.fourthUnlocked;
    if (isFourthLocked) {
      btn.classList.add("locked");
      btn.textContent = "🔒 احتمال 4 (شاهد إعلان)";
      btn.onclick = async () => {
        const watched = await showRewardedAdForFourthOption();
        if (watched) {
          roomState.fourthUnlocked = true;
          broadcastAndRender();
        }
      };
    } else {
      btn.textContent = opt;
      btn.disabled = roomState.answered;
      btn.onclick = () => submitChoice(opt);
    }
    optionsBox.appendChild(btn);
  });

  document.getElementById("feedback").textContent = roomState.feedback || "";
}

function buzz(team) {
  if (roomState.buzzedTeam || roomState.answered) return;
  roomState.buzzedTeam = team;
  roomState.feedback = `🔔 ضغط ${team === "teamA" ? "الفريق A" : "الفريق B"} الجرس! اختر الإجابة.`;
  broadcastAndRender();
}

function submitChoice(choice) {
  if (roomState.answered) return;
  const q = roomState.deck[roomState.qIndex];
  const scoringTeam = roomState.buzzedTeam || roomState.myTeam;
  roomState.answered = true;

  if (choice === q.word) {
    roomState.scores[scoringTeam] += 2;
    roomState.feedback = `✅ إجابة صحيحة! +2 نقاط لـ ${scoringTeam === "teamA" ? "الفريق A" : "الفريق B"}`;
  } else {
    roomState.feedback = `❌ خطأ! الإجابة الصحيحة: ${q.word}`;
  }
  broadcastAndRender();
}

function nextQuestion() {
  if (roomState.qIndex + 1 >= roomState.deck.length) {
    roomState.feedback = `🏆 انتهت الجولة! A: ${roomState.scores.teamA} — B: ${roomState.scores.teamB}`;
    broadcastAndRender();
    return;
  }
  roomState.qIndex += 1;
  roomState.buzzedTeam = null;
  roomState.fourthUnlocked = false;
  roomState.answered = false;
  roomState.feedback = "";
  broadcastAndRender();
}

document.getElementById("join-btn").addEventListener("click", async () => {
  const statusEl = document.getElementById("lobby-status");
  try {
    if (!bank) bank = await loadQuestionBank();
    const roomCode = (document.getElementById("room-code").value || "TEAM77").trim().toUpperCase();
    const myTeam = document.getElementById("team-select").value;
    const category = document.getElementById("category-select").value;
    const difficulty = document.getElementById("difficulty-select").value;
    const deck = buildDeck(category, difficulty);

    if (!deck.length) {
      statusEl.textContent = "لا توجد أسئلة كافية لهذه الفئة/المستوى.";
      return;
    }

    roomState = {
      roomCode,
      myTeam,
      deck,
      qIndex: 0,
      scores: { teamA: 0, teamB: 0 },
      buzzedTeam: null,
      fourthUnlocked: false,
      answered: false,
      feedback: ""
    };

    ROOM_SYNC_ADAPTER.connect(roomCode, (remoteState) => {
      roomState = { ...remoteState, myTeam };
      renderGame();
    });

    document.getElementById("lobby-screen").classList.remove("active");
    document.getElementById("game-screen").classList.add("active");
    broadcastAndRender();
  } catch (err) {
    statusEl.textContent = "❌ " + err.message;
  }
});

document.getElementById("buzz-a").addEventListener("click", () => buzz("teamA"));
document.getElementById("buzz-b").addEventListener("click", () => buzz("teamB"));
document.getElementById("next-q-btn").addEventListener("click", nextQuestion);
