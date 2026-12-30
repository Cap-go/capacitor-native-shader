/**
 * Built-in GPU shader preset identifiers supported on iOS (Metal), Android (AGSL/Canvas), and Web (WebGL2/Canvas2D).
 */
export type BuiltInShaderPreset =
  | 'liquid-glass'
  | 'metallic-orb'
  | 'aurora-fluid'
  | 'plasma-mesh'
  | 'frosted-refraction';

/**
 * Built-in shader presets available out of the box.
 */
export const BUILT_IN_SHADER_PRESETS: readonly BuiltInShaderPreset[] = [
  'liquid-glass',
  'metallic-orb',
  'aurora-fluid',
  'plasma-mesh',
  'frosted-refraction',
] as const;

/**
 * A built-in shader preset identifier or a custom shader ID registered via `compileShader()`.
 */
export type ShaderPreset = BuiltInShaderPreset | (string & {});

/**
 * Plugin version payload.
 */
export interface PluginVersionResult {
  /**
   * Version identifier returned by the platform implementation (`"9.0.0"`).
   */
  version: string;
}

/**
 * Result of `listPresets()`.
 */
export interface ListPresetsResult {
  /**
   * Available built-in presets and any custom compiled shader IDs.
   */
  presets: ShaderPreset[];
}

/**
 * Options for compiling and registering a custom runtime fragment shader.
 */
export interface CompileShaderOptions {
  /**
   * Unique identifier for the custom shader (usable later with `setPreset()`).
   */
  id: string;
  /**
   * Optional Metal Shading Language (MSL) fragment shader source used on iOS.
   */
  metalSource?: string;
  /**
   * Optional GLSL ES 3.00 / AGSL fragment shader source used on Web and Android (API 33+).
   */
  glslSource?: string;
}

/**
 * Result returned by `compileShader()`.
 */
export interface CompileShaderResult {
  /**
   * Registered custom shader identifier.
   */
  id: string;
  /**
   * Whether the shader compiled and registered successfully on the active platform.
   */
  compiled: boolean;
}

/**
 * Options for switching the active shader preset on a running native surface.
 */
export interface SetPresetOptions {
  /**
   * Target active surface identifier.
   */
  surfaceId: string;
  /**
   * Built-in preset name or custom shader ID registered with `compileShader()`.
   */
  preset: ShaderPreset;
}

/**
 * Live uniform values controlling shader animation and appearance.
 */
export interface ShaderUniforms {
  /**
   * Animation speed multiplier (typically `0.1` to `4.0`).
   *
   * @default 1.0
   */
  speed?: number;
  /**
   * Effect intensity / refraction / glow strength (typically `0.0` to `2.5`).
   *
   * @default 1.0
   */
  intensity?: number;
  /**
   * Optional hex tint color (e.g. `'#38bdf8'` or `'#ff66cc'`).
   */
  tintHex?: string;
  /**
   * Up to 4 custom floating-point uniforms forwarded to the shader (`custom[0..3]`).
   */
  custom?: number[];
}

/**
 * Options for updating live uniforms on an active native shader surface.
 */
export interface SetUniformsOptions extends ShaderUniforms {
  /**
   * Target active surface identifier.
   */
  surfaceId: string;
}

/**
 * Capacitor plugin interface for `@capgo/capacitor-native-shader`.
 *
 * Powers hardware-accelerated GPU fragment shaders (iOS Metal, Android AGSL/Canvas, WebGL2)
 * streamed into a real DOM `<canvas>` via `@capgo/capacitor-native-surface`.
 */
export interface NativeShaderPlugin {
  /**
   * Returns the plugin version (`"9.0.0"`).
   */
  getPluginVersion(): Promise<PluginVersionResult>;

  /**
   * Lists all built-in shader presets plus any custom compiled shaders.
   */
  listPresets(): Promise<ListPresetsResult>;

  /**
   * Compiles and registers a custom runtime shader (MSL on iOS, AGSL/GLSL on Android & Web).
   */
  compileShader(options: CompileShaderOptions): Promise<CompileShaderResult>;

  /**
   * Switches the active shader preset on an active `native-shader` surface.
   */
  setPreset(options: SetPresetOptions): Promise<void>;

  /**
   * Updates live shader uniforms (`speed`, `intensity`, `tintHex`, `custom`) on an active surface.
   */
  setUniforms(options: SetUniformsOptions): Promise<void>;
}
