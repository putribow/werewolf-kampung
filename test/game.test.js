import assert from 'node:assert';
import * as G from '../src/game.js';
let now = 0;
const o = () => ({ now, speed: 1, rand: Math.random });
const [W, P, D, C, V] = ['werewolf', 'peramal', 'dokter', 'polisi', 'warga'];
function room(roles) {
  const s = G.newRoom();
  roles.forEach((_, i) => G.addPlayer(s, 'P' + i));
  G.command(s, 0, { t: 'start' }, 0, o());
  roles.forEach((r, i) => { s.players[i].role = r; });
  return s;
}
const cmd = (s, i, t, extra = {}) => G.command(s, i, { t, ...extra }, 0, o());
const expire = s => { now = s.deadline; G.tick(s, o()); };

// urutan giliran, kunci korban, ganti korban
let s = room([W, W, P, D, C, V, V]);
assert.equal(s.turn, W); assert.equal(s.deadline - now, 45000);
assert.throws(() => cmd(s, 2, 'act', { target: 5 }), /giliran/);
assert.throws(() => cmd(s, 0, 'act', { target: 1 }), /sah/);
cmd(s, 0, 'act', { target: 5 });
assert.throws(() => cmd(s, 1, 'act', { target: 6 }), /Ganti/);
assert.equal(s.deadline - now, 10000);
cmd(s, 1, 'unlock'); assert.equal(s.deadline, s.turnEnd);
cmd(s, 1, 'act', { target: 6 }); expire(s);
assert.equal(s.turn, P); cmd(s, 2, 'act', { target: 0 }); assert.equal(s.checks[0], true);
assert.equal(s.turn, D); cmd(s, 3, 'act', { target: 6 });
assert.equal(s.turn, C); cmd(s, 4, 'act', { target: -1 });
assert.equal(s.phase, 'dawn'); assert.deepEqual(s.deaths, []); assert.ok(s.bullet);

// dokter tidak boleh orang sama; peluru menembus perlindungan; semua waktu habis
expire(s); assert.equal(s.phase, 'day'); expire(s); expire(s);
assert.equal(s.why, 'abstain'); expire(s);
assert.equal(s.phase, 'night'); expire(s); expire(s);
assert.ok(!G.targets(s, 3).includes(6)); cmd(s, 3, 'act', { target: 5 }); cmd(s, 4, 'act', { target: 5 });
assert.deepEqual(s.deaths, [5]); assert.ok(!s.bullet);

// polisi tanpa peluru tetap dapat giliran 15-30 detik; peran mati dilewati
expire(s); expire(s); expire(s); expire(s); s.players[2].alive = false;
assert.equal(s.turn, W); expire(s); assert.equal(s.turn, D); expire(s);
assert.equal(s.turn, C); assert.ok(s.deadline - now >= 15000 && s.deadline - now <= 30000);

// dua kematian semalam: pemenang dicek setelah keduanya
s = room([W, P, D, C, V]); s.players[1].alive = s.players[2].alive = false;
cmd(s, 0, 'act', { target: 4 }); expire(s); cmd(s, 3, 'act', { target: 0 });
assert.equal(s.winner, 'warga');

// voting seri, chat, dan kerahasiaan
s = room([W, P, D, C, V, V]); 
const view = i => G.view(s, i, new Set(), 0, o());
assert.equal(view(4).players[0].role, null);
assert.throws(() => cmd(s, 4, 'chat', { text: 'halo' }));
cmd(s, 0, 'chat', { text: 'rahasia' });
assert.ok(view(0).chat.wolf); assert.ok(!JSON.stringify(view(4)).includes('rahasia'));
s.phase = 'vote'; s.votes = {}; s.deadline = now + 1000;
[1, 0, 1, 0, -1, -1].forEach((t, i) => cmd(s, i, 'vote', { target: t }));
assert.equal(s.out, null);

// ribuan permainan acak sampai selesai
const R = a => a[Math.floor(Math.random() * a.length)];
for (let n = 5; n <= 12; n++) for (let g = 0; g < 500; g++) {
  s = G.newRoom(); for (let i = 0; i < n; i++) G.addPlayer(s, 'P' + i);
  cmd(s, 0, 'start');
  assert.equal(s.players.filter(p => p.role === W).length, G.wolvesFor(n));
  assert.equal(s.players.filter(p => p.role === C).length, n >= 7 ? 1 : 0);
  for (let step = 0; s.phase !== 'end'; step++) {
    assert.ok(step < 3000, 'macet');
    const alive = s.players.map((p, i) => i).filter(i => s.players[i].alive);
    if (Math.random() < 0.15) { expire(s); continue; }
    if (s.phase === 'night') {
      const i = alive.find(i => s.players[i].role === s.turn), t = G.targets(s, i);
      if (t.length && s.victim === null | s.turn !== W) cmd(s, i, 'act', { target: R(t) }); else expire(s);
    } else if (s.phase === 'vote') {
      const i = alive.find(i => !(i in s.votes)); cmd(s, i, 'vote', { target: R([...alive.filter(x => x !== i), -1]) });
    } else expire(s);
  }
  cmd(s, 0, 'again'); assert.equal(s.phase, 'lobby');
}
console.log('ATURAN OK');
