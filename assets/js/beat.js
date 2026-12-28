/* beat.js: one heartbeat for everything that moves while the page scrolls.

   The wheel of a mouse turns in notches. Here it only says where the page should go,
   and the page follows with a little inertia. Every frame runs in one fixed order: first
   the page moves, then the covers, then the glass, so that nothing is ever a frame behind
   anything else. Fingers, keys and the scroll bar stay the browser's own business. */
(() => {
  const root = document.documentElement;
  const still = window.matchMedia("(prefers-reduced-motion: reduce)");
  const parts = [];
  let raf = 0;
  let last = 0;

  /* ---- the page follows the wheel ---- */
  let aim = null; // where the wheel wants the page to be
  let at = 0; // where it is on its way there
  let put = 0; // what the browser made of it
  let speed = 0;
  let firm = 11;

  /* While the page glides, everything passes under a hand that rests: without a shield
     each card in turn would light up and fade again. */
  const shield = document.createElement("div");
  shield.style.cssText = "position:fixed;inset:0;z-index:37;display:none";
  shield.setAttribute("aria-hidden", "true");
  document.body.append(shield);
  let up = false;
  const cover = (on) => {
    if (on === up) return;
    up = on;
    shield.style.display = on ? "block" : "none";
  };
  /* a click in that moment is meant for what lies behind it */
  let through = false;
  window.addEventListener(
    "pointerdown",
    () => {
      through = up;
      cover(false);
    },
    true
  );
  window.addEventListener(
    "click",
    (event) => {
      if (!through || !event.isTrusted) return;
      through = false;
      const under = document.elementFromPoint(event.clientX, event.clientY)?.closest("a, button");
      if (!under || under.contains(event.target)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      under.click();
    },
    true
  );

  const glide = (dt) => {
    if (aim === null || Math.abs(window.scrollY - put) > 2) {
      aim = null; // at rest, or someone else has moved the page
      cover(false);
      return false;
    }
    /* a damped spring: it takes up speed and gives it back, so that single notches run
       together into one movement */
    const off = at - aim;
    const pull = (speed + firm * off) * dt;
    const fade = Math.exp(-firm * dt);
    speed = (speed - firm * pull) * fade;
    at = aim + (off + pull) * fade;
    if (Math.abs(aim - at) < 0.6 && Math.abs(speed) < 40) at = aim;
    window.scrollTo({ top: at, behavior: "instant" });
    put = window.scrollY;
    cover(Math.abs(speed) > 160 && at !== aim);
    if (at === aim) aim = null;
    return true;
  };

  /* a list under the hand that can still scroll that way, or keeps the wheel to itself */
  const listUnder = (el, down) => {
    for (let e = el; e && e !== document.body && e !== root; e = e.parentElement) {
      if (e.scrollHeight - e.clientHeight < 2) continue;
      const style = getComputedStyle(e);
      if (!/auto|scroll/.test(style.overflowY)) continue;
      if (style.overscrollBehaviorY !== "auto") return true;
      if (down ? e.scrollTop < e.scrollHeight - e.clientHeight - 1 : e.scrollTop > 0) return true;
    }
    return false;
  };

  window.addEventListener(
    "wheel",
    (event) => {
      if (still.matches || event.defaultPrevented || !event.cancelable || event.ctrlKey || event.shiftKey) return;
      if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      if (document.querySelector("dialog[open]")) return;
      /* what has begun as scrolling the page goes on as that, whatever comes under the hand */
      if (aim === null && listUnder(event.target, event.deltaY > 0)) return;
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 34 : event.deltaMode === 2 ? window.innerHeight * 0.9 : 1;
      const notch = unit > 1 || (Math.abs(event.deltaY) >= 40 && Math.abs(event.wheelDeltaY || 0) % 120 === 0);
      if (aim === null) {
        at = put = aim = window.scrollY;
        speed = 0;
      }
      aim = Math.min(Math.max(aim + event.deltaY * unit, 0), root.scrollHeight - window.innerHeight);
      firm = notch ? 11 : 34; // a touchpad brings its own inertia
      wake();
    },
    { passive: false }
  );
  ["pointerdown", "keydown", "touchstart"].forEach((name) => window.addEventListener(name, () => (aim = null), { passive: true, capture: true }));

  /* ---- the frame ---- */
  const tick = (now) => {
    raf = 0;
    const dt = last ? Math.min(Math.max((now - last) / 1000, 0.001), 0.05) : 1 / 60;
    last = now;
    let more = glide(dt);
    parts.forEach((part) => {
      if (part.run(now, dt)) more = true;
    });
    if (more) wake();
    else last = 0;
  };
  function wake() {
    if (!raf) raf = window.requestAnimationFrame(tick);
  }
  document.addEventListener("scroll", wake, { passive: true, capture: true }); // the page, and lists in it

  /* run(now, dt) is called in order; it returns true for as long as it needs more frames */
  window.SiteBeat = {
    wake,
    add(order, run) {
      parts.push({ order, run });
      parts.sort((a, b) => a.order - b.order);
    }
  };
})();
