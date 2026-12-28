/* glass.js: the picture behind the page, and the glass in front of it.

   The picture, a set of soft overlapping sheets, is drawn once and then only moved.
   Each panel (anything with data-glass) bends its piece of it through a rounded
   glass edge, the way a thick slab does: a convex rim as a height field, Snell's
   law through it, a little dispersion, frost in the middle, and light on the edge
   that faces the lamp. The panels on screen are bent anew in every frame in which
   the page scrolls or the pointer moves: all in one go on one board, and from there
   each onto a canvas of its own, so the glass can never come apart from the text on it.
   Of a panel taller than the window only the part in sight is bent.

   Colours are in PALETTE. Without WebGL the panels are plain frosted white. */
(() => {
  const root = document.documentElement;
  const scene = document.querySelector("[data-scene]");
  const still = window.matchMedia("(prefers-reduced-motion: reduce)");
  const PAN = 160; // spare width: the picture slides sideways from page to page
  const RATE = 0.25; // the picture moves at a quarter of the page's speed

  /* top to bottom, then over again */
  const PALETTE = ["#bfd5fc", "#8fb6f8", "#7aa6f5", "#abd0f5", "#d3e2fd"];

  /* ------------------------------------------------ a little WebGL, shared with globe.js */
  const VERTEX = "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}";

  const SiteGL = {
    open(canvas) {
      const gl = canvas.getContext("webgl", { alpha: true, antialias: false, depth: false, stencil: false });
      return gl;
    },
    /* asked for all at once, so the browser can compile them side by side and in the background */
    async programs(gl, sources) {
      const made = {};
      Object.entries(sources).forEach(([name, source]) => {
        const program = gl.createProgram();
        [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, source]].forEach(([type, code]) => {
          const shader = gl.createShader(type);
          gl.shaderSource(shader, code);
          gl.compileShader(shader);
          gl.attachShader(program, shader);
        });
        gl.bindAttribLocation(program, 0, "a");
        gl.linkProgram(program);
        made[name] = { program, at: {} };
      });
      const parallel = gl.getExtension("KHR_parallel_shader_compile");
      const all = Object.values(made);
      while (parallel && !all.every((p) => gl.getProgramParameter(p.program, parallel.COMPLETION_STATUS_KHR))) {
        await new Promise((done) => window.setTimeout(done, 12));
        if (gl.isContextLost()) return null;
      }
      const good = all.every(({ program, at }) => {
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return false;
        for (let i = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i -= 1) {
          const { name } = gl.getActiveUniform(program, i);
          at[name] = gl.getUniformLocation(program, name);
        }
        return true;
      });
      if (!good) return null;
      /* one triangle that covers everything */
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      return made;
    },
    texture(gl) {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    }
  };
  window.SiteGL = SiteGL;

  /* ---------------------------------------------------------------- shaders */
  const rgb = (hex) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(4)).join(",");
  const palette = PALETTE.map((c, i) => `if(k<${i}.5)return vec3(${rgb(c)});`).join("");

  /* overlapping sheets, each ruled with fine lines that follow its edge. The lines are
     what the glass has to work with: they show where it bends. */
  const SHEETS = `precision highp float;
    uniform vec2 uView;uniform float uK,uUnit;
    vec3 tone(float k){k=mod(k,${PALETTE.length}.);${palette}return vec3(1.);}
    void main(){
      vec2 px=vec2(gl_FragCoord.x,uView.y*uK-gl_FragCoord.y)/uK;
      vec2 p=vec2(px.x-uView.x*.5,px.y)/uUnit;
      const float c=.9131,s=.4078;                       /* tilted 24 degrees */
      vec2 q=vec2(c*p.x-s*p.y,s*p.x+c*p.y);
      vec3 col=vec3(.875,.918,.985);
      const float gap=.42;
      float first=floor((q.y+.12)/gap)-3.;
      for(int i=0;i<6;i++){
        float k=first+float(i);
        if(k<-.5)continue;
        float f=-.10+k*gap+.15*sin(q.x*(1.4+.2*sin(k*2.4))+k*1.9+4.)+.03*sin(q.x*3.1-k*1.3-5.);
        float d=q.y-f,on=smoothstep(-.0012,.0012,d);
        vec3 a=tone(k);
        float under=exp(-max(-d,0.)*11.)*(1.-on);
        col*=1.-under*vec3(.13,.085,.02);                /* the shade it casts is blue, not grey */
        float t=clamp(d/.62,0.,1.);
        vec3 body=mix(a,mix(a,vec3(1.),.62),sqrt(t+1e-4));
        float cover=on*.92*(1.-smoothstep(.35,1.,t));
        col=mix(col,body,cover);
        float w=.0185,l=abs(fract(d/w+.5)-.5)*w*uUnit;    /* distance to the nearest line, in pixels */
        col+=cover*(1.-smoothstep(.35,1.25,l))*(1.-t)*vec3(.085,.07,.04);
        col+=on*exp(-max(d,0.)*120.)*.12;
      }
      float grain=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5;
      gl_FragColor=vec4(min(col,1.)+grain/255.,1.);
    }`;

  const COPY = `precision mediump float;uniform sampler2D uTex;uniform vec2 uSize;
    void main(){gl_FragColor=texture2D(uTex,gl_FragCoord.xy/uSize);}`;

  const BLUR = `precision mediump float;uniform sampler2D uTex;uniform vec2 uSize,uStep;
    void main(){vec2 u=gl_FragCoord.xy/uSize;vec4 c=texture2D(uTex,u)*.1964;
      c+=(texture2D(uTex,u+uStep*1.41)+texture2D(uTex,u-uStep*1.41))*.2969;
      c+=(texture2D(uTex,u+uStep*3.29)+texture2D(uTex,u-uStep*3.29))*.0945;
      c+=(texture2D(uTex,u+uStep*5.18)+texture2D(uTex,u-uStep*5.18))*.0104;gl_FragColor=c;}`;

  const GLASS = `precision highp float;
    uniform sampler2D uScene,uBlur;uniform vec2 uView,uLamp,uPoint;uniform vec4 uRect;
    uniform float uK,uLeft,uTall,uRadius,uRim,uDepth,uTint,uGlow,uFlow,uWave;
    float box(vec2 p,vec2 h){vec2 q=abs(p)-h+uRadius;return min(max(q.x,q.y),0.)+length(max(q,0.))-uRadius;}
    vec2 uv(vec2 v){return vec2(v.x/uView.x,1.-v.y/uView.y);}
    /* the surface is not flat but still liquid: long swells that run into each other.
       Returns the slope in x and y, and how round the surface is. */
    vec3 swell(vec2 p){
      vec2 o=p/215.;
      float m=o.y*.9+uFlow,n=o.x*.8-uFlow*.8;
      vec2 q=o+.55*vec2(sin(m),cos(n));
      vec3 w=vec3(q.x*1.15+q.y*.75+uFlow*.9,q.y*1.7-q.x*.85-uFlow*.7,q.x*2.6+q.y*1.9+uFlow*1.3);
      vec3 c=cos(w)*vec3(1.,.65,.16);
      vec2 g=vec2(c.x*1.15-c.y*.85+c.z*2.6,c.x*.75+c.y*1.7+c.z*1.9);
      return vec3(vec2(g.x-g.y*.44*sin(n),g.x*.495*cos(m)+g.y)/215.,-dot(sin(w),vec3(1.885,2.35,1.66))*.00175);
    }
    void main(){
      vec2 at=vec2(gl_FragCoord.x-uLeft,uTall-gl_FragCoord.y)/uK;
      vec2 h=uRect.zw*.5,p=at-h;
      float sd=box(p,h),in_=-sd;
      float mask=clamp(.5-sd*uK,0.,1.);
      if(mask<=0.){gl_FragColor=vec4(0.);return;}
      /* the direction out through the nearest edge */
      vec2 e=vec2(.75,0.);
      vec2 out_=vec2(box(p+e.xy,h)-box(p-e.xy,h),box(p+e.yx,h)-box(p-e.yx,h));
      out_/=max(length(out_),1e-4);
      /* rim profile: a squircle, so the bend eases into the middle */
      float t=clamp(in_/uRim,0.,1.),u=1.-t;
      float high=pow(max(1.-u*u*u*u,1e-4),.25);
      float slope=min(u*u*u/max(high*high*high,1e-3),9.)*uDepth*.42/uRim;
      /* Snell: glass at 1.5, then across the thickness that is left */
      float a=atan(slope),b=asin(sin(a)/1.5);
      float push=tan(a-b)*(uDepth*(.55+.45*high));
      float flat_=smoothstep(.30,1.,t);
      /* slope of the liquid face, and the bulge that follows the hand */
      vec3 sw=swell(uRect.xy*.35+at);
      vec2 g=sw.xy*uWave;
      float bend=sw.z;
      vec2 d=at-uPoint;float bump=exp(-dot(d,d)/9800.)*uGlow;
      g-=d*bump*.40;
      g*=flat_;
      vec2 v=uRect.xy+at-out_*push-g*1.35,c=(out_*push*.15+g*.16);
      vec3 clear=vec3(texture2D(uScene,uv(v+c)).r,texture2D(uScene,uv(v)).g,texture2D(uScene,uv(v-c)).b);
      vec3 frost=texture2D(uBlur,uv(v)).rgb;
      float face=dot(out_,uLamp);
      vec3 col=mix(clear,mix(clear,frost,.30),flat_);
      col=mix(col,vec3(1.),uTint*flat_);
      /* swells gather light where they are round and lose it where they are hollow */
      col*=1.-vec3(.55,.38,.12)*clamp(bend*uWave*.011,-.10,.24)*flat_;
      /* what the liquid face mirrors: a lit window with crisp edges, drawn out of
         shape by the swells */
      vec2 m=g*.034;
      float turn_=.42;vec2 k=m-uLamp*.50;k=vec2(k.x*cos(turn_)-k.y*sin(turn_),k.x*sin(turn_)+k.y*cos(turn_));
      vec2 q=abs(k)-vec2(.36,.13);
      float lit=1.-smoothstep(-.012,.030,max(q.x,q.y));
      lit*=.38+.62*smoothstep(-.20,.17,k.y);
      col+=(1.-col)*lit*.66*flat_;
      /* the longer way through the edge takes a little red out of the light */
      col*=mix(vec3(1.),vec3(.84,.925,.99),(1.-flat_)*u);
      /* what the curved edge mirrors: a bright window towards the lamp, and again where the light leaves */
      float lean=a/1.5708;
      float window=smoothstep(.18,.30,lean)*(1.-smoothstep(.62,.80,lean));
      col+=(1.-col)*window*smoothstep(.55,1.,face)*.95;
      col+=(1.-col)*window*smoothstep(.75,1.,-face)*.75;
      col*=1.-vec3(.34,.24,.10)*exp(-in_/(uRim*.30))*smoothstep(.35,-.5,face)*.62;
      /* the polished outline */
      float line=smoothstep(1.9,.5,in_)*smoothstep(-.4,.4,in_);
      col=mix(col,vec3(1.),line*(.42+.58*pow(abs(face),1.6)));
      gl_FragColor=vec4(clamp(col,0.,1.)*mask,mask);
    }`;

  /* ------------------------------------------------------------------ setup */
  const board = document.createElement("canvas"); // everything is drawn here, then copied out
  let gl = null;
  let programs = null;
  let picture = null;
  let small = [];
  let edition = 0;

  const target = (width, height) => {
    const texture = SiteGL.texture(gl);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const frame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    return { texture, frame, width, height };
  };
  const drop = (t) => {
    if (!t) return;
    gl.deleteTexture(t.texture);
    gl.deleteFramebuffer(t.frame);
  };
  const into = (t, width = t.width, height = t.height) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.frame || null);
    gl.viewport(0, 0, width, height);
  };
  const bind = (unit, t) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t.texture);
  };
  const use = (name, set) => {
    gl.useProgram(programs[name].program);
    set(programs[name].at);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const SCREEN = {};
  const LIMIT = 4096;
  const atLeast = (width, height) => {
    if (board.width < width) board.width = width;
    if (board.height < height) board.height = height;
  };

  /* ------------------------------------------------------------ the picture */
  let W = 0; // its size in css pixels
  let H = 0;
  let wide = 0;
  let way = ""; // how far it moves while the page scrolls
  let view = 0; // height of the window

  const drawPicture = () => {
    const frame = scene.parentElement; // a little larger than the window, see .backdrop
    const width = frame.offsetWidth + PAN;
    /* a phone's window changes height as its address bar comes and goes: not worth a new picture */
    if (width !== W || Math.abs(window.innerHeight - view) > 160) view = frame.offsetHeight;
    /* Its size depends on the window alone. A longer or shorter page only changes how
       far it moves, so nothing has to be drawn again when the page changes. */
    const height = Math.round(view * (still.matches ? 1 : 1.45));
    const travel = `${-Math.round(Math.min(Math.max(0, root.scrollHeight - window.innerHeight) * RATE, height - view))}px`;
    if (travel !== way) {
      way = travel;
      root.style.setProperty("--travel", travel);
      window.SiteMotion?.rebuild();
    }
    if (width === W && height === H && picture) return;
    W = width;
    H = height;
    wide = root.clientWidth;
    edition += 1;

    const k = Math.min(window.devicePixelRatio || 1, 1.25, LIMIT / Math.max(W, H));
    [picture, ...small].forEach(drop);
    picture = target(Math.round(W * k), Math.round(H * k));
    const less = [Math.ceil(W / 5), Math.ceil(H / 5)]; // the frost needs no detail
    small = [target(...less), target(...less)];

    into(picture);
    use("sheets", (at) => {
      gl.uniform2f(at.uView, W, H);
      gl.uniform1f(at.uK, k);
      gl.uniform1f(at.uUnit, (Math.min(Math.max(wide, 800), 1560) / 1440) * 900);
    });
    let from = picture;
    for (let pass = 0; pass < 6; pass += 1) {
      const to = small[pass % 2];
      const step = pass < 2 ? 0.7 : 1.3;
      into(to);
      bind(0, from);
      use("blur", (at) => {
        gl.uniform2f(at.uSize, to.width, to.height);
        gl.uniform2f(at.uStep, pass % 2 ? 0 : step / to.width, pass % 2 ? step / to.height : 0);
      });
      from = to;
    }

    atLeast(picture.width, picture.height);
    into(SCREEN, picture.width, picture.height);
    bind(0, picture);
    use("copy", (at) => gl.uniform2f(at.uSize, picture.width, picture.height));
    scene.width = picture.width;
    scene.height = picture.height;
    scene.getContext("2d").drawImage(board, 0, board.height - scene.height, scene.width, scene.height, 0, 0, scene.width, scene.height);
    board.width = board.height = 1; // the panels need less, and the whole board is read for every copy
    scene.style.width = `${W}px`;
    scene.style.height = `${H}px`;
  };

  /* ------------------------------------------------------------- the panels */
  const panels = new Map(); // element -> what glass.js knows about it
  const number = (el, name, fallback) => (el.dataset[name] ? Number(el.dataset[name]) : fallback);
  let lamp = [-0.6, -0.8]; // hangs top left, leans towards the pointer
  let flow = 2; // the liquid runs on while the page or the hand moves, and comes to rest with them
  let drive = 0;
  let lastY = window.scrollY;
  const pointer = { x: 0, y: 0, seen: false };
  let stirred = 0;

  const measure = (el, panel) => {
    panel.w = el.offsetWidth;
    panel.h = el.offsetHeight;
    panel.radius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
    panel.key = "";
  };

  /* What there is to draw for one panel in this frame, or nothing.
     A slab forms as it arrives: it gains its thickness while a streak of light runs
     over it. Later the streak follows the slab's height in the window. */
  const look = (el, panel, now, behind, soft = 1) => {
    const r = el.getBoundingClientRect();
    const { w, h } = panel;
    if (!w || r.bottom < -60 || r.top > window.innerHeight + 60 || r.right < -60 || r.left > window.innerWidth + 60) return null;
    if (!panel.born && r.top < window.innerHeight * 0.94) panel.born = panel.flash = now;
    const grow = still.matches ? 1 : 1 - (1 - Math.min((now - (panel.born || now)) / 900, 1)) ** 3;
    const run = still.matches ? 1 : 1 - (1 - Math.min((now - panel.flash) / 1100, 1)) ** 2;
    if (grow < 1 || run < 1) until = Math.max(until, now + 60);
    /* its middle, whatever turns or scales it; and where that is on the picture */
    const tx = r.left + (r.width - w) / 2 - behind.left;
    const ty = r.top + (r.height - h) / 2 - behind.top;
    /* What is seen through the glass follows with a trace of inertia, like something
       liquid. It also hides that the page may be a frame ahead of this script. */
    if (panel.sx === undefined || still.matches || Math.abs(tx - panel.sx) + Math.abs(ty - panel.sy) > 900) [panel.sx, panel.sy] = [tx, ty];
    panel.sx += (tx - panel.sx) * soft;
    panel.sy += (ty - panel.sy) * soft;
    if (Math.abs(tx - panel.sx) + Math.abs(ty - panel.sy) < 0.3) [panel.sx, panel.sy] = [tx, ty];
    else until = Math.max(until, now + 60);
    const x = panel.sx;
    const y = panel.sy;
    const stir = 1 + (1 - run) * 1.6; // it sloshes when it arrives
    const key = [edition, x, y, w, h, panel.x, panel.y, panel.glow, grow, stir, flow, ...lamp].map((n) => n.toFixed(2)).join();
    if (panel.key === key) return null;
    const k = Math.min(window.devicePixelRatio || 1, 2, LIMIT / Math.max(w, h));
    const width = Math.round(w * k);
    const height = Math.round(h * k);
    /* the part in sight, and as much again as a quick hand could bring in before the next frame */
    const all = !panel.key || panel.pane.width !== width || panel.pane.height !== height;
    panel.key = key;
    const tall = r.height / h || 1;
    const top = all ? 0 : Math.max(0, Math.floor(((-r.top - 200) / tall) * k));
    const end = all ? height : Math.min(height, Math.ceil(((window.innerHeight - r.top + 200) / tall) * k));
    if (end <= top) return null;
    return { el, panel, k, width, height, top, tall: end - top, x, y, w, h, grow, stir, flow: flow + (1 - run) * 1.4 };
  };

  /* All panels of a frame are drawn side by side on the board and then handed out: the
     board has to be read only once. */
  const draw = (jobs) => {
    while (jobs.length) {
      const batch = [];
      let [left, high] = [0, 0];
      let [row, wideAll] = [0, 0];
      while (jobs.length) {
        const job = jobs[0];
        if (left && left + job.width > Math.max(wideAll, 1600)) [row, left, high] = [row + high, 0, 0]; // next row
        if (batch.length && row + job.tall > LIMIT) break;
        Object.assign(job, { left, row });
        left += job.width;
        high = Math.max(high, job.tall);
        wideAll = Math.max(wideAll, left);
        batch.push(jobs.shift());
      }
      atLeast(wideAll, row + high);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      bind(0, picture);
      bind(1, small[1]);
      const { program, at } = programs.glass;
      gl.useProgram(program);
      gl.uniform1i(at.uScene, 0);
      gl.uniform1i(at.uBlur, 1);
      gl.uniform2f(at.uView, W, H);
      gl.uniform2f(at.uLamp, lamp[0], lamp[1]);
      batch.forEach((job) => {
        const { panel, k, h, w } = job;
        const base = board.height - job.row; // the board counts from its foot
        gl.viewport(job.left, base - job.tall, job.width, job.tall);
        gl.uniform4f(at.uRect, job.x, job.y, w, h);
        gl.uniform1f(at.uK, k);
        gl.uniform1f(at.uLeft, job.left);
        gl.uniform1f(at.uTall, base + job.top);
        gl.uniform1f(at.uRadius, Math.min(panel.radius, h / 2, w / 2));
        gl.uniform1f(at.uRim, Math.min(panel.rim, h * 0.5));
        gl.uniform1f(at.uDepth, panel.depth * (0.12 + 0.88 * job.grow));
        gl.uniform1f(at.uTint, panel.tint);
        gl.uniform2f(at.uPoint, panel.x, panel.y);
        gl.uniform1f(at.uGlow, panel.glow);
        gl.uniform1f(at.uFlow, job.flow);
        gl.uniform1f(at.uWave, number(job.el, "wave", 2500) * job.stir * job.grow);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      });
      batch.forEach(({ el, panel, width, height, top, tall, left: sx, row: sy }) => {
        const { pane } = panel;
        if (pane.width !== width) pane.width = width;
        if (pane.height !== height) pane.height = height;
        const pen = pane.getContext("2d");
        pen.clearRect(0, top, width, tall);
        pen.drawImage(board, sx, sy, width, tall, 0, top, width, tall);
        if (panel.done) return;
        panel.done = true;
        el.classList.add("is-glass");
      });
    }
  };

  const collect = () => {
    panels.forEach((panel, el) => {
      if (el.isConnected) return;
      sizes.unobserve(el);
      sight.unobserve(el);
      panels.delete(el);
    });
    document.querySelectorAll("[data-glass]").forEach((el) => {
      if (panels.has(el)) return;
      const pane = document.createElement("canvas");
      pane.className = "pane";
      pane.width = pane.height = 1;
      pane.setAttribute("aria-hidden", "true");
      el.prepend(pane);
      const panel = {
        pane,
        key: "",
        near: false,
        radius: 0,
        rim: number(el, "rim", 18),
        depth: number(el, "depth", 44),
        tint: number(el, "tint", 0.2),
        x: 0,
        y: 0,
        glow: 0,
        over: false,
        w: 0,
        h: 0,
        born: 0, // when it first came into view
        flash: 0 // when light last ran over it
      };
      el.addEventListener("pointermove", (event) => {
        if (event.pointerType !== "mouse") return;
        const r = el.getBoundingClientRect();
        panel.x = event.clientX - r.left;
        panel.y = event.clientY - r.top;
        panel.over = true;
      });
      el.addEventListener("pointerenter", (event) => {
        if (event.pointerType === "mouse" && el.matches(".card, .btn--glass")) panel.flash = performance.now();
      });
      el.addEventListener("pointerleave", () => (panel.over = false));
      panels.set(el, panel);
      sizes.observe(el);
      sight.observe(el);
    });
  };

  /* ------------------------------------------------------------------ frames */
  let until = 0;
  window.SiteBeat.add(9, (now, dt) => {
    if (!programs || gl.isContextLost()) return false;
    if (window.scrollY !== lastY) until = Math.max(until, now + 600);
    if (now > until) return false;

    let [x, y] = [-0.6, -0.8];
    if (!still.matches) {
      const swing = Math.atan2(y, x) + window.scrollY * 0.0005; // scrolling carries the light along the rim
      [x, y] = [Math.cos(swing), Math.sin(swing)];
      if (pointer.seen) {
        x += ((pointer.x / wide) * 2 - 1) * 0.55;
        y += ((pointer.y / window.innerHeight) * 2 - 1) * 0.35;
      }
    }
    const long = Math.hypot(x, y) || 1;
    const ease = 1 - Math.exp(-dt * 14);
    lamp = [lamp[0] + (x / long - lamp[0]) * ease, lamp[1] + (y / long - lamp[1]) * ease];

    if (!still.matches) {
      drive += (Math.min(Math.abs(window.scrollY - lastY) / Math.max(dt, 0.004) / 900, 2.2) + (now < stirred ? 0.35 : 0) - drive) * (1 - Math.exp(-dt * 5));
      flow += drive * dt * 1.5;
    }
    lastY = window.scrollY;
    if (drive > 0.02) until = Math.max(until, now + 60);

    const behind = scene.getBoundingClientRect();
    const jobs = [];
    panels.forEach((panel, el) => {
      panel.glow += ((panel.over ? 1 : 0) - panel.glow) * (1 - Math.exp(-dt * 9));
      const job = panel.near && look(el, panel, now, behind, 1 - Math.exp(-dt * 24));
      if (job) jobs.push(job);
    });
    draw(jobs);
    return now < until;
  });
  const wake = (ms = 600) => {
    until = Math.max(until, performance.now() + ms);
    if (programs) window.SiteBeat.wake();
  };

  const drawAll = () => {
    if (!programs || gl.isContextLost()) return;
    drawPicture();
    panels.forEach((panel, el) => measure(el, panel));
    root.classList.add("has-gl");
    wake(1200); // long enough to follow the entrance
  };
  let timer = 0;
  const plan = (wait = 60) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(drawAll, wait);
  };
  const sizes = new ResizeObserver(() => plan());

  /* For what appears between two frames: a window that opens, a page that replaces
     another. Its glass has to be there before the browser takes a picture of it. */
  window.SiteGlass = {
    wake,
    stir(el) {
      const panel = panels.get(el);
      if (panel) panel.flash = performance.now();
      wake(1200);
    },
    now(only) {
      if (!programs || gl.isContextLost()) return;
      if (!only) {
        collect();
        drawPicture();
      }
      const behind = scene.getBoundingClientRect();
      const jobs = [];
      panels.forEach((panel, el) => {
        if (only && el !== only) return;
        measure(el, panel);
        const job = look(el, panel, performance.now(), behind);
        if (job) jobs.push(job);
        panel.near = true;
      });
      draw(jobs);
      wake(1400);
    }
  };
  const sight = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        const panel = panels.get(entry.target);
        if (panel) panel.near = entry.isIntersecting;
      });
      wake(100);
    },
    { rootMargin: "240px" }
  );

  /* ------------------------------------------------------------------ begin */
  const start = async () => {
    programs = null;
    picture = null;
    small = [];
    const made = await SiteGL.programs(gl, { sheets: SHEETS, copy: COPY, blur: BLUR, glass: GLASS });
    if (!made) {
      if (!gl.isContextLost()) root.classList.add("no-gl");
      return;
    }
    programs = made;
    W = 0;
    drawAll();
  };

  gl = scene && SiteGL.open(board);
  if (!gl) {
    root.classList.add("no-gl"); // plain frosted panels stay
    return;
  }
  collect();
  sizes.observe(document.body);
  start();
  document.addEventListener("site:content", () => {
    collect();
    plan(0);
  });
  still.addEventListener("change", () => plan(0));
  document.addEventListener("scroll", () => wake(), { passive: true, capture: true }); // the page, and the rack in it
  window.addEventListener(
    "pointermove",
    (event) => {
      if (event.pointerType !== "mouse") return;
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      pointer.seen = true;
      stirred = performance.now() + 260;
      wake();
    },
    { passive: true }
  );
  /* what is already drawn stays while the context is away */
  board.addEventListener("webglcontextlost", (event) => event.preventDefault());
  board.addEventListener("webglcontextrestored", start);
})();
