import type { SurfaceTelemetry } from '@capgo/capacitor-native-surface';

import type { ShaderPreset, ShaderUniforms } from './definitions';

export interface WebShaderControlTarget {
  applyPreset(preset: ShaderPreset): void;
  applyUniforms(uniforms: ShaderUniforms): void;
}

const activeWebSurfaces = new Map<string, WebShaderControlTarget>();
const customWebShaders = new Map<string, string>();

export function registerWebShaderSurface(surfaceId: string, target: WebShaderControlTarget): void {
  activeWebSurfaces.set(surfaceId, target);
}

export function unregisterWebShaderSurface(surfaceId: string): void {
  activeWebSurfaces.delete(surfaceId);
}

export function getWebShaderSurface(surfaceId: string): WebShaderControlTarget | undefined {
  return activeWebSurfaces.get(surfaceId);
}

export function registerCustomWebShader(id: string, glslSource: string): boolean {
  const trimmed = glslSource.trim();
  if (!trimmed) {
    return false;
  }
  // Validate compilation against an offscreen WebGL2 context when available
  if (typeof document !== 'undefined') {
    const testCanvas = document.createElement('canvas');
    const gl = testCanvas.getContext('webgl2');
    if (gl) {
      const fullSource = normalizeCustomGlslSource(trimmed);
      const shader = gl.createShader(gl.FRAGMENT_SHADER);
      if (shader) {
        gl.shaderSource(shader, fullSource);
        gl.compileShader(shader);
        const ok = Boolean(gl.getShaderParameter(shader, gl.COMPILE_STATUS));
        gl.deleteShader(shader);
        if (!ok) {
          return false;
        }
      }
    }
  }
  customWebShaders.set(id, trimmed);
  return true;
}

export function listCustomWebShaders(): string[] {
  return Array.from(customWebShaders.keys()).sort();
}

export function parseHexColor(hex?: string): [number, number, number, number] {
  if (!hex) {
    return [0.22, 0.74, 0.97, 0];
  }
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16) / 255;
    const g = parseInt(clean[1] + clean[1], 16) / 255;
    const b = parseInt(clean[2] + clean[2], 16) / 255;
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return [r, g, b, 1];
    }
  } else if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return [r, g, b, 1];
    }
  }
  return [0.22, 0.74, 0.97, 0];
}

function normalizeCustomGlslSource(source: string): string {
  if (source.includes('#version 300 es')) {
    return source;
  }
  return `#version 300 es
precision highp float;
in vec2 v_uv;
uniform float u_time;
uniform float u_aspect;
uniform vec2 u_touch;
uniform float u_touchActive;
uniform vec2 u_ripplePos;
uniform float u_rippleTime;
uniform float u_pinchScale;
uniform float u_speed;
uniform float u_intensity;
uniform vec4 u_tint;
uniform vec4 u_custom;
uniform float u_alphaMode;
out vec4 fragColor;
${source}
`;
}

const VERTEX_SHADER_SOURCE = `#version 300 es
out vec2 v_uv;
void main() {
  vec2 pos[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
  vec2 p = pos[gl_VertexID];
  v_uv = vec2((p.x + 1.0) * 0.5, (1.0 - p.y) * 0.5);
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

const FRAGMENT_HEADER = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform float u_time;
uniform float u_aspect;
uniform vec2 u_touch;
uniform float u_touchActive;
uniform vec2 u_ripplePos;
uniform float u_rippleTime;
uniform float u_pinchScale;
uniform float u_speed;
uniform float u_intensity;
uniform vec4 u_tint;
uniform vec4 u_custom;
uniform float u_alphaMode;
out vec4 fragColor;

vec3 iridescence(float angle, float t) {
  return 0.55 + 0.45 * cos(6.28318 * (angle * 1.15 + vec3(0.0, 0.33, 0.67) + t * 0.12));
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2d(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i + vec2(0.0, 0.0)), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * noise2d(p);
    p = rot * p * 2.03 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}

float rippleWave(vec2 p, float t) {
  float dt = t - u_rippleTime;
  if (dt < 0.0 || dt > 2.4) return 0.0;
  vec2 rp = p - (u_ripplePos - 0.5) * vec2(u_aspect, 1.0) * 2.0;
  float dist = length(rp);
  return exp(-pow((dist - dt * 1.3) * 8.5, 2.0)) * exp(-dt * 1.6);
}

vec3 applyTint(vec3 col) {
  if (u_tint.a > 0.5) {
    return mix(col, col * (0.45 + 1.15 * u_tint.rgb) + u_tint.rgb * 0.14, 0.65);
  }
  return col;
}

vec4 finalizeColor(vec3 rgb, float alpha, vec2 uv) {
  rgb = clamp(applyTint(rgb), 0.0, 1.0);
  alpha = clamp(alpha, 0.0, 1.0);
  if (u_alphaMode < 0.5) {
    vec2 grid = abs(fract(uv * vec2(12.0 * u_aspect, 12.0) - 0.5) - 0.5) / 0.04;
    float line = 1.0 - min(min(grid.x, grid.y), 1.0);
    vec3 bg = vec3(0.04, 0.06, 0.11) + vec3(0.07, 0.12, 0.20) * line * 0.45;
    return vec4(mix(bg, rgb, alpha), 1.0);
  }
  return vec4(rgb * alpha, alpha);
}
`;

const PRESET_BODIES: Record<string, string> = {
  'liquid-glass': `
void main() {
  float t = u_time * u_speed;
  vec2 p = (v_uv - 0.5) * vec2(u_aspect, 1.0) * 2.0;
  vec2 target = (u_touch - 0.5) * vec2(u_aspect, 1.0) * 2.0;
  vec2 center = mix(vec2(sin(t * 0.75) * 0.22, cos(t * 0.6) * 0.14), target * 0.72, u_touchActive * 0.85);
  vec2 q = p - center;
  float r = length(q);
  float angle = atan(q.y, q.x);
  float rip = rippleWave(p, u_time);

  float deform = (0.055 * sin(angle * 4.0 + t * 2.4) + 0.035 * cos(angle * 3.0 - t * 1.9)) * u_intensity;
  float rad = 0.64 * u_pinchScale + deform;
  float edge = smoothstep(rad + 0.04, rad - 0.05, r);

  vec2 nxy = q / max(rad, 0.001);
  float nz = sqrt(max(0.02, 1.0 - clamp(dot(nxy, nxy), 0.0, 0.98)));
  vec3 n = normalize(vec3(
    nxy.x + 0.16 * sin(q.y * 9.0 + t * 2.2) * u_intensity + rip * 0.35,
    nxy.y + 0.16 * cos(q.x * 9.0 - t * 1.8) * u_intensity + rip * 0.35,
    nz
  ));

  float fresnel = pow(1.0 - max(n.z, 0.0), 2.8);
  vec3 dispR = iridescence(n.x * 0.45 + fresnel * 1.15 + 0.02, t * 0.8);
  vec3 dispG = iridescence(n.x * 0.45 + fresnel * 1.15 + 0.06, t * 0.8);
  vec3 dispB = iridescence(n.x * 0.45 + fresnel * 1.15 + 0.11, t * 0.8);
  vec3 glassBody = vec3(dispR.r, dispG.g, dispB.b);

  vec3 light1 = normalize(vec3(cos(t * 0.9) * 0.75, sin(t * 0.8) * 0.65, 0.95));
  vec3 light2 = normalize(vec3(-0.65, -0.5, 0.7));
  vec3 refl = reflect(vec3(0.0, 0.0, -1.0), n);
  float spec1 = pow(max(dot(refl, light1), 0.0), 42.0);
  float spec2 = pow(max(dot(refl, light2), 0.0), 18.0);
  float caustic = pow(max(0.0, sin(q.x * 11.0 + t * 2.0) * cos(q.y * 11.0 - t * 1.7)), 3.0);

  vec3 rgb = mix(vec3(0.74, 0.90, 1.0), glassBody, 0.45 + 0.4 * fresnel)
           + vec3(1.0) * spec1 * (1.35 * u_intensity)
           + vec3(0.45, 0.88, 1.0) * (spec2 * 0.7 + caustic * 0.35 * u_intensity)
           + vec3(0.65, 0.95, 1.0) * rip * 1.15;

  float rimGlow = exp(-abs(r - rad) * 9.0) * 0.65;
  float alpha = edge * clamp(0.36 + fresnel * 0.58 + spec1 * 0.45, 0.0, 0.96) + rimGlow * 0.55 + rip * 0.75;
  fragColor = finalizeColor(rgb, alpha, v_uv);
}
`,
  'metallic-orb': `
void main() {
  float t = u_time * u_speed;
  vec2 p = (v_uv - 0.5) * vec2(u_aspect, 1.0) * 2.0;
  vec2 target = (u_touch - 0.5) * vec2(u_aspect, 1.0) * 2.0;
  vec2 orbCenter = mix(vec2(sin(t * 0.9) * 0.25, cos(t * 0.7) * 0.14), target * 0.65, u_touchActive * 0.85);
  vec2 q = p - orbCenter;
  float r = length(q);
  float angle = atan(q.y, q.x);
  float rip = rippleWave(p, u_time);

  float wobble = (0.045 * sin(angle * 5.0 + t * 3.1)
                + 0.032 * cos(angle * 3.0 - t * 2.3)
                + 0.020 * sin(r * 14.0 - t * 4.5)) * u_intensity;
  float radius = 0.58 * u_pinchScale + wobble;

  float alpha = r < radius
    ? 1.0 - smoothstep(radius - 0.025, radius, r)
    : clamp(exp(-(r - radius) * 5.2) * 0.55 + rip * 0.85, 0.0, 1.0);

  vec3 rgb = vec3(0.0);
  if (r < radius) {
    vec2 nxy = q / max(radius, 0.001);
    float nz = sqrt(max(0.0, 1.0 - dot(nxy, nxy)));
    vec3 n = normalize(vec3(
      nxy.x + 0.14 * sin(q.y * 12.0 + t * 2.5) * u_intensity + rip * 0.35,
      nxy.y + 0.14 * cos(q.x * 12.0 - t * 2.1) * u_intensity + rip * 0.35,
      nz
    ));
    vec3 light1 = normalize(vec3(cos(t * 1.3) * 0.8, sin(t * 1.1) * 0.7, 0.9));
    vec3 light2 = normalize(vec3(-0.7, -0.5, 0.6));
    vec3 refl = reflect(vec3(0.0, 0.0, -1.0), n);
    float fresnel = pow(1.0 - max(n.z, 0.0), 3.0);
    float envBand = smoothstep(-0.2, 0.85, sin(refl.x * 4.5 + refl.y * 3.0 + t * 0.8));
    vec3 chromeBase = mix(vec3(0.08, 0.10, 0.16), vec3(0.92, 0.96, 1.0), envBand);
    vec3 thinFilm = iridescence(dot(n, light1) * 0.7 + fresnel * 1.2, t);
    float spec1 = pow(max(dot(refl, light1), 0.0), 48.0);
    float spec2 = pow(max(dot(refl, light2), 0.0), 20.0);
    rgb = chromeBase * 0.55 + thinFilm * (0.45 + fresnel * 0.65)
        + vec3(1.0, 0.98, 0.95) * spec1 * (1.4 * u_intensity)
        + vec3(0.35, 0.75, 1.0) * spec2 * 0.7
        + vec3(0.4, 0.9, 1.0) * rip * 0.9;
  } else {
    vec3 haloCol = iridescence(angle * 0.16 + 0.25, t);
    rgb = haloCol * 1.1 + vec3(0.5, 0.95, 1.0) * rip * 1.2;
  }
  fragColor = finalizeColor(rgb, alpha, v_uv);
}
`,
  'aurora-fluid': `
void main() {
  float t = u_time * u_speed * 0.65;
  vec2 p = (v_uv - 0.5) * vec2(u_aspect, 1.0) * 2.0;
  vec2 target = (u_touch - 0.5) * vec2(u_aspect, 1.0) * 2.0;
  float rip = rippleWave(p, u_time);

  vec2 dTouch = p - target;
  float swirl = u_touchActive * exp(-dot(dTouch, dTouch) * 1.8) * 1.4;
  float cs = cos(swirl);
  float sn = sin(swirl);
  vec2 wp = mat2(cs, -sn, sn, cs) * p;

  float n1 = fbm(wp * (1.45 / max(0.4, u_pinchScale)) + vec2(t * 0.45, -t * 0.3));
  float n2 = fbm(wp * 2.2 - vec2(t * 0.35, t * 0.5) + vec2(n1 * 2.2));
  float ribbon1 = exp(-pow((wp.y + 0.45 * sin(wp.x * 1.8 + t) + (n1 - 0.5) * 1.1) * 3.0, 2.0));
  float ribbon2 = exp(-pow((wp.y - 0.25 + 0.5 * cos(wp.x * 1.5 - t * 0.8) + (n2 - 0.5) * 1.2) * 2.8, 2.0));

  vec3 colA = vec3(0.10, 0.92, 0.68);
  vec3 colB = vec3(0.24, 0.56, 1.0);
  vec3 colC = vec3(0.76, 0.30, 0.96);

  vec3 rgb = colA * ribbon1 * (1.15 * u_intensity)
           + mix(colB, colC, n2) * ribbon2 * (1.25 * u_intensity)
           + vec3(0.55, 0.95, 1.0) * rip * 1.0;

  float vignette = smoothstep(1.65, 0.25, length(p * vec2(0.7, 0.95)));
  float alpha = clamp((ribbon1 * 0.78 + ribbon2 * 0.82) * vignette + rip * 0.7, 0.0, 0.95);
  fragColor = finalizeColor(rgb, alpha, v_uv);
}
`,
  'plasma-mesh': `
void main() {
  float t = u_time * u_speed;
  vec2 p = (v_uv - 0.5) * vec2(u_aspect, 1.0) * 2.0;
  vec2 target = (u_touch - 0.5) * vec2(u_aspect, 1.0) * 2.0;
  float rip = rippleWave(p, u_time);

  vec2 q = p - target * (u_touchActive * 0.4);
  float scale = 3.2 / max(0.4, u_pinchScale);
  float v1 = sin(q.x * scale + t * 1.4);
  float v2 = sin((q.y * scale * 1.1) - t * 1.1);
  float v3 = sin((q.x + q.y) * scale * 0.75 + t * 1.7);
  float v4 = sin(length(q * scale * 1.2) - t * 2.2);
  float plasma = (v1 + v2 + v3 + v4) * 0.25;

  float contour = exp(-abs(fract(plasma * 2.5 + 0.5) - 0.5) * 14.0);
  vec3 baseCol = iridescence(plasma * 0.85 + 0.2, t * 0.5);
  vec3 rgb = baseCol * (0.65 + 0.55 * u_intensity)
           + vec3(1.0, 0.95, 1.0) * contour * (0.9 * u_intensity)
           + vec3(0.45, 0.95, 1.0) * rip * 1.1;

  float env = smoothstep(1.45, 0.2, length(p * vec2(0.72, 0.9)));
  float alpha = clamp((0.35 + 0.5 * abs(plasma) + contour * 0.55) * env + rip * 0.75, 0.0, 0.96);
  fragColor = finalizeColor(rgb, alpha, v_uv);
}
`,
  'frosted-refraction': `
void main() {
  float t = u_time * u_speed;
  vec2 p = (v_uv - 0.5) * vec2(u_aspect, 1.0) * 2.0;
  vec2 target = (u_touch - 0.5) * vec2(u_aspect, 1.0) * 2.0;
  float rip = rippleWave(p, u_time);

  vec2 cellUv = p * (4.5 / max(0.4, u_pinchScale));
  vec2 id = floor(cellUv);
  vec2 gv = fract(cellUv) - 0.5;
  float minDist = 10.0;
  vec2 bestId = id;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 offs = vec2(float(x), float(y));
      float h = hash21(id + offs);
      vec2 pt = offs + 0.36 * vec2(sin(t * 0.9 + h * 6.283), cos(t * 0.8 + h * 12.56));
      float d = length(gv - pt);
      if (d < minDist) {
        minDist = d;
        bestId = id + offs;
      }
    }
  }

  float facet = hash21(bestId);
  float edge = smoothstep(0.08, 0.52, minDist);
  float melt = u_touchActive * exp(-length(p - target) * 2.4);
  float sweep = exp(-pow((p.x * 0.7 + p.y * 0.5 - sin(t * 0.75) * 1.1) * 3.2, 2.0));

  vec3 iceBase = mix(vec3(0.68, 0.86, 0.98), vec3(0.92, 0.97, 1.0), facet);
  vec3 prism = iridescence(facet * 0.65 + sweep * 0.4, t * 0.35);
  vec3 rgb = mix(iceBase, prism, 0.35 + 0.35 * sweep)
           + vec3(1.0) * (sweep * 0.85 * u_intensity + (1.0 - edge) * 0.25)
           + vec3(0.55, 0.92, 1.0) * rip * 1.0;

  float panel = smoothstep(1.35, 0.45, max(abs(p.x) / max(0.8, u_aspect), abs(p.y)));
  float frostAlpha = mix(0.45 + 0.38 * edge + 0.15 * sweep, 0.18, melt);
  float alpha = clamp(frostAlpha * panel + rip * 0.65, 0.0, 0.95);
  fragColor = finalizeColor(rgb, alpha, v_uv);
}
`,
};

export interface WebShaderFallbackOptions {
  preset: ShaderPreset;
  alpha: boolean;
  speed: number;
  intensity: number;
  tintHex?: string;
  custom?: number[];
  forwardInput?: boolean;
  autoResize?: boolean;
  onTelemetry?: (stats: SurfaceTelemetry) => void;
  onError?: (error: Error) => void;
}

/**
 * Interactive WebGL2 (with Canvas2D fallback) renderer for desktop browsers when
 * running outside iOS/Android native WebViews.
 */
export class WebShaderFallbackRenderer implements WebShaderControlTarget {
  private readonly canvas: HTMLCanvasElement;
  private readonly onTelemetry?: (stats: SurfaceTelemetry) => void;
  private readonly onError?: (error: Error) => void;

  private gl: WebGL2RenderingContext | null = null;
  private ctx2d: CanvasRenderingContext2D | null = null;
  private program: WebGLProgram | null = null;
  private programs = new Map<string, WebGLProgram>();
  private rafId: number | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private cleanupInput: (() => void) | null = null;

  private running = false;
  private preset: ShaderPreset;
  private alpha: boolean;
  private speed: number;
  private intensity: number;
  private tintRgba: [number, number, number, number];
  private custom: [number, number, number, number] = [0, 0, 0, 0];

  private startTime = 0;
  private touchX = 0.5;
  private touchY = 0.5;
  private touchActive = 0;
  private rippleX = 0.5;
  private rippleY = 0.5;
  private rippleTime = -10;
  private pinchScale = 1.0;

  private frameCount = 0;
  private frameSeq = 0;
  private lastStatsTime = 0;

  constructor(canvas: HTMLCanvasElement, options: WebShaderFallbackOptions) {
    this.canvas = canvas;
    this.preset = options.preset;
    this.alpha = options.alpha;
    this.speed = options.speed;
    this.intensity = options.intensity;
    this.tintRgba = parseHexColor(options.tintHex);
    this.setCustomArray(options.custom);
    this.onTelemetry = options.onTelemetry;
    this.onError = options.onError;
  }

  public start(forwardInput = true, autoResize = true): void {
    if (this.running) return;
    this.running = true;
    this.startTime = performance.now();
    this.lastStatsTime = this.startTime;

    this.syncCanvasSize();
    this.initContext();

    if (forwardInput) {
      this.attachInput();
    }

    if (autoResize && typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this.syncCanvasSize();
      });
      this.resizeObserver.observe(this.canvas);
    }

    const loop = (now: number) => {
      if (!this.running) return;
      const elapsedSec = (now - this.startTime) / 1000;
      this.renderFrame(elapsedSec);
      this.recordTelemetry(now);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  public stop(): void {
    if (!this.running) return;
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.cleanupInput?.();
    this.cleanupInput = null;
    if (this.gl) {
      for (const prog of this.programs.values()) {
        this.gl.deleteProgram(prog);
      }
      this.programs.clear();
      this.program = null;
      this.gl = null;
    }
    this.ctx2d = null;
  }

  public applyPreset(preset: ShaderPreset): void {
    this.preset = preset;
    if (this.gl) {
      this.program = this.getOrBuildProgram(preset);
    }
  }

  public applyUniforms(uniforms: ShaderUniforms): void {
    if (typeof uniforms.speed === 'number' && Number.isFinite(uniforms.speed)) {
      this.speed = Math.max(0.05, Math.min(8, uniforms.speed));
    }
    if (typeof uniforms.intensity === 'number' && Number.isFinite(uniforms.intensity)) {
      this.intensity = Math.max(0, Math.min(4, uniforms.intensity));
    }
    if (uniforms.tintHex !== undefined) {
      this.tintRgba = parseHexColor(uniforms.tintHex);
    }
    if (uniforms.custom !== undefined) {
      this.setCustomArray(uniforms.custom);
    }
  }

  private setCustomArray(values?: number[]): void {
    if (!values) return;
    this.custom = [values[0] ?? 0, values[1] ?? 0, values[2] ?? 0, values[3] ?? 0];
  }

  private syncCanvasSize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(128, Math.round((rect.width || 320) * dpr));
    const h = Math.max(128, Math.round((rect.height || 240) * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  private initContext(): void {
    const gl = this.canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
    if (gl) {
      this.gl = gl;
      this.program = this.getOrBuildProgram(this.preset);
      return;
    }
    this.ctx2d = this.canvas.getContext('2d', { alpha: true });
  }

  private getOrBuildProgram(preset: ShaderPreset): WebGLProgram | null {
    const gl = this.gl;
    if (!gl) return null;

    const customSource = customWebShaders.get(preset);
    const cacheKey = customSource ? `custom:${preset}:${customSource.length}` : preset;
    const existing = this.programs.get(cacheKey);
    if (existing) return existing;

    const fragSource = customSource
      ? normalizeCustomGlslSource(customSource)
      : FRAGMENT_HEADER + (PRESET_BODIES[preset] ?? PRESET_BODIES['liquid-glass']);

    const vs = this.compileGlShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE);
    const fs = this.compileGlShader(gl, gl.FRAGMENT_SHADER, fragSource);
    if (!vs || !fs) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      return this.programs.get('liquid-glass') ?? null;
    }

    const prog = gl.createProgram();
    if (!prog) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return null;
    }
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(prog) ?? 'WebGL2 program link error';
      gl.deleteProgram(prog);
      this.onError?.(new Error(log));
      return null;
    }

    this.programs.set(cacheKey, prog);
    return prog;
  }

  private compileGlShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader) ?? 'WebGL2 shader compile error';
      gl.deleteShader(shader);
      this.onError?.(new Error(log));
      return null;
    }
    return shader;
  }

  private renderFrame(elapsedSec: number): void {
    const w = this.canvas.width;
    const h = this.canvas.height;
    if (this.gl && this.program) {
      const gl = this.gl;
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(this.program);

      gl.uniform1f(gl.getUniformLocation(this.program, 'u_time'), elapsedSec);
      gl.uniform1f(gl.getUniformLocation(this.program, 'u_aspect'), w / Math.max(1, h));
      gl.uniform2f(gl.getUniformLocation(this.program, 'u_touch'), this.touchX, this.touchY);
      gl.uniform1f(gl.getUniformLocation(this.program, 'u_touchActive'), this.touchActive);
      gl.uniform2f(gl.getUniformLocation(this.program, 'u_ripplePos'), this.rippleX, this.rippleY);
      gl.uniform1f(gl.getUniformLocation(this.program, 'u_rippleTime'), this.rippleTime);
      gl.uniform1f(gl.getUniformLocation(this.program, 'u_pinchScale'), this.pinchScale);
      gl.uniform1f(gl.getUniformLocation(this.program, 'u_speed'), this.speed);
      gl.uniform1f(gl.getUniformLocation(this.program, 'u_intensity'), this.intensity);
      gl.uniform4f(
        gl.getUniformLocation(this.program, 'u_tint'),
        this.tintRgba[0],
        this.tintRgba[1],
        this.tintRgba[2],
        this.tintRgba[3],
      );
      gl.uniform4f(
        gl.getUniformLocation(this.program, 'u_custom'),
        this.custom[0],
        this.custom[1],
        this.custom[2],
        this.custom[3],
      );
      gl.uniform1f(gl.getUniformLocation(this.program, 'u_alphaMode'), this.alpha ? 1.0 : 0.0);

      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return;
    }

    if (this.ctx2d) {
      this.renderCanvas2DFallback(this.ctx2d, w, h, elapsedSec);
    }
  }

  private renderCanvas2DFallback(ctx: CanvasRenderingContext2D, w: number, h: number, elapsedSec: number): void {
    const t = elapsedSec * this.speed;
    ctx.clearRect(0, 0, w, h);
    if (!this.alpha) {
      ctx.fillStyle = '#0b1120';
      ctx.fillRect(0, 0, w, h);
    }

    const cx = this.touchActive > 0.5 ? this.touchX * w : (0.5 + Math.sin(t * 0.85) * 0.16) * w;
    const cy = this.touchActive > 0.5 ? this.touchY * h : (0.5 + Math.cos(t * 0.65) * 0.12) * h;
    const r = Math.min(w, h) * 0.3 * this.pinchScale * (1 + 0.04 * Math.sin(t * 2.8));

    let baseHue = (t * 40) % 360;
    if (this.preset === 'aurora-fluid') baseHue = 160 + Math.sin(t * 0.6) * 45;
    else if (this.preset === 'plasma-mesh') baseHue = (290 + t * 70) % 360;
    else if (this.preset === 'frosted-refraction') baseHue = 200;
    else if (this.preset === 'liquid-glass') baseHue = (195 + Math.sin(t * 0.7) * 35) % 360;

    const grad = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.08, cx, cy, r * 1.25);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
    grad.addColorStop(0.32, `hsla(${baseHue}, 85%, 65%, ${Math.min(1, 0.75 * this.intensity)})`);
    grad.addColorStop(0.75, `hsla(${(baseHue + 90) % 360}, 80%, 48%, 0.55)`);
    grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.25, 0, Math.PI * 2);
    ctx.fill();

    const dtRipple = elapsedSec - this.rippleTime;
    if (dtRipple >= 0 && dtRipple < 1.8) {
      ctx.strokeStyle = `rgba(125, 240, 255, ${1 - dtRipple / 1.8})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(this.rippleX * w, this.rippleY * h, dtRipple * Math.min(w, h) * 0.55, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  private recordTelemetry(now: number): void {
    this.frameCount += 1;
    this.frameSeq += 1;
    const dt = now - this.lastStatsTime;
    if (dt >= 500) {
      const fps = Math.round((this.frameCount / (dt / 1000)) * 10) / 10;
      this.onTelemetry?.({
        fps,
        nativeEncodeMs: 0,
        webDecodeMs: 0,
        bitrateMbps: 0,
        frameSeq: this.frameSeq,
        droppedFrames: 0,
        width: this.canvas.width,
        height: this.canvas.height,
        stackedAlpha: this.alpha,
        rendererMode: 'web-fallback',
        codec: this.gl ? 'web-webgl2' : 'web-canvas2d',
      });
      this.frameCount = 0;
      this.lastStatsTime = now;
    }
  }

  private attachInput(): void {
    const activePointers = new Map<number, { x: number; y: number }>();
    let initialPinchDist = 0;

    const normCoords = (e: PointerEvent): [number, number] => {
      const rect = this.canvas.getBoundingClientRect();
      const x = rect.width > 0 ? Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)) : 0.5;
      const y = rect.height > 0 ? Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)) : 0.5;
      return [x, y];
    };

    const onDown = (e: PointerEvent) => {
      const [x, y] = normCoords(e);
      activePointers.set(e.pointerId, { x, y });
      if (activePointers.size === 2) {
        const pts = Array.from(activePointers.values());
        initialPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      }
      this.touchX = x;
      this.touchY = y;
      this.touchActive = 1;
      this.rippleX = x;
      this.rippleY = y;
      this.rippleTime = (performance.now() - this.startTime) / 1000;
    };

    const onMove = (e: PointerEvent) => {
      if (!activePointers.has(e.pointerId)) return;
      const [x, y] = normCoords(e);
      activePointers.set(e.pointerId, { x, y });
      if (activePointers.size === 2 && initialPinchDist > 0.01) {
        const pts = Array.from(activePointers.values());
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        this.pinchScale = Math.max(0.4, Math.min(2.2, dist / initialPinchDist));
      } else {
        this.touchX = x;
        this.touchY = y;
        this.touchActive = 1;
      }
    };

    const onUp = (e: PointerEvent) => {
      activePointers.delete(e.pointerId);
      if (activePointers.size < 2) initialPinchDist = 0;
      if (activePointers.size === 0) this.touchActive = 0;
    };

    this.canvas.addEventListener('pointerdown', onDown);
    this.canvas.addEventListener('pointermove', onMove);
    this.canvas.addEventListener('pointerup', onUp);
    this.canvas.addEventListener('pointercancel', onUp);

    this.cleanupInput = () => {
      this.canvas.removeEventListener('pointerdown', onDown);
      this.canvas.removeEventListener('pointermove', onMove);
      this.canvas.removeEventListener('pointerup', onUp);
      this.canvas.removeEventListener('pointercancel', onUp);
    };
  }
}
