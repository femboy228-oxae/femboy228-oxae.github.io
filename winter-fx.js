/* ==========================================================================
   Nova RP Wiki — WINTER VOID effects layer
   WebGL nebula backdrop + canvas snowfall + snowdrifts + frost grain
   ========================================================================== */
(() => {
  "use strict";

  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const DPR_CAP = 1.75;
  const dpr = () => Math.min(window.devicePixelRatio || 1, DPR_CAP);
  const layers = [];

  /* ------------------------------------------------------------------ shader */
  const VERT = `
    attribute vec2 aPos;
    void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
  `;

  const FRAG = `
    precision highp float;
    uniform vec2  uRes;
    uniform float uTime;
    uniform float uScroll;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      float a = hash(i), b = hash(i + vec2(1.0, 0.0));
      float c = hash(i + vec2(0.0, 1.0)), d = hash(i + vec2(1.0, 1.0));
      return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    }
    float fbm(vec2 p) {
      float v = 0.0, a = 0.5;
      for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
      return v;
    }

    void main() {
      vec2 uv = gl_FragCoord.xy / uRes.xy;
      vec2 p  = (gl_FragCoord.xy - uRes * 0.5) / uRes.y;
      float t = uTime * 0.042;
      p.y += uScroll * 0.0009;

      float w  = fbm(p * 1.15 + vec2(t * 0.6, -t * 0.32));
      float n1 = fbm(p * 2.05 - vec2(t * 0.42, t * 0.21) + w * 0.95);
      float n2 = fbm(p * 3.30 + vec2(-t * 0.24, t * 0.16) + w * 1.45);

      vec3 col = vec3(0.027, 0.006, 0.013);
      col += vec3(0.20,  0.018, 0.055) * smoothstep(0.24, 1.0, n1);
      col += vec3(0.60,  0.030, 0.120) * pow(smoothstep(0.54, 0.97, n1 * n2 * 1.75), 1.5);
      col += vec3(0.82,  0.050, 0.180) * pow(smoothstep(0.70, 1.0, n2), 2.1) * 0.75;
      col += vec3(0.44,  0.012, 0.070) * pow(1.0 - uv.y, 2.4) * 0.55;

      vec2 sp = floor(gl_FragCoord.xy / 3.0);
      float star = step(0.99915, hash(sp));
      float tw = 0.45 + 0.55 * sin(uTime * 1.9 + hash(sp) * 6.2831);
      col += vec3(1.0, 0.88, 0.94) * star * tw * 0.95;

      float vig = smoothstep(1.28, 0.22, length(p * vec2(1.0, 1.18)));
      col *= mix(0.42, 1.0, vig);

      gl_FragColor = vec4(col, 1.0);
    }
  `;

  function initShader() {
    const canvas = document.createElement("canvas");
    canvas.id = "wfx-bg";
    canvas.setAttribute("aria-hidden", "true");
    document.body.prepend(canvas);

    const gl = canvas.getContext("webgl", { antialias: false, alpha: false, powerPreference: "low-power" })
      || canvas.getContext("experimental-webgl", { antialias: false, alpha: false });
    if (!gl) {
      canvas.style.background =
        "radial-gradient(120% 90% at 18% 8%, #501029, #12060b 55%, #040207 100%)";
      return;
    }

    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || "shader");
      return s;
    };

    let prog;
    try {
      prog = gl.createProgram();
      gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
      gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error("link");
      gl.useProgram(prog);
    } catch {
      canvas.style.background =
        "radial-gradient(120% 90% at 18% 8%, #501029, #12060b 55%, #040207 100%)";
      return;
    }

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "aPos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const uRes = gl.getUniformLocation(prog, "uRes");
    const uTime = gl.getUniformLocation(prog, "uTime");
    const uScroll = gl.getUniformLocation(prog, "uScroll");

    let w = 0, h = 0;
    const resize = () => {
      const s = Math.min(dpr(), 1.4);
      w = Math.floor(innerWidth * s);
      h = Math.floor(innerHeight * s);
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
      gl.uniform2f(uRes, w, h);
    };
    resize();
    addEventListener("resize", resize, { passive: true });

    let scrollY = 0;
    addEventListener("scroll", () => { scrollY = window.scrollY || 0; }, { passive: true });

    const start = performance.now();
    const frame = (now) => {
      gl.uniform1f(uTime, (now - start) / 1000);
      gl.uniform1f(uScroll, reduce ? 0 : scrollY);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  /* -------------------------------------------------------------------- snow */
  function initSnow() {
    const canvas = document.createElement("canvas");
    canvas.id = "wfx-snow";
    canvas.setAttribute("aria-hidden", "true");
    document.body.appendChild(canvas);
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    const sprites = {};
    const makeSprite = (size, hard) => {
      const c = document.createElement("canvas");
      c.width = c.height = size;
      const g = c.getContext("2d");
      const r = size / 2;
      const grad = g.createRadialGradient(r, r, 0, r, r, r);
      if (hard) {
        grad.addColorStop(0, "rgba(255,255,255,1)");
        grad.addColorStop(0.35, "rgba(254, 233, 240, 0.95)");
        grad.addColorStop(0.75, "rgba(255, 180, 208, 0.35)");
        grad.addColorStop(1, "rgba(255, 160, 196, 0)");
      } else {
        grad.addColorStop(0, "rgba(255,255,255,0.85)");
        grad.addColorStop(0.5, "rgba(253, 206, 224, 0.45)");
        grad.addColorStop(1, "rgba(255, 150, 191, 0)");
      }
      g.fillStyle = grad;
      g.beginPath();
      g.arc(r, r, r, 0, Math.PI * 2);
      g.fill();
      return c;
    };
    sprites.soft = makeSprite(64, false);
    sprites.hard = makeSprite(32, true);

    const flakes = [];
    let W = 0, H = 0;
    let mx = 0, my = 0, tmx = 0, tmy = 0;

    const count = () => (innerWidth < 760 ? 70 : innerWidth < 1200 ? 130 : 190);

    function spawn(f, initial) {
      const depth = Math.random();
      f.x = Math.random() * W;
      f.y = initial ? Math.random() * H : -20 - Math.random() * 120;
      f.depth = depth;
      f.r = 0.7 + depth * 2.6 + Math.random() * 0.8;
      f.vy = 14 + depth * 46 + Math.random() * 12;
      f.vx = (Math.random() - 0.5) * 18;
      f.phase = Math.random() * Math.PI * 2;
      f.sway = 6 + depth * 22 + Math.random() * 10;
      f.spin = 0.2 + Math.random() * 0.6;
      f.alpha = 0.22 + depth * 0.55;
      f.hard = depth > 0.72 && Math.random() > 0.45;
      return f;
    }

    function resize() {
      const s = dpr();
      W = innerWidth;
      H = innerHeight;
      canvas.width = Math.floor(W * s);
      canvas.height = Math.floor(H * s);
      canvas.style.width = W + "px";
      canvas.style.height = H + "px";
      ctx.setTransform(s, 0, 0, s, 0, 0);
      const want = count();
      if (flakes.length < want) for (let i = flakes.length; i < want; i++) flakes.push(spawn({}, true));
      else flakes.length = want;
    }
    resize();
    addEventListener("resize", resize, { passive: true });

    addEventListener("pointermove", (e) => {
      tmx = (e.clientX / innerWidth - 0.5) * 2;
      tmy = (e.clientY / innerHeight - 0.5) * 2;
    }, { passive: true });

    let last = performance.now();
    function frame(now) {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      const t = now / 1000;

      mx += (tmx - mx) * 0.045;
      my += (tmy - my) * 0.045;

      const gust = Math.sin(t * 0.23) * 26 + Math.sin(t * 0.71 + 1.7) * 11;

      ctx.clearRect(0, 0, W, H);
      ctx.globalCompositeOperation = "lighter";

      for (const f of flakes) {
        f.y += f.vy * dt;
        f.x += (f.vx + gust * (0.4 + f.depth)) * dt + Math.sin(t * f.spin + f.phase) * f.sway * dt;
        if (f.y > H + 30) spawn(f, false);
        if (f.x < -40) f.x = W + 30;
        if (f.x > W + 40) f.x = -30;

        const px = f.x + mx * (6 + f.depth * 26);
        const py = f.y + my * (4 + f.depth * 14);
        const size = f.r * (f.hard ? 4.6 : 8.4);
        const sprite = f.hard ? sprites.hard : sprites.soft;
        ctx.globalAlpha = f.alpha;
        ctx.drawImage(sprite, px - size / 2, py - size / 2, size, size);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      requestAnimationFrame(frame);
    }

    if (reduce) {
      // static dusting, single paint
      ctx.globalCompositeOperation = "lighter";
      for (const f of flakes) {
        const size = f.r * 7;
        ctx.globalAlpha = f.alpha * 0.7;
        ctx.drawImage(sprites.soft, f.x - size / 2, f.y - size / 2, size, size);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      return;
    }
    requestAnimationFrame(frame);
  }

  /* ------------------------------------------------------------------ drifts */
  function initDrifts() {
    const canvas = document.createElement("canvas");
    canvas.id = "wfx-drift";
    canvas.setAttribute("aria-hidden", "true");
    document.body.appendChild(canvas);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let W = 0, H = 0, base = null;

    const ridge = (x, seedA, seedB, amp) =>
      Math.sin(x * 0.011 + seedA) * amp +
      Math.sin(x * 0.027 + seedB) * amp * 0.45 +
      Math.sin(x * 0.061 + seedA * 2.3) * amp * 0.18;

    function paint() {
      const s = dpr();
      W = innerWidth;
      H = canvas.clientHeight || 170;
      canvas.width = Math.floor(W * s);
      canvas.height = Math.floor(H * s);
      ctx.setTransform(s, 0, 0, s, 0, 0);
      ctx.clearRect(0, 0, W, H);

      const bands = [
        { top: 0.44, amp: 11, a: 0.07, b: 0.55, color: [208, 120, 150] },
        { top: 0.62, amp: 15, a: 0.12, b: 3.10, color: [255, 190, 210] },
        { top: 0.78, amp: 10, a: 0.19, b: 0.80, color: [255, 240, 246] },
        { top: 0.90, amp: 5, a: 0.34, b: 2.20, color: [255, 255, 255] },
      ];

      for (const band of bands) {
        const y0 = H * band.top;
        ctx.beginPath();
        ctx.moveTo(-10, H + 10);
        for (let x = -10; x <= W + 10; x += 6) {
          ctx.lineTo(x, y0 + ridge(x, band.a, band.b, band.amp));
        }
        ctx.lineTo(W + 10, H + 10);
        ctx.closePath();

        const g = ctx.createLinearGradient(0, y0 - band.amp, 0, H);
        const [r, gg, b] = band.color;
        g.addColorStop(0, `rgba(${r},${gg},${b},${band.a * 0.55})`);
        g.addColorStop(0.42, `rgba(${r},${gg},${b},${band.a})`);
        g.addColorStop(1, `rgba(${r},${gg},${b},${band.a * 0.12})`);
        ctx.fillStyle = g;
        ctx.fill();
      }

      // sparkle dust on the front drift
      ctx.globalCompositeOperation = "lighter";
      for (let i = 0; i < Math.floor(W / 6); i++) {
        const x = Math.random() * W;
        const yEdge = H * 0.78 + ridge(x, 4.4, 0.8, 10);
        const y = yEdge + Math.random() * (H - yEdge) * 0.85;
        const r = Math.random() * 1.15 + 0.25;
        ctx.fillStyle = `rgba(255,236,244,${0.10 + Math.random() * 0.42})`;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalCompositeOperation = "source-over";
    }

    paint();
    base = true;
    addEventListener("resize", paint, { passive: true });
    if (!reduce) {
      let raf = null;
      addEventListener("scroll", () => {
        if (raf) return;
        raf = requestAnimationFrame(() => {
          raf = null;
          const shift = Math.min(window.scrollY * 0.06, 26);
          canvas.style.transform = `translate3d(0,${shift}px,0)`;
        });
      }, { passive: true });
    }
  }

  /* ------------------------------------------------------------------ extras */
  function initOverlays() {
    const frost = document.createElement("div");
    frost.id = "wfx-frost";
    frost.setAttribute("aria-hidden", "true");
    document.body.appendChild(frost);

    const grain = document.createElement("div");
    grain.id = "wfx-grain";
    grain.setAttribute("aria-hidden", "true");
    document.body.appendChild(grain);
  }

  function boot() {
    initShader();
    initDrifts();
    initSnow();
    initOverlays();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
})();
