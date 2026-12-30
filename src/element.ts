import type { SurfaceTelemetry } from '@capgo/capacitor-native-surface';

import type { ShaderPreset, ShaderUniforms } from './definitions';
import { NativeShaderSurface } from './shader-surface';

/**
 * Custom element `<native-shader-canvas preset="liquid-glass" alpha></native-shader-canvas>`.
 * Renders live native GPU shaders (or WebGL2 fallback in browsers) directly in normal DOM flow.
 */
export class NativeShaderCanvasElement extends HTMLElement {
  private canvas: HTMLCanvasElement;
  private surface: NativeShaderSurface | null = null;

  static get observedAttributes(): string[] {
    return ['preset', 'alpha', 'fps', 'bitrate', 'speed', 'intensity', 'tint-hex', 'surface-id'];
  }

  constructor() {
    super();
    const shadow = this.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `
      :host {
        display: block;
        position: relative;
        overflow: hidden;
        touch-action: none;
      }
      canvas {
        display: block;
        width: 100%;
        height: 100%;
        touch-action: none;
      }
    `;
    this.canvas = document.createElement('canvas');
    shadow.append(style, this.canvas);
  }

  connectedCallback(): void {
    void this.restart();
  }

  disconnectedCallback(): void {
    void this.surface?.stop();
    this.surface = null;
  }

  attributeChangedCallback(name: string, oldValue: string | null, newValue: string | null): void {
    if (!this.isConnected || oldValue === newValue) {
      return;
    }

    if (this.surface && name === 'preset') {
      void this.surface.setPreset((newValue || 'liquid-glass') as ShaderPreset);
      return;
    }

    if (this.surface && (name === 'speed' || name === 'intensity' || name === 'tint-hex')) {
      void this.surface.setUniforms(this.readUniformAttributes());
      return;
    }

    void this.restart();
  }

  /**
   * Active surface identifier for this element.
   */
  public get surfaceId(): string | undefined {
    return this.surface?.surfaceId;
  }

  /**
   * Stops and restarts the underlying shader surface with current element attributes.
   */
  public async restart(): Promise<void> {
    if (this.surface) {
      await this.surface.stop();
      this.surface = null;
    }

    // Replace canvas in case a previous session transferred control to an OffscreenCanvas worker
    const freshCanvas = document.createElement('canvas');
    this.canvas.replaceWith(freshCanvas);
    this.canvas = freshCanvas;

    const preset = (this.getAttribute('preset') || 'liquid-glass') as ShaderPreset;
    const alphaAttr = this.getAttribute('alpha');
    const alpha = this.hasAttribute('alpha') && alphaAttr !== 'false';
    const fps = Number(this.getAttribute('fps') || '60');
    const bitrate = Number(this.getAttribute('bitrate') || '12000000');
    const surfaceId = this.getAttribute('surface-id') || undefined;
    const uniforms = this.readUniformAttributes();

    this.surface = new NativeShaderSurface(this.canvas, {
      surfaceId,
      preset,
      alpha,
      fps: Number.isFinite(fps) ? fps : 60,
      bitrate: Number.isFinite(bitrate) ? bitrate : 12_000_000,
      ...uniforms,
      onTelemetry: (stats: SurfaceTelemetry) => {
        this.dispatchEvent(new CustomEvent('telemetry', { detail: stats }));
      },
      onError: (err: Error) => {
        this.dispatchEvent(new CustomEvent('shader-error', { detail: err }));
      },
    });

    await this.surface.start();
  }

  /**
   * Live-switches the active shader preset.
   */
  public async setPreset(preset: ShaderPreset): Promise<void> {
    this.setAttribute('preset', preset);
    await this.surface?.setPreset(preset);
  }

  /**
   * Live-updates shader uniforms.
   */
  public async setUniforms(uniforms: ShaderUniforms): Promise<void> {
    await this.surface?.setUniforms(uniforms);
  }

  private readUniformAttributes(): ShaderUniforms {
    const speedRaw = this.getAttribute('speed');
    const intensityRaw = this.getAttribute('intensity');
    const tintHex = this.getAttribute('tint-hex') || undefined;
    const speed = speedRaw !== null ? Number(speedRaw) : undefined;
    const intensity = intensityRaw !== null ? Number(intensityRaw) : undefined;
    return {
      speed: speed !== undefined && Number.isFinite(speed) ? speed : undefined,
      intensity: intensity !== undefined && Number.isFinite(intensity) ? intensity : undefined,
      tintHex,
    };
  }
}

/**
 * Registers the `<native-shader-canvas>` custom element (idempotent).
 */
export function defineNativeShaderElement(tagName = 'native-shader-canvas'): void {
  if (typeof customElements !== 'undefined' && !customElements.get(tagName)) {
    customElements.define(tagName, NativeShaderCanvasElement);
  }
}
