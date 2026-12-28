/* qr.js: the WeChat code opens as a drop that spreads from its button, and the code puts
   itself together out of single squares.

   The picture in profile.yml may be a whole WeChat card or a bare code: the three corner
   squares are looked for, and only the code itself is shown. If they cannot be found the
   picture appears as it is. */
(() => {
  const panel = document.querySelector("[data-qr]");
  if (!panel) return;
  const still = window.matchMedia("(prefers-reduced-motion: reduce)");
  const box = panel.querySelector(".qr");
  const picture = box.querySelector("img");
  const canvas = box.querySelector("canvas");
  let code = null; // { size, cells: [[x, y]] }
  let raf = 0;

  /* corner squares: dark, light, dark, light, dark in the proportions 1 1 3 1 1, both ways */
  const read = () => {
    const w = Math.min(640, picture.naturalWidth);
    const h = Math.round((w * picture.naturalHeight) / picture.naturalWidth);
    const sheet = document.createElement("canvas");
    sheet.width = w;
    sheet.height = h;
    const pen = sheet.getContext("2d", { willReadFrequently: true });
    pen.drawImage(picture, 0, 0, w, h);
    const { data } = pen.getImageData(0, 0, w, h);
    const dark = (x, y) => {
      const i = (Math.round(y) * w + Math.round(x)) * 4;
      return data[i] + data[i + 1] + data[i + 2] < 330;
    };
    const fits = (runs) => {
      const unit = runs.reduce((a, b) => a + b) / 7;
      return unit > 1.5 && runs.every((n, i) => Math.abs(n - unit * (i === 2 ? 3 : 1)) < unit * (i === 2 ? 1 : 0.6));
    };
    const found = [];
    const along = (length, at, hit) => {
      let runs = [];
      let run = 0;
      let was = false;
      for (let i = 0; i <= length; i += 1) {
        const is = i < length && at(i);
        if (is === was && i < length) {
          run += 1;
          continue;
        }
        runs.push(run);
        if (was && runs.length >= 5 && fits(runs.slice(-5))) hit(i, runs.slice(-5));
        run = 1;
        was = is;
      }
    };
    for (let y = 0; y < h; y += 2) {
      along(w, (x) => dark(x, y), (end, runs) => {
        const whole = runs.reduce((a, b) => a + b);
        const cx = end - whole / 2;
        along(h, (v) => dark(cx, v), (foot, down) => {
          const high = down.reduce((a, b) => a + b);
          const cy = foot - high / 2;
          if (Math.abs(cy - y) > whole * 0.25 || Math.abs(high - whole) > whole * 0.25) return;
          const known = found.find((f) => Math.hypot(f.x - cx, f.y - cy) < whole * 0.5);
          if (known) known.n += 1;
          else found.push({ x: cx, y: cy, unit: (whole + high) / 14, n: 1 });
        });
      });
    }
    const three = found.sort((a, b) => b.n - a.n).slice(0, 3);
    if (three.length < 3) return null;
    const first = three.reduce((a, b) => (a.x + a.y < b.x + b.y ? a : b));
    const [right, below] = three.filter((f) => f !== first).sort((a, b) => b.x - a.x);
    const unit = (first.unit + right.unit + below.unit) / 3;
    const size = 17 + 4 * Math.round(((right.x - first.x) / unit + 7 - 17) / 4);
    const cell = (right.x - first.x) / (size - 7);
    if (size < 21 || size > 177 || Math.abs(right.y - first.y) > cell * 2 || Math.abs(below.x - first.x) > cell * 2) return null;
    const left = first.x - cell * 3.5;
    const top = first.y - cell * 3.5;
    const cells = [];
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const logo = Math.max(Math.abs(x - (size - 1) / 2), Math.abs(y - (size - 1) / 2)) < size * 0.135;
        if (!logo && dark(left + (x + 0.5) * cell, top + (y + 0.5) * cell)) cells.push([x, y]);
      }
    }
    /* only the code, with the quiet margin a camera needs */
    const span = (size + 5) * cell;
    Object.assign(picture.style, { position: "absolute", maxWidth: "none", width: `${(w / span) * 100}%`, left: `${(-(left - cell * 2.5) / span) * 100}%`, top: `${(-(top - cell * 2.5) / span) * 100}%` });
    box.classList.add("is-cropped");
    return { size, cells };
  };

  const ready = () => {
    if (code || !picture.complete || !picture.naturalWidth) return;
    try {
      code = read();
    } catch (error) {
      code = null; // a picture from elsewhere cannot be read
    }
  };
  picture.addEventListener("load", ready);

  const assemble = (cx, cy) => {
    window.cancelAnimationFrame(raf);
    if (!code || still.matches) {
      box.classList.add("is-done");
      return;
    }
    box.classList.remove("is-done");
    const k = Math.min(window.devicePixelRatio || 1, 2);
    const wide = Math.round(box.clientWidth * k);
    canvas.width = canvas.height = wide;
    const pen = canvas.getContext("2d");
    const cell = wide / (code.size + 5);
    /* the squares nearest the button come first */
    const from = [(cx - box.offsetLeft) * k, (cy - box.offsetTop) * k];
    const parts = code.cells.map(([x, y]) => {
      const px = (x + 3) * cell;
      const py = (y + 3) * cell;
      const far = Math.hypot(px - from[0], py - from[1]) / wide;
      return { px, py, dx: (from[0] - px) * 0.16, dy: (from[1] - py) * 0.16, wait: far * 300 + ((x * 7 + y * 13) % 10) * 9 };
    });
    const began = performance.now();
    const draw = (now) => {
      const t = now - began;
      let last = 0;
      pen.clearRect(0, 0, wide, wide);
      parts.forEach((p) => {
        const u = Math.min(Math.max((t - p.wait) / 300, 0), 1);
        last = last || Number(u < 1);
        if (!u) return;
        const e = 1 - (1 - u) ** 3;
        const side = cell * (0.25 + 0.79 * e);
        /* they arrive as blue light and set as ink */
        pen.fillStyle = `rgb(${Math.round(47 - 37 * e)},${Math.round(107 - 85 * e)},${Math.round(247 - 200 * e)})`;
        pen.globalAlpha = Math.min(1, u * 2.5);
        pen.beginPath();
        pen.roundRect(p.px + p.dx * (1 - e) - side / 2, p.py + p.dy * (1 - e) - side / 2, side, side, (side / 2) * (1 - e));
        pen.fill();
      });
      if (last) raf = window.requestAnimationFrame(draw);
      else box.classList.add("is-done"); // the real picture, which can be saved and read, takes over
    };
    raf = window.requestAnimationFrame(draw);
  };

  /* overlay.js has put the panel in its place, next to the button */
  panel.addEventListener("site:placed", (event) => {
    if (event.detail.again) return;
    const { x, y } = event.detail;
    ready();
    if (!still.matches) {
      const far = Math.hypot(Math.max(x, panel.offsetWidth - x), Math.max(y, panel.offsetHeight - y)) + 60;
      const at = `at ${Math.round(x)}px ${Math.round(y)}px`;
      const shadow = getComputedStyle(panel).boxShadow;
      const whole = { opacity: 1, transform: "none" };
      panel.animate(
        [
          { ...whole, clipPath: `circle(20px ${at})`, boxShadow: "none" },
          { ...whole, boxShadow: "none", offset: 0.4 }, // its shadow falls once there is something to cast it
          { ...whole, clipPath: `circle(${Math.round(far)}px ${at})`, boxShadow: shadow }
        ],
        { duration: 440, easing: "cubic-bezier(0.3, 0.7, 0.2, 1)" }
      );
    }
    assemble(x, y);
  });
  /* get ready a moment before it is needed */
  document.querySelectorAll("[popovertarget=wechat]").forEach((b) => b.addEventListener("pointerenter", () => {
    picture.loading = "eager";
    ready();
  }));
})();
