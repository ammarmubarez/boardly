"use client";
import { useEffect, useRef } from "react";
import type { SlideEffect } from "@/lib/design";

/**
 * A slow field of twinkling dust that drifts in waves behind a slide, after the backdrop on thobewear.com:
 * a grid of points laid back almost flat, rippled by two crossing waves, each point twinkling on its own
 * phase. Drawn with plain WebGL (no libraries) at a modest resolution and 30 fps so TV sticks can run it.
 * If WebGL isn't available the slide simply shows its plain background.
 */
// The sheet is tilted back 0.5 rad and made big enough that, seen from the camera, it reaches past every edge of
// the screen (a steeper tilt puts its far edge, the "horizon", partway down the screen and leaves the top empty).
const X0 = -16, X1 = 16, Y0 = -5.5, Y1 = 11.5, SPACING = 0.18;
const COLS = Math.round((X1 - X0) / SPACING), ROWS = Math.round((Y1 - Y0) / SPACING);
const W = 1280, H = 720; // drawing resolution; the dots are soft, so this is plenty for a 1080p TV

const VERT = `
attribute vec2 aPos; attribute float aSeed;
uniform float uTime, uSize, uAspect;
varying float vGlow, vTwinkle;
void main() {
  vec3 p = vec3(aPos, 0.0);
  float w1 = sin(p.x * 0.55 + uTime * 0.6 + aSeed);
  float w2 = cos(p.y * 0.40 - uTime * 0.45 + aSeed * 0.5);
  p.z += (w1 + w2) * 0.9;
  p.x += sin(uTime * 0.2 + aSeed) * 0.05;
  vGlow = (w1 + w2) * 0.25 + 0.5;
  vTwinkle = pow(0.5 + 0.5 * sin(uTime * 1.8 + aSeed * 6.2831), 2.5);
  // lay the sheet back (rotate about X), then view it from a camera at (0, 0.6, 9) looking at the origin
  float c = cos(-0.5), s = sin(-0.5);
  vec3 q = vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c);
  float tilt = atan(0.6, 9.0), ct = cos(tilt), st = sin(tilt);
  vec3 v = vec3(q.x, (q.y - 0.6) * ct + (q.z - 9.0) * st, -(q.y - 0.6) * st + (q.z - 9.0) * ct);
  float f = 1.7320508; // 1 / tan(60deg / 2)
  float depth = max(0.1, -v.z);
  gl_Position = vec4(v.x * f / uAspect, v.y * f, (depth - 1.0) / 50.0 * depth, depth);
  gl_PointSize = uSize * (0.7 + 0.6 * vTwinkle) / depth;
}`;

const FRAG = `
precision mediump float;
uniform vec3 uLow, uHigh; uniform float uAlpha;
varying float vGlow, vTwinkle;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float halo = smoothstep(0.5, 0.0, d), core = smoothstep(0.16, 0.0, d);
  float alpha = (halo * 0.65 + core * 0.5) * uAlpha * mix(0.35, 1.0, vTwinkle);
  vec3 col = mix(uLow, uHigh, smoothstep(0.2, 1.0, vGlow)) + core * vTwinkle * 0.4;
  gl_FragColor = vec4(col * alpha, alpha); // premultiplied; blended additively so dots glow on dark boards
}`;

const rgbCache = new Map<string, [number, number, number]>();
function rgb(hex: string): [number, number, number] {
  const hit = rgbCache.get(hex);
  if (hit) return hit;
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = m ? parseInt(m[1], 16) : 0xffffff;
  const out: [number, number, number] = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  rgbCache.set(hex, out);
  return out;
}

export function Sparkles({ effect, animate = true }: { effect: SlideEffect; animate?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const live = useRef(effect);
  live.current = effect;

  useEffect(() => {
    const canvas = ref.current;
    const gl = canvas?.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: "low-power" });
    if (!canvas || !gl) return;

    const shader = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const vs = shader(gl.VERTEX_SHADER, VERT);
    const fs = shader(gl.FRAGMENT_SHADER, FRAG);
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteShader(vs); gl.deleteShader(fs); gl.deleteProgram(prog);
      return;
    }
    gl.useProgram(prog);

    const data = new Float32Array(COLS * ROWS * 3);
    for (let y = 0, i = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      data[i++] = X0 + x * SPACING; data[i++] = Y0 + y * SPACING; data[i++] = Math.random() * Math.PI * 2;
    }
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(prog, "aPos"), aSeed = gl.getAttribLocation(prog, "aSeed");
    gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 12, 0);
    gl.enableVertexAttribArray(aSeed); gl.vertexAttribPointer(aSeed, 1, gl.FLOAT, false, 12, 8);
    const uTime = gl.getUniformLocation(prog, "uTime");
    const uLow = gl.getUniformLocation(prog, "uLow");
    const uHigh = gl.getUniformLocation(prog, "uHigh");
    const uAlpha = gl.getUniformLocation(prog, "uAlpha");
    gl.viewport(0, 0, W, H);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    gl.clearColor(0, 0, 0, 0);
    gl.uniform1f(gl.getUniformLocation(prog, "uAspect"), W / H);
    gl.uniform1f(gl.getUniformLocation(prog, "uSize"), 32 * (H / 900)); // bigger than ThobeWear's: the flatter sheet puts more dots far from the camera

    let raf = 0, last = 0;
    const start = performance.now();
    const draw = (now: number) => {
      if (animate) raf = requestAnimationFrame(draw);
      if (animate && (document.hidden || now - last < 32)) return; // ~30 fps
      last = now;
      const e = live.current;
      gl.uniform1f(uTime, animate ? (now - start) / 1000 : 1.2);
      gl.uniform3fv(uLow, rgb(e.color));
      gl.uniform3fv(uHigh, rgb(e.highlight ?? "#ffffff"));
      gl.uniform1f(uAlpha, Math.max(0, Math.min(1, e.strength ?? 0.7)));
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.POINTS, 0, COLS * ROWS);
    };
    raf = requestAnimationFrame(draw);
    // Only stop drawing and free program/buffer/shaders: releasing the context would leave a dead canvas if React re-runs this effect.
    return () => {
      cancelAnimationFrame(raf);
      gl.deleteBuffer(buf);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      gl.deleteProgram(prog);
    };
  }, [animate, animate ? "" : JSON.stringify(effect)]); // eslint-disable-line react-hooks/exhaustive-deps

  return <canvas ref={ref} width={W} height={H} aria-hidden style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }} />;
}
