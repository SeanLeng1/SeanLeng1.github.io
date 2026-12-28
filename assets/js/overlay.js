/* overlay.js: where floating things go.

   First the room is marked out: the window less 16px at every edge, less the bar at its
   head or foot and the player, where they stand above or below. Then place() puts a panel
   next to its trigger: turned to the other side if there is no room, moved along the edge,
   and as a last resort capped, so that it scrolls inside. It closes when its trigger goes
   under a bar.

   The paper window and the copy buttons live here too. */
(() => {
  const EDGE = 16;
  const root = document.documentElement;
  const GAP = 10;
  const header = document.querySelector("[data-header]");
  const player = document.querySelector("[data-music] .slip");
  /* the bars that are there now */
  const bars = () => {
    const list = [];
    if (header) list.push(header.getBoundingClientRect());
    if (player && root.classList.contains("has-dock")) list.push(player.getBoundingClientRect());
    return list;
  };
  const still = window.matchMedia("(prefers-reduced-motion: reduce)");
  const clamp = (v, a, b) => Math.min(Math.max(v, a), Math.max(a, b));

  /* only what stands above or below the panel takes room from it */
  const safeArea = (from = 0, to = root.clientWidth) => {
    const safe = { left: EDGE, top: EDGE, right: root.clientWidth - EDGE, bottom: window.innerHeight - EDGE };
    bars().forEach((b) => {
      if (b.right < from || b.left > to) return;
      if (b.top + b.height / 2 < window.innerHeight / 2) safe.top = Math.max(safe.top, b.bottom + GAP);
      else safe.bottom = Math.min(safe.bottom, b.top - GAP);
    });
    return safe;
  };

  const place = (panel, anchor, side = "bottom", align = "center") => {
    const a = anchor.getBoundingClientRect();
    panel.style.setProperty("--room", "none");
    const width = panel.offsetWidth;
    const natural = panel.offsetHeight;
    const want = { start: a.left, center: a.left + a.width / 2 - width / 2, end: a.right - width }[align];
    const x = clamp(want, EDGE, root.clientWidth - EDGE - width);
    const safe = safeArea(x, x + width);
    const room = { top: a.top - GAP - safe.top, bottom: safe.bottom - a.bottom - GAP };
    const other = side === "top" ? "bottom" : "top";
    let to = side;
    if (natural > room[side] && (natural <= room[other] || room[other] > room[side])) to = other;
    const height = Math.min(natural, Math.max(room[to], 120));

    const y = to === "top" ? a.top - GAP - height : a.bottom + GAP;
    const origin = clamp(a.left + a.width / 2 - x, 18, width - 18);

    const set = (name, value) => panel.style.setProperty(name, value);
    set("--x", `${Math.round(x)}px`);
    set("--y", `${Math.round(clamp(y, safe.top, safe.bottom - height))}px`);
    set("--room", height < natural ? `${Math.floor(height)}px` : "none");
    set("--origin", `${Math.round(origin)}px ${to === "top" ? "100%" : "0"}`);
    set("--from", to === "top" ? "8px" : "-8px"); // it grows out of its trigger
    panel.dataset.side = to;
    clip(panel);
    return { x: a.left + a.width / 2 - Math.round(x), y: a.top + a.height / 2 - Math.round(clamp(y, safe.top, safe.bottom - height)) };
  };

  const clip = (panel) =>
    panel.classList.toggle("is-clipped", panel.scrollHeight - panel.clientHeight - panel.scrollTop > 6);

  /* ---- things that are open, and what they hang from ---- */
  const open = new Map(); // panel -> { anchor, side, align }

  const placeAll = () => {
    open.forEach((o, panel) => {
      const a = o.anchor.getBoundingClientRect();
      const safe = safeArea();
      if (panel.popover && !header?.contains(o.anchor) && (!o.anchor.isConnected || a.bottom < safe.top || a.top > safe.bottom)) {
        panel.hidePopover();
        return;
      }
      place(panel, o.anchor, o.side, o.align);
    });
  };

  const sizes = new ResizeObserver(placeAll);
  const show = (panel, anchor, side, align) => {
    open.set(panel, { anchor, side, align });
    const middle = place(panel, anchor, side, align);
    sizes.observe(panel);
    return middle;
  };
  const hide = (panel) => {
    if (open.delete(panel)) sizes.unobserve(panel);
  };

  /* ---- native popovers: the browser handles Esc, outside clicks and focus ---- */
  let invoker = null;
  document.addEventListener(
    "click",
    (event) => {
      const button = event.target.closest?.("[popovertarget]");
      if (button) invoker = button;
    },
    true
  );

  document.addEventListener(
    "beforetoggle",
    (event) => {
      const panel = event.target;
      if (!panel.matches?.(".popover")) return;
      if (event.newState === "closed") {
        hide(panel);
        return;
      }
      const anchor = event.source || invoker;
      invoker = null;
      if (!anchor) return;
      const [side, align] = (anchor.dataset.place || "bottom center").split(" ");
      /* laid out by then, not painted yet */
      window.requestAnimationFrame(() => {
        if (!panel.matches(":popover-open")) return;
        /* where the middle of the button lies, seen from the panel */
        panel.dispatchEvent(new CustomEvent("site:placed", { detail: show(panel, anchor, side, align) }));
      });
    },
    true
  );
  document.addEventListener("scroll", (event) => {
    if (event.target.matches?.(".popover")) clip(event.target);
  }, true);

  /* iPhones before iOS 18.3 do not close a popover on a press beside it */
  document.addEventListener("pointerdown", (event) => {
    open.forEach((o_, panel) => {
      if (panel.contains(event.target) || o_.anchor.contains(event.target)) return;
      window.setTimeout(() => open.has(panel) && panel.hidePopover(), 60);
    });
  });

  window.addEventListener("resize", placeAll);
  window.addEventListener("scroll", () => open.size && placeAll(), { passive: true });

  window.SiteOverlay = { refresh: placeAll };

  /* ---------------------------------------------------------------- *
   * Email. The page only ever says "name at domain"; the real address is put
   * together at the moment someone asks for it.
   * ---------------------------------------------------------------- */
  const address = () => {
    const source = document.querySelector("[data-mail-user]")?.dataset;
    return source ? [source.mailUser, source.mailDomain].join(String.fromCharCode(64)) : "";
  };

  document.addEventListener("click", async (event) => {
    if (event.target.closest?.("[data-mail]") && address()) {
      event.preventDefault();
      event.stopImmediatePropagation();
      window.location.href = `mail${"to:"}${address()}`;
      return;
    }
    const button = event.target.closest?.("[data-copy-mail]");
    if (!button) return;
    try {
      await navigator.clipboard.writeText(address());
    } catch (error) {
      return; // it stays readable next to the button
    }
    /* the icon itself says it worked */
    button.classList.add("is-done");
    button.setAttribute("aria-label", "Copied");
    window.clearTimeout(button.timer);
    button.timer = window.setTimeout(() => {
      button.classList.remove("is-done");
      button.setAttribute("aria-label", "Copy email address");
    }, 1600);
  });

  /* ---------------------------------------------------------------- *
   * Paper window: a card opens into it and it closes back into the card
   * ---------------------------------------------------------------- */
  const paper = document.querySelector("[data-paper-window]");
  const body = paper?.querySelector("[data-paper-body]");
  if (!paper || !body) return;
  const steps = paper.querySelector("[data-paper-steps]");
  const count = paper.querySelector("[data-paper-count]");

  let cards = [];
  let index = 0;
  let moving = null;
  let rolled = 0; // when something last scrolled
  document.addEventListener("scroll", () => (rolled = performance.now()), { passive: true, capture: true });

  /* The paper itself loads over the picture of its first page. A computer has a viewer that
     can stand inside a page; phones and tablets have none, there reader.js draws it. */
  const beside = window.matchMedia("(min-width: 821px)"); // the text stands beside the paper, not below
  const mouse = window.matchMedia("(hover: hover)");
  let reading = null;
  const stopReading = () => {
    reading?.close();
    reading = null;
  };
  const readPdf = () => {
    const sleeve = body.querySelector('[data-pdf][data-at="out"]');
    const reader = sleeve?.querySelector(".paper__reader");
    if (!reader || moving || !paper.open || reader.querySelector("iframe, .pdf")) return;
    const { pdf } = sleeve.dataset;
    const elsewhere = () => {
      stopReading();
      reader.insertAdjacentHTML("beforeend", '<a class="btn btn--main paper__elsewhere" target="_blank" rel="noopener">Open the PDF</a>');
      reader.lastElementChild.href = pdf;
    };
    if (pdf.includes("openreview.net")) { // refuses to be shown here
      if (!reader.querySelector(".paper__elsewhere")) elsewhere();
      return;
    }
    if (!(navigator.pdfViewerEnabled && beside.matches && mouse.matches)) {
      reading = window.SiteReader.open(reader, pdf, { ready: () => reader.querySelector(".pdf")?.classList.add("is-ready"), lost: elsewhere });
      return;
    }
    const frame = document.createElement("iframe");
    frame.title = "The paper";
    /* the viewer needs a moment more to draw the page; until then it is a dark field */
    frame.addEventListener("load", () => window.setTimeout(() => frame.classList.add("is-ready"), 350));
    frame.src = `${pdf}#toolbar=0&navpanes=0&view=FitH`;
    reader.append(frame);
  };

  /* where the page is: in its sleeve, half out of it, or out and being read */
  let stand = "peek";
  const seat = (to) => {
    const sleeve = body.querySelector(".paper__sleeve");
    const [page, front] = [sleeve.querySelector(".paper__page"), sleeve.querySelector(".paper__front")];
    const at = !page ? "figure" : !front && to === "peek" ? "out" : to;
    sleeve.dataset.at = at;
    if (page) page.disabled = at !== "peek";
    if (front) {
      front.disabled = at === "in" || at === "figure";
      front.setAttribute("aria-label", at === "out" ? "Back to the figure" : "Read the paper");
    }
    if (at === "out") window.setTimeout(readPdf, 520); // not while it moves
    else if (reading) {
      stopReading();
      sleeve.querySelector(".paper__reader").scrollTo(0, 0);
    }
  };
  body.addEventListener("click", (event) => {
    /* the page or its sleeve: either pulls it out, and the sleeve takes it back */
    if (event.target.closest(".paper__page, .paper__front")) seat((stand = stand === "out" ? "peek" : "out"));
  });
  /* the picture of the page is on its way before the card is pressed */
  const fetched = new Set();
  document.addEventListener("pointerover", (event) => {
    const card = event.target.closest?.("[data-paper]");
    if (!card || fetched.has(card)) return;
    fetched.add(card);
    const src = card.querySelector("template").content.querySelector(".paper__page img")?.getAttribute("src");
    if (src) new Image().src = src;
  });

  const fill = () => {
    stopReading();
    body.replaceChildren(cards[index].querySelector("template").content.cloneNode(true));
    paper.setAttribute("aria-label", body.querySelector("h2").textContent.trim());
    count.textContent = `${index + 1} / ${cards.length}`;
    steps.hidden = cards.length < 2;
    const image = body.querySelector("img[data-large]");
    if (!image) return;
    const large = new Image();
    large.src = image.dataset.large;
    large.decode().then(() => image.isConnected && !moving && (image.src = large.src), () => {});
    image.upgrade = () => large.complete && large.naturalWidth && (image.src = large.src);
  };

  /* The browser morphs whatever carries the same name before and after. */
  const name = (panel, figure, on) => {
    panel.style.viewTransitionName = on ? "paper-window" : "";
    if (figure) figure.style.viewTransitionName = on ? "paper-figure" : "";
  };
  const pageOn = (card) => card.querySelector(".card__page > img:not(.is-figure)");
  const figureOf = (el) => el.querySelector(pageOn(cards[index]) ? ".card__page > img, .paper__page img" : ".card__figure, .card__page > img, .paper__front");

  /* The page is drawn up out of its card, or put back: cut off where the pocket begins,
     so that it seems to come from inside. Then it flies to its place in the window. */
  const spot = () => {
    const r = body.querySelector(".paper__page img")?.getBoundingClientRect();
    /* below this it is out of sight: the edge of the sleeve, or the end of the reader */
    const edge = body.querySelector('[data-at="peek"] .paper__front')?.getBoundingClientRect().top ?? body.querySelector(".paper__reader").getBoundingClientRect().bottom;
    const foot = r && r.bottom - edge;
    return r && { left: r.left, top: r.top, width: r.width, height: r.height, cut: clamp(foot, 0, r.height) };
  };
  const draw = (run, card, back) => {
    const image = pageOn(card);
    if (!image) return;
    if (!back) root.dataset.draw = "";
    const small = image.getBoundingClientRect();
    const hidden = Math.max(0, small.bottom - image.parentElement.getBoundingClientRect().bottom);
    run.ready.then(() => {
      const box = back || spot();
      const inside = { width: `${small.width}px`, height: `${small.height}px`, transform: `translate(${small.left}px, ${small.top}px) rotate(0deg)`, clipPath: `inset(-30px -30px ${hidden}px -30px)` };
      const above = { ...inside, transform: `translate(${small.left}px, ${small.top - hidden}px) rotate(-2.5deg)`, clipPath: "inset(-30px -30px 0px -30px)" };
      const open = { width: `${box.width}px`, height: `${box.height}px`, transform: `translate(${box.left}px, ${box.top}px) rotate(0deg)`, clipPath: `inset(-30px -30px ${box.cut}px -30px)` };
      const move = "cubic-bezier(0.32, 0.72, 0, 1)";
      root.animate(
        back
          ? [{ ...open, easing: move }, { ...above, offset: 0.68, easing: "cubic-bezier(0.4, 0, 0.4, 1)" }, inside]
          : [{ ...inside, easing: "cubic-bezier(0.3, 0, 0.3, 1)" }, { ...above, offset: 0.34, easing: move }, open],
        { duration: back ? 560 : 640, fill: "both", pseudoElement: "::view-transition-group(paper-figure)" }
      );
    }, () => {});
  };

  const morph = (from, to, change) => {
    if (!document.startViewTransition || still.matches) {
      change();
      return null;
    }
    moving?.skipTransition();
    name(from, figureOf(from), true);
    const run = document.startViewTransition(() => {
      name(from, figureOf(from), false);
      change();
      name(to, figureOf(to), true);
    });
    moving = run;
    run.finished.finally(() => {
      name(to, figureOf(to), false);
      if (moving !== run) return;
      moving = null;
      delete root.dataset.draw;
      body.querySelector("img[data-large]")?.upgrade?.();
      readPdf();
    });
    return run;
  };

  const openPaper = (card) => {
    cards = Array.from(card.closest("[data-papers]").querySelectorAll("[data-paper]")).filter((c) => c.offsetParent);
    index = cards.indexOf(card);
    stand = pageOn(card) && beside.matches ? "out" : "peek";
    fill();
    seat(pageOn(card) ? stand : "in"); // a page that comes out of its card is out already
    if (!(navigator.pdfViewerEnabled && beside.matches && mouse.matches)) window.SiteReader.warm();
    /* half way through the flight of the sleeve the page starts to come out of it */
    const page = body.querySelector(".paper__page img");
    const slide = () => paper.open && cards[index] === card && body.querySelector('[data-at="in"]') && seat("peek");
    const comeOut = () => {
      const wait = (ms) => new Promise((done) => window.setTimeout(done, still.matches ? 0 : ms));
      /* Safari sometimes never answers decode(), so it is not waited for without end */
      Promise.all([Promise.race([page?.decode().catch(() => {}), wait(900)]), wait(280)]).then(slide);
    };
    const run = morph(card, paper, () => {
      paper.showModal();
      if (stand === "peek") comeOut(); // only now: how long the browser takes to get here differs a lot
      window.SiteGlass?.now(paper);
      document.dispatchEvent(new CustomEvent("site:window", { detail: true }));
      body.querySelector(".paper__text").focus({ preventScroll: true });
    });
    if (run) draw(run, card);
  };

  let closing = 0;
  const closePaper = () => {
    if (!paper.open || closing) return;
    const card = cards[index];
    /* from a figure card: the page goes back into its sleeve first */
    const back = card.querySelector(".card__figure") && !still.matches && document.startViewTransition ? body.querySelector('.paper__sleeve:is([data-at="peek"], [data-at="out"]) .paper__front') : null;
    if (back) {
      stand = "peek";
      seat("in");
    }
    closing = window.setTimeout(() => {
      closing = 0;
      shut(card);
    }, back ? 190 : 0);
  };

  const shut = (card) => {
    const was = spot();
    const run = morph(paper, card, () => {
      paper.close();
      stopReading();
      document.dispatchEvent(new CustomEvent("site:window", { detail: false }));
      card.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
      window.SiteMotion?.bring(card); // it may have stood behind the others
      card.querySelector("[data-open]")?.focus({ preventScroll: true });
      if (moving && was) draw(moving, card, was);
    });
    return run;
  };

  let stepTimer = 0;
  const step = (way) => {
    if (cards.length < 2) return;
    index = (index + way + cards.length) % cards.length;
    body.style.setProperty("--way", way);
    body.classList.add("is-leaving");
    window.clearTimeout(stepTimer);
    stepTimer = window.setTimeout(
      () => {
        body.classList.replace("is-leaving", "is-entering");
        fill();
        seat(stand === "out" ? "out" : "in");
        void body.offsetWidth;
        body.classList.remove("is-entering");
        seat(stand);
      },
      still.matches ? 0 : 110
    );
  };

  document.addEventListener("click", (event) => {
    const link = event.target.closest?.("[data-open], .card__open");
    /* modified clicks still open the paper itself in a new tab */
    if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    /* a finger that only stops the page, or the covers, chooses nothing */
    if (event.pointerType === "touch" && performance.now() - rolled < 220) return;
    openPaper(link.closest("[data-paper]"));
  });
  paper.addEventListener("click", (event) => {
    if (event.target === paper || event.target.closest("[data-paper-close]")) closePaper();
    const button = event.target.closest("[data-paper-step]");
    if (button) step(Number(button.dataset.paperStep));
  });
  paper.addEventListener("cancel", (event) => {
    event.preventDefault();
    closePaper();
  });
  /* The page behind stays put without hiding its scrollbar, so nothing shifts. */
  const holdStill = (event) => {
    const text = event.target.closest?.(".paper__text, .paper__reader");
    if (!text || text.scrollHeight <= text.clientHeight) event.preventDefault();
  };
  paper.addEventListener("wheel", holdStill, { passive: false });
  paper.addEventListener("touchmove", holdStill, { passive: false });
  paper.addEventListener("keydown", (event) => {
    if (event.key === "ArrowRight") step(1);
    if (event.key === "ArrowLeft") step(-1);
  });
})();
