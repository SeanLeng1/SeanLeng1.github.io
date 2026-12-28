/* site.js: page changes without reloads, so that music never stops, and the year
   filter of the publications page. */
(() => {
  const content = document.getElementById("content");
  const navMenu = document.querySelector("[data-nav-menu]");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let isNavigating = false;
  let currentPath = "";
  const routeCache = new Map();

  const normalizePath = (value) => {
    const url = new URL(value, window.location.origin);
    let path = url.pathname.replace(/index\.html$/, "");
    if (!path.endsWith("/")) path += "/";
    return path || "/";
  };

  /* every page linked from the header is swapped in place */
  const internalRoutes = () =>
    new Set(["/", ...Array.from(navMenu?.querySelectorAll("a[href]") || [], (a) => normalizePath(a.href))]);

  const shouldPrefetchInternalRoutes = () => {
    const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (!connection) return true;
    if (connection.saveData) return false;
    return !/(^|-)2g$/.test(connection.effectiveType || "");
  };

  /* Year filter, built from whatever years the bibliography produced. */
  const initYears = () => {
    const bar = document.querySelector("[data-years]");
    const archive = document.querySelector("[data-archive]");
    const heads = Array.from(document.querySelectorAll("[data-archive] > h2"));
    if (!bar || !heads.length) return;

    /* jekyll-scholar prints h2, ol, h2, ol. Each pair gets a box. All years together
       are one unbroken wall of small covers; a single year is shown larger. */
    const groups = heads.map((h2) => {
      const section = document.createElement("section");
      section.className = "year";
      const list = h2.nextElementSibling;
      h2.replaceWith(section);
      section.append(h2, ...(list ? [list] : []));
      return { year: h2.textContent.trim(), section };
    });
    if (groups.length < 2) return;
    const buttons = ["All", ...groups.map((g) => g.year)].map((label, i) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.setAttribute("aria-pressed", String(i === 0));
      return button;
    });

    /* The drop lies under the labels; a white copy of the labels lies over it, cut to
       its outline, so every figure changes colour exactly where the drop passes. */
    const ink = document.createElement("span");
    ink.className = "years__ink";
    ink.setAttribute("aria-hidden", "true");
    buttons.forEach((button) => ink.append(Object.assign(document.createElement("span"), { textContent: button.textContent })));
    let at = 0;
    const slide = (button) => {
      const left = button.offsetLeft;
      bar.classList.toggle("to-right", left > at);
      bar.classList.toggle("to-left", left < at);
      at = left;
      bar.style.setProperty("--l", `${left}px`);
      bar.style.setProperty("--r", `${bar.clientWidth - left - button.offsetWidth}px`);
    };

    buttons.forEach((button, i) =>
      button.addEventListener("click", () => {
        buttons.forEach((b) => b.setAttribute("aria-pressed", String(b === button)));
        slide(button);
        const apply = () => {
          groups.forEach((g, n) => (g.section.hidden = i > 0 && n !== i - 1));
          archive.dataset.view = i ? "year" : "all";
        };
        window.SiteMotion.sift(apply);
      })
    );

    bar.replaceChildren(...buttons, ink);
    bar.hidden = false;
    slide(buttons[0]);
    document.fonts.ready.then(() => slide(buttons.find((b) => b.getAttribute("aria-pressed") === "true")));
  };

  const fetchRouteHtml = async (url) => {
    const path = normalizePath(url);
    const cached = routeCache.get(path);
    if (cached) return cached;

    const request = fetch(path, { headers: { "X-Requested-With": "XMLHttpRequest" } })
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.text();
      })
      .catch((error) => {
        routeCache.delete(path);
        throw error;
      });

    routeCache.set(path, request);
    return request;
  };

  /* The pictures at the top of a page are there before the page comes, or its cards would
     arrive blank. */
  const kept = new Map();
  const parse = (html) => new DOMParser().parseFromString(html, "text/html");
  const firstPictures = (doc) => Array.from(doc.querySelectorAll("#content img[src]")).slice(0, 8);
  const picturesReady = (doc) =>
    Promise.all(
      firstPictures(doc).map((img) => {
        const src = img.getAttribute("src");
        if (!kept.has(src)) {
          const image = new Image();
          image.src = src;
          kept.set(src, { image, done: image.decode().catch(() => {}) });
        }
        return kept.get(src).done;
      })
    );

  const scheduleInternalRoutePrefetch = () => {
    if (!shouldPrefetchInternalRoutes()) return;
    const run = () => {
      const current = normalizePath(window.location.href);
      internalRoutes().forEach((path) => path !== current && fetchRouteHtml(path).then((html) => picturesReady(parse(html))).catch(() => {}));
    };
    if ("requestIdleCallback" in window) window.requestIdleCallback(run, { timeout: 1500 });
    else window.setTimeout(run, 900);
  };

  const shouldHandleInternalNavigation = (link, event) => {
    if (!link || !content) return false;
    if (event.defaultPrevented) return false;
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
    if (link.target === "_blank" || link.hasAttribute("download")) return false;

    const url = new URL(link.href, window.location.href);
    if (url.origin !== window.location.origin) return false;
    return internalRoutes().has(normalizePath(url.href));
  };

  const updateHeadFromDocument = (doc, url) => {
    if (doc.title) document.title = doc.title;

    const selectors = [
      ["meta[name='description']", "content"],
      ["meta[property='og:title']", "content"],
      ["meta[property='og:description']", "content"],
      ["meta[property='og:url']", "content"],
      ["link[rel='canonical']", "href"]
    ];

    selectors.forEach(([selector, attribute]) => {
      const next = doc.querySelector(selector);
      const current = document.querySelector(selector);
      if (!next || !current) return;

      if (selector === "meta[property='og:url']") {
        current.setAttribute(attribute, new URL(url, window.location.origin).href);
        return;
      }

      current.setAttribute(attribute, next.getAttribute(attribute) || "");
    });
  };

  const glideTo = (top) =>
    window.scrollTo({ top, behavior: reduceMotion.matches ? "instant" : "smooth" });

  const hashTop = (hash) => {
    const target = hash.length > 1 && document.getElementById(decodeURIComponent(hash.slice(1)));
    if (!target) return 0;
    const header = document.querySelector("[data-header]")?.offsetHeight || 0;
    return target.getBoundingClientRect().top + window.scrollY - header;
  };

  const rememberScroll = () => history.replaceState({ ...history.state, y: window.scrollY }, "");

  const navigate = async (href, { push = true, y = null } = {}) => {
    if (isNavigating) return;
    const url = new URL(href, window.location.href);

    /* same page: glide to the section, or back to the top */
    if (push && normalizePath(url.href) === normalizePath(window.location.href)) {
      if (url.href !== window.location.href) {
        rememberScroll();
        history.pushState({}, "", url.href);
      }
      glideTo(hashTop(url.hash));
      return;
    }

    isNavigating = true;
    try {
      const doc = parse(await fetchRouteHtml(url.href));
      await Promise.race([picturesReady(doc), new Promise((done) => window.setTimeout(done, 160))]);
      firstPictures(doc).forEach((img) => Object.assign(img, { loading: "eager", decoding: "sync" }));
      const nextContent = doc.querySelector("#content");
      const nextNav = doc.querySelector("[data-nav-menu]");
      if (!nextContent) throw new Error("Unable to locate #content in fetched page.");

      const swap = () => {
        if (push) {
          rememberScroll();
          history.pushState({}, "", url.href);
        }
        /* the links stay, so that the drop can run from one to the other */
        nextNav?.querySelectorAll("a").forEach((next, i) => {
          const link = navMenu?.querySelectorAll("a")[i];
          if (next.hasAttribute("aria-current")) link?.setAttribute("aria-current", "page");
          else link?.removeAttribute("aria-current");
        });
        content.replaceChildren(...nextContent.childNodes);
        updateHeadFromDocument(doc, url.href);
        currentPath = normalizePath(url.href);
        initYears();
        window.scrollTo({ top: 0, behavior: "instant" });
        document.dispatchEvent(new CustomEvent("site:content"));
        window.SiteMotion.rebuild(); // gives the page its full height before going back to a place on it
        window.scrollTo({ top: y ?? hashTop(url.hash), behavior: "instant" });
      };
      await window.SiteMotion.travel(swap);
      scheduleInternalRoutePrefetch();
    } catch (error) {
      console.error(error);
      window.location.href = url.href;
    } finally {
      isNavigating = false;
    }
  };

  currentPath = normalizePath(window.location.href);
  initYears();
  scheduleInternalRoutePrefetch();

  document.addEventListener("click", (event) => {
    const link = event.target.closest("a[href]");
    if (link && shouldHandleInternalNavigation(link, event)) {
      event.preventDefault();
      navigate(link.href);
      return;
    }
  });

  window.addEventListener("popstate", (event) => {
    const next = normalizePath(window.location.href);
    if (next === currentPath || !internalRoutes().has(next)) return;
    navigate(window.location.href, { push: false, y: event.state?.y ?? null });
  });
})();
