// The cat: sprites, animation, behaviour and input.
//
// Coordinates are window pixels (CSS px = Windows DIPs). The cat's position
// (cat.x, cat.y) is the point between its feet; the floor is the top edge of
// the taskbar.
(() => {
  'use strict';

  const api = window.pet || devShim();
  const canvas = document.getElementById('stage');
  const ctx = canvas.getContext('2d');

  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const chance = (p) => Math.random() < p;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // ---------------------------------------------------------------- world
  const world = { w: window.innerWidth, h: window.innerHeight, floor: window.innerHeight - 48 };
  let scale = 0.7;
  let chaseEnabled = true;
  let dpr = 1;

  // A host that can move the window (Tauri) gets a window just big enough
  // for the cat, which follows it around. Otherwise (Electron, the web demo)
  // one window covers the whole screen. Positions are always world (screen)
  // coordinates; `view` is the part of the world the window shows.
  const movable = typeof api.place === 'function';
  const view = { x: 0, y: 0, w: world.w, h: world.h };
  const PAD = 14; // room under the cat's feet (sleeping cats sink a little)
  let placed = '';

  function resize() {
    dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(view.w * dpr);
    canvas.height = Math.round(view.h * dpr);
    dirty = true;
  }

  // Where the cat is drawn. In a moving window it is snapped to whole pixels,
  // so it sits still inside the window and only the window moves.
  const drawX = () => (movable ? Math.round(cat.x) : cat.x);
  const drawY = () => (movable ? Math.round(cat.y) : cat.y);

  function updateView() {
    if (!movable) {
      if (view.w !== world.w || view.h !== world.h) {
        view.w = world.w;
        view.h = world.h;
        resize();
      }
      return;
    }
    const size = Math.ceil(Math.max(220, 280 * scale));
    if (size !== view.w) {
      view.w = view.h = size;
      resize();
    }
    view.x = drawX() - Math.round(size / 2);
    view.y = drawY() - (size - PAD);
    const key = `${view.x},${view.y},${size}`;
    if (key !== placed) {
      placed = key;
      api.place({ x: view.x, y: view.y, w: view.w, h: view.h });
    }
  }

  // -------------------------------------------------------------- sprites
  const sprites = {};
  function loadSprites() {
    const jobs = Object.entries(window.SPRITES).map(
      ([name, s]) =>
        new Promise((resolve) => {
          const img = new Image();
          img.onload = () => {
            const off = document.createElement('canvas');
            off.width = img.width;
            off.height = img.height;
            const o = off.getContext('2d');
            o.drawImage(img, 0, 0);
            const alpha = new Uint8Array(img.width * img.height);
            const data = o.getImageData(0, 0, img.width, img.height).data;
            for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
            sprites[name] = { img, w: s.w, h: s.h, frames: s.frames, alpha, stride: img.width };
            resolve();
          };
          img.src = s.src;
        })
    );
    return Promise.all(jobs);
  }

  // ------------------------------------------------------------ the cat
  const cat = {
    x: -60,
    y: 0,
    vx: 0,
    vy: 0,
    facing: 1, // 1 = right, -1 = left (the sheet faces right)
    angle: 0, // tilt while held or thrown
    energy: rand(0.7, 0.95), // 0 = exhausted, 1 = fully rested
    hunger: rand(0.2, 0.45), // 0 = full, 1 = starving
    // animation
    anim: 'idle',
    frame: 0,
    seq: [[0, 1000]],
    seqI: 0,
    seqT: 0,
    rate: 1,
    loop: true,
    onEnd: null,
    // behaviour
    state: null,
    st: {}, // per-state scratch data
    stateT: 0,
    chaseCooldown: rand(8, 15),
  };

  // seq: [[frame, ms], ...]; loop: true | false | () => newSeq
  function setAnim(name, seq, loop = true, onEnd = null) {
    cat.anim = name;
    cat.seq = seq;
    cat.seqI = 0;
    cat.seqT = 0;
    cat.loop = loop;
    cat.onEnd = onEnd;
    cat.rate = 1;
    cat.frame = seq[0][0];
  }

  function holdFrame(name, frame) {
    if (cat.anim !== name || cat.frame !== frame || cat.seq.length !== 1) {
      setAnim(name, [[frame, Infinity]]);
    }
  }

  function stepAnim(dt) {
    cat.seqT += dt * 1000 * cat.rate;
    while (cat.seqT >= cat.seq[cat.seqI][1]) {
      cat.seqT -= cat.seq[cat.seqI][1];
      cat.seqI++;
      if (cat.seqI >= cat.seq.length) {
        if (typeof cat.loop === 'function') {
          cat.seq = cat.loop();
          cat.seqI = 0;
        } else if (cat.loop) {
          cat.seqI = 0;
        } else {
          cat.seqI = cat.seq.length - 1;
          cat.seqT = 0;
          const fn = cat.onEnd;
          cat.onEnd = null;
          cat.frame = cat.seq[cat.seqI][0];
          if (fn) fn();
          return;
        }
      }
    }
    cat.frame = cat.seq[cat.seqI][0];
  }

  // Frame sequences. Frame numbers follow the sprite sheet, left to right.
  const SEQ = {
    idle() {
      const s = [[0, rand(1200, 3500)]];
      const r = Math.random();
      if (r < 0.45) s.push([4, 70], [5, 120], [4, 70], [0, rand(400, 900)]); // blink
      else if (r < 0.75) s.push([1, rand(500, 1300)], [2, rand(400, 1000)], [3, rand(400, 900)]); // look around
      else s.push([6, rand(800, 1600)]);
      return s;
    },
    sit() {
      const s = [[0, rand(1500, 3000)], [1, rand(700, 1500)], [2, rand(600, 1400)], [4, rand(800, 1600)]];
      if (chance(0.5)) s.push([3, 140], [0, 300]);
      return s;
    },
    drowsy: [[0, 1300], [3, 700], [0, 700], [3, 1200], [5, 1400], [3, 900], [5, 1800]],
    sleep: [[0, 800], [1, 800], [2, 800], [3, 800], [4, 800], [5, 1600]],
    stretch: [[0, 350], [1, 450], [2, 650], [3, 1000], [2, 300], [4, 350], [5, 500]],
    play: [[0, 400], [1, 260], [2, 240], [1, 240], [3, 300], [4, 300], [3, 240], [4, 260], [5, 500]],
    walk: [[0, 110], [1, 110], [2, 110], [3, 110], [4, 110], [5, 110]],
    run: [[0, 70], [1, 70], [2, 70], [3, 70], [4, 70], [5, 70]],
    // a dedicated "eat" sprite plays all its frames; without one, the head-down
    // frames of "stretch" stand in for it
    eat: () => Array.from({ length: sprites.eat.frames }, (_, i) => [i, 170]),
    eatFallback: [[0, 450], [1, 320], [0, 260], [1, 380], [2, 300], [1, 340]],
  };

  // ------------------------------------------------------- input state
  const mouse = { x: -9999, y: -9999, speed: 0, lastMove: 0, samples: [] };
  let hovering = false;
  let hoverT = 0;
  let pressed = null;
  let clicks = [];

  // ---------------------------------------------------------- particles
  const particles = [];
  function heart(n = 1) {
    for (let i = 0; i < n; i++) {
      particles.push({ kind: 'heart', x: cat.x + rand(-20, 20) * scale, y: cat.y - rand(70, 100) * scale, vx: rand(-15, 15), vy: rand(-55, -35), life: 0, max: rand(1.2, 1.8) });
    }
  }
  function say(text) {
    for (let i = particles.length - 1; i >= 0; i--) if (particles[i].kind === 'text') particles.splice(i, 1);
    particles.push({ kind: 'text', text, follow: true, x: cat.x, y: cat.y - 120 * scale, vx: 0, vy: 0, life: 0, max: 1.6 });
  }
  function bang() {
    particles.push({ kind: 'text', text: '!', x: cat.x + 30 * scale * cat.facing, y: cat.y - 115 * scale, vx: 0, vy: -20, life: 0, max: 0.9 });
  }

  // ---------------------------------------------------------------- food
  // A bowl the tray menu puts on the taskbar. fill: 1 = full, 0 = empty.
  let food = null;
  const EAT_TIME = 8; // seconds to empty a full bowl
  const hasFood = () => !!food && food.fill > 0;
  // from the cat's centre to its mouth, while eating (unscaled sprite px)
  const mouthX = () => (sprites.eat ? 52 : 46) * scale;

  function feed() {
    if (hasFood()) return say('Νιάου!');
    const lo = minX() + 70 * scale;
    const hi = maxX() - 70 * scale;
    // not right under the cat's nose: it is more fun to watch it run there
    let x = rand(lo, hi);
    for (let i = 0; i < 10 && Math.abs(x - cat.x) < 280 * scale; i++) x = rand(lo, hi);
    food = { x, fill: 1, t: 0, emptyT: 0 };
    syncBowl();
    if (cat.state === 'sleep' || cat.state === 'drowsy') go('wake');
  }

  let bowlKey = '';
  function syncBowl() {
    if (!movable) {
      dirty = true; // drawn on the full-screen canvas
      return;
    }
    if (!food) {
      if (bowlKey !== 'hidden') {
        bowlKey = 'hidden';
        api.bowl({ show: false, x: 0, y: 0, w: 0, h: 0, fill: 0, scale });
      }
      return;
    }
    const w = Math.ceil(80 * scale) + 8;
    const h = Math.ceil(56 * scale) + 8;
    // the page draws the bowl's bottom 4px above the window's bottom edge
    const b = { show: true, x: Math.round(food.x - w / 2), y: Math.round(world.floor + 5 - h), w, h, fill: Math.round(food.fill * 20) / 20, scale };
    const key = JSON.stringify(b);
    if (key !== bowlKey) {
      bowlKey = key;
      api.bowl(b);
    }
  }

  // ------------------------------------------------------------ states
  const speed = {
    walk: () => 75 * scale,
    run: () => 330 * scale,
  };
  const gravity = () => 2600 * scale;
  const halfWidth = () => 55 * scale;
  const minX = () => halfWidth();
  const maxX = () => world.w - halfWidth();

  function go(name, opts = {}) {
    const prev = cat.state;
    if (prev && STATES[prev].exit) STATES[prev].exit();
    cat.state = name;
    cat.st = { ...opts };
    cat.stateT = 0;
    STATES[name].enter(cat.st, prev);
  }

  function face(dir) {
    if (dir !== 0) cat.facing = dir > 0 ? 1 : -1;
  }

  // Accelerate horizontally toward a target speed.
  function approach(target, accel, dt) {
    const d = target - cat.vx;
    const step = accel * dt;
    cat.vx += Math.abs(d) < step ? d : Math.sign(d) * step;
  }

  // Pick something to do, like a cat would: mostly lazing about.
  function decide() {
    if (cat.energy < 0.22) return go('drowsy');
    if (cat.hunger > 0.75 && !food && chance(0.3)) {
      say(pick(['Πεινάω...', 'Νιάου... φαΐ;', 'mrrp? μπολάκι;']));
      return go('sit');
    }
    const options = [
      ['idle', 18],
      ['sit', 16],
      ['walk', 30],
      ['run', cat.energy > 0.55 ? 7 : 0],
      ['play', cat.energy > 0.35 ? 9 : 2],
      ['stretch', 5],
      ['hop', cat.energy > 0.4 ? 5 : 0],
      ['drowsy', cat.energy < 0.45 ? 14 : 2],
    ];
    const total = options.reduce((a, [, w]) => a + w, 0);
    let r = Math.random() * total;
    for (const [name, w] of options) {
      if ((r -= w) < 0) {
        if (name === 'walk' || name === 'run') return go(name, { target: wanderTarget() });
        return go(name);
      }
    }
    go('idle');
  }

  function wanderTarget() {
    const span = rand(120, 600) * scale * (chance(0.5) ? 1 : -1);
    let t = cat.x + span;
    if (t < minX() + 20 || t > maxX() - 20) t = cat.x - span;
    return clamp(t, minX() + 10, maxX() - 10);
  }

  // A cat that wants to change direction first stops and looks at you.
  function turnThen(dir, next) {
    if (dir === 0 || Math.sign(dir) === cat.facing) return false;
    go('turn', { dir, next });
    return true;
  }

  const STATES = {
    enter: {
      enter(st) {
        cat.x = -halfWidth();
        cat.y = world.floor;
        cat.facing = 1;
        st.target = rand(world.w * 0.2, world.w * 0.5);
        setAnim('walk', SEQ.walk);
      },
      update(st, dt) {
        approach(speed.walk(), 200 * scale, dt);
        cat.x += cat.vx * dt;
        cat.rate = Math.max(cat.vx / speed.walk(), 0.3);
        if (cat.x >= st.target) go('idle');
      },
    },

    idle: {
      enter(st) {
        cat.vx = 0;
        st.until = rand(3, 8);
        setAnim('idle', SEQ.idle(), SEQ.idle);
      },
      update(st) {
        if (cat.stateT > st.until) decide();
      },
    },

    sit: {
      enter(st) {
        cat.vx = 0;
        st.until = rand(5, 12);
        setAnim('sit', SEQ.sit(), SEQ.sit);
      },
      update(st) {
        if (cat.stateT > st.until) decide();
      },
    },

    turn: {
      enter(st) {
        cat.vx = 0;
        setAnim('idle', [[0, rand(160, 300)]], false, () => {
          face(st.dir);
          const n = st.next;
          go(n.state, n.opts);
        });
      },
      update() {},
    },

    walk: {
      enter(st) {
        if (turnThen(st.target - cat.x, { state: 'walk', opts: st })) return;
        setAnim('walk', SEQ.walk);
        st.speed = speed.walk() * rand(0.85, 1.15);
      },
      update(st, dt) {
        moveToward(st, dt, st.speed, 260 * scale, () => (chance(0.6) ? go('idle') : go('sit')));
      },
    },

    run: {
      enter(st) {
        if (turnThen(st.target - cat.x, { state: 'run', opts: st })) return;
        setAnim('run', SEQ.run);
        st.speed = speed.run() * rand(0.85, 1.1);
      },
      update(st, dt) {
        moveToward(st, dt, st.speed, 900 * scale, () => {
          if (st.zoomies > 0) {
            st.zoomies--;
            go('run', { target: clamp(cat.x + -cat.facing * rand(250, 700) * scale, minX(), maxX()), zoomies: st.zoomies, speed: st.speed });
          } else if (st.then) {
            go(st.then);
          } else {
            go(chance(0.5) ? 'idle' : 'sit');
          }
        });
      },
    },

    hop: {
      enter(st, prev) {
        const dist = rand(60, 140) * scale;
        let dir = cat.facing;
        if (cat.x + dir * dist > maxX() || cat.x + dir * dist < minX()) dir = -dir;
        if (turnThen(dir, { state: 'hop', opts: {} })) return;
        jump({ height: rand(45, 80) * scale, dx: dir * dist, then: 'idle' });
        void prev;
      },
      update() {},
    },

    jump: {
      enter(st) {
        cat.vx = 0;
        cat.vy = 0;
        st.phase = 'crouch';
        setAnim('jump', [[0, st.crouch ?? 150]], false, () => {
          st.phase = 'air';
          const v0 = Math.sqrt(2 * gravity() * st.height);
          const t = (2 * v0) / gravity();
          cat.vy = -v0;
          cat.vx = st.dx / t;
          st.v0 = v0;
        });
      },
      update(st, dt) {
        if (st.phase !== 'air') return;
        cat.vy += gravity() * dt;
        cat.x += cat.vx * dt;
        cat.y += cat.vy * dt;
        if (cat.x < minX() || cat.x > maxX()) {
          cat.x = clamp(cat.x, minX(), maxX());
          cat.vx = 0;
        }
        if (cat.vy < -st.v0 * 0.45) holdFrame('jump', 1);
        else if (cat.vy < st.v0 * 0.2) holdFrame('jump', 2);
        else holdFrame('jump', 3);
        if (cat.y >= world.floor && cat.vy > 0) {
          cat.y = world.floor;
          cat.vx = 0;
          cat.vy = 0;
          st.phase = 'land';
          const tail = st.sitAfter ? [[4, 150], [5, 350]] : [[4, 170]];
          setAnim('jump', tail, false, () => (typeof st.then === 'function' ? st.then() : go(st.then || 'idle')));
        }
      },
    },

    play: {
      enter(st) {
        cat.vx = 0;
        st.rounds = Math.floor(rand(1, 3.99));
        setAnim('play', SEQ.play, false, () => next());
        const next = () => {
          if (--st.rounds > 0) setAnim('play', SEQ.play, false, next);
          else go(chance(0.4) ? 'sit' : 'idle');
        };
      },
      update() {},
    },

    stretch: {
      enter(st) {
        cat.vx = 0;
        setAnim('stretch', SEQ.stretch, false, () => go(st.then || 'idle'));
      },
      update() {},
    },

    drowsy: {
      enter() {
        cat.vx = 0;
        setAnim('sit', SEQ.drowsy, false, () => go('sleep'));
      },
      update() {},
    },

    sleep: {
      enter(st) {
        cat.vx = 0;
        cat.y = world.floor;
        st.until = rand(40, 120);
        setAnim('sleep', SEQ.sleep);
      },
      update(st, dt) {
        cat.energy = Math.min(1, cat.energy + dt * 0.012);
        if (cat.stateT > st.until && cat.energy > 0.9) go('wake');
      },
    },

    wake: {
      enter() {
        cat.vx = 0;
        // woken by the smell of food: no time for a stretch
        setAnim('sit', [[5, 600], [3, 500], [0, 500]], false, () => go(hasFood() ? 'toFood' : 'stretch'));
      },
      update() {},
    },

    // Off to the bowl, stopping with the mouth right above it.
    toFood: {
      enter(st) {
        if (!hasFood()) return go('idle');
        let side = cat.x < food.x ? -1 : 1;
        let t = food.x + side * mouthX();
        if (t < minX() || t > maxX()) {
          side = -side;
          t = food.x + side * mouthX();
        }
        st.target = clamp(t, minX(), maxX());
        const dx = st.target - cat.x;
        if (Math.abs(dx) < 4) return go('eat');
        face(dx);
        bang();
        const far = Math.abs(dx) > 160 * scale;
        setAnim(far ? 'run' : 'walk', far ? SEQ.run : SEQ.walk);
        st.speed = far ? speed.run() * 1.1 : speed.walk() * 1.4;
      },
      update(st, dt) {
        if (!hasFood()) return go('idle');
        moveToward(st, dt, st.speed, 900 * scale, () => go('eat'));
      },
    },

    eat: {
      enter(st) {
        if (!hasFood()) return go('idle');
        cat.vx = 0;
        face(food.x - cat.x);
        st.nom = 0.8;
        if (sprites.eat) setAnim('eat', SEQ.eat(), true);
        else setAnim('stretch', SEQ.eatFallback);
      },
      update(st, dt) {
        if (!hasFood()) return;
        food.fill = Math.max(0, food.fill - dt / EAT_TIME);
        cat.hunger = Math.max(0, cat.hunger - dt / EAT_TIME);
        cat.energy = Math.min(1, cat.energy + dt * 0.01);
        st.nom -= dt;
        if (st.nom <= 0) {
          say(pick(['nom', 'nom nom', '*κρατς*', 'μμμ']));
          st.nom = rand(1.6, 2.6);
        }
        syncBowl();
        if (food.fill <= 0) {
          heart(3);
          say(pick(['prrr ♥', 'Μιάου ♥', '*γλείφεται*']));
          // a full belly makes a cat sleepy
          go(cat.energy < 0.5 || chance(0.3) ? 'drowsy' : 'sit');
        }
      },
    },

    // Follow the mouse cursor along the floor; pounce when it is in reach.
    chase: {
      enter(st) {
        st.until = st.until ?? rand(7, 14);
        st.pounceCooldown = 0.6;
      },
      update(st, dt) {
        st.pounceCooldown -= dt;
        const target = clamp(mouse.x, minX(), maxX());
        const dx = target - cat.x;
        const adx = Math.abs(dx);
        const bored = performance.now() - mouse.lastMove > 2500;
        if (cat.stateT > st.until || bored) {
          cat.chaseCooldown = rand(25, 45);
          return go(bored ? 'sit' : 'idle');
        }
        const above = world.floor - mouse.y;
        const inReach = above > -20 && above < 230 * scale;
        if (inReach && adx > 35 * scale && adx < 230 * scale && Math.sign(dx) === cat.facing && st.pounceCooldown <= 0 && mouse.speed > 80) {
          cat.chaseCooldown = rand(4, 8);
          return go('jump', { height: clamp(above, 40 * scale, 230 * scale), dx, crouch: 260, sitAfter: true, then: () => go('chase', { until: Math.max(2, st.until - cat.stateT) }) });
        }
        let want = 0;
        let mode = 'watch';
        if (adx > 170 * scale) {
          want = speed.run() * 1.05;
          mode = 'run';
        } else if (adx > 30 * scale) {
          want = speed.walk() * 1.3;
          mode = 'walk';
        }
        if (want && Math.sign(dx) !== cat.facing) {
          // overshot or the cursor went the other way: brake, then turn
          approach(0, 1400 * scale, dt);
          if (Math.abs(cat.vx) < 20) {
            cat.vx = 0;
            face(dx);
          }
        } else {
          approach(want * cat.facing, (mode === 'run' ? 1100 : 500) * scale, dt);
        }
        cat.x = clamp(cat.x + cat.vx * dt, minX(), maxX());
        const v = Math.abs(cat.vx);
        if (v > speed.walk() * 1.6) {
          if (cat.anim !== 'run') setAnim('run', SEQ.run);
          cat.rate = v / speed.run();
        } else if (v > 8) {
          if (cat.anim !== 'walk') setAnim('walk', SEQ.walk);
          cat.rate = v / speed.walk();
        } else if (cat.anim !== 'idle') {
          setAnim('idle', SEQ.idle(), SEQ.idle);
        }
        cat.energy -= dt * 0.006;
      },
    },

    // Startled by a click: a little jump in place.
    startle: {
      enter() {
        bang();
        go('jump', { height: 55 * scale, dx: 0, crouch: 60, then: chance(0.5) ? 'idle' : 'sit' });
      },
      update() {},
    },

    // Being petted (the cursor rests on the cat).
    pet: {
      enter(st) {
        cat.vx = 0;
        st.nextHeart = 0.2;
        setAnim('idle', [[4, 300], [5, 1400], [4, 200], [5, 1600]]);
      },
      update(st, dt) {
        st.nextHeart -= dt;
        if (st.nextHeart <= 0) {
          heart();
          st.nextHeart = rand(0.5, 0.9);
        }
        if (!hovering) go('idle');
      },
    },

    held: {
      enter(st) {
        cat.vx = cat.vy = 0;
        holdFrame('jump', 3);
        st.lastX = cat.x;
        say(pick(['Νιάου?!', 'mrrp!', '!!']));
      },
      update(st, dt) {
        if (!pressed) return;
        const nx = mouse.x + pressed.offX;
        const ny = mouse.y + pressed.offY;
        const vx = (nx - st.lastX) / Math.max(dt, 0.001);
        st.lastX = nx;
        cat.x = nx;
        // above the taskbar while on the home screen; on another screen
        // (below or above this one) the cat goes wherever the cursor goes
        const home = nx >= 0 && nx <= world.w && ny >= 0 && ny <= world.h;
        cat.y = home ? Math.min(ny, world.floor) : ny;
        // dangle: tilt against the direction of movement, settle back slowly
        cat.angle += (clamp(-vx * 0.0009, -0.5, 0.5) - cat.angle) * Math.min(1, dt * 8);
        if (Math.abs(vx) > 30) face(-vx);
      },
      exit() {},
    },

    fall: {
      enter() {
        holdFrame('jump', 3);
      },
      update(st, dt) {
        if (st.landed) return;
        cat.vy += gravity() * dt;
        cat.x += cat.vx * dt;
        cat.y += cat.vy * dt;
        cat.angle *= 1 - Math.min(1, dt * 4);
        if (cat.x < minX() || cat.x > maxX()) {
          cat.x = clamp(cat.x, minX(), maxX());
          cat.vx = -cat.vx * 0.45;
          face(cat.vx);
        }
        if (cat.y < 40 * scale) {
          cat.y = 40 * scale;
          cat.vy = Math.abs(cat.vy) * 0.3;
        }
        if (cat.vy > 0 && cat.vx !== 0) face(cat.vx);
        if (cat.y >= world.floor) {
          const hard = cat.vy > 1400 * scale;
          cat.y = world.floor;
          cat.vy = 0;
          cat.vx = 0;
          cat.angle = 0;
          setAnim('jump', [[4, hard ? 260 : 160], [5, 400]], false, () => {
            if (hard) say(pick(['Νιάου!', 'hmpf', '...']));
            go(hard ? 'sit' : 'idle');
          });
          st.landed = true;
        }
      },
    },
  };

  function moveToward(st, dt, maxSpeed, accel, arrive) {
    const dx = st.target - cat.x;
    const dist = Math.abs(dx);
    // ease out: slow down over the last stretch
    const brake = Math.sqrt(2 * accel * Math.max(dist - 2, 0));
    approach(Math.min(maxSpeed, brake) * cat.facing, accel, dt);
    cat.x += cat.vx * dt;
    cat.rate = clamp(Math.abs(cat.vx) / (cat.anim === 'run' ? speed.run() : speed.walk()), 0.35, 1.6);
    if (dist < 3 || Math.sign(st.target - cat.x) !== cat.facing || cat.x <= minX() || cat.x >= maxX()) {
      cat.x = clamp(cat.x, minX(), maxX());
      cat.vx = 0;
      arrive();
      return;
    }
    // a walk that drags on gets livelier sometimes
    if (cat.anim === 'walk' && dist > 350 * scale && cat.energy > 0.6 && chance(dt * 0.15)) {
      setAnim('run', SEQ.run);
      st.speed = speed.run();
    }
    cat.energy -= dt * (cat.anim === 'run' ? 0.008 : 0.0025);
  }

  function jump(opts) {
    go('jump', opts);
  }

  // ---------------------------------------------------- interest in the mouse
  let interestTimer = 0;
  function considerChase(dt) {
    cat.chaseCooldown -= dt;
    interestTimer -= dt;
    if (!chaseEnabled || interestTimer > 0 || hasFood()) return;
    interestTimer = 0.5;
    if (cat.chaseCooldown > 0) return;
    if (!['idle', 'sit', 'walk', 'play'].includes(cat.state)) return;
    if (cat.energy < 0.3) return;
    const near = Math.abs(mouse.x - cat.x) < 650 * scale + 200 && world.floor - mouse.y < 450 * scale;
    if (near && mouse.speed > 500 && chance(0.45)) {
      bang();
      go('chase');
    }
  }

  // ------------------------------------------------------------ hit test
  function hitTest(px, py) {
    const sp = sprites[cat.anim];
    if (!sp) return false;
    const left = drawX() - (sp.w * scale) / 2;
    const top = drawY() - sp.h * scale;
    for (const [ox, oy] of [[0, 0], [5, 0], [-5, 0], [0, 5], [0, -5]]) {
      let fx = (px + ox - left) / scale;
      const fy = (py + oy - top) / scale;
      if (cat.facing < 0) fx = sp.w - fx;
      if (fx < 0 || fy < 0 || fx >= sp.w || fy >= sp.h) continue;
      const ix = Math.floor(cat.frame * sp.w + fx);
      if (sp.alpha[Math.floor(fy) * sp.stride + ix] > 60) return true;
    }
    return false;
  }

  let ignoring = true;
  function setIgnore(v) {
    if (v !== ignoring) {
      ignoring = v;
      api.setIgnoreMouse(v);
    }
    document.body.classList.toggle('over-cat', !v);
  }

  // ------------------------------------------------------------- input
  function trackMouse(x, y) {
    const now = performance.now();
    mouse.samples.push({ x, y, t: now });
    while (mouse.samples.length && now - mouse.samples[0].t > 150) mouse.samples.shift();
    if (x !== mouse.x || y !== mouse.y) mouse.lastMove = now;
    mouse.x = x;
    mouse.y = y;
  }

  function sampleVelocity() {
    const s = mouse.samples;
    if (s.length < 2) return { vx: 0, vy: 0 };
    const a = s[0];
    const b = s[s.length - 1];
    const dt = Math.max((b.t - a.t) / 1000, 0.016);
    return { vx: (b.x - a.x) / dt, vy: (b.y - a.y) / dt };
  }

  // the main process sends the cursor even when it is over other windows
  api.onCursor((p) => trackMouse(p.x, p.y));

  // Pointer position in world coordinates. A moving window's client
  // coordinates shift under the cursor, and the browser's screenX/screenY
  // do not line up with the home screen once that is not the primary one
  // (or the screens have different scaling). So there the shell's cursor
  // stream (onCursor, already in world coordinates) is the only source.
  const pt = (e) => {
    if (movable) return { x: mouse.x, y: mouse.y };
    trackMouse(e.clientX, e.clientY);
    return { x: e.clientX, y: e.clientY };
  };

  window.addEventListener('pointermove', (e) => {
    const p = pt(e);
    if (pressed) {
      if (cat.state !== 'held' && Math.hypot(p.x - pressed.x, p.y - pressed.y) > 6) go('held');
      return;
    }
    setIgnore(!hitTest(p.x, p.y));
  });

  window.addEventListener('pointerdown', (e) => {
    const p = pt(e);
    if (e.button !== 0 || !hitTest(p.x, p.y)) return;
    pressed = { x: p.x, y: p.y, offX: cat.x - p.x, offY: cat.y - p.y, touch: e.pointerType === 'touch' };
    // keep getting the pointer while it is dragged off the (small) window
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {}
    document.body.classList.add('dragging');
  });

  // the button went up somewhere we could not see it: drop the cat
  if (!movable) document.addEventListener('mouseleave', () => pressed && release(mouse.x, mouse.y, false));
  canvas.addEventListener('lostpointercapture', () => pressed && release(mouse.x, mouse.y, false));
  window.addEventListener('blur', () => pressed && release(mouse.x, mouse.y, false));

  // Right click on the cat: the host's menu (the tray menu), never the
  // browser's own ("Save image as" for the canvas).
  window.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const p = pt(e);
    if (api.menu && hitTest(p.x, p.y)) api.menu();
  });
  // no Ctrl+wheel zooming of the page under the cursor
  window.addEventListener('wheel', (e) => e.ctrlKey && e.preventDefault(), { passive: false });

  window.addEventListener('pointerup', (e) => {
    const p = pt(e);
    if (pressed) release(p.x, p.y, true);
  });

  function release(x, y, canClick) {
    const wasHeld = cat.state === 'held';
    // a long press on a touch screen was petting, not a tap
    const wasPetting = pressed.touch && cat.state === 'pet';
    pressed = null;
    document.body.classList.remove('dragging');
    if (wasHeld) {
      const v = sampleVelocity();
      const vx = clamp(v.vx, -2500, 2500);
      const vy = clamp(v.vy, -2500, 2500);
      const drop = () => {
        cat.vx = vx;
        cat.vy = vy;
        go('fall');
      };
      if (!api.adopt) return drop();
      // Ask the shell whether the cursor is on another screen. Until it
      // answers the cat stays where it was let go (held, with no pointer).
      api
        .adopt({ x: cat.x, y: cat.y, bowlX: food ? food.x : null })
        .then((r) => {
          if (r && r.geometry) {
            cat.x = r.x;
            cat.y = r.y;
            if (food && r.bowlX != null) food.x = r.bowlX;
            mouse.samples = [];
            applyGeometry(r.geometry);
          }
        })
        .finally(drop);
      return;
    } else if (canClick && !wasPetting) {
      onClick();
    }
    setIgnore(!hitTest(x, y));
  }

  function onClick() {
    hoverT = 0;
    const now = performance.now();
    clicks = clicks.filter((t) => now - t < 1500);
    clicks.push(now);
    if (cat.state === 'sleep' || cat.state === 'drowsy') {
      say(pick(['zzz... ;(', 'mrrr...', '*χασμουρητό*']));
      return go('wake');
    }
    if (cat.state === 'eat') return heart(); // busy, but happy to be petted
    if (['jump', 'fall', 'held', 'turn', 'toFood'].includes(cat.state)) return;
    if (clicks.length >= 3 && cat.energy > 0.25) {
      clicks = [];
      say('!!!');
      const dir = chance(0.5) ? 1 : -1;
      return go('run', { target: clamp(cat.x + dir * rand(300, 700) * scale, minX(), maxX()), zoomies: Math.floor(rand(2, 4)) });
    }
    const r = Math.random();
    if (r < 0.35) go('startle');
    else if (r < 0.75) {
      heart(3);
      say(pick(['Νιάου!', 'mrrp?', 'prrr', 'Μιάου ♥']));
      go('idle');
    } else go('play');
  }

  // ------------------------------------------------------ host messages
  api.onGeometry((g) => applyGeometry(g));

  function applyGeometry(g) {
    world.w = g.width;
    world.h = g.height;
    world.floor = g.floor;
    if (cat.state && !['jump', 'fall', 'held'].includes(cat.state)) cat.y = world.floor;
    cat.x = clamp(cat.x, minX(), maxX());
    if (food) food.x = clamp(food.x, minX(), maxX());
    updateView();
    syncBowl();
    gotGeometry();
  }

  api.onSettings((s) => {
    scale = s.scale;
    chaseEnabled = s.chase;
    dirty = true;
    syncBowl();
  });

  api.onCommand((c) => {
    if (!cat.state) return; // not on the screen yet
    if (c === 'feed') return feed();
    if (cat.state === 'held') return;
    if (c === 'sleep') go('drowsy');
    else if (c === 'wake') go(cat.state === 'sleep' ? 'wake' : 'stretch');
    else if (c === 'play') go('play');
    else if (c === 'come') {
      const target = clamp(mouse.x, minX(), maxX());
      if (cat.state === 'sleep') return go('wake');
      say('Νιάου!');
      go(Math.abs(target - cat.x) > 300 * scale ? 'run' : 'walk', { target });
    }
  });

  // ------------------------------------------------------------- update
  function update(dt) {
    // smoothed cursor speed
    const v = sampleVelocity();
    mouse.speed = mouse.speed * 0.8 + Math.hypot(v.vx, v.vy) * 0.2;
    if (performance.now() - mouse.lastMove > 200) mouse.speed *= 0.8;

    cat.stateT += dt;
    STATES[cat.state].update(cat.st, dt);
    stepAnim(dt);

    // gentle constant tiredness; sleeping restores it
    if (cat.state !== 'sleep') cat.energy = Math.max(0, cat.energy - dt * 0.0016);
    // hungry again about half an hour after a full meal
    if (cat.state !== 'eat') cat.hunger = Math.min(1, cat.hunger + dt / 1800);

    if (food) {
      food.t += dt;
      if (food.fill <= 0) {
        // the empty bowl stays a moment, then goes away
        food.emptyT += dt;
        if (food.emptyT > 4) {
          food = null;
          syncBowl();
        }
      } else if (food.t > 0.7 && ['idle', 'sit', 'walk', 'run', 'play', 'chase', 'pet', 'drowsy'].includes(cat.state)) {
        go('toFood');
      }
    }

    // petting: the cursor resting on a cat that is not busy
    // on a touch screen there is no hover: a finger resting on the cat pets it
    const over = (!pressed || (pressed.touch && cat.state !== 'held')) && hitTest(mouse.x, mouse.y);
    hovering = over;
    // keep click-through in sync when the cat walks under (or away from) a still cursor
    if (!pressed) setIgnore(!over);
    hoverT = over && performance.now() - mouse.lastMove > 150 ? hoverT + dt : over ? hoverT : 0;
    if (hoverT > 1.0 && ['idle', 'sit'].includes(cat.state)) go('pet');
    if (over && cat.state === 'sleep' && hoverT > 1.0 && chance(dt * 1.2)) heart();

    if (cat.state !== 'held' && cat.state !== 'fall') cat.angle = 0;
    considerChase(dt);

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life += dt;
      if (p.follow) {
        // speech bubbles stay above the cat's head
        p.x = cat.x;
        p.y = cat.y - (cat.anim === 'sleep' ? 95 : 125) * scale - p.life * 6;
      } else {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
      if (p.life > p.max) particles.splice(i, 1);
    }
  }

  // --------------------------------------------------------------- draw
  let dirty = true;
  let lastKey = '';

  function draw() {
    const sp = sprites[cat.anim];
    // positions relative to the window: a window that moves with the cat
    // does not need a repaint, only a new frame of the animation does
    const cx = drawX();
    const cy = drawY();
    const bowl = !movable && food ? Math.round(food.fill * 20) : -1;
    const key = `${cat.anim}|${cat.frame}|${Math.round(cx - view.x)}|${Math.round(cy - view.y)}|${cat.facing}|${cat.angle.toFixed(2)}|${scale}|${particles.length}|${bowl}`;
    if (!dirty && key === lastKey && particles.length === 0) return; // nothing changed: no repaint
    lastKey = key;
    dirty = false;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, -view.x * dpr, -view.y * dpr);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const w = sp.w * scale;
    const h = sp.h * scale;
    ctx.save();
    // sleeping cats sink into the taskbar a little
    const sink = cat.state === 'sleep' ? 2 * scale : 0;
    ctx.translate(cx, cy + sink - h / 2);
    if (cat.angle) {
      ctx.translate(0, -h / 2);
      ctx.rotate(cat.angle);
      ctx.translate(0, h / 2);
    }
    ctx.scale(cat.facing, 1);
    ctx.drawImage(sp.img, cat.frame * sp.w, 0, sp.w, sp.h, -w / 2, -h / 2, w, h);
    ctx.restore();

    // the bowl goes in front of the cat, so the cat eats out of it
    if (!movable && food) window.drawBowl(ctx, food.x, world.floor + 1, scale, food.fill);

    for (const p of particles) drawParticle(p);
  }

  function drawParticle(p) {
    const t = p.life / p.max;
    const a = t < 0.15 ? t / 0.15 : t > 0.7 ? (1 - t) / 0.3 : 1;
    ctx.save();
    ctx.globalAlpha = clamp(a, 0, 1);
    if (p.kind === 'heart') {
      const s = 7 * Math.max(scale, 0.6);
      ctx.translate(p.x, p.y);
      ctx.beginPath();
      ctx.moveTo(0, s * 0.35);
      ctx.bezierCurveTo(-s * 1.1, -s * 0.4, -s * 0.5, -s * 1.15, 0, -s * 0.45);
      ctx.bezierCurveTo(s * 0.5, -s * 1.15, s * 1.1, -s * 0.4, 0, s * 0.35);
      ctx.fillStyle = '#ff6f91';
      ctx.strokeStyle = '#7a2b3d';
      ctx.lineWidth = 1.2;
      ctx.fill();
      ctx.stroke();
    } else {
      const size = Math.round(13 * Math.max(scale, 0.7));
      ctx.font = `bold ${size}px "Segoe UI", system-ui, sans-serif`;
      const tw = ctx.measureText(p.text).width;
      const bw = tw + size * 0.9;
      const bh = size * 1.6;
      const x = p.x - bw / 2;
      const y = p.y - bh / 2;
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.strokeStyle = '#4a3426';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(x, y, bw, bh, bh / 2);
      ctx.moveTo(p.x - 4, y + bh);
      ctx.lineTo(p.x, y + bh + 6);
      ctx.lineTo(p.x + 4, y + bh);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#4a3426';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(p.text, p.x, p.y + 1);
    }
    ctx.restore();
  }

  // --------------------------------------------------------------- loop
  let last = performance.now();
  function frame(now) {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    update(dt);
    updateView();
    draw();
    requestAnimationFrame(frame);
  }

  // Lets the dev page and tests poke at the cat.
  window.__cat = { cat, go, world, mouse, particles, view, feed, get food() { return food; } };

  // The cat enters only once it knows the screen it lives on.
  let gotGeometry;
  const geometryReady = new Promise((resolve) => (gotGeometry = resolve));

  Promise.all([loadSprites(), geometryReady]).then(() => {
    updateView();
    resize();
    cat.y = world.floor;
    go('enter');
    requestAnimationFrame(frame);
  });

  // ------------------------------------------- browser preview (no Electron)
  function devShim() {
    const handlers = {};
    const shim = {
      setIgnoreMouse() {},
      onCursor: (fn) => (handlers.cursor = fn),
      onGeometry: (fn) => (handlers.geometry = fn),
      onSettings: (fn) => (handlers.settings = fn),
      onCommand: (fn) => (handlers.command = fn),
    };
    // A pretend desktop and taskbar, with buttons for the tray menu commands.
    document.documentElement.style.background = 'linear-gradient(#3a6ea5, #9cc3e6)';
    const css = document.createElement('style');
    css.textContent = `
      canvas { touch-action: none; }
      .bar { position: fixed; left: 0; right: 0; bottom: 0; height: 48px; background: rgba(32,32,32,.92);
        display: flex; align-items: center; gap: 6px; padding: 0 10px; overflow-x: auto; font: 13px "Segoe UI", system-ui, sans-serif; }
      .bar button { background: rgba(255,255,255,.1); color: #fff; border: 0; border-radius: 6px; padding: 7px 10px; cursor: pointer; white-space: nowrap; font: inherit; }
      .bar button:hover { background: rgba(255,255,255,.2); }
      .hint { position: fixed; top: 16px; left: 16px; right: 16px; max-width: 420px; color: #10243a; background: rgba(255,255,255,.8);
        border-radius: 10px; padding: 12px 14px; font: 14px/1.45 "Segoe UI", system-ui, sans-serif; }
      .hint b { font-size: 16px; }`;
    document.head.appendChild(css);
    const hint = document.createElement('div');
    hint.className = 'hint';
    const touch = matchMedia('(pointer: coarse)').matches;
    hint.innerHTML = touch
      ? '<b>Paidi 🐾</b><br>Πάτα πάνω της για να αντιδράσει, κράτα το δάχτυλο πάνω της για χάδι, σύρε την και πέτα την. ' +
        'Σύρε γρήγορα το δάχτυλο κοντά στο κάτω μέρος για να το κυνηγήσει. Στα Windows τρέχει ως διάφανο παράθυρο πάνω από όλα.'
      : '<b>Paidi 🐾</b><br>Η γάτα ζει πάνω στη «γραμμή εργασιών». Κούνα γρήγορα το ποντίκι κοντά της για να το κυνηγήσει, ' +
      'κάνε κλικ πάνω της, άφησε το ποντίκι ακίνητο πάνω της για χάδι, ή σύρε την και πέτα την. Στα Windows τρέχει ως διάφανο παράθυρο πάνω από όλα.';
    const bar = document.createElement('div');
    bar.className = 'bar';
    for (const [label, cmd] of [['Έλα εδώ', 'come'], ['Τάισμα', 'feed'], ['Ύπνος', 'sleep'], ['Ξύπνα', 'wake'], ['Παιχνίδι', 'play']]) {
      const btn = document.createElement('button');
      btn.textContent = label;
      btn.onclick = () => handlers.command && handlers.command(cmd);
      bar.appendChild(btn);
    }
    let size = matchMedia('(pointer: coarse)').matches ? 0.9 : 0.7;
    const sizeBtn = document.createElement('button');
    sizeBtn.textContent = 'Μέγεθος';
    sizeBtn.onclick = () => {
      size = size >= 1.2 ? 0.5 : size === 0.5 ? 0.7 : size === 0.7 ? 0.9 : 1.2;
      handlers.settings && handlers.settings({ scale: size, chase: true });
    };
    bar.appendChild(sizeBtn);
    document.addEventListener('DOMContentLoaded', () => {
      document.body.appendChild(hint);
      document.body.appendChild(bar);
    });
    const send = () => handlers.geometry && handlers.geometry({ width: innerWidth, height: innerHeight, floor: innerHeight - 48 });
    window.addEventListener('resize', send);
    window.__dev = { send: (n, v) => handlers[n] && handlers[n](v) };
    setTimeout(() => {
      send();
      handlers.settings && handlers.settings({ scale: size, chase: true });
    }, 0);
    return shim;
  }
})();
