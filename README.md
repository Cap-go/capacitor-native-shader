# @capgo/capacitor-native-shader

<a href="https://capgo.app/?ref=plugin_native_shader"><img src="https://capgo.app/readme-banner.svg?repo=Cap-go/capacitor-native-shader" alt="Capgo - Build Capacitor apps with AI, ship updates instantly" /></a>

<div align="center">
  <p><b>Capgo</b>: push fixes to your Capacitor users in minutes, build signed iOS and Android apps without a Mac, and roll back in one click.</p>
  <h2><a href="https://capgo.app/register/?ref=plugin_native_shader">➡️ Get started for free</a></h2>
  <p>14-day free trial</p>
</div>

> 🤖 **Building with an AI coding agent?** Install [Capgo skills](https://capgo.app/skills/?ref=plugin_native_shader) so Claude Code, Codex, Cursor, Copilot, or Gemini CLI know how to install and use `@capgo/capacitor-native-shader` in your Capacitor app: `npx skills add Cap-go/capgo-skills`. Then ask your agent: *"Add @capgo/capacitor-native-shader to my Capacitor app and wire it up."* [Agent setup guides](https://capgo.app/agents/?ref=plugin_native_shader) · [Hosted MCP](https://capgo.app/docs/ai/mcp/?ref=plugin_native_shader)

Hardware-accelerated **Native GPU Fragment Shader & Liquid Metallic Glass Canvas** plugin for **Capacitor 9**, powered by [`@capgo/capacitor-native-surface`](https://github.com/Cap-go/capacitor-native-surface). Streams 60–120 FPS native Metal (iOS) and AGSL / hardware Canvas (Android) fragment shaders directly into a normal DOM `<canvas>` with stacked RGB+Alpha transparency, interactive touch/pinch uniforms, live preset switching, and runtime custom MSL/GLSL compilation — plus an interactive WebGL2/Canvas2D fallback for desktop browsers.

## Built and maintained with AI

We build, improve and fix our plugins with heavy use of AI, so issues usually get fixed in under a day and pull requests get feedback the same day. A human still reviews, tests and merges 50+ pull requests daily.

- Most plugin issues get a fix pull request the same day, often within a couple of hours, and are usually resolved in one to two days.
- Every pull request goes through our AI review system, usually within minutes.
- Our AI pre-checks tests, code review, conventions and security, then a human reviews, tests and merges.
- A human, Martin, reviews, tests and merges 50+ pull requests every day.
- In the last 90 days, 95% of plugin issues were resolved.

[Learn more about how we build with AI](https://capgo.app/docs/plugins/ai-engineering/)

## Features

- **5 Built-in GPU Presets:** `liquid-glass`, `metallic-orb`, `aurora-fluid`, `plasma-mesh`, and `frosted-refraction`.
- **True Stacked Alpha Transparency:** Top half RGB + bottom half alpha mask recombined in WebGL2 so shaders float seamlessly over striped, textured, or scrollable HTML backgrounds.
- **Interactive Touch & Pinch:** Dragging, tapping, and pinching on the `<canvas>` streams directly into the native shader for real-time ripples, liquid refraction centers, and dynamic light angles.
- **Live Uniform & Preset Control:** Switch presets and tune `speed`, `intensity`, `tintHex`, and `custom` floats without restarting the stream.
- **Runtime Custom Shaders:** Compile and run custom Metal Shading Language (iOS), AGSL (Android 13+), and GLSL ES 3.00 (Web) shaders on the fly via `compileShader()`.
- **Web Component & Helper Class:** Drop in `<native-shader-canvas preset="liquid-glass" alpha>` or control a `<canvas>` directly with `NativeShaderSurface`.

## Compatibility

| Plugin version | Capacitor compatibility | Maintained |
| -------------- | ----------------------- | ---------- |
| v9.\*.\*       | v9.\*.\*                | ✅         |

Capacitor 9 requires Node.js 24+, iOS 16+ (Xcode 27), and Android minSdk 26 / compileSdk 37.

## Install

```bash
npm install @capgo/capacitor-native-shader
npx cap sync
```

## Quick Start

### Custom Element (`<native-shader-canvas>`)

```html
<native-shader-canvas
  preset="liquid-glass"
  speed="1.1"
  intensity="1.2"
  tint-hex="#38bdf8"
  alpha
  style="width: 100%; height: 320px; border-radius: 24px;"
></native-shader-canvas>
```

```typescript
import { defineNativeShaderElement } from '@capgo/capacitor-native-shader';

defineNativeShaderElement();
```

### Imperative Helper (`NativeShaderSurface`)

```typescript
import { NativeShaderSurface } from '@capgo/capacitor-native-shader';

const canvas = document.querySelector<HTMLCanvasElement>('#shader-canvas')!;
const surface = new NativeShaderSurface(canvas, {
  preset: 'metallic-orb',
  alpha: true,
  speed: 1.0,
  intensity: 1.2,
  tintHex: '#38bdf8',
  onTelemetry: (stats) => {
    console.log(`${stats.fps} FPS (${stats.rendererMode})`);
  },
});

await surface.start();

// Switch presets or uniforms live without restarting the stream
await surface.setPreset('aurora-fluid');
await surface.setUniforms({ speed: 1.5, intensity: 1.4, tintHex: '#c084fc' });
```

### Runtime Custom Shaders

```typescript
import { NativeShader } from '@capgo/capacitor-native-shader';

await NativeShader.compileShader({
  id: 'my-neon-wave',
  metalSource: `
    fragment float4 fs_custom(VSOut in [[stage_in]], constant ShaderUniforms &u [[buffer(0)]]) {
      bool isAlphaHalf = false;
      float2 uv = resolveStackedUV(in.uv, u, isAlphaHalf);
      float wave = 0.5 + 0.5 * sin(uv.x * 10.0 + u.time * u.speed * 3.0);
      float3 rgb = mix(float3(0.1, 0.7, 1.0), float3(1.0, 0.3, 0.8), wave);
      return finalizeOutput(rgb, 0.85, uv, isAlphaHalf, u);
    }
  `,
  glslSource: `
    void main() {
      float wave = 0.5 + 0.5 * sin(v_uv.x * 10.0 + u_time * u_speed * 3.0);
      vec3 rgb = mix(vec3(0.1, 0.7, 1.0), vec3(1.0, 0.3, 0.8), wave);
      fragColor = vec4(rgb * 0.85, 0.85);
    }
  `,
});
```

## Integration Notes

- **iOS:** Uses Apple Metal (`MTLDevice`, `CVMetalTextureCache`, zero-copy `CVPixelBuffer`) streamed via `@capgo/capacitor-native-surface` (VideoToolbox HW H.264 → WebCodecs → WebGL2). Includes an automatic CPU fallback when running without a Metal GPU.
- **Android:** Renders directly onto the MediaCodec hardware `Surface` using GPU-accelerated AGSL `RuntimeShader` on Android 13+ (API 33+) and hardware-accelerated `Canvas` shader gradients on Android 8–12 (API 26–32), with full stacked RGB+Alpha support.
- **Web:** Automatically renders an interactive WebGL2 fragment shader preview (with Canvas2D fallback) in desktop browsers so layout, alpha compositing, touch ripples, and uniforms work identically during development.

## Example App

The `example-app/` folder provides an interactive showcase with all 5 presets, stacked alpha toggle over a striped HTML backdrop, speed/intensity/tint controls, live FPS HUD, and an HTML modal overlay.

## API

<docgen-index>

* [`getPluginVersion()`](#getpluginversion)
* [`listPresets()`](#listpresets)
* [`compileShader(...)`](#compileshader)
* [`setPreset(...)`](#setpreset)
* [`setUniforms(...)`](#setuniforms)
* [Interfaces](#interfaces)
* [Type Aliases](#type-aliases)

</docgen-index>

<docgen-api>
<!--Update the source file JSDoc comments and rerun docgen to update the docs below-->

Capacitor plugin interface for `@capgo/capacitor-native-shader`.

Powers hardware-accelerated GPU fragment shaders (iOS Metal, Android AGSL/Canvas, WebGL2)
streamed into a real DOM `<canvas>` via `@capgo/capacitor-native-surface`.

### getPluginVersion()

```typescript
getPluginVersion() => Promise<PluginVersionResult>
```

Returns the plugin version (`"9.0.0"`).

**Returns:** <code>Promise&lt;<a href="#pluginversionresult">PluginVersionResult</a>&gt;</code>

--------------------


### listPresets()

```typescript
listPresets() => Promise<ListPresetsResult>
```

Lists all built-in shader presets plus any custom compiled shaders.

**Returns:** <code>Promise&lt;<a href="#listpresetsresult">ListPresetsResult</a>&gt;</code>

--------------------


### compileShader(...)

```typescript
compileShader(options: CompileShaderOptions) => Promise<CompileShaderResult>
```

Compiles and registers a custom runtime shader (MSL on iOS, AGSL/GLSL on Android & Web).

| Param         | Type                                                                  |
| ------------- | --------------------------------------------------------------------- |
| **`options`** | <code><a href="#compileshaderoptions">CompileShaderOptions</a></code> |

**Returns:** <code>Promise&lt;<a href="#compileshaderresult">CompileShaderResult</a>&gt;</code>

--------------------


### setPreset(...)

```typescript
setPreset(options: SetPresetOptions) => Promise<void>
```

Switches the active shader preset on an active `native-shader` surface.

| Param         | Type                                                          |
| ------------- | ------------------------------------------------------------- |
| **`options`** | <code><a href="#setpresetoptions">SetPresetOptions</a></code> |

--------------------


### setUniforms(...)

```typescript
setUniforms(options: SetUniformsOptions) => Promise<void>
```

Updates live shader uniforms (`speed`, `intensity`, `tintHex`, `custom`) on an active surface.

| Param         | Type                                                              |
| ------------- | ----------------------------------------------------------------- |
| **`options`** | <code><a href="#setuniformsoptions">SetUniformsOptions</a></code> |

--------------------


### Interfaces


#### PluginVersionResult

Plugin version payload.

| Prop          | Type                | Description                                                             |
| ------------- | ------------------- | ----------------------------------------------------------------------- |
| **`version`** | <code>string</code> | Version identifier returned by the platform implementation (`"9.0.0"`). |


#### ListPresetsResult

Result of `listPresets()`.

| Prop          | Type                        | Description                                                    |
| ------------- | --------------------------- | -------------------------------------------------------------- |
| **`presets`** | <code>ShaderPreset[]</code> | Available built-in presets and any custom compiled shader IDs. |


#### CompileShaderResult

Result returned by `compileShader()`.

| Prop           | Type                 | Description                                                                     |
| -------------- | -------------------- | ------------------------------------------------------------------------------- |
| **`id`**       | <code>string</code>  | Registered custom shader identifier.                                            |
| **`compiled`** | <code>boolean</code> | Whether the shader compiled and registered successfully on the active platform. |


#### CompileShaderOptions

Options for compiling and registering a custom runtime fragment shader.

| Prop              | Type                | Description                                                                            |
| ----------------- | ------------------- | -------------------------------------------------------------------------------------- |
| **`id`**          | <code>string</code> | Unique identifier for the custom shader (usable later with `setPreset()`).             |
| **`metalSource`** | <code>string</code> | Optional Metal Shading Language (MSL) fragment shader source used on iOS.              |
| **`glslSource`**  | <code>string</code> | Optional GLSL ES 3.00 / AGSL fragment shader source used on Web and Android (API 33+). |


#### SetPresetOptions

Options for switching the active shader preset on a running native surface.

| Prop            | Type                                                  | Description                                                                 |
| --------------- | ----------------------------------------------------- | --------------------------------------------------------------------------- |
| **`surfaceId`** | <code>string</code>                                   | Target active surface identifier.                                           |
| **`preset`**    | <code><a href="#shaderpreset">ShaderPreset</a></code> | Built-in preset name or custom shader ID registered with `compileShader()`. |


#### SetUniformsOptions

Options for updating live uniforms on an active native shader surface.

| Prop            | Type                | Description                       |
| --------------- | ------------------- | --------------------------------- |
| **`surfaceId`** | <code>string</code> | Target active surface identifier. |


### Type Aliases


#### ShaderPreset

A built-in shader preset identifier or a custom shader ID registered via `compileShader()`.

<code><a href="#builtinshaderpreset">BuiltInShaderPreset</a> | (string & {})</code>


#### BuiltInShaderPreset

Built-in GPU shader preset identifiers supported on iOS (Metal), Android (AGSL/Canvas), and Web (WebGL2/Canvas2D).

<code>'liquid-glass' | 'metallic-orb' | 'aurora-fluid' | 'plasma-mesh' | 'frosted-refraction'</code>

</docgen-api>
