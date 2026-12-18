/* มือยิงผีทะลุมิติ – WebAR (A-Frame + MindAR MultiMarker)
 * การ์ด 0 = คน (ผีเดินเข้าหา)   การ์ด 1 = ผี (จุดเกิดของผี)
 * โมเดล 3D สร้างจากโค้ดทั้งหมด ไม่ต้องใช้ไฟล์ .glb
 */
(() => {
  const THREE = AFRAME.THREE;
  const $ = (id) => document.getElementById(id);

  // ---------- ค่าปรับเกม (แก้ตรงนี้ได้) ----------
  const CFG = {
    maxHp: 3,
    ghostsPerWave: (w) => 3 + 2 * (w - 1),           // จำนวนผีต่อรอบ
    ghostSpeed: (w) => 0.10 + 0.04 * w,               // ความเร็ว (หน่วย = ความกว้างการ์ด/วินาที)
    spawnInterval: (w) => Math.max(0.9, 2.6 - 0.25 * w), // วินาทีระหว่างผีแต่ละตัว
    killScore: 10,
    waveClearScore: 100,
    hitDistance: 0.22,                                // ระยะที่ผีถึงตัวคน
  };

  const scene = document.querySelector('a-scene');
  const humanEl = $('humanAnchor');
  const ghostEl = $('ghostAnchor');

  const state = { wave: 1, score: 0, hp: CFG.maxHp, spawned: 0, total: 0, spawnTimer: 0,
                  running: false, between: false };
  let humanSeen = false, ghostSeen = false;
  const ghosts = [];
  const effects = [];
  let world, human; // world = กลุ่มที่หมุนให้แกน Y ชี้ขึ้นจากการ์ด

  // ---------- เสียง (สังเคราะห์ ไม่ต้องใช้ไฟล์) ----------
  let ac;
  function beep(freq, dur, type = 'square', vol = 0.12, slide = 0) {
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g).connect(ac.destination);
      o.start(t); o.stop(t + dur);
    } catch (e) { /* ignore */ }
  }

  // ---------- สร้างโมเดล ----------
  const mat = (c, extra = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, ...extra });
  function mesh(parent, geo, m, x, y, z) {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    parent.add(o);
    return o;
  }

  function buildHuman() {
    const g = new THREE.Group();
    const skin = mat(0xffd2a8), shirt = mat(0x3b82f6), pants = mat(0x374151), hair = mat(0x5b3a1e), black = mat(0x111111);
    mesh(g, new THREE.BoxGeometry(0.18, 0.22, 0.1), shirt, 0, 0.36, 0);               // ลำตัว
    mesh(g, new THREE.SphereGeometry(0.1, 20, 16), skin, 0, 0.57, 0);                  // หัว
    mesh(g, new THREE.SphereGeometry(0.108, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), hair, 0, 0.58, 0); // ผม
    mesh(g, new THREE.SphereGeometry(0.014, 8, 8), black, -0.035, 0.57, 0.092);        // ตา
    mesh(g, new THREE.SphereGeometry(0.014, 8, 8), black, 0.035, 0.57, 0.092);
    mesh(g, new THREE.BoxGeometry(0.05, 0.2, 0.05), skin, -0.135, 0.36, 0);            // แขน
    const gunArm = mesh(g, new THREE.BoxGeometry(0.05, 0.05, 0.2), skin, 0.135, 0.4, 0.08); // แขนที่ถือปืน
    mesh(g, new THREE.BoxGeometry(0.04, 0.05, 0.1), mat(0xfacc15), 0.135, 0.4, 0.2);  // ปืนเล็ก ๆ
    mesh(g, new THREE.BoxGeometry(0.07, 0.2, 0.07), pants, -0.05, 0.15, 0);            // ขา
    mesh(g, new THREE.BoxGeometry(0.07, 0.2, 0.07), pants, 0.05, 0.15, 0);
    g.userData.gunArm = gunArm;
    return g;
  }

  function buildGhost() {
    const g = new THREE.Group();
    const white = mat(0xffffff, { emissive: 0x8080ff, emissiveIntensity: 0.35, transparent: true, opacity: 0.94 });
    const black = mat(0x111111);
    mesh(g, new THREE.SphereGeometry(0.13, 20, 16), white, 0, 0.22, 0);                // หัว/ตัวกลม
    mesh(g, new THREE.CylinderGeometry(0.13, 0.15, 0.17, 20, 1, true), white, 0, 0.13, 0); // ผ้าคลุม
    for (let i = 0; i < 5; i++) {                                                        // ชายผ้าเป็นลอน
      const a = (i / 5) * Math.PI * 2;
      mesh(g, new THREE.SphereGeometry(0.045, 10, 8), white, Math.cos(a) * 0.11, 0.05, Math.sin(a) * 0.11);
    }
    mesh(g, new THREE.SphereGeometry(0.03, 10, 10), black, -0.05, 0.25, 0.115);         // ตาโต
    mesh(g, new THREE.SphereGeometry(0.03, 10, 10), black, 0.05, 0.25, 0.115);
    const mouth = mesh(g, new THREE.SphereGeometry(0.03, 10, 10), black, 0, 0.16, 0.12); // ปากอ้า
    mouth.scale.set(1, 1.5, 0.6);
    // hitbox โปร่งใส ให้แตะง่ายขึ้น
    const hit = mesh(g, new THREE.SphereGeometry(0.24, 8, 8),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }), 0, 0.2, 0);
    g.userData.hit = hit;
    g.scale.setScalar(1.25);
    return g;
  }

  // ---------- เอฟเฟกต์ ----------
  function spawnBullet(from, to) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 8), new THREE.MeshBasicMaterial({ color: 0xfde047 }));
    m.position.copy(from);
    world.add(m);
    effects.push({ t: 0, life: 0.15, obj: m,
      update(k) { m.position.lerpVectors(from, to, k); } });
  }

  function burst(pos) {
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.02, 6, 6),
        new THREE.MeshBasicMaterial({ color: i % 2 ? 0xfde047 : 0xffffff, transparent: true }));
      m.position.copy(pos);
      world.add(m);
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).multiplyScalar(0.8);
      effects.push({ t: 0, life: 0.6, obj: m,
        update(k, dt) { m.position.addScaledVector(v, dt); m.material.opacity = 1 - k; m.scale.setScalar(1 + k); } });
    }
  }

  // ---------- UI ----------
  function updateHud() {
    $('hearts').textContent = '❤️'.repeat(Math.max(0, state.hp)) + '🖤'.repeat(CFG.maxHp - Math.max(0, state.hp));
    $('hpfill').style.width = (Math.max(0, state.hp) / CFG.maxHp) * 100 + '%';
    $('wave').textContent = 'WAVE ' + state.wave;
    $('score').textContent = 'SCORE ' + state.score;
  }
  function updateStatus() {
    const ok = humanSeen && ghostSeen;
    $('status').classList.toggle('hidden', !state.running || ok);
    if (!ok) {
      $('status').textContent = !humanSeen && !ghostSeen ? 'ส่องกล้องไปที่การ์ด 2 ใบ'
        : !humanSeen ? 'ไม่พบการ์ดคน – ส่องให้เห็นการ์ดคนด้วย' : 'ไม่พบการ์ดผี – ส่องให้เห็นการ์ดผีด้วย';
    }
  }
  function banner(html, ms = 2200) {
    const b = $('banner');
    b.innerHTML = html;
    b.classList.add('show');
    setTimeout(() => b.classList.remove('show'), ms);
  }

  // ---------- เกม ----------
  function startWave() {
    state.spawned = 0;
    state.total = CFG.ghostsPerWave(state.wave);
    state.spawnTimer = 1;
    state.between = false;
    updateHud();
  }

  function resetGame() {
    ghosts.splice(0).forEach((g) => world.remove(g.obj));
    state.wave = 1; state.score = 0; state.hp = CFG.maxHp;
    startWave();
  }

  function spawnGhost() {
    // ตำแหน่งการ์ดผี → พิกัดโลกของการ์ดคน
    const p = new THREE.Vector3();
    ghostEl.object3D.updateWorldMatrix(true, false);
    ghostEl.object3D.getWorldPosition(p);
    world.updateWorldMatrix(true, false);
    world.worldToLocal(p);
    p.y = 0.3;
    const obj = buildGhost();
    obj.position.copy(p);
    world.add(obj);
    ghosts.push({ obj, base: p.clone(), phase: Math.random() * 6.28 });
    state.spawned++;
    beep(200, 0.25, 'sine', 0.08, 120);
  }

  function killGhost(gh) {
    burst(gh.obj.position);
    world.remove(gh.obj);
    ghosts.splice(ghosts.indexOf(gh), 1);
    state.score += CFG.killScore;
    beep(700, 0.2, 'sawtooth', 0.12, -500);
    updateHud();
  }

  function damage(gh) {
    world.remove(gh.obj);
    ghosts.splice(ghosts.indexOf(gh), 1);
    state.hp--;
    beep(120, 0.4, 'sawtooth', 0.2, -60);
    const f = $('flash');
    f.classList.add('on');
    setTimeout(() => f.classList.remove('on'), 80);
    if (navigator.vibrate) navigator.vibrate(200);
    updateHud();
    if (state.hp <= 0) gameOver();
  }

  function gameOver() {
    state.running = false;
    $('overlay-text').innerHTML = `GAME OVER<br>ถึงรอบที่ ${state.wave} • คะแนน ${state.score}`;
    $('startBtn').textContent = 'เล่นอีกครั้ง';
    $('overlay').classList.remove('hidden');
    $('status').classList.add('hidden');
  }

  function waveClear() {
    state.between = true;
    state.score += CFG.waveClearScore;
    updateHud();
    beep(520, 0.15, 'triangle', 0.15); setTimeout(() => beep(780, 0.25, 'triangle', 0.15), 150);
    banner(`WAVE ${state.wave} CLEAR!<small>+${CFG.waveClearScore} PTS</small>`);
    setTimeout(() => {
      state.wave++;
      banner(`NEXT WAVE (FASTER!)<small>WAVE ${state.wave} START</small>`, 1800);
      startWave();
    }, 2400);
  }

  // ---------- ยิง (แตะหน้าจอ) ----------
  const raycaster = new THREE.Raycaster();
  function shoot(clientX, clientY) {
    const tap = document.createElement('div');
    tap.className = 'tap';
    tap.style.left = clientX + 'px'; tap.style.top = clientY + 'px';
    document.body.appendChild(tap);
    setTimeout(() => tap.remove(), 400);
    beep(900, 0.08, 'square', 0.08, -600);

    const ndc = new THREE.Vector2((clientX / innerWidth) * 2 - 1, -(clientY / innerHeight) * 2 + 1);
    raycaster.setFromCamera(ndc, scene.camera);
    const hits = raycaster.intersectObjects(ghosts.map((g) => g.obj.userData.hit), false);
    const muzzle = new THREE.Vector3(0.16, 0.4, 0.2);
    if (hits.length) {
      const gh = ghosts.find((g) => g.obj.userData.hit === hits[0].object);
      if (gh) { spawnBullet(muzzle, gh.obj.position.clone()); killGhost(gh); }
    } else if (ghosts.length) {
      spawnBullet(muzzle, ghosts[0].obj.position.clone());
    }
  }

  window.addEventListener('pointerdown', (e) => {
    if (!state.running || !humanSeen || e.target.closest('button')) return;
    shoot(e.clientX, e.clientY);
  });

  // ---------- ลูปหลัก ----------
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;

    for (let i = effects.length - 1; i >= 0; i--) {
      const e = effects[i];
      e.t += dt;
      const k = Math.min(1, e.t / e.life);
      e.update(k, dt);
      if (k >= 1) { world.remove(e.obj); effects.splice(i, 1); }
    }

    if (state.running && humanSeen && world) {
      const speed = CFG.ghostSpeed(state.wave);
      for (let i = ghosts.length - 1; i >= 0; i--) {
        const gh = ghosts[i], p = gh.obj.position;
        const dx = -p.x, dz = -p.z, d = Math.hypot(dx, dz);
        if (d < CFG.hitDistance) { damage(gh); continue; }
        p.x += (dx / d) * speed * dt;
        p.z += (dz / d) * speed * dt;
        p.y = 0.3 + Math.sin(now / 300 + gh.phase) * 0.04;
        gh.obj.rotation.y = Math.atan2(dx, dz);
      }
      if (ghosts.length) human.rotation.y = Math.atan2(ghosts[0].obj.position.x, ghosts[0].obj.position.z);

      if (!state.between && state.hp > 0) {
        if (ghostSeen && state.spawned < state.total) {
          state.spawnTimer -= dt;
          if (state.spawnTimer <= 0) { spawnGhost(); state.spawnTimer = CFG.spawnInterval(state.wave); }
        } else if (state.spawned >= state.total && ghosts.length === 0) {
          waveClear();
        }
      }
    }
    requestAnimationFrame(frame);
  }

  // ---------- เริ่มต้น ----------
  function init() {
    world = new THREE.Group();
    world.rotation.x = Math.PI / 2;      // แกน Y ของโมเดล = ทิศขึ้นจากการ์ด
    humanEl.object3D.add(world);
    human = buildHuman();
    world.add(human);
    updateHud();
    requestAnimationFrame(frame);
  }
  if (scene.hasLoaded) init(); else scene.addEventListener('loaded', init);

  humanEl.addEventListener('targetFound', () => { humanSeen = true; updateStatus(); });
  humanEl.addEventListener('targetLost', () => { humanSeen = false; updateStatus(); });
  ghostEl.addEventListener('targetFound', () => { ghostSeen = true; updateStatus(); });
  ghostEl.addEventListener('targetLost', () => { ghostSeen = false; updateStatus(); });

  $('startBtn').addEventListener('click', () => {
    beep(1, 0.01); // ปลดล็อกเสียงบนมือถือ
    $('overlay').classList.add('hidden');
    resetGame();
    state.running = true;
    updateStatus();
  });
})();
