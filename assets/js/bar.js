/* bar.js: the glass bar at the top, and small things that react to the hand.

   - The bar floats over live page content, which only the browser itself can
     bend: an SVG displacement map inside backdrop-filter (Chromium; others show
     the same glass without the bend).
   - One drop of glass in the bar marks the current page and runs to whatever is
     pointed at.
   - Scrolling down, the bar gets out of the way: it draws together to the name of
     the section being read. Scrolling up, or reaching for it, opens it again.
   - The news list fades at an edge while there is more to scroll that way. */
(() => {
  const bar = document.querySelector("[data-header]");

  /* ---- the drop ---- */
  let drop = null;
  let links = [];
  let resting = null;
  let shown = null;

  const moveTo = (link) => {
    if (!drop || shown === link) return;
    if (!link) {
      drop.classList.remove("is-on");
      shown = null;
      return;
    }
    const left = link.offsetLeft;
    const right = drop.parentElement.offsetWidth - left - link.offsetWidth;
    /* appear in place, but travel once it is visible */
    if (!shown) drop.style.transition = "opacity 0.18s";
    const toRight = shown && left > shown.offsetLeft;
    drop.classList.toggle("to-right", Boolean(toRight));
    drop.classList.toggle("to-left", Boolean(shown && !toRight));
    drop.style.setProperty("--l", `${left}px`);
    drop.style.setProperty("--r", `${right}px`);
    if (!shown) {
      void drop.offsetWidth;
      drop.style.transition = "";
    }
    drop.classList.add("is-on");
    shown = link;
  };

  const settle = () => {
    shown = null;
    if (!drop?.parentElement.matches(":hover")) moveTo(resting);
  };

  const nav = bar?.querySelector("[data-nav-menu]");
  const bindNav = () => {
    drop = nav?.querySelector("[data-capsule]") || null;
    links = Array.from(nav?.querySelectorAll("a") || []);
    resting = links.find((a) => a.getAttribute("aria-current") === "page") || null;
    links.forEach((a) => a.addEventListener("pointerenter", (e) => e.pointerType === "mouse" && moveTo(a)));
    if (nav && !nav.dataset.bound) {
      nav.dataset.bound = "true";
      nav.addEventListener("pointerleave", () => moveTo(resting));
    }
    moveTo(resting);
  };

  /* ---- the bend ----
     Same optics as glass.js: a squircle rim, Snell's law, red bent a little less
     than blue. The map holds how far each pixel looks inwards. */
  const canBend = /Chrome\/\d/.test(navigator.userAgent) && !/iPhone|iPad/.test(navigator.userAgent);
  const NS = "http://www.w3.org/2000/svg";
  let defs = null;

  const node = (name, attributes, parent) => {
    const el = document.createElementNS(NS, name);
    Object.entries(attributes).forEach(([k, v]) => el.setAttribute(k, v));
    parent.append(el);
    return el;
  };

  const bend = (glass) => {
    const w = Math.round(glass.offsetWidth);
    const h = Math.round(glass.offsetHeight);
    if (!w || !h || glass.dataset.size === `${w}x${h}`) return;
    glass.dataset.size = `${w}x${h}`;
    const known = `lens-${w}-${h}`;
    if (document.getElementById(known)) {
      glass.style.setProperty("--lens", `url(#${known})`);
      return;
    }

    const r = Math.min(parseFloat(getComputedStyle(glass).borderTopLeftRadius) || 0, h / 2, w / 2);
    const rim = Math.min(24, h * 0.46);
    const depth = 34;
    const pushAt = (inside) => {
      const u = 1 - Math.min(Math.max(inside / rim, 0), 1);
      const high = Math.max(1 - u ** 4, 1e-4) ** 0.25;
      const slope = Math.min(u ** 3 / Math.max(high ** 3, 1e-3), 9) * ((depth * 0.42) / rim);
      const a = Math.atan(slope);
      return Math.tan(a - Math.asin(Math.sin(a) / 1.5)) * depth * (0.55 + 0.45 * high);
    };
    const most = pushAt(0);
    const map = document.createElement("canvas");
    map.width = w;
    map.height = h;
    const ctx = map.getContext("2d");
    const image = ctx.createImageData(w, h);
    for (let y = 0, i = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1, i += 4) {
        const px = x + 0.5 - w / 2;
        const py = y + 0.5 - h / 2;
        const qx = Math.abs(px) - (w / 2 - r);
        const qy = Math.abs(py) - (h / 2 - r);
        const ox = Math.max(qx, 0);
        const oy = Math.max(qy, 0);
        const corner = Math.hypot(ox, oy);
        const pull = pushAt(r - corner - Math.min(Math.max(qx, qy), 0)) / most;
        let nx = 0;
        let ny = 0;
        if (corner > 0) {
          nx = (ox / corner) * Math.sign(px);
          ny = (oy / corner) * Math.sign(py);
        } else if (qx > qy) nx = Math.sign(px);
        else ny = Math.sign(py);
        image.data[i] = 127.5 - nx * pull * 127;
        image.data[i + 1] = 127.5 - ny * pull * 127;
        image.data[i + 2] = 127;
        image.data[i + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);

    if (!defs) {
      const svg = node("svg", { width: 0, height: 0, "aria-hidden": "true", style: "position:absolute" }, document.body);
      defs = node("defs", {}, svg);
    }
    const filter = node("filter", {
      id: known, x: 0, y: 0, width: w, height: h,
      filterUnits: "userSpaceOnUse", primitiveUnits: "userSpaceOnUse", "color-interpolation-filters": "sRGB"
    }, defs);
    node("feImage", { href: map.toDataURL(), x: 0, y: 0, width: w, height: h, preserveAspectRatio: "none", result: "map" }, filter);
    node("feGaussianBlur", { in: "SourceGraphic", stdDeviation: 1.6, result: "soft" }, filter);
    const only = { r: "1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0", g: "0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0", b: "0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" };
    [["r", 0.9], ["g", 1], ["b", 1.12]].forEach(([c, more]) => {
      node("feDisplacementMap", { in: "soft", in2: "map", scale: (most * 2 * more).toFixed(1), xChannelSelector: "R", yChannelSelector: "G", result: `${c}0` }, filter);
      node("feColorMatrix", { in: `${c}0`, type: "matrix", values: only[c], result: c }, filter);
    });
    node("feBlend", { in: "r", in2: "g", mode: "screen", result: "rg" }, filter);
    node("feBlend", { in: "rg", in2: "b", mode: "screen" }, filter);
    glass.style.setProperty("--lens", `url(#${known})`);
  };

  if (canBend) {
    /* plain glass while the bar changes size, bent again once it has settled */
    let settled = 0;
    const sizes = new ResizeObserver((entries) => {
      entries.forEach((e) => {
        if (e.target.dataset.size === `${e.target.offsetWidth}x${e.target.offsetHeight}`) return;
        e.target.style.removeProperty("--lens");
        e.target.dataset.size = "";
      });
      const all = entries.map((e) => e.target);
      window.clearTimeout(settled);
      settled = window.setTimeout(() => all.forEach(bend), 200);
    });
    document.querySelectorAll("[data-lens]").forEach((glass) => sizes.observe(glass));
  }

  /* ---- stepping aside ---- */
  const here = bar?.querySelector("[data-here]");
  let marks = [];
  let small = false;
  let full = 0; // the links side by side
  let lastY = window.scrollY;
  let up = 0;
  let said = null;

  const survey = () => {
    marks = Array.from(document.querySelectorAll(".shelf__head h2, .page .panel h2, .year:not([hidden]) h2"))
      .map((h) => {
        const box = h.closest(".year")?.querySelector(".card") || h.closest("[data-rack], .panel") || h;
        const r = box.getBoundingClientRect();
        return { text: h.textContent.trim(), top: r.top + window.scrollY, left: r.left, wide: r.width };
      })
      .filter((m) => m.wide && (m.left < window.innerWidth * 0.4 || /^\d{4}$/.test(m.text)));
    if (!nav || small || nav.getAnimations().length) return;
    nav.style.width = "auto";
    full = nav.getBoundingClientRect().width;
    nav.style.width = `${full}px`;
  };

  const say = (text, down) => {
    if (text === said) return;
    const old = here.querySelector("span:last-of-type");
    said = text;
    const next = document.createElement("span");
    next.textContent = text;
    here.append(next);
    if (small) here.style.width = `${next.offsetWidth}px`;
    if (!old) return;
    const way = down ? 1 : -1;
    const roll = { duration: 380, easing: "cubic-bezier(0.32, 0.72, 0, 1)" };
    next.animate([{ transform: `translateY(${way * 100}%)`, opacity: 0 }, { transform: "none", opacity: 1 }], roll);
    old.animate([{ transform: "none", opacity: 1 }, { transform: `translateY(${way * -100}%)`, opacity: 0 }], { ...roll, fill: "forwards" })
      .finished.then(() => old.remove(), () => old.remove());
  };

  const fold = (to) => {
    if (small === to || !here || !nav) return;
    small = to;
    bar.classList.toggle("is-small", to);
    document.documentElement.classList.toggle("is-folded", to);
    nav.style.width = to ? "0px" : `${full}px`;
    here.style.width = to ? `${here.querySelector("span:last-of-type")?.offsetWidth || 0}px` : "0px";
  };

  const inUse = () => bar.matches(":hover, :focus-within") || bar.querySelector('[aria-expanded="true"]');
  const onScroll = () => {
    const y = window.scrollY;
    const step = y - lastY;
    if (Math.abs(step) < 3) return;
    lastY = y;
    up = step < 0 ? up - step : 0;
    let current = null;
    marks.forEach((m) => {
      if (m.top < y + window.innerHeight * 0.42) current = m.text;
    });
    if (current) say(current, step > 0);
    if (y < 160 || up > 30) fold(false);
    else if (step > 0 && current && !inUse()) fold(true);
  };
  if (bar && here) {
    window.addEventListener("scroll", onScroll, { passive: true });
    bar.addEventListener("pointerenter", () => fold(false));
    bar.addEventListener("focusin", () => fold(false));
    new ResizeObserver(survey).observe(document.body);
  }

  /* ---- news list ---- */
  const bindScroller = (list) => {
    const mark = () => {
      const across = list.scrollWidth > list.clientWidth + 4; // on phones the news lie side by side
      const [at, size, view] = across ? [list.scrollLeft, list.scrollWidth, list.clientWidth] : [list.scrollTop, list.scrollHeight, list.clientHeight];
      list.classList.toggle("is-moved", at > 4);
      list.classList.toggle("at-end", size - view - at < 4);
    };
    list.addEventListener("scroll", mark, { passive: true });
    new ResizeObserver(mark).observe(list);
    mark();
  };

  const mount = () => {
    document.querySelectorAll("[data-scroller]").forEach(bindScroller);
    bindNav();
    fold(false);
    here?.querySelectorAll("span").forEach((s) => s.remove());
    said = null;
    lastY = 0;
    survey();
  };
  window.addEventListener("resize", settle);
  document.fonts.ready.then(() => {
    settle();
    survey();
  });
  document.addEventListener("site:content", mount);
  mount();
})();
