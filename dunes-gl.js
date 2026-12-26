/* ==========================================================================
   dunes-gl.js — Live Real USGS 3DEP Imperial Sand Dunes Renderer (WebGL)
   Draws a single 150x150 vertex mesh from the actual 512x512 glamis.dem
   elevation & sand-mask texture, with scroll-driven 24h sky, real shadows,
   wind ripples, elevation contours, night strobes + helicopter searchlight,
   and scroll-velocity-reactive sand grains. Falls back cleanly if no WebGL.
   ========================================================================== */
(() => {
  'use strict';

  const GRID = 148; // 148x148 = 21,904 verts (< 65535 Uint16), 1 draw call!
  const GRAINS_MOBILE = 140;
  const GRAINS_DESKTOP = 240;

  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

  // Continuous 24-hour palette keyframes across scroll progress p in [0..1]
  // Bright sunlit noon -> warm afternoon -> golden USGS map -> late gold -> amber storm -> moonlit midnight -> blazing sunset
  const KEYS = [
    // p, skyTop, skyHor, sunCol, sandLit, sandShd, fogCol, sunDir(x,y,z), storm, night, stars
    { p: 0.00, top: [0.22, 0.50, 0.84], hor: [0.95, 0.89, 0.76], sun: [1.00, 0.96, 0.84], lit: [0.97, 0.87, 0.67], shd: [0.68, 0.50, 0.32], fog: [0.95, 0.89, 0.76], dir: [-0.45, 0.84, -0.30], storm: 0.0, night: 0.0, stars: 0.0 },
    { p: 0.24, top: [0.18, 0.45, 0.80], hor: [0.96, 0.86, 0.68], sun: [1.00, 0.92, 0.72], lit: [0.96, 0.82, 0.56], shd: [0.62, 0.43, 0.25], fog: [0.95, 0.85, 0.68], dir: [-0.66, 0.68, -0.32], storm: 0.0, night: 0.0, stars: 0.0 },
    { p: 0.48, top: [0.16, 0.38, 0.72], hor: [0.98, 0.76, 0.46], sun: [1.00, 0.82, 0.44], lit: [0.96, 0.74, 0.42], shd: [0.54, 0.34, 0.19], fog: [0.96, 0.76, 0.49], dir: [-0.82, 0.46, -0.34], storm: 0.0, night: 0.0, stars: 0.0 },
    { p: 0.65, top: [0.22, 0.32, 0.58], hor: [0.98, 0.62, 0.28], sun: [1.00, 0.68, 0.26], lit: [0.94, 0.64, 0.32], shd: [0.46, 0.25, 0.14], fog: [0.95, 0.62, 0.32], dir: [-0.89, 0.30, -0.34], storm: 0.0, night: 0.0, stars: 0.0 },
    { p: 0.75, top: [0.46, 0.25, 0.11], hor: [0.76, 0.44, 0.19], sun: [0.90, 0.56, 0.24], lit: [0.76, 0.46, 0.22], shd: [0.34, 0.18, 0.09], fog: [0.68, 0.38, 0.16], dir: [-0.84, 0.40, -0.36], storm: 1.0, night: 0.0, stars: 0.0 },
    { p: 0.86, top: [0.03, 0.05, 0.12], hor: [0.08, 0.14, 0.26], sun: [0.68, 0.78, 0.96], lit: [0.24, 0.31, 0.44], shd: [0.06, 0.09, 0.16], fog: [0.08, 0.13, 0.23], dir: [0.48, 0.64, -0.60], storm: 0.0, night: 1.0, stars: 1.0 },
    { p: 0.96, top: [0.16, 0.20, 0.40], hor: [0.98, 0.56, 0.24], sun: [1.00, 0.78, 0.30], lit: [0.96, 0.64, 0.30], shd: [0.36, 0.19, 0.15], fog: [0.95, 0.56, 0.26], dir: [-0.90, 0.22, -0.36], storm: 0.0, night: 0.0, stars: 0.15 },
    { p: 1.00, top: [0.14, 0.16, 0.34], hor: [0.94, 0.48, 0.20], sun: [1.00, 0.74, 0.28], lit: [0.92, 0.58, 0.26], shd: [0.30, 0.16, 0.13], fog: [0.88, 0.48, 0.22], dir: [-0.92, 0.18, -0.35], storm: 0.0, night: 0.0, stars: 0.25 },
  ];

  function sampleSky(p) {
    p = clamp(p, 0, 1);
    let i = 0;
    while (i < KEYS.length - 2 && KEYS[i + 1].p < p) i++;
    const a = KEYS[i], b = KEYS[i + 1];
    const t = sm(a.p, b.p, p);
    const dir = mix3(a.dir, b.dir, t);
    const dl = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    dir[0] /= dl; dir[1] /= dl; dir[2] /= dl;
    return {
      top: mix3(a.top, b.top, t),
      hor: mix3(a.hor, b.hor, t),
      sun: mix3(a.sun, b.sun, t),
      lit: mix3(a.lit, b.lit, t),
      shd: mix3(a.shd, b.shd, t),
      fog: mix3(a.fog, b.fog, t),
      dir,
      storm: lerp(a.storm, b.storm, t),
      night: lerp(a.night, b.night, t),
      stars: lerp(a.stars, b.stars, t),
    };
  }

  // Minimal 4x4 matrix math (column-major Float32Array)
  function matPerspective(fovRad, aspect, near, far) {
    const f = 1 / Math.tan(fovRad * 0.5), nf = 1 / (near - far);
    return new Float32Array([
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, (far + near) * nf, -1,
      0, 0, 2 * far * near * nf, 0,
    ]);
  }
  function matLookAt(eye, at) {
    let zx = eye[0] - at[0], zy = eye[1] - at[1], zz = eye[2] - at[2];
    let zl = Math.hypot(zx, zy, zz) || 1; zx /= zl; zy /= zl; zz /= zl;
    let xx = zz, xy = 0, xz = -zx; // cross(up=[0,1,0], z)
    let xl = Math.hypot(xx, xy, xz) || 1; xx /= xl; xz /= xl;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    return new Float32Array([
      xx, yx, zx, 0,
      xy, yy, zy, 0,
      xz, yz, zz, 0,
      -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
      -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
      -(zx * eye[0] + zy * eye[1] + zz * eye[2]),
      1,
    ]);
  }
  function matMul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        o[c * 4 + r] =
          a[r] * b[c * 4] +
          a[4 + r] * b[c * 4 + 1] +
          a[8 + r] * b[c * 4 + 2] +
          a[12 + r] * b[c * 4 + 3];
      }
    }
    return o;
  }

  function createShader(gl, type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      console.warn('GL shader error:', gl.getShaderInfoLog(s));
      gl.deleteShader(s);
      return null;
    }
    return s;
  }
  function createProgram(gl, vsSrc, fsSrc) {
    const vs = createShader(gl, gl.VERTEX_SHADER, vsSrc);
    const fs = createShader(gl, gl.FRAGMENT_SHADER, fsSrc);
    if (!vs || !fs) return null;
    const p = gl.createProgram();
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      console.warn('GL link error:', gl.getProgramInfoLog(p));
      return null;
    }
    return p;
  }

  // ---- Shaders (WebGL1-compatible GLSL 100 so it runs everywhere at 60fps) ----
  const SKY_VS = `
    attribute vec2 aPos;
    varying vec2 vUv;
    void main() {
      vUv = aPos * 0.5 + 0.5;
      gl_Position = vec4(aPos, 0.999, 1.0);
    }
  `;
  const SKY_FS = `
    precision mediump float;
    varying vec2 vUv;
    uniform vec3 uTop, uHor, uSunCol, uSunDir;
    uniform float uStorm, uNight, uStars, uTime, uAspect, uHorizonY;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    void main() {
      float y = clamp((vUv.y - uHorizonY) / max(0.08, 1.0 - uHorizonY), 0.0, 1.0);
      vec3 col = mix(uHor, uTop, pow(y, 0.62));
      // Sun / Moon glow
      vec2 sp = vec2(0.5 + uSunDir.x * 0.34, clamp(uHorizonY + uSunDir.y * 0.58, 0.08, 0.92));
      vec2 d = (vUv - sp) * vec2(uAspect, 1.0);
      float dist = length(d);
      float glow = exp(-dist * (4.2 - uStorm * 1.4)) * (0.58 - uStorm * 0.22);
      float disc = smoothstep(0.036, 0.020, dist) * (1.0 - uStorm * 0.85);
      col += uSunCol * (glow + disc * 0.85);
      // Soft desert wind-streaked clouds / dust bands
      float band = sin(vUv.x * 7.0 + uTime * (0.08 + uStorm * 0.9) + sin(vUv.y * 14.0)) * 0.5 + 0.5;
      col = mix(col, uHor * 1.06, band * (0.06 + uStorm * 0.24) * (1.0 - y * 0.6));
      // Subtle twinkling stars at night
      if (uStars > 0.02 && y > 0.08) {
        vec2 cell = floor(vUv * vec2(210.0 * uAspect, 210.0));
        vec2 f = fract(vUv * vec2(210.0 * uAspect, 210.0)) - 0.5;
        float r = hash(cell);
        if (r > 0.992) {
          float tw = 0.65 + 0.35 * sin(uTime * 2.4 + r * 90.0);
          float st = smoothstep(0.32, 0.04, length(f)) * uStars * smoothstep(0.08, 0.42, y) * tw;
          col += vec3(0.88, 0.93, 1.0) * st;
        }
      }
      gl_FragColor = vec4(col, 1.0);
    }
  `;

  const TERRAIN_VS = `
    attribute vec2 aUv;
    uniform sampler2D uDem;
    uniform mat4 uVP;
    uniform float uScaleXZ, uScaleY;
    varying vec2 vUv;
    varying vec3 vWorld;
    varying float vH;
    void main() {
      vec4 t = texture2D(uDem, aUv);
      float h = t.r;
      vec3 w = vec3((aUv.x - 0.5) * uScaleXZ, h * uScaleY, (aUv.y - 0.5) * uScaleXZ);
      vUv = aUv;
      vWorld = w;
      vH = h;
      gl_Position = uVP * vec4(w, 1.0);
    }
  `;

  const TERRAIN_FS = `
    precision highp float;
    varying vec2 vUv;
    varying vec3 vWorld;
    varying float vH;
    uniform sampler2D uDem;
    uniform vec3 uSunDir, uSunCol, uLit, uShd, uFog, uCamPos;
    uniform float uTime, uStorm, uNight, uContours, uFocusU, uFocusV;

    void main() {
      vec4 t = texture2D(uDem, vUv);
      float sandMask = t.a;
      vec3 n = normalize(vec3(t.g * 2.0 - 1.0, 0.58, t.b * 2.0 - 1.0));

      // Prevailing WNW wind ripples perpendicular to (0.902, 0.431)
      float ripPhase = dot(vWorld.xz, vec2(0.902, 0.431)) * 46.0 + sin(dot(vWorld.xz, vec2(-0.431, 0.902)) * 8.0) * 1.2;
      float rip = sin(ripPhase) * 0.028 * sandMask;
      n = normalize(n + vec3(0.902 * rip, 0.0, 0.431 * rip));

      float ndl = clamp(dot(n, uSunDir), 0.0, 1.0);
      // Warm bounce fill in shadow troughs so daytime sand stays luminous & never muddy
      float hemi = clamp(n.y * 0.5 + 0.5, 0.0, 1.0);
      vec3 baseLit = mix(uLit * vec3(0.86, 0.82, 0.76), uLit, sandMask);
      vec3 baseShd = mix(uShd * vec3(0.84, 0.80, 0.76), uShd, sandMask);
      vec3 col = mix(baseShd, baseLit, smoothstep(0.06, 0.82, ndl));
      col += uLit * hemi * 0.11 * (1.0 - uNight * 0.72);

      // Subtle sunlit quartz sand glints on windward faces
      vec3 viewDir = normalize(uCamPos - vWorld);
      vec3 halfV = normalize(uSunDir + viewDir);
      float spec = pow(clamp(dot(n, halfV), 0.0, 1.0), 34.0) * sandMask * (0.28 - uStorm * 0.22);
      col += uSunCol * spec * (0.55 + 0.45 * sin(vWorld.x * 160.0) * cos(vWorld.z * 160.0));

      // Delicate topographic contour lines during the interactive 7.6-mile map stage
      if (uContours > 0.01) {
        float levels = vH * 14.0;
        float f = abs(fract(levels) - 0.5);
        float cLine = smoothstep(0.455, 0.49, f) * uContours;
        col = mix(col, vec3(0.32, 0.16, 0.07), cLine * 0.34);
        // Subtle warm highlight ring around selected landmark
        float fd = length(vUv - vec2(uFocusU, uFocusV));
        float ring = smoothstep(0.036, 0.026, fd) * smoothstep(0.014, 0.024, fd) * uContours;
        col = mix(col, vec3(1.0, 0.82, 0.24), ring * 0.7);
      }

      // Midnight police red/blue strobes + sweeping Sheriff helicopter searchlight!
      if (uNight > 0.04) {
        float flashR = smoothstep(0.15, 0.95, sin(uTime * 11.5)) * smoothstep(0.0, 0.4, sin(uTime * 2.8));
        float flashB = smoothstep(0.15, 0.95, -sin(uTime * 11.5)) * smoothstep(0.0, 0.4, -sin(uTime * 2.8));
        vec2 patrolPos = vec2(-0.45, -0.30);
        float pd = length(vWorld.xz - patrolPos);
        float pAtten = exp(-pd * 1.45) * uNight;
        col += vec3(1.0, 0.14, 0.10) * flashR * pAtten * 0.85;
        col += vec3(0.14, 0.42, 1.0) * flashB * pAtten * 0.85;

        // Sweeping volumetric searchlight pool across the sand
        vec2 spotCenter = vec2(sin(uTime * 0.55) * 1.15, cos(uTime * 0.42) * 0.85 - 0.15);
        float sd = length(vWorld.xz - spotCenter);
        float beam = smoothstep(0.75, 0.08, sd) * uNight;
        col += vec3(0.86, 0.93, 1.0) * beam * (0.48 + 0.35 * ndl);
      }

      // Distance aerial perspective fog seamlessly into sky horizon
      float dist = length(uCamPos - vWorld);
      float fogDensity = mix(0.095, 0.28, uStorm);
      float fogAmt = clamp(1.0 - exp(-pow(max(0.0, dist - 2.2) * fogDensity, 1.45)), 0.0, 0.96);
      col = mix(col, uFog, fogAmt);

      gl_FragColor = vec4(col, 1.0);
    }
  `;

  const GRAIN_VS = `
    attribute vec3 aSeed;
    uniform float uTime, uSpeed, uStorm, uNight, uDpr;
    varying float vAlpha;
    void main() {
      float vx = (0.14 + aSeed.z * 0.35) * (1.0 + uStorm * 3.8 + uSpeed * 2.6);
      float x = fract(aSeed.x + uTime * vx) * 2.0 - 1.0;
      float y = fract(aSeed.y - uTime * (0.015 + uSpeed * 0.12) + sin(uTime * 0.9 + aSeed.z * 12.0) * 0.025) * 2.0 - 1.0;
      gl_Position = vec4(x, y, 0.0, 1.0);
      gl_PointSize = (1.6 + aSeed.z * 2.4 + uStorm * 1.8) * uDpr;
      vAlpha = (0.16 + aSeed.z * 0.28) * (1.0 + uStorm * 1.15 + uSpeed * 0.65) * (1.0 - uNight * 0.45);
    }
  `;
  const GRAIN_FS = `
    precision mediump float;
    varying float vAlpha;
    uniform vec3 uGrainCol;
    void main() {
      float d = length(gl_PointCoord - 0.5);
      float a = smoothstep(0.5, 0.08, d) * clamp(vAlpha, 0.0, 0.65);
      gl_FragColor = vec4(uGrainCol, a);
    }
  `;

  function buildGridGeometry(n) {
    const verts = new Float32Array(n * n * 2);
    let k = 0;
    for (let j = 0; j < n; j++) {
      const v = j / (n - 1);
      for (let i = 0; i < n; i++) {
        verts[k++] = i / (n - 1);
        verts[k++] = v;
      }
    }
    const idx = new Uint16Array((n - 1) * (n - 1) * 6);
    let m = 0;
    for (let j = 0; j < n - 1; j++) {
      for (let i = 0; i < n - 1; i++) {
        const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
        idx[m++] = a; idx[m++] = c; idx[m++] = b;
        idx[m++] = b; idx[m++] = c; idx[m++] = d;
      }
    }
    return { verts, idx };
  }

  function initDunesGL(canvas) {
    if (!canvas) return null;
    const opts = { alpha: false, antialias: true, depth: true, powerPreference: 'high-performance' };
    const gl = canvas.getContext('webgl2', opts) || canvas.getContext('webgl', opts);
    if (!gl) {
      document.documentElement.classList.add('no-webgl');
      return null;
    }

    const skyProg = createProgram(gl, SKY_VS, SKY_FS);
    const terProg = createProgram(gl, TERRAIN_VS, TERRAIN_FS);
    const grnProg = createProgram(gl, GRAIN_VS, GRAIN_FS);
    if (!skyProg || !terProg || !grnProg) {
      document.documentElement.classList.add('no-webgl');
      return null;
    }

    document.documentElement.classList.add('has-gl');

    // Full-screen triangle for sky
    const skyBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, skyBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

    // Terrain 148x148 mesh
    const { verts, idx } = buildGridGeometry(GRID);
    const terVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, terVbo);
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
    const terIbo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, terIbo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);

    // Wind-blown sand grains
    const grainCount = window.innerWidth < 700 ? GRAINS_MOBILE : GRAINS_DESKTOP;
    const gSeeds = new Float32Array(grainCount * 3);
    for (let i = 0; i < grainCount; i++) {
      gSeeds[i * 3] = Math.random();
      gSeeds[i * 3 + 1] = Math.random();
      gSeeds[i * 3 + 2] = Math.random();
    }
    const grnBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, grnBuf);
    gl.bufferData(gl.ARRAY_BUFFER, gSeeds, gl.STATIC_DRAW);

    // Terrain texture (starts with a tiny neutral sand placeholder until glamis-dem.png decodes)
    const demTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, demTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([90, 128, 128, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const SCALE_XZ = 10.0;
    const SCALE_Y = 0.72; // exaggerated slightly for sweeping desert grandeur while preserving true USGS ridges

    // Decoded CPU height lookup (512x512 Float32) for live altimeter + exact 3D->2D pin projection
    let heightGrid = null;
    let demSize = 0;

    function sampleHeight01(u, v) {
      if (!heightGrid) return 0.3;
      const x = clamp(u, 0, 1) * (demSize - 1);
      const y = clamp(v, 0, 1) * (demSize - 1);
      const x0 = Math.floor(x), y0 = Math.floor(y);
      const x1 = Math.min(demSize - 1, x0 + 1), y1 = Math.min(demSize - 1, y0 + 1);
      const fx = x - x0, fy = y - y0;
      const a = heightGrid[y0 * demSize + x0], b = heightGrid[y0 * demSize + x1];
      const c = heightGrid[y1 * demSize + x0], d = heightGrid[y1 * demSize + x1];
      return lerp(lerp(a, b, fx), lerp(c, d, fx), fy);
    }

    // Load real 512x512 USGS 3DEP glamis-dem.png and compute analytical normals
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      const w = img.naturalWidth, h = img.naturalHeight;
      const off = document.createElement('canvas');
      off.width = w; off.height = h;
      const ctx = off.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      const src = ctx.getImageData(0, 0, w, h).data;
      const H = new Float32Array(w * h);
      const rgba = new Uint8Array(w * h * 4);
      for (let i = 0; i < w * h; i++) {
        const hi = src[i * 4], lo = src[i * 4 + 1];
        H[i] = ((hi << 8) | lo) / 65535.0;
      }
      // Smooth heights slightly for silky wind-carved dune normals (keeps raw H for elevation readout)
      const Hs = new Float32Array(w * h);
      for (let j = 0; j < h; j++) {
        const jm = Math.max(0, j - 1), jp = Math.min(h - 1, j + 1);
        for (let i = 0; i < w; i++) {
          const im = Math.max(0, i - 1), ip = Math.min(w - 1, i + 1);
          Hs[j * w + i] = (
            H[jm * w + im] + 2 * H[jm * w + i] + H[jm * w + ip] +
            2 * H[j * w + im] + 4 * H[j * w + i] + 2 * H[j * w + ip] +
            H[jp * w + im] + 2 * H[jp * w + i] + H[jp * w + ip]
          ) / 16.0;
        }
      }
      // Compute silky analytical normals from smoothed 16-bit USGS heights
      const stepScale = 12.5; // sculptural wind-carved dunes without noisy speckle
      for (let j = 0; j < h; j++) {
        const jm = Math.max(0, j - 1), jp = Math.min(h - 1, j + 1);
        for (let i = 0; i < w; i++) {
          const im = Math.max(0, i - 1), ip = Math.min(w - 1, i + 1);
          const dx = (Hs[j * w + ip] - Hs[j * w + im]) * stepScale;
          const dz = (Hs[jp * w + i] - Hs[jm * w + i]) * stepScale;
          const inv = 1 / Math.hypot(dx, 1.0, dz);
          const nx = -dx * inv, nz = -dz * inv;
          const idx4 = (j * w + i) * 4;
          rgba[idx4] = Math.round(clamp(H[j * w + i], 0, 1) * 255);
          rgba[idx4 + 1] = Math.round(clamp(nx * 0.5 + 0.5, 0, 1) * 255);
          rgba[idx4 + 2] = Math.round(clamp(nz * 0.5 + 0.5, 0, 1) * 255);
          rgba[idx4 + 3] = src[idx4 + 2]; // real sand mask from B channel
        }
      }
      heightGrid = H;
      demSize = w;
      gl.bindTexture(gl.TEXTURE_2D, demTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
      state.dirty = true;
    };
    img.src = 'data/glamis-dem.png';

    // Uniform locations cached once
    const skyU = {
      aPos: gl.getAttribLocation(skyProg, 'aPos'),
      uTop: gl.getUniformLocation(skyProg, 'uTop'),
      uHor: gl.getUniformLocation(skyProg, 'uHor'),
      uSunCol: gl.getUniformLocation(skyProg, 'uSunCol'),
      uSunDir: gl.getUniformLocation(skyProg, 'uSunDir'),
      uStorm: gl.getUniformLocation(skyProg, 'uStorm'),
      uNight: gl.getUniformLocation(skyProg, 'uNight'),
      uStars: gl.getUniformLocation(skyProg, 'uStars'),
      uTime: gl.getUniformLocation(skyProg, 'uTime'),
      uAspect: gl.getUniformLocation(skyProg, 'uAspect'),
      uHorizonY: gl.getUniformLocation(skyProg, 'uHorizonY'),
    };
    const terU = {
      aUv: gl.getAttribLocation(terProg, 'aUv'),
      uDem: gl.getUniformLocation(terProg, 'uDem'),
      uVP: gl.getUniformLocation(terProg, 'uVP'),
      uScaleXZ: gl.getUniformLocation(terProg, 'uScaleXZ'),
      uScaleY: gl.getUniformLocation(terProg, 'uScaleY'),
      uSunDir: gl.getUniformLocation(terProg, 'uSunDir'),
      uSunCol: gl.getUniformLocation(terProg, 'uSunCol'),
      uLit: gl.getUniformLocation(terProg, 'uLit'),
      uShd: gl.getUniformLocation(terProg, 'uShd'),
      uFog: gl.getUniformLocation(terProg, 'uFog'),
      uCamPos: gl.getUniformLocation(terProg, 'uCamPos'),
      uTime: gl.getUniformLocation(terProg, 'uTime'),
      uStorm: gl.getUniformLocation(terProg, 'uStorm'),
      uNight: gl.getUniformLocation(terProg, 'uNight'),
      uContours: gl.getUniformLocation(terProg, 'uContours'),
      uFocusU: gl.getUniformLocation(terProg, 'uFocusU'),
      uFocusV: gl.getUniformLocation(terProg, 'uFocusV'),
    };
    const grnU = {
      aSeed: gl.getAttribLocation(grnProg, 'aSeed'),
      uTime: gl.getUniformLocation(grnProg, 'uTime'),
      uSpeed: gl.getUniformLocation(grnProg, 'uSpeed'),
      uStorm: gl.getUniformLocation(grnProg, 'uStorm'),
      uNight: gl.getUniformLocation(grnProg, 'uNight'),
      uDpr: gl.getUniformLocation(grnProg, 'uDpr'),
      uGrainCol: gl.getUniformLocation(grnProg, 'uGrainCol'),
    };

    const state = {
      progress: 0,
      mapWeight: 0, // 1 when inside #terrain interactive relief chapter
      scrollSpeed: 0,
      yawOffset: 0,
      pitchOffset: 0,
      sunOffset: 0,
      focusU: 0.388,
      focusV: 0.368,
      curFocusU: 0.388,
      curFocusV: 0.368,
      dpr: 1,
      w: 1,
      h: 1,
      vp: new Float32Array(16),
      camU: 0.5,
      camV: 0.5,
      reduced: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      dirty: true,
    };

    function resize() {
      const cap = window.innerWidth < 768 ? 1.5 : 1.75;
      state.dpr = Math.min(window.devicePixelRatio || 1, cap);
      state.w = Math.max(1, Math.round(window.innerWidth * state.dpr));
      state.h = Math.max(1, Math.round(window.innerHeight * state.dpr));
      if (canvas.width !== state.w || canvas.height !== state.h) {
        canvas.width = state.w;
        canvas.height = state.h;
      }
      gl.viewport(0, 0, state.w, state.h);
      state.dirty = true;
    }
    resize();
    window.addEventListener('resize', resize, { passive: true });

    // Project a world terrain UV (0..1, 0..1) into CSS pixel screen coordinates
    function projectUV(u, v) {
      const wx = (u - 0.5) * SCALE_XZ;
      const wy = sampleHeight01(u, v) * SCALE_Y + 0.05;
      const wz = (v - 0.5) * SCALE_XZ;
      const m = state.vp;
      const cx = m[0] * wx + m[4] * wy + m[8] * wz + m[12];
      const cy = m[1] * wx + m[5] * wy + m[9] * wz + m[13];
      const cz = m[2] * wx + m[6] * wy + m[10] * wz + m[14];
      const cw = m[3] * wx + m[7] * wy + m[11] * wz + m[15];
      if (cw <= 0.05) return null;
      const ndcX = cx / cw, ndcY = cy / cw, ndcZ = cz / cw;
      if (ndcZ < -1 || ndcZ > 1) return null;
      return {
        x: (ndcX * 0.5 + 0.5) * window.innerWidth,
        y: (0.5 - ndcY * 0.5) * window.innerHeight,
        inView: Math.abs(ndcX) < 1.05 && Math.abs(ndcY) < 1.02,
      };
    }

    function render(nowMs) {
      const t = state.reduced ? 0 : nowMs * 0.001;
      const p = state.progress;
      const mw = state.mapWeight;

      // Smoothly glide landmark focus
      state.curFocusU += (state.focusU - state.curFocusU) * 0.08;
      state.curFocusV += (state.focusV - state.curFocusV) * 0.08;

      const sky = sampleSky(p);

      // Apply interactive sun sweep when dragging on the USGS relief stage
      if (Math.abs(state.sunOffset) > 0.001) {
        const ca = Math.cos(state.sunOffset), sa = Math.sin(state.sunOffset);
        const dx = sky.dir[0] * ca - sky.dir[2] * sa;
        const dz = sky.dir[0] * sa + sky.dir[2] * ca;
        sky.dir[0] = dx;
        sky.dir[2] = dz;
      }

      // Flight camera path across real Glamis (NW -> center -> SE) blending smoothly into elevated 3D relief on #terrain
      const flightU = lerp(0.24, 0.74, p);
      const flightV = lerp(0.26, 0.72, p);
      const targetU = lerp(flightU, lerp(0.5, state.curFocusU, 0.42), mw);
      const targetV = lerp(flightV, lerp(0.5, state.curFocusV, 0.42), mw);
      state.camU = targetU;
      state.camV = targetV;

      const tx = (targetU - 0.5) * SCALE_XZ;
      const tz = (targetV - 0.5) * SCALE_XZ;
      const ty = sampleHeight01(targetU, targetV) * SCALE_Y;

      const yaw = lerp(-0.55 + p * 0.85, -0.35 + state.yawOffset, mw);
      const pitch = lerp(0.24, clamp(0.68 + state.pitchOffset, 0.34, 1.12), mw);
      const dist = lerp(2.85, window.innerWidth < 680 ? 7.2 : 6.1, mw);

      const eye = [
        tx + Math.sin(yaw) * Math.cos(pitch) * dist,
        ty + Math.sin(pitch) * dist + lerp(0.22, 0.10, mw),
        tz + Math.cos(yaw) * Math.cos(pitch) * dist,
      ];
      const look = [tx, ty + lerp(0.18, -0.15, mw), tz];

      const aspect = state.w / state.h;
      const fov = (window.innerWidth < 680 ? 52 : 44) * Math.PI / 180;
      const proj = matPerspective(fov, aspect, 0.1, 45.0);
      const view = matLookAt(eye, look);
      state.vp = matMul(proj, view);

      // 1. Sky dome pass
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.useProgram(skyProg);
      gl.bindBuffer(gl.ARRAY_BUFFER, skyBuf);
      gl.enableVertexAttribArray(skyU.aPos);
      gl.vertexAttribPointer(skyU.aPos, 2, gl.FLOAT, false, 0, 0);
      gl.uniform3fv(skyU.uTop, sky.top);
      gl.uniform3fv(skyU.uHor, sky.hor);
      gl.uniform3fv(skyU.uSunCol, sky.sun);
      gl.uniform3fv(skyU.uSunDir, sky.dir);
      gl.uniform1f(skyU.uStorm, sky.storm);
      gl.uniform1f(skyU.uNight, sky.night);
      gl.uniform1f(skyU.uStars, sky.stars);
      gl.uniform1f(skyU.uTime, t);
      gl.uniform1f(skyU.uAspect, aspect);
      gl.uniform1f(skyU.uHorizonY, lerp(0.42, 0.72, mw));
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // 2. Real USGS 3DEP terrain mesh pass
      gl.enable(gl.DEPTH_TEST);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.useProgram(terProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, demTex);
      gl.uniform1i(terU.uDem, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, terVbo);
      gl.enableVertexAttribArray(terU.aUv);
      gl.vertexAttribPointer(terU.aUv, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, terIbo);
      gl.uniformMatrix4fv(terU.uVP, false, state.vp);
      gl.uniform1f(terU.uScaleXZ, SCALE_XZ);
      gl.uniform1f(terU.uScaleY, SCALE_Y);
      gl.uniform3fv(terU.uSunDir, sky.dir);
      gl.uniform3fv(terU.uSunCol, sky.sun);
      gl.uniform3fv(terU.uLit, sky.lit);
      gl.uniform3fv(terU.uShd, sky.shd);
      gl.uniform3fv(terU.uFog, sky.fog);
      gl.uniform3fv(terU.uCamPos, eye);
      gl.uniform1f(terU.uTime, t);
      gl.uniform1f(terU.uStorm, sky.storm);
      gl.uniform1f(terU.uNight, sky.night);
      gl.uniform1f(terU.uContours, mw);
      gl.uniform1f(terU.uFocusU, state.curFocusU);
      gl.uniform1f(terU.uFocusV, state.curFocusV);
      gl.drawElements(gl.TRIANGLES, idx.length, gl.UNSIGNED_SHORT, 0);

      // 3. Wind-blown sand grains pass (velocity + storm reactive)
      if (!state.reduced) {
        gl.disable(gl.DEPTH_TEST);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.useProgram(grnProg);
        gl.bindBuffer(gl.ARRAY_BUFFER, grnBuf);
        gl.enableVertexAttribArray(grnU.aSeed);
        gl.vertexAttribPointer(grnU.aSeed, 3, gl.FLOAT, false, 0, 0);
        gl.uniform1f(grnU.uTime, t);
        gl.uniform1f(grnU.uSpeed, state.scrollSpeed);
        gl.uniform1f(grnU.uStorm, sky.storm);
        gl.uniform1f(grnU.uNight, sky.night);
        gl.uniform1f(grnU.uDpr, state.dpr);
        const grainCol = mix3([1.0, 0.90, 0.68], [0.96, 0.66, 0.34], sky.storm);
        gl.uniform3fv(grnU.uGrainCol, grainCol);
        gl.drawArrays(gl.POINTS, 0, grainCount);
      }
    }

    return {
      state,
      render,
      projectUV,
      sampleHeight01,
    };
  }

  window.initDunesGL = initDunesGL;
})();
