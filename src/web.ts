import { WebPlugin } from '@capacitor/core';

import {
  BUILT_IN_SHADER_PRESETS,
  type CompileShaderOptions,
  type CompileShaderResult,
  type ListPresetsResult,
  type NativeShaderPlugin,
  type PluginVersionResult,
  type SetPresetOptions,
  type SetUniformsOptions,
} from './definitions';
import { getWebShaderSurface, listCustomWebShaders, registerCustomWebShader } from './web-fallback';

export class NativeShaderWeb extends WebPlugin implements NativeShaderPlugin {
  async getPluginVersion(): Promise<PluginVersionResult> {
    return {
      version: '9.0.0',
    };
  }

  async listPresets(): Promise<ListPresetsResult> {
    const custom = listCustomWebShaders();
    return {
      presets: [...BUILT_IN_SHADER_PRESETS, ...custom],
    };
  }

  async compileShader(options: CompileShaderOptions): Promise<CompileShaderResult> {
    const id = options.id?.trim();
    if (!id) {
      throw new Error('Shader id is required');
    }
    const source = options.glslSource?.trim();
    if (!source) {
      // On web, if only metalSource is supplied, accept registration gracefully without compiling MSL
      if (options.metalSource?.trim()) {
        return { id, compiled: false };
      }
      throw new Error('Either glslSource or metalSource is required');
    }
    const compiled = registerCustomWebShader(id, source);
    return { id, compiled };
  }

  async setPreset(options: SetPresetOptions): Promise<void> {
    const surface = getWebShaderSurface(options.surfaceId);
    surface?.applyPreset(options.preset);
  }

  async setUniforms(options: SetUniformsOptions): Promise<void> {
    const surface = getWebShaderSurface(options.surfaceId);
    surface?.applyUniforms({
      speed: options.speed,
      intensity: options.intensity,
      tintHex: options.tintHex,
      custom: options.custom,
    });
  }
}
