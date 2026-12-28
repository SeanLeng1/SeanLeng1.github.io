/* music.js: the player, a disc of glass.

   It has three postures: off, rest (a slip of glass with the disc at its end) and open
   (the deck). The disc is one object throughout: it rolls from the Music button to the
   slip and up into the deck, and a new song is a new disc. Its rim is the progress of the
   song and can be turned; its middle says how good the sound is, and what time it is.

   Nothing is loaded before the first press on Music. The playlist arrives in pages as it
   is scrolled or searched, and only the rows in view exist. While a song plays the script
   sleeps: the disc and its rim are turned by the browser itself, for the length of the song.

   Songs come from the worker in globe-worker/ (see _data/music.yml):
   [{ title, author, url, pic, lrc }]. */
(() => {
  const root = document.querySelector("[data-music]");
  if (!root) return;
  const $ = (s) => root.querySelector(s);
  const $$ = (s) => Array.from(root.querySelectorAll(s));
  const page = document.documentElement;
  const config = root.dataset;
  const toggle = document.querySelector("[data-music-toggle]");
  const bar = document.querySelector("[data-header]");
  const [disc, deck, plates, hub, dial, sleeves, chip] = [".disc", ".deck", ".plates", ".hub", ".dial", ".sleeves", ".chip"].map($);
  const still = window.matchMedia("(prefers-reduced-motion: reduce)");
  const small = window.matchMedia("(max-width: 620px)");
  const MOVE = "cubic-bezier(0.32, 0.72, 0, 1)";
  const OUT = "cubic-bezier(0.22, 1, 0.36, 1)";
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const wait = (ms) => new Promise((done) => window.setTimeout(done, ms));
  const css = (name, value) => root.style.setProperty(name, value);
  const idle = (run) => (window.requestIdleCallback ? window.requestIdleCallback(run, { timeout: 1500 }) : window.setTimeout(run, 600));
  const minutes = (s) => {
    const t = Math.max(0, Math.floor(s || 0));
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
  };
  const store = (key, value) => {
    try {
      if (value === undefined) return JSON.parse(window.localStorage.getItem(key) || "null");
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch (error) {
      /* storage blocked: fine without */
    }
    return null;
  };

  /* ---------------------------------------------------------------- songs */
  const songs = [];
  let order = []; // the songs in the order in which they will be played
  let at = 0; // the place in that order
  let whole = false; // every page has arrived
  let loading = null;
  const song = () => songs[order[at]];
  /* NetEase makes covers of any size */
  const cover = (s, size) => (s?.pic ? s.pic.replace(/param=\d+y\d+/, `param=${size}y${size}`) : "");

  const address = (offset, limit) =>
    config.api
      .replace(":server", config.server || "netease")
      .replace(":type", config.type || "playlist")
      .replace(":id", config.id)
      .replace(":auth", "")
      .replace(":r", Math.random().toString())
      .replace(/([?&])limit=\d+/, `$1limit=${limit}`) + `&offset=${offset}`;

  const load = (limit = 60) => {
    if (whole || loading) return loading || Promise.resolve();
    loading = fetch(address(songs.length, limit))
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .then((list) => {
        if (!Array.isArray(list)) throw new Error("not a playlist");
        list.forEach((s) => {
          order.push(songs.length);
          songs.push({ name: s.title || "", artist: s.author || "", url: s.url, pic: s.pic, lrc: s.lrc });
        });
        whole = list.length < limit;
      })
      .finally(() => (loading = null));
    loading.then(arrived, () => {
      if (songs.length) whole = true; // keep what there is
    });
    return loading;
  };
  const arrived = () => {
    if (term) search();
    else drawRows(true);
    if (root.dataset.state === "open") placeSleeves();
  };

  /* ---------------------------------------------------------------- sound */
  const audio = new Audio();
  audio.preload = "none";
  let failures = 0;
  const length = () => (Number.isFinite(audio.duration) ? audio.duration : 0);
  const time = () => audio.currentTime || 0;
  const clock = () => (scrub?.moved ? scrub.t : time()); // what is shown while the rim is turned
  const running = () => !audio.paused && !audio.ended;

  const start = () =>
    audio.play().catch((error) => {
      /* a browser may want a press of its own first: then the button simply stays "play" */
      if (error.name === "NotAllowedError") root.removeAttribute("data-busy");
    });

  const press = () => {
    if (!song()) return;
    if (!audio.src) {
      root.setAttribute("data-busy", "");
      audio.src = song().url;
      start();
    } else if (audio.paused) start();
    else audio.pause();
  };

  const seek = (t) => {
    if (!length()) return;
    audio.currentTime = clamp(t, 0, length() - 0.3);
    line = -2;
    turnRing();
    tick();
    sync();
  };

  const state = () => {
    const on = running();
    root.toggleAttribute("data-playing", on);
    toggle.classList.toggle("is-playing", on);
    $$('[data-act="play"]').forEach((b) => b.setAttribute("aria-label", on ? "Pause" : "Play"));
    if (!on) spinTo(0, 1100);
    turnRing();
    tick();
    sync();
  };
  ["play", "pause", "ended"].forEach((name) => audio.addEventListener(name, state));
  audio.addEventListener("playing", () => {
    failures = 0;
    root.removeAttribute("data-busy");
    spinTo(1, 700);
    turnRing();
    sync();
  });
  audio.addEventListener("waiting", () => {
    root.setAttribute("data-busy", "");
    turnRing();
    runLight();
  });
  ["seeked", "durationchange"].forEach((name) =>
    audio.addEventListener(name, () => {
      turnRing();
      tick();
    })
  );
  audio.addEventListener("timeupdate", () => {
    tick();
    /* the rim runs on its own; bring it back should it ever be off */
    if (!scrub && ringRuns[0] && Math.abs(ringRuns[0].currentTime - time() * 1000) > 500) turnRing();
  });
  audio.addEventListener("ended", () => go(at + 1, "next"));
  /* some songs are gone or not available here: go on, but not forever */
  audio.addEventListener("error", () => {
    if (!audio.src || root.dataset.state === "off") return;
    failures += 1;
    root.removeAttribute("data-busy");
    remark(failures < 4 ? "Not available, on to the next" : "Not available");
    if (failures < 4) window.setTimeout(() => go(at + 1, "next"), 1400);
  });

  /* volume: iPhones keep it to themselves */
  const fader = $(".fader input");
  const setVolume = (value) => {
    audio.volume = value / 100;
    fader.value = value;
    fader.style.setProperty("--v", `${value}%`);
    store("music-volume", Number(value));
  };
  setVolume(store("music-volume") ?? Math.round((Number(config.volume) || 0.1) * 100));
  fader.addEventListener("input", () => setVolume(fader.value));
  try {
    root.toggleAttribute("data-mute-only", audio.matches(":volume-locked"));
  } catch (error) {
    /* a browser that does not know the word does not lock the volume */
  }

  /* --------------------------------------------------- how good the sound is
     Chrome counts the bytes it has decoded, so the rate is measured while the song plays.
     A lossless stream changes from second to second, an MP3 keeps to one of a few steps.
     Where nothing is counted, the kind the worker sends to that browser is named. */
  const STEPS = [96, 128, 160, 192, 224, 256, 320];
  const counts = "webkitAudioDecodedByteCount" in audio;
  const plain = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Safari/.test(navigator.userAgent) && !/Chrome|Chromium|Edg|OPR|CriOS|FxiOS|Android/.test(navigator.userAgent));
  let samples = [];
  let lossless = false;
  let rate = "";
  const showRate = (text) => {
    if (text === rate) return;
    rate = text;
    if (rateText) rateText.textContent = text;
    $$(".rate").forEach((el) => {
      const [kind, ...rest] = text.split(" ");
      el.replaceChildren(Object.assign(document.createElement("strong"), { textContent: kind }), rest.length ? ` ${rest.join(" ")}` : "");
    });
  };
  const newRate = () => {
    samples = [];
    lossless = false;
    showRate("");
  };
  const measureRate = () => {
    if (!running() || root.hasAttribute("data-busy")) {
      samples = [];
      return;
    }
    if (!counts) {
      showRate(plain ? "MP3 320 kbps" : "FLAC");
      return;
    }
    samples.push([time(), audio.webkitAudioDecodedByteCount]);
    if (samples.length > 5) samples.shift();
    const [first, last] = [samples[0], samples[samples.length - 1]];
    const span = last[0] - first[0];
    if (span < 1.9 || span > 9) {
      if (span > 9 || span < 0) samples = [];
      return;
    }
    const kbps = ((last[1] - first[1]) * 8) / span / 1000;
    if (kbps < 20) {
      if (last[1] === 0) showRate(plain ? "MP3 320 kbps" : "FLAC"); // a counter that does not count
      return;
    }
    const step = STEPS.find((s) => Math.abs(kbps - s) / s < 0.035);
    if (!step) lossless = true;
    showRate(lossless ? `FLAC ${Math.round(kbps)} kbps` : `MP3 ${step} kbps`);
  };
  window.setInterval(measureRate, 1000);

  /* ------------------------------------------------------------- geometry
     Everything is placed from these few numbers, so that the disc can travel from one
     posture to the next by transform alone. */
  let G = {};
  const measure = () => {
    const W = page.clientWidth;
    const H = window.innerHeight;
    const phone = small.matches;
    let g;
    if (phone) {
      const D = Math.round(Math.min(W * 0.78, H * 0.36));
      const low = H < 700;
      const d = 60;
      const shelf = low ? 90 : 112;
      const cy = 8 + 58 + D / 2;
      const foot = (parseFloat(getComputedStyle(bar).bottom) || 14) + 64 + 12; // above the tabs
      g = { D, d, cx: 0, cy: 0, ox: W / 2, oy: cy, rx: 16 + 34, ry: H - foot - 28, sw: W - 16 - 46, scx: 4, sbr: d / 2 + 7, sp: 46, foot, keys: shelf + (low ? 14 : 22), under: cy + D / 2 + (low ? 12 : 22) - 8 };
      Object.assign(g, { lx: 12 + 44 + 12 + 25, ly: 8 + 22 + 8, lk: 46 / D, sz: low ? 92 : 104, shelfX: 20, shelfY: H - shelf, gapX: low ? 70 : 80, hf: 12 });
      /* without lyrics the disc grows into the room they leave */
      const spare = Math.max(0, H - g.keys - 84 - g.under - 8 - 124);
      const more = Math.max(0, Math.min(spare * 0.46, W - 40 - 16 - D));
      Object.assign(g, { bs: 1 + more / D, bd: more / 2 + spare * 0.07, bt: more + spare * 0.2 });
    } else {
      const tight = W < 880 || H < 620;
      const D = tight ? 256 : 340;
      const m = 24;
      const dh = tight ? clamp(H - 48, 310, 372) : clamp(H - 320, 400, 456);
      const dw = Math.min(tight ? 480 : 566, W - 2 * m - D / 2);
      const cx = 6; // the left edge runs through the middle of the disc, which sits in a round bay
      const cy = dh / 2;
      g = { D, d: 76, cx, cy, ox: W - m - dw + cx, oy: H - m - dh + cy, dw, dh, br: D / 2 + 9, col: cx + D / 2 + 9 + (tight ? 20 : 30), sw: 408, scx: 16, sbr: 38 + 8, sp: 72, rx: W - m - 408 + 16, ry: H - 34 - 28 };
      /* the shelf runs along the whole upper edge of the deck, as many as fit */
      const sz = tight ? 104 : 128;
      const out = Math.min(tight ? 58 : 82, H - m - dh - 118); // how much of a sleeve stands above the glass
      const seen = Math.max(3, Math.round((dw - 62 - sz * 0.94) / (tight ? 62 : 76)));
      Object.assign(g, { sz, seen, out, gapX: (dw - 62 - sz * 0.94) / seen, shelfX: W - m - dw + 22, shelfY: H - m - dh - out, hf: tight ? 11 : 13, low: H < 620 });
      Object.assign(g, { lx: g.ox, ly: g.oy, lk: 1 });
    }
    Object.assign(g, { phone, W, H, R: g.D / 2, rk: g.d / g.D });
    const b = toggle.getBoundingClientRect();
    g.fx = b.width ? b.left + b.width / 2 : W / 2;
    g.fy = b.width ? b.top + b.height / 2 : phone ? H - 40 : 40;
    const again = g.D !== G.D || g.hf !== G.hf;
    G = g;
    css("--D", `${g.D}px`);
    css("--hf", `${g.hf}px`);
    ["ox", "oy", "rx", "ry", "fx", "fy", "lx", "ly"].forEach((k) => css(`--${k}`, g[k] - g.R));
    ["lk", "cx", "cy", "dw", "dh", "br", "col", "sw", "scx", "sbr", "sp", "sz", "foot", "keys", "under", "bs", "bd", "bt"].forEach((k) => g[k] !== undefined && css(`--${k}`, g[k]));
    scale();
    if (again) drawHub();
    cutDeck();
    breakLines();
    placeSleeves();
    drawRows(true);
    seatLyrics(false);
  };
  const listOnPhone = () => G.phone && root.dataset.view === "list" && root.dataset.state === "open";
  const scale = () => css("--rk", listOnPhone() ? G.lk : G.rk);

  /* the deck: a slab with a round bay for the disc, every corner of it rounded off */
  const slab = $(".deck > .slab");
  const cutDeck = () => {
    if (G.phone) {
      slab.style.clipPath = "";
      return;
    }
    const { cx, cy, br, dw, dh } = G;
    const [r, f] = [30, 11];
    const reach = Math.sqrt((br + f) ** 2 - (f - cx) ** 2);
    const k = br / (br + f);
    const [x, y] = [cx + (f - cx) * k, reach * k]; // where the rounding meets the bay
    const n = (v) => v.toFixed(2);
    const path = `M${r} 0H${dw - r}A${r} ${r} 0 0 1 ${dw} ${r}V${dh - r}A${r} ${r} 0 0 1 ${dw - r} ${dh}H${r}A${r} ${r} 0 0 1 0 ${dh - r}V${n(cy + reach)}A${f} ${f} 0 0 1 ${n(x)} ${n(cy + y)}A${br} ${br} 0 ${x < cx ? 1 : 0} 0 ${n(x)} ${n(cy - y)}A${f} ${f} 0 0 1 0 ${n(cy - reach)}V${r}A${r} ${r} 0 0 1 ${r} 0Z`;
    slab.style.clipPath = `path("${path}")`;
    slab.querySelectorAll("path").forEach((p) => p.setAttribute("d", path));
  };

  /* what is cut into the clear middle of the disc: the sound above, the time below */
  let rateText = null;
  let timeText = null;
  let bigTime = null;
  const drawHub = () => {
    const { D, hf } = G;
    const c = D / 2;
    const a = D * 0.178 * 0.735;
    const b = a + hf * 0.7;
    hub.innerHTML = `<i class="well"><i class="tint"></i><i class="tint"></i></i><svg viewBox="0 0 ${D} ${D}" aria-hidden="true"><defs><path id="m-up" d="M${c - a} ${c}A${a} ${a} 0 0 1 ${c + a} ${c}"/><path id="m-dn" d="M${c - b} ${c}A${b} ${b} 0 0 0 ${c + b} ${c}"/></defs><g class="arc"><text text-anchor="middle"><textPath href="#m-up" startOffset="50%"></textPath></text><text class="t" text-anchor="middle"><textPath href="#m-dn" startOffset="50%"></textPath></text></g></svg><i class="pin"></i><output></output>`;
    [rateText, timeText] = hub.querySelectorAll("textPath");
    bigTime = hub.querySelector("output");
    rateText.textContent = rate;
    said = -1;
    tick();
    if (song()) paintGlass(song());
  };

  /* ---- the rim: two half rings and a bead, turned by the browser for the whole song ---- */
  const ringRuns = [];
  $$(".ring").forEach((r) => {
    const how = { duration: 1000, fill: "both", easing: "linear" };
    ringRuns.push(
      r.querySelector(".h.r i").animate([{ rotate: "-180deg", offset: 0 }, { rotate: "0deg", offset: 0.5 }, { rotate: "0deg", offset: 1 }], how),
      r.querySelector(".h.l i").animate([{ rotate: "-180deg", opacity: 0, offset: 0 }, { rotate: "-180deg", opacity: 0, offset: 0.5 }, { rotate: "-180deg", opacity: 1, offset: 0.5 }, { rotate: "0deg", opacity: 1, offset: 1 }], how),
      r.querySelector(".bead").animate([{ rotate: "0deg" }, { rotate: "360deg" }], how)
    );
  });
  ringRuns.forEach((run) => run.pause());
  function turnRing(t = time()) {
    const all = length() * 1000 || 1000;
    const go_ = running() && !scrub && !root.hasAttribute("data-busy") && length() > 0;
    ringRuns.forEach((run) => {
      if (run.effect.getTiming().duration !== all) run.effect.updateTiming({ duration: all });
      run.currentTime = length() ? t * 1000 : 0;
      if (go_) run.play();
      else run.pause();
    });
  }

  let said = -1;
  function tick() {
    const t = Math.floor(time());
    const all = length();
    if (said === `${t}/${all}`) return;
    said = `${t}/${all}`;
    const text = all ? `${minutes(t)} / ${minutes(all)}` : "";
    if (timeText) timeText.textContent = text;
    $(".read time").textContent = text;
    dial.setAttribute("aria-valuemax", Math.floor(all));
    dial.setAttribute("aria-valuenow", t);
    dial.setAttribute("aria-valuetext", `${minutes(t)} of ${minutes(all)}`);
    if ("mediaSession" in navigator && all && navigator.mediaSession.setPositionState) navigator.mediaSession.setPositionState({ duration: all, position: Math.min(time(), all) });
  }

  /* --------------------------------------------------------------- lyrics
     Letters cut into the glass. While a line is sung light runs through it: the same
     letters, lit, uncovered by two opposite movements which the browser does alone. */
  let lyrics = []; // { t, until, x }: a line, or an interlude if x is empty
  let known = false; // whether this song has any
  let wanted = true;
  let line = -2;
  let nextLine = 0;
  let pushed = 0; // by the wheel, to read ahead
  let light = []; // the animations in the line being sung
  const sung = () => lyrics.length > 0;
  const lyricBox = $(".lyr");
  const lyricList = $(".lyr ol");

  const CREDIT = /^(作词|作曲|编曲|作詞|編曲|制作人|製作人|混音|母带|监制|和声|吉他|录音|词|曲|出品|发行|Lyrics|Music|Composed|Arranged|Produced)[^:：]{0,12}[:：]/i;
  const parse = (text) => {
    const out = text
      .split(/\r?\n/)
      .flatMap((l) => {
        const x = l.replace(/\[[^\]]*\]/g, "").trim();
        if (CREDIT.test(x)) return []; // who made it is not sung
        return [...l.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)].map((m) => ({ t: Number(m[1]) * 60 + Number(m[2]), x }));
      })
      .sort((a, b) => a.t - b.t);
    if (!out.some((l) => l.x)) return [];
    if (out[0].t > 3) out.unshift({ t: 0, x: "" });
    out.forEach((l, i) => (l.until = out[i + 1]?.t ?? l.t + 9));
    /* a short gap is not a break: only a real interlude keeps its bar */
    return out.filter((l) => l.x || l.until - l.t > 4);
  };

  /* Lines are broken by hand, so that the light can run row by row: as few rows as will
     fit, of about the same length, at spaces if there are any, never before a comma. */
  const pen = document.createElement("canvas").getContext("2d");
  const wide = (text, px) => {
    pen.font = `600 ${px}px ${lyricFont}`;
    return pen.measureText(text).width;
  };
  let lyricFont = "sans-serif";
  const NOT_FIRST = /[、。，．！？!?,.:;：；）」』】》〉…ーぁぃぅぇぉっゃゅょァィゥェォッャュョ～〜・)\]]/;
  const NOT_LAST = /[（「『【《〈(\[]/;
  const rowsOf = (text, px, max) => {
    const all = wide(text, px);
    if (all <= max) return [text];
    const bits = text.match(/\s+|[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]|[^\s\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]+/g);
    const ideal = Math.min(max, (all / Math.ceil(all / max)) * 1.06);
    const best = [];
    best[bits.length] = { cost: 0, to: bits.length };
    for (let i = bits.length - 1; i >= 0; i -= 1) {
      for (let j = i + 1; j <= bits.length; j += 1) {
        const w = wide(bits.slice(i, j).join("").trim(), px);
        if (w > max && j > i + 1) break;
        let cost = best[j].cost + ((ideal - w) / max) ** 2 + 0.25;
        if (j < bits.length) {
          if (/\S/.test(bits[j - 1]) && /\S/.test(bits[j])) cost += 0.22;
          if (NOT_FIRST.test(bits[j][0]) || NOT_LAST.test(bits[j - 1].slice(-1))) cost += 4;
        }
        if (!best[i] || cost < best[i].cost) best[i] = { cost, to: j };
      }
    }
    const rows = [];
    for (let i = 0; i < bits.length; i = best[i].to) rows.push(bits.slice(i, best[i].to).join("").trim());
    return rows.filter(Boolean);
  };

  const lyricRow = (text) => {
    const row = document.createElement("span");
    row.className = text ? "row" : "row row--bar";
    row.innerHTML = '<span class="etch"></span><span class="lit" aria-hidden="true"><span></span></span>';
    row.firstElementChild.textContent = row.lastElementChild.firstElementChild.textContent = text;
    return row;
  };
  /* sets every line in rows for the width there is now */
  function breakLines() {
    if (!sung()) return;
    const style = getComputedStyle(lyricList);
    lyricFont = style.fontFamily;
    const px = parseFloat(style.fontSize);
    const max = lyricBox.clientWidth - 4;
    if (max < 80) return;
    const made = `${px}/${max}`;
    if (lyrics.made === made) return;
    lyrics.made = made;
    lyrics.forEach((l, i) => {
      lyricList.children[i].firstElementChild.replaceChildren(...(l.x ? rowsOf(l.x, px, max) : [""]).map(lyricRow));
    });
    line = -2;
    sync(false);
  }

  const fetchLyrics = async () => {
    const mine = song();
    lyrics = [];
    known = false;
    shine(null);
    let text = "";
    try {
      if (mine.lrc) text = await (await fetch(mine.lrc)).text();
    } catch (error) {
      /* no lyrics, just music */
    }
    if (song() !== mine) return;
    lyrics = parse(text);
    known = true;
    lyricList.replaceChildren(
      ...lyrics.map((l) => {
        const li = document.createElement("li");
        const b = document.createElement("button");
        b.type = "button";
        b.setAttribute("aria-label", l.x || "Instrumental");
        b.addEventListener("click", () => seek(l.t + 0.01));
        li.append(b);
        return li;
      })
    );
    line = -2;
    bare();
    breakLines();
    sync(false);
  };

  /* Only the start of a line is known. The voice is taken to need a natural time for it,
     or as long as there is until the next. */
  function shine(li) {
    light.forEach((run) => run.cancel());
    light = [];
    if (!li) return;
    const l = lyrics[line];
    const rows = Array.from(li.querySelectorAll(".row"));
    const units = l.x.replace(/[a-z'’]+/gi, "ab").replace(/\s/g, "").length;
    const all = (l.x ? Math.min((l.until - l.t) * 0.94, units * 0.5 + 0.7) : l.until - l.t) * 1000;
    const width = rows.map((r) => r.offsetWidth);
    const sum = width.reduce((a, b) => a + b, 0) || 1;
    let delay = 0;
    rows.forEach((row, i) => {
      const how = { duration: (all * width[i]) / sum, delay, fill: "both" };
      delay += how.duration;
      const over = row.lastElementChild;
      light.push(over.animate([{ transform: "translateX(-100%)" }, { transform: "none" }], how), over.firstElementChild.animate([{ transform: "translateX(100%)" }, { transform: "none" }], how));
    });
    runLight();
  }
  function runLight() {
    const l = lyrics[line];
    if (!l) return;
    const on = running() && !scrub && !root.hasAttribute("data-busy") && !still.matches;
    light.forEach((run) => {
      const want = still.matches ? 1e6 : (clock() - l.t) * 1000;
      if (Math.abs((run.currentTime ?? 0) - want) > 120) run.currentTime = want;
      if (on && run.playState !== "finished") run.play();
      else if (!on) run.pause();
    });
  }

  function seatLyrics(anim = true) {
    const li = lyricList.children[Math.max(0, line)];
    if (!li || !lyricBox.clientHeight) return;
    /* on a phone there is room for this line and what follows, on the desk for the last one, too */
    const y = (G.phone ? lyricBox.clientHeight * 0.1 - li.offsetTop : Math.min(lyricBox.clientHeight * 0.16, lyricBox.clientHeight * 0.4 - (li.offsetTop + li.offsetHeight / 2))) + pushed;
    if (!anim) lyricList.style.transition = "none";
    lyricList.style.translate = `0 ${y.toFixed(1)}px`;
    if (!anim) {
      void lyricList.offsetTop;
      lyricList.style.transition = "";
    }
  }

  function sync(anim = true) {
    window.clearTimeout(nextLine);
    if (sung()) {
      const t = clock();
      let i = lyrics.length - 1;
      while (i > 0 && lyrics[i].t > t) i -= 1;
      if (i !== line) {
        line = i;
        Array.from(lyricList.children).forEach((li, k) => {
          li.classList.toggle("on", k === i);
          li.classList.toggle("past", k < i);
          li.classList.toggle("far", Math.abs(k - i) > 1);
        });
        pushed = 0;
        seatLyrics(anim);
        shine(lyricList.children[i]);
      } else runLight();
      if (running() && !scrub && lyrics[i + 1]) nextLine = window.setTimeout(sync, Math.max((lyrics[i + 1].t - t) * 1000 + 10, 20));
    }
    slipLine();
  }

  /* ---- the second line of the slip: the words being sung, or who sings them ---- */
  const under = $(".s2");
  let slipSaid = null;
  let noted = "";
  function slipLine() {
    let x = song()?.artist || "";
    let ms = 0;
    if (noted) x = noted;
    else if (wanted && sung() && lyrics[line]?.x) {
      x = lyrics[line].x;
      ms = (lyrics[line].until - lyrics[line].t) * 1000;
    }
    if (root.hasAttribute("data-loading") || root.hasAttribute("data-fail")) x = "";
    if (x === slipSaid) return;
    slipSaid = x;
    const old = under.lastElementChild;
    const el = document.createElement("span");
    el.textContent = x;
    under.append(el);
    if (old) {
      Array.from(under.children).slice(0, -2).forEach((e) => e.remove());
      old.animate([{ translate: "0 0", opacity: 1 }, { translate: "0 -14px", opacity: 0 }], { duration: 260, easing: "ease-in", fill: "forwards" }).finished.then(() => old.remove(), () => old.remove());
    }
    if (still.matches || root.dataset.state !== "rest") return;
    el.animate([{ translate: "0 14px", opacity: 0 }, { translate: "0 0", opacity: 1 }], { duration: 420, delay: old ? 120 : 0, easing: OUT, fill: "backwards" });
    const over = el.offsetWidth - under.clientWidth;
    if (over > 2) el.animate([{ transform: "none" }, { transform: "none", offset: 0.2 }, { transform: `translateX(${-over}px)`, offset: 0.85 }, { transform: `translateX(${-over}px)` }], { duration: clamp(ms || 9000, 1500, 12000), fill: "forwards" });
  }
  const remark = (text) => {
    noted = text;
    $(".meta p").textContent = text || song()?.artist || "";
    slipLine();
  };

  const slipTitle = (text) => {
    const box = $(".stxt .fit");
    const i = box.firstElementChild;
    i.getAnimations().forEach((run) => run.cancel());
    i.textContent = text;
    window.requestAnimationFrame(() => {
      const over = i.offsetWidth - box.clientWidth;
      const long = over > 1 && !root.hasAttribute("data-fail");
      box.classList.toggle("over", long);
      if (long && !still.matches) i.animate([{ transform: "none" }, { transform: "none", offset: 0.15 }, { transform: `translateX(${-over - 16}px)`, offset: 0.55 }, { transform: `translateX(${-over - 16}px)`, offset: 0.75 }, { transform: "none" }], { duration: 4000 + over * 70, delay: 1200, iterations: 2 });
    });
  };

  /* -------------------------------------------------------------- colour
     The cover melted down to 14 by 14, once to shine through the rim and the middle, once
     with a soft edge to lie on the glass, all of it seen through pale blue. The words that
     are sung take its strongest hue, always as dark. */
  const linear = (v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  const hueOf = (r, g, b) => {
    const [x, y, z] = [r, g, b].map(linear);
    const l = Math.cbrt(0.4122 * x + 0.5363 * y + 0.0815 * z);
    const m = Math.cbrt(0.2119 * x + 0.6807 * y + 0.1074 * z);
    const s = Math.cbrt(0.0883 * x + 0.2817 * y + 0.63 * z);
    return [1.978 * l - 2.4286 * m + 0.4506 * s, 0.0259 * l + 0.7828 * m - 0.8087 * s]; // a and b of OKLab
  };
  const toneOf = (p) => {
    const bins = Array.from({ length: 24 }, () => [0, 0, 0]);
    let sum = 0;
    for (let i = 0; i < p.length; i += 4) {
      const [a, b] = hueOf(p[i], p[i + 1], p[i + 2]);
      const c = Math.hypot(a, b);
      if (c < 0.035) continue;
      const bin = bins[Math.floor((((Math.atan2(b, a) * 180) / Math.PI + 360) % 360) / 15)];
      bin[0] += c * c;
      bin[1] += a * c * c;
      bin[2] += b * c * c;
      sum += c * c;
    }
    if (sum / (p.length / 4) < 0.0009) return ""; // a grey cover leaves the words blue
    const [, a, b] = bins.reduce((x, y) => (y[0] > x[0] ? y : x));
    let h = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
    if (h > 272 && h <= 306) h = 268; // the site knows no violet
    if (h > 306 && h < 350) h = 356;
    const warm = h < 130 || h > 330;
    return `oklch(${warm ? 0.44 : 0.42} ${warm ? 0.14 : 0.18} ${h.toFixed(0)})`;
  };
  const melted = new Map();
  const melt = (s) => {
    const src = cover(s, 100);
    if (!src) return Promise.resolve({});
    if (!melted.has(src))
      melted.set(
        src,
        (async () => {
          const image = new Image();
          image.crossOrigin = "anonymous";
          image.src = src;
          await image.decode();
          const N = 14;
          const sheet = Object.assign(document.createElement("canvas"), { width: N, height: N });
          const pen = sheet.getContext("2d", { willReadFrequently: true });
          pen.imageSmoothingQuality = "high";
          pen.drawImage(image, 0, 0, N, N);
          const data = pen.getImageData(0, 0, N, N);
          const p = data.data;
          const tone = toneOf(p);
          for (let i = 0; i < p.length; i += 4) {
            const l = p[i] * 0.3 + p[i + 1] * 0.59 + p[i + 2] * 0.11;
            for (let k = 0; k < 3; k += 1) p[i + k] = clamp(160 + l * 0.36 + (p[i + k] - l) * 1.05 + [0, 4, 14][k], 0, 255);
            const lilac = Math.min(p[i], p[i + 2]) - p[i + 1]; // violet leans to blue
            if (lilac > 0 && p[i + 2] > p[i]) {
              p[i] -= lilac + 6;
              p[i + 1] += lilac * 0.25;
            }
            [208, 223, 255].forEach((v, k) => (p[i + k] += (v - p[i + k]) * 0.36));
          }
          pen.putImageData(data, 0, 0);
          const light = sheet.toDataURL();
          for (let i = 0; i < p.length; i += 4) {
            const q = i / 4;
            const h = clamp((1 - Math.hypot((q % N) - 6.5, Math.floor(q / N) - 6.5) / 6.5) / 0.62, 0, 1);
            p[i + 3] = 255 * h * h * (3 - 2 * h);
          }
          pen.putImageData(data, 0, 0);
          return { tone, light, glow: sheet.toDataURL() };
        })().catch(() => ({}))
      );
    return melted.get(src);
  };
  const paintGlass = async (s) => {
    const { glow, light: bright, tone } = await melt(s);
    if (song() !== s) return;
    css("--word", tone || "var(--accent)");
    $$(".slab, .well").forEach((el) => {
      const src = el.className === "well" ? bright : glow;
      const [a, b] = el.querySelectorAll(":scope > .tint");
      const [on, off] = a.classList.contains("on") ? [b, a] : [a, b];
      on.style.backgroundImage = src ? `url(${src})` : "none";
      on.classList.add("on");
      off.classList.remove("on");
    });
  };

  /* ------------------------------------------------------------- the disc */
  let plate = null;
  const makePlate = (s) => {
    const el = document.createElement("div");
    const src = cover(s, 600);
    el.className = src ? "plate" : "plate blank";
    el.innerHTML = '<div class="roll"><div class="spin"><i class="refr"></i><i class="art"></i></div></div><i class="depth"></i><i class="groove"></i><i class="rim"></i><i class="gloss"></i>';
    if (src) {
      el.querySelector(".art").style.backgroundImage = `url("${src}")`;
      melt(s).then((m) => m.light && (el.querySelector(".refr").style.backgroundImage = `url(${m.light})`));
    }
    return el;
  };

  /* it has weight: it runs up and runs down */
  let spinRaf = 0;
  function spinTo(want, ms = 900) {
    window.cancelAnimationFrame(spinRaf);
    const el = plate?.querySelector(".spin");
    const run = el?.getAnimations()[0];
    if (!run || still.matches) return;
    const from = run.playState === "paused" ? 0 : run.playbackRate;
    if (from === want) return;
    const began = performance.now();
    if (want) el.style.animationPlayState = "running";
    const step = (now) => {
      const p = clamp((now - began) / ms, 0, 1);
      const v = from + (want - from) * (1 - (1 - p) ** 2);
      if (v > 0.01) run.playbackRate = v;
      if (p < 1) spinRaf = window.requestAnimationFrame(step);
      else if (!want) el.style.animationPlayState = "paused";
    };
    spinRaf = window.requestAnimationFrame(step);
  }

  /* The place of the disc is a round window: the old disc rolls out of it at one side and
     the new one in at the other, and nothing beside it is ever covered. dx: how far a
     finger has already pushed it. */
  const swap = async (s, way, dx = 0) => {
    const old = plate;
    const fresh = makePlate(s);
    plate = fresh;
    const src = cover(s, 600);
    if (src) {
      const image = new Image();
      image.src = src;
      await Promise.race([image.decode().catch(() => {}), wait(450)]);
    }
    if (plate !== fresh) return;
    Array.from(plates.children).forEach((el) => el !== old && el.remove()); // pressed quickly: no queue
    plates.append(fresh);
    if (!old || still.matches || root.dataset.state === "off") {
      old?.remove();
      if (running() && !root.hasAttribute("data-busy")) spinTo(1);
      return;
    }
    const by = (way === "previous" ? 1 : -1) * G.D * 1.03;
    const turn = (x) => `${(x / G.R) * 57.3}deg`;
    const how = { duration: 620, easing: MOVE, fill: "both" };
    old.style.translate = "";
    old.querySelector(".roll").style.rotate = "";
    old.animate([{ translate: `${dx}px 0` }, { translate: `${by}px 0` }], how).finished.then(() => old.remove(), () => old.remove());
    old.querySelector(".roll").animate([{ rotate: turn(dx) }, { rotate: turn(by) }], how);
    fresh.animate([{ translate: `${dx - by}px 0` }, { translate: "0 0" }], how);
    fresh.querySelector(".roll").animate([{ rotate: turn(dx - by) }, { rotate: "0deg" }], how);
    await wait(460);
    if (plate === fresh && running() && !root.hasAttribute("data-busy")) spinTo(1, 700);
  };

  /* ------------------------------------------------------- choosing a song */
  const texts = () => {
    const s = song();
    $(".meta h2").textContent = s.name;
    $(".meta p").textContent = s.artist;
    slipTitle(s.name);
    if ("mediaSession" in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: s.name, artist: s.artist, artwork: s.pic ? [{ src: cover(s, 600), sizes: "600x600" }] : [] });
    }
  };
  /* a song without words, or with them put away, has its name in their place */
  function bare() {
    const how = !known ? null : !sung() ? "none" : !wanted ? "off" : "";
    if (how !== null) {
      if (how) $(".now").dataset.bare = how;
      else $(".now").removeAttribute("data-bare");
      root.toggleAttribute("data-bare", Boolean(how));
    }
    const button = $(".lyrb");
    button.setAttribute("aria-disabled", String(known && !sung()));
    button.setAttribute("aria-pressed", String(sung() && wanted && root.dataset.view !== "list"));
  }

  let turned = 0;
  function go(n, way = "next", dx = 0) {
    if (!songs.length) return;
    const mine = (turned += 1);
    at = (n + order.length) % order.length;
    const s = song();
    window.clearTimeout(nextLine);
    noted = "";
    slipSaid = null;
    root.setAttribute("data-busy", "");
    audio.src = s.url;
    start();
    newRate();
    turnRing(0);
    swap(s, way, dx);
    paintGlass(s);
    const x = way === "previous" ? 14 : -14;
    if (!still.matches)
      [".meta", ".lyr", ".stxt"].forEach((name) =>
        $(name).animate([{ opacity: 1, translate: "0 0" }, { opacity: 0, translate: `${x}px 0`, offset: 0.35 }, { opacity: 0, translate: `${-x}px 0`, offset: 0.36, easing: OUT }, { opacity: 1, translate: "0 0" }], { duration: 560, easing: "ease-in" })
      );
    window.setTimeout(() => {
      if (mine !== turned) return;
      texts();
      lyricList.replaceChildren();
      fetchLyrics();
      slipLine();
      markRow();
    }, 190);
    sleevesTo(0);
    if (at > order.length - 12) load().catch(() => {});
    idle(() => [1, 2].forEach((k) => melt(songs[order[at + k]])));
  }

  /* ------------------------------------------------------------- postures */
  let settle = 0;
  let longer = 0;
  const posture = () => {
    root.dataset.disc = root.dataset.state === "open" && !listOnPhone() ? "big" : "small";
    scale();
  };
  const pose = (to) => {
    const was = root.dataset.state;
    if (was === to) return;
    window.clearTimeout(settle);
    if (was === "off") {
      measure();
      void disc.offsetTop; // it starts at the button, wherever that is now
    }
    root.removeAttribute("data-settled");
    root.removeAttribute("data-clear");
    css("--pull", "0px");
    css("--T", to === "open" ? (was === "off" ? "760ms" : "640ms") : "480ms");
    /* it rolls as far as it travels */
    const x = { open: G.ox, rest: G.rx, off: G.fx };
    if (plate && !still.matches) plate.querySelector(".roll").animate([{ rotate: `${((x[was] - x[to]) / G.R) * 57.3 * (G.phone ? 0.9 : 1)}deg` }, { rotate: "0deg" }], { duration: to === "open" ? 760 : 560, easing: MOVE });
    root.dataset.state = to;
    posture();
    lift(null);
    /* the page keeps its end clear of it; a longer page has to be measured, which can wait
       until the disc has come to rest */
    window.clearTimeout(longer);
    longer = window.setTimeout(() => page.classList.toggle("has-dock", to !== "off"), 900);
    page.classList.toggle("has-sheet", to === "open" && G.phone);
    toggle.setAttribute("aria-pressed", String(to !== "off"));
    toggle.setAttribute("aria-expanded", String(to === "open"));
    if (to === "open") {
      placeSleeves();
      drawRows(true);
      breakLines();
      seatLyrics(false);
      settle = window.setTimeout(() => {
        root.setAttribute("data-clear", "");
        settle = window.setTimeout(() => root.setAttribute("data-settled", ""), 400);
      }, was === "off" ? 780 : 660);
    } else {
      closeVolume();
      closeDrawer();
      if (deck.contains(document.activeElement)) document.activeElement.blur();
      slipSaid = null;
      slipLine();
      window.setTimeout(() => root.dataset.state !== "open" && show("now"), 500);
    }
    window.SiteOverlay?.refresh();
  };
  const show = (view) => {
    if (root.dataset.view === view) return;
    root.dataset.view = view;
    posture();
    lift(null);
    $(".lstb").setAttribute("aria-pressed", String(view === "list"));
    bare();
    closeVolume();
    if (view === "list") {
      drawRows(true);
      if (!term) list.scrollTop = Math.max(0, (order[at] - 1) * rowH);
      drawRows(true);
    } else {
      closeDrawer();
      field.blur();
      seatLyrics(false);
    }
  };
  const leave = () => {
    audio.pause();
    pose("off");
    toggle.focus({ preventScroll: true });
  };

  /* the first press: a blank disc rolls out, looks for the songs, and opens once it has
     them. If they cannot be had it says so in one line, with a way to try again. */
  const call = async () => {
    root.removeAttribute("data-fail");
    root.setAttribute("data-loading", "");
    root.setAttribute("data-busy", "");
    if (!plate) {
      plate = makePlate(null);
      plates.append(plate);
    }
    slipTitle("Loading the playlist");
    slipLine();
    pose("rest");
    try {
      await Promise.all([load(), wait(still.matches ? 0 : 520)]);
      if (!songs.length) throw new Error("empty");
    } catch (error) {
      root.removeAttribute("data-loading");
      root.removeAttribute("data-busy");
      root.setAttribute("data-fail", "");
      slipTitle("The playlist did not load");
      return;
    }
    root.removeAttribute("data-loading");
    root.removeAttribute("data-busy");
    if (root.dataset.state === "off") return; // closed in the meantime
    at = 0;
    slipSaid = null;
    texts();
    swap(song(), "next");
    paintGlass(song());
    fetchLyrics();
    pose("open");
    if (config.autoplay === "true") press();
    idle(() => [1, 2].forEach((k) => melt(songs[order[k]])));
  };
  let stopWarm = null; // see SiteMusic.warm
  toggle.addEventListener("click", () => {
    stopWarm?.();
    if (root.dataset.state === "open") pose("rest");
    else if (songs.length) pose("open");
    else if (!root.hasAttribute("data-loading") || root.dataset.state === "off") call();
  });

  /* ------------- the rim is turned, the face is flicked, a press opens it ------------- */
  let scrub = null;
  const polar = (event) => {
    const b = disc.getBoundingClientRect();
    const x = event.clientX - (b.left + b.width / 2);
    const y = event.clientY - (b.top + b.height / 2);
    return { r: Math.hypot(x, y) / (b.width / 2), a: ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360 };
  };
  const onRim = (r) => length() > 0 && (root.dataset.disc === "big" ? r > 0.87 : r > 0.68);
  const tapDisc = () => {
    if (root.dataset.state === "rest" && songs.length) pose("open");
    else if (listOnPhone()) show("now");
  };
  dial.addEventListener("pointermove", (event) => {
    if (!scrub) {
      if (event.pointerType === "mouse") root.toggleAttribute("data-rim", onRim(polar(event).r));
      return;
    }
    const p = polar(event);
    const all = length();
    if (!scrub.moved) {
      if (Math.hypot(event.clientX - scrub.x, event.clientY - scrub.y) < 4) return;
      scrub.moved = true;
      root.setAttribute("data-scrub", "");
      const off = ((scrub.a - (scrub.t / all) * 360 + 540) % 360) - 180;
      if (Math.abs(off) > (root.dataset.disc === "big" ? 14 : 40)) scrub.t = (scrub.a / 360) * all; // taken hold of elsewhere: the bead comes
      turnRing(scrub.t);
      window.cancelAnimationFrame(spinRaf);
    }
    const by = ((p.a - scrub.a + 540) % 360) - 180;
    scrub.a = p.a;
    scrub.t = clamp(scrub.t + (by / 360) * all, 0, all - 1);
    scrub.turn += by;
    ringRuns.forEach((run) => (run.currentTime = scrub.t * 1000));
    if (plate) plate.querySelector(".roll").style.rotate = `${scrub.turn}deg`;
    bigTime.textContent = minutes(scrub.t);
    sync();
    if (root.dataset.disc === "small") $(".stxt .fit i").textContent = `${minutes(scrub.t)} / ${minutes(all)}`;
  });
  dial.addEventListener("pointerleave", () => !scrub && root.removeAttribute("data-rim"));
  dial.addEventListener("pointerdown", (event) => {
    if (event.button) return;
    const p = polar(event);
    if (!onRim(p.r)) return;
    dial.setPointerCapture?.(event.pointerId);
    scrub = { a: p.a, x: event.clientX, y: event.clientY, moved: false, t: time(), turn: 0 };
  });
  let justNow = 0;
  const endScrub = () => {
    if (!scrub) return;
    const s = scrub;
    scrub = null;
    root.removeAttribute("data-scrub");
    justNow = performance.now();
    if (s.moved) {
      seek(s.t);
      slipTitle(song().name);
      const roll = plate.querySelector(".roll");
      roll.animate([{ rotate: roll.style.rotate }, { rotate: "0deg" }], { duration: 500, easing: OUT });
      roll.style.rotate = "";
    } else if (root.dataset.disc === "big") seek((s.a / 360) * length());
    else tapDisc();
  };
  dial.addEventListener("pointerup", endScrub);
  dial.addEventListener("pointercancel", endScrub);
  dial.addEventListener("click", () => performance.now() - justNow > 60 && !pull?.moved && tapDisc());
  dial.addEventListener("keydown", (event) => {
    const by = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 }[event.key];
    if (by) {
      event.preventDefault();
      seek(time() + by);
    } else if (event.key === "Enter") tapDisc();
  });

  /* on a phone the deck is pulled down to put it away; everywhere the disc can be flicked aside */
  let pull = null;
  root.addEventListener("pointerdown", (event) => {
    if (root.dataset.state !== "open" || scrub || event.button) return;
    const onDisc = event.target === dial;
    if ((!onDisc && !deck.contains(event.target)) || event.target.closest(".songs__list, .fader, input")) return;
    pull = { x: event.clientX, y: event.clientY, onDisc, axis: "", moved: false, id: event.pointerId, ly: event.clientY, lt: performance.now(), v: 0 };
  });
  window.addEventListener("pointermove", (event) => {
    if (!pull || event.pointerId !== pull.id) return;
    const dx = event.clientX - pull.x;
    const dy = event.clientY - pull.y;
    if (!pull.axis) {
      if (Math.hypot(dx, dy) < 8) return;
      pull.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      if (pull.axis === "x" ? !pull.onDisc : !G.phone || dy < 0) {
        pull = null;
        return;
      }
      pull.moved = true;
      if (pull.axis === "y") root.classList.add("is-pulled");
    }
    if (pull.axis === "y") {
      const now = performance.now();
      pull.v = (0.7 * (event.clientY - pull.ly)) / Math.max(1, now - pull.lt) + 0.3 * pull.v;
      pull.ly = event.clientY;
      pull.lt = now;
      css("--pull", `${Math.max(0, dy)}px`);
    } else if (plate) {
      plate.style.translate = `${dx * 0.8}px 0`;
      plate.querySelector(".roll").style.rotate = `${((dx * 0.8) / G.R) * 57.3}deg`;
    }
  });
  const endPull = (event) => {
    if (!pull || event.pointerId !== pull.id) return;
    const p = pull;
    window.setTimeout(() => pull === p && (pull = null), 0);
    if (!p.moved) return;
    if (p.axis === "y") {
      root.classList.remove("is-pulled");
      void deck.offsetTop;
      if (event.type === "pointerup" && (event.clientY - p.y > 120 || p.v > 0.5)) pose("rest");
      else css("--pull", "0px");
      return;
    }
    const dx = event.clientX - p.x;
    if (event.type === "pointerup" && Math.abs(dx) > 60) go(at + (dx < 0 ? 1 : -1), dx < 0 ? "next" : "previous", dx * 0.8);
    else {
      plate.animate([{ translate: `${dx * 0.8}px 0` }, { translate: "0 0" }], { duration: 420, easing: OUT });
      plate.style.translate = "";
      plate.querySelector(".roll").style.rotate = "";
    }
  };
  window.addEventListener("pointerup", endPull);
  window.addEventListener("pointercancel", endPull);
  deck.addEventListener(
    "click",
    (event) => {
      if (!pull?.moved) return;
      event.stopPropagation();
      event.preventDefault();
    },
    true
  );

  /* --------- the sleeves of the songs that come next, standing behind the glass --------- */
  const COUNT = 10;
  const racked = [];
  let place = 0;
  let speed = 0;
  let glideRaf = 0;
  let lifted = null;
  let lastAt = null;
  let held = null;
  const last = () => Math.max(0, order.length - at - 3);
  for (let i = 0; i < COUNT; i += 1) {
    const el = document.createElement("div");
    el.className = "sleeve gone";
    el.setAttribute("role", "option");
    el.innerHTML = '<div class="lean"><div class="up"><i></i><img alt="" draggable="false"></div></div>';
    el.addEventListener("pointerenter", (event) => event.pointerType === "mouse" && lift(el));
    el.addEventListener("pointerleave", () => lifted === el && !held && lift(null));
    sleeves.append(el);
    racked.push(el);
  }
  function placeSleeves() {
    if (!songs.length || !G.D) return;
    const b = Math.floor(place);
    const step = G.gapX;
    const seen = G.low ? 0 : G.phone ? Math.ceil((G.W - 20) / step) : G.seen;
    for (let k = -1; k < COUNT - 1; k += 1) {
      const q = at + 1 + b + k;
      const el = racked[(((b + k) % COUNT) + COUNT) % COUNT];
      const x = k - (place - b);
      const here = q >= 0 && q < order.length && x > -1 && x < seen + 0.4;
      el.classList.toggle("gone", !here);
      if (!here) continue;
      const s = songs[order[q]];
      if (el.song !== s || el.place !== q) {
        Object.assign(el, { song: s, place: q });
        el.querySelector("img").src = cover(s, 240);
        el.setAttribute("aria-label", `${s.name}, ${s.artist}`);
      }
      el.style.opacity = clamp(x < 0 ? 1 + x * 1.6 : (seen + 0.4 - x) * 1.6, 0, 1);
      el.style.zIndex = 50 - k;
      el.style.setProperty("--n", Math.max(0, k));
      const near = 1 - Math.min(1, Math.abs(x)); // only of the next one a little of the disc shows
      el.querySelector(".up i").style.translate = `0 ${(1 - near) * 24}px`;
      const back = 1 - Math.max(0, x) * (G.phone ? 0.02 : 0.03);
      const left = G.shelfX + x * step + (x < 0 ? x * -20 : 0);
      el.style.transform = `translate(${left}px, ${G.shelfY - near * (G.phone ? 6 : 7)}px) scale(${back})`;
    }
  }
  const say = (el) => {
    chip.classList.toggle("on", Boolean(el));
    if (!el) return;
    chip.children[0].textContent = el.song.name;
    chip.children[1].textContent = el.song.artist;
    const w = chip.offsetWidth;
    if (G.phone) chip.style.translate = `16px ${G.H - G.keys - 72 - 40}px`;
    else {
      const r = el.getBoundingClientRect();
      chip.style.translate = `${clamp(r.left + r.width / 2 - w / 2, 16, G.W - w - 16)}px ${G.shelfY - 84}px`;
    }
  };
  function lift(el) {
    if (lifted === el) return;
    lifted?.classList.remove("lift");
    lifted = el;
    el?.classList.add("lift");
    /* it turns its face to the hand, and those behind it make room */
    if (!G.phone) racked.forEach((one) => one.style.setProperty("--aside", el && one.place > el.place ? "40px" : "0px"));
    if (!G.phone || !el) say(el);
  }
  let quiet = 0;
  const sayFront = () => {
    say(racked.find((el) => el.place === at + 1 + Math.round(Math.max(0, place)) && !el.classList.contains("gone")));
    window.clearTimeout(quiet);
    quiet = window.setTimeout(() => lifted || say(null), 1100);
  };
  const glide = (target, tell) => {
    window.cancelAnimationFrame(glideRaf);
    let then = performance.now();
    let to = target;
    const step = (now) => {
      const dt = clamp(now - then, 0, 32);
      then = now;
      if (to === undefined) {
        place += speed * dt;
        speed *= 0.9965 ** dt;
        if (place < 0 || place > last() || Math.abs(speed) < 0.0012) to = clamp(Math.round(place + speed * 120), 0, last());
        sayFront();
      } else {
        place += (to - place) * (1 - Math.exp(-dt / 85));
        if (tell && Math.abs(to - place) > 0.05) sayFront();
        if (Math.abs(to - place) < 0.002) {
          place = to;
          placeSleeves();
          if (at + place > order.length - 14) load().catch(() => {});
          return;
        }
      }
      placeSleeves();
      glideRaf = window.requestAnimationFrame(step);
    };
    glideRaf = window.requestAnimationFrame(step);
  };
  let shownFor = 0;
  function sleevesTo(to) {
    lift(null);
    root.setAttribute("data-shelf", "");
    window.clearTimeout(shownFor);
    shownFor = window.setTimeout(() => root.removeAttribute("data-shelf"), 1500);
    if (lastAt !== null && at !== lastAt) place = clamp(place - (at - lastAt), -1.5, 1.5);
    lastAt = at;
    placeSleeves();
    glide(to);
  }
  sleeves.addEventListener("pointerdown", (event) => {
    const el = event.target.closest(".sleeve");
    if (!el || event.button) return;
    window.cancelAnimationFrame(glideRaf);
    held = { x: event.clientX, from: place, lx: event.clientX, lt: performance.now(), v: 0, el, moved: false, id: event.pointerId };
    if (event.pointerType !== "mouse") lift(el);
  });
  window.addEventListener("pointermove", (event) => {
    if (!held || event.pointerId !== held.id) return;
    const dx = event.clientX - held.x;
    if (!held.moved && Math.abs(dx) < 6) return;
    if (!held.moved) {
      held.moved = true;
      lift(null);
      sleeves.setPointerCapture?.(event.pointerId);
    }
    const now = performance.now();
    held.v = (0.7 * (held.lx - event.clientX)) / G.gapX / Math.max(1, now - held.lt) + 0.3 * held.v;
    held.lx = event.clientX;
    held.lt = now;
    place = clamp(held.from - dx / G.gapX, -0.4, last() + 0.4);
    placeSleeves();
    sayFront();
  });
  const letGo = (event) => {
    if (!held || event.pointerId !== held.id) return;
    const h = held;
    held = null;
    if (G.phone || event.type === "pointercancel") lift(null);
    if (h.moved || event.type === "pointercancel") {
      speed = performance.now() - h.lt < 60 ? clamp(h.v, -0.03, 0.03) : 0;
      glide();
    } else go(h.el.place);
  };
  window.addEventListener("pointerup", letGo);
  window.addEventListener("pointercancel", letGo);
  /* The wheel says how far, and the sleeves run after it: notch upon notch adds up, and a
     fast hand goes further with each. Once begun it stays with the sleeves, also when
     they have moved away from under the hand. */
  let turning = 0;
  let wheeled = -1e4;
  let aim = 0;
  let run = 0;
  window.addEventListener(
    "wheel",
    (event) => {
      const now = performance.now();
      /* a sleeve that was raised has sunk again: the hand is still on the shelf */
      const shelf = !G.phone && root.hasAttribute("data-shelf") && event.clientX > G.shelfX - 10 && event.clientY > G.shelfY - 40 && event.clientY < G.shelfY + G.out;
      const going = now - wheeled < 320 || shelf;
      if (event.ctrlKey || root.dataset.state !== "open" || !(going || sleeves.contains(event.target))) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const by = (Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY) * (event.deltaMode ? 34 : 1);
      if (!going) [aim, run] = [place, 0];
      run = now - wheeled < 110 && by * run >= 0 ? run + by / 100 : 0;
      wheeled = now;
      aim = clamp(aim + (by / 100) * (1 + Math.min(Math.abs(run) / 4, 3)), 0, last());
      lift(null);
      root.setAttribute("data-shelf", "");
      window.clearTimeout(shownFor);
      glide(aim, true);
      if (at + aim > order.length - 24) load().catch(() => {});
      window.clearTimeout(turning);
      turning = window.setTimeout(() => {
        aim = Math.round(aim);
        glide(aim, true);
        shownFor = window.setTimeout(() => root.removeAttribute("data-shelf"), 900);
      }, 150);
    },
    { passive: false, capture: true }
  );
  sleeves.addEventListener("keydown", (event) => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (by) {
      event.preventDefault();
      glide(clamp(Math.round(place) + by, 0, last()));
      lift(racked.find((el) => el.place === at + 1 + clamp(Math.round(place) + by, 0, last())) || null);
    } else if (event.key === "Enter") go(at + 1 + Math.round(place));
  });
  /* ------------------------------------------------------------- playlist
     About fourteen rows exist, whatever its length. */
  const list = $(".songs__list");
  const bed = $(".songs__bed");
  const field = $(".search input");
  const pool = [];
  let found = null; // indexes into songs, while searching
  let term = "";
  let rowH = 52;
  let open = -1; // the row whose drawer is out
  const drawer = () => (G.phone ? 56 : 52);
  const more = () => (whole || !songs.length ? 0 : 6); // empty rows, for what is on its way
  const total = () => (found ? found.length : songs.length + more());
  const makeRow = () => {
    const el = document.createElement("div");
    el.className = "song";
    el.innerHTML =
      '<div class="rin"><button class="pick" type="button"><span class="slv"><i class="peek"></i><img alt="" draggable="false"></span><span class="tx"><b></b><span></span></span></button><button class="ib more" type="button"><svg><use href="#m-more"/></svg></button></div><div class="drawer"><button class="pill pn" type="button"><svg><use href="#m-after"/></svg><span></span></button><a class="pill nt" target="_blank" rel="noopener"><svg><use href="#m-out"/></svg><span>Open on NetEase</span></a></div>';
    el.querySelector(".pick").addEventListener("click", () => pick(el));
    el.querySelector(".more").addEventListener("click", () => toggleDrawer(el.row));
    el.querySelector(".pn").addEventListener("click", () => {
      const k = order.indexOf(el.index, at + 1);
      if (k > 0) order.splice(k, 1);
      order.splice(at + 1, 0, el.index);
      el.querySelector(".pn span").textContent = "Plays next";
      el.querySelector(".pn use").setAttribute("href", "#m-done");
      placeSleeves();
      window.setTimeout(closeDrawer, 1100);
    });
    el.querySelector(".nt").addEventListener("click", () => window.setTimeout(closeDrawer, 300));
    bed.append(el);
    pool.push(el);
    return el;
  };
  /* the words that were searched for are picked out */
  const write = (el, text) => {
    const i = term ? text.toLowerCase().indexOf(term) : -1;
    if (i < 0) {
      el.textContent = text;
      return;
    }
    const mark = document.createElement("mark");
    mark.textContent = text.slice(i, i + term.length);
    el.replaceChildren(text.slice(0, i), mark, text.slice(i + term.length));
  };
  const fill = (el) => {
    const s = songs[el.index];
    el.classList.toggle("cur", el.index === order[at]);
    el.classList.toggle("wait", !s);
    const image = el.querySelector("img");
    const [name, artist] = [el.querySelector(".tx b"), el.querySelector(".tx span")];
    if (!s) {
      image.removeAttribute("src");
      name.textContent = artist.textContent = "";
      return;
    }
    if (s.pic) image.src = cover(s, 100);
    else image.removeAttribute("src");
    write(name, s.name);
    write(artist, s.artist);
    el.querySelector(".more").setAttribute("aria-label", `More for ${s.name}`);
    const id = /[?&]id=(\d+)/.exec(s.url || "")?.[1];
    el.querySelector(".nt").href = `https://music.163.com/#/song?id=${id || ""}`;
    el.querySelector(".pn span").textContent = "Play next";
    el.querySelector(".pn use").setAttribute("href", "#m-after");
  };
  function drawRows(again) {
    if (root.dataset.state !== "open" || !songs.length) return;
    rowH = G.phone ? 62 : 52;
    const n = total();
    const first = Math.max(0, Math.floor(list.scrollTop / rowH) - 2);
    const need = Math.ceil((list.clientHeight || 400) / rowH) + 5;
    bed.style.height = `${n * rowH + (open >= 0 ? drawer() : 0) + 20}px`;
    while (pool.length < need) makeRow();
    const used = new Set();
    for (let i = first; i < Math.min(n, first + need); i += 1) {
      const el = pool[i % pool.length];
      const index = found ? found[i] : i;
      used.add(el);
      if (el.row !== i || el.index !== index || again) {
        Object.assign(el, { row: i, index });
        fill(el);
      }
      el.style.display = "";
      el.style.top = `${i * rowH}px`;
      el.style.translate = `0 ${open >= 0 && i > open ? drawer() : 0}px`;
      el.classList.toggle("open", i === open);
    }
    pool.forEach((el) => {
      if (used.has(el)) return;
      el.style.display = "none";
      el.row = -1;
    });
    if (!found && first + need > songs.length - 20) load().catch(() => {});
  }
  list.addEventListener("scroll", () => drawRows(), { passive: true });
  const markRow = () => pool.forEach((el) => el.classList.toggle("cur", el.index === order[at]));
  let sliding = 0;
  const slide = () => {
    bed.classList.add("sliding");
    window.clearTimeout(sliding);
    sliding = window.setTimeout(() => bed.classList.remove("sliding"), 380);
  };
  const toggleDrawer = (i) => {
    slide();
    open = open === i ? -1 : i;
    void bed.offsetTop;
    drawRows();
    const under_ = (i + 1) * rowH + drawer() + 20 - list.scrollTop - list.clientHeight;
    if (open >= 0 && under_ > 0) list.scrollBy({ top: under_ + 10, behavior: "smooth" });
  };
  function closeDrawer() {
    if (open < 0) return;
    slide();
    open = -1;
    drawRows();
  }
  /* playing from the list moves the place in the order: the sleeves show what follows there */
  const pick = (el) => {
    if (el.index === order[at]) {
      if (audio.src) press();
      else go(at);
      return;
    }
    closeDrawer();
    let k = order.indexOf(el.index, at + 1);
    if (k < 0) k = order.indexOf(el.index);
    lastAt = k - Math.sign(k - at);
    go(k);
  };

  /* a search goes through the whole playlist, page after page */
  function search() {
    term = field.value.trim().toLowerCase();
    field.parentElement.toggleAttribute("data-has", Boolean(field.value));
    found = term ? songs.flatMap((s, i) => (`${s.name} ${s.artist}`.toLowerCase().includes(term) ? [i] : [])) : null;
    const none = Boolean(found) && !found.length;
    $(".songs").toggleAttribute("data-none", none);
    $(".songs__none").textContent = none ? (whole ? `No song matches “${field.value.trim()}”.` : "Searching") : "";
    drawRows(true);
    if (term && !whole && !loading) load(200).catch(() => {});
  }
  field.addEventListener("input", () => {
    open = -1;
    list.scrollTop = 0;
    search();
  });
  $(".clear").addEventListener("click", () => {
    field.value = "";
    field.dispatchEvent(new Event("input"));
    field.focus();
  });

  /* ---- volume opens inside its own row ---- */
  const tools = $(".tools");
  let volumeTimer = 0;
  function closeVolume() {
    tools.removeAttribute("data-vol");
    $(".vol").setAttribute("aria-expanded", "false");
  }
  tools.addEventListener("pointerleave", () => (volumeTimer = window.setTimeout(closeVolume, 900)));
  tools.addEventListener("pointerenter", () => window.clearTimeout(volumeTimer));

  /* --------------------------------------------------------------- wiring */
  const acts = {
    play: press,
    next: () => go(at + 1, "next"),
    previous: () => (time() > 4 ? seek(0) : go(at - 1, "previous")),
    open: () => songs.length && !root.hasAttribute("data-fail") && pose("open"),
    rest: () => pose("rest"),
    off: leave,
    retry: call,
    list: () => show(root.dataset.view === "list" ? "now" : "list"),
    volume: () => $(".vol").setAttribute("aria-expanded", String(tools.toggleAttribute("data-vol"))),
    lyrics() {
      if (root.dataset.view === "list") {
        show("now");
        if (wanted) return;
      }
      wanted = !wanted;
      if (!still.matches) $(".now").animate([{ opacity: 1 }, { opacity: 0, offset: 0.4 }, { opacity: 0, offset: 0.41, translate: "0 10px" }, { opacity: 1, translate: "0 0" }], { duration: 480, easing: "ease" });
      window.setTimeout(() => {
        bare();
        seatLyrics(false);
      }, still.matches ? 0 : 190);
      slipLine();
    }
  };
  root.addEventListener("click", (event) => {
    const act = event.target.closest("[data-act]")?.dataset.act;
    if (act) acts[act]();
  });
  /* over the deck the wheel reads ahead in the lyrics; the page stays where it is */
  deck.addEventListener(
    "wheel",
    (event) => {
      if (event.target.closest(".songs__list")) return;
      event.preventDefault();
      if (!event.target.closest(".now") || !sung() || !wanted) return;
      pushed = clamp(pushed - event.deltaY, -lyricList.offsetHeight, lyricList.offsetHeight);
      seatLyrics();
    },
    { passive: false }
  );
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && root.dataset.state === "open" && !document.querySelector("dialog[open]")) {
      if (open >= 0) closeDrawer();
      else if (field.value && document.activeElement === field) $(".clear").click();
      else if (root.dataset.view === "list") show("now");
      else {
        pose("rest");
        $(".stxt").focus({ preventScroll: true });
      }
    }
    if (event.key === " " && root.contains(document.activeElement) && !/^(INPUT|BUTTON|A)$/.test(document.activeElement.tagName)) {
      event.preventDefault();
      press();
    }
  });
  /* a press on the page makes it small again */
  document.addEventListener("pointerdown", (event) => {
    if (root.dataset.state !== "open" || root.contains(event.target) || toggle.contains(event.target)) return;
    pose("rest");
  });
  $$(".ib[aria-label]").forEach((b) => (b.title = b.getAttribute("aria-label")));

  if ("mediaSession" in navigator) {
    const on = (name, act) => {
      try {
        navigator.mediaSession.setActionHandler(name, act);
      } catch (error) {
        /* not every browser knows every key */
      }
    };
    on("play", press);
    on("pause", press);
    on("nexttrack", acts.next);
    on("previoustrack", acts.previous);
    on("seekto", (d) => seek(d.seekTime));
  }

  let resized = 0;
  const again = () => {
    window.cancelAnimationFrame(resized);
    stopWarm?.();
    resized = window.requestAnimationFrame(() => root.dataset.state !== "off" && measure());
  };
  window.addEventListener("resize", again);
  small.addEventListener("change", again);
  document.addEventListener("site:content", () => stopWarm?.());
  document.addEventListener("site:content", () => G.phone && root.dataset.state === "open" && pose("rest"));

  /* The first time any of this is drawn, the graphics card needs a moment to get ready, and
     the picture would stand still just when the disc should roll. So motion.js has the
     whole thing played once while nothing else happens: open, change the disc, show the
     list, close. All that is let through is the lowest row of pixels of the window, and the
     player is moved so that this row passes through every part of it: what never comes into
     sight is never drawn. */
  window.SiteMusic = {
    /* true once it has been played through, or is no longer needed */
    async warm() {
      if (root.dataset.state !== "off" || songs.length || stopWarm) return true;
      /* real pictures of the real sizes: enlarging one is other work than shrinking one */
      const [tiny, dot] = [14, 600].map((size) => {
        const sheet = Object.assign(document.createElement("canvas"), { width: size, height: size });
        const ink = sheet.getContext("2d");
        ink.fillStyle = "rgba(190, 205, 240, 0.8)";
        ink.fillRect(size * 0.1, 0, size * 0.8, size);
        return sheet.toDataURL();
      });
      const letters = "音楽 音乐 ア Aa"; // the first Chinese and Japanese ones take a while, too
      const model = () => {
        const el = makePlate(null);
        el.className = "plate";
        el.querySelector(".art").style.backgroundImage = `url("${dot}")`;
        el.querySelector(".refr").style.backgroundImage = `url("${tiny}")`;
        return el;
      };
      const plate_ = model();
      const next_ = model();
      const li = document.createElement("li");
      li.className = "on";
      li.innerHTML = "<button></button>";
      li.firstElementChild.append(lyricRow(letters), lyricRow(""));
      let through = false;
      const hands = ["pointerdown", "wheel", "keydown"]; // whoever does anything comes first
      const stop = () => stopWarm?.();
      hands.forEach((name) => window.addEventListener(name, stop, { capture: true, passive: true }));
      stopWarm = () => {
        stopWarm = null;
        hands.forEach((name) => window.removeEventListener(name, stop, { capture: true }));
        Object.assign(root.dataset, { state: "off", view: "now" });
        ["data-clear", "data-shelf", "data-busy"].forEach((name) => root.removeAttribute(name));
        [plate_, next_, li].forEach((el) => el.remove());
        $$(".tint").forEach((el) => {
          el.classList.remove("on");
          el.style.backgroundImage = "";
        });
        racked.forEach((el) => el.classList.add("gone"));
        pool.forEach((el) => {
          el.style.display = "none";
          Object.assign(el, { row: -1, index: -1 });
        });
        [".meta h2", ".meta p", ".fit i", ".s2"].forEach((name) => $(name).replaceChildren());
        rateText.textContent = timeText.textContent = "";
        slipSaid = null;
        Object.assign(root.style, { top: "", bottom: "", clip: "" });
        css("--T", "0ms");
        posture();
        void disc.offsetTop;
        /* nothing may still be on its way when the window opens again: it would be seen */
        root.getAnimations({ subtree: true }).forEach((run) => run instanceof window.CSSAnimation || run.cancel());
        root.inert = false;
        root.classList.remove("is-warming");
      };
      root.classList.add("is-warming");
      root.inert = true;
      measure();
      [".meta h2", ".meta p", ".fit i"].forEach((name) => ($(name).textContent = letters));
      [rateText.textContent, timeText.textContent] = ["FLAC 1024 kbps", "0:00 / 3:45"];
      $(".s2").innerHTML = `<span>${letters}</span>`;
      lyricList.append(li);
      plates.append(plate_);
      while (pool.length < 14) makeRow();
      pool.forEach((el, k) => {
        Object.assign(el.style, { display: "", top: `${k * 52}px` });
        el.querySelector("img").src = dot;
        el.querySelectorAll(".tx > *").forEach((x) => (x.textContent = letters));
      });
      racked.slice(0, 5).forEach((el, k) => {
        el.classList.remove("gone");
        el.querySelector("img").src = dot;
        el.style.transform = `translate(${G.shelfX + k * G.gapX}px, ${G.shelfY}px)`;
      });
      const show_ = async (state_, view, ms) => {
        if (!stopWarm) return;
        const let_ = (at_) => {
          const row = clamp(Math.round(at_), 1, G.H - 2);
          const down = G.H - 1 - row;
          Object.assign(root.style, { top: `${down}px`, bottom: `${-down}px`, clip: `rect(${row}px, ${G.W}px, ${row + 1}px, 0px)` });
        };
        const middle = state_ === "open" ? G.oy : G.ry;
        let_(middle);
        css("--T", `${ms}ms`);
        Object.assign(root.dataset, { state: state_, view, disc: state_ === "open" ? "big" : "small" });
        scale();
        $$(".tint").forEach((el) => {
          el.style.backgroundImage = `url("${tiny}")`;
          el.classList.toggle("on");
        });
        await wait(ms + 40);
        const bottom = G.phone ? G.H : G.oy + G.dh / 2;
        const rows = state_ === "rest" ? [G.ry + 18] : [G.phone ? 30 : G.shelfY + 26, G.oy - G.R + 14, middle + G.R - 20, bottom - 34, bottom - G.keys - 30 || bottom - 130, middle];
        for (const at_ of rows) {
          if (!stopWarm) return;
          let_(at_);
          await wait(70);
        }
      };
      root.setAttribute("data-busy", "");
      await show_("rest", "now", 260);
      root.removeAttribute("data-busy");
      root.setAttribute("data-shelf", "");
      const opened = show_("open", "now", 360);
      if (stopWarm) {
        light = [li.querySelector(".lit").animate([{ transform: "translateX(-100%)" }, { transform: "none" }], 400)];
        await wait(120);
        plates.append(next_);
        plate_.animate([{ translate: "0 0" }, { translate: "-100% 0" }], 300);
        next_.animate([{ translate: "100% 0" }, { translate: "0 0" }], 300);
        next_.querySelector(".roll").animate([{ rotate: "120deg" }, { rotate: "0deg" }], 300);
      }
      await opened;
      if (stopWarm) root.setAttribute("data-clear", "");
      await wait(340);
      await show_("open", "list", 200);
      through = Boolean(stopWarm);
      stop();
      return through;
    }
  };
  posture();
})();
