// Runs the film stage's own GLSL in headless Chromium on SwiftShader, outside
// any host: the stage's helpers and body inside a bare fragment shader, the
// stock atlases as rgba16f textures, one pixel per scene colour, read back in
// float32. A mask copy's inter-stage values start unset, so this is the stage
// itself. Playwright comes from a SafeLight checkout, found as test/gpu/run.cjs
// finds one; nothing is written there.
"use strict";

const fs = require("fs");
const path = require("path");

const extension = path.resolve(__dirname, "..");
const isCheckout = (dir) => fs.existsSync(path.join(dir, "node_modules", "playwright"));
const candidates = process.env.SAFELIGHT_CORE
  ? [path.resolve(process.env.SAFELIGHT_CORE)]
  : [path.join(extension, "..", "SafeLight"), path.join(extension, "..", "..", "SafeLight")];

function playwright() {
  const core = candidates.find(isCheckout);
  if (!core) throw new Error(`No SafeLight checkout with Playwright found (tried ${candidates.join(", ")}); set SAFELIGHT_CORE`);
  return require(require.resolve("playwright", { paths: [core] }));
}

// Opaque spectral bins carry a base density past binary16's largest value; the
// GPU rig stores that largest value instead, as here.
const HALF_MAX = 65504;
const b64 = (f32) => Buffer.from(f32.buffer, f32.byteOffset, f32.byteLength).toString("base64");

const FILM_UNIFORMS = ["sfExposure", "sfPrintExp", "sfCouplerAmt", "sfContrast", "sfFiltM", "sfFiltY"];

function fragment(stage) {
  return `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D filmTc;
uniform sampler2D filmCurves;
uniform sampler2D filmSpec;
uniform int sfStock;
${FILM_UNIFORMS.map((u) => `uniform float ${u};`).join("\n")}
uniform vec3 uScene[16];
out vec4 outColour;
${stage.helpers}
void main() {
  vec3 lin = uScene[int(gl_FragCoord.x)];
  vec4 isv_spektrafilmScene = vec4(0.0);
  vec4 isv_spektrafilmLive = vec4(0.0);
  vec2 isv_spektrafilmFilt = vec2(0.0);
  float isv_spektrafilmStock = 0.0;
${stage.glsl}
  outColour = vec4(lin, 1.0);
}`;
}

/** In the page: compiles the stage, uploads the atlases, and develops each
 *  job's scene colours (at most 16) with its settings. */
function pageRun({ source, atlases, jobs }) {
  const canvas = document.createElement("canvas");
  canvas.width = 16;
  canvas.height = 1;
  const gl = canvas.getContext("webgl2");
  if (!gl) throw new Error("no WebGL2");
  if (!gl.getExtension("EXT_color_buffer_float")) throw new Error("no float render targets");
  const compile = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "compile failed");
    return s;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, "#version 300 es\nin vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }"));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, source));
  gl.bindAttribLocation(prog, 0, "p");
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? "link failed");
  gl.useProgram(prog);

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const decode = (s) => {
    const bin = atob(s);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Float32Array(bytes.buffer);
  };
  ["filmTc", "filmCurves", "filmSpec"].forEach((key, unit) => {
    const a = atlases[key];
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, a.width, a.height, 0, gl.RGBA, gl.FLOAT, decode(a.data));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.uniform1i(gl.getUniformLocation(prog, key), unit);
  });

  gl.activeTexture(gl.TEXTURE3);
  const target = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, target);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 16, 1, 0, gl.RGBA, gl.FLOAT, null);
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
  gl.viewport(0, 0, 16, 1);

  return jobs.map(({ stock, settings, scenes }) => {
    gl.uniform1i(gl.getUniformLocation(prog, "sfStock"), stock);
    for (const [key, value] of Object.entries(settings)) gl.uniform1f(gl.getUniformLocation(prog, key), value);
    const flat = new Float32Array(48);
    scenes.forEach((c, i) => flat.set(c, i * 3));
    gl.uniform3fv(gl.getUniformLocation(prog, "uScene"), flat);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const out = new Float32Array(64);
    gl.readPixels(0, 0, 16, 1, gl.RGBA, gl.FLOAT, out);
    return scenes.map((_, i) => [out[i * 4], out[i * 4 + 1], out[i * 4 + 2]]);
  });
}

const AT_REST = { sfExposure: 0, sfPrintExp: 1, sfCouplerAmt: 1, sfContrast: 1, sfFiltM: 0, sfFiltY: 0 };

/** Develops each job ({ stock, settings, scenes }) through `stage`, which
 *  reads `atlases` (buildAtlases), and resolves to each scene's print colour. */
async function develop(stage, atlases, jobs) {
  const { chromium } = playwright();
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.SAFELIGHT_TEST_CHROME || undefined,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  try {
    const page = await browser.newPage();
    const sent = {
      filmTc: { width: atlases.filmTc.width, height: atlases.filmTc.height, data: b64(atlases.filmTc.data) },
      filmCurves: { width: atlases.filmCurves.width, height: atlases.filmCurves.height, data: b64(atlases.filmCurves.data) },
      filmSpec: {
        width: atlases.filmSpec.width,
        height: atlases.filmSpec.height,
        data: b64(atlases.filmSpec.data.map((v) => Math.min(v, HALF_MAX))),
      },
    };
    return await page.evaluate(pageRun, {
      source: fragment(stage),
      atlases: sent,
      jobs: jobs.map((j) => ({ ...j, settings: { ...AT_REST, ...j.settings } })),
    });
  } finally {
    await browser.close();
  }
}

module.exports = { develop };
