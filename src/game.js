// Semua aturan game ada di sini. Tidak tahu apa-apa soal internet atau tampilan.
export const MIN = 5, MAX = 12;
export const SECONDS = { werewolf: 45, peramal: 30, dokter: 30, polisi: 30, lockDelay: 10, dawn: 12, day: 180, vote: 60, result: 12 };
const TURNS = ['werewolf', 'peramal', 'dokter', 'polisi'];
export const wolvesFor = n => (n <= 6 ? 1 : n <= 9 ? 2 : 3);
const random = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
const fail = m => { throw new Error(m); };

export function newRoom() { return { phase: 'lobby', players: [], chat: { all: [], wolf: [] } }; }

export function addPlayer(s, name) {
  name = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 14);
  if (s.phase !== 'lobby') fail('Permainan sudah dimulai. Tunggu ronde berikutnya.');
  if (!name) fail('Isi namamu dulu.');
  if (s.players.length >= MAX) fail('Ruangan sudah penuh (12 orang).');
  if (s.players.some(p => p.name.toLowerCase() === name.toLowerCase())) fail('Nama itu sudah dipakai.');
  const p = { token: crypto.randomUUID(), name, role: null, alive: true };
  s.players.push(p);
  return p;
}

const living = s => s.players.map((p, i) => i).filter(i => s.players[i].alive);
const wolves = s => living(s).filter(i => s.players[i].role === 'werewolf');
const holder = (s, role) => living(s).find(i => s.players[i].role === role);

export function targets(s, i) {
  const L = living(s), r = s.players[i].role;
  if (r === 'werewolf') return L.filter(x => s.players[x].role !== 'werewolf');
  if (r === 'dokter') return L.filter(x => x !== s.lastProtect);
  if (r === 'peramal') return L.filter(x => x !== i);
  if (r === 'polisi' && s.bullet) return [-1, ...L.filter(x => x !== i)];
  return [];
}

function start(s, o) {
  const n = s.players.length;
  if (n < MIN) fail(`Minimal ${MIN} pemain.`);
  const roles = [...Array(wolvesFor(n)).fill('werewolf'), 'peramal', 'dokter', ...(n >= 7 ? ['polisi'] : [])];
  while (roles.length < n) roles.push('warga');
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(o.rand() * (i + 1)); [roles[i], roles[j]] = [roles[j], roles[i]]; }
  s.players.forEach((p, i) => { p.role = roles[i]; p.alive = true; });
  Object.assign(s, { round: 0, lastProtect: null, bullet: true, checks: {}, log: [], winner: null, chat: { all: [], wolf: [] } });
  night(s, o);
}

const after = (o, sec) => o.now + sec * 1000 * o.speed;

function night(s, o) {
  Object.assign(s, { phase: 'night', round: s.round + 1, victim: null, locker: null, guard: null, shot: null, check: null });
  s.chat.wolf = [];
  turn(s, 0, o);
}

// Giliran peran yang sudah mati dilewati (perannya sudah diumumkan).
function turn(s, k, o) {
  while (k < TURNS.length && holder(s, TURNS[k]) === undefined) k++;
  if (k === TURNS.length) return dawn(s, o);
  s.turn = TURNS[k];
  // Polisi tanpa peluru tetap "mendapat giliran" sebentar supaya tidak ketahuan.
  const sec = s.turn === 'polisi' && !s.bullet ? 15 + o.rand() * 15 : SECONDS[s.turn];
  s.turnEnd = s.deadline = after(o, sec);
}
const nextTurn = (s, o) => turn(s, TURNS.indexOf(s.turn) + 1, o);

export function checkWin(s) {
  const w = wolves(s).length, rest = living(s).length - w;
  return w === 0 ? 'warga' : w >= rest ? 'werewolf' : null;
}

// Semua aksi malam diproses sekaligus, baru sesudah itu pemenang dicek.
function dawn(s, o) {
  const dead = new Set();
  if (s.victim !== null && s.victim !== s.guard) dead.add(s.victim);
  if (s.shot !== null && s.shot >= 0) { dead.add(s.shot); s.bullet = false; }
  s.lastProtect = s.guard;
  s.deaths = [...dead];
  s.deaths.forEach(i => { s.players[i].alive = false; });
  s.log.push({ t: 'malam', round: s.round, victim: s.victim, guard: s.guard, shot: s.shot >= 0 ? s.shot : null, check: s.check });
  s.winner = checkWin(s);
  Object.assign(s, { phase: 'dawn', turn: null, deadline: after(o, SECONDS.dawn) });
}

function tallyVotes(s, o) {
  const count = {};
  for (const i of living(s)) { const v = s.votes[i] ?? -1; count[v] = (count[v] || 0) + 1; }
  s.tally = Object.entries(count).map(([k, v]) => [Number(k), v]).sort((a, b) => b[1] - a[1]);
  const tie = s.tally.length > 1 && s.tally[0][1] === s.tally[1][1];
  s.why = tie ? 'seri' : s.tally[0][0] < 0 ? 'abstain' : '';
  s.out = s.why ? null : s.tally[0][0];
  if (s.out !== null) s.players[s.out].alive = false;
  s.log.push({ t: 'siang', round: s.round, out: s.out });
  s.winner = checkWin(s);
  Object.assign(s, { phase: 'result', votes: {}, deadline: after(o, SECONDS.result) });
}

// Dipanggil saat waktu habis.
export function tick(s, o) {
  if (!s.deadline || o.now < s.deadline) return false;
  if (s.phase === 'night') nextTurn(s, o);
  else if (s.phase === 'dawn') s.winner ? finish(s) : Object.assign(s, { phase: 'day', ready: {}, deadline: after(o, SECONDS.day) });
  else if (s.phase === 'day') Object.assign(s, { phase: 'vote', votes: {}, deadline: after(o, SECONDS.vote) });
  else if (s.phase === 'vote') tallyVotes(s, o);
  else if (s.phase === 'result') s.winner ? finish(s) : night(s, o);
  return true;
}
function finish(s) { Object.assign(s, { phase: 'end', deadline: null }); }

export function chatChannel(s, i) {
  const p = s.players[i];
  if (s.phase === 'lobby' || s.phase === 'end') return 'all';
  if (!p.alive) return null;
  if (s.phase === 'night') return p.role === 'werewolf' ? 'wolf' : null;
  return 'all';
}

// Satu perintah dari pemain ke-i. host = indeks pemain yang jadi tuan rumah.
export function command(s, i, m, host, o) {
  const p = s.players[i];
  const mustHost = () => i === host || fail('Hanya tuan rumah yang bisa.');
  if (m.t === 'chat') {
    const ch = chatChannel(s, i), text = String(m.text ?? '').trim().slice(0, 200);
    if (!ch || !text) fail('Kamu tidak bisa menulis sekarang.');
    s.chat[ch].push({ n: p.name, x: text });
    s.chat[ch] = s.chat[ch].slice(-80);
    return;
  }
  if (m.t === 'start') { mustHost(); if (s.phase !== 'lobby') fail('Sudah dimulai.'); return start(s, o); }
  if (m.t === 'again') {
    mustHost(); if (s.phase !== 'end') fail('Permainan belum selesai.');
    s.players.forEach(q => { q.role = null; q.alive = true; });
    return Object.assign(s, { phase: 'lobby', deadline: null, chat: { all: [], wolf: [] } });
  }
  if (m.t === 'leave') { if (s.phase !== 'lobby') fail('Permainan sedang berjalan.'); return s.players.splice(i, 1); }
  if (m.t === 'kick') {
    mustHost(); if (s.phase !== 'lobby' || m.i === i || !s.players[m.i]) fail('Tidak bisa.');
    return s.players.splice(m.i, 1);
  }
  if (!p.alive) fail('Kamu sudah mati.');
  if (m.t === 'act') {
    if (s.phase !== 'night' || s.turn !== p.role) fail('Bukan giliranmu.');
    if (p.role === 'werewolf' && s.victim !== null) fail('Korban sudah dipilih. Tekan "Ganti korban" dulu.');
    if (!targets(s, i).includes(m.target)) fail('Pilihan tidak sah.');
    if (p.role === 'werewolf') {
      s.victim = m.target; s.locker = i;
      s.deadline = Math.min(s.turnEnd, after(o, SECONDS.lockDelay));
      return;
    }
    if (p.role === 'dokter') s.guard = m.target;
    if (p.role === 'polisi') s.shot = m.target;
    if (p.role === 'peramal') { s.check = m.target; s.checks[m.target] = s.players[m.target].role === 'werewolf'; }
    return nextTurn(s, o);
  }
  if (m.t === 'unlock') {
    if (s.phase !== 'night' || s.turn !== 'werewolf' || p.role !== 'werewolf' || s.victim === null) fail('Tidak bisa.');
    s.victim = s.locker = null; s.deadline = s.turnEnd;
    return;
  }
  if (m.t === 'ready') {
    if (s.phase !== 'day') fail('Bukan waktu diskusi.');
    s.ready[i] = 1;
    if (living(s).filter(x => s.ready[x]).length > living(s).length / 2) { s.deadline = o.now; tick(s, o); }
    return;
  }
  if (m.t === 'vote') {
    if (s.phase !== 'vote') fail('Bukan waktu voting.');
    if (i in s.votes) fail('Kamu sudah memilih.');
    if (!(m.target === -1 || (m.target !== i && living(s).includes(m.target)))) fail('Pilihan tidak sah.');
    s.votes[i] = m.target;
    if (living(s).every(x => x in s.votes)) tallyVotes(s, o);
    return;
  }
  fail('Perintah tidak dikenal.');
}

// Apa yang boleh dilihat pemain ke-i. Peran orang lain tidak pernah dikirim sebelum waktunya.
export function view(s, i, online, host, o) {
  const me = s.players[i], end = s.phase === 'end', playing = s.phase !== 'lobby';
  const isWolf = playing && me.role === 'werewolf';
  const v = {
    phase: s.phase, me: i, host, round: s.round, turn: s.turn, winner: s.phase === 'end' ? s.winner : null, over: !!s.winner,
    left: s.deadline ? Math.max(0, s.deadline - o.now) : null,
    players: s.players.map((p, j) => ({
      name: p.name, alive: p.alive, online: online.has(p.token),
      role: playing && (end || j === i || !p.alive || (isWolf && p.role === 'werewolf')) ? p.role : null,
    })),
    write: chatChannel(s, i),
    chat: { all: s.chat.all },
  };
  if (isWolf && me.alive && s.phase === 'night') v.chat.wolf = s.chat.wolf;
  if (playing && me.role === 'peramal') v.checks = s.checks;
  if (playing && me.role === 'polisi') v.bullet = s.bullet;
  if (s.phase === 'night' && me.alive && s.turn === me.role) {
    v.targets = targets(s, i);
    if (me.role === 'werewolf') { v.victim = s.victim; v.locker = s.locker; }
    if (me.role === 'dokter') v.last = s.lastProtect;
  }
  if (s.phase === 'dawn') v.deaths = s.deaths;
  if (s.phase === 'day') { v.ready = living(s).filter(x => s.ready[x]).length; v.iReady = !!s.ready[i]; }
  if (s.phase === 'vote') { v.voted = Object.keys(s.votes).length; v.myVote = s.votes[i] ?? null; }
  if (s.phase === 'result') Object.assign(v, { tally: s.tally, out: s.out, why: s.why });
  if (end) v.log = s.log;
  return v;
}
export const rules = { random };
