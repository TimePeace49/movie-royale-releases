// 🎡 The Wheel: a full Wheel of Names replacement inside Movie Royal.
// Saved wheels (in folders), spots with sizes / colors / rules / pictures / sounds, a 2-minute "round timer",
// spot types (timer / auto / countdown), the optional 🕳️ VOID spot, channel point respins / moves / grows,
// saved respins (!respin), money pop-ups, undo, and full history + stats.
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { db, save, uid, norm, streamerName, UPLOADS, DATA } from './store.js';
import { importLink } from './importer.js';
import { act as actLog, plural, pctW } from './activity.js';

let quiet = false; // (🧪 the undo self-test on a pretend wheel writes nothing in the complete history)
const act = (c, t, x) => quiet ? null : actLog(c, t, x);
const TAU = Math.PI * 2;
const VX = '🕳️'; // the VOID (and "bring back a voided spot")
const RX = '🔁'; // a respin
const mod = (a, n) => ((a % n) + n) % n;
const rnd = () => crypto.randomInt(0, 1e9) / 1e9;
export const PAL = ['#ff4f6d', '#ffb547', '#ffe066', '#5ce1a7', '#4fc3ff', '#7c6cff', '#ff7ad9', '#46d6c7', '#ff8a4c', '#a4e05a', '#5d8bff', '#e05ad0'];
const REWARDS = { respin: 'Wheel: Respin', move: 'Wheel: Move a spot', up: 'Wheel: Move up a spot', down: 'Wheel: Move down a spot', grow: 'Wheel: Grow a spot', shrink: 'Wheel: Shrink a spot', double: 'Wheel: Double trouble', stop: 'Wheel: Force stop' };
// every wheel has its own settings (shrink, void and doomsday are off until you turn them on)
export const DEF_OPTS = { speed: 1, confetti: true, ticks: true, winSound: true, recent: true, showPct: true, chat: true, bankRespin: true, chatLock: false, growPct: 10,
  rules: true, // off = a plain wheel: no spot types, no rules, no round timer, no void
  round: { on: true, len: 2, unit: 'min' }, // the round timer: starts when the first spin lands, runs out = that's the winner
  collide: { on: true, secs: 5 }, // respins that come in at almost the same time: the first spins, the rest are saved for later
  points: { respin: true, move: true, up: true, down: true, grow: true, shrink: false, double: true, stop: true },
  void: { on: false, label: 'VOID', weight: 1, color: '#0b0b12', landings: 5, doomsday: false, monthly: true },
  pop: { on: true, sub: true, gift: true, bits: true, money: true, grow: true, shrink: false, spins: true, unvoid: true } };
/* 🔒 (1.147.0, Derek: "a wheel option that will turn off all wheel spins, up and down, force stop, or double trouble") one switch per wheel: chat can't respin (channel points or saved spins), move a spot up / down, force stop, double trouble, grow or shrink. */
export const LOCK_KINDS = ['respin', 'move', 'up', 'down', 'stop', 'double', 'grow', 'shrink']; /* (1.147.1, Derek: "lock those too, I can do it manually": grow / shrink with channel points are locked as well; his + / − still work) */
export const lockedKind = (wh, kind) => !!(wh && wh.opts && wh.opts.chatLock && LOCK_KINDS.includes(kind));
export const mergeOpts = o => ({ ...DEF_OPTS, ...(o || {}), round: { ...DEF_OPTS.round, ...(o?.round || {}) }, collide: { ...DEF_OPTS.collide, ...(o?.collide || {}) }, points: { ...DEF_OPTS.points, ...(o?.points || {}) }, void: { ...DEF_OPTS.void, ...(o?.void || {}) }, pop: { ...DEF_OPTS.pop, ...(o?.pop || {}) } });
export const TYPES = { timer: '⏱️ Timer', mystery: '🎁⚡ Hidden reveal (auto)', timerlink: '⏱️🔀 Timer + Link', auto: '⚡ Auto', autolink: '⚡🔀 Auto + Link', countdown: '🔢 Countdown', autocount: '⚡🔢 Auto + countdown', timercount: '⏱️🔢 Timer + countdown', timermax: '⏱️🏆 Timer + max wins a night', void: '🕳️ Void' }; // (1.61.4, Derek: every spot rule in the menu: ⏱️🔀 timer + link is a timer spot with the link on; 🎁 mystery = an ⚡ auto spot with the reveal on since 1.67.1)
// ⚡ auto behaviour (the round timer pauses, nobody can respin it): every auto kind, and 🎁 mystery spots (1.67.1, Derek: "for hidden spot it is a auto spot no timer")
export const isAutoType = t => /^auto/.test(t || '') || t === 'mystery';
const DEF_LOOK = { bg: '', bgImage: '', rim: '#2a1846', bulbs: true, pointer: '#ffffff', hub: '🎡', hubImage: '', lines: '#ffffff', font: 'Inter', textScale: 1, textColor: '', zoom: 'off', zoomStyle: 'lens', zoomAt: 30, zoomX: 2.5 };

export function W() {
  const w = db.wheel ||= {};
  w.wheels ||= []; w.history ||= []; w.rewards = { ...REWARDS, ...(w.rewards || {}) }; w.costs = { respin: 1000, move: 500, up: 500, down: 500, grow: 2000, shrink: 2000, double: 3000, stop: 5000, ...(w.costs || {}) };
  w.pointsOn ??= true; w.show ??= false; w.bank ||= {}; w.grants ||= []; w.folders ||= [];
  w.mine ||= { perStream: 3, left: 3 }; w.cmd = { respin: '!respin', spins: '!myspins', ...(w.cmd || {}) }; if (w.cmd.spins === '!spins') w.cmd.spins = '!myspins';
  w.redeemLog ||= []; w.voidHits ||= {}; w.bringBack ||= { month: '', used: 0 };
  w.auto = { subSpins: 1, giftSpins: 1, bitsPer: 500, bitsSpins: 1, dollarsPer: 5, popBits: 100, tierMult: true, ...(w.auto || {}) };
  w.boosts ||= [];
  if (!w.wheels.length) w.wheels.push(newWheel('My wheel', ['Spot 1', 'Spot 2', 'Spot 3', 'Spot 4', 'Spot 5', 'Spot 6'].map(t => ({ text: t }))));
  for (const x of w.wheels) {
    x.look = { ...DEF_LOOK, ...(x.look || {}) }; x.opts = mergeOpts(x.opts); x.folder ||= '';
    if (!w.zoomOff1 && x.look.zoom === 'auto') x.look.zoom = 'off'; // 1.157.2 (Derek): the zoom is off unless you turn it on (1.157.0 / .1 had it on by itself for big wheels)
    if (x.opts.void.label !== 'VOID' && x.opts.void.label.replace(/[^A-Z]/g, '') === 'VOID') x.opts.void.label = 'VOID';
    for (const e of x.entries) { if (!TYPES[e.type]) e.type = 'timer'; if (e.image === '/gauntlet.svg') e.image = ''; } // old "normal" spots are timer spots now
  }
  w.zoomOff1 = true;
  if (!w.wheels.some(x => x.id === w.activeId)) w.activeId = w.wheels[0].id;
  return w;
}
export function newWheel(name, entries = [], extra = {}) {
  return { id: uid(), name: String(name || 'New wheel').slice(0, 80), title: '', folder: '', createdAt: Date.now(), spinSecs: 10, removeWinner: false, rot: 0, palette: null, look: { ...DEF_LOOK }, opts: mergeOpts(), ...extra, entries: entries.map(cleanEntry) };
}
const num = (v, d, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
const fileOk = v => /^(\/uploads\/[\w.-]+|https?:\/\/\S+)$/.test(v || '') ? v : '';
// 🔗 an optional web page for a spot (a game, a site…): a button opens it when the spot wins
export const cleanLink = v => { let u = String(v || '').trim(); if (!u) return ''; if (!/^https?:\/\//i.test(u)) u = 'https://' + u; try { const x = new URL(u); return /^https?:$/.test(x.protocol) && x.hostname.includes('.') ? x.href.slice(0, 500) : ''; } catch { return ''; } };
// 🔀 a spot can send you to another wheel or a battle when it wins: { kind: 'wheel' | 'battle', id, auto (battle: start it by itself) }
const cleanGoTo = g => g && (g.kind === 'wheel' || g.kind === 'battle' || g.kind === 'cards') && g.id ? { kind: g.kind, id: String(g.id).slice(0, 80), auto: g.auto !== false } : null;
export function cleanEntry(e) {
  const type = TYPES[e.type] ? e.type : 'timer'; // old normal / timer / refund spots are all timer spots now
  const out = { id: e.id || uid(), text: String(e.text ?? e.label ?? '').slice(0, 200), weight: e.weight === 0 || e.weight === '0' ? 0 : num(e.weight, 1, 0, 1e7) || 1, color: /^#[0-9a-f]{6}$/i.test(e.color || '') ? e.color : null,
    rule: String(e.rule || '').slice(0, 2000), on: e.on !== false && e.enabled !== false, type, voided: e.voided || null, image: fileOk(e.image === '/gauntlet.svg' ? '' : e.image), sound: fileOk(e.sound),
    noPointRespin: !!e.noPointRespin, noBankRespin: !!e.noBankRespin, link: cleanLink(e.link), goTo: cleanGoTo(e.goTo) };
  if (type === 'countdown' || type === 'autocount') { out.countStart = Math.round(num(e.countStart, 3, 1, 100000)); out.count = Math.round(num(e.count ?? out.countStart, out.countStart, 0, 100000)); out.autoKnock = e.autoKnock !== false; }
  if (type === 'timercount') { out.countStart = Math.round(num(e.countStart, 3, 1, 100000)); out.count = Math.round(num(e.count ?? out.countStart, out.countStart, 0, 100000)); } // a timer spot: each WIN takes one off, at 0 it goes invisible
  if (type === 'timermax') { out.maxWins = Math.round(num(e.maxWins, 1, 1, 1000)); out.wins = Math.round(num(e.wins, 0, 0, 1000)); out.maxedOff = !!e.maxedOff; } // a timer spot that can only win so many times a night
  // 🎁 hidden reveal (mystery spot, 1.61.0): the spot's own words / picture are the cover; when it lands, a card pack pops up and
  // the card inside shows the hidden words / picture. Kept even while it's off, so switching it back on doesn't lose them.
  // 📖 (1.183.0, Derek for Kirb's mystery box) `desc` = a paragraph on the card next to the hidden picture (where it's from, fun facts): the card opens as a big info card.
  const rv = e.reveal && typeof e.reveal === 'object' ? { on: !!e.reveal.on, text: String(e.reveal.text || '').slice(0, 300), image: fileOk(e.reveal.image), desc: String(e.reveal.desc || '').slice(0, 2000), secret: !!e.reveal.secret } : null;
  if (rv && !rv.desc) delete rv.desc;
  if (rv && !rv.secret) delete rv.secret; // (🤫 1.183.1: a secret hidden side is never shown in the app outside Derek's own edition, only when the pack is opened)
  if (rv && (rv.on || rv.text || rv.image || rv.desc)) out.reveal = rv;
  if (type === 'mystery') out.reveal = { text: '', image: '', ...(out.reveal || {}), on: true }; // 🎁 the menu's mystery spot = an ⚡ auto spot with the hidden reveal on
  return out;
}
const active = () => W().wheels.find(x => x.id === W().activeId);
export const getWheel = id => W().wheels.find(x => x.id === id);
// the optional 🕳️ VOID spot lives on the wheel as a spot (only when rules are on)
export function syncVoid(w) {
  const v = w.opts.void, has = w.entries.find(e => e.type === 'void'), want = v.on && w.opts.rules !== false;
  if (want && !has) w.entries.push(cleanEntry({ id: 'void-' + w.id, text: v.label || 'VOID', type: 'void', weight: v.weight || 1, color: v.color || '#0b0b12', rule: 'Respins! Whatever it lands on next is gone for the rest of the stream.' }));
  else if (!want && has) w.entries = w.entries.filter(e => e.type !== 'void');
  else if (has) { has.text = v.label || has.text; has.color = v.color || has.color; }
}
function layout(w) {
  const on = w.entries.filter(e => e.on !== false && e.weight > 0 && !e.voided), tot = on.reduce((a, e) => a + e.weight, 0) || 1; let a = 0;
  return on.map((e, i) => { const s = { e, i, a0: a, a1: a + e.weight / tot * TAU, pct: Math.round(e.weight / tot * 10000) / 100, color: e.color || (w.palette || PAL)[i % (w.palette || PAL).length] }; a = s.a1; return s; });
}
const rulesOn = w => w?.opts?.rules !== false;
// the words shown in the slice: countdown spots show how many are left, auto spots say (auto)
const slotLabel = (w, e) => !rulesOn(w) ? e.text : e.type === 'autocount' ? `${e.text} (auto ${e.count})` : e.type === 'countdown' || e.type === 'timercount' ? `${e.text} (${e.count})` : e.type === 'timermax' ? `${e.text} (${Math.max(0, e.maxWins - (e.wins || 0))} left)` : isAutoType(e.type) ? `${e.text} (auto)` : e.text;
// a spot WON (the round timer ran out on it, or the next fresh spin started with no round timer): timer + countdown / timer + max spots count it
function countWin(w, entryId) {
  if (!w || !rulesOn(w)) return;
  const e = w.entries.find(x => x.id === entryId); if (!e) return;
  if (e.type === 'timercount' && e.count > 0) e.count--;
  if (e.type === 'timermax') e.wins = (e.wins || 0) + 1;
}
// used up: invisible from the next spin (timer + countdown at 0 for good, timer + max until the next stream)
function hideUsedUp(w) {
  for (const e of w.entries) {
    if (e.type === 'timercount' && e.count <= 0 && e.on) e.on = false;
    if (e.type === 'timermax' && (e.wins || 0) >= e.maxWins && e.on) { e.on = false; e.maxedOff = true; }
  }
}
// what the screens need to draw it (colors filled in so both screens match)
export const view = w => w && ({ id: w.id, name: w.name, title: w.title, rot: w.rot || 0, spinSecs: w.spinSecs, look: w.look, rules: rulesOn(w),
  opts: { confetti: w.opts.confetti, ticks: w.opts.ticks, winSound: w.opts.winSound, recent: w.opts.recent, showPct: w.opts.showPct },
  voidOn: !!w.opts.void.on && rulesOn(w), voided: w.entries.filter(e => e.voided).map(e => e.text),
  entries: layout(w).map(s => ({ id: s.e.id, text: s.e.text, label: slotLabel(w, s.e), weight: s.e.weight, color: s.color, rule: rulesOn(w) ? s.e.rule : '', image: s.e.image, sound: s.e.sound, type: rulesOn(w) ? s.e.type : 'timer', count: s.e.count })) });

let hooks = { broadcast: () => {}, pushState: () => {}, say: async () => {}, obsDoom: async () => {}, openBattle: () => 'not ready', openCards: () => 'not ready', goView: () => {}, theme: () => null };
let busyUntil = 0, spinning = null; const queue = []; let qTimer = null;
export const busyNow = () => !!spinning || queue.length > 0 || Date.now() < busyUntil; /* (1.142.0: a spin is going or queued: live edition switches wait) */
export function initWheel(h) { hooks = { ...hooks, ...h }; W(); const st = W(); st.reveal = null; if (st.round?.state === 'running') { st.round.state = 'paused'; st.round.why = 'you'; } undoLoad(); }
export function wheelMsg() { const w = W(), a = active(); return { type: 'wheel', show: w.show, wheel: view(a), last: w.last && w.last.wheelId === a?.id ? w.last : null, final: w.final && w.final.wheelId === a?.id ? w.final : null, round: roundView() }; }
export function setShow(on) { W().show = !!on; save(); hooks.broadcast(wheelMsg()); hooks.pushState(); }
const bump = () => { const st = W(); st.ver = (st.ver || 0) + 1; };
const note = text => hooks.broadcast({ type: 'toast', text: '🎡 ' + text }, 'control');
function log(rec) { const st = W(), r = { id: uid(), at: Date.now(), ...rec }; st.history.push(r); if (st.history.length > 50000) st.history = st.history.slice(-50000); wheelAct(r); }
// 🧾 the complete history (History → Everything): one line for each thing the wheel's own history keeps
const whoOf = by => by?.source === 'you' ? streamerName() : by?.name || '';
function wheelLine(r) { // → [words, extra] for one line of the wheel's history (null = nothing to add)
  const who = whoOf(r.by), W0 = { wheel: r.wheelName, kind: r.kind, who };
  if (['spin', 'respin', 'up', 'down'].includes(r.kind)) return landLine(r.wheelName, r);
  if (r.kind === 'final') return [`Time ran out on “${r.wheelName}”: “${r.text}” won${r.pct ? ` (${pctW(r.pct)} of the wheel)` : ''}`, { ...W0, icon: '🏆', who: '' }];
  if (r.kind === 'redeem') return ['spin', 'respin', 'up', 'down'].includes(r.result) ? null : [`redeemed “${r.text}”${r.input ? ` (typed “${r.input}”)` : ''}: ${r.result}`, { ...W0, icon: '💜' }];
  if (r.kind === 'void') return [`The void ate “${r.text}”: it's off “${r.wheelName}” for the rest of the stream`, { ...W0, icon: '🕳️', who: '' }];
  if (r.kind === 'voidgrow') return [`The void landed on itself and grew to ${pctW(r.pct)} of “${r.wheelName}” (${r.hits}/${r.of})`, { ...W0, icon: '🕳️', who: '' }];
  if (r.kind === 'doomsday') return [`Doomsday: ${r.text}`, { ...W0, icon: '☠️', who: '' }];
  if (r.kind === 'unvoid') return [`brought “${r.text}” back from the void${r.reason ? ` (${r.reason})` : ''}`, { ...W0, icon: '🕳️' }];
  if (r.kind === 'grow') return [`${r.amount < 0 ? 'shrank' : 'grew'} “${r.text}”: ${pctW(r.before)} → ${pctW(r.after)} of the wheel${r.reason ? ` (${r.reason})` : ''}`, { ...W0, icon: r.reason === 'double trouble' ? '✌️' : r.amount < 0 ? '📉' : '📈' }];
  if (r.kind === 'knock') return [`${r.amount < 0 ? 'knocked one off' : 'put one back on'} “${r.text}” (${r.countLeft} left)`, { ...W0, icon: '🔢' }];
  if (r.kind === 'collide') return [`asked for a respin at the same time as someone else: it's saved for later`, { ...W0, icon: '🎟️' }];
  if (r.kind === 'undo') return [`went back to before: ${String(r.text || '').replace(/^Went back to before: /, '')} (${plural(r.steps || 1, 'step')})${r.others?.length ? ` · also put back: ${r.others.join(', ')}` : ''}`, { ...W0, icon: '⏪' }];
  if (r.kind === 'reset') return [r.text === 'Every spot the same size' ? `made every spot on “${r.wheelName}” the same size` : `reset “${r.wheelName}” back to how it was set up (before its first spin)`, { ...W0, icon: r.text === 'Every spot the same size' ? '⚖️' : '↺' }];
  return [r.text || r.kind, { ...W0, icon: '🎡' }];
}
function wheelAct(r) { if (['spin', 'respin', 'up', 'down'].includes(r.kind)) return; const L = wheelLine(r); if (L) act('wheel', L[0], L[1]); } // (spins get their line when they land)
const SRC_W = { points: ' with channel points', bank: ' with a saved respin', mine: ' with a streamer respin', link: ' (a 🔀 linked spot sent it here)', mod: '' };
function landLine(wheelName, rec, extra = '') {
  const v = { spin: 'spun', respin: 'respun', up: 'moved it ⬆️ up', down: 'moved it ⬇️ down' }[rec.kind] || rec.kind, src = SRC_W[rec.by?.source] ?? '';
  const bits = [rec.type === 'void' ? 'the 🕳️ VOID: it spins again' : `“${rec.text}” (${pctW(rec.pct)})`];
  if (rec.from && rec.kind !== 'spin') bits.push(`was “${rec.from.text}”`);
  if (rec.countLeft != null) bits.push(`🔢 ${rec.countLeft} left`);
  if (rec.by?.source === 'void' && rec.type !== 'void') bits.push('the void eats it');
  if (isAutoType(rec.type) && rec.type !== 'void') bits.push('⚡ auto spot');
  if (rec.mystery) bits.push('🎁 mystery spot');
  return [`${v} “${wheelName}”${src} → landed on ${bits[0]}${bits.length > 1 ? ' · ' + bits.slice(1).join(' · ') : ''}${extra}`, { icon: { spin: '🎡', respin: '🔁', up: '⬆️', down: '⬇️' }[rec.kind] || '🎡', who: whoOf(rec.by), wheel: wheelName, kind: rec.kind }];
}
function landAct(w, rec, extra = '') { const L = landLine(w.name, rec, extra); act('wheel', L[0], L[1]); }
/** 🧾 once, for the complete history: the wheel's own older history as lines (the same words as live ones) */
export function oldLines() {
  const st = W(), out = [];
  for (const r of st.history || []) { try { const L = wheelLine(r); if (L) out.push({ at: r.at, cat: 'wheel', text: L[0], ...L[1] }); } catch {} }
  for (const g of st.grants || []) if (g.amount) out.push({ at: g.at, cat: 'spins', text: `${g.amount > 0 ? 'got' : 'lost'} ${plural(Math.abs(g.amount), 'saved respin')}${g.reason ? ` (${g.reason})` : ''}${g.by && g.by !== 'auto' ? ` · from ${g.by}` : ''}`, icon: g.amount > 0 ? '🎁' : '➖', who: g.name, kind: g.amount > 0 ? 'given' : 'taken' });
  for (const x of st.spinLog || []) { const [icon, verb] = SPIN_W[x.kind] || ['🎟️', x.kind]; out.push({ at: x.at, cat: 'spins', text: `${verb} ${plural(x.n || 1, 'saved respin')}${x.reason ? ` (${x.reason})` : ''}${x.wheel ? ` on “${x.wheel}”` : ''}${x.left != null ? ` · ${x.left} left` : ''}`, icon, who: x.name, kind: x.kind }); }
  return out;
}
const mmss = ms => { const s = Math.max(0, Math.round((ms || 0) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const lastEntry = () => { const st = W(); if (!st.last) return null; return getWheel(st.last.wheelId)?.entries.find(e => e.id === st.last.entryId) || null; };
const lastWheel = () => { const st = W(); return (st.last && getWheel(st.last.wheelId)) || active(); };
const say = t => hooks.say(t).catch(() => {});
const sayW = (w, t) => { if (w?.opts?.chat !== false) say(t); };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const banner = (html, extra = {}) => { if (!quiet) hooks.broadcast({ type: 'wheelBanner', html, ...extra }, 'overlay'); }; // (🧪 never during the pretend-wheel test)
const refresh = () => { bump(); save(); hooks.broadcast(wheelMsg()); hooks.pushState(); };

// ---------- ⏪ undo: every change to the wheel can be taken back, step by step, all the way back to the start ----------
// (1.72.0, Derek: "make the undo button work all the way back to the beginning of the wheel"): the steps are saved on disk
// (data/wheel-undo.jsonl, one line each, packed small), so closing the app keeps them, and there's no 60-step limit any more
// (only the oldest of 10,000 steps fall off). One timeline for every wheel: going back to a step puts back EVERY wheel that
// changed since then (a linked spot's wheel too), the round timer, saved spins and streamer respins, as they were.
const UNDO_FILE = path.join(DATA, 'wheel-undo.jsonl'), UNDO_MAX = 10000;
const undo = []; // { id, at, label, kind, wheelId, wheelName, z } oldest first (z = the state, packed)
const pack = o => zlib.deflateRawSync(Buffer.from(JSON.stringify(o))).toString('base64');
const unpack = z => JSON.parse(zlib.inflateRawSync(Buffer.from(z, 'base64')).toString());
let undoErrAt = 0;
const undoErr = e => { if (Date.now() - undoErrAt > 60000) { undoErrAt = Date.now(); console.error('[wheel] couldn\'t save the undo steps:', e.message); } };
function undoLoad() {
  undo.length = 0;
  let t = ''; try { t = fs.readFileSync(UNDO_FILE, 'utf8'); } catch { return; }
  for (const line of t.split('\n')) { if (!line) continue; try { const u = JSON.parse(line); if (u?.id && u.z) undo.push(u); } catch {} }
  if (undo.length > UNDO_MAX) { undo.splice(0, undo.length - UNDO_MAX); undoWrite(); }
}
function undoWrite() { // (rewrites the file: after going back, or when the oldest steps fall off)
  const txt = undo.map(u => JSON.stringify(u)).join('\n') + (undo.length ? '\n' : ''), tmp = UNDO_FILE + '.tmp';
  try { fs.writeFileSync(tmp, txt); fs.renameSync(tmp, UNDO_FILE); } catch { try { fs.writeFileSync(UNDO_FILE, txt); } catch (e) { undoErr(e); } }
}
const bankNums = bank => Object.fromEntries(Object.entries(bank || {}).map(([k, b]) => [k, [b.spins || 0, b.got || 0, b.used || 0, b.name || '', b.login || '']]));
/** Remember how things are right BEFORE a change (w = the wheel that's about to change). use = a saved respin ({ bank: key }) or a
 * streamer respin ({ mine: 1 }) this step used up: going back gives it back. (Saved spins someone got some other way, like a sub, stay.) */
function snap(label, w = lastWheel(), kind = '', use = null) {
  const st = W(); if (!w) return;
  const h = st.history[st.history.length - 1];
  const state = { entries: w.entries, rot: w.rot || 0, setup: w.setup || null, last: st.last || null, final: st.final || null, round: st.round ? roundSave() : null, voidHits: st.voidHits || {}, chain: st.chain || [], activeId: st.activeId, histId: h?.id || null };
  let z; try { z = pack(state); } catch (e) { undoErr(e); return; }
  const u = { id: uid(), at: Date.now(), label: String(label || '').slice(0, 120), kind, wheelId: w.id, wheelName: w.name, ...(use ? { use } : {}), z };
  undo.push(u);
  try { fs.appendFileSync(UNDO_FILE, JSON.stringify(u) + '\n'); } catch (e) { undoErr(e); }
  if (undo.length > UNDO_MAX + 500) { undo.splice(0, undo.length - UNDO_MAX); undoWrite(); }
}
// ⏮️ the start of a wheel = its first step since its last ↺ Reset (going back to it = the wheel before its first spin)
function startOf(wheelId) {
  let i0 = -1;
  for (let i = undo.length - 1; i >= 0; i--) { const u = undo[i]; if (u.wheelId !== wheelId) continue; if (u.kind === 'reset' || u.label === 'reset the wheel') break; i0 = i; }
  if (i0 < 0) return null;
  const others = new Set(undo.slice(i0).filter(u => u.wheelId !== wheelId).map(u => u.wheelName || ''));
  return { id: undo[i0].id, at: undo[i0].at, n: undo.length - i0, others: [...others].filter(Boolean) };
}
/** The ⏪ Go back… list: newest first, `n` = how many steps back. before = a step id (the next page starts after it). */
export function undoList({ limit = 60, before = null, wheelId = null } = {}) {
  let i = undo.length - 1; if (before) { const k = undo.findIndex(u => u.id === before); if (k >= 0) i = k - 1; }
  const rows = []; for (; i >= 0 && rows.length < limit; i--) { const u = undo[i]; rows.push({ id: u.id, at: u.at, label: u.label, kind: u.kind || '', wheelId: u.wheelId, wheelName: u.wheelName, n: undo.length - i }); }
  const wid = wheelId || W().activeId;
  return { rows, more: i >= 0, total: undo.length, start: startOf(wid), first: undo[0]?.at || null };
}
export const undoCount = () => undo.length;
function giveBackUses(steps, label) { // the saved respins / streamer respins the taken-back spins used come back (the 🎟️ Free spins log says so)
  const st = W(), per = new Map(); let mine = 0;
  for (const u of steps) { if (u.use?.bank) per.set(u.use.bank, (per.get(u.use.bank) || 0) + 1); if (u.use?.mine) mine++; }
  for (const [k, n] of per) { const b = st.bank[k]; if (!b) continue; b.spins = (b.spins || 0) + n; b.used = Math.max(0, (b.used || 0) - n); spinLog({ kind: 'back', name: b.name, login: b.login, n, reason: '⏪ undo took back the respin it was used for', left: b.spins }); }
  if (mine) { st.mine.left = (st.mine.left || 0) + mine; act('spins', `got ${plural(mine, 'streamer respin')} back from ⏪ undo (${st.mine.left} left this stream)`, { icon: '↩️', who: streamerName(), kind: 'mine' }); }
}
export function undoTo(id) {
  const i = id ? undo.findIndex(u => u.id === id) : undo.length - 1; if (i < 0) throw new Error(id ? 'That step is gone (it was already taken back).' : 'Nothing to go back to.');
  const st = W(), u = undo[i];
  let s; try { s = unpack(u.z); } catch { throw new Error("That step couldn't be read, so nothing changed."); }
  if (st.reveal) revealClose(true); // (🎁 an open card pack goes away)
  queue.length = 0; clearTimeout(qTimer); clearTimeout(roundT); clearTimeout(linkT); for (const t of voidTimers) clearTimeout(t); voidTimers.length = 0; busyUntil = 0; spinning = null;
  // every wheel that changed since then goes back too: the first step after this one for each wheel = how it was then
  const done = new Set(), wheels = [];
  for (let j = i; j < undo.length; j++) {
    const x = undo[j]; if (done.has(x.wheelId)) continue; done.add(x.wheelId);
    const w = getWheel(x.wheelId); if (!w) continue;
    let o; try { o = j === i ? s : unpack(x.z); } catch { continue; }
    w.entries = o.entries || w.entries; w.rot = o.rot || 0; if ('setup' in o) w.setup = o.setup || null; delete w.resetBackup; delete w.sizeBackup;
    wheels.push(w.name);
  }
  st.last = s.last || null; st.final = s.final || null;
  giveBackUses(undo.slice(i), u.label);
  st.voidHits = s.voidHits || {}; st.chain = s.chain || [];
  if (s.activeId && getWheel(s.activeId)) st.activeId = s.activeId;
  st.round = s.round || null; if (st.round?.state === 'running') { st.round.state = 'paused'; st.round.why = 'you'; } // back in time: the timer waits for you
  // the wheel's history loses what got taken back (its stats shouldn't count it); 🧾 History → Everything keeps it, plus this undo
  if (s.histId) { const k = st.history.findLastIndex(h => h.id === s.histId); if (k >= 0) st.history.length = k + 1; else st.history = st.history.filter(h => h.at < u.at); }
  else st.history.length = 0;
  const steps = undo.length - i;
  undo.length = i; undoWrite();
  log({ kind: 'undo', wheelId: u.wheelId, wheelName: u.wheelName, text: `Went back to before: ${u.label}`, steps, others: wheels.filter(n => n !== u.wheelName), by: { name: streamerName(), source: 'you' } });
  refresh(); hooks.broadcast({ type: 'wheelUndo' }, 'overlay');
  return { label: u.label, steps, wheels };
}
/** 🧪 Test tab: ⏮️ all the way back, on a pretend wheel nobody sees (nothing goes on stream): it gets grown, shrunk, counted down,
 * voided and brought back, made the same size… then back to its start. Is it exactly how it began, and is everything else untouched? */
export function undoSelfTest(n = 14) {
  const st = W();
  if (spinning || queue.length || Date.now() < busyUntil) throw new Error('The wheel is busy right now: try again when it stops spinning.');
  if (st.round?.state === 'running') throw new Error('The round timer is running: try it when the round is over (or pause the timer first).');
  const keep = () => JSON.stringify({ active: st.activeId, last: st.last || null, final: st.final || null, round: st.round || null, bank: bankNums(st.bank), mine: st.mine.left, hist: st.history.length, steps: undo.length, chain: st.chain || [] });
  const before = keep(), w = newWheel('🧪 Undo test wheel', [{ text: 'Pizza', weight: 2 }, { text: 'Tacos' }, { text: 'Countdown', type: 'countdown', countStart: 3 }, { text: 'Sushi' }, { text: 'Burgers', weight: 3 }]);
  st.wheels.push(w);
  const want = JSON.stringify(w.entries), done = [];
  let ok = false, why = '', start = null, back = null;
  quiet = true;
  try {
    const E = w.entries, pick = i => E[i % E.length];
    for (let i = 0; i < n; i++) {
      const e = pick(i * 3 + 1), k = i % 5;
      if (k === 0) { grow(e.id, 1, {}, 'test', w.id); done.push(`grew ${e.text}`); }
      else if (k === 1) { grow(e.id, -1, {}, 'test', w.id); done.push(`shrank ${e.text}`); }
      else if (k === 2) { e.voided = 'test'; unvoid(e.id, { name: 'test', source: 'auto' }, 'test', w.id); done.push(`voided + brought back ${e.text}`); }
      else if (k === 3) { const c = E[2]; snap(`knocked one off ${c.text}`, w, 'knock'); keepSetup(w); c.count = Math.max(0, c.count - 1); done.push(`knocked one off ${c.text}`); }
      else { resetSizes(w.id); done.push('every spot the same size'); }
    }
    const changed = JSON.stringify(w.entries) !== want;
    start = startOf(w.id);
    if (!start) why = 'no start step for the pretend wheel';
    else { back = undoTo(start.id); st.history.pop(); } // (the undo's own line in the wheel's history: the pretend wheel is going away)
    const got = JSON.stringify(w.entries), after = keep();
    ok = !!start && changed && got === want && after === before;
    if (!why && !changed) why = 'the pretend changes didn\'t change the wheel';
    else if (!why && got !== want) why = 'the spots didn\'t come back exactly';
    else if (!why && after !== before) why = 'something outside the pretend wheel changed';
  } catch (e) { why = e.message; }
  finally { quiet = false; st.wheels = st.wheels.filter(x => x !== w); if (st.activeId === w.id) st.activeId = st.wheels[0]?.id; bump(); save(); }
  return { ok, why, changes: done.length, stepsBack: back?.steps || 0, start: !!start, done: done.slice(0, 20), steps: undo.length };
}

// ---------- ⏱️ the round timer ----------
// Starts when the first spin lands. Keep spinning (respins, moves) until it runs out: where it is then is the winner.
// ⚡ auto and 🔢 countdown spots pause it until you spin again. You can pause it any time.
let roundT = null;
const roundLen = w => { const r = w.opts.round; return Math.max(5, (Number(r.len) || 2) * (r.unit === 'sec' ? 1 : 60)) * 1000; };
function roundSave() { const r = W().round; if (!r) return null; return { ...r, left: r.state === 'running' ? Math.max(0, r.endsAt - Date.now()) : r.left }; }
function roundView() { const r = roundSave(); if (!r) return null; return { state: r.state, left: r.left, total: r.total, why: r.why || '', endsAt: r.state === 'running' ? Date.now() + r.left : null, wheelId: r.wheelId }; }
export const getRound = () => roundView();
function roundOn(w) { return rulesOn(w) && w.opts.round.on !== false; }
function sendRound(extra = {}) { bump(); save(); hooks.broadcast({ type: 'wheelRound', round: roundView(), ...extra }); hooks.pushState(); }
function armRound() { clearTimeout(roundT); const r = W().round; if (!r || r.state !== 'running') return; roundT = setTimeout(roundOut, Math.max(0, r.endsAt - Date.now()) + 30); }
function roundRun() { const r = W().round; r.endsAt = Date.now() + r.left; r.state = 'running'; r.why = ''; armRound(); }
function roundPause(why) { const r = W().round; if (!r || r.state !== 'running') return; r.left = Math.max(0, r.endsAt - Date.now()); r.state = 'paused'; r.why = why; clearTimeout(roundT); }
export function roundCmd(cmd, secs, by = null) {
  const st = W(), r = st.round; if (!r || r.state === 'ended') throw new Error('No round timer going. It starts when the first spin lands.');
  const who = by?.name || streamerName(), wn = getWheel(r.wheelId)?.name || '', A = (t, icon) => act('wheel', t, { icon, who, wheel: wn, kind: 'timer' }); // 🧾
  if (cmd === 'pause') { const was = r.state; roundPause('you'); if (was === 'running') A(`paused the round timer on “${wn}” (${mmss(r.left)} left)`, '⏸️'); }
  else if (cmd === 'start' || cmd === 'resume') { if (r.state === 'paused' || r.state === 'armed') { if (r.state === 'armed') r.left = r.total; roundRun(); A(`started the round timer on “${wn}” again (${mmss(r.left)} left)`, '▶️'); } }
  else if (cmd === 'add') { const ms = (Number(secs) || 30) * 1000; r.total = Math.max(5000, r.total + ms); if (r.state === 'running') { r.endsAt = Math.max(Date.now() + 1000, r.endsAt + ms); armRound(); } else r.left = Math.max(1000, r.left + ms); A(`added ${Math.round(ms / 1000)} seconds to the round timer on “${wn}”`, '➕'); }
  else if (cmd === 'end') { if (!by) A(`ended the round on “${wn}” right now`, '⏹'); if (r.state === 'running') r.left = 0; roundOut(true); return; }
  else if (cmd === 'cancel') { A(`cancelled the round on “${wn}” (no winner)`, '✕'); clearTimeout(roundT); st.round = null; sendRound(); return; }
  sendRound();
}
function roundOut(force) { // time's up!
  const st = W(), r = st.round; if (!r || r.state === 'ended') return;
  if (!force && r.state === 'running' && r.endsAt - Date.now() > 50) return armRound();
  clearTimeout(roundT); r.left = 0;
  if (spinning) { r.state = 'ending'; sendRound(); return; } // a spin is still going: whatever it lands on wins
  finalize();
}
function finalize() {
  const st = W(), r = st.round, rec = st.last; if (!r) return;
  snap('the timer ran out', getWheel(rec?.wheelId) || lastWheel(), 'final');
  r.state = 'ended'; r.left = 0; clearTimeout(roundT);
  if (!rec) { sendRound(); return; }
  st.final = { ...rec, at: Date.now() };
  const w = getWheel(rec.wheelId); countWin(w, rec.entryId); bump(); save();
  log({ kind: 'final', wheelId: rec.wheelId, wheelName: rec.wheelName, entryId: rec.entryId, text: rec.text, rule: rec.rule, pct: rec.pct, by: { name: '⏱️ Time ran out', source: 'timer' } });
  sendRound({ final: st.final }); hooks.broadcast(wheelMsg());
  sayW(w, `⏱️ TIME! The wheel has spoken: 🏆 ${rec.text}${rec.rule ? ' — ' + rec.rule.slice(0, 200) : ''}`);
  followLink(w, rec);
}
// ---------- 🔀 linked spots: win → spin another wheel / play a battle → come back ----------
// st.chain = where to come back to: [{ from: wheelId, to: wheelId }] or [{ from: wheelId, battle: listId }] (newest last)
const LINK_WAIT = 4000, BACK_WAIT = 8000;
let linkT = null;
function followLink(w, rec, mid = false) {
  const st = W(); st.chain ||= [];
  // mid = an ⚡ auto spot with a link, in the middle of a round: remember this wheel's paused timer for when we come back
  const keep = mid ? { round: st.round ? { ...st.round } : null, last: st.last ? { ...st.last } : null } : undefined;
  const e = w.entries.find(x => x.id === rec.entryId), go = e?.goTo;
  clearTimeout(linkT);
  if (go && !rec.voided && st.chain.length < 6) {
    if (go.kind === 'wheel') {
      const to = getWheel(go.id); if (!to || to.id === w.id) return note(`“${e.text}” links to a wheel that isn't there any more.`);
      st.chain.push({ from: w.id, to: to.id, keep }); save(); act('wheel', `“${e.text}” on “${w.name}” sent it to the wheel “${to.name}”`, { icon: '🔀', wheel: w.name, kind: 'link' });
      linkT = setTimeout(() => {
        st.activeId = to.id; st.show = true; refresh(); hooks.goView('wheel');
        banner(`🔀 ${esc(e.text)}<small>Off to ${esc(to.name)}!</small>`);
        sayW(w, `🔀 ${e.text} → spinning “${to.name}”!`);
        setTimeout(() => { try { request('spin', { name: `🔀 ${e.text}`, source: 'link' }, { wheelId: to.id }); } catch (err) { note(err.message); } }, 2500);
      }, LINK_WAIT);
      return;
    }
    if (go.kind === 'cards') { // 🃏 a card battle, then back
      st.chain.push({ from: w.id, cards: go.id, keep }); save(); act('wheel', `“${e.text}” on “${w.name}” sent it to a card battle`, { icon: '🔀', wheel: w.name, kind: 'link' });
      linkT = setTimeout(() => {
        banner(`🔀 ${esc(e.text)}<small>Card battle time!</small>`);
        sayW(w, `🔀 ${e.text} → card battle time!`);
        const err = hooks.openCards(go.id, go.auto, e.text);
        if (err) { note(`Couldn't open the card battle: ${err}`); st.chain.pop(); save(); }
      }, LINK_WAIT);
      return;
    }
    if (go.kind === 'battle') {
      st.chain.push({ from: w.id, battle: go.id, keep }); save(); act('wheel', `“${e.text}” on “${w.name}” sent it to a battle`, { icon: '🔀', wheel: w.name, kind: 'link' });
      linkT = setTimeout(() => {
        banner(`🔀 ${esc(e.text)}<small>Battle time!</small>`);
        sayW(w, `🔀 ${e.text} → battle time!`);
        const err = hooks.openBattle(go.id, go.auto, e.text);
        if (err) { note(`Couldn't open the battle: ${err}`); st.chain.pop(); save(); }
      }, LINK_WAIT);
      return;
    }
  }
  // a wheel we were sent to has its winner: go back to where we came from
  const top = st.chain[st.chain.length - 1];
  if (top?.to === w.id) linkT = setTimeout(() => linkBack(), BACK_WAIT);
}
/** Go back to the wheel we came from (after a linked wheel or battle is done). */
export function linkBack() {
  const st = W(); const top = (st.chain ||= []).pop(); if (!top) return false;
  const from = getWheel(top.from); save();
  if (!from) return false;
  if (top.keep) { // back in the middle of a round (we left from a linked ⚡ auto spot): the timer waits paused, like on any auto spot
    clearTimeout(roundT); st.round = top.keep.round; st.last = top.keep.last; st.final = null; save(); sendRound();
  }
  st.activeId = from.id; st.show = true; refresh(); hooks.goView('wheel');
  act('wheel', `Back to the wheel “${from.name}”`, { icon: '↩️', wheel: from.name, kind: 'link' }); // 🧾
  banner(`↩️ Back to ${esc(from.name)}`);
  return true;
}
export const linkWaiting = () => { const c = W().chain || []; return c[c.length - 1] || null; };
export function linkClear() { W().chain = []; clearTimeout(linkT); save(); }

// after every landing: start / pause the round timer
function landed(w, rec) {
  if (spinning?.kind === 'respin') respinLandAt = Date.now();
  spinning = null;
  { const r0 = W().round; landAct(w, rec, roundOn(w) && r0?.state === 'armed' && r0.wheelId === w.id && !isAutoType(rec.type) && rec.type !== 'countdown' ? ` · ⏱️ the round timer started (${mmss(r0.total)})` : ''); } // 🧾 where it landed
  if (rec.mystery && W().last?.id === rec.id) revealPack(w, rec);
  const st = W(); let r = st.round;
  if (!roundOn(w)) { if (!queue.length && rec.by?.source !== 'void' && rec.type !== 'void') followLink(w, rec); return; } // no round timer: where it stops is the win
  if (r?.state === 'ending') return finalize();
  if (!r || r.state === 'ended' || r.wheelId !== w.id) return; // no round going
  if (isAutoType(rec.type) && !queue.length && w.entries.find(x => x.id === rec.entryId)?.goTo) { // ⚡ auto spot with a link: the clock pauses and the link happens right away
    if (r.state === 'running') roundPause('auto');
    sendRound(); followLink(w, rec, true); return;
  }
  if (r.state === 'armed') { r.left = r.total; roundRun(); }
  else if (r.state === 'paused' && r.why !== 'you' && !isAutoType(rec.type) && rec.type !== 'countdown') roundRun(); // moved / respun off an auto or countdown spot: the clock goes again
  if (isAutoType(rec.type)) roundPause('auto');
  else if (rec.type === 'countdown') roundPause('countdown');
  sendRound();
}

// ---------- 🎁 hidden reveal (mystery spots) ----------
// Lands on a mystery spot: a card pack with the spot's cover pops up on stream and in the control panel. You click the pack
// (only in the control panel), the top tears off and a card comes out with the hidden words / picture. The stream follows.
const isMystery = e => !!((e?.reveal?.on || e?.type === 'mystery') && (e.reveal?.text || e.reveal?.image || e.reveal?.desc));
const revealMsg = extra => ({ type: 'wheelReveal', theme: hooks.theme() || null, ...extra });
function revealPack(w, rec) {
  const st = W(); st.reveal = { id: rec.id, wheelId: w.id, entryId: rec.entryId, cover: rec.mystery, open: false, at: Date.now() }; save();
  hooks.broadcast(revealMsg({ stage: 'pack', id: rec.id, cover: rec.mystery, wheelName: w.name, color: rec.color }));
}
/** 🎁 open the pack (Derek clicked it): the hidden side goes to every screen */
export function revealOpen(id) {
  const st = W(); if (!st.reveal && id && st.last?.id === id && st.last.mystery) { const w0 = getWheel(st.last.wheelId); if (w0) revealPack(w0, st.last); } // (closed without opening: it comes back)
  const R = st.reveal; if (!R || (id && R.id !== id)) throw new Error('That card pack is gone (the wheel spun again).');
  if (R.open) return { already: true, hidden: R.hidden };
  const w = getWheel(R.wheelId), e = w?.entries.find(x => x.id === R.entryId); if (!e?.reveal) throw new Error('That spot has no hidden side any more.');
  const hidden = { text: e.reveal.text || '', image: e.reveal.image || '', ...(e.reveal.desc ? { desc: e.reveal.desc } : {}) };
  Object.assign(R, { open: true, hidden, openedAt: Date.now() });
  const rec = st.history.find(h => h.id === R.id); if (rec) rec.revealed = hidden;
  if (st.last?.id === R.id) st.last.revealed = hidden;
  if (st.final?.id === R.id || (st.final && st.final.entryId === R.entryId && !st.final.revealed)) st.final.revealed = hidden;
  bump(); save();
  act('wheel', `opened the 🎁 mystery card on “${R.cover?.text || ''}”: ${hidden.text || '(a picture)'}`, { icon: '🎁', who: streamerName(), wheel: w?.name, kind: 'reveal' }); // 🧾
  hooks.broadcast(revealMsg({ stage: 'open', id: R.id, cover: R.cover, hidden, color: rec?.color }));
  hooks.broadcast(wheelMsg()); hooks.pushState();
  if (hidden.text && w) setTimeout(() => sayW(w, `🎁 The mystery spot “${R.cover.text}” was… ${hidden.text}!`), 1800);
  return { hidden };
}
/** 🎁 close the pop-up (on stream too) */
export function revealClose(quiet) { const st = W(), had = !!st.reveal; st.reveal = null; if (had && !quiet) save(); if (had || !quiet) hooks.broadcast(revealMsg({ stage: 'close' })); return {}; } // (a Close click always reaches every screen, even if the pack was already gone here)
export const revealState = () => { const R = W().reveal; return R ? { id: R.id, cover: R.cover, open: R.open, hidden: R.open ? R.hidden : null, theme: hooks.theme() || null } : null; };
/** 🧪 Test tab: a pretend mystery card (nothing on the wheel changes); theme = a holiday id to try its pack */
export function revealTest({ theme, text, image, desc, cover } = {}) {
  const st = W(), id = 'test-' + uid(); desc = String(desc || '').slice(0, 2000);
  st.reveal = { id, test: true, cover: { text: cover ? String(cover).slice(0, 200) : '❓ Mystery spot', image: '', ...(desc ? { info: true } : {}) }, open: false, hiddenTest: { text: text || '🎉 You found the secret: free respins for everyone!', image: image || '', ...(desc ? { desc } : {}) }, theme: theme || null };
  hooks.broadcast({ type: 'wheelReveal', theme: theme || hooks.theme() || null, stage: 'pack', id, cover: st.reveal.cover, test: true });
  return { id };
}
export function revealOpenTest(id) {
  const st = W(), R = st.reveal; if (!R?.test || R.id !== id) return revealOpen(id);
  R.open = true; R.hidden = R.hiddenTest;
  hooks.broadcast({ type: 'wheelReveal', theme: R.theme || hooks.theme() || null, stage: 'open', id, cover: R.cover, hidden: R.hidden, test: true });
  return { hidden: R.hidden };
}

// ---------- spinning ----------
/** kind: spin | respin | up | down. by: { name, login, source: 'you' | 'points' | 'mod' | 'bank' | 'mine' | 'void' } */
export function request(kind, by = {}, opts = {}) {
  const st = W(); if (!['spin', 'respin', 'up', 'down'].includes(kind)) throw new Error('Unknown wheel action');
  if ((kind === 'up' || kind === 'down') && !st.last) throw new Error('Spin the wheel first: there is no spot to move yet.');
  const why = blocked(kind, by.source); if (why) throw new Error(why);
  queue.push({ kind, by: { name: by.name || streamerName(), login: by.login || '', source: by.source || 'you', cost: by.cost || 0 }, wheelId: opts.wheelId || st.activeId, force: opts.force || null });
  pump();
  return { queued: queue.length, busy: Date.now() < busyUntil };
}
// spots can say "no respins with channel points" / "no respins from saved spins"; a finished round takes no more respins
function blocked(kind, source) {
  if (kind === 'spin' || source === 'void') return null;
  const st = W(), w = lastWheel();
  if (st.round?.state === 'ended' && st.round.wheelId === w?.id && roundOn(w) && ['points', 'bank', 'mine'].includes(source)) return 'the timer already ran out on this one.';
  if (kind !== 'respin') return null;
  const e = lastEntry(); if (!e || !rulesOn(w)) return null;
  if (isAutoType(e.type) && source !== 'you') return `“${e.text}” is an ⚡ auto spot: no respins on it.`; // (Derek: nobody can respin an auto spot; you carry on with 🎡 SPIN)
  if (source === 'points' && e.noPointRespin) return `“${e.text}” can't be respun with channel points.`;
  if (source === 'bank' && e.noBankRespin) return `“${e.text}” can't be respun with saved spins.`;
  return null;
}
// two people ask for a respin at almost the same time: the first one spins, everyone else gets a saved respin instead
let lastRespinAt = 0;
// (Derek: ALWAYS on, no matter how it's redeemed: while a respin is spinning, waiting to spin, or just landed (a few seconds), any other chat respin is saved for later instead)
let respinLandAt = 0;
function collides(w) { const secs = Number(w?.opts?.collide?.secs) || 5; return spinning?.kind === 'respin' || queue.some(j => j.kind === 'respin') || Date.now() - respinLandAt < secs * 1000; }
function pump() {
  clearTimeout(qTimer);
  if (!queue.length) return;
  const wait = busyUntil - Date.now();
  if (wait > 0) { qTimer = setTimeout(pump, wait + 50); return; }
  const job = queue.shift(), n0 = undo.length;
  try { run(job); } catch (e) { if (undo.length > n0) { undo.length = n0; undoWrite(); } /* (a spin that couldn't happen leaves no ⏪ step) */ note(e.message); if (job.by.source === 'bank') refundBank(job.by); if (job.by.source === 'mine') { W().mine.left++; save(); } }
  if (queue.length) qTimer = setTimeout(pump, Math.max(200, busyUntil - Date.now() + 50));
}
const voidTimers = [];
function run({ kind, by, wheelId, force }) { // force = a spot id to land on (Test tab only)
  const st = W();
  let w = getWheel(wheelId) || active();
  if ((kind === 'up' || kind === 'down' || kind === 'respin') && st.last) w = getWheel(st.last.wheelId) || w; // respins and moves act on the wheel that was just spun
  const why = blocked(kind, by.source); if (why) throw new Error(why);
  const r = st.round, live = r && r.wheelId === w.id && !['ended'].includes(r.state);
  // pressing SPIN while a round is going = a respin (and it gets the timer going again after an auto / countdown spot)
  if (kind === 'spin' && live && roundOn(w) && st.last) kind = 'respin';
  // a respin gets the timer going again after an auto / countdown spot (if you paused it yourself, only you can restart it)
  if (kind === 'respin' && live && roundOn(w) && r.state === 'paused' && (r.why !== 'you' || by.source === 'you')) roundRun();
  snap(kind === 'spin' ? `a new spin of “${w.name}”` : kind === 'respin' ? `${by.name}'s respin${by.source === 'bank' ? ' (a saved respin)' : by.source === 'mine' ? ' (a streamer respin)' : ''}` : `${by.name} moved it ${kind}`, w, kind, by.source === 'bank' ? { bank: bkey(by.login || by.name) } : by.source === 'mine' ? { mine: 1 } : null);
  keepSetup(w); // (↺ the wheel as you set it up: remembered right before the first spin since the last reset)
  if (kind === 'spin') { // a fresh spin: last winner leaves (if set), finished countdowns leave, a new round timer gets ready
    const sl0 = layout(w);
    if (w.removeWinner && st.last?.wheelId === w.id) { const e = w.entries.find(x => x.id === st.last.entryId); if (e && sl0.length > 1) e.on = false; }
    for (const e of w.entries) if ((e.type === 'countdown' || e.type === 'autocount') && e.count <= 0 && e.on) e.on = false;
    if (!roundOn(w) && st.last?.wheelId === w.id) countWin(w, st.last.entryId); // no round timer: the last landing was the winner
    hideUsedUp(w);
    st.final = null; st.last = null;
    st.round = roundOn(w) ? { wheelId: w.id, state: 'armed', total: roundLen(w), left: roundLen(w), why: '' } : null;
  }
  const sl = layout(w); if (!sl.length) throw new Error(`"${w.name}" has no spots to land on.`);
  if (kind === 'up' || kind === 'down') { if (!st.last || !sl.some(s => s.e.id === st.last.entryId)) throw new Error('That spot is not on the wheel any more.'); }
  if ((kind === 'respin' || kind === 'up' || kind === 'down') && !st.last) kind = 'spin';
  const rot0 = w.rot || 0;
  let idx, to, dur, phi;
  if (kind === 'spin' || kind === 'respin') {
    const r0 = rnd() * TAU; idx = force ? sl.findIndex(s => s.e.id === force) : -1; if (idx < 0) idx = sl.findIndex(s => r0 >= s.a0 && r0 < s.a1); if (idx < 0) idx = sl.length - 1;
    const s = sl[idx]; phi = s.a0 + (s.a1 - s.a0) * (.1 + rnd() * .8); // never right on a line
    dur = Math.max(2, Math.min(60, Number(w.spinSecs) || 10)) * (kind === 'respin' ? .8 : 1);
    const turns = Math.max(2, Math.round(dur * .9 * (Number(w.opts.speed) || 1)));
    to = rot0 + turns * TAU + mod(-phi - rot0, TAU);
    if (kind === 'respin') lastRespinAt = Date.now();
  } else {
    const cur = sl.findIndex(s => s.e.id === st.last.entryId);
    idx = mod(cur + (kind === 'up' ? -1 : 1), sl.length); const s = sl[idx]; phi = (s.a0 + s.a1) / 2;
    to = rot0 + (mod(-phi - rot0 + Math.PI, TAU) - Math.PI); dur = 1.6;
  }
  const s = sl[idx], prev = st.last, rules = rulesOn(w);
  // leaving a countdown spot that already had one knocked off? give it back (not ⚡🔢 auto + countdown: an auto spot already ran when it landed)
  if (kind !== 'spin' && prev?.knocked) { const pe = getWheel(prev.wheelId)?.entries.find(e => e.id === prev.entryId); if (pe && pe.type === 'countdown') pe.count = Math.min(pe.countStart, pe.count + 1); }
  const spinId = kind === 'spin' ? uid() : prev?.spinId || uid();
  const type = rules ? s.e.type : 'timer';
  const rec = { id: uid(), at: Date.now(), wheelId: w.id, wheelName: w.name, kind, by: { ...by }, spinId, entryId: s.e.id, text: s.e.text, rule: rules ? s.e.rule || '' : '', pct: s.pct, color: s.color, spots: sl.length, type, sound: s.e.sound || '', link: s.e.link || '',
    from: kind === 'spin' ? null : prev ? { entryId: prev.entryId, text: prev.text, pct: prev.pct } : null };
  if (type === 'countdown' || type === 'autocount') { rec.countBefore = s.e.count; if (s.e.autoKnock && s.e.count > 0) { s.e.count--; rec.knocked = true; } rec.countLeft = s.e.count; }
  if (by.source === 'void' && type !== 'void') rec.voided = true;
  if (isMystery(s.e) && type !== 'void' && by.source !== 'void') rec.mystery = { text: s.e.text, image: s.e.image || '', ...(s.e.reveal?.desc ? { info: true } : {}) }; // 🎁 (the cover: the hidden side only goes out when you open the pack; 📖 info = it opens as a big info card)
  if (st.reveal) revealClose(true); // (a new spin: an open card pack goes away)
  st.history.push(rec); if (st.history.length > 50000) st.history = st.history.slice(-50000);
  w.rot = mod(to, TAU);
  st.last = { ...rec };
  st.show = true; bump();
  spinning = { kind, at: Date.now() };
  busyUntil = Date.now() + dur * 1000 + (by.source === 'points' || by.source === 'bank' ? 4500 : 1500);
  save();
  hooks.broadcast({ type: 'wheelSpin', wheel: { ...view(w), rot: rot0 }, from: rot0, to, dur, ease: kind === 'up' || kind === 'down' ? 'inout' : 'out', kind, by: rec.by, index: idx, result: rec, round: roundView() });
  hooks.pushState();
  voidTimers.push(setTimeout(() => landed(w, rec), dur * 1000 + 100));
  if (type === 'void') voidLanded(w, s, rec, by, dur);
  else if (by.source === 'void') voidTimers.push(setTimeout(() => { // the void eats this spot for the rest of the stream
    s.e.voided = streamKey();
    log({ kind: 'void', wheelId: w.id, wheelName: w.name, entryId: s.e.id, text: s.e.text, by: { name: `${VX} The void`, source: 'void' } });
    refresh(); banner(`${VX} VOIDED!<small>${esc(s.e.text)} is gone for the rest of the stream</small>`);
    sayW(w, `${VX} The void ate “${s.e.text}”! It's off the wheel for the rest of the stream… unless someone saves it with a sub, gift sub, bits or a donation 👀`);
  }, dur * 1000 + 2200));
  if ((by.source === 'points' || by.source === 'bank') && type !== 'void') {
    const what = kind === 'respin' ? `used a ${RX} RESPIN` : kind === 'up' ? 'moved the wheel ⬆️ UP a spot' : kind === 'down' ? 'moved the wheel ⬇️ DOWN a spot' : 'spun the wheel 🎡';
    setTimeout(() => sayW(w, `🎡 ${by.name} ${what}! It landed on: ${s.e.text}${rec.rule ? ' — ' + rec.rule.slice(0, 200) : ''}`), dur * 1000 + 300);
  }
  return rec;
}

// ---------- 🕳️ the void ----------
// Lands on VOID: it respins by itself and whatever it lands on next is gone for the rest of the stream.
// Lands on VOID again while respinning: VOID grows (in [landings] times it would fill the whole wheel) and respins again.
function voidLanded(w, s, rec, by, dur) {
  const st = W(), v = w.opts.void, N = Math.max(1, Number(v.landings) || 5);
  busyUntil = Date.now() + dur * 1000 + 200;
  if (by.source === 'void') { // VOID landed on VOID: it grows
    const hits = (st.voidHits[w.id] ||= { n: 0, base: s.pct / 100, stream: streamKey() });
    if (hits.stream !== streamKey()) Object.assign(hits, { n: 0, base: s.pct / 100, stream: streamKey() });
    hits.n++;
    const share = Math.min(.985, hits.base + (1 - hits.base) * hits.n / N);
    voidTimers.push(setTimeout(() => {
      setShare(w, s.e, share);
      log({ kind: 'voidgrow', wheelId: w.id, wheelName: w.name, entryId: s.e.id, text: s.e.text, pct: Math.round(share * 1000) / 10, hits: hits.n, of: N, by: { name: `${VX} The void`, source: 'void' } });
      refresh();
      if (hits.n >= N) {
        if (v.doomsday) return doomsday(w);
        banner(`${VX} THE VOID IS FULL<small>It can't grow any more. Spin again when you're ready.</small>`); return;
      }
      banner(`${VX} THE VOID GROWS!<small>It's now ${Math.round(share * 100)}% of the wheel… and it's still hungry</small>`);
      sayW(w, `${VX} The void landed on itself and GREW to ${Math.round(share * 100)}% of the wheel! (${hits.n}/${N}) It spins again…`);
      voidTimers.push(setTimeout(() => { try { request('respin', { name: `${VX} The void`, source: 'void' }, { wheelId: w.id }); } catch (e) { note(e.message); } }, 2400));
    }, dur * 1000 + 300));
    return;
  }
  voidTimers.push(setTimeout(() => banner(`${VX} THE VOID!<small>Respinning… whatever it lands on is gone for the rest of the stream</small>`), dur * 1000 + 300));
  voidTimers.push(setTimeout(() => { try { request('respin', { name: `${VX} The void`, source: 'void' }, { wheelId: w.id }); } catch (e) { note(e.message); } }, dur * 1000 + 2600));
}
function doomsday(w) {
  const name = streamerName();
  log({ kind: 'doomsday', wheelId: w.id, wheelName: w.name, text: `${name} will return for Doomsday`, by: { name: `${VX} The void`, source: 'void' } });
  save();
  hooks.broadcast({ type: 'wheelDoom', text: `${name.toUpperCase()} WILL RETURN FOR DOOMSDAY!!!` }, 'overlay');
  hooks.broadcast({ type: 'toast', text: `${VX} DOOMSDAY: the stream ends in 15 seconds.` }, 'control');
  hooks.obsDoom().catch(e => note('OBS: ' + e.message));
}

// ---------- after it lands: knock one off ----------
export function knock(delta = -1) {
  const st = W(), e = lastEntry(); if (!e || (e.type !== 'countdown' && e.type !== 'autocount')) throw new Error('The last spot is not a countdown spot.');
  snap(delta < 0 ? `knocked one off ${e.text}` : `put one back on ${e.text}`, lastWheel(), 'knock'); keepSetup(lastWheel());
  e.count = Math.max(0, Math.min(e.countStart, e.count + delta)); st.last.countLeft = e.count;
  if (delta < 0) st.last.knocked = true;
  log({ kind: 'knock', wheelId: st.last.wheelId, wheelName: st.last.wheelName, entryId: e.id, text: e.text, amount: delta, countLeft: e.count, by: { name: streamerName(), source: 'you' } });
  refresh();
  return e.count;
}

// ---------- spins people have saved up (given by you, subs, bits, collisions…) ----------
const bkey = login => norm(String(login || '').replace(/^@/, ''));
export function giveSpins(who, n, reason = '', by = {}) {
  const st = W(), name = String(who || '').replace(/^@/, '').trim(); const k = bkey(name); if (!k) throw new Error('Who gets the spins?');
  n = Math.round(Number(n) || 0); if (!n) throw new Error('How many spins?');
  const b = st.bank[k] ||= { name, login: name.toLowerCase(), spins: 0, got: 0, used: 0 };
  if (/[A-Z]/.test(name) || !b.name) b.name = name;
  b.spins = Math.max(0, b.spins + n); if (n > 0) b.got += n;
  b.log ||= []; b.log.unshift({ at: Date.now(), n, reason: String(reason || '').slice(0, 120) }); b.log = b.log.slice(0, 50);
  st.grants.push({ id: uid(), at: Date.now(), login: b.login, name: b.name, amount: n, reason: String(reason || '').slice(0, 120), by: by.name || streamerName() }); if (st.grants.length > 20000) st.grants = st.grants.slice(-20000);
  act('spins', `${n > 0 ? 'got' : 'lost'} ${plural(Math.abs(n), 'saved respin')}${reason ? ` (${String(reason).slice(0, 120)})` : ''}${by.name && by.name !== 'auto' ? ` · from ${by.name}` : ''} · has ${b.spins}`, { icon: n > 0 ? '🎁' : '➖', who: b.name, kind: n > 0 ? 'given' : 'taken' }); // 🧾
  bump(); save(); hooks.pushState();
  return b.spins;
}
// 🎟️ the free-spins log (History → 🎟️ Free spins): every saved spin used, and every one given back (given ones are in st.grants)
const SPIN_W = { used: ['🔁', 'used'], back: ['↩️', 'got back'], taken: ['➖', 'lost'] };
export function spinLog(rec) {
  const st = W(); (st.spinLog ||= []).push({ id: uid(), at: Date.now(), ...rec }); if (st.spinLog.length > 20000) st.spinLog = st.spinLog.slice(-20000);
  const [icon, verb] = SPIN_W[rec.kind] || ['🎟️', rec.kind]; act('spins', `${verb} ${plural(rec.n || 1, 'saved respin')}${rec.reason ? ` (${rec.reason})` : ''}${rec.wheel ? ` on “${rec.wheel}”` : ''}${rec.left != null ? ` · ${rec.left} left` : ''}`, { icon, who: rec.name, kind: rec.kind }); // 🧾
}
function refundBank(by) { const b = W().bank[bkey(by.login || by.name)]; if (b) { b.spins++; b.used = Math.max(0, b.used - 1); spinLog({ kind: 'back', name: b.name, login: b.login, n: 1, reason: 'the respin couldn\'t spin, so it went back', left: b.spins }); save(); } }
export function useMine() { // the streamer's own respins: a few per stream (3 by default), they come back when a new stream starts
  const st = W(); if (!st.last) throw new Error('Spin the wheel first.');
  if ((st.mine.left || 0) <= 0) throw new Error(`No streamer respins left this stream (you get ${st.mine.perStream} each stream).`);
  st.mine.left--; save();
  try { const r = request('respin', { name: streamerName(), source: 'mine' }); act('spins', `used a 🎟️ streamer respin (${st.mine.left} left this stream)`, { icon: '🎟️', who: streamerName(), kind: 'mine' }); return { ...r, left: st.mine.left }; } catch (e) { st.mine.left++; save(); throw e; }
}
const streamKey = () => db.stream?.startedAt || W().streamAt || (W().streamAt = Date.now());
export function newStream() {
  const st = W(); let voided = 0, maxed = 0;
  st.mine.left = st.mine.perStream; st.streamAt = Date.now(); st.voidHits = {};
  for (const w of st.wheels) for (const e of w.entries) { if (e.voided) voided++; e.voided = null; if (e.type === 'timermax') { if (e.wins) maxed++; e.wins = 0; if (e.maxedOff) { e.on = true; e.maxedOff = false; } } }
  act('stream', `New stream on the wheels: ${st.mine.perStream} streamer respins back${voided ? `, ${plural(voided, 'voided spot')} back on` : ''}${maxed ? `, max wins counted from 0 again on ${plural(maxed, 'spot')}` : ''}`, { icon: '🎡', kind: 'newstream' }); // 🧾
  refresh();
}
const monthKey = () => new Date().toISOString().slice(0, 7);
/** bring a voided spot back. by.source 'you' = you did it yourself (1 per month if that's on); money pop-ups don't count */
export function unvoid(entryId, by = {}, reason = '', wheelId, force) {
  const st = W(), w = getWheel(wheelId) || active(), e = w?.entries.find(x => x.id === entryId && x.voided) || w?.entries.find(x => x.voided && norm(x.text) === norm(entryId));
  if (!e) throw new Error('That spot is not voided.');
  const mine = (by.source || 'you') === 'you';
  let broke = false;
  if (mine && w.opts.void.monthly !== false) {
    if (st.bringBack.month !== monthKey()) st.bringBack = { month: monthKey(), used: 0 };
    if (st.bringBack.used >= 1) { if (!force) return { needOverride: true, text: e.text }; broke = true; }
    st.bringBack.used++;
  }
  snap(`brought back ${e.text}`, w, 'unvoid'); keepSetup(w);
  e.voided = null;
  log({ kind: 'unvoid', wheelId: w.id, wheelName: w.name, entryId: e.id, text: e.text, reason: String(reason || '').slice(0, 120), broke, by: { name: by.name || streamerName(), login: by.login || '', source: by.source || 'you' } });
  refresh();
  if (broke) hooks.broadcast({ type: 'wheelSiren', who: streamerName(), text: e.text }, 'overlay'); // 🚨
  else banner(`${VX} SAVED FROM THE VOID!<small>${esc(by.name || '')} brought back ${esc(e.text)}</small>`);
  return { text: e.text, broke };
}
// chat: !respin uses one of your saved spins, !myspins tells you how many you have, and "up" / "down" after a move redemption
const movers = new Map(); // login -> who redeemed "Move a spot" and is choosing up or down
const doublers = new Map(); // login -> who redeemed "Double trouble" and is typing which spot
/** ✌️ Double trouble: that spot doubles its share of the wheel (others shrink evenly; the void's size stays the same; at most 90%) */
function doubleSpot(w, e, by) {
  if (e.type === 'void') throw new Error("channel points can't change the void.");
  if (e.voided) throw new Error(`“${e.text}” is voided tonight.`);
  if (e.on === false || !(e.weight > 0)) throw new Error(`“${e.text}” isn't on the wheel right now.`);
  snap(`doubled ${e.text}`, w, 'double'); keepSetup(w);
  const before = pctOf(w, e), voidE = w.entries.find(x => x.type === 'void' && x.on !== false && !x.voided);
  setShare(w, e, Math.min(.9, before / 100 * 2), voidE && voidE !== e ? [voidE] : []);
  const after = pctOf(w, e);
  log({ kind: 'grow', wheelId: w.id, wheelName: w.name, entryId: e.id, text: e.text, amount: Math.round((after - before) * 10) / 10, before, after, reason: 'double trouble', by: { name: by.name, login: by.login || '', source: 'points', cost: by.cost || 0 } });
  refresh();
  banner(`✌️ DOUBLE TROUBLE!<small>${esc(by.name || '')} doubled ${esc(e.text)}: ${before}% → ${after}% of the wheel</small>`);
  return { before, after };
}
export function wheelChat(m) {
  const st = W(), t = String(m.text || '').trim().toLowerCase(), cmd = t.split(/\s+/)[0];
  const dt = doublers.get(m.login);
  if (dt && t && !t.startsWith('!')) { // ✌️ they're telling us which spot to double
    const w = getWheel(dt.wheelId) || lastWheel() || active(), e = findSpot(w, m.text);
    if (!e) { sayW(w, `✌️ @${m.name} I couldn't find a spot called “${String(m.text).slice(0, 40)}”. Type part of its name (you have ${Math.max(1, Math.ceil((dt.at + 120000 - Date.now()) / 60000))} min).`); return true; }
    doublers.delete(m.login);
    try { const r = doubleSpot(w, e, { name: m.name, login: m.login, cost: dt.cost }); logRedeem(dt.r, `doubled “${e.text}” (${r.before}% → ${r.after}%)`); sayW(w, `✌️ DOUBLE TROUBLE! @${m.name} doubled “${e.text}”: now ${r.after}% of the wheel!`); }
    catch (err) { note(`${m.name}: ${err.message}`); logRedeem(dt.r, err.message); sayW(w, `✌️ Sorry @${m.name}, ${err.message} Pick another spot!`); doublers.set(m.login, dt); }
    return true;
  }
  const mv = movers.get(m.login);
  if (mv && /^(up|down)\b/.test(t)) {
    movers.delete(m.login);
    const kind = t.startsWith('up') ? 'up' : 'down';
    if (lockedKind(lastWheel(), kind)) { logRedeem(mv.r, 'the wheel is locked'); sayW(lastWheel(), `🎡 Sorry @${m.name}, this wheel is locked right now 💜`); return true; }
    try { request(kind, { name: m.name, login: m.login, source: 'points', cost: mv.cost }); logRedeem(mv.r, `moved it ${kind} (typed "${t.slice(0, 10)}")`); }
    catch (e) { note(`${m.name}: ${e.message}`); logRedeem(mv.r, e.message); sayW(lastWheel(), `🎡 Sorry @${m.name}, ${e.message} 💜`); }
    return true;
  }
  if (cmd === String(st.cmd.spins || '').toLowerCase()) { const b = st.bank[bkey(m.login)]; say(b?.spins ? `🎡 @${m.name} you have ${b.spins} wheel respin${b.spins === 1 ? '' : 's'} saved up! Type ${st.cmd.respin} to use one.` : `🎡 @${m.name} you don't have any wheel respins right now — but stick around, they come your way! 💜`); return true; }
  if (cmd !== String(st.cmd.respin || '').toLowerCase()) return false;
  const b = st.bank[bkey(m.login)], lw = lastWheel();
  if (lockedKind(lw, 'respin')) { say(`🎡 @${m.name} this wheel is locked right now, so no respins — yours ${b && b.spins > 1 ? 'are' : 'is'} safe for later! 💜`); return true; }
  if (lw && lw.opts.bankRespin === false) { say(`🎡 @${m.name} saved respins can't be used on this wheel tonight — yours are safe for later! 💜`); return true; }
  if (!b || b.spins <= 0) { say(`🎡 Aw @${m.name}, you don't have any wheel respins right now! 💜 Keep hanging out and you might earn some.`); return true; }
  if (!st.last) { say(`🎡 @${m.name} hang tight, the wheel hasn't been spun yet! Your ${b.spins} respin${b.spins === 1 ? ' is' : 's are'} safe.`); return true; }
  const why = blocked('respin', 'bank'); if (why) { say(`🎡 Sorry @${m.name}, ${why} Your respin${b.spins === 1 ? ' is' : 's are'} still saved! 💜`); return true; }
  if (collides(lw)) { say(`🎡 @${m.name} someone beat you to it by a hair! Your respin is still saved (${b.spins}) 💜`); log({ kind: 'collide', wheelId: lw.id, wheelName: lw.name, text: 'Respin came in at the same time: kept for later', by: { name: m.name, login: m.login, source: 'bank' } }); bump(); return true; }
  b.spins--; b.used++; b.usedLog ||= []; b.usedLog.unshift(Date.now()); b.usedLog = b.usedLog.slice(0, 100); spinLog({ kind: 'used', name: b.name, login: b.login, n: 1, reason: `typed ${st.cmd.respin}`, wheel: lw?.name || '', left: b.spins }); save();
  try { request('respin', { name: m.name, login: m.login, source: 'bank' }); say(`🎡 @${m.name} used a saved respin! ${RX} Respinning… (${b.spins} left)`); }
  catch (e) { b.spins++; b.used--; spinLog({ kind: 'back', name: b.name, login: b.login, n: 1, reason: `couldn't spin: ${e.message}`, left: b.spins }); save(); say(/auto spot/.test(e.message) ? `😏 Nice try @${m.name}, sneaky sneaky! No respins on an ⚡ auto spot. Your respin is still saved for later (${b.spins}) 💜` : `🎡 @${m.name} ${e.message} Your respin is still saved.`); }
  return true;
}
// subs, gift subs, bits and donations ("money"): with the wheel on stream you get a pop-up to grow / shrink spots, give respins
// or bring back a voided spot; with the wheel off stream, the automatic spins (if set) are given.
function addBoost(b) {
  const st = W();
  if (b.kind === 'gift' && b.login) { // a gift bomb arrives one sub at a time: fold them into one pop-up
    const g = st.boosts.find(x => x.kind === 'gift' && x.login === b.login && Date.now() - x.at < 15000);
    if (g) { g.count += b.count || 1; g.suggest += b.suggest; g.title = `${g.name} gifted ${g.count} sub${g.count === 1 ? '' : 's'}!`; bump(); sendBoosts(); return; }
  }
  st.boosts.unshift({ id: uid(), at: Date.now(), count: 1, ...b }); st.boosts = st.boosts.slice(0, 50);
  bump(); save(); sendBoosts();
}
function sendBoosts() { hooks.broadcast({ type: 'wheelBoosts', boosts: W().boosts }, 'control'); }
const popWheel = () => active();
const popOn = kind => { const st = W(), w = popWheel(), p = w?.opts.pop; if (!st.show || !p?.on || !p[kind]) return false; const any = p.grow || (p.shrink) || p.spins || (p.unvoid && w.opts.void.on); return !!any; };
export function onSub(s) {
  const st = W(), a = st.auto, mult = a.tierMult ? (s.tier || 1) : 1, kind = s.kind === 'gift' ? 'gift' : 'sub';
  const per = s.kind === 'gift' ? a.giftSpins : a.subSpins, n = Math.max(1, (per || 1) * mult);
  if (popOn(kind)) return addBoost({ kind, login: s.login, name: s.name || 'Anonymous', icon: s.kind === 'gift' ? '🎁' : '⭐', title: s.kind === 'gift' ? `${s.name || 'Anonymous'} gifted a sub!` : `${s.name} ${s.kind === 'resub' ? 'resubbed' : 'subscribed'}${s.tier > 1 ? ` (tier ${s.tier})` : ''}!`, suggest: n, reason: s.kind === 'gift' ? 'gift sub' : s.kind });
  if (!s.login || !(per > 0)) return;
  giveSpins(s.name || s.login, per * mult, s.kind === 'gift' ? `gifted a sub to ${s.recipient || 'someone'}` : s.kind === 'resub' ? 'resubbed' : 'subscribed', { name: 'auto' });
  note(`${s.name} got ${per * mult} wheel respin(s) for ${s.kind === 'gift' ? 'a gift sub' : 'subbing'}.`);
}
export function onBits(c) {
  const st = W(), a = st.auto;
  if (c.bits >= (a.popBits || 1) && popOn('bits')) return addBoost({ kind: 'bits', login: c.login, name: c.name || 'Anonymous', icon: '💎', title: `${c.name || 'Anonymous'} cheered ${c.bits.toLocaleString()} bits!`, suggest: Math.max(1, a.bitsPer > 0 ? Math.floor(c.bits / a.bitsPer) * (a.bitsSpins || 1) : 1), reason: `${c.bits} bits` });
  if (!(a.bitsPer > 0) || !c.login) return;
  const n = Math.floor(c.bits / a.bitsPer) * (a.bitsSpins || 1); if (n <= 0) return;
  giveSpins(c.name || c.login, n, `cheered ${c.bits} bits`, { name: 'auto' }); note(`${c.name} got ${n} wheel respin(s) for ${c.bits} bits.`);
  say(`🎡 Thanks for the bits @${c.name}! You got ${n} wheel respin${n === 1 ? '' : 's'} — type ${st.cmd.respin} to use one.`);
}
export function onMoney({ name, amount, currency = 'USD', source = '' }) {
  const a = W().auto; amount = Number(amount) || 0; const cur = currency && currency !== 'USD' ? ` ${currency}` : '';
  if (!popOn('money')) { note(`💵 ${name} donated $${amount}${cur}${source ? ' (' + source + ')' : ''}.`); return; }
  addBoost({ kind: 'money', login: String(name || '').toLowerCase(), name: String(name || 'Someone').slice(0, 40), icon: '💵', title: `${name} donated ${cur ? amount + cur : '$' + amount.toLocaleString()}!`, suggest: Math.max(1, a.dollarsPer > 0 ? Math.floor(amount / a.dollarsPer) : 1), reason: `$${amount}${cur} donation${source ? ' (' + source + ')' : ''}` });
}
export function boostAct(id, { action, n, entryId, grows, text }) {
  const st = W(), b = st.boosts.find(x => x.id === id); if (!b) throw new Error('That pop-up is already done.');
  if (action === 'dismiss') { st.boosts = st.boosts.filter(x => x.id !== id); bump(); save(); sendBoosts(); hooks.pushState(); return { msg: '' }; }
  const money = b.kind !== 'points', by = { name: b.name, login: b.login || '', source: money ? 'auto' : 'points', cost: b.cost || 0 }, why = b.reason || b.kind; let msg = '';
  n = Math.max(1, Math.round(Number(n) || 1));
  const w = popWheel(), pick = () => { const e = (entryId && w.entries.find(x => x.id === entryId)) || findSpot(w, text, money); if (!e) throw new Error(`No spot called “${text || ''}” on this wheel.`); return e; };
  if (action === 'grow' || action === 'shrink') { const e = pick(), pct = grow(e.id, action === 'shrink' ? -n : n, by, why, w.id, money); msg = `${action === 'shrink' ? '📉 Shrunk' : '📈 Grew'} “${e.text}” for ${b.name} (now ${pct}% of the wheel).`; }
  else if (action === 'unvoid') { const r = unvoid(entryId || text, by, why, w.id); msg = `${VX} ${b.name} saved “${r.text}” from the void.`; sayW(w, `${VX} @${b.name} saved “${r.text}” from the void! It's back on the wheel 💜`); }
  else if (action === 'growMany') { const list = (grows || []).filter(g => g.n > 0); if (!list.length) throw new Error('Pick how many grows for at least one spot.'); for (const g of list) grow(g.entryId, g.n, by, why, w.id, money); msg = `📈 Grew ${list.length} spots for ${b.name}.`; }
  else if (action === 'spins') { const left = giveSpins(b.name, n, why, { name: streamerName() }); msg = `🎟️ ${b.name} got ${n} respin${n === 1 ? '' : 's'} (has ${left}).`; say(`🎡 @${b.name} thank you! You got ${n} wheel respin${n === 1 ? '' : 's'} — type ${st.cmd.respin} whenever you want to use ${n === 1 ? 'it' : 'one'}! 💜`); }
  st.boosts = st.boosts.filter(x => x.id !== id); bump(); save(); sendBoosts(); hooks.pushState();
  return { msg };
}

// ---------- growing and shrinking spots: ± 10% of the whole wheel, the other spots make room ----------
// While the 🕳️ VOID is on the wheel it keeps its size when others change, and only money can grow or shrink it.
function shares(w) { const sl = layout(w), tot = sl.reduce((a, s) => a + s.e.weight, 0) || 1; return { sl, tot }; }
function setShare(w, e, share, frozen = []) {
  const { sl, tot } = shares(w);
  const fixed = sl.filter(s => s.e !== e && frozen.includes(s.e)).reduce((a, s) => a + s.e.weight, 0);
  const others = sl.filter(s => s.e !== e && !frozen.includes(s.e)), oTot = others.reduce((a, s) => a + s.e.weight, 0);
  const room = 1 - fixed / tot; share = Math.max(.005, Math.min(room - .005 * Math.max(1, others.length), share));
  if (!others.length) return;
  const want = share * tot, left = tot - fixed - want;
  e.weight = Math.round(want * 10000) / 10000;
  for (const s of others) s.e.weight = Math.max(.0001, Math.round(s.e.weight / (oTot || 1) * left * 10000) / 10000);
}
const pctOf = (w, e) => { const { tot } = shares(w); return Math.round(e.weight / tot * 1000) / 10; };
export function grow(entryId, amount = 1, by = {}, reason = '', wheelId, money) {
  const st = W(), w = getWheel(wheelId) || (st.last && getWheel(st.last.wheelId)?.entries.some(e => e.id === entryId) ? getWheel(st.last.wheelId) : active());
  const e = w?.entries.find(x => x.id === entryId); if (!e) throw new Error('No such spot.');
  if (e.voided) throw new Error(`“${e.text}” is voided. Bring it back first.`);
  if (e.type === 'void' && !money && by.source && !['you', 'mod'].includes(by.source)) throw new Error('Only money (subs, gift subs, bits, donations) or the streamer can grow or shrink the VOID.');
  snap(`${amount > 0 ? 'grew' : 'shrank'} ${e.text}`, w, 'grow'); keepSetup(w); // (⏪ remembered before anything changes, even a hidden spot coming back on)
  if (!e.on || !(e.weight > 0)) { e.on = true; e.weight = e.weight > 0 ? e.weight : 1; }
  const before = pctOf(w, e), step = (Number(w.opts.growPct) || 10) / 100;
  const voidE = w.entries.find(x => x.type === 'void' && x.on !== false && !x.voided);
  setShare(w, e, before / 100 + amount * step, voidE && voidE !== e ? [voidE] : []);
  const after = pctOf(w, e);
  log({ kind: 'grow', wheelId: w.id, wheelName: w.name, entryId: e.id, text: e.text, amount: Math.round((after - before) * 10) / 10, before, after, reason: String(reason || '').slice(0, 120), by: { name: by.name || streamerName(), login: by.login || '', source: by.source || 'you', cost: by.cost || 0 } });
  refresh();
  if (by.source === 'points' || by.source === 'auto') banner(amount > 0 ? `📈 ${esc(e.text)} GREW!<small>${esc(by.name || '')} made it ${after}% of the wheel</small>` : `📉 ${esc(e.text)} SHRANK!<small>${esc(by.name || '')} made it ${after}% of the wheel</small>`);
  return after;
}
// ↺ the wheel as you set it up (1.67.2, Derek: "unless I reset the wheel leave it as is; if I reset bring it back to the original
// before any spins"): remembered right before the first change since the last reset (a spin, a grow / shrink, a double, a bring-back,
// a knock), kept up to date when YOU change spots in the ✏️ Spots list, and put back by ↺ Reset wheel. Nothing else resets it.
const SETUP_KEYS = ['weight', 'on', 'count', 'wins', 'maxedOff', 'voided'];
const setupOf = e => ({ weight: e.weight, on: e.on !== false, count: e.count ?? null, wins: e.wins ?? null, maxedOff: e.maxedOff ?? null, voided: e.voided || null });
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
function keepSetup(w) { if (w && !w.setup) w.setup = { at: Date.now(), e: Object.fromEntries(w.entries.map(e => [e.id, setupOf(e)])) }; }
/** the ✏️ Spots list saved: what you changed yourself is part of your setup (the game's changes since the first spin aren't) */
export function setupEdit(w, before) {
  if (!w?.setup) return; const old = new Map((before || []).map(e => [e.id, setupOf(e)])), S = w.setup.e;
  for (const e of w.entries) { const o = old.get(e.id), now = setupOf(e); if (!o || !S[e.id]) { S[e.id] = now; continue; } for (const k of SETUP_KEYS) if (!same(now[k], o[k])) S[e.id][k] = now[k]; }
  for (const id of Object.keys(S)) if (!w.entries.some(e => e.id === id)) delete S[id];
}
function putBack(e, s) { for (const k of SETUP_KEYS) { const v = s[k]; if (k === 'on') e.on = v !== false; else if (k === 'weight') e.weight = v; else if (k === 'voided') e.voided = v || null; else if (v == null) delete e[k]; else e[k] = v; } }
/** what ↺ Reset wheel would change (nothing changes): [{ text, was, now }] in plain words */
export function setupDiff(wheelId) {
  const w = getWheel(wheelId) || active(); if (!w?.setup) return { at: null, rows: [] };
  const tot = es => es.filter(e => e.on !== false && !e.voided && e.weight > 0).reduce((a, e) => a + e.weight, 0) || 1;
  const fake = w.entries.map(e => ({ ...e, ...(w.setup.e[e.id] || {}) })), T0 = tot(fake), T1 = tot(w.entries), pc = (e, T) => e.on !== false && !e.voided && e.weight > 0 ? Math.round(e.weight / T * 1000) / 10 + '%' : e.voided ? 'voided' : 'invisible';
  const rows = [];
  for (const e of w.entries) { const s = w.setup.e[e.id]; if (!s) continue; const was = { ...e, ...s }, a = pc(was, T0), b = pc(e, T1), bits = [];
    if (a !== b) bits.push(`${b} → ${a}`); if (!same(s.count, e.count ?? null) && s.count != null) bits.push(`count ${e.count} → ${s.count}`); if (!same(s.wins, e.wins ?? null) && s.wins != null) bits.push(`wins ${e.wins || 0} → ${s.wins}`);
    if (bits.length) rows.push({ id: e.id, text: e.text || '(the void)', change: bits.join(' · ') }); }
  return { at: w.setup.at, rows };
}
/** ↺ Reset wheel: every spot back to how it was right before the first spin (sizes, counts, wins, on/off, voided spots back) */
export function resetWheel(wheelId) {
  const st = W(), w = getWheel(wheelId) || active(); if (!w?.setup) throw new Error('Nothing to reset: the wheel is just how you set it up (it hasn\'t been spun since the last reset).');
  const d = setupDiff(w.id).rows.length; snap('reset the wheel', w, 'reset');
  w.resetBackup = { at: Date.now(), e: Object.fromEntries(w.entries.map(e => [e.id, setupOf(e)])), last: st.last?.wheelId === w.id ? st.last : null };
  for (const e of w.entries) { const s = w.setup.e[e.id]; if (s) putBack(e, s); }
  w.setup = null; delete w.sizeBackup;
  if (st.round?.wheelId === w.id) { clearTimeout(roundT); st.round = null; sendRound(); } // (no round going: it starts again at the first spin)
  if (st.last?.wheelId === w.id) st.last = null; if (st.final?.wheelId === w.id) st.final = null; if (st.reveal?.wheelId === w.id) revealClose();
  log({ kind: 'reset', wheelId: w.id, wheelName: w.name, text: 'Back to how you set it up (before the first spin)', by: { name: streamerName(), source: 'you' } });
  refresh(); return { changed: d };
}
/** 🧪 the same reset on a pretend copy of a wheel (nothing real changes): set up → play (grow, void, knock, max wins) → reset → same as the setup? */
export function resetSelfTest() {
  const w = { entries: [{ id: 'a', text: 'Big one', weight: 3, on: true, type: 'timer', voided: null }, { id: 'b', text: 'Countdown', weight: 1, on: true, type: 'countdown', count: 3, countStart: 3, voided: null }, { id: 'c', text: 'Max wins', weight: 1, on: true, type: 'timermax', wins: 0, maxWins: 1, maxedOff: false, voided: null }, { id: 'd', text: 'Small', weight: 1, on: true, type: 'timer', voided: null }] };
  const want = JSON.stringify(w.entries); keepSetup(w);
  w.entries[0].weight = 7; w.entries[1].count = 0; w.entries[1].on = false; w.entries[2].wins = 1; w.entries[2].maxedOff = true; w.entries[2].on = false; w.entries[3].voided = { at: 1 };
  const before = w.entries.map(e => ({ ...e })); w.entries[3].weight = 2; setupEdit(w, before); // (you made "Small" bigger yourself: that stays)
  for (const e of w.entries) putBack(e, w.setup.e[e.id]);
  const got = JSON.parse(JSON.stringify(w.entries)), exp = JSON.parse(want); exp[3].weight = 2;
  return { ok: JSON.stringify(got) === JSON.stringify(exp), got, want: exp };
}
/** ⚖️ every spot the same size: you changing your setup (↩️ Undo puts the sizes back) */
export function resetSizes(wheelId) {
  const w = getWheel(wheelId) || active(); const before = w.entries.map(e => ({ id: e.id, weight: e.weight }));
  snap('every spot the same size', w, 'sizes');
  for (const e of w.entries) e.weight = e.type === 'void' ? (w.opts.void.weight || 1) : 1;
  if (w.setup) for (const e of w.entries) if (w.setup.e[e.id]) w.setup.e[e.id].weight = e.weight; // (your setup is all the same size now too)
  w.sizeBackup = { at: Date.now(), before }; delete w.resetBackup;
  log({ kind: 'reset', wheelId: w.id, wheelName: w.name, text: 'Every spot the same size', by: { name: streamerName(), source: 'you' } });
  refresh();
}
export function undoReset(wheelId) {
  const st = W(), w = getWheel(wheelId) || active();
  if (w.resetBackup) { // ↩️ undo ↺ Reset wheel: the wheel as it was right before (and the setup stays remembered)
    keepSetup(w); for (const e of w.entries) { const b = w.resetBackup.e[e.id]; if (b) putBack(e, b); } if (w.resetBackup.last && !st.last) st.last = w.resetBackup.last; w.resetBackup = null; refresh(); return;
  }
  if (!w.sizeBackup) throw new Error('Nothing to undo.'); for (const b of w.sizeBackup.before) { const e = w.entries.find(x => x.id === b.id); if (e) e.weight = b.weight; } w.sizeBackup = null; refresh();
}
// match a typed spot name (pop-ups)
function findSpot(w, text, withVoid) {
  const raw = String(text || '').trim(), q = norm(raw); if (!q || !w) return null;
  const on = w.entries.filter(e => e.text && (withVoid || e.type !== 'void'));
  if (/^#?\d+$/.test(raw)) { const i = Number(raw.replace('#', '')) - 1; if (on[i]) return on[i]; } // "3" = the 3rd spot
  const hit = on.find(e => norm(e.text) === q) || on.find(e => norm(e.text).startsWith(q)) || on.find(e => norm(e.text).includes(q)) || on.find(e => q.includes(norm(e.text)) && norm(e.text).length > 2);
  if (hit) return hit;
  const words = raw.toLowerCase().split(/\W+/).filter(x => x.length > 2); let best = null, bs = 0; // most words in common
  for (const e of on) { const t = e.text.toLowerCase(), sc = words.filter(x => t.includes(x)).length; if (sc > bs) { bs = sc; best = e; } }
  return bs ? best : null;
}
export const findSpotIn = (wheelId, text) => findSpot(getWheel(wheelId) || active(), text);

// channel points: returns true if it was one of the wheel rewards. Every wheel redemption also goes in the wheel history.
function logRedeem(r, result) { const st = W(); log({ kind: 'redeem', wheelId: lastWheel()?.id, wheelName: lastWheel()?.name, text: r.title, input: r.input || '', result, by: { name: r.name, login: r.login, source: 'points', cost: r.cost || 0 } }); bump(); }
export function wheelRedeem(r) {
  const st = W();
  const kind = r.testKind || Object.entries(st.rewards).find(([, t]) => t && norm(t) === norm(r.title))?.[0]; // (testKind: 🧪 pretend redeems work even before the reward exists on Twitch)
  const logIt = result => { st.redeemLog.unshift({ at: Date.now(), title: r.title, name: r.name, input: r.input || '', cost: r.cost || 0, result }); st.redeemLog = st.redeemLog.slice(0, 60); if (kind) logRedeem(r, result); bump(); };
  if (!kind) { logIt('not a wheel reward'); return false; }
  if (st.pointsOn === false) { logIt('wheel channel points are switched off'); return false; }
  const giveBack = msg => { note(msg + ' (refund it in your Twitch reward queue if you want)'); logIt(msg); }; // refunds are yours to do on Twitch
  const cost = r.cost || st.costs?.[kind] || 0, wh = lastWheel();
  if (lockedKind(wh, kind)) { giveBack(`${r.name} redeemed "${r.title}" but “${wh.name}” is locked (🔒 in its settings).`); sayW(wh, `🎡 Sorry @${r.name}, this wheel is locked right now 💜`); return true; }
  if (wh.opts.points[kind] === false) { giveBack(`${r.name} redeemed "${r.title}" but that's off for “${wh.name}”.`); sayW(wh, `🎡 Sorry @${r.name}, that one is turned off for this wheel 💜`); return true; }
  if (kind === 'grow' || kind === 'shrink') { // you pick the spot (type it in the pop-up), chat doesn't
    addBoost({ kind: 'points', only: kind, login: r.login, name: r.name, icon: kind === 'grow' ? '📈' : '📉', title: `${r.name} redeemed “${r.title}” — pick a spot to ${kind}`, suggest: 1, reason: 'channel points', cost });
    logIt(`waiting for you to pick the spot to ${kind}`); return true;
  }
  if (kind === 'double') { // ✌️ they type which spot in chat
    doublers.set(r.login, { r, cost, at: Date.now(), wheelId: wh.id });
    setTimeout(() => { if (doublers.get(r.login)?.r === r) { doublers.delete(r.login); logIt('never typed a spot'); note(`${r.name} redeemed Double trouble but never typed a spot.`); } }, 120000);
    logIt('waiting for them to type a spot'); sayW(wh, `✌️ @${r.name} DOUBLE TROUBLE! Type the spot you want to double in chat (part of its name is fine). You have 2 minutes!`); return true;
  }
  if (kind === 'stop') { // 🛑 the round ends now: the spot it's on has to be done
    const rd = st.round;
    if (!st.last || !rd || rd.state === 'ended' || rd.wheelId !== wh.id) { giveBack(`${r.name} redeemed Force stop but no round is going.`); sayW(wh, `🛑 @${r.name} there's no round going right now to stop! 💜`); return true; }
    const what = st.last.text; logIt(`force stopped the round on “${what}”`);
    banner(`🛑 FORCE STOP!<small>${esc(r.name)} stopped the round: ${esc(what)} has to be done!</small>`);
    sayW(wh, `🛑 FORCE STOP! @${r.name} ended the round: “${what}” has to be done!`);
    roundCmd('end', 0, { name: r.name, source: 'points' }); return true;
  }
  if ((kind === 'up' || kind === 'down' || kind === 'move') && !st.last) { giveBack(`${r.name} redeemed "${r.title}" but nothing has been spun yet.`); return true; }
  if (kind === 'move') { // they type "up" or "down" in chat
    movers.set(r.login, { r, cost, at: Date.now() });
    setTimeout(() => { if (movers.get(r.login)?.r === r) { movers.delete(r.login); logIt('never typed up or down'); note(`${r.name} redeemed a move but never typed up or down.`); } }, 120000);
    logIt('waiting for them to type up or down'); sayW(wh, `🎡 @${r.name} type UP or DOWN in chat to move the wheel! ⬆️⬇️`); return true;
  }
  if (kind === 'respin' && collides(wh)) { // someone beat them to it: it becomes a saved respin
    const left = giveSpins(r.name, 1, 'respin redeemed at the same time as someone else', { name: 'auto' });
    logIt(`came in at the same time as another respin: saved for later (has ${left})`);
    sayW(wh, `🎡 @${r.name} someone beat you to it by a hair! Your respin is saved for later — type ${st.cmd.respin} when you want it (${left} saved) 💜`); return true;
  }
  try { request(kind, { name: r.name, login: r.login, source: 'points', cost }); logIt(kind); }
  catch (e) {
    if (/auto spot/.test(e.message) && kind === 'respin') { const left = giveSpins(r.name, 1, 'respin redeemed on an auto spot', { name: 'auto' }); logIt(`landed on an auto spot: saved for later (has ${left})`); sayW(wh, `😏 Nice try @${r.name}, sneaky sneaky! No respins on an ⚡ auto spot, so no spin for you right now… but one has been added to your account for the future 💜 Type ${st.cmd.respin} when you want it (${left} saved)`); return true; }
    if (/ran out/.test(e.message) && kind === 'respin') { const left = giveSpins(r.name, 1, 'respin redeemed after the timer ran out', { name: 'auto' }); logIt(`the timer had run out: saved for later (has ${left})`); sayW(wh, `🎡 @${r.name} the timer already ran out! Your respin is saved for next time — type ${st.cmd.respin} when you want it 💜`); return true; }
    giveBack(`${r.name}: ${e.message}`); sayW(wh, `🎡 Sorry @${r.name}, ${e.message} 💜`);
  }
  return true;
}

// spot pictures / sounds from imports (data: URLs) are saved as files
export function saveDataUrl(u, prefix = 'wheel') {
  const m = String(u || '').match(/^data:([\w/+.-]+);base64,(.+)$/); if (!m) return /^https?:\/\//.test(u || '') ? u : '';
  const ext = ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg', 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/wav': 'wav', 'audio/ogg': 'ogg' })[m[1]] || 'bin';
  const file = `${prefix}-${uid()}.${ext}`; try { fs.writeFileSync(path.join(UPLOADS, file), Buffer.from(m[2], 'base64')); return '/uploads/' + file; } catch { return ''; }
}

// ---------- importing (Wheel of Names .wheel files / JSON, share links, or pasted text) ----------
function wheelFromJson(j) {
  let best = null;
  const walk = (v, d, up) => {
    if (d > 8 || !v || typeof v !== 'object') return;
    if (Array.isArray(v)) {
      const items = v.filter(o => o && typeof o === 'object' && (typeof o.text === 'string' || typeof o.name === 'string' || typeof o.label === 'string'));
      if (items.length && (!best || items.length > best.items.length)) best = { items, cfg: up };
      for (const x of v) walk(x, d + 1, up); return;
    }
    for (const [, x] of Object.entries(v)) walk(x, d + 1, v);
  };
  walk(j, 0, j);
  if (!best) return null;
  const cfg = best.cfg || {}, root = j.wheelConfig || j.config || j, C = k => root[k] ?? cfg[k];
  const pal = (C('colorSettings') || []).filter(c => c && c.enabled !== false && /^#[0-9a-f]{6}$/i.test(c.color || '')).map(c => c.color);
  const strip = s => String(s ?? '').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').trim();
  const pic = v => typeof v === 'string' && /^(data:image\/|https?:\/\/)/.test(v) ? saveDataUrl(v, 'won') : '';
  const look = {}, opts = {};
  // everything Wheel of Names keeps: pictures, background, colors, sounds on/off, confetti, remove winner, speed
  const hub = pic(C('customPictureDataUri')) || pic(C('pictureDataUri')) || pic(C('centerImage')); if (hub) look.hubImage = hub;
  if (C('pictureType') === 'text' && C('centerText')) look.hub = strip(C('centerText')).slice(0, 4);
  const cover = pic(C('customCoverImageDataUri')) || pic(C('coverImageDataUri')) || pic(C('backgroundImageDataUri')); if (cover) look.bgImage = cover;
  if (/^#[0-9a-f]{6}$/i.test(C('pageBackgroundColor') || '')) look.bg = C('pageBackgroundColor');
  if (C('drawOutlines') === false) look.lines = 'transparent';
  if (C('launchConfetti') === false) opts.confetti = false;
  if (C('duringSpinSound') === 'no-sound' || C('duringSpinSoundVolume') === 0) opts.ticks = false;
  if (C('afterSpinSound') === 'no-sound' || C('afterSpinSoundVolume') === 0) opts.winSound = false;
  if (C('slowSpin')) opts.speed = .6;
  return {
    title: strip(C('title') || ''), spinSecs: Number(C('spinTime')) || undefined, palette: pal.length ? pal : null, removeWinner: !!C('autoRemoveWinner'), look, opts,
    entries: best.items.map(o => ({ text: strip(o.text ?? o.name ?? o.label), weight: Number(o.weight) > 0 ? Number(o.weight) : 1, color: o.color, on: o.enabled !== false, image: pic(o.image) || pic(o.imageDataUri), rule: strip(o.message || '') })).filter(e => e.text || e.image).map(e => ({ ...e, text: e.text || 'Picture' }))
  };
}
export async function importWheel({ url, text, name }) {
  let got = null;
  const t = String(text || '').replace(/^﻿/, '').trim();
  if (t && /^[[{]/.test(t)) { try { got = wheelFromJson(JSON.parse(t)); } catch {} }
  if (!got && t) got = { entries: t.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => { const m = l.match(/^(.*?)\s+x(\d+(?:\.\d+)?)$/i); return m ? { text: m[1], weight: Number(m[2]) } : { text: l }; }) };
  if (!got && url) {
    let u = String(url).trim(); if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
    const p = new URL(u), id = p.pathname.replace(/^\/+|\/+$/g, '').split('/').pop();
    if (/wheelofnames\.com$/i.test(p.hostname) && id) {
      const key = (db.settings.wheelOfNamesKey || '').trim(), h = key ? { 'x-api-key': key } : {};
      for (const href of [`https://wheelofnames.com/api/v1/wheels/shared/${encodeURIComponent(id)}`, `https://wheelofnames.com/api/v1/wheels/${encodeURIComponent(id)}`, `https://wheelofnames.com/api/v2/wheels/${encodeURIComponent(id)}`]) {
        try { const r = await fetch(href, { headers: { Accept: 'application/json', 'User-Agent': 'MovieRoyal', ...h }, signal: AbortSignal.timeout(10000) }); if (!r.ok) continue; got = wheelFromJson(await r.json()); if (got?.entries.length) break; } catch {}
      }
    }
    if (!got?.entries?.length) got = { entries: (await importLink(u)).map(i => ({ text: i.label, weight: i.weight })) };
  }
  if (!got?.entries?.length) throw new Error('Nothing to import. Paste a Wheel of Names share link, open a .wheel / .json file, or paste the entries (one per line).');
  const w = newWheel(name || got.title || 'Imported wheel', got.entries, { title: got.title || '', ...(got.spinSecs ? { spinSecs: Math.min(60, Math.max(2, got.spinSecs)) } : {}), palette: got.palette || null, removeWinner: !!got.removeWinner, look: { ...DEF_LOOK, ...(got.look || {}) }, opts: mergeOpts(got.opts) });
  W().wheels.push(w); W().activeId = w.id; save();
  return w;
}

// ---------- stats ----------
export function wheelStats({ wheelId = 'all', since = 0, until = 0 } = {}) {
  const st = W();
  const all = st.history.filter(r => (wheelId === 'all' || r.wheelId === wheelId) && r.at >= since && (!until || r.at < until));
  const recs = all.filter(r => ['spin', 'respin', 'up', 'down'].includes(r.kind));
  const finals = new Map(); for (const r of recs) finals.set(r.spinId, r); // the last thing that happened in each spin is where it ended up
  const finalIds = new Set([...finals.values()].map(r => r.id));
  const ents = new Map(), ppl = new Map(), nights = new Set();
  const E = (id, text, wheelName) => { const k = norm(text) || id; if (!ents.has(k)) ents.set(k, { text, wheels: new Set(), grows: 0, grownBy: 0, landed: 0, firstHits: 0, respunAway: 0, movedAway: 0, movedTo: 0, respinHits: 0, pctSum: 0, pctN: 0, last: 0 }); const e = ents.get(k); e.text = text; e.wheels.add(wheelName); return e; };
  const P = by => { const k = by.source === 'you' && !by.login ? '§you' : norm(by.login || by.name); if (!ppl.has(k)) ppl.set(k, { name: by.source === 'you' && !by.login ? `${by.name} (you)` : by.name, grows: 0, given: 0, saved: 0, mine: 0, spins: 0, respins: 0, ups: 0, downs: 0, points: 0, spent: 0, last: 0 }); return ppl.get(k); };
  for (const r of recs) {
    nights.add(new Date(r.at).toDateString());
    const e = E(r.entryId, r.text, r.wheelName); e.pctSum += r.pct; e.pctN++; e.last = Math.max(e.last, r.at);
    if (r.kind === 'spin') e.firstHits++;
    if (r.kind === 'respin') e.respinHits++;
    if (r.kind === 'up' || r.kind === 'down') e.movedTo++;
    if (finalIds.has(r.id)) e.landed++;
    if (r.from) { const f = E(r.from.entryId, r.from.text, r.wheelName); if (r.kind === 'respin') f.respunAway++; else f.movedAway++; }
    const p = P(r.by || {}); p.last = Math.max(p.last, r.at);
    if (r.kind === 'spin') p.spins++; else if (r.kind === 'respin') p.respins++; else if (r.kind === 'up') p.ups++; else p.downs++;
    if (r.by?.source === 'points') { p.points++; p.spent += r.by.cost || 0; }
    if (r.by?.source === 'bank') p.saved++;
    if (r.by?.source === 'mine') p.mine++;
  }
  for (const r of all) if (r.kind === 'void') { E(r.entryId, r.text, r.wheelName).voided = (E(r.entryId, r.text, r.wheelName).voided || 0) + 1; }
  for (const r of all) if (r.kind === 'redeem') { const p = P(r.by || {}); p.redeems = (p.redeems || 0) + 1; }
  for (const r of all) if (r.kind === 'grow') { const e = E(r.entryId, r.text, r.wheelName); e.grows++; e.grownBy += r.amount || 0; const p = P(r.by || {}); p.grows++; if (r.by?.source === 'points') { p.points++; p.spent += r.by.cost || 0; } }
  for (const g of st.grants) if (g.at >= since && (!until || g.at < until) && g.amount > 0) { const p = P({ name: g.name, login: g.login }); p.given += g.amount; }
  const count = k => recs.filter(r => r.kind === k).length;
  return {
    totals: { grows: all.filter(r => r.kind === 'grow').length, refunds: all.filter(r => r.kind === 'refund').reduce((a, r) => a + (r.count || 0), 0), saved: recs.filter(r => r.by?.source === 'bank').length, mine: recs.filter(r => r.by?.source === 'mine').length, spins: count('spin'), respins: count('respin'), ups: count('up'), downs: count('down'), points: recs.filter(r => r.by?.source === 'points').length, nights: nights.size, all: st.history.length, first: st.history[0]?.at || null },
    entries: [...ents.values()].map(e => ({ ...e, wheels: [...e.wheels].join(', '), avgPct: e.pctN ? Math.round(e.pctSum / e.pctN * 100) / 100 : 0, pctSum: undefined, pctN: undefined })),
    people: [...ppl.values()].map(p => ({ ...p, total: p.spins + p.respins + p.ups + p.downs, bank: W().bank[norm(p.name.replace(/ \(you\)$/, ''))]?.spins || 0 }))
  };
}
export function history({ wheelId = 'all', limit = 2000 } = {}) {
  const h = W().history; const out = [];
  for (let i = h.length - 1; i >= 0 && out.length < limit; i--) if (wheelId === 'all' || h[i].wheelId === wheelId) out.push(h[i]);
  return out;
}
export const REWARD_INFO = {
  respin: { prompt: 'Respin the wheel! Whatever it landed on is out, it spins again.', color: '#FF4F6D' },
  up: { prompt: 'Move the wheel up one spot from where it landed.', color: '#5CE1A7' },
  down: { prompt: 'Move the wheel down one spot from where it landed.', color: '#4FC3FF' },
  move: { prompt: 'Move the wheel one spot! After you redeem, type UP or DOWN in chat.', color: '#46D6C7' },
  grow: { prompt: 'Make a spot on the wheel bigger! (the streamer picks which)', color: '#FFB547' },
  shrink: { prompt: 'Make a spot on the wheel smaller! (the streamer picks which)', color: '#7C6CFF' },
  double: { prompt: 'Double trouble! Pick any spot on the wheel and it doubles in size. After you redeem, type the spot in chat.', color: '#FF7A1A' },
  stop: { prompt: 'Force stop! The round ends right now: whatever spot the wheel is on has to be done.', color: '#E0245E' }
};
