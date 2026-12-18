// Minimal fake browser for drawing the lens page in Node with @napi-rs/canvas. Not a test of browser behaviour.
const fs = require('fs'), vm = require('vm'), path = require('path');
const { createCanvas, GlobalFonts } = require('@napi-rs/canvas');
module.exports = function makePage(pub, query, opts = {}) {
  const clock = { t: 1766000000000, perf: 1000 };
  const rec = opts.record ? require('./recorder')() : null;     // with { record: true }: every draw call is noted (see recorder.js)
  const rafs = []; const timers = []; let tid = 1;
  const listeners = {};
  function mkEl(id, tag) {
    const el = {
      id, tagName: (tag || 'div').toUpperCase(), style: {}, dataset: {}, children: [], classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
      textContent: '', innerHTML: '', value: '', hidden: false, disabled: false, offsetWidth: 600, offsetHeight: 600, clientWidth: 600, clientHeight: 600,
      setAttribute() {}, getAttribute() { return null; }, removeAttribute() {}, appendChild(c) { this.children.push(c); return c; }, removeChild() {}, insertBefore(c) { return c; },
      addEventListener(t, f) { (this._l = this._l || {})[t] = f; }, removeEventListener() {}, focus() { doc.activeElement = el; }, blur() {}, click() { this._l && this._l.click && this._l.click({ preventDefault() {} }); },
      querySelector() { return mkEl(); }, querySelectorAll() { return []; }, getBoundingClientRect() { return { left: 0, top: 0, width: 600, height: 600, right: 600, bottom: 600 }; },
      scrollIntoView() {}, closest() { return null; }, contains() { return false; },
    };
    if (el.tagName === 'CANVAS' || id === 'hud') { const c = createCanvas(600, 600); for (const k of Object.keys(el)) if (!(k in c)) { try { c[k] = el[k]; } catch (_) {} } c._c = c; c.tagName = 'CANVAS'; c.id = id; if (rec) rec.watch(c); return c; }
    return el;
  }
  const els = {};
  const doc = {
    hidden: false, visibilityState: 'visible', activeElement: null, fonts: { ready: Promise.resolve(), load: () => Promise.resolve([]), check: () => true },
    getElementById(id) { return els[id] || (els[id] = mkEl(id)); }, createElement(tag) { return mkEl('', tag); }, createElementNS(ns, tag) { return mkEl('', tag); },
    querySelector() { return mkEl(); }, querySelectorAll() { return []; }, addEventListener(t, f) { (listeners['d' + t] = listeners['d' + t] || []).push(f); }, removeEventListener() {},
    body: mkEl('body'), documentElement: mkEl('html'), title: '',
  };
  const ess = [];
  class FakeES { constructor(u) { this.url = u; this.readyState = 0; this._l = {}; ess.push(this); setTimeoutF(() => { this.readyState = 1; this.onopen && this.onopen({}); }, 10); }
    addEventListener(t, f) { (this._l[t] = this._l[t] || []).push(f); } removeEventListener() {} close() { this.readyState = 2; }
    emit(type, data) { const ev = { data: JSON.stringify(data), type }; if (type === 'message' && this.onmessage) this.onmessage(ev); (this._l[type] || []).forEach(f => f(ev)); } }
  function setTimeoutF(f, ms) { const id = tid++; timers.push({ id, at: clock.perf + (ms || 0), f, every: 0 }); return id; }
  function setIntervalF(f, ms) { const id = tid++; timers.push({ id, at: clock.perf + ms, f, every: ms || 1 }); return id; }
  function clearT(id) { const i = timers.findIndex(x => x.id === id); if (i >= 0) timers.splice(i, 1); }
  const fetchLog = [];
  const win = {
    document: doc, location: { search: query, href: 'https://x/hud.html' + query, pathname: '/hud.html', hash: '', origin: 'https://x' },
    navigator: { userAgent: 'node', wakeLock: null, vibrate() {} }, history: { pushState() {}, replaceState() {}, back() {}, state: null },
    localStorage: { _s: {}, getItem(k) { return this._s[k] ?? null; }, setItem(k, v) { this._s[k] = String(v); }, removeItem(k) { delete this._s[k]; } },
    sessionStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    addEventListener(t, f) { (listeners['w' + t] = listeners['w' + t] || []).push(f); }, removeEventListener() {},
    requestAnimationFrame(f) { rafs.push(f); return rafs.length; }, cancelAnimationFrame() {},
    setTimeout: setTimeoutF, setInterval: setIntervalF, clearTimeout: clearT, clearInterval: clearT,
    performance: { now: () => clock.perf }, innerWidth: 600, innerHeight: 600, devicePixelRatio: 1,
    EventSource: FakeES, URLSearchParams, JSON, Math, Promise, console: { log() {}, warn() {}, error: console.error, info() {} },
    fetch: (u, o) => { fetchLog.push([u, o && o.body]); return Promise.resolve({ ok: true, status: 204, json: () => Promise.resolve({}), text: () => Promise.resolve('') }); },
    matchMedia: () => ({ matches: false, addEventListener() {} }), getComputedStyle: () => ({ getPropertyValue: () => '' }),
    Image: class { }, isSecureContext: true,
  };
  win.Date = class extends Date { constructor(...a) { if (a.length) super(...a); else super(clock.t); } static now() { return clock.t; } };
  win.window = win; win.self = win; win.globalThis = win;
  if (opts.extend) opts.extend(win, { setTimeout: setTimeoutF, clock });   // a test adds what this fake leaves out (a microphone)
  const ctx = vm.createContext(win);
  const html = fs.readFileSync(path.join(pub, 'hud.html'), 'utf8');
  const srcs = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]);
  srcs.forEach(s => vm.runInContext(fs.readFileSync(path.join(pub, s), 'utf8'), ctx, { filename: s }));
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  inline.forEach((s, i) => vm.runInContext(s, ctx, { filename: 'hud.html#' + i }));
  async function advance(ms, step = 50) {
    const end = clock.perf + ms;
    while (clock.perf < end) {
      await new Promise(r => setImmediate(r));
      clock.perf += step; clock.t += step;
      let due; while ((due = timers.filter(x => x.at <= clock.perf).sort((a, b) => a.at - b.at)[0])) {
        if (due.every) due.at += due.every; else clearT(due.id); try { due.f(); } catch (e) { console.error('timer', e.message); } }
      const fs_ = rafs.splice(0); fs_.forEach(f => { try { f(clock.perf); } catch (e) { console.error('raf', e.stack.split('\n').slice(0,3).join(' | ')); } });
    }
  }
  function key(k) { (listeners.dkeydown || []).forEach(f => f({ key: k, preventDefault() {}, stopPropagation() {}, repeat: false, target: doc.activeElement })); }
  // frame(): what the last paint drew on the lens (main) and in the kept field picture it was drawn over (layer)
  const frame = () => rec ? rec.frame(els.hud) : null;
  return { win, doc, els, ess, clock, advance, key, fetchLog, png: () => els.hud._c.toBuffer('image/png'), lis: listeners, rec, frame };
};
