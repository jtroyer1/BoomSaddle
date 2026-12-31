'use strict';
// Keyboard + mouse, gamepad and touch, folded into one set of intentions per player.
(() => {
  const K = { up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'], L: ['KeyQ', 'KeyZ'], R: ['KeyE', 'KeyX'], boost: ['ShiftLeft', 'ShiftRight'], act: ['Space'] };
  // Two on one keyboard: a hand each side of it.
  const WASD = { up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'], L: ['KeyQ'], R: ['KeyE'], boost: ['ShiftLeft'], act: ['Space'] };
  const ARROWS = { up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'], L: ['Comma'], R: ['Period'], boost: ['ShiftRight'], act: ['Slash', 'Enter'] };
  const SAY = { // what to call the buttons, by what is in your hands
    keys: { act: 'Space', line: 'Q or E', fire: 'Click' }, pad: { act: 'A', line: 'LB or RB', fire: 'RB', all: 'Left stick steers. Triggers: speed. LB, RB: lines. A: yank. X: boost.' }, touch: { act: '\u2605', line: 'L or R', fire: 'R' },
    wasd: { act: 'Space', line: 'Q or E', fire: 'Q or E', all: 'W A S D steer. Q, E: lines. Space: yank. Left Shift: boost.' }, arrows: { act: '/', line: '< or >', fire: '< or >', all: 'Arrows steer. <, >: lines. /: yank. Right Shift: boost.' },
  };
  // The same buttons go by other names on other makes. The browser counts them by position, so A is always the bottom one.
  const MAKES = [[/045e|xbox/i, {}], [/054c|sony|playstation|dualsense|dualshock|wireless controller/i, { LB: 'L1', RB: 'R1', A: 'Cross', X: 'Square' }], [/057e|nintendo|switch|joy-con|pro controller/i, { LB: 'L', RB: 'R', A: 'B', X: 'Y' }]];
  const name = (s, id = '') => { const m = (MAKES.find(q => q[0].test(id)) || MAKES[0])[1]; return s.replace(/\b(LB|RB|A|X)\b/g, k => m[k] || k); };
  // One player's hold on the controls: which keys are theirs, which gamepad, and what they pressed since the last frame.
  class Hand {
    constructor() { this.K = {}; this.edge = new Set(); this.pad = { b: [] }; this.src = null; this.kind = 'keys'; this.line = { L: 0, R: 0 }; this.btn = {}; this.turn = 0; }
    get say() { if (this.kind === 'pad') return Object.fromEntries(Object.entries(SAY.pad).map(([k, v]) => [k, this.label(v)])); return SAY[this.kind !== 'keys' ? this.kind : this.K === WASD ? 'wasd' : this.K === ARROWS ? 'arrows' : 'keys']; }
    label(s) { return name(s, this.src?.id); }
    rumble(v) { if (this.kind === 'pad' && v >= .05) buzz(this.src, v); }
  }
  const buzz = (g, v) => { g?.vibrationActuator?.playEffect?.('dual-rumble', { duration: 60 + v * 220, strongMagnitude: Math.min(1, v), weakMagnitude: Math.min(1, v * .7) })?.catch?.(() => {}); };
  class Input {
    constructor(canvas) {
      this.canvas = canvas; this.keys = new Set(); this.mouse = [false, false, false]; this.dx = 0; this.dy = 0; this.locked = false; this.mx = 0; this.my = 0; this.playing = false; this.hands = [new Hand(), new Hand()]; this.pads = new Map(); this.slots = [null, null]; this.last = null; this.pair = this.seated = this.blocked = false; this.share(false); this.stick = { x: 0, y: 0 }; this.tb = {}; this.hands[0].btn = { L: document.querySelector('#pads .l'), R: document.querySelector('#pads .r') };
      addEventListener('keydown', e => { if (this.playing && (e.code === 'Space' || e.code.startsWith('Arrow') || e.code === 'Tab' || e.code === 'Slash' || e.code === 'Enter')) e.preventDefault(); if (e.repeat) return; this.keys.add(e.code); if (!this.duo) this.kind = 'keys'; for (const h of this.hands) for (const k in h.K) if (h.K[k].includes(e.code)) { h.kind = 'keys'; h.edge.add(k); } this.onkey?.(e.code, e); });
      addEventListener('keyup', e => this.keys.delete(e.code)); addEventListener('blur', () => { this.keys.clear(); this.mouse.fill(false); this.onblur?.(); });
      canvas.addEventListener('mousedown', e => { if (!this.playing) return; this.kind = 'keys'; this.mouse[e.button] = true; this.hands[0].edge.add('m' + e.button); if (!this.locked) this.lock(); }); addEventListener('mouseup', e => { this.mouse[e.button] = false; });
      addEventListener('mousemove', e => { if (this.locked) { this.dx += e.movementX; this.dy += e.movementY; } this.mx = e.clientX / innerWidth * 2 - 1; this.my = e.clientY / innerHeight * 2 - 1; });
      canvas.addEventListener('wheel', e => { if (this.playing) { e.preventDefault(); this.onwheel?.(Math.sign(e.deltaY)); } }, { passive: false });
      addEventListener('contextmenu', e => { if (this.playing) e.preventDefault(); });
      document.addEventListener('pointerlockchange', () => { const was = this.locked; this.locked = document.pointerLockElement === canvas; if (was && !this.locked) this.onunlock?.(); });
      this.touch(canvas);
    }
    get kind() { return this.hands[0].kind; } set kind(v) { this.hands[0].kind = v; } // the first player's; the mouse and the touch screen are always theirs
    share(duo) { this.duo = duo; this.hands[0].K = duo ? WASD : K; this.hands[1].K = duo ? ARROWS : {}; this.hold(); }
    lock() { if (this.kind === 'touch' || !this.canvas.requestPointerLock) return; try { const p = this.canvas.requestPointerLock(); p?.catch?.(() => {}); } catch (e) { /* the frame may not allow it; edge-turning covers for it */ } }
    unlock() { if (document.pointerLockElement) document.exitPointerLock(); }
    touch(cv) {
      const el = document.getElementById('stick'), nub = el.firstElementChild; let sid = null, lid = null, ox = 0, oy = 0, lx = 0, ly = 0;
      cv.addEventListener('touchstart', e => { if (!this.playing) return; e.preventDefault(); this.kind = 'touch'; document.body.classList.add('touch'); for (const t of e.changedTouches) { if (t.clientX < innerWidth * .45 && sid === null) { sid = t.identifier; ox = t.clientX; oy = t.clientY; el.style.cssText = `left:${ox}px;top:${oy}px;opacity:1`; } else if (lid === null) { lid = t.identifier; lx = t.clientX; ly = t.clientY; } } }, { passive: false });
      cv.addEventListener('touchmove', e => { e.preventDefault(); for (const t of e.changedTouches) { if (t.identifier === sid) { const x = t.clientX - ox, y = t.clientY - oy, d = Math.hypot(x, y) || 1, m = Math.min(d, 52); this.stick.x = x / d * m / 52; this.stick.y = y / d * m / 52; nub.style.transform = `translate(${x / d * m}px,${y / d * m}px)`; } else if (t.identifier === lid) { this.dx += (t.clientX - lx) * 2.2; this.dy += (t.clientY - ly) * 1.6; lx = t.clientX; ly = t.clientY; } } }, { passive: false });
      const end = e => { for (const t of e.changedTouches) { if (t.identifier === sid) { sid = null; this.stick.x = this.stick.y = 0; nub.style.transform = ''; el.style.opacity = 0; } if (t.identifier === lid) lid = null; } }; cv.addEventListener('touchend', end); cv.addEventListener('touchcancel', end);
      for (const b of document.querySelectorAll('#pads button')) { const k = b.dataset.k; b.addEventListener('touchstart', e => { e.preventDefault(); this.kind = 'touch'; this.tb[k] = true; this.hands[0].edge.add(k); b.classList.add('on'); }, { passive: false }); for (const n of ['touchend', 'touchcancel']) b.addEventListener(n, e => { e.preventDefault(); this.tb[k] = false; b.classList.remove('on'); }); }
    }
    down(h, k) { return !!h.K[k]?.some(c => this.keys.has(c)) || (h === this.hands[0] && !!this.tb[k]); }
    // ---- Gamepads ----
    // A browser may list things that are not really a controller, or one lying unused in a drawer, so nothing counts until somebody presses a
    // button on it. pads: everything plugged in, by index. slots: which one each of two players holds. last: the one touched most recently, which is yours when you ride alone.
    plugged() { try { this.blocked = false; return [...(navigator.getGamepads?.() || [])].filter(q => q && q.connected); } catch (e) { this.blocked = true; return []; } } // a page may be shown somewhere that forbids it
    poll() {
      const all = this.plugged(), now = new Map(all.map(g => [g.index ?? 0, g]));
      for (const i of [...this.pads.keys()]) if (!now.has(i)) { this.pads.delete(i); if (this.last === i) this.last = null; const s = this.slots.indexOf(i); if (s >= 0) { this.slots[s] = null; if (this.duo && this.playing) this.onlost?.(s); this.onpads?.(); } }
      const fresh = new Set(); for (const [i, g] of now) {
        const p = this.pads.get(i) || { rest: g.axes.map(v => g.mapping === 'standard' ? 0 : v), b: [], far: false }, was = p.b, b = g.buttons.map(q => q.pressed || q.value > .35), far = g.axes.some((v, k) => Math.abs(v - p.rest[k]) > .5), used = b.some((v, k) => v && !p.b[k]) || (far && !p.far); this.pads.set(i, Object.assign(p, { g, was, b, far }));
        if (used) { this.last = i; if (!this.slots.includes(i) && this.join(i)) { fresh.add(i); this.hold(); if (this.pair) buzz(g, .5); this.onpads?.(); } }
      }
      this.hands.forEach((h, n) => { const i = this.duo ? this.slots[n] : n ? null : this.last; if (this.pair && !this.playing && fresh.has(i)) { h.src = now.get(i); h.kind = 'pad'; h.pad = { b: this.pads.get(i).b }; return; } this.read(h, now.get(i), n); }); // the press that joins does not also press something on the menu
    }
    // The first controller goes to player 2, so player 1 keeps the keyboard. When a second turns up they go in the order they came,
    // unless a ride is on, when nobody's changes hands under them and it takes the empty seat.
    join(i) {
      const [p, q] = this.slots; if (p !== null && q !== null) return false; const held = p ?? q; if (held === null) this.slots = [null, i]; else if (this.seated) this.slots[p === null ? 0 : 1] = i; else this.slots = [held, i]; return true;
    }
    swap() { this.slots.reverse(); this.hold(); this.slots.forEach(i => buzz(this.pads.get(i)?.g, .5)); this.onpads?.(); }
    hold() { if (this.duo) this.hands.forEach((h, n) => { h.kind = this.slots[n] !== null ? 'pad' : 'keys'; }); } // so the tips name what each of you is holding before you have touched it
    holding(n) { const p = this.pads.get(this.slots[n]); return p ? { down: p.b.some(Boolean), odd: p.g.mapping !== 'standard' } : null; } // what a player has in their hands, for the menu
    read(h, g, who) {
      h.src = g; const dz = v => Math.abs(v) < .16 ? 0 : (v - Math.sign(v) * .16) / .84;
      if (!g) { h.pad = { b: [] }; if (h.kind === 'pad') h.kind = 'keys'; return; } const { b, was, rest } = this.pads.get(g.index ?? 0), a = g.mapping === 'standard' ? g.axes : g.axes.map((v, k) => Math.abs(rest[k]) > .5 ? 0 : v); h.pad = { b, lx: dz(a[0] || 0), ly: dz(a[1] || 0), rx: dz(a[2] || 0), ry: dz(a[3] || 0), lt: g.buttons[6]?.value || 0, rt: g.buttons[7]?.value || 0 }; const P1 = h.pad;
      const hit = i => b[i] && !was[i]; if (b.some(Boolean) || Math.abs(P1.lx) > .3) h.kind = 'pad'; if (hit(0)) h.edge.add('act'); if (hit(4)) h.edge.add('L'); if (hit(5)) h.edge.add('R'); if (hit(7)) h.edge.add('trig');
      // Menus: the stick or the cross moves, A picks, B goes back. Holding a direction repeats it.
      const go = b[12] || P1.ly < -.55 ? 'up' : b[13] || P1.ly > .55 ? 'down' : b[14] || P1.lx < -.55 ? 'left' : b[15] || P1.lx > .55 ? 'right' : '', now = performance.now(); if (go !== h.held) { h.held = go; h.again = now + 380; if (go) this.onnav?.(go, false, who); } else if (go && now > h.again) { h.again = now + 130; this.onnav?.(go, false, who); }
      for (const [i, k] of [[0, 'a'], [1, 'b'], [9, 'start'], [4, 'left'], [5, 'right']]) if (hit(i)) this.onnav?.(k, i > 1 && i < 9, who);
    }
    // Writes this frame's wishes into the rider's controls.
    drive(h, j, cam, dt, sens) {
      const c = j.ctl, P = h.pad, e = h.edge, first = h === this.hands[0], S = first ? this.stick : { x: 0, y: 0 }, x = (this.down(h, 'right') ? 1 : 0) - (this.down(h, 'left') ? 1 : 0) + (P.b[15] ? 1 : 0) - (P.b[14] ? 1 : 0) + (P.lx || 0) + S.x, y = (this.down(h, 'up') ? 1 : 0) - (this.down(h, 'down') ? 1 : 0) + (P.b[12] ? 1 : 0) - (P.b[13] ? 1 : 0) - S.y, cl = BS.clamp;
      const act = e.has('act'), foot = j.state === 'foot' || j.state === 'tumble';
      if (foot) {
        const edgeTurn = !this.duo && !this.locked && h.kind === 'keys', swivel = this.duo && h.kind === 'keys', dx = first ? this.dx : 0, dy = first ? this.dy : 0; cam.yaw -= dx * .0024 * sens + (P.rx || 0) * 2.9 * dt * sens + (edgeTurn ? Math.sign(this.mx) * Math.max(0, Math.abs(this.mx) - .25) * 3.4 * dt : 0); cam.pitch = cl(cam.pitch - dy * .0018 * sens - (P.ry || 0) * 1.6 * dt, -.45, .32);
        h.turn = swivel ? BS.damp(h.turn, cl(x, -1, 1), 14, dt) : 0; cam.yaw -= h.turn * 2.5 * dt * sens; // half a keyboard has nothing to aim with, so left and right turn you round
        const fw = cl(y - (P.ly || 0), -1, 1), rt = swivel ? 0 : cl(x, -1, 1), m = Math.max(1, Math.hypot(fw, rt)); c.mx = (Math.sin(cam.yaw) * fw - Math.cos(cam.yaw) * rt) / m; c.mz = (Math.cos(cam.yaw) * fw + Math.sin(cam.yaw) * rt) / m; if (h.kind === 'touch' && Math.abs(rt) > .2) cam.yaw -= rt * dt * 1.3;
        j.aim = cam.yaw; j.aimP = cam.pitch; if (j.state === 'foot' && (e.has('m0') || e.has('L') || e.has('R') || e.has('m2') || e.has('trig'))) c.fire = true; c.L = c.R = c.boost = false; j.was.L = j.was.R = true; h.line.L = h.line.R = 0;
      } else { c.steer = cl(x, -1, 1); c.thr = cl(y + (P.rt || 0) - (P.lt || 0), -1, 1); if (h.kind === 'touch') c.thr = cl(-S.y * 1.4, -1, 1); c.boost = this.down(h, 'boost') || !!P.b[2] || !!P.b[1]; for (const [s, m] of [['L', 'm0'], ['R', 'm2']]) { c[s] = this.wire(h, j, s, e.has(s) || e.has(m), dt); } c.fire = false; }
      if (act) c.act = true;
    }
    // A tap fires a line and it stays on by itself; tap again to let go. line: 0 idle, up to .4 waiting to fire, 1 out.
    wire(h, j, s, tap, dt) {
      const W = h.line, q = j.cab[s], out = !!q && q.state !== 'back'; if (tap) W[s] = W[s] > 0 ? 0 : .4; else if (out && W[s] > 0) W[s] = 1; else if (!out) W[s] = W[s] === 1 ? 0 : Math.max(0, W[s] - dt);
      h.btn[s]?.classList.toggle('lit', W[s] > 0); return W[s] === 1 || (W[s] > 0 && !q && j.cd[s] <= 0);
    }
    flush() { this.dx = this.dy = 0; for (const h of this.hands) h.edge.clear(); }
  }
  BS.Input = Input;
})();
