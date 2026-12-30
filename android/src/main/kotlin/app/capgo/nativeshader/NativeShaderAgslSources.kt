package app.capgo.nativeshader

/**
 * Android Graphics Shading Language (AGSL) fragment shader sources for API 33+ `RuntimeShader`.
 * Supports all 5 presets plus stacked RGB+Alpha output (top half = RGB, bottom half = grayscale alpha).
 */
object NativeShaderAgslSources {
    private val COMMON_HEADER = """
        uniform float2 u_resolution;
        uniform float u_time;
        uniform float2 u_touch;
        uniform float u_touchActive;
        uniform float2 u_ripplePos;
        uniform float u_rippleTime;
        uniform float u_stackedAlpha;
        uniform float u_pinchScale;
        uniform float u_speed;
        uniform float u_intensity;
        uniform float4 u_tint;
        uniform float4 u_custom;

        float3 iridescence(float angle, float t) {
            return 0.55 + 0.45 * cos(6.28318 * (angle * 1.15 + float3(0.0, 0.33, 0.67) + t * 0.12));
        }

        float hash21(float2 p) {
            p = fract(p * float2(123.34, 456.21));
            p += dot(p, p + 45.32);
            return fract(p.x * p.y);
        }

        float noise2d(float2 p) {
            float2 i = floor(p);
            float2 f = fract(p);
            float2 u = f * f * (3.0 - 2.0 * f);
            return mix(
                mix(hash21(i + float2(0.0, 0.0)), hash21(i + float2(1.0, 0.0)), u.x),
                mix(hash21(i + float2(0.0, 1.0)), hash21(i + float2(1.0, 1.0)), u.x),
                u.y
            );
        }

        float fbm(float2 p) {
            float v = 0.0;
            float a = 0.5;
            float2x2 rot = float2x2(0.8, 0.6, -0.6, 0.8);
            for (int i = 0; i < 4; i++) {
                v += a * noise2d(p);
                p = rot * p * 2.03 + float2(1.7, 9.2);
                a *= 0.5;
            }
            return v;
        }

        float rippleWave(float2 p, float aspect) {
            float dt = u_time - u_rippleTime;
            if (dt < 0.0 || dt > 2.4) return 0.0;
            float2 rp = p - (u_ripplePos - 0.5) * float2(aspect, 1.0) * 2.0;
            float dist = length(rp);
            return exp(-pow((dist - dt * 1.3) * 8.5, 2.0)) * exp(-dt * 1.6);
        }

        half4 finalizeOutput(float3 rgb, float alpha, float2 uv, float aspect, bool isAlphaHalf) {
            float a = clamp(alpha, 0.0, 1.0);
            if (isAlphaHalf) {
                return half4(half(a), half(a), half(a), half(1.0));
            }
            float3 col = rgb;
            if (u_tint.a > 0.5) {
                col = mix(col, col * (0.45 + 1.15 * u_tint.rgb) + u_tint.rgb * 0.14, 0.65);
            }
            col = clamp(col, 0.0, 1.0);
            if (u_stackedAlpha < 0.5) {
                float2 grid = abs(fract(uv * float2(12.0 * aspect, 12.0) - 0.5) - 0.5) / 0.04;
                float line = 1.0 - min(min(grid.x, grid.y), 1.0);
                float3 bg = float3(0.04, 0.06, 0.11) + float3(0.07, 0.12, 0.20) * line * 0.45;
                col = mix(bg, col, a);
            }
            return half4(half3(col), half(1.0));
        }
    """.trimIndent()

    private val PRESETS: Map<String, String> = mapOf(
        "liquid-glass" to COMMON_HEADER + "\n" + """
            half4 main(float2 fragCoord) {
                float logicalH = u_stackedAlpha > 0.5 ? u_resolution.y * 0.5 : u_resolution.y;
                bool isAlphaHalf = u_stackedAlpha > 0.5 && fragCoord.y >= logicalH;
                float2 uv = float2(fragCoord.x / max(1.0, u_resolution.x), (isAlphaHalf ? fragCoord.y - logicalH : fragCoord.y) / max(1.0, logicalH));
                float aspect = u_resolution.x / max(1.0, logicalH);
                float t = u_time * u_speed;
                float2 p = (uv - 0.5) * float2(aspect, 1.0) * 2.0;
                float2 target = (u_touch - 0.5) * float2(aspect, 1.0) * 2.0;
                float2 center = mix(float2(sin(t * 0.75) * 0.22, cos(t * 0.6) * 0.14), target * 0.72, u_touchActive * 0.85);
                float2 q = p - center;
                float r = length(q);
                float angle = atan(q.y, q.x);
                float rip = rippleWave(p, aspect);

                float deform = (0.055 * sin(angle * 4.0 + t * 2.4) + 0.035 * cos(angle * 3.0 - t * 1.9)) * u_intensity;
                float rad = 0.64 * u_pinchScale + deform;
                float edge = smoothstep(rad + 0.04, rad - 0.05, r);

                float2 nxy = q / max(rad, 0.001);
                float nz = sqrt(max(0.02, 1.0 - clamp(dot(nxy, nxy), 0.0, 0.98)));
                float3 n = normalize(float3(
                    nxy.x + 0.16 * sin(q.y * 9.0 + t * 2.2) * u_intensity + rip * 0.35,
                    nxy.y + 0.16 * cos(q.x * 9.0 - t * 1.8) * u_intensity + rip * 0.35,
                    nz
                ));

                float fresnel = pow(1.0 - max(n.z, 0.0), 2.8);
                float3 light1 = normalize(float3(cos(t * 0.9) * 0.75, sin(t * 0.8) * 0.65, 0.95));
                float3 light2 = normalize(float3(-0.65, -0.5, 0.7));
                float3 refl = reflect(float3(0.0, 0.0, -1.0), n);
                float spec1 = pow(max(dot(refl, light1), 0.0), 42.0);
                float spec2 = pow(max(dot(refl, light2), 0.0), 18.0);
                float rimGlow = exp(-abs(r - rad) * 9.0) * 0.65;
                float alpha = edge * clamp(0.36 + fresnel * 0.58 + spec1 * 0.45, 0.0, 0.96) + rimGlow * 0.55 + rip * 0.75;
                if (isAlphaHalf) return finalizeOutput(float3(0.0), alpha, uv, aspect, true);

                float3 dispR = iridescence(n.x * 0.45 + fresnel * 1.15 + 0.02, t * 0.8);
                float3 dispG = iridescence(n.x * 0.45 + fresnel * 1.15 + 0.06, t * 0.8);
                float3 dispB = iridescence(n.x * 0.45 + fresnel * 1.15 + 0.11, t * 0.8);
                float3 glassBody = float3(dispR.r, dispG.g, dispB.b);
                float caustic = pow(max(0.0, sin(q.x * 11.0 + t * 2.0) * cos(q.y * 11.0 - t * 1.7)), 3.0);

                float3 rgb = mix(float3(0.74, 0.90, 1.0), glassBody, 0.45 + 0.4 * fresnel)
                    + float3(1.0) * spec1 * (1.35 * u_intensity)
                    + float3(0.45, 0.88, 1.0) * (spec2 * 0.7 + caustic * 0.35 * u_intensity)
                    + float3(0.65, 0.95, 1.0) * rip * 1.15;
                return finalizeOutput(rgb, alpha, uv, aspect, false);
            }
        """.trimIndent(),

        "metallic-orb" to COMMON_HEADER + "\n" + """
            half4 main(float2 fragCoord) {
                float logicalH = u_stackedAlpha > 0.5 ? u_resolution.y * 0.5 : u_resolution.y;
                bool isAlphaHalf = u_stackedAlpha > 0.5 && fragCoord.y >= logicalH;
                float2 uv = float2(fragCoord.x / max(1.0, u_resolution.x), (isAlphaHalf ? fragCoord.y - logicalH : fragCoord.y) / max(1.0, logicalH));
                float aspect = u_resolution.x / max(1.0, logicalH);
                float t = u_time * u_speed;
                float2 p = (uv - 0.5) * float2(aspect, 1.0) * 2.0;
                float2 target = (u_touch - 0.5) * float2(aspect, 1.0) * 2.0;
                float2 orbCenter = mix(float2(sin(t * 0.9) * 0.25, cos(t * 0.7) * 0.14), target * 0.65, u_touchActive * 0.85);
                float2 q = p - orbCenter;
                float r = length(q);
                float angle = atan(q.y, q.x);
                float rip = rippleWave(p, aspect);

                float wobble = (0.045 * sin(angle * 5.0 + t * 3.1)
                    + 0.032 * cos(angle * 3.0 - t * 2.3)
                    + 0.020 * sin(r * 14.0 - t * 4.5)) * u_intensity;
                float radius = 0.58 * u_pinchScale + wobble;
                float alpha = r < radius
                    ? 1.0 - smoothstep(radius - 0.025, radius, r)
                    : clamp(exp(-(r - radius) * 5.2) * 0.55 + rip * 0.85, 0.0, 1.0);
                if (isAlphaHalf) return finalizeOutput(float3(0.0), alpha, uv, aspect, true);

                float3 rgb = float3(0.0);
                if (r < radius) {
                    float2 nxy = q / max(radius, 0.001);
                    float nz = sqrt(max(0.0, 1.0 - dot(nxy, nxy)));
                    float3 n = normalize(float3(
                        nxy.x + 0.14 * sin(q.y * 12.0 + t * 2.5) * u_intensity + rip * 0.35,
                        nxy.y + 0.14 * cos(q.x * 12.0 - t * 2.1) * u_intensity + rip * 0.35,
                        nz
                    ));
                    float3 light1 = normalize(float3(cos(t * 1.3) * 0.8, sin(t * 1.1) * 0.7, 0.9));
                    float3 light2 = normalize(float3(-0.7, -0.5, 0.6));
                    float3 refl = reflect(float3(0.0, 0.0, -1.0), n);
                    float fresnel = pow(1.0 - max(n.z, 0.0), 3.0);
                    float envBand = smoothstep(-0.2, 0.85, sin(refl.x * 4.5 + refl.y * 3.0 + t * 0.8));
                    float3 chromeBase = mix(float3(0.08, 0.10, 0.16), float3(0.92, 0.96, 1.0), envBand);
                    float3 thinFilm = iridescence(dot(n, light1) * 0.7 + fresnel * 1.2, t);
                    float spec1 = pow(max(dot(refl, light1), 0.0), 48.0);
                    float spec2 = pow(max(dot(refl, light2), 0.0), 20.0);
                    rgb = chromeBase * 0.55 + thinFilm * (0.45 + fresnel * 0.65)
                        + float3(1.0, 0.98, 0.95) * spec1 * (1.4 * u_intensity)
                        + float3(0.35, 0.75, 1.0) * spec2 * 0.7
                        + float3(0.4, 0.9, 1.0) * rip * 0.9;
                } else {
                    float3 haloCol = iridescence(angle * 0.16 + 0.25, t);
                    rgb = haloCol * 1.1 + float3(0.5, 0.95, 1.0) * rip * 1.2;
                }
                return finalizeOutput(rgb, alpha, uv, aspect, false);
            }
        """.trimIndent(),

        "aurora-fluid" to COMMON_HEADER + "\n" + """
            half4 main(float2 fragCoord) {
                float logicalH = u_stackedAlpha > 0.5 ? u_resolution.y * 0.5 : u_resolution.y;
                bool isAlphaHalf = u_stackedAlpha > 0.5 && fragCoord.y >= logicalH;
                float2 uv = float2(fragCoord.x / max(1.0, u_resolution.x), (isAlphaHalf ? fragCoord.y - logicalH : fragCoord.y) / max(1.0, logicalH));
                float aspect = u_resolution.x / max(1.0, logicalH);
                float t = u_time * u_speed * 0.65;
                float2 p = (uv - 0.5) * float2(aspect, 1.0) * 2.0;
                float2 target = (u_touch - 0.5) * float2(aspect, 1.0) * 2.0;
                float rip = rippleWave(p, aspect);

                float2 dTouch = p - target;
                float swirl = u_touchActive * exp(-dot(dTouch, dTouch) * 1.8) * 1.4;
                float cs = cos(swirl);
                float sn = sin(swirl);
                float2 wp = float2(cs * p.x - sn * p.y, sn * p.x + cs * p.y);

                float n1 = fbm(wp * (1.45 / max(0.4, u_pinchScale)) + float2(t * 0.45, -t * 0.3));
                float n2 = fbm(wp * 2.2 - float2(t * 0.35, t * 0.5) + float2(n1 * 2.2));
                float ribbon1 = exp(-pow((wp.y + 0.45 * sin(wp.x * 1.8 + t) + (n1 - 0.5) * 1.1) * 3.0, 2.0));
                float ribbon2 = exp(-pow((wp.y - 0.25 + 0.5 * cos(wp.x * 1.5 - t * 0.8) + (n2 - 0.5) * 1.2) * 2.8, 2.0));
                float vignette = smoothstep(1.65, 0.25, length(p * float2(0.7, 0.95)));
                float alpha = clamp((ribbon1 * 0.78 + ribbon2 * 0.82) * vignette + rip * 0.7, 0.0, 0.95);
                if (isAlphaHalf) return finalizeOutput(float3(0.0), alpha, uv, aspect, true);

                float3 colA = float3(0.10, 0.92, 0.68);
                float3 colB = float3(0.24, 0.56, 1.0);
                float3 colC = float3(0.76, 0.30, 0.96);
                float3 rgb = colA * ribbon1 * (1.15 * u_intensity)
                    + mix(colB, colC, n2) * ribbon2 * (1.25 * u_intensity)
                    + float3(0.55, 0.95, 1.0) * rip * 1.0;
                return finalizeOutput(rgb, alpha, uv, aspect, false);
            }
        """.trimIndent(),

        "plasma-mesh" to COMMON_HEADER + "\n" + """
            half4 main(float2 fragCoord) {
                float logicalH = u_stackedAlpha > 0.5 ? u_resolution.y * 0.5 : u_resolution.y;
                bool isAlphaHalf = u_stackedAlpha > 0.5 && fragCoord.y >= logicalH;
                float2 uv = float2(fragCoord.x / max(1.0, u_resolution.x), (isAlphaHalf ? fragCoord.y - logicalH : fragCoord.y) / max(1.0, logicalH));
                float aspect = u_resolution.x / max(1.0, logicalH);
                float t = u_time * u_speed;
                float2 p = (uv - 0.5) * float2(aspect, 1.0) * 2.0;
                float2 target = (u_touch - 0.5) * float2(aspect, 1.0) * 2.0;
                float rip = rippleWave(p, aspect);

                float2 q = p - target * (u_touchActive * 0.4);
                float scale = 3.2 / max(0.4, u_pinchScale);
                float v1 = sin(q.x * scale + t * 1.4);
                float v2 = sin((q.y * scale * 1.1) - t * 1.1);
                float v3 = sin((q.x + q.y) * scale * 0.75 + t * 1.7);
                float v4 = sin(length(q * scale * 1.2) - t * 2.2);
                float plasma = (v1 + v2 + v3 + v4) * 0.25;

                float contour = exp(-abs(fract(plasma * 2.5 + 0.5) - 0.5) * 14.0);
                float env = smoothstep(1.45, 0.2, length(p * float2(0.72, 0.9)));
                float alpha = clamp((0.35 + 0.5 * abs(plasma) + contour * 0.55) * env + rip * 0.75, 0.0, 0.96);
                if (isAlphaHalf) return finalizeOutput(float3(0.0), alpha, uv, aspect, true);

                float3 baseCol = iridescence(plasma * 0.85 + 0.2, t * 0.5);
                float3 rgb = baseCol * (0.65 + 0.55 * u_intensity)
                    + float3(1.0, 0.95, 1.0) * contour * (0.9 * u_intensity)
                    + float3(0.45, 0.95, 1.0) * rip * 1.1;
                return finalizeOutput(rgb, alpha, uv, aspect, false);
            }
        """.trimIndent(),

        "frosted-refraction" to COMMON_HEADER + "\n" + """
            half4 main(float2 fragCoord) {
                float logicalH = u_stackedAlpha > 0.5 ? u_resolution.y * 0.5 : u_resolution.y;
                bool isAlphaHalf = u_stackedAlpha > 0.5 && fragCoord.y >= logicalH;
                float2 uv = float2(fragCoord.x / max(1.0, u_resolution.x), (isAlphaHalf ? fragCoord.y - logicalH : fragCoord.y) / max(1.0, logicalH));
                float aspect = u_resolution.x / max(1.0, logicalH);
                float t = u_time * u_speed;
                float2 p = (uv - 0.5) * float2(aspect, 1.0) * 2.0;
                float2 target = (u_touch - 0.5) * float2(aspect, 1.0) * 2.0;
                float rip = rippleWave(p, aspect);

                float2 cellUv = p * (4.5 / max(0.4, u_pinchScale));
                float2 id = floor(cellUv);
                float2 gv = fract(cellUv) - 0.5;
                float minDist = 10.0;
                float2 bestId = id;
                for (int y = -1; y <= 1; y++) {
                    for (int x = -1; x <= 1; x++) {
                        float2 offs = float2(float(x), float(y));
                        float h = hash21(id + offs);
                        float2 pt = offs + 0.36 * float2(sin(t * 0.9 + h * 6.283), cos(t * 0.8 + h * 12.56));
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
                float panel = smoothstep(1.35, 0.45, max(abs(p.x) / max(0.8, aspect), abs(p.y)));
                float frostAlpha = mix(0.45 + 0.38 * edge + 0.15 * sweep, 0.18, melt);
                float alpha = clamp(frostAlpha * panel + rip * 0.65, 0.0, 0.95);
                if (isAlphaHalf) return finalizeOutput(float3(0.0), alpha, uv, aspect, true);

                float3 iceBase = mix(float3(0.68, 0.86, 0.98), float3(0.92, 0.97, 1.0), facet);
                float3 prism = iridescence(facet * 0.65 + sweep * 0.4, t * 0.35);
                float3 rgb = mix(iceBase, prism, 0.35 + 0.35 * sweep)
                    + float3(1.0) * (sweep * 0.85 * u_intensity + (1.0 - edge) * 0.25)
                    + float3(0.55, 0.92, 1.0) * rip * 1.0;
                return finalizeOutput(rgb, alpha, uv, aspect, false);
            }
        """.trimIndent()
    )

    fun sourceForPreset(preset: String): String = PRESETS[preset] ?: PRESETS.getValue("liquid-glass")

    fun wrapCustomAgsl(source: String): String {
        if (source.contains("uniform float2 u_resolution")) {
            return source
        }
        return "$COMMON_HEADER\n$source"
    }
}
