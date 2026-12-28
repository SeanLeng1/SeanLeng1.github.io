/* motion.js: how things move.

   scroll    Nothing holds the page back: it always scrolls as far as it is pushed
             (beat.js). The first screen parts to the sides. What comes in from below
             unfolds once, on its own time, frame first and content after.
   rack      the selected papers, three at a time. The wheel turns them when the hand
             is on them, and the page everywhere else.
   sift()    choosing a year. It never blocks: choose again and it turns around.
   travel()  from page to page. A paper that is on both flies to its new place.
   depth     the portrait, the globe and the picture shift against each other. */
(() => {
  const root = document.documentElement;
  const still = window.matchMedia("(prefers-reduced-motion: reduce)");
  const mouse = window.matchMedia("(hover: hover) and (pointer: fine)");
  const MOVE = "cubic-bezier(0.32, 0.72, 0, 1)";
  const OUT = "cubic-bezier(0.22, 1, 0.36, 1)";
  const clamp = (v, a, b) => Math.min(Math.max(v, a), b);

  const onScreen = (el) => {
    if (el.closest(".is-away")) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.bottom > 74 && r.top < window.innerHeight - 8 && r.right > 20 && r.left < window.innerWidth - 20;
  };

  /* ------------------------------------------------------------------ scroll
     Things tied to the place in the page, one to one. Under a finger the browser moves
     the page on its own, so it gets the whole movement in advance and plays it without
     asking. With a mouse, beat.js moves the page, and they are set in the same breath. */
  const ahead = typeof window.ScrollTimeline === "function" && !mouse.matches;
  let ties = [];

  const tie = (el, from, to, look) => {
    if (!el) return;
    const one = { el, from, to, look, t: -1 };
    if (ahead) {
      const all = Math.max(1, root.scrollHeight - window.innerHeight);
      const frames = [{ offset: 0, ...look(0) }];
      for (let i = 0; i <= 12; i += 1) {
        const offset = (from + ((to - from) * i) / 12) / all;
        if (offset > 0 && offset < 1) frames.push({ offset, ...look(i / 12) });
      }
      frames.push({ offset: 1, ...look(clamp((all - from) / (to - from), 0, 1)) });
      one.run = el.animate(frames, { fill: "both", timeline: new window.ScrollTimeline({ source: root }) });
    }
    ties.push(one);
  };

  const settle = () => {
    if (ahead) return;
    const y = window.scrollY;
    ties.forEach((one) => {
      const t = clamp((y - one.from) / (one.to - one.from), 0, 1);
      if (t === one.t) return;
      one.t = t;
      Object.assign(one.el.style, one.look(t));
    });
  };
  window.SiteBeat.add(1, () => settle());

  /* the first screen opens like two doors; on a phone it steps back instead */
  const doors = () => {
    const [left, right] = [document.querySelector(".intro"), document.querySelector(".news-panel")];
    if (!left) return;
    const ease = (t) => t * t * (3 - 2 * t);
    if (window.innerWidth >= 900) {
      [left, right].forEach((door, i) => {
        const way = i ? 1 : -1;
        tie(door, 40, 40 + window.innerHeight * 0.66, (t) => {
          const u = ease(t);
          return { translate: `${(way * 62 * u).toFixed(3)}% ${(56 * u).toFixed(2)}px`, rotate: `y ${(way * -32 * u).toFixed(3)}deg`, scale: `${(1 - 0.08 * u).toFixed(5)}`, opacity: (1 - 0.9 * u).toFixed(4) };
        });
      });
    } else {
      tie(left, 40, 40 + left.offsetHeight, (t) => {
        const u = ease(t);
        return { translate: `0px ${(46 * u).toFixed(2)}px`, scale: `${(1 - 0.07 * u).toFixed(5)}`, opacity: (1 - 0.65 * u).toFixed(4) };
      });
    }
  };

  const rebuild = () => {
    ties.forEach((one) => {
      one.run?.cancel();
      if (!ahead) ["translate", "rotate", "scale", "opacity", "transform"].forEach((name) => one.el.style.removeProperty(name));
    });
    ties = [];
    survey();
    if (still.matches) return;
    const all = Math.max(1, root.scrollHeight - window.innerHeight);
    const down = parseFloat(getComputedStyle(root).getPropertyValue("--travel")) || 0;
    tie(document.querySelector("[data-scene]"), 0, all, (t) => ({ translate: `0px ${(down * t).toFixed(2)}px` }));
    tie(document.querySelector("[data-read]"), 0, all, (t) => ({ transform: `scaleX(${t.toFixed(4)})` }));
    doors();
    settle();
    window.SiteBeat.wake();
  };

  /* ---- what comes in from below: once, in its own time ---- */
  const arrivals = new WeakSet();
  const spring = "cubic-bezier(0.2, 1.08, 0.36, 1)"; // hardly past the mark: these are large
  const arrive = (el, wait) => {
    if (arrivals.has(el)) return;
    arrivals.add(el);
    el.classList.remove("is-waiting");
    window.SiteGlass?.stir(el.matches("[data-glass]") ? el : el.querySelector("[data-glass]"));
    if (still.matches) return;
    if (el.matches(".rack")) {
      /* the covers are dealt out from one pile */
      const seen = covers.map(([li, left, width]) => [li, left + width / 2]).filter(([li]) => onScreen(li));
      const middle = tight ? wide / 2 : seen.reduce((sum, [, x]) => sum + x, 0) / Math.max(seen.length, 1);
      seen.forEach(([li, x], i) => {
        const off = (x - middle) / Math.max(wide, 1);
        window.SiteGlass?.stir(li.firstElementChild);
        li.animate(
          [
            { opacity: 0, translate: `${(middle - x) * 0.86}px 70px`, rotate: `${off * -14}deg`, scale: 0.9 },
            { opacity: 1, offset: 0.25 },
            { opacity: 1, translate: "0 0", rotate: "0deg", scale: 1 }
          ],
          { duration: 860, delay: wait + Math.abs(off) * 90, easing: spring, fill: "backwards" }
        );
      });
      return;
    }
    el.animate(
      [
        { opacity: 0, transform: "perspective(1200px) translateY(64px) rotateX(-16deg) scaleY(0.94)" },
        { opacity: 1, offset: 0.3 },
        { opacity: 1, transform: "none" }
      ],
      { duration: 720, delay: wait, easing: spring, fill: "backwards" }
    );
    /* the frame first, its rows a beat behind, the thread running down between them */
    el.querySelectorAll(".cv > li").forEach((li, i) => {
      const later = wait + 170 + Math.min(i, 7) * 70;
      li.animate([{ opacity: 0, transform: "translateX(22px)" }, { opacity: 1, transform: "none" }], { duration: 480, delay: later, easing: OUT, fill: "backwards" });
      const logo = li.querySelector(".cv__logo");
      if (logo?.offsetParent) logo.animate([{ scale: 0.4 }, { scale: 1.1, offset: 0.6 }, { scale: 1 }], { duration: 520, delay: later, easing: "ease-out", fill: "backwards" });
      if (li.matches(".cv--line > :not(:last-child)")) li.animate([{ transform: "scaleY(0)" }, { transform: "scaleY(1)" }], { pseudoElement: "::before", duration: 420, delay: later + 140, easing: OUT, fill: "backwards" });
    });
  };

  const eye = new IntersectionObserver(
    (entries) => {
      const come = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top || a.boundingClientRect.left - b.boundingClientRect.left);
      come.forEach((e, i) => {
        eye.unobserve(e.target);
        arrive(e.target, Math.min(i, 5) * 75);
      });
    },
    { rootMargin: "0px 0px -7% 0px" }
  );

  /* Only what is well below the first screen waits; the rest is simply there. */
  const expect = () => {
    if (still.matches) return;
    document.querySelectorAll(".page > .panel, .column > .panel, .shelf__head, .rack, .archive .card").forEach((el) => {
      if (arrivals.has(el)) return;
      if (el.getBoundingClientRect().top + window.scrollY < window.innerHeight * 0.92) {
        arrivals.add(el);
        return;
      }
      el.classList.add("is-waiting");
      eye.observe(el);
    });
  };

  /* -------------------------------------------------------------------- rack
     Three covers stand in the column, however far one has browsed. The wheel turns them
     while the hand is on them; they and the page never move together. The next one comes
     out from behind the last, and what leaves goes back behind its neighbour, like the
     sleeves in the player. */
  let covers = []; // [list item, its place, its width]
  let rack = null;
  let tight = false; // on a phone the browser does it, see motion.css
  let wide = 0; // of the column
  let gap = 0;
  let long = 0; // how far they can go
  let goal = 0;
  let pos = 0;
  let shown = 0;
  let speed = 0;
  let lean = 0; // they lean into the movement
  let firm = 11;
  let peep = 0; // the next ones look out from behind the last while a hand is there
  let over = false;
  let hand = null; // a mouse that holds them
  let moved = 0;
  let rest = 0;

  function survey() {
    rack = document.querySelector("[data-rack] .bibliography");
    if (!rack) return;
    tight = window.innerWidth <= 620;
    const style = getComputedStyle(rack);
    wide = rack.clientWidth - 2 * parseFloat(style.paddingLeft);
    gap = parseFloat(style.columnGap) || 0;
    long = Math.max(0, rack.scrollWidth - rack.clientWidth);
    const first = rack.children[0]?.offsetLeft || 0;
    covers = Array.from(rack.children, (li) => [li, li.offsetLeft - first, li.offsetWidth]);
    look();
  }

  function look() {
    if (!rack) return;
    const x = rack.scrollLeft;
    if (tight) return;
    /* the list item moves, not the card in it: a card that changes makes the browser look
       at everything inside it again */
    covers.forEach(([li, left, width]) => {
      const step = width + gap;
      const far = Math.max((left - x + width - wide) / step, 0) - Math.max((x - left) / step, 0); // 0 in the column, 1 the next at the right, -1 the last that went at the left
      const u = clamp(far, -1, 1);
      const t = Math.abs(u);
      const out = peep * t * clamp(2 - Math.abs(far), 0, 1);
      const said = `${u.toFixed(4)} ${lean.toFixed(2)} ${out.toFixed(3)}`;
      if (li.said === said) return;
      li.said = said;
      const [behind, turn, small] = [-u * step * 0.62, -24 * u, 1 - 0.16 * t];
      const by = behind + (-u * (step - 40) - behind) * out;
      li.style.transform = t || lean ? `perspective(1200px) translateX(${by.toFixed(2)}px) rotateY(${(turn * (1 - 0.8 * out) + lean).toFixed(2)}deg) scale(${(small + (0.95 - small) * out).toFixed(4)})` : "";
      const seen = clamp((1 - t) * 1.7, 0, 1);
      li.style.opacity = (seen + (1 - seen) * out * 0.9).toFixed(3);
      li.style.zIndex = t ? 1 : 2;
      li.style.pointerEvents = t > 0.5 ? "none" : "";
      li.classList.toggle("is-away", t > 0.9);
    });
  }

  const nearest = (x) => Math.min(long, covers.reduce((a, [, left]) => (Math.abs(left - x) < Math.abs(a - x) ? left : a), 0));
  /* wherever they are left, three stand whole */
  const comeToRest = () => {
    window.clearTimeout(rest);
    rest = window.setTimeout(() => {
      if (!rack || hand || tight || !mouse.matches) return;
      goal = nearest(goal);
      firm = 10;
      window.SiteBeat.wake();
    }, 150);
  };

  window.SiteBeat.add(2, (now, dt) => {
    if (!rack) return false;
    const before = shown;
    if (tight) {
      shown = rack.scrollLeft;
      if (shown !== before) look();
      return false;
    }
    if (Math.abs(rack.scrollLeft - shown) > 1.5) {
      goal = pos = rack.scrollLeft; // a touchpad, a finger, the tab key
      speed = 0;
      comeToRest();
    } else if (goal !== pos) {
      /* a damped spring, as for the page: notch upon notch becomes one movement */
      const off = pos - goal;
      const pull = (speed + firm * off) * dt;
      const fade = Math.exp(-firm * dt);
      speed = (speed - firm * pull) * fade;
      pos = goal + (off + pull) * fade;
      if (Math.abs(goal - pos) < 0.4 && Math.abs(speed) < 30) [pos, speed] = [goal, 0];
      rack.scrollLeft = pos;
    }
    shown = rack.scrollLeft;
    const push = still.matches ? 0 : clamp((before - shown) / dt / 260, -7, 7);
    lean += (push - lean) * (1 - Math.exp(-dt * 10));
    if (Math.abs(lean) < 0.03 && !push) lean = 0;
    const open = over || !mouse.matches ? 1 : 0;
    const was = peep;
    peep += (open - peep) * (1 - Math.exp(-dt * 9));
    if (Math.abs(open - peep) < 0.004) peep = open;
    if (shown !== before || lean || peep !== was) look();
    return goal !== pos || lean !== 0 || peep !== open;
  });

  /* The browser would aim at where a hidden cover stands, not at its place in the row. */
  const bring = (el) => {
    const cover = covers.find(([li]) => li.contains(el));
    if (!cover || tight) return;
    const [, left, width] = cover;
    goal = pos = clamp(shown, left + width - wide, left);
    speed = 0;
    rack.scrollLeft = pos;
    shown = rack.scrollLeft;
    look();
  };

  /* The hand is on them once it has moved there itself. A page that scrolls on brings them
     under a hand that rests: that wheel is still meant for the page. */
  let way = 0;
  let spot = [0, 0];
  let turned = -1e4;
  let ended = 0;
  let pageAt = window.scrollY;
  const hold = (on) => {
    if (!on) way = 0;
    if (on === over) return;
    over = on;
    window.SiteBeat.wake();
  };
  const within = (x) => {
    const left = rack.getBoundingClientRect().left + (rack.clientWidth - wide) / 2;
    return x > left - gap && x < left + wide + gap;
  };
  window.addEventListener(
    "scroll",
    () => {
      const by = Math.abs(window.scrollY - pageAt);
      pageAt = window.scrollY;
      if (by < 2 || hand) return; // the last bit of its way does not count
      hold(false);
    },
    { passive: true }
  );
  window.addEventListener(
    "wheel",
    (event) => {
      if (!over || tight || event.ctrlKey || event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      if (!rack?.isConnected || !rack.contains(event.target) || document.querySelector("dialog[open]")) return;
      const now = performance.now();
      const gone = now - turned; // since the wheel last turned
      const by = event.deltaY * (event.deltaMode ? 34 : 1);
      const end = by > 0 ? goal >= long - 1 : goal <= 1;
      if (!end) ended = 0;
      else if (gone > 180 || (ended && now - ended > 700)) return; // through: from here on it is the page's
      else if (!ended) ended = now;
      turned = now;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (end) return;
      const notch = event.deltaMode || (Math.abs(event.deltaY) >= 40 && Math.abs(event.wheelDeltaY || 0) % 120 === 0);
      const step = covers[0][2] + gap;
      goal = clamp(notch ? nearest(goal + Math.sign(by) * step) : goal + by * 1.4, 0, long);
      firm = notch ? 10 : 22;
      if (!notch) comeToRest();
      window.SiteBeat.wake();
    },
    { passive: false, capture: true }
  );

  const bindRack = () => {
    survey();
    if (!rack) return;
    goal = pos = shown = rack.scrollLeft;
    if (rack.dataset.bound) return;
    rack.dataset.bound = "true";
    const list = rack;
    new ResizeObserver(survey).observe(list);

    list.addEventListener("pointerleave", () => hold(false));

    /* a mouse can take hold of them; let go, they run on and come to rest at a cover */
    list.addEventListener("pointerdown", (event) => {
      if (event.pointerType !== "mouse" || event.button) return;
      window.clearTimeout(rest);
      hand = { x: event.clientX, left: list.scrollLeft, t: performance.now(), v: 0, last: event.clientX };
      moved = 0;
    });
    list.addEventListener(
      "click",
      (event) => {
        if (moved < 6) return;
        event.preventDefault(); // that was a drag, not a choice
        event.stopPropagation();
        moved = 0;
      },
      true
    );
    list.addEventListener("focusin", (event) => hand || bring(event.target));
    list.addEventListener("dragstart", (event) => event.preventDefault());
  };
  window.addEventListener("pointermove", (event) => {
    if (!rack) return;
    if (!hand && event.pointerType === "mouse") {
      const on = rack.contains(event.target) && within(event.clientX);
      way = on ? way + Math.abs(event.clientX - spot[0]) + Math.abs(event.clientY - spot[1]) : 0;
      spot = [event.clientX, event.clientY];
      hold(on && (over || way > 5));
    }
    if (!hand) return;
    const dx = event.clientX - hand.x;
    if (!moved && Math.abs(dx) < 6) return;
    if (!moved) rack.classList.add("is-held");
    moved = Math.max(moved, Math.abs(dx));
    const now = performance.now();
    hand.v = 0.7 * hand.v + 0.3 * ((event.clientX - hand.last) / Math.max(now - hand.t, 1));
    hand.last = event.clientX;
    hand.t = now;
    goal = clamp(hand.left - dx, 0, long);
    firm = 26;
    window.SiteBeat.wake();
  });
  const letGo = () => {
    if (!hand || !rack) return;
    const { v } = hand;
    hand = null;
    if (!moved) return;
    const list = rack;
    goal = nearest(goal - v * 260);
    firm = 8.5;
    window.SiteBeat.wake();
    window.setTimeout(() => list.classList.remove("is-held"), 420);
  };
  window.addEventListener("pointerup", letGo);
  window.addEventListener("pointercancel", letGo);

  /* -------------------------------------------------------------------- years */
  let flights = [];
  const fly = (el, frames, options) => {
    const run = el.animate(frames, { fill: "backwards", easing: OUT, ...options });
    flights.push(run);
    return run;
  };

  /* a picture of a card that is about to go, so that it can be seen going */
  const ghost = (card, r) => {
    const copy = card.cloneNode(true);
    const from = card.querySelector(".pane");
    const to = copy.querySelector(".pane");
    if (from?.width > 1) {
      to.width = from.width;
      to.height = from.height;
      to.getContext("2d").drawImage(from, 0, 0);
    }
    copy.removeAttribute("data-glass");
    copy.setAttribute("aria-hidden", "true");
    copy.inert = true;
    Object.assign(copy.style, { position: "fixed", zIndex: 5, left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, pointerEvents: "none" });
    document.body.append(copy);
    copy.animate([{ opacity: 1 }, { opacity: 0, transform: "translateY(36px) scale(0.92)" }], { duration: 230, easing: "ease-in", fill: "forwards" }).finished.then(
      () => copy.remove(),
      () => copy.remove()
    );
  };

  const sift = (change) => {
    if (still.matches) {
      change();
      return;
    }
    const cards = Array.from(document.querySelectorAll("[data-archive] .card"));
    const was = new Map(cards.filter(onScreen).map((c) => [c, c.getBoundingClientRect()]));
    flights.forEach((run) => run.cancel());
    flights = [];
    change();
    if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: "instant" });
    cards.forEach((c) => {
      arrivals.add(c);
      c.classList.remove("is-waiting");
    });
    window.SiteGlass?.now();
    let i = 0;
    cards.forEach((card) => {
      const old = was.get(card);
      if (!card.offsetParent) {
        if (old) ghost(card, old);
        return;
      }
      if (!onScreen(card)) return;
      const r = card.getBoundingClientRect();
      const wait = Math.min(i, 7) * 34;
      i += 1;
      window.SiteGlass?.stir(card);
      if (old) {
        /* it grows or shrinks on its way; a small arc, so that rows do not run through each other */
        const from = `translate(${old.left - r.left}px, ${old.top - r.top}px) scale(${old.width / r.width}, ${old.height / r.height})`;
        fly(card, [{ transformOrigin: "0 0", transform: from }, { transformOrigin: "0 0", transform: "none" }], { duration: 620, delay: wait * 0.5, easing: MOVE });
      } else {
        fly(card, [{ opacity: 0, transform: "perspective(1200px) translateY(90px) rotateX(-20deg) scale(0.94)" }, { opacity: 1, offset: 0.4 }, { opacity: 1, transform: "none" }], { duration: 600, delay: 60 + wait, easing: spring });
      }
    });
  };

  /* ------------------------------------------------------- from page to page */
  const rules = document.head.appendChild(document.createElement("style"));
  let running = null;

  /* everything that takes part, with the name it goes by on both sides */
  const cast = () => {
    const list = [];
    const add = (selector, name) =>
      document.querySelectorAll(selector).forEach((el) => onScreen(el) && list.push([el, typeof name === "string" ? name : name(el)]));
    add("main .intro", "hero-left");
    add("main .news-panel", "hero-right");
    add("main :is(.shelf__head h2, .list-head h1)", "page-title");
    add("main :is(.shelf__head .btn--glass, .years)", "page-switch");
    add("main .card[data-key]", (el) => `paper-${el.dataset.key.replace(/[^\w-]/g, "")}`);
    return list;
  };

  /* each actor's part, written out for this one run */
  const script = (before, after) => {
    const was = new Set(before.map(([, name]) => name));
    const is = new Set(after.map(([, name]) => name));
    const lines = [];
    let come = 0;
    new Set([...was, ...is]).forEach((name) => {
      const door = /^hero-/.test(name) && name.slice(5);
      if (was.has(name) && is.has(name)) return;
      if (is.has(name)) lines.push(`::view-transition-new(${name}){animation:${door ? `0.6s var(--out) 0.06s both from-${door}` : `0.56s var(--out) ${130 + come++ * 50}ms both stand-up`}}`);
      else lines.push(`::view-transition-old(${name}){animation:${door ? `0.32s var(--fade) both to-${door}` : "0.18s var(--fade) both fold-away"}}`);
    });
    return lines.join("\n");
  };

  /* the picture stands a little further left on each next page */
  const pan = () => {
    const links = Array.from(document.querySelectorAll("[data-nav-menu] a"));
    const at = Math.max(0, links.findIndex((a) => a.hasAttribute("aria-current")));
    root.style.setProperty("--pan", `${Math.max(at * -140, -160)}px`); // PAN in glass.js
  };

  const travel = (change) => {
    const go = () => {
      flights = [];
      change();
      pan();
      rebuild();
      bindRack();
      expect();
    };
    if (!document.startViewTransition || still.matches) {
      go();
      return Promise.resolve();
    }
    running?.skipTransition();
    const name = (list, on) => list.forEach(([el, n]) => (el.style.viewTransitionName = on ? n : ""));
    const before = cast();
    let after = [];
    name(before, true);
    root.dataset.go = "travel";
    root.dataset.been = ""; // see motion.css: from now on nothing makes an entrance
    const run = document.startViewTransition(() => {
      name(before, false);
      go();
      window.SiteGlass?.now();
      after = cast();
      name(after, true);
      rules.textContent = script(before, after);
    });
    running = run;
    run.finished.finally(() => {
      name(after, false);
      if (running !== run) return;
      running = null;
      rules.textContent = "";
      delete root.dataset.go;
    });
    return run.updateCallbackDone;
  };

  /* While things fly, the browser shows pictures of them that cannot be pressed. A
     press ends the flight, and the click goes to what stands there. */
  let pressed = false;
  window.addEventListener(
    "pointerdown",
    () => {
      pressed = Boolean(running);
      running?.skipTransition();
    },
    true
  );
  window.addEventListener(
    "click",
    (event) => {
      if (!pressed || !event.isTrusted) return;
      pressed = false;
      const under = document.elementFromPoint(event.clientX, event.clientY)?.closest("a, button");
      if (!under || under.contains(event.target)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      under.click();
    },
    true
  );

  window.SiteMotion = { travel, sift, rebuild, bring };
  pan();
  rebuild();
  bindRack();
  expect();

  /* --------------------------------------------------------------- rehearsal
     The first time a browser draws a new kind of motion it prepares the graphics card
     for it, and the picture stands still for a fifth of a second: just when something
     should begin to move. So once the page has loaded and nobody is doing anything,
     each kind is played once, too small and too faint to be seen. */
  const rehearse = async () => {
    try {
      if (still.matches || window.sessionStorage.getItem("rehearsed")) return;
      window.sessionStorage.setItem("rehearsed", "1");
    } catch (error) {
      /* storage blocked: rehearse anyway */
    }
    let touched = 0;
    const touch = () => (touched = performance.now());
    ["pointerdown", "wheel", "keydown", "touchstart"].forEach((name) => window.addEventListener(name, touch, { passive: true, capture: true }));
    const pause = (ms) => new Promise((done) => window.setTimeout(done, ms));
    const drawn = () => new Promise((done) => window.requestAnimationFrame(() => window.requestAnimationFrame(done)));
    const quiet = async () => {
      while (document.hidden || running || performance.now() - touched < 500 || document.querySelector("dialog[open]")) await pause(120);
    };
    /* shows something hidden for two frames, all but invisible */
    const glimpse = async (el, on) => {
      if (!el) return;
      const was = el.getAttribute("style");
      Object.assign(el.style, { opacity: 0.004, visibility: "visible", transform: "none", transition: "none", pointerEvents: "none" });
      on?.(el);
      await drawn();
      el.style.transform = "scale(0.98, 0.9)";
      await drawn();
      if (was === null) el.removeAttribute("style");
      else el.setAttribute("style", was);
    };

    const near = Array.from(document.querySelectorAll(".card, .panel")).filter(onScreen).slice(0, 3);
    const stage = document.createElement("div");
    stage.setAttribute("aria-hidden", "true");
    stage.inert = true;
    Object.assign(stage.style, { position: "fixed", inset: "0 auto auto 0", width: "340px", zIndex: 1, opacity: 0.004, pointerEvents: "none" });

    const parts = [
      async () => {
        document.body.append(stage);
        near.forEach((el) => {
          const copy = el.cloneNode(true);
          ["data-glass", "data-paper", "data-key"].forEach((name) => copy.removeAttribute(name));
          copy.classList.remove("is-waiting");
          copy.style.cssText = "position:absolute;inset:0 auto auto 0;width:320px";
          stage.append(copy);
        });
        await drawn();
      },
      () => Promise.all(Array.from(stage.children, (el) => el.animate([{ transform: "scale(0.8, 0.86)" }, { transform: "none" }], 70).finished)),
      () => Promise.all(Array.from(stage.children, (el) => el.animate([{ opacity: 0.2, transform: "perspective(1200px) translateY(40px) rotateX(-20deg) scale(0.94)" }, { opacity: 1, transform: "none" }], 90).finished)),
      () => Promise.all(Array.from(stage.children, (el) => el.animate([{ opacity: 0.3, transform: "perspective(1400px) rotateY(24deg) scale(0.9)" }, { opacity: 1, transform: "none" }], 90).finished)),
      () => Promise.resolve(stage.remove()),
      async () => {
        /* laid out with a paper in it, not opened: opening would take the focus and move the page */
        const d = document.querySelector("[data-paper-window]");
        const body = d?.querySelector("[data-paper-body]");
        const paper = document.querySelector("[data-paper] template");
        if (!body || !paper) return;
        body.replaceChildren(paper.content.cloneNode(true));
        const sleeve = body.querySelector(".paper__sleeve");
        await Promise.race([Promise.all(Array.from(body.querySelectorAll("img"), (img) => img.decode().catch(() => {}))), pause(1500)]);
        for (const at of ["peek", "out"]) {
          if (d.open) return;
          sleeve.dataset.at = at;
          await glimpse(d, () => {
            Object.assign(d.style, { display: "block", position: "fixed", inset: 0 });
            window.SiteGlass?.now(d);
          });
        }
        if (!d.open) body.replaceChildren();
      },
      async () => {
        if (!document.startViewTransition) return;
        const run = document.startViewTransition(() => {});
        running = run; // so that a press in this moment is not lost, see below
        await run.ready.catch(() => {});
        await drawn();
        run.skipTransition();
        await run.finished.catch(() => {});
        if (running === run) running = null;
      },
      async () => {
        for (let tries = 0; tries < 4; tries += 1) {
          if (!window.SiteMusic || (await window.SiteMusic.warm())) return;
          await pause(1500);
          await quiet();
        }
      }
    ];
    for (const part of parts) {
      await quiet();
      await part().catch(() => {});
      await pause(60);
    }
    stage.remove();
  };
  const begin = () => window.setTimeout(() => (window.requestIdleCallback || window.setTimeout)(rehearse), 500);
  if (document.readyState === "complete") begin();
  else window.addEventListener("load", begin);

  /* ------------------------------------------------------------------- depth */
  if (!mouse.matches || still.matches) return;
  const layers = [
    [".backdrop", -11, -8],
    [".intro__who img", 4, 3],
    [".intro .globe", 9, 7]
  ];
  let deep = [];
  const gather = () => (deep = layers.map(([s, x, y]) => [document.querySelector(s), x, y]).filter(([el]) => el));
  let near = [0, 0]; // the hand over the window, -1 to 1
  let at = [0, 0];
  let beat = 0;
  let then = 0;
  const shift = (now) => {
    beat = 0;
    const ease = 1 - Math.exp(-Math.min((now - then) / 1000, 0.05) * 9);
    then = now;
    at = at.map((v, i) => v + (near[i] - v) * ease);
    deep.forEach(([el, x, y]) => (el.style.translate = `${(at[0] * x).toFixed(2)}px ${(at[1] * y).toFixed(2)}px`));
    if (Math.abs(at[0] - near[0]) + Math.abs(at[1] - near[1]) > 0.004) beat = window.requestAnimationFrame(shift);
  };
  gather();
  document.addEventListener("site:content", gather);
  window.addEventListener(
    "pointermove",
    (event) => {
      if (event.pointerType !== "mouse" || running || document.querySelector("dialog[open]")) return;
      near = [(event.clientX / window.innerWidth) * 2 - 1, (event.clientY / window.innerHeight) * 2 - 1];
      if (beat) return;
      then = performance.now();
      beat = window.requestAnimationFrame(shift);
    },
    { passive: true }
  );
})();
