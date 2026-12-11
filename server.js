const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { MongoClient } = require('mongodb');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function statsPageHtml(data) {
  const rows = [
    ['Players online now', data.onlineNow],
    ['Unique visitors', data.uniqueVisitors],
    ['Registered accounts', data.totalAccounts],
    ['Multiplayer games played', data.totalGamesPlayed],
    ['Solo games played', data.totalSoloGames],
  ].map(([label, value]) => `<li><span>${label}</span><strong>${value}</strong></li>`).join('');
  const players = data.topPlayers.length
    ? data.topPlayers.map((p, i) => {
        const wr = p.gamesPlayed ? Math.round((p.wins / p.gamesPlayed) * 100) : 0;
        return `<li><span class="rank">#${i + 1}</span><span class="name">${escapeHtml(p.name)}</span><span class="rec">${p.wins}W / ${p.gamesPlayed}G</span><strong>${wr}%</strong></li>`;
      }).join('')
    : '<li class="empty">No games played yet.</li>';
  const accountsSection = data.accounts
    ? `<h2>Registered Accounts (${data.accounts.length})</h2><ul>${
        data.accounts.length
          ? data.accounts.map(n => `<li><span class="name">${escapeHtml(n)}</span></li>`).join('')
          : '<li class="empty">No accounts yet.</li>'
      }</ul>`
    : '';
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Impostor Stats</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{min-height:100vh;color:#f0f0f0;font-family:'Segoe UI',sans-serif;padding:32px 16px;
background:radial-gradient(circle at 15% 20%,rgba(242,23,23,.25),transparent 40%),radial-gradient(circle at 85% 15%,rgba(117,219,244,.25),transparent 40%),radial-gradient(circle at 90% 80%,rgba(168,85,247,.2),transparent 40%),linear-gradient(135deg,#0d0d1a,#161023 60%,#1a0d1f);background-attachment:fixed}
.wrap{max-width:480px;margin:0 auto}
h1{text-align:center;font-size:2.4rem;font-weight:900;letter-spacing:4px;text-transform:uppercase;margin-bottom:24px;
background:linear-gradient(90deg,#f21717,#ffde2a,#75dbf4,#a855f7,#f21717);background-size:400% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:shift 4s linear infinite}
@keyframes shift{to{background-position:100% 50%}}
h2{color:#75dbf4;font-size:1rem;letter-spacing:1px;text-transform:uppercase;margin:24px 0 10px}
ul{list-style:none;display:flex;flex-direction:column;gap:8px}
li{display:flex;align-items:center;gap:10px;background:rgba(28,22,38,.85);border:1px solid #3a2f4d;border-left:4px solid #75dbf4;border-radius:10px;padding:12px 16px}
li:nth-child(5n+1){border-left-color:#f21717}li:nth-child(5n+2){border-left-color:#ffde2a}li:nth-child(5n+3){border-left-color:#34d399}li:nth-child(5n+4){border-left-color:#a855f7}li:nth-child(5n+5){border-left-color:#fb923c}
li span:first-child{flex:1;color:#b9aed1}
li strong{color:#ffde2a;font-size:1.1rem}
.rank{flex:0 0 auto!important;min-width:32px;color:#75dbf4!important;font-weight:700}
.name{flex:1;color:#f0f0f0;font-weight:600}
.rec{color:#b9aed1;font-size:.8rem}
.empty{justify-content:center;color:#b9aed1}
a{display:block;text-align:center;margin-top:28px;color:#75dbf4;text-decoration:none}
</style></head><body><div class="wrap">
<h1>Impostor Stats</h1>
<h2>Overview</h2><ul>${rows}</ul>
<h2>Top Players</h2><ul>${players}</ul>
${accountsSection}
<a href="/">&larr; Back to the game</a>
</div></body></html>`;
}

app.get('/api/stats', (req, res) => {
  const data = {
    totalGamesPlayed,
    totalSoloGames,
    uniqueVisitors: Object.keys(visitors).length,
    onlineNow: io.engine.clientsCount,
    totalAccounts: Object.keys(users).length,
    topPlayers: Object.entries(stats)
      .sort(([, a], [, b]) => b.wins - a.wins)
      .slice(0, 10)
      .map(([name, s]) => ({ name, ...s }))
  };
  // Usernames may be real emails, so only the owner (with the secret) sees them
  const secret = process.env.RESET_SECRET;
  if (secret && req.query.secret === secret) data.accounts = Object.keys(users).sort();
  // Browsers get a styled page; fetch() calls (leaderboard) and ?format=json get JSON
  if (req.query.format !== 'json' && (req.headers.accept || '').includes('text/html')) {
    return res.send(statsPageHtml(data));
  }
  res.json(data);
});

app.get('/api/reset-stats', (req, res) => {
  const secret = process.env.RESET_SECRET;
  if (!secret || req.query.secret !== secret) return res.status(403).send('Forbidden');
  for (const k of Object.keys(stats)) delete stats[k];
  totalGamesPlayed = 0;
  saveData();
  if (db) {
    db.collection('stats').deleteMany({}).catch(console.error);
    db.collection('meta').updateOne({ _id: 'global' }, { $set: { totalGamesPlayed: 0 } }, { upsert: true }).catch(console.error);
  }
  res.send('Stats reset successfully!');
});

const WORD_LIST = [
  'apple', 'guitar', 'elephant', 'coffee', 'mountain', 'bicycle',
  'umbrella', 'diamond', 'volcano', 'library', 'submarine', 'rainbow',
  'cactus', 'penguin', 'lighthouse', 'astronaut', 'tornado', 'jellyfish',
  'lantern', 'compass', 'hammock', 'parachute', 'telescope', 'waterfall'
];

const WORD_HINTS = {
  apple:      ['fruit','red','tree','juice','sweet','pie','orchard','seed'],
  guitar:     ['music','strings','instrument','strum','band','rock','tune','chord'],
  elephant:   ['animal','trunk','large','grey','tusk','safari','heavy','memory'],
  coffee:     ['drink','hot','beans','caffeine','morning','mug','bitter','espresso'],
  mountain:   ['tall','peak','climb','snow','rocky','hiking','altitude','summit'],
  bicycle:    ['wheels','pedal','ride','chain','bike','cycle','transport','handlebar'],
  umbrella:   ['rain','shelter','cover','weather','open','handle','fold','protection'],
  diamond:    ['gem','sparkle','shiny','ring','hard','carbon','precious','clear'],
  volcano:    ['lava','erupt','fire','molten','rock','island','hot','magma'],
  library:    ['books','read','quiet','shelves','study','knowledge','borrow','catalog'],
  submarine:  ['underwater','vessel','ocean','deep','torpedo','dive','naval','crew'],
  rainbow:    ['colors','arch','rain','sky','spectrum','light','prism','bright'],
  cactus:     ['desert','spiky','dry','plant','sand','green','water','thorns'],
  penguin:    ['bird','cold','ice','waddle','flippers','tuxedo','arctic','swim'],
  lighthouse: ['beacon','coast','light','tower','sailor','warning','sea','shore'],
  astronaut:  ['space','rocket','suit','moon','orbit','nasa','float','stars'],
  tornado:    ['wind','spin','storm','funnel','weather','twist','destroy','fast'],
  jellyfish:  ['ocean','sting','tentacles','transparent','float','sea','gel','swim'],
  lantern:    ['light','glow','flame','dark','carry','candle','warm','night'],
  compass:    ['direction','north','navigate','needle','map','point','travel','magnetic'],
  hammock:    ['swing','relax','rest','hang','outdoor','nap','trees','rope'],
  parachute:  ['fall','sky','jump','float','silk','slow','plane','air'],
  telescope:  ['stars','see','far','lens','sky','zoom','observe','moon'],
  waterfall:  ['water','fall','crash','river','mist','cliff','nature','splash']
};

const BOT_NAMES = ['Aria','Blake','Casey','Dana','Eli','Fern','Gray','Haze','Indra','Juno','Kael','Luma'];

const WORD_CATEGORIES = {
  nature:  ['mountain', 'volcano', 'rainbow', 'cactus', 'waterfall', 'tornado'],
  animals: ['elephant', 'penguin', 'jellyfish'],
  objects: ['guitar', 'bicycle', 'umbrella', 'diamond', 'lantern', 'compass', 'hammock', 'parachute', 'telescope', 'submarine'],
  misc:    ['apple', 'coffee', 'library', 'astronaut', 'lighthouse'],
};

function pickWord(room) {
  if (room.customWord) return room.customWord;
  const pool = (room.category && WORD_CATEGORIES[room.category]) || WORD_LIST;
  return pool[Math.floor(Math.random() * pool.length)];
}

const AVATAR_COLORS = ['#c51111','#132ed1','#117f2d','#ed54ba','#ef7d0d','#f5f557','#3f474e','#d6e0f0','#6b2fbb','#71491e','#38fedc','#50ef39'];
function randomColor() {
  return AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
}

// rooms[code] = { host, players, started, word, impostorIds, impostorCount, votingActive, votes, guessAttempts, gameOver, clueOrder, clueIndex, clues, cluePhaseActive, clueTimeout, waitingForNextRound, isSolo, difficulty }
const rooms = {};

// stats[name] = { gamesPlayed, wins, impostorGames, impostorWins, civilianGames, civilianWins }
const stats = {};

function emptyStats() {
  return { gamesPlayed: 0, wins: 0, impostorGames: 0, impostorWins: 0, civilianGames: 0, civilianWins: 0, currentStreak: 0, bestStreak: 0 };
}

function maxImpostors(playerCount) {
  return Math.max(1, Math.floor(playerCount / 2) - 1) || 1;
}

const BANNED_WORDS = [
  'fuck', 'shit', 'bitch', 'asshole', 'ass', 'bastard', 'cunt', 'dick',
  'piss', 'slut', 'whore', 'fag', 'faggot', 'nigger', 'nigga', 'retard'
];
const BANNED_REGEX = new RegExp(`\\b(${BANNED_WORDS.join('|')})\\b`, 'i');

function containsProfanity(text) {
  return BANNED_REGEX.test(text);
}

const users = {};

// ---- Persistence ----

const DATA_DIR = path.join(__dirname, 'data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const STATS_FILE = path.join(DATA_DIR, 'stats.json');
const VISITORS_FILE = path.join(DATA_DIR, 'visitors.json');
let totalGamesPlayed = 0;
let totalSoloGames = 0;
const visitors = {}; // visitorId -> first-seen timestamp
let db = null;

function registerVisitor(id) {
  if (typeof id !== 'string' || !/^[\w-]{8,64}$/.test(id) || visitors[id]) return;
  visitors[id] = Date.now();
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(VISITORS_FILE, JSON.stringify(visitors), 'utf8');
  } catch (e) { console.error('Visitor file save failed:', e.message); }
  if (db) db.collection('visitors').updateOne({ _id: id }, { $setOnInsert: { firstSeen: visitors[id] } }, { upsert: true }).catch(console.error);
}

function saveData() {
  // File backup (always, fire-and-forget errors)
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(USERS_FILE, JSON.stringify(users), 'utf8');
    fs.writeFileSync(STATS_FILE, JSON.stringify({ stats, totalGamesPlayed, totalSoloGames }), 'utf8');
  } catch (e) { console.error('File save failed:', e.message); }
  // MongoDB (fire-and-forget)
  if (db) {
    const uops = Object.entries(users).map(([name, u]) => ({
      updateOne: { filter: { _id: name }, update: { $set: u }, upsert: true }
    }));
    if (uops.length) db.collection('users').bulkWrite(uops).catch(console.error);
    const sops = Object.entries(stats).map(([name, s]) => ({
      updateOne: { filter: { _id: name }, update: { $set: s }, upsert: true }
    }));
    if (sops.length) db.collection('stats').bulkWrite(sops).catch(console.error);
    db.collection('meta').updateOne({ _id: 'global' }, { $set: { totalGamesPlayed, totalSoloGames } }, { upsert: true }).catch(console.error);
  }
}

async function connectDB() {
  const uri = process.env.MONGODB_URI;
  if (!uri) { console.log('No MONGODB_URI set — using file storage'); return; }
  try {
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
    await client.connect();
    db = client.db('impostor');
    for (const u of await db.collection('users').find({}).toArray()) {
      users[u._id] = { salt: u.salt, hash: u.hash };
    }
    for (const s of await db.collection('stats').find({}).toArray()) {
      const { _id, ...rest } = s;
      stats[_id] = rest;
    }
    const meta = await db.collection('meta').findOne({ _id: 'global' });
    if (meta && meta.totalGamesPlayed) totalGamesPlayed = meta.totalGamesPlayed;
    if (meta && meta.totalSoloGames) totalSoloGames = meta.totalSoloGames;
    for (const v of await db.collection('visitors').find({}).toArray()) visitors[v._id] = v.firstSeen;
    console.log(`MongoDB: ${Object.keys(users).length} accounts, ${totalGamesPlayed} total games`);
  } catch (e) {
    console.error('MongoDB connection failed, falling back to files:', e.message);
    db = null;
  }
}

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function makeCode() {
  let code;
  do { code = String(Math.floor(10000 + Math.random() * 90000)); }
  while (rooms[code]);
  return code;
}

function publicRoomsList() {
  return Object.entries(rooms)
    .filter(([, room]) => !room.gameOver && !room.isSolo)
    .map(([code, room]) => ({
      code,
      playerCount: room.players.filter(p => !p.isBot).length,
      started: room.started,
      hostName: room.players.find(p => p.id === room.host)?.name || ''
    }))
    .filter(r => r.playerCount > 0);
}

function broadcastRoomsList() {
  io.to('lobby_browser').emit('rooms_list', publicRoomsList());
}

// ---- Stats / game end ----

function recordGameResult(room, winner) {
  room.players.forEach(p => {
    if (p.isBot) return;
    if (!stats[p.name]) stats[p.name] = emptyStats();
    const s = stats[p.name];
    const wasImpostor = room.impostorIds.includes(p.id);
    s.gamesPlayed++;
    const won = wasImpostor ? winner === 'impostor' : winner === 'civilians';
    if (won) {
      s.wins++;
      s.currentStreak = (s.currentStreak || 0) + 1;
      s.bestStreak = Math.max(s.bestStreak || 0, s.currentStreak);
    } else {
      s.currentStreak = 0;
    }
    if (wasImpostor) { s.impostorGames++; if (won) s.impostorWins++; }
    else { s.civilianGames++; if (won) s.civilianWins++; }
    io.to(p.id).emit('stats_update', s);
  });
  saveData();
}

function endGame(code, winner, reason, extra) {
  const room = rooms[code];
  if (!room) return;
  room.gameOver = true;
  if (room.isSolo) totalSoloGames++;
  else totalGamesPlayed++;
  const impostorNames = room.impostorIds.map(id => room.players.find(p => p.id === id)?.name).filter(Boolean);
  io.to(code).emit('game_over', { winner, reason, impostorNames, word: room.word, ...extra });
  recordGameResult(room, winner);
  broadcastRoomsList();
}

// ---- Bot logic ----

const ALL_HINT_WORDS = Array.from(new Set(Object.values(WORD_HINTS).flat()));
const GENERIC_WORDS = [
  'thing','stuff','item','object','common','typical','nice','basic','special','interesting',
  'important','valuable','unique','familiar','popular','known','useful','classic','simple','random'
];

// `used` tracks every word said by anyone (human or bot) for the whole game, not just this round,
// so bots never repeat a clue someone already gave earlier in the same game.
function getBotClue(botId, room) {
  const used = room.usedWords || new Set();
  const pickFrom = (pool) => {
    const avail = pool.filter(w => !used.has(w.toLowerCase()));
    return avail.length ? avail[Math.floor(Math.random() * avail.length)] : null;
  };

  const hints = (WORD_HINTS[room.word] || []).slice();
  const diff = room.difficulty || 'medium';
  const isImpostor = room.impostorIds.includes(botId);

  if (isImpostor) {
    // Never fall back to the real word's own hints — that would leak it.
    const hintsLower = hints.map(h => h.toLowerCase());
    const safePool = ALL_HINT_WORDS.filter(w => !hintsLower.includes(w.toLowerCase()));
    let word = null;
    if (diff !== 'easy') {
      const randWord = WORD_LIST[Math.floor(Math.random() * WORD_LIST.length)];
      word = pickFrom(WORD_HINTS[randWord] || ['interesting']);
    } else {
      word = pickFrom(GENERIC_WORDS);
    }
    if (!word) word = pickFrom(safePool);
    if (!word) word = pickFrom(GENERIC_WORDS);
    return word || `idea${room.clues.length + 1}`;
  }

  let word = null;
  if (diff === 'hard')   word = pickFrom(hints.slice(0, Math.min(3, hints.length)));
  else if (diff === 'medium') word = pickFrom(hints);
  else {
    if (Math.random() < 0.45) word = pickFrom(GENERIC_WORDS);
    if (!word) word = pickFrom([hints[hints.length - 1]]);
  }
  if (!word) word = pickFrom(hints);
  if (!word) word = pickFrom(ALL_HINT_WORDS);
  if (!word) word = pickFrom(GENERIC_WORDS);
  return word || `clue${room.clues.length + 1}`;
}

function getBotVoteTarget(botId, room) {
  const diff = room.difficulty || 'medium';
  const alive = room.players.filter(p => !p.eliminated && p.id !== botId);
  const isImpostor = room.impostorIds.includes(botId);

  if (isImpostor) {
    const civilians = alive.filter(p => !room.impostorIds.includes(p.id));
    return civilians.length ? civilians[Math.floor(Math.random() * civilians.length)].id : 'skip';
  }

  const accuracy = diff === 'hard' ? 0.80 : diff === 'medium' ? 0.55 : 0.30;
  if (Math.random() < accuracy) {
    const hints = (WORD_HINTS[room.word] || []).map(h => h.toLowerCase());
    const suspects = room.clues.filter(c =>
      alive.find(p => p.id === c.id) && !hints.includes((c.word || '').toLowerCase())
    );
    if (suspects.length) {
      return suspects[Math.floor(Math.random() * suspects.length)].id;
    }
  }
  return alive.length ? alive[Math.floor(Math.random() * alive.length)].id : 'skip';
}

// ---- Vote finalization ----

function checkVoteComplete(code) {
  const room = rooms[code];
  if (!room || !room.votingActive) return;
  const alive = room.players.filter(p => !p.eliminated);
  if (Object.keys(room.votes).length < alive.length) return;
  finalizeVotes(code);
}

function startVoting(code) {
  const room = rooms[code];
  if (!room || room.gameOver || room.votingActive) return;
  room.votingActive = true;
  room.votes = {};
  const alive = room.players.filter(p => !p.eliminated);
  io.to(code).emit('voting_started', { players: alive.map(p => ({ id: p.id, name: p.name })) });

  if (room.isSolo) {
    alive.filter(p => p.isBot).forEach(bot => {
      const delay = 1500 + Math.random() * 2500;
      setTimeout(() => {
        if (!room.votingActive || room.votes[bot.id]) return;
        room.votes[bot.id] = getBotVoteTarget(bot.id, room);
        checkVoteComplete(code);
      }, delay);
    });
  }
}

function finalizeVotes(code) {
  const room = rooms[code];
  if (!room) return;
  room.votingActive = false;

  const tally = {};
  Object.values(room.votes).forEach(t => { tally[t] = (tally[t] || 0) + 1; });
  let winner = 'skip';
  let topCount = tally['skip'] || 0;
  let tied = false;
  for (const [t, count] of Object.entries(tally)) {
    if (t === 'skip') continue;
    if (count > topCount) { winner = t; topCount = count; tied = false; }
    else if (count === topCount) { tied = true; }
  }

  const impostorsRemainingNow = () => room.impostorIds.filter(id => {
    const p = room.players.find(pl => pl.id === id);
    return p && !p.eliminated;
  }).length;

  if (winner === 'skip' || tied) {
    room.waitingForNextRound = true;
    io.to(code).emit('vote_result', { skipped: true, impostorsRemaining: impostorsRemainingNow() });
    return;
  }

  const ejected = room.players.find(p => p.id === winner);
  ejected.eliminated = true;
  const wasImpostor = room.impostorIds.includes(ejected.id);
  const remaining = impostorsRemainingNow();
  io.to(code).emit('vote_result', {
    skipped: false, ejectedName: ejected.name, ejectedColor: ejected.color, ejectedId: ejected.id,
    wasImpostor, impostorsRemaining: remaining, isSolo: !!room.isSolo
  });

  // Single player: bots can't carry on without the human, so being voted out ends the game
  if (room.isSolo && !ejected.isBot) {
    setTimeout(() => {
      endGame(code, wasImpostor ? 'civilians' : 'impostor', 'You were voted out.', { ejectedYou: true });
    }, 3200); // let the ejection animation play first
    return;
  }

  if (remaining === 0) {
    endGame(code, 'civilians', 'All impostors were voted out.');
    return;
  }

  const aliveCiviliansLeft = room.players.filter(p => !p.eliminated && !room.impostorIds.includes(p.id)).length;
  if (aliveCiviliansLeft === 0) {
    endGame(code, 'impostor', 'All civilians have been eliminated.');
    return;
  }
  // Impostors equal or outnumber civilians (e.g. 1 impostor vs 1 civilian): they can't be outvoted
  if (aliveCiviliansLeft <= remaining) {
    endGame(code, 'impostor', 'Only impostors and too few civilians remain.');
    return;
  }

  room.waitingForNextRound = true;
}

// After a player leaves mid-game, end it if one side can no longer lose. Returns true if the game ended.
function checkWinAfterLeave(code) {
  const room = rooms[code];
  if (!room || !room.started || room.gameOver) return false;
  const alive = room.players.filter(p => !p.eliminated);
  const impostors = alive.filter(p => room.impostorIds.includes(p.id)).length;
  const civilians = alive.length - impostors;
  let winner = null, reason = '';
  if (impostors === 0) { winner = 'civilians'; reason = 'All impostors have left or been voted out.'; }
  else if (civilians <= impostors) { winner = 'impostor'; reason = 'Only impostors and too few civilians remain.'; }
  if (!winner) return false;
  clearTimeout(room.clueTimeout);
  room.cluePhaseActive = false;
  room.votingActive = false;
  endGame(code, winner, reason);
  return true;
}

// ---- Clue phase ----

const CLUE_SECONDS = 30;

function startCluePhase(code) {
  const room = rooms[code];
  const alive = room.players.filter(p => !p.eliminated);
  const order = [...alive].sort(() => Math.random() - 0.5).map(p => p.id);

  if (order.length && room.impostorIds.includes(order[0])) {
    const swapIndex = order.findIndex(id => !room.impostorIds.includes(id));
    if (swapIndex > 0) [order[0], order[swapIndex]] = [order[swapIndex], order[0]];
  }

  room.clueOrder = order;
  room.clueIndex = 0;
  room.clues = [];
  room.cluePhaseActive = true;
  advanceClueTurn(code);
}

function advanceClueTurn(code) {
  const room = rooms[code];
  if (!room || !room.cluePhaseActive) return;

  if (room.clueIndex >= room.clueOrder.length) {
    room.cluePhaseActive = false;
    io.to(code).emit('clue_phase_complete', { autoVote: !!room.isSolo });
    // Single player: no "Call Vote" button, voting starts by itself
    if (room.isSolo) setTimeout(() => startVoting(code), 2000);
    return;
  }

  const playerId = room.clueOrder[room.clueIndex];
  const player = room.players.find(p => p.id === playerId);
  if (!player || player.eliminated) {
    room.clueIndex++;
    return advanceClueTurn(code);
  }

  io.to(code).emit('clue_turn', { playerId, name: player.name, seconds: player.isBot ? 4 : CLUE_SECONDS });
  clearTimeout(room.clueTimeout);

  if (player.isBot) {
    const delay = 2000 + Math.random() * 2000;
    room.clueTimeout = setTimeout(() => {
      if (!room.cluePhaseActive || room.clueOrder[room.clueIndex] !== playerId) return;
      const word = getBotClue(playerId, room);
      room.clues.push({ id: playerId, name: player.name, word });
      if (word) (room.usedWords || (room.usedWords = new Set())).add(word.toLowerCase());
      io.to(code).emit('clue_submitted', { name: player.name, word, clueIndex: room.clues.length - 1 });
      room.clueIndex++;
      advanceClueTurn(code);
    }, delay);
  } else {
    room.clueTimeout = setTimeout(() => {
      room.clues.push({ id: playerId, name: player.name, word: null });
      io.to(code).emit('clue_submitted', { name: player.name, word: null, clueIndex: room.clues.length - 1 });
      room.clueIndex++;
      advanceClueTurn(code);
    }, CLUE_SECONDS * 1000);
  }
}

// ---- Socket handlers ----

io.on('connection', (socket) => {
  io.emit('online_count', io.engine.clientsCount);

  socket.on('hello', ({ visitorId } = {}) => registerVisitor(visitorId));

  socket.on('join_lobby_browser', () => {
    socket.join('lobby_browser');
    socket.emit('rooms_list', publicRoomsList());
  });

  socket.on('get_stats', ({ name }) => {
    socket.emit('stats_update', stats[name] || emptyStats());
  });

  socket.on('spectate_room', ({ code }) => {
    const room = rooms[code];
    if (!room || !room.started || room.gameOver) {
      return socket.emit('spectate_error', 'This game is not available to spectate.');
    }
    socket.join(code);
    socket.data.spectating = code;
    socket.emit('spectate_started', {
      word: room.word,
      impostors: room.impostorIds.map(id => room.players.find(p => p.id === id)?.name).filter(Boolean),
      clues: room.clues || [],
      players: room.players.filter(p => !p.eliminated).map(p => p.name)
    });
  });

  socket.on('leave_spectate', () => {
    const code = socket.data.spectating;
    if (!code) return;
    socket.leave(code);
    delete socket.data.spectating;
  });

  socket.on('signup', ({ username, password }) => {
    username = (username || '').trim();
    password = password || '';
    if (!username || !password) return socket.emit('signup_error', 'Username and password required.');
    if (users[username]) return socket.emit('signup_error', 'Username already taken.');
    const salt = crypto.randomBytes(16).toString('hex');
    users[username] = { salt, hash: hashPassword(password, salt) };
    saveData();
    socket.emit('signup_success', { username });
  });

  socket.on('login', ({ username, password }) => {
    username = (username || '').trim();
    password = password || '';
    const user = users[username];
    if (!user || hashPassword(password, user.salt) !== user.hash) {
      return socket.emit('login_error', 'Invalid username or password.');
    }
    socket.emit('login_success', { username });
  });

  socket.on('create_room', ({ name }) => {
    const code = makeCode();
    rooms[code] = {
      host: socket.id,
      players: [{ id: socket.id, name, color: randomColor() }],
      started: false, word: null, impostorIds: [], impostorCount: 1,
      category: '', customWord: ''
    };
    socket.join(code);
    socket.data.room = code;
    socket.data.name = name;
    socket.emit('room_created', { code });
    io.to(code).emit('lobby_update', lobbyState(code));
    broadcastRoomsList();
  });

  socket.on('join_room', ({ name, code }) => {
    const room = rooms[code];
    if (!room) return socket.emit('error', 'Room not found.');
    if (room.started) return socket.emit('error', 'Game already started.');
    if (room.players.find(p => p.name === name)) return socket.emit('error', 'Name already taken in this room.');
    room.players.push({ id: socket.id, name, color: randomColor() });
    socket.join(code);
    socket.data.room = code;
    socket.data.name = name;
    socket.emit('room_joined', { code });
    io.to(code).emit('lobby_update', lobbyState(code));
    broadcastRoomsList();
  });

  socket.on('set_impostor_count', ({ count }) => {
    const code = socket.data.room;
    const room = rooms[code];
    if (!room || room.host !== socket.id || room.started) return;
    const max = maxImpostors(room.players.length);
    count = Math.min(max, Math.max(1, Math.floor(count) || 1));
    room.impostorCount = count;
    io.to(code).emit('lobby_update', lobbyState(code));
  });

  socket.on('set_category', ({ category }) => {
    const code = socket.data.room;
    const room = rooms[code];
    if (!room || room.host !== socket.id || room.started) return;
    room.category = WORD_CATEGORIES[category] ? category : '';
    room.customWord = '';
  });

  socket.on('set_custom_word', ({ word }) => {
    const code = socket.data.room;
    const room = rooms[code];
    if (!room || room.host !== socket.id || room.started) return;
    room.customWord = (word || '').trim().slice(0, 20).toLowerCase();
  });

  socket.on('react_clue', ({ clueIndex, emoji }) => {
    const code = socket.data.room;
    const room = rooms[code];
    if (!room || !['😂','🤔','😮'].includes(emoji)) return;
    const player = room.players.find(p => p.id === socket.id);
    if (!player) return;
    io.to(code).emit('clue_reaction', { playerName: player.name, clueIndex, emoji });
  });

  socket.on('start_game', () => {
    const code = socket.data.room;
    const room = rooms[code];
    if (!room || room.host !== socket.id) return;
    if (room.players.length < 3) return socket.emit('error', 'Need at least 3 players to start.');
    room.started = true;
    room.word = pickWord(room);

    const count = Math.min(room.impostorCount || 1, maxImpostors(room.players.length));
    const shuffled = [...room.players].sort(() => Math.random() - 0.5);
    room.impostorIds = shuffled.slice(0, count).map(p => p.id);

    room.players.forEach(p => { p.eliminated = false; });
    room.votingActive = false;
    room.votes = {};
    room.guessAttempts = {};
    room.gameOver = false;
    room.usedWords = new Set();

    room.players.forEach(p => {
      const isImpostor = room.impostorIds.includes(p.id);
      io.to(p.id).emit('game_started', {
        word: isImpostor ? null : room.word,
        isImpostor,
        fellowImpostors: isImpostor ? room.impostorIds.filter(id => id !== p.id).map(id => room.players.find(pl => pl.id === id)?.name) : [],
        players: room.players.map(pl => ({ id: pl.id, name: pl.name, color: pl.color }))
      });
    });

    startCluePhase(code);
    broadcastRoomsList();
  });

  socket.on('play_again', () => {
    const code = socket.data.room;
    const room = rooms[code];
    if (!room || !room.gameOver) return;
    if (!room.isSolo && room.host !== socket.id) return;

    room.word = WORD_LIST[Math.floor(Math.random() * WORD_LIST.length)];
    const count = Math.min(room.impostorCount || 1, maxImpostors(room.players.length));
    const shuffled = [...room.players].sort(() => Math.random() - 0.5);
    room.impostorIds = shuffled.slice(0, count).map(p => p.id);

    room.players.forEach(p => { p.eliminated = false; });
    room.votingActive = false;
    room.votes = {};
    room.guessAttempts = {};
    room.gameOver = false;
    room.waitingForNextRound = false;
    room.usedWords = new Set();

    room.players.forEach(p => {
      if (p.isBot) return;
      const isImpostor = room.impostorIds.includes(p.id);
      io.to(p.id).emit('game_started', {
        word: isImpostor ? null : room.word,
        isImpostor,
        fellowImpostors: isImpostor ? room.impostorIds.filter(id => id !== p.id).map(id => room.players.find(pl => pl.id === id)?.name) : [],
        players: room.players.map(pl => ({ id: pl.id, name: pl.name, color: pl.color }))
      });
    });

    startCluePhase(code);
    if (!room.isSolo) broadcastRoomsList();
  });

  // ---- Single player ----

  socket.on('start_solo', ({ name, color, difficulty, botCount, impostorCount }) => {
    difficulty = ['easy', 'medium', 'hard'].includes(difficulty) ? difficulty : 'medium';
    botCount = Math.min(9, Math.max(2, Math.floor(botCount) || 4));
    const playerName = (name || 'You').trim().slice(0, 16) || 'You';

    const shuffledBotNames = [...BOT_NAMES].sort(() => Math.random() - 0.5).slice(0, botCount);
    const players = [{ id: socket.id, name: playerName, color: randomColor(), isBot: false }];
    shuffledBotNames.forEach((bName, i) => {
      players.push({ id: `bot_${i}_${Date.now()}`, name: bName, color: randomColor(), isBot: true, eliminated: false });
    });

    const maxImp = maxImpostors(players.length);
    const impCount = Math.min(Math.max(1, Math.floor(impostorCount) || 1), maxImp);
    const word = pickWord({ customWord: '', category: '' });

    const shuffledForImpostors = [...players].sort(() => Math.random() - 0.5);
    const impostorIds = shuffledForImpostors.slice(0, impCount).map(p => p.id);

    const code = makeCode();
    rooms[code] = {
      host: socket.id, players, started: true, gameOver: false,
      word, impostorIds, impostorCount: impCount,
      votingActive: false, votes: {}, guessAttempts: {}, usedWords: new Set(),
      clueOrder: [], clueIndex: 0, clues: [], cluePhaseActive: false,
      waitingForNextRound: false, isSolo: true, difficulty
    };

    socket.join(code);
    socket.data.room = code;
    socket.data.name = playerName;

    const isImpostor = impostorIds.includes(socket.id);
    const fellowImpostors = isImpostor
      ? impostorIds.filter(id => id !== socket.id).map(id => players.find(p => p.id === id)?.name).filter(Boolean)
      : [];

    socket.emit('game_started', {
      word: isImpostor ? null : word,
      isImpostor,
      fellowImpostors,
      players: players.map(p => ({ id: p.id, name: p.name, color: p.color }))
    });

    startCluePhase(code);
  });

  // ---- Clue submission ----

  socket.on('submit_clue', ({ word }) => {
    const code = socket.data.room;
    const room = rooms[code];
    if (!room || !room.cluePhaseActive) return;
    const currentId = room.clueOrder[room.clueIndex];
    if (socket.id !== currentId) return;
    clearTimeout(room.clueTimeout);
    word = (word || '').trim().slice(0, 30);
    if (containsProfanity(word)) word = '';
    const player = room.players.find(p => p.id === socket.id);
    room.clues.push({ id: socket.id, name: player.name, word: word || null });
    if (word) (room.usedWords || (room.usedWords = new Set())).add(word.toLowerCase());
    io.to(code).emit('clue_submitted', { name: player.name, word: word || null, clueIndex: room.clues.length - 1 });
    room.clueIndex++;
    advanceClueTurn(code);
  });

  // ---- Voting ----

  socket.on('call_vote', () => {
    const code = socket.data.room;
    const room = rooms[code];
    if (!room || !room.started || room.gameOver || room.votingActive || room.cluePhaseActive) return;
    const caller = room.players.find(p => p.id === socket.id);
    if (!caller || caller.eliminated) return;
    startVoting(code);
  });

  socket.on('cast_vote', ({ target }) => {
    const code = socket.data.room;
    const room = rooms[code];
    if (!room || !room.votingActive) return;
    const voter = room.players.find(p => p.id === socket.id);
    if (!voter || voter.eliminated || room.votes[socket.id]) return;
    room.votes[socket.id] = target;
    checkVoteComplete(code);
  });

  socket.on('start_next_round', () => {
    const code = socket.data.room;
    const room = rooms[code];
    if (!room || !room.waitingForNextRound) return;
    room.waitingForNextRound = false;
    startCluePhase(code);
  });

  const MAX_GUESSES = 3;

  socket.on('submit_guess', ({ guess }) => {
    const code = socket.data.room;
    const room = rooms[code];
    if (!room || !room.started || room.gameOver) return;
    if (!room.impostorIds.includes(socket.id)) return;
    room.guessAttempts = room.guessAttempts || {};
    const attempts = room.guessAttempts[socket.id] || 0;
    if (attempts >= MAX_GUESSES) return;
    room.guessAttempts[socket.id] = attempts + 1;
    const attemptsLeft = MAX_GUESSES - room.guessAttempts[socket.id];
    const correct = (guess || '').trim().toLowerCase() === room.word.toLowerCase();
    socket.emit('guess_result', { correct, attemptsLeft });
    if (correct) {
      endGame(code, 'impostor', 'An impostor guessed the word.');
    }
  });

  socket.on('chat_message', ({ scope, target, text }) => {
    const code = socket.data.room;
    const room = rooms[code];
    if (!room || !room.started) return;
    text = (text || '').trim().slice(0, 200);
    if (!text) return;
    const sender = room.players.find(p => p.id === socket.id);
    if (!sender) return;

    if (containsProfanity(text)) {
      socket.emit('chat_blocked', { reason: 'Your message contains inappropriate language and was not sent.' });
      return;
    }

    if (scope === 'all') {
      io.to(code).emit('chat_message', { scope: 'all', from: sender.name, fromId: socket.id, text });
    } else if (scope === 'impostor') {
      if (!room.impostorIds.includes(socket.id) || room.impostorIds.length < 2) return;
      room.impostorIds.forEach(id => io.to(id).emit('chat_message', { scope: 'impostor', from: sender.name, fromId: socket.id, text }));
    } else if (scope === 'dm') {
      const targetPlayer = room.players.find(p => p.id === target);
      if (!targetPlayer || target === socket.id) return;
      io.to(socket.id).emit('chat_message', { scope: 'dm', from: sender.name, fromId: socket.id, withId: target, text });
      io.to(target).emit('chat_message', { scope: 'dm', from: sender.name, fromId: socket.id, withId: socket.id, text });
    }
  });

  socket.on('leave_room', () => {
    const code = socket.data.room;
    if (!code || !rooms[code]) return;
    const room = rooms[code];

    if (room.isSolo) {
      clearTimeout(room.clueTimeout);
      delete rooms[code];
      socket.leave(code);
      delete socket.data.room;
      return;
    }

    const wasCurrentClueTurn = room.cluePhaseActive && room.clueOrder[room.clueIndex] === socket.id;
    room.players = room.players.filter(p => p.id !== socket.id);
    socket.leave(code);
    delete socket.data.room;

    if (room.players.length === 0) {
      clearTimeout(room.clueTimeout);
      delete rooms[code];
      broadcastRoomsList();
      return;
    }
    if (room.host === socket.id) room.host = room.players[0].id;
    if (!room.started) io.to(code).emit('lobby_update', lobbyState(code));
    else io.to(code).emit('player_left', { name: socket.data.name });
    if (checkWinAfterLeave(code)) return;
    if (wasCurrentClueTurn) {
      clearTimeout(room.clueTimeout);
      room.clueIndex++;
      advanceClueTurn(code);
    }
    broadcastRoomsList();
  });

  socket.on('disconnect', () => {
    io.emit('online_count', io.engine.clientsCount);
    if (socket.data.spectating) return;
    const code = socket.data.room;
    if (!code || !rooms[code]) return;
    const room = rooms[code];

    if (room.isSolo) {
      clearTimeout(room.clueTimeout);
      delete rooms[code];
      return;
    }

    const wasCurrentClueTurn = room.cluePhaseActive && room.clueOrder[room.clueIndex] === socket.id;
    room.players = room.players.filter(p => p.id !== socket.id);
    if (room.players.length === 0) {
      clearTimeout(room.clueTimeout);
      delete rooms[code];
      broadcastRoomsList();
      return;
    }
    if (room.host === socket.id) room.host = room.players[0].id;
    if (!room.started) io.to(code).emit('lobby_update', lobbyState(code));
    else io.to(code).emit('player_left', { name: socket.data.name });
    if (checkWinAfterLeave(code)) return;
    if (wasCurrentClueTurn) {
      clearTimeout(room.clueTimeout);
      room.clueIndex++;
      advanceClueTurn(code);
    }
    broadcastRoomsList();
  });
});

function lobbyState(code) {
  const room = rooms[code];
  const max = maxImpostors(room.players.length);
  if (room.impostorCount > max) room.impostorCount = max;
  return {
    players: room.players.map(p => ({ name: p.name, color: p.color, isHost: p.id === room.host })),
    host: room.players.find(p => p.id === room.host)?.name,
    impostorCount: room.impostorCount,
    maxImpostors: max
  };
}

const PORT = process.env.PORT || 3000;
async function start() {
  await connectDB();
  if (!db) {
    // Fall back to file storage if no MongoDB
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      if (fs.existsSync(USERS_FILE)) Object.assign(users, JSON.parse(fs.readFileSync(USERS_FILE, 'utf8')));
      if (fs.existsSync(STATS_FILE)) {
        const saved = JSON.parse(fs.readFileSync(STATS_FILE, 'utf8'));
        if (saved.stats) Object.assign(stats, saved.stats);
        if (saved.totalGamesPlayed) totalGamesPlayed = saved.totalGamesPlayed;
        if (saved.totalSoloGames) totalSoloGames = saved.totalSoloGames;
      }
      if (fs.existsSync(VISITORS_FILE)) Object.assign(visitors, JSON.parse(fs.readFileSync(VISITORS_FILE, 'utf8')));
      console.log(`File storage: ${Object.keys(users).length} accounts, ${totalGamesPlayed} total games`);
    } catch (e) { console.error('Failed to load file data:', e.message); }
  }
  server.listen(PORT, () => console.log(`Impostor server on port ${PORT}`));
}
start();
