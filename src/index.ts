import { registerPlugin } from '@capacitor/core';

import type { NativeShaderPlugin } from './definitions';

const NativeShader = registerPlugin<NativeShaderPlugin>('NativeShader', {
  web: () => import('./web').then((m) => new m.NativeShaderWeb()),
});

export * from './definitions';
export { NativeShader };
export { NativeShaderSurface, type NativeShaderSurfaceOptions } from './shader-surface';
export { NativeShaderCanvasElement, defineNativeShaderElement } from './element';
