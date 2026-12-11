const socket = io();
let mode = 'start';
let myName = '';
let amIImpostor = false;

// ---- Loki-style cycling font title ----
(function lokiTitle() {
  const FONTS = [
    ["'Cinzel Decorative', serif",       "6px"],   // classical Roman ornate
    ["'UnifrakturMaguntia', cursive",    "2px"],   // German blackletter
    ["'Pirata One', cursive",            "4px"],   // medieval pirate
    ["'Uncial Antiqua', cursive",        "3px"],   // Celtic uncial
    ["'Caesar Dressing', cursive",       "3px"],   // Roman decorative
    ["'Limelight', cursive",             "5px"],   // Art Deco
    ["'Poiret One', cursive",            "6px"],   // Art Deco thin
    ["'Diplomata SC', cursive",          "3px"],   // ornate display
    ["'Inknut Antiqua', serif",          "4px"],   // historical serif
    ["'Playfair Display', serif",        "4px"],   // Victorian serif
    ["'Abril Fatface', cursive",         "3px"],   // bold slab
    ["'Almendra Display', cursive",      "3px"],   // fantasy ornate
    ["'Jim Nightshade', cursive",        "2px"],   // vintage ornate
    ["'Special Elite', cursive",         "4px"],   // typewriter
    ["'Lobster', cursive",               "2px"],   // retro script
    ["'Kaushan Script', cursive",        "2px"],   // bold brush script
    ["'Yellowtail', cursive",            "2px"],   // retro brush
    ["'Dancing Script', cursive",        "2px"],   // elegant cursive
    ["'Great Vibes', cursive",           "1px"],   // flowing script
    ["'Satisfy', cursive",               "2px"],   // casual script
    ["'Pacifico', cursive",              "1px"],   // surfer cursive
    ["'Amatic SC', cursive",             "6px"],   // hand-drawn tall
    ["'Permanent Marker', cursive",      "2px"],   // marker handwritten
    ["'Rock Salt', cursive",             "0px"],   // rough handwritten
    ["'Monoton', cursive",               "4px"],   // retro neon outline
    ["'Orbitron', sans-serif",           "4px"],   // sci-fi
    ["'Bebas Neue', sans-serif",         "8px"],   // bold condensed
    ["'Russo One', sans-serif",          "4px"],   // heavy rounded
    ["'Righteous', sans-serif",          "4px"],   // rounded display
    ["'Oswald', sans-serif",             "6px"],   // strong condensed
  ];

  const el = document.getElementById('main-title');
  if (!el) return;

  let queue = [];
  let lastFont = null;

  function refill() {
    const arr = [...FONTS];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    // Avoid the same font appearing at the cycle boundary
    if (lastFont && arr[0][0] === lastFont) {
      const swap = arr.findIndex((f, i) => i > 0 && f[0] !== lastFont);
      if (swap > 0) [arr[0], arr[swap]] = [arr[swap], arr[0]];
    }
    queue = arr;
  }

  refill();

  const FADE = 100;   // ms fade out/in
  const HOLD = 650;   // ms each font is shown (same for every font)

  setInterval(() => {
    if (!queue.length) refill();
    const [font, spacing] = queue.shift();
    lastFont = font;
    el.style.transition = `opacity ${FADE}ms`;
    el.style.opacity = '0';
    setTimeout(() => {
      el.style.fontFamily = font;
      el.style.letterSpacing = spacing;
      el.style.opacity = '1';
    }, FADE);
  }, HOLD);
})();


// Guest name, CrazyGames-style: "Guest" + random digits, persisted per browser
function getGuestName() {
  let guest = localStorage.getItem('guestName');
  if (!guest) {
    guest = 'Guest' + Math.floor(1000000 + Math.random() * 9000000);
    localStorage.setItem('guestName', guest);
  }
  return guest;
}
document.getElementById('guest-name').textContent = getGuestName();
socket.emit('join_lobby_browser');

// Anonymous visitor id so the server can count unique players
function getVisitorId() {
  let id = localStorage.getItem('visitorId');
  if (!id) {
    id = 'v' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    localStorage.setItem('visitorId', id);
  }
  return id;
}
socket.on('connect', () => socket.emit('hello', { visitorId: getVisitorId() }));
socket.on('online_count', (n) => {
  document.getElementById('online-count').textContent = n + ' player' + (n === 1 ? '' : 's') + ' online';
});

document.getElementById('qr-code').src =
  `https://api.qrserver.com/v1/create-qr-code/?size=110x110&data=${encodeURIComponent(window.location.origin)}`;

function setQrForRoom(code, spectate) {
  const url = `${window.location.origin}/?join=${code}${spectate ? '&spectate=1' : ''}`;
  document.getElementById('qr-code').src = `https://api.qrserver.com/v1/create-qr-code/?size=110x110&data=${encodeURIComponent(url)}`;
  document.getElementById('qr-label').textContent = spectate ? 'Scan to spectate' : 'Scan to join';
}

// ---- Avatars (Among Us style) ----

const AVATAR_COLORS = ['#c51111','#132ed1','#117f2d','#ed54ba','#ef7d0d','#f5f557','#3f474e','#d6e0f0','#6b2fbb','#71491e','#38fedc','#50ef39'];


function createAvatarEl(color, size) {
  size = size || 44;
  const wrap = document.createElement('div');
  wrap.className = 'avatar';
  wrap.style.width = size + 'px';
  wrap.style.height = Math.round(size * 1.2) + 'px';
  const backpack = document.createElement('div');
  backpack.className = 'avatar-backpack';
  backpack.style.background = color;
  const body = document.createElement('div');
  body.className = 'avatar-body';
  body.style.background = color;
  const visor = document.createElement('div');
  visor.className = 'avatar-visor';
  body.appendChild(visor);
  wrap.appendChild(backpack);
  wrap.appendChild(body);
  return wrap;
}

// ---- Sound effects (Web Audio API, no external assets) ----

let audioCtx = null;
function getAudioCtx() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AC();
  }
  if (audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}
function playTone(freq, duration, type, volume) {
  try {
    const ctx = getAudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.value = freq;
    gain.gain.value = volume || 0.15;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
    osc.stop(ctx.currentTime + duration);
  } catch (e) { /* audio unavailable */ }
}
function playVoteCast() { playTone(440, 0.12, 'triangle', 0.12); }
function playEjectSting() {
  playTone(220, 0.4, 'sawtooth', 0.15);
  setTimeout(() => playTone(160, 0.5, 'sawtooth', 0.12), 150);
}
function playWin() { [523, 659, 784].forEach((f, i) => setTimeout(() => playTone(f, 0.25, 'sine', 0.15), i * 120)); }
function playLose() { [392, 330, 261].forEach((f, i) => setTimeout(() => playTone(f, 0.3, 'sine', 0.13), i * 150)); }

// ---- Stats ----

let accountLoggedIn = localStorage.getItem('isAccount') === 'true';

function showStatsPanel() {
  document.getElementById('stats-panel').style.display = 'flex';
  socket.emit('get_stats', { name: getGuestName() });
}

if (accountLoggedIn) {
  // Restore cached stats immediately so the panel isn't blank on reload
  try {
    const cached = localStorage.getItem('cachedStats');
    if (cached) applyStats(JSON.parse(cached));
  } catch (e) {}
  showStatsPanel();
}

function applyStats(s) {
  s = s || {};
  document.getElementById('stat-games').textContent = s.gamesPlayed || 0;
  document.getElementById('stat-wins').textContent = s.wins || 0;
  const winRate = s.gamesPlayed ? Math.round(((s.wins || 0) / s.gamesPlayed) * 100) : 0;
  document.getElementById('stat-winrate').textContent = winRate + '%';
  document.getElementById('stat-civilian-games').textContent = s.civilianGames || 0;
  const civWinRate = s.civilianGames ? Math.round(((s.civilianWins || 0) / s.civilianGames) * 100) : 0;
  document.getElementById('stat-civilian-winrate').textContent = civWinRate + '%';
  document.getElementById('stat-impostor-games').textContent = s.impostorGames || 0;
  const impWinRate = s.impostorGames ? Math.round(((s.impostorWins || 0) / s.impostorGames) * 100) : 0;
  document.getElementById('stat-impostor-winrate').textContent = impWinRate + '%';
  document.getElementById('stat-streak').textContent = s.currentStreak || 0;
  document.getElementById('stat-best-streak').textContent = s.bestStreak || 0;
}

socket.on('stats_update', (s) => {
  s = s || {};
  applyStats(s);
  // Cache in localStorage so stats survive page reloads even if server restarted
  try { localStorage.setItem('cachedStats', JSON.stringify(s)); } catch (e) {}
  const onLanding = document.getElementById('screen-landing').classList.contains('active');
  if (accountLoggedIn && onLanding) document.getElementById('stats-panel').style.display = 'flex';
});

function showScreen(id, context) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(id).classList.add('active');
  document.getElementById('game-browser').style.display = id === 'screen-landing' ? 'flex' : 'none';
  const onLanding = id === 'screen-landing';
  document.getElementById('stats-panel').style.display = (accountLoggedIn && onLanding) ? 'flex' : 'none';

  if (id === 'screen-name') {
    mode = context;
    document.getElementById('name-heading').textContent = context === 'start' ? 'Start a Game' : 'Join a Game';
    const codeInput = document.getElementById('input-code');
    codeInput.style.display = context === 'join' ? 'block' : 'none';
    document.getElementById('input-name').value = getGuestName();
    codeInput.value = '';
    document.getElementById('err-name').textContent = '';
  }

  if (id === 'screen-leaderboard') showLeaderboard();

  if (id === 'screen-signup') {
    document.getElementById('input-signup-username').value = '';
    document.getElementById('input-signup-password').value = '';
    document.getElementById('err-signup').textContent = '';
  }

  if (id === 'screen-login') {
    document.getElementById('input-login-username').value = '';
    document.getElementById('input-login-password').value = '';
    document.getElementById('err-login').textContent = '';
  }
}

function doSignup() {
  const username = document.getElementById('input-signup-username').value.trim();
  const password = document.getElementById('input-signup-password').value;
  const err = document.getElementById('err-signup');
  if (!username || !password) { err.textContent = 'Enter a username and password.'; return; }
  err.textContent = '';
  socket.emit('signup', { username, password });
}

function doLogin() {
  const username = document.getElementById('input-login-username').value.trim();
  const password = document.getElementById('input-login-password').value;
  const err = document.getElementById('err-login');
  if (!username || !password) { err.textContent = 'Enter a username and password.'; return; }
  err.textContent = '';
  socket.emit('login', { username, password });
}

function nameGo() {
  const name = document.getElementById('input-name').value.trim();
  const code = document.getElementById('input-code').value.trim();
  const err = document.getElementById('err-name');

  if (!name) { err.textContent = 'Enter your name.'; return; }
  if (mode === 'join' && !/^\d{5}$/.test(code)) { err.textContent = 'Enter a valid 5-digit code.'; return; }

  myName = name;
  err.textContent = '';

  if (mode === 'start') {
    socket.emit('create_room', { name });
  } else {
    socket.emit('join_room', { name, code });
  }
}

function startGame() {
  socket.emit('start_game');
}

// Enter key support
document.getElementById('input-name').addEventListener('keydown', e => { if (e.key === 'Enter') nameGo(); });
document.getElementById('input-code').addEventListener('keydown', e => { if (e.key === 'Enter') nameGo(); });
document.getElementById('input-signup-username').addEventListener('keydown', e => { if (e.key === 'Enter') doSignup(); });
document.getElementById('input-signup-password').addEventListener('keydown', e => { if (e.key === 'Enter') doSignup(); });
document.getElementById('input-login-username').addEventListener('keydown', e => { if (e.key === 'Enter') doLogin(); });
document.getElementById('input-login-password').addEventListener('keydown', e => { if (e.key === 'Enter') doLogin(); });
document.getElementById('input-guess').addEventListener('keydown', e => { if (e.key === 'Enter') submitGuess(); });

// ---- Auto-join from QR code deep link ----

(function autoJoinFromQR() {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('join');
  if (!code || !/^\d{5}$/.test(code)) return;
  if (params.get('spectate') === '1') {
    socket.emit('spectate_room', { code });
  } else {
    myName = getGuestName();
    socket.emit('join_room', { name: myName, code });
  }
})();

// Socket events

socket.on('room_created', ({ code }) => {
  myRoomCode = code;
  document.getElementById('lobby-code').textContent = code;
  showScreen('screen-lobby');
  document.getElementById('btn-start').style.display = 'block';
  document.getElementById('lobby-host-note').textContent = 'You are the host. Share the code above.';
  document.getElementById('qr-corner').style.display = 'flex';
  setQrForRoom(code);
});

socket.on('room_joined', ({ code }) => {
  myRoomCode = code;
  document.getElementById('lobby-code').textContent = code;
  showScreen('screen-lobby');
  document.getElementById('btn-start').style.display = 'none';
  document.getElementById('lobby-host-note').textContent = 'Waiting for the host to start...';
  document.getElementById('qr-corner').style.display = 'flex';
  setQrForRoom(code);
});

let currentMaxImpostors = 1;

function renderLobbyCircle(players) {
  const container = document.getElementById('lobby-circle');
  container.innerHTML = '';
  const n = players.length || 1;
  const radius = n <= 4 ? 85 : n <= 7 ? 105 : 125;
  const cx = container.clientWidth ? container.clientWidth / 2 : 160;
  const cy = container.clientHeight ? container.clientHeight / 2 : 130;
  players.forEach((p, i) => {
    const angle = (i / n) * 2 * Math.PI - Math.PI / 2;
    const x = cx + radius * Math.cos(angle);
    const y = cy + radius * Math.sin(angle);
    const seat = document.createElement('div');
    seat.className = 'lobby-seat';
    seat.style.left = x + 'px';
    seat.style.top = y + 'px';
    seat.appendChild(createAvatarEl(p.color || '#888', 44));
    const label = document.createElement('div');
    label.className = 'lobby-seat-name';
    label.innerHTML = (p.isHost ? '<span class="crown">&#9733;</span>' : '') + escapeHtml(p.name);
    seat.appendChild(label);
    container.appendChild(seat);
  });
}

socket.on('lobby_update', ({ players, host, impostorCount, maxImpostors }) => {
  renderLobbyCircle(players);

  const isHost = host === myName;
  document.getElementById('btn-start').style.display = isHost ? 'block' : 'none';
  if (!isHost) document.getElementById('lobby-host-note').textContent = 'Waiting for the host to start...';
  else document.getElementById('lobby-host-note').textContent = 'You are the host. Share the code above.';

  currentMaxImpostors = maxImpostors;
  document.getElementById('impostor-count-value').textContent = impostorCount;
  document.getElementById('impostor-control-host').style.display = isHost ? 'flex' : 'none';
  document.getElementById('impostor-count-readonly').style.display = isHost ? 'none' : 'block';
  document.getElementById('impostor-count-readonly').textContent = `Impostors: ${impostorCount}`;
  document.getElementById('host-extras').style.display = isHost ? 'flex' : 'none';
});

function setCategory(val) {
  socket.emit('set_category', { category: val });
  document.getElementById('input-custom-word').value = '';
}

function setCustomWord(val) {
  socket.emit('set_custom_word', { word: val });
  if (val) document.getElementById('category-select').value = '';
}

function changeImpostorCount(delta) {
  const current = parseInt(document.getElementById('impostor-count-value').textContent, 10);
  const next = Math.min(currentMaxImpostors, Math.max(1, current + delta));
  socket.emit('set_impostor_count', { count: next });
}

let gamePlayers = [];

function renderGamePlayerRow() {
  const row = document.getElementById('game-player-row');
  row.innerHTML = '';
  gamePlayers.forEach(p => {
    const slot = document.createElement('div');
    slot.className = 'game-avatar-slot' + (p.eliminated ? ' eliminated' : '');
    slot.id = 'game-avatar-' + p.id;
    const av = createAvatarEl(p.color, 32);
    const label = document.createElement('div');
    label.className = 'game-avatar-name';
    label.textContent = p.name;
    slot.appendChild(av);
    slot.appendChild(label);
    row.appendChild(slot);
  });
}

socket.on('game_started', ({ word, isImpostor, fellowImpostors, players }) => {
  gamePlayers = players.map(p => ({ ...p, eliminated: false }));
  amIImpostor = isImpostor;
  showScreen('screen-game');
  renderGamePlayerRow();
  setQrForRoom(myRoomCode, true);
  const guessArea = document.getElementById('guess-area');
  document.getElementById('input-guess').value = '';
  document.getElementById('input-guess').disabled = false;
  document.getElementById('guess-status').textContent = '';
  if (isImpostor) {
    document.getElementById('game-role-title').textContent = 'You are the IMPOSTOR';
    document.getElementById('game-word-box').textContent = '???';
    document.getElementById('game-hint').textContent = fellowImpostors && fellowImpostors.length
      ? `You have no word. Your fellow impostor(s): ${fellowImpostors.join(', ')}. Try to guess the word before you get voted out!`
      : 'You have no word. Listen carefully and blend in. Try to guess the word before you get voted out!';
    guessArea.style.display = 'flex';
  } else {
    document.getElementById('game-role-title').textContent = 'You are a CIVILIAN';
    document.getElementById('game-word-box').textContent = word.toUpperCase();
    document.getElementById('game-hint').textContent = 'This is your secret word. Discuss without giving it away — find the impostor!';
    guessArea.style.display = 'none';
  }

  setupChat(players, isImpostor && fellowImpostors && fellowImpostors.length > 0);

  resetClueUI();
});

// ---- Clue round ----

let clueTimerInterval = null;

function resetClueUI() {
  document.getElementById('clue-list').innerHTML = '';
  document.getElementById('clue-turn-label').textContent = '';
  document.getElementById('clue-timer').textContent = '';
  document.getElementById('clue-input-row').style.display = 'none';
  document.getElementById('btn-call-vote').style.display = 'none';
  clearInterval(clueTimerInterval);
}

socket.on('clue_turn', ({ playerId, name, seconds }) => {
  if (isSpectating) {
    document.getElementById('spectate-turn-label').textContent = `${name}'s turn...`;
    clearInterval(clueTimerInterval);
    let timeLeft = seconds;
    document.getElementById('spectate-timer').textContent = timeLeft + 's';
    clueTimerInterval = setInterval(() => {
      timeLeft--;
      document.getElementById('spectate-timer').textContent = Math.max(timeLeft, 0) + 's';
      if (timeLeft <= 0) clearInterval(clueTimerInterval);
    }, 1000);
    return;
  }
  if (document.getElementById('screen-result').classList.contains('active') && !lastVoteWasGameOver) {
    resetClueUI();
    showScreen('screen-game');
  }
  const isMyTurn = playerId === socket.id;
  document.getElementById('clue-turn-label').textContent = isMyTurn
    ? 'Your turn — type a word related to the secret word!'
    : `${name}'s turn...`;
  document.getElementById('clue-input-row').style.display = isMyTurn ? 'flex' : 'none';
  document.getElementById('input-clue').value = '';

  clearInterval(clueTimerInterval);
  let timeLeft = seconds;
  document.getElementById('clue-timer').textContent = timeLeft + 's';
  clueTimerInterval = setInterval(() => {
    timeLeft--;
    document.getElementById('clue-timer').textContent = Math.max(timeLeft, 0) + 's';
    if (timeLeft <= 0) clearInterval(clueTimerInterval);
  }, 1000);
});

function submitClue() {
  const word = document.getElementById('input-clue').value.trim();
  if (!word) return;
  socket.emit('submit_clue', { word });
  document.getElementById('clue-input-row').style.display = 'none';
}

document.getElementById('input-clue').addEventListener('keydown', e => { if (e.key === 'Enter') submitClue(); });

socket.on('clue_submitted', ({ name, word, clueIndex }) => {
  const li = document.createElement('li');
  li.dataset.clueIndex = clueIndex;
  const text = document.createElement('span');
  text.textContent = word ? `${name}: ${word}` : `${name}: (no answer)`;
  li.appendChild(text);
  if (!isSpectating && word) {
    const reacts = document.createElement('span');
    reacts.className = 'clue-react-row';
    ['😂','🤔','😮'].forEach(emoji => {
      const btn = document.createElement('button');
      btn.className = 'react-btn';
      btn.textContent = emoji;
      btn.onclick = () => socket.emit('react_clue', { clueIndex, emoji });
      reacts.appendChild(btn);
    });
    li.appendChild(reacts);
  }
  document.getElementById(isSpectating ? 'spectate-clue-list' : 'clue-list').appendChild(li);
});

socket.on('clue_reaction', ({ playerName, clueIndex, emoji }) => {
  const li = document.querySelector(`#clue-list li[data-clue-index="${clueIndex}"]`);
  if (!li) return;
  const pop = document.createElement('span');
  pop.className = 'react-pop';
  pop.textContent = `${playerName}: ${emoji}`;
  li.appendChild(pop);
  setTimeout(() => pop.remove(), 2000);
});

function showLeaderboard() {
  fetch('/api/stats').then(r => r.json()).then(data => {
    const list = document.getElementById('leaderboard-list');
    if (!data.topPlayers || !data.topPlayers.length) {
      list.innerHTML = '<p style="color:#b9aed1">No games played yet.</p>';
      return;
    }
    list.innerHTML = `<p class="lb-total">Total games played: <strong>${data.totalGamesPlayed}</strong></p>` +
      data.topPlayers.map((p, i) => {
        const wr = p.gamesPlayed ? Math.round((p.wins / p.gamesPlayed) * 100) : 0;
        return `<div class="lb-row">
          <span class="lb-rank">#${i + 1}</span>
          <span class="lb-name">${p.name}</span>
          <span class="lb-stat">${p.wins}W / ${p.gamesPlayed}G</span>
          <span class="lb-wr">${wr}%</span>
        </div>`;
      }).join('');
  }).catch(() => {
    document.getElementById('leaderboard-list').innerHTML = '<p style="color:#f87171">Could not load leaderboard.</p>';
  });
}

socket.on('clue_phase_complete', ({ autoVote } = {}) => {
  clearInterval(clueTimerInterval);
  if (isSpectating) {
    document.getElementById('spectate-turn-label').textContent = 'Clue round done — voting may begin.';
    document.getElementById('spectate-timer').textContent = '';
    return;
  }
  document.getElementById('clue-timer').textContent = '';
  document.getElementById('clue-input-row').style.display = 'none';
  if (autoVote) {
    // Single player: voting starts by itself
    document.getElementById('clue-turn-label').textContent = 'Clue round finished — voting starts now!';
    document.getElementById('btn-call-vote').style.display = 'none';
    return;
  }
  document.getElementById('clue-turn-label').textContent = 'Clue round finished — discuss, then call a vote!';
  document.getElementById('btn-call-vote').style.display = 'block';
});

// ---- Chat ----

let chatTab = 'all';
let chatLogs = { all: [] };
let roomPlayers = [];

function setupChat(players, hasImpostorChat) {
  roomPlayers = (players || []).filter(p => p.id !== socket.id);
  chatLogs = { all: [] };
  chatTab = 'all';

  document.getElementById('chat-messages').innerHTML = '';
  document.querySelectorAll('.chat-tab').forEach(b => {
    if (b.dataset.tab !== 'all' && b.dataset.tab !== 'impostor') b.remove();
  });
  document.querySelectorAll('.chat-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === 'all'));

  const impostorTab = document.getElementById('chat-tab-impostor');
  if (hasImpostorChat) {
    impostorTab.style.display = 'inline-block';
    chatLogs.impostor = [];
  } else {
    impostorTab.style.display = 'none';
  }

  const dmSelect = document.getElementById('dm-target-select');
  dmSelect.innerHTML = '<option value="">Start a private chat...</option>';
  roomPlayers.forEach(p => {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.name;
    dmSelect.appendChild(opt);
  });

  document.getElementById('chat-panel').style.display = 'flex';
}

function hideChat() {
  document.getElementById('chat-panel').style.display = 'none';
}

function toggleChatMinimize() {
  const panel = document.getElementById('chat-panel');
  const btn = panel.querySelector('.chat-minimize-btn');
  const minimized = panel.classList.toggle('minimized');
  btn.innerHTML = minimized ? '&#43;' : '&#8722;';
}

function switchChatTab(tab) {
  chatTab = tab;
  document.querySelectorAll('.chat-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  renderChatMessages();
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function renderChatMessages() {
  const box = document.getElementById('chat-messages');
  box.innerHTML = '';
  (chatLogs[chatTab] || []).forEach(m => {
    const div = document.createElement('div');
    div.className = 'chat-msg' + (m.fromId === socket.id ? ' mine' : '');
    div.innerHTML = `<span class="chat-from">${escapeHtml(m.from)}:</span> ${escapeHtml(m.text)}`;
    box.appendChild(div);
  });
  box.scrollTop = box.scrollHeight;
}

function sendChatMessage() {
  const input = document.getElementById('chat-input');
  const text = input.value.trim();
  if (!text) return;
  let scope = 'all', target;
  if (chatTab === 'impostor') scope = 'impostor';
  else if (chatTab.startsWith('dm:')) { scope = 'dm'; target = chatTab.slice(3); }
  socket.emit('chat_message', { scope, target, text });
  input.value = '';
}

document.getElementById('chat-input').addEventListener('keydown', e => { if (e.key === 'Enter') sendChatMessage(); });

function openDmFromSelect() {
  const sel = document.getElementById('dm-target-select');
  const id = sel.value;
  if (!id) return;
  sel.value = '';
  openDmTab(id, roomPlayers.find(p => p.id === id)?.name || 'Player');
}

function openDmTab(id, name) {
  const key = 'dm:' + id;
  if (!chatLogs[key]) {
    chatLogs[key] = [];
    const btn = document.createElement('button');
    btn.className = 'chat-tab';
    btn.dataset.tab = key;
    btn.textContent = name;
    btn.onclick = () => switchChatTab(key);
    document.getElementById('chat-tabs').appendChild(btn);
  }
  switchChatTab(key);
}

socket.on('chat_message', (msg) => {
  let key = 'all';
  if (msg.scope === 'impostor') key = 'impostor';
  else if (msg.scope === 'dm') key = 'dm:' + msg.withId;

  if (msg.scope === 'dm' && !chatLogs[key]) {
    const name = roomPlayers.find(p => p.id === msg.withId)?.name || 'Player';
    openDmTab(msg.withId, name);
  }

  if (!chatLogs[key]) chatLogs[key] = [];
  chatLogs[key].push(msg);
  if (chatTab === key) renderChatMessages();
});

socket.on('chat_blocked', ({ reason }) => {
  const err = document.getElementById('chat-error');
  err.textContent = reason;
  setTimeout(() => { err.textContent = ''; }, 3000);
});

function callVote() {
  socket.emit('call_vote');
}

function castVote(target) {
  socket.emit('cast_vote', { target });
  playVoteCast();
  document.getElementById('vote-status').textContent = 'Vote submitted. Waiting for others...';
  document.querySelectorAll('.vote-target, .skip-btn').forEach(btn => btn.disabled = true);
}

function submitGuess() {
  const guess = document.getElementById('input-guess').value.trim();
  if (!guess) return;
  socket.emit('submit_guess', { guess });
}

let lastVoteWasGameOver = false;

socket.on('voting_started', ({ players }) => {
  if (isSpectating) {
    document.getElementById('spectate-turn-label').textContent = 'Voting in progress...';
    document.getElementById('spectate-timer').textContent = '';
    return;
  }
  showScreen('screen-vote');
  document.getElementById('vote-status').textContent = '';
  const ul = document.getElementById('vote-players');
  ul.innerHTML = '';
  players.forEach(p => {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.className = 'vote-target';
    btn.textContent = p.name;
    btn.onclick = () => castVote(p.id);
    li.appendChild(btn);
    ul.appendChild(li);
  });
});

socket.on('vote_result', ({ skipped, ejectedName, ejectedColor, ejectedId, wasImpostor, impostorsRemaining, isSolo }) => {
  if (!skipped && ejectedName) {
    const p = gamePlayers.find(p => p.name === ejectedName);
    if (p) { p.eliminated = true; renderGamePlayerRow(); }
  }
  if (isSpectating) {
    if (skipped) {
      document.getElementById('spectate-status').textContent = 'Vote skipped — next clue round starting...';
    } else {
      document.getElementById('spectate-status').textContent = wasImpostor
        ? `${ejectedName} was voted out — they WERE the impostor! (${impostorsRemaining} remaining)`
        : `${ejectedName} was voted out — NOT the impostor. Game continues. (${impostorsRemaining} remaining)`;
    }
    return;
  }
  lastVoteWasGameOver = false;
  showScreen('screen-result');

  const stage = document.getElementById('eject-stage');
  const wrap = document.getElementById('eject-avatar-wrap');
  wrap.innerHTML = '';

  if (skipped) {
    stage.style.display = 'none';
    document.getElementById('result-title').textContent = 'Vote Skipped';
    document.getElementById('result-detail').textContent = 'No one was voted out. Back to discussion.';
    document.getElementById('impostors-remaining').textContent = `Impostors remaining: ${impostorsRemaining}`;
  } else {
    stage.style.display = 'block';
    wrap.appendChild(createAvatarEl(ejectedColor || '#888', 60));
    wrap.classList.remove('ejecting');
    void wrap.offsetWidth;
    wrap.classList.add('ejecting');
    playEjectSting();

    const iWasEjected = ejectedId === socket.id || (!!myName && ejectedName === myName);
    document.getElementById('result-title').textContent = iWasEjected ? 'You were voted out' : `${ejectedName} was voted out`;
    document.getElementById('result-detail').textContent = '...';
    document.getElementById('impostors-remaining').textContent = '';
    document.getElementById('btn-result-continue').style.display = 'none';
    setTimeout(() => {
      const who = iWasEjected ? 'You were' : `${ejectedName} was`;
      document.getElementById('result-detail').textContent = wasImpostor
        ? `${who} the IMPOSTOR!`
        : `${who} NOT the impostor.`;
      document.getElementById('impostors-remaining').textContent = `Impostors remaining: ${impostorsRemaining}`;
      if (iWasEjected && isSolo) {
        // Single player: the game ends by itself, "Back to Home" appears with the final result
      } else if (iWasEjected) {
        document.getElementById('btn-spectate-ejected').style.display = 'inline-block';
        document.getElementById('btn-home-ejected').style.display = 'inline-block';
      } else {
        document.getElementById('btn-result-continue').style.display = '';
        document.getElementById('btn-result-continue').textContent = 'Continue';
      }
    }, 2500);
    return;
  }
  document.getElementById('btn-result-continue').textContent = 'Continue';
});

socket.on('guess_result', ({ correct, attemptsLeft }) => {
  if (correct) {
    document.getElementById('guess-status').textContent = 'Correct!';
    document.getElementById('input-guess').disabled = true;
  } else if (attemptsLeft > 0) {
    document.getElementById('guess-status').textContent = `Wrong guess. ${attemptsLeft} guess${attemptsLeft === 1 ? '' : 'es'} left.`;
    document.getElementById('input-guess').value = '';
  } else {
    document.getElementById('guess-status').textContent = 'Wrong guess. No guesses left.';
    document.getElementById('input-guess').disabled = true;
  }
});

socket.on('game_over', ({ winner, reason, impostorNames, word, ejectedYou }) => {
  if (isSpectating) {
    const status = document.getElementById('spectate-status');
    status.textContent = (winner === 'civilians' ? 'Civilians Win! ' : 'Impostor Wins! ') + reason;
    status.style.color = winner === 'civilians' ? '#34d399' : '#f21717';
    return;
  }
  lastVoteWasGameOver = true;
  showScreen('screen-result');
  document.getElementById('eject-stage').style.display = 'none';
  document.getElementById('impostors-remaining').textContent = '';
  document.getElementById('btn-spectate-ejected').style.display = 'none';
  document.getElementById('btn-home-ejected').style.display = 'none';
  document.getElementById('result-title').textContent = ejectedYou
    ? 'You were voted out'
    : (winner === 'civilians' ? 'Civilians Win!' : 'Impostor Wins!');
  document.getElementById('result-detail').textContent =
    reason + (word ? ` The word was ${word.toUpperCase()}.` : '');

  const reveal = document.getElementById('impostor-reveal');
  if (impostorNames && impostorNames.length) {
    reveal.textContent = `The impostor${impostorNames.length > 1 ? 's' : ''}: ${impostorNames.join(', ')}`;
    reveal.style.display = 'block';
  } else {
    reveal.style.display = 'none';
  }

  document.getElementById('btn-result-continue').textContent = 'Back to Home';
  document.getElementById('btn-result-continue').style.display = 'inline-block';

  const onWinningTeam = (winner === 'impostor' && amIImpostor) || (winner === 'civilians' && !amIImpostor);
  if (onWinningTeam) playWin(); else playLose();
});

function playAgain() {
  socket.emit('play_again');
}

function continueAfterVote() {
  document.getElementById('btn-spectate-ejected').style.display = 'none';
  document.getElementById('btn-home-ejected').style.display = 'none';
  document.getElementById('impostor-reveal').style.display = 'none';
  if (lastVoteWasGameOver) {
    showScreen('screen-landing');
    hideChat();
    document.getElementById('qr-corner').style.display = 'none';
  } else {
    resetClueUI();
    showScreen('screen-game');
    socket.emit('start_next_round');
  }
}

socket.on('player_left', ({ name }) => {
  const hint = document.getElementById('game-hint');
  hint.textContent += `\n${name} has left the game.`;
});

// ---- Single player ----

let soloDifficulty = 'easy';
let soloPlayers = 5;
let soloImpostors = 1;

function setDifficulty(diff) {
  soloDifficulty = diff;
  ['easy', 'medium', 'hard'].forEach(d => {
    document.getElementById('diff-' + d).classList.toggle('active', d === diff);
  });
}

function changeSoloSetting(type, delta) {
  if (type === 'players') {
    soloPlayers = Math.min(10, Math.max(3, soloPlayers + delta));
    document.getElementById('solo-player-count').textContent = soloPlayers;
    const maxImp = Math.max(1, Math.floor(soloPlayers / 2) - 1) || 1;
    soloImpostors = Math.min(soloImpostors, maxImp);
    document.getElementById('solo-impostor-count').textContent = soloImpostors;
  } else {
    const maxImp = Math.max(1, Math.floor(soloPlayers / 2) - 1) || 1;
    soloImpostors = Math.min(maxImp, Math.max(1, soloImpostors + delta));
    document.getElementById('solo-impostor-count').textContent = soloImpostors;
  }
}

function startSolo() {
  socket.emit('start_solo', {
    name: getGuestName(),
    difficulty: soloDifficulty,
    botCount: soloPlayers - 1,
    impostorCount: soloImpostors
  });
}

// ---- Game browser ----

socket.on('rooms_list', (roomsList) => {
  renderGameBrowser(roomsList);
});

function renderGameBrowser(list) {
  const el = document.getElementById('game-browser-list');
  el.innerHTML = '';
  if (!list || !list.length) {
    el.innerHTML = '<p class="game-browser-empty">No active games.</p>';
    return;
  }
  list.forEach(r => {
    const div = document.createElement('div');
    div.className = 'room-entry ' + (r.started ? 'in-game' : 'lobby');
    const code = document.createElement('span');
    code.className = 'room-entry-code';
    code.textContent = 'Room ' + r.code;
    const info = document.createElement('span');
    info.className = 'room-entry-info';
    info.textContent = `${r.hostName ? r.hostName + ' · ' : ''}${r.playerCount} player${r.playerCount !== 1 ? 's' : ''} · ${r.started ? 'In progress' : 'Waiting to start'}`;
    const btn = document.createElement('button');
    if (!r.started) {
      btn.className = 'room-entry-btn join-btn';
      btn.textContent = 'Join';
      btn.onclick = () => quickJoin(r.code);
    } else {
      btn.className = 'room-entry-btn spectate-btn';
      btn.textContent = 'Spectate';
      btn.onclick = () => spectateRoom(r.code);
    }
    div.appendChild(code);
    div.appendChild(info);
    div.appendChild(btn);
    el.appendChild(div);
  });
}

function quickJoin(code) {
  showScreen('screen-name', 'join');
  document.getElementById('input-code').value = code;
}

// ---- Spectate ----

let isSpectating = false;
let myRoomCode = '';

function spectateRoom(code) {
  socket.emit('spectate_room', { code });
}

function spectateAfterEjection() {
  document.getElementById('btn-spectate-ejected').style.display = 'none';
  document.getElementById('btn-home-ejected').style.display = 'none';
  socket.emit('spectate_room', { code: myRoomCode });
}

socket.on('spectate_started', ({ word, impostors, clues }) => {
  isSpectating = true;
  showScreen('screen-spectate');
  document.getElementById('spectate-word').textContent = word.toUpperCase();
  document.getElementById('spectate-impostors').textContent = `Impostors: ${impostors.join(', ')}`;
  document.getElementById('spectate-status').textContent = '';
  document.getElementById('spectate-status').style.color = '#b9aed1';
  document.getElementById('spectate-turn-label').textContent = '';
  document.getElementById('spectate-timer').textContent = '';
  const cl = document.getElementById('spectate-clue-list');
  cl.innerHTML = '';
  (clues || []).forEach(c => {
    const li = document.createElement('li');
    li.textContent = c.word ? `${c.name}: ${c.word}` : `${c.name}: (no answer)`;
    cl.appendChild(li);
  });
});

socket.on('spectate_error', (msg) => {
  const err = document.getElementById('game-browser-error');
  err.textContent = msg;
  setTimeout(() => { err.textContent = ''; }, 3000);
});

function stopSpectating() {
  isSpectating = false;
  socket.emit('leave_spectate');
  clearInterval(clueTimerInterval);
  showScreen('screen-landing');
}

function leaveGame() {
  socket.emit('leave_room');
  hideChat();
  clearInterval(clueTimerInterval);
  document.getElementById('qr-corner').style.display = 'none';
  showScreen('screen-landing');
}

socket.on('signup_success', ({ username }) => {
  localStorage.setItem('guestName', username);
  localStorage.setItem('isAccount', 'true');
  accountLoggedIn = true;
  document.getElementById('guest-name').textContent = username;
  showScreen('screen-landing');
  showStatsPanel();
});

socket.on('signup_error', (msg) => {
  document.getElementById('err-signup').textContent = msg;
});

socket.on('login_success', ({ username }) => {
  localStorage.setItem('guestName', username);
  localStorage.setItem('isAccount', 'true');
  accountLoggedIn = true;
  document.getElementById('guest-name').textContent = username;
  showScreen('screen-landing');
  showStatsPanel();
});

socket.on('login_error', (msg) => {
  document.getElementById('err-login').textContent = msg;
});

socket.on('error', (msg) => {
  const nameErr = document.getElementById('err-name');
  const lobbyErr = document.getElementById('err-lobby');
  if (document.getElementById('screen-name').classList.contains('active')) nameErr.textContent = msg;
  else lobbyErr.textContent = msg;
});
