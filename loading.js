// The loading screen: a great tree of light that grows as the files arrive.
// A plain script, not a module, so that it shows at once and can report when a module fails to load.
window.loading = (() => {
  const screen = document.getElementById('loading'), tree = screen.querySelector('svg'), bar = screen.querySelector('[role=progressbar]');
  const number = screen.querySelector('.number'), text = screen.querySelector('.text'), again = screen.querySelector('button');
  let seed = 7, amount = 0, over = false;
  const chance = () => (seed = seed * 16807 % 2147483647) / 2147483647;

  // Every line draws itself between two points of the progress: roots and trunk first, then branches, then threads of light.
  const lines = [];
  const line = (d, from, to, kind) => {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d); path.setAttribute('pathLength', 1); path.setAttribute('class', kind);
    tree.append(path);
    lines.push({ path, from, to });
  };
  for (const x of [-62, -34, 34, 62]) line(`M${x} 6 Q${x * 0.35} -2 ${x * 0.1} -26`, 0, 0.12, 'wood');
  for (const x of [-5, 0, 5]) line(`M${x * 1.4} 0 C${x - 5} -40 ${x + 5} -60 ${x * 0.7} -104`, 0.03, 0.28, 'wood');
  for (let i = 0; i < 11; i++) {
    const side = i / 10 * 2 - 1, x = side * 98, y = -168 + side * side * 52 + chance() * 10, from = 0.16 + (1 - Math.abs(side)) * 0.1;
    const root = -66 - (1 - Math.abs(side)) * 34;      // outer branches leave the trunk lower down
    line(`M${side * 3} ${root} C${side * 8} ${root - 42} ${x * 0.55} ${y - 14} ${x} ${y}`, from, from + 0.2, 'wood');
    for (let k = 0; k < 7; k++) {          // threads hang from points along the branch
      const t = 0.4 + k * 0.1, u = 1 - t, at = (a, b, c, d) => u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
      const px = at(side * 3, side * 8, x * 0.55, x), py = at(root, root - 42, y - 14, y), start = 0.36 + chance() * 0.42;
      line(`M${px.toFixed(1)} ${py.toFixed(1)} q${(chance() * 6 - 3).toFixed(1)} 30 ${(chance() * 4 - 2).toFixed(1)} ${(38 + chance() * 52).toFixed(1)}`, start, start + 0.2, chance() < 0.25 ? 'thread blue' : 'thread');
    }
  }

  function show(to, message) {             // to: 0..1, never goes back
    if (over) return;
    amount = Math.max(amount, Math.min(to, 1));
    const percent = Math.round(amount * 100);
    number.textContent = `${percent}%`;
    bar.setAttribute('aria-valuenow', percent);
    if (message && text.textContent !== message) text.textContent = message;
    for (const { path, from, to } of lines) {
      const k = Math.min(Math.max((amount - from) / (to - from), 0), 1);
      path.style.strokeDashoffset = 1 - k;
      path.style.opacity = k ? 1 : 0;
    }
  }
  function fail(message, retry = true) {
    if (over) return;
    over = true;
    screen.classList.add('failed');
    text.textContent = message;
    again.hidden = !retry;
  }
  function done() {
    show(1);
    over = true;
    screen.classList.add('done');
    setTimeout(() => screen.remove(), 2500);
  }
  again.addEventListener('click', () => location.reload());
  const broken = e => {
    console.error(e.reason ?? e.error ?? e.message);
    const why = String(e.reason?.message ?? e.error?.message ?? e.message);
    fail(/webgl/i.test(why) ? "Your browser couldn't start 3D graphics (WebGL). Turning on hardware acceleration, or another browser, may help."
      : e.reason?.download || e.error?.download ? "Some of the forest didn't arrive. Check your connection and try again." : 'Something went wrong while growing the forest.');
  };
  addEventListener('error', broken);
  addEventListener('unhandledrejection', broken);
  show(0);
  if (location.protocol === 'file:') fail('Run ./start.sh in this folder to open the scene. Browsers block 3D models in double-clicked files.', false);
  return { show, fail, done };
})();
