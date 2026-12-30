import { Capacitor } from '@capacitor/core';
import {
  NativeSurfaceClient,
  type NativeSurfaceClientOptions,
  type SendSurfaceCommandResult,
} from '@capgo/capacitor-native-surface';

import type { ShaderPreset, ShaderUniforms } from './definitions';
import { registerWebShaderSurface, unregisterWebShaderSurface, WebShaderFallbackRenderer } from './web-fallback';

/**
 * Configuration options for `NativeShaderSurface`.
 */
export interface NativeShaderSurfaceOptions extends Omit<NativeSurfaceClientOptions, 'producer'>, ShaderUniforms {
  /**
   * Initial shader preset or compiled custom shader ID.
   *
   * @default 'liquid-glass'
   */
  preset?: ShaderPreset;
}

function serializeUniforms(uniforms: ShaderUniforms): Record<string, string> {
  const payload: Record<string, string> = {};
  if (uniforms.speed !== undefined && Number.isFinite(uniforms.speed)) {
    payload.speed = String(uniforms.speed);
  }
  if (uniforms.intensity !== undefined && Number.isFinite(uniforms.intensity)) {
    payload.intensity = String(uniforms.intensity);
  }
  if (uniforms.tintHex !== undefined) {
    payload.tintHex = uniforms.tintHex;
  }
  if (uniforms.custom !== undefined) {
    payload.custom = uniforms.custom.join(',');
  }
  return payload;
}

/**
 * High-level controller connecting a DOM `<canvas>` to the native `native-shader` GPU producer
 * (Metal on iOS, AGSL/Canvas on Android) via `@capgo/capacitor-native-surface`, with an interactive
 * WebGL2 / Canvas2D fallback when running in a desktop browser.
 */
export class NativeShaderSurface {
  public readonly surfaceId: string;
  private readonly canvas: HTMLCanvasElement;
  private readonly options: NativeShaderSurfaceOptions;

  private client: NativeSurfaceClient | null = null;
  private webRenderer: WebShaderFallbackRenderer | null = null;
  private activePreset: ShaderPreset;
  private activeUniforms: ShaderUniforms;
  private started = false;

  constructor(canvas: HTMLCanvasElement, options: NativeShaderSurfaceOptions = {}) {
    this.canvas = canvas;
    this.options = options;
    this.surfaceId = options.surfaceId ?? `shader_${Math.random().toString(36).slice(2, 10)}`;
    this.activePreset = options.preset ?? 'liquid-glass';
    this.activeUniforms = {
      speed: options.speed ?? 1.0,
      intensity: options.intensity ?? 1.0,
      tintHex: options.tintHex,
      custom: options.custom,
    };
  }

  /**
   * Currently selected preset or custom shader ID.
   */
  public get preset(): ShaderPreset {
    return this.activePreset;
  }

  /**
   * Starts streaming native GPU shader frames (or the interactive WebGL2 fallback on web).
   */
  public async start(): Promise<void> {
    if (this.started) return;
    this.started = true;

    const alpha = this.options.alpha ?? true;

    if (!Capacitor.isNativePlatform()) {
      this.webRenderer = new WebShaderFallbackRenderer(this.canvas, {
        preset: this.activePreset,
        alpha,
        speed: this.activeUniforms.speed ?? 1.0,
        intensity: this.activeUniforms.intensity ?? 1.0,
        tintHex: this.activeUniforms.tintHex,
        custom: this.activeUniforms.custom,
        onTelemetry: this.options.onTelemetry,
        onError: this.options.onError,
      });
      registerWebShaderSurface(this.surfaceId, this.webRenderer);
      this.webRenderer.start(this.options.forwardInput !== false, this.options.autoResize !== false);
      return;
    }

    const producerOptions: Record<string, string> = {
      ...this.options.options,
      preset: this.activePreset,
      ...serializeUniforms(this.activeUniforms),
    };

    this.client = new NativeSurfaceClient(this.canvas, {
      ...this.options,
      surfaceId: this.surfaceId,
      producer: 'native-shader',
      alpha,
      options: producerOptions,
    });

    await this.client.start();
  }

  /**
   * Stops rendering and releases native encoder / GPU resources.
   */
  public async stop(): Promise<void> {
    if (!this.started) return;
    this.started = false;

    if (this.webRenderer) {
      unregisterWebShaderSurface(this.surfaceId);
      this.webRenderer.stop();
      this.webRenderer = null;
    }

    if (this.client) {
      await this.client.stop();
      this.client = null;
    }
  }

  /**
   * Switches the active shader preset live without restarting the video stream.
   */
  public async setPreset(preset: ShaderPreset): Promise<void> {
    this.activePreset = preset;
    if (this.webRenderer) {
      this.webRenderer.applyPreset(preset);
      return;
    }
    if (this.client) {
      await this.client.sendCommand('setPreset', { preset });
    }
  }

  /**
   * Updates shader uniforms (`speed`, `intensity`, `tintHex`, `custom`) live.
   */
  public async setUniforms(uniforms: ShaderUniforms): Promise<void> {
    this.activeUniforms = {
      ...this.activeUniforms,
      ...uniforms,
    };
    if (this.webRenderer) {
      this.webRenderer.applyUniforms(uniforms);
      return;
    }
    if (this.client) {
      const payload = serializeUniforms(uniforms);
      if (Object.keys(payload).length > 0) {
        await this.client.sendCommand('setUniforms', payload);
      }
    }
  }

  /**
   * Requests an immediate keyframe on the underlying hardware H.264 stream.
   */
  public requestKeyFrame(): void {
    this.client?.requestKeyFrame();
  }

  /**
   * Sends two low-latency numeric parameters over the binary WebSocket channel
   * (`param1` maps to speed, `param2` maps to intensity).
   */
  public sendParams(param1: number, param2 = 0): void {
    if (this.webRenderer) {
      this.webRenderer.applyUniforms({
        speed: param1 > 0 ? param1 : undefined,
        intensity: param2 > 0 ? param2 : undefined,
      });
      return;
    }
    this.client?.sendParams(param1, param2);
  }

  /**
   * Sends a structured command to the active native shader producer.
   */
  public async sendCommand(command: string, payload?: Record<string, string>): Promise<SendSurfaceCommandResult> {
    if (!this.client) {
      return { result: {} };
    }
    return this.client.sendCommand(command, payload);
  }
}
