/* globe.js: where visitors come from, on the small glass globe beside the name.

   It has a canvas of its own and only works while it is on screen; it also rests
   while the page scrolls, so scrolling has the machine to itself.
   Live counts come from the worker in globe-worker/. Until they arrive, or if
   they do not, the places in _data/profile.yml are shown. */
(() => {
  const still = window.matchMedia("(prefers-reduced-motion: reduce)");
  const api = document.querySelector('meta[name="visitor-globe-api"]')?.content?.trim();
  const TILT = 0.36; // looking down on the northern half

  const toXYZ = (lat, lng) => {
    const a = (lat * Math.PI) / 180;
    const o = (lng * Math.PI) / 180;
    return [Math.cos(a) * Math.cos(o), Math.sin(a), -Math.cos(a) * Math.sin(o)];
  };

  /* ---- the map: red is land, green a place ---- */
  const map = document.createElement("canvas");
  map.width = 1024;
  map.height = 512;
  const pen = map.getContext("2d");
  const X = (lng) => ((lng + 180) / 360) * map.width;
  const Y = (lat) => ((90 - lat) / 180) * map.height;

  /* The coast comes in pieces; put those that share an end together, so that every
     continent is one closed outline. */
  const outlines = (() => {
    const same = (p, q) => p[0] === q[0] && p[1] === q[1];
    const done = [];
    const loose = [];
    (window.WORLD_COAST || []).forEach((line) => (same(line[0], line.at(-1)) ? done : loose).push(line.slice()));
    while (loose.length) {
      let chain = loose.pop();
      for (let i = 0; i < loose.length; i += 1) {
        const next = loose[i];
        if (same(next[0], chain.at(-1))) chain = chain.concat(next.slice(1));
        else if (same(next.at(-1), chain.at(-1))) chain = chain.concat(next.reverse().slice(1));
        else if (same(next.at(-1), chain[0])) chain = next.concat(chain.slice(1));
        else if (same(next[0], chain[0])) chain = next.reverse().concat(chain.slice(1));
        else continue;
        loose.splice(i, 1);
        i = -1;
      }
      done.push(chain);
    }
    /* what ends at the edge of the map runs a little past it, so no notch is left there */
    return done.map((line) => line.map(([lat, lng]) => [X(Math.abs(lng) >= 180 ? lng * 1.02 : lng), Y(lat)]));
  })();

  const drawMap = (places) => {
    pen.globalCompositeOperation = "source-over";
    pen.fillStyle = "#000";
    pen.fillRect(0, 0, map.width, map.height);
    pen.fillStyle = "#f00";
    outlines.forEach((line) => {
      const first = line[0];
      const end = line.at(-1);
      pen.beginPath();
      if (Math.abs(first[0] - end[0]) > map.width / 2) {
        /* Antarctica runs from edge to edge: close it along the bottom */
        [...line, [end[0], map.height], [first[0], map.height]].forEach(([x, y]) => pen.lineTo(x, y));
      } else {
        /* through the midpoints, which rounds off the coarse outline */
        const n = line.length;
        const mid = (i) => [0, 1].map((c) => (line[i % n][c] + line[(i + 1) % n][c]) / 2);
        pen.moveTo(...mid(0));
        for (let i = 1; i <= n; i += 1) pen.quadraticCurveTo(...line[i % n], ...mid(i));
      }
      pen.closePath();
      pen.fill();
    });
    pen.globalCompositeOperation = "lighter";
    places.forEach((m) => {
      const size = (1.9 + m.weight * 0.3) * (map.width / 360);
      pen.save();
      pen.translate(X(m.lng), Y(m.lat));
      pen.scale(1 / Math.max(Math.cos((m.lat * Math.PI) / 180), 0.15), 1);
      pen.fillStyle = "#0f0";
      pen.beginPath();
      pen.arc(0, 0, size, 0, Math.PI * 2);
      pen.fill();
      pen.restore();
    });
    stale = true;
    wake();
  };

  /* ---- the ball ---- */
  const BALL = `precision highp float;
    uniform float uSize;uniform mat3 uTurn;uniform sampler2D uMap;
    vec3 at(vec3 v){
      vec3 w=uTurn*v;
      return texture2D(uMap,vec2(atan(-w.z,w.x)/6.2831853+.5,.5-asin(clamp(w.y,-1.,1.))/3.1415927)).rgb;
    }
    vec4 ball(vec2 px){
      vec2 d=px/uSize*2.-1.;
      float r=length(d);
      if(r>=1.)return vec4(0.);
      float z=sqrt(max(1.-r*r,0.));
      vec3 n=vec3(d,z);
      float lit=dot(n,normalize(vec3(-.55,.72,.62)));
      vec3 c=mix(vec3(.13,.33,.87),vec3(.42,.68,1.),smoothstep(-.5,.95,lit));
      c+=vec3(.35,.5,.45)*pow(max(dot(normalize(d+1e-4),vec2(.6,-.8)),0.),3.)*smoothstep(.45,1.,r)*.7; /* light gathered on the far side */
      c=mix(c,c*vec3(.72,.8,.92),at(vec3(d,-z)).r*.55);                    /* the other side shows through */
      vec3 m=at(n);
      c=mix(c,mix(vec3(.74,.85,1.),vec3(1.),smoothstep(-.3,.6,lit)),smoothstep(.3,.7,m.r)*.94);
      c=mix(c,vec3(.95,.30,.17),smoothstep(.35,.65,m.g));
      c=mix(c,vec3(.92,.97,1.),pow(1.-z,2.6)*.6);
      vec2 h=d-vec2(-.42,.56);h=vec2(h.x*.78+h.y*.62,h.y*.78-h.x*.62);
      c+=(1.-c)*exp(-(h.x*h.x*20.+h.y*h.y*70.))*.75;
      return vec4(min(c,1.),1.);
    }
    void main(){
      /* nine looks per pixel: the coast is finer than the screen */
      vec4 sum=vec4(0.);
      for(int i=0;i<3;i++)for(int j=0;j<3;j++)sum+=ball(gl_FragCoord.xy+(vec2(float(i),float(j))-1.)/3.);
      gl_FragColor=sum/9.;
    }`;

  let canvas = null; // kept when the page changes, so it is only set up once
  let gl = null;
  let ball = null;
  let stale = true;
  let turn = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  let tip = null;
  let places = [];
  let live = null;
  let yaw = 0;
  let pitch = 0;
  let spinX = 0;
  let spinY = 0;
  let drag = null;
  let restUntil = 0;
  let pointed = null;
  let label = null;
  let seen = false;
  let raf = 0;
  let last = 0;

  const view = ([x, y, z]) => [
    turn[0] * x + turn[1] * y + turn[2] * z,
    turn[3] * x + turn[4] * y + turn[5] * z,
    turn[6] * x + turn[7] * y + turn[8] * z
  ];

  const frame = (now) => {
    raf = 0;
    if (!ball || !seen || !canvas.isConnected || gl.isContextLost()) return;
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    if (!drag) {
      yaw += spinX;
      pitch += spinY;
      spinX *= 0.94;
      spinY *= 0.94;
      pitch *= 0.985; // it rights itself
      if (!still.matches && !pointed && now > restUntil) yaw += dt * 0.12;
    }
    const [cr, sr] = [Math.cos(yaw), Math.sin(yaw)];
    const [ct, st] = [Math.cos(TILT + pitch), Math.sin(TILT + pitch)];
    /* rows of the turn from globe to view, which read column by column undo it */
    turn = [cr, 0, sr, sr * st, ct, -cr * st, -sr * ct, st, cr * ct];

    if (stale) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, map);
      stale = false;
    }
    gl.uniform1f(ball.at.uSize, canvas.width);
    gl.uniformMatrix3fv(ball.at.uTurn, false, turn);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    placeTip();
    if (!still.matches || drag || Math.abs(spinX) + Math.abs(spinY) > 0.0004) raf = window.requestAnimationFrame(frame);
  };

  /* resting while the page scrolls, while a window is open over it, and off screen */
  let scrolling = 0;
  const wake = () => {
    if (raf || scrolling || !seen || document.hidden || document.querySelector("dialog[open]")) return;
    last = performance.now();
    raf = window.requestAnimationFrame(frame);
  };
  const rest = () => {
    window.cancelAnimationFrame(raf);
    raf = 0;
  };
  document.addEventListener(
    "scroll",
    (event) => {
      if (event.target !== document || !seen) return;
      window.clearTimeout(scrolling);
      if (!scrolling) rest();
      if (pointed) {
        pointed = null;
        placeTip();
      }
      scrolling = window.setTimeout(() => {
        scrolling = 0;
        wake();
      }, 140);
    },
    { passive: true }
  );
  document.addEventListener("visibilitychange", wake);
  document.addEventListener("site:window", (event) => (event.detail ? rest() : wake()));
  const sight = new IntersectionObserver((entries) => {
    seen = entries.at(-1).isIntersecting;
    wake();
  });

  const setUp = async () => {
    const made = await window.SiteGL.programs(gl, { ball: BALL });
    if (!made) return;
    ball = made.ball;
    gl.useProgram(ball.program);
    window.SiteGL.texture(gl);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    stale = true;
    fit();
    canvas.classList.add("is-on");
    wake();
  };
  const fit = () => {
    const size = Math.round(canvas.clientWidth * Math.min(window.devicePixelRatio || 1, 2));
    if (!size || !gl) return;
    if (canvas.width !== size) canvas.width = canvas.height = size;
    gl.viewport(0, 0, size, size);
    if (ball && still.matches) wake();
  };

  /* ---- labels: above the point, below it where there is no room, never off the side ---- */
  function placeTip() {
    if (!tip) return;
    const v = pointed && view(pointed.xyz);
    if (!v || v[2] < 0.05) {
      if (label) tip.classList.remove("is-on");
      label = null;
      return;
    }
    if (label !== pointed) {
      const visits = pointed.count === 1 ? "1 visit" : pointed.count > 1 ? `${pointed.count} visits` : "";
      const name = pointed.name && pointed.area ? `${pointed.name} area` : pointed.name;
      tip.textContent = [name, visits].filter(Boolean).join(", ") || "1 visit";
      tip.classList.add("is-on");
      label = pointed;
    }
    const c = canvas.getBoundingClientRect();
    const x = c.left + ((v[0] + 1) * c.width) / 2;
    const y = c.top + ((1 - v[1]) * c.height) / 2;
    const w = tip.offsetWidth;
    const above = y - tip.offsetHeight - 12;
    const roof = (document.querySelector("[data-header]")?.getBoundingClientRect().bottom || 0) + 8;
    const left = Math.min(Math.max(x - w / 2, 12), document.documentElement.clientWidth - w - 12);
    tip.style.transform = `translate(${left.toFixed(1)}px, ${(above < roof ? y + 14 : above).toFixed(1)}px)`;
  }

  const nearest = (event) => {
    const c = canvas.getBoundingClientRect();
    const half = c.width / 2;
    let best = null;
    let reach = 13;
    places.forEach((m) => {
      const v = view(m.xyz);
      if (v[2] < 0.08) return;
      const d = Math.hypot(c.left + half + v[0] * half - event.clientX, c.top + half - v[1] * half - event.clientY);
      if (d < reach) {
        reach = d;
        best = m;
      }
    });
    return best;
  };

  const setPlaces = (list) => {
    pointed = null;
    places = [];
    [...list]
      .sort((a, b) => (b.count || 0) - (a.count || 0))
      .forEach((m) => {
        const xyz = toXYZ(m.lat, m.lng);
        const count = m.count || 0;
        /* neighbours closer than about 7 degrees would blot; they count towards the largest */
        const near = places.find((p) => p.xyz[0] * xyz[0] + p.xyz[1] * xyz[1] + p.xyz[2] * xyz[2] > 0.99255);
        if (near) {
          near.count += count;
          near.area = true;
        } else places.push({ lat: m.lat, lng: m.lng, xyz, name: m.name || m.city || "", count });
      });
    places.forEach((p) => (p.weight = Math.min(Math.log2(p.count + 1), 7)));
    drawMap(places);
  };

  const listen = () => {
    canvas.addEventListener("pointerdown", (event) => {
      drag = { x: event.clientX, y: event.clientY };
      spinX = spinY = 0;
      pointed = null;
      canvas.setPointerCapture?.(event.pointerId);
      wake();
    });
    canvas.addEventListener("pointermove", (event) => {
      if (!drag) {
        pointed = event.pointerType === "mouse" ? nearest(event) : null;
        canvas.style.cursor = pointed ? "default" : "";
        wake();
        return;
      }
      const scale = 2 / canvas.clientWidth;
      spinX = (event.clientX - drag.x) * scale;
      spinY = event.pointerType === "mouse" ? (event.clientY - drag.y) * scale : 0;
      yaw += spinX;
      pitch = Math.min(Math.max(pitch + spinY, -1.2), 1);
      drag = { x: event.clientX, y: event.clientY };
      wake();
    });
    canvas.addEventListener("pointerleave", () => {
      pointed = null;
      wake();
    });
    const release = (event) => {
      if (!drag) return;
      drag = null;
      restUntil = performance.now() + 2200;
      if (event.pointerType !== "mouse") pointed = nearest(event);
    };
    canvas.addEventListener("pointerup", release);
    canvas.addEventListener("pointercancel", release);
    canvas.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      ball = null;
    });
    canvas.addEventListener("webglcontextrestored", setUp);
    new ResizeObserver(fit).observe(canvas);
  };

  const mount = () => {
    const found = document.querySelector("[data-globe]");
    if (!found || found === canvas || !window.SiteGL) return;
    if (canvas) {
      found.replaceWith(canvas);
      return;
    }
    canvas = found;
    tip = document.querySelector("[data-globe-tip]");
    gl = window.SiteGL.open(canvas);
    if (!gl) return;
    let list = [];
    try {
      list = JSON.parse(canvas.dataset.places || "[]");
    } catch (error) {
      /* no places, just the world */
    }
    if (list[0]) {
      const [x, , z] = toXYZ(list[0].lat, list[0].lng);
      yaw = Math.atan2(-x, z); // the first place faces you
    }
    setPlaces(live || list);
    listen();
    sight.observe(canvas);
    setUp();
  };

  mount();
  document.addEventListener("site:content", mount);

  if (!api) return;
  fetch(`${api}/stats`)
    .then((response) => (response.ok ? response.json() : null))
    .then((data) => {
      if (!Array.isArray(data?.markers) || !data.markers.length) return;
      live = data.markers;
      if (canvas) setPlaces(live);
    })
    .catch(() => {});

  /* count this visit once per browser session */
  try {
    if (window.sessionStorage.getItem("vg_counted")) return;
    window.sessionStorage.setItem("vg_counted", "1");
  } catch (error) {
    /* storage blocked: count the visit anyway */
  }
  fetch(`${api}/hit`, { method: "POST", keepalive: true }).catch(() => {});
})();
