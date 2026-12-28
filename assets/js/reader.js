/* reader.js: the paper, page by page, where the browser cannot show a PDF inside a page
   (phones and tablets; a computer uses its own viewer, see overlay.js).

   PDF.js draws the pages. It is fetched when a paper is opened for reading, not before.
   Of a large file only the parts that are looked at are fetched, and only pages near the
   window are kept drawn. Two fingers or a double tap enlarge. */
(() => {
  const here = new URL("../vendor/pdfjs/", document.currentScript.src);
  const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
  const PART = 1 << 18;
  let library = null;

  const warm = () => {
    library ||= import(new URL("pdf.min.js", here).href).then(
      (lib) => {
        lib.GlobalWorkerOptions.workerSrc = new URL("pdf.worker.min.js", here).href;
        return lib;
      },
      (error) => {
        library = null;
        throw error;
      }
    );
    return library;
  };

  const piece = async (url, from, to) => {
    const response = await fetch(url, { headers: { Range: `bytes=${from}-${to - 1}` } });
    if (response.status !== 206) throw new Error(`HTTP ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
  };

  const sourceOf = async (lib, url, lost) => {
    try {
      const head = await fetch(url, { method: "HEAD" });
      const size = Number(head.headers.get("content-length"));
      if (head.ok && size > 4 * PART) {
        const range = new lib.PDFDataRangeTransport(size, await piece(url, 0, PART));
        range.requestDataRange = (from, to) =>
          piece(url, from, to)
            .catch(() => piece(url, from, to))
            .then((data) => range.onDataRange(from, data), lost);
        return { range, rangeChunkSize: PART, disableAutoFetch: true, disableStream: true };
      }
    } catch (error) {
      /* no parts to be had: then all of it */
    }
    return { url };
  };

  /* fills the scrolling element `room`; returns { close } */
  const open = (room, url, { ready, lost }) => {
    const strip = Object.assign(document.createElement("div"), { className: "pdf" });
    const cards = [];
    let task = null;
    let file = null;
    let gone = false;
    let zoom = 1;
    room.append(strip);

    const fail = (error) => {
      if (gone) return;
      console.warn(error);
      lost();
    };

    /* ---- one page: drawn as sharp as it is shown, let go when it is far away ---- */
    const draw = async (card) => {
      const wide = Math.round(strip.clientWidth * Math.min(window.devicePixelRatio || 1, 3));
      if (gone || !card.near || card.wide === wide || card.busy === wide) return;
      card.busy = wide;
      card.work?.cancel();
      try {
        const page = await file.getPage(card.n);
        const full = page.getViewport({ scale: 1 });
        card.box.style.aspectRatio = `${full.width} / ${full.height}`;
        const scale = Math.min(wide / full.width, Math.sqrt(9e6 / (full.width * full.height))); // phones have little room for pictures
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement("canvas");
        [canvas.width, canvas.height] = [Math.round(viewport.width), Math.round(viewport.height)];
        card.work = page.render({ canvasContext: canvas.getContext("2d", { alpha: false }), viewport });
        await card.work.promise;
        if (gone || !card.near || card.busy !== wide) return;
        drop(card);
        card.wide = wide;
        card.box.append(canvas);
        if (card.n === 1) ready();
      } catch (error) {
        if (error?.name !== "RenderingCancelledException") fail(error);
      } finally {
        if (card.busy === wide) card.busy = 0;
      }
    };
    const drop = (card) => {
      const old = card.box.firstChild;
      if (old) [old.width, old.height] = [0, 0]; // Safari frees the memory only then
      old?.remove();
      card.wide = 0;
    };
    const eye = new IntersectionObserver(
      (entries) =>
        entries.forEach((entry) => {
          const card = cards[entry.target.dataset.n - 1];
          card.near = entry.isIntersecting;
          if (card.near) draw(card);
          else if (!card.busy) drop(card);
        }),
      { root: room, rootMargin: "90% 0px" }
    );

    /* ---- enlarge: the point under the fingers stays under them ---- */
    let later = 0;
    const enlarge = (to, x, y) => {
      const next = clamp(to, 1, 4);
      const r = room.getBoundingClientRect();
      const [left, top] = [x - r.left, y - r.top];
      const k = next / zoom;
      const at = [(room.scrollLeft + left) * k - left, (room.scrollTop + top) * k - top];
      zoom = next;
      strip.style.width = `${zoom * 100}%`;
      [room.scrollLeft, room.scrollTop] = at;
      window.clearTimeout(later);
      later = window.setTimeout(() => cards.forEach(draw), 160);
    };
    let pinch = null;
    let tap = null;
    let begun = null;
    const middle = ([a, b]) => ({ x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2, far: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) });
    const glide = (to, x, y) => {
      const [from, start] = [zoom, performance.now()];
      const step = (now) => {
        const t = clamp((now - start) / 240, 0, 1);
        enlarge(from * (to / from) ** (1 - (1 - t) ** 3), x, y);
        if (t < 1 && !gone) window.requestAnimationFrame(step);
      };
      window.requestAnimationFrame(step);
    };
    const on = {
      touchstart: (event) => {
        if (event.touches.length === 2) {
          pinch = { ...middle(event.touches), zoom };
          begun = tap = null;
        } else if (event.touches.length === 1) begun = { x: event.touches[0].clientX, y: event.touches[0].clientY, t: event.timeStamp };
      },
      touchmove: (event) => {
        if (!pinch || event.touches.length < 2) return;
        event.preventDefault();
        const now = middle(event.touches);
        room.scrollLeft -= now.x - pinch.x;
        room.scrollTop -= now.y - pinch.y;
        [pinch.x, pinch.y] = [now.x, now.y];
        enlarge((pinch.zoom * now.far) / pinch.far, now.x, now.y);
      },
      touchend: (event) => {
        if (event.touches.length < 2) pinch = null;
        const end = event.changedTouches[0];
        if (!begun || event.touches.length || Math.hypot(end.clientX - begun.x, end.clientY - begun.y) > 10 || event.timeStamp - begun.t > 250) return;
        if (tap && event.timeStamp - tap.t < 320 && Math.hypot(end.clientX - tap.x, end.clientY - tap.y) < 30) {
          event.preventDefault();
          tap = null;
          glide(zoom > 1.2 ? 1 : 2, end.clientX, end.clientY);
        } else tap = { x: end.clientX, y: end.clientY, t: event.timeStamp };
      },
      gesturestart: (event) => event.preventDefault() // Safari would enlarge the whole site
    };
    Object.entries(on).forEach(([name, act]) => room.addEventListener(name, act, { passive: false }));
    const size = new ResizeObserver(() => cards.forEach(draw));

    (async () => {
      const lib = await warm();
      const source = await sourceOf(lib, url, fail);
      if (gone) return;
      task = lib.getDocument({ ...source, isEvalSupported: false });
      file = await task.promise;
      const first = (await file.getPage(1)).getViewport({ scale: 1 });
      if (gone) return;
      for (let n = 1; n <= file.numPages; n += 1) {
        const box = document.createElement("div");
        box.dataset.n = n;
        box.style.aspectRatio = `${first.width} / ${first.height}`;
        cards.push({ n, box, near: false, wide: 0, busy: 0 });
        strip.append(box);
        eye.observe(box);
      }
      size.observe(room);
    })().catch(fail);

    return {
      close() {
        gone = true;
        eye.disconnect();
        size.disconnect();
        window.clearTimeout(later);
        Object.entries(on).forEach(([name, act]) => room.removeEventListener(name, act));
        cards.forEach(drop);
        strip.remove();
        task?.destroy();
      }
    };
  };

  window.SiteReader = { warm: () => warm().catch(() => {}), open };
})();
