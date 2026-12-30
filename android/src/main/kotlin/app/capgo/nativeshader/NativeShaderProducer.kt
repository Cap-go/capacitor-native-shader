package app.capgo.nativeshader

import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.RadialGradient
import android.graphics.RuntimeShader
import android.graphics.Shader
import android.graphics.SweepGradient
import android.os.Build
import android.os.SystemClock
import android.view.Surface
import androidx.annotation.RequiresApi
import app.capgo.nativesurface.core.NativeSurfaceConfig
import app.capgo.nativesurface.core.NativeSurfaceProducer
import app.capgo.nativesurface.core.SurfaceInputEvent
import app.capgo.nativesurface.core.SurfaceWire
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin

/**
 * Android hardware-accelerated GPU shader producer registered under `"native-shader"`.
 * - API 33+: renders full GPU fragment shaders via `android.graphics.RuntimeShader` (AGSL) directly
 *   onto the MediaCodec hardware input Surface with single-pass stacked RGB+Alpha transparency.
 * - API 26–32: renders hardware-accelerated `Canvas` shader gradients for all 5 presets with full
 *   stacked RGB+Alpha transparency and interactive touch ripples/tilt.
 */
class NativeShaderProducer : NativeSurfaceProducer {
    override val producerType: String = "native-shader"

    private val running = AtomicBoolean(false)
    private var renderThread: Thread? = null

    @Volatile private var activePreset: String = "liquid-glass"
    @Volatile private var touchX: Float = 0.5f
    @Volatile private var touchY: Float = 0.5f
    @Volatile private var touchActive: Boolean = false
    @Volatile private var rippleX: Float = 0.5f
    @Volatile private var rippleY: Float = 0.5f
    @Volatile private var rippleStartMs: Long = -10_000L
    @Volatile private var pinchScale: Float = 1.0f
    @Volatile private var speed: Float = 1.0f
    @Volatile private var intensity: Float = 1.0f
    @Volatile private var tintRgba: FloatArray = floatArrayOf(0.22f, 0.74f, 0.97f, 0f)
    @Volatile private var customUniforms: FloatArray = floatArrayOf(0f, 0f, 0f, 0f)

    override fun start(config: NativeSurfaceConfig, inputSurface: Surface, onFrameSubmitted: () -> Unit) {
        stop()
        applyInitialOptions(config.options)
        running.set(true)
        val startMs = SystemClock.elapsedRealtime()
        val frameIntervalNs = 1_000_000_000L / config.fps.coerceIn(1, 120)

        renderThread = Thread({
            val shaderPaint = Paint(Paint.ANTI_ALIAS_FLAG)
            val fallbackRenderer = CanvasPresetFallbackRenderer()
            val agslCache = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                HashMap<String, Pair<Int, RuntimeShader>>()
            } else {
                null
            }

            var deadline = System.nanoTime()
            while (running.get() && inputSurface.isValid) {
                val remaining = deadline - System.nanoTime()
                if (remaining > 0) {
                    try {
                        Thread.sleep(remaining / 1_000_000L, (remaining % 1_000_000L).toInt())
                    } catch (_: InterruptedException) {
                        break
                    }
                }
                if (!running.get()) break
                val frameStart = System.nanoTime()
                deadline += frameIntervalNs
                if (deadline <= frameStart) deadline = frameStart + frameIntervalNs

                val canvas = try {
                    inputSurface.lockHardwareCanvas()
                } catch (_: Throwable) {
                    break
                }

                try {
                    val nowMs = SystemClock.elapsedRealtime()
                    val elapsedSec = (nowMs - startMs) / 1000f
                    val rippleTimeSec = (rippleStartMs - startMs) / 1000f
                    val w = config.alignedWidth.toFloat()
                    val h = config.alignedHeight.toFloat()
                    val codedH = config.codedHeight.toFloat()

                    val renderedAgsl = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && agslCache != null) {
                        renderWithRuntimeShader(
                            canvas = canvas,
                            paint = shaderPaint,
                            cache = agslCache,
                            preset = activePreset,
                            w = w,
                            codedH = codedH,
                            elapsedSec = elapsedSec,
                            rippleTimeSec = rippleTimeSec,
                            stackedAlpha = config.stackedAlpha
                        )
                    } else {
                        false
                    }

                    if (!renderedAgsl) {
                        fallbackRenderer.render(
                            canvas = canvas,
                            preset = activePreset,
                            w = w,
                            h = h,
                            stackedAlpha = config.stackedAlpha,
                            elapsedSec = elapsedSec,
                            rippleElapsedSec = (nowMs - rippleStartMs) / 1000f,
                            touchX = touchX,
                            touchY = touchY,
                            touchActive = touchActive,
                            rippleX = rippleX,
                            rippleY = rippleY,
                            pinchScale = pinchScale,
                            speed = speed,
                            intensity = intensity,
                            tintRgba = tintRgba
                        )
                    }
                } finally {
                    try {
                        inputSurface.unlockCanvasAndPost(canvas)
                        onFrameSubmitted()
                    } catch (_: Throwable) {
                    }
                }
            }
        }, "CapgoNativeShader-Render").apply {
            isDaemon = true
            start()
        }
    }

    override fun stop() {
        running.set(false)
        try {
            renderThread?.interrupt()
            renderThread?.join(400)
        } catch (_: Throwable) {
        }
        renderThread = null
    }

    override fun handleInput(event: SurfaceInputEvent) {
        when (event.type) {
            SurfaceWire.INPUT_POINTER_DOWN -> {
                touchX = event.x
                touchY = event.y
                touchActive = true
                rippleX = event.x
                rippleY = event.y
                rippleStartMs = SystemClock.elapsedRealtime()
            }
            SurfaceWire.INPUT_POINTER_MOVE -> {
                touchX = event.x
                touchY = event.y
                touchActive = true
            }
            SurfaceWire.INPUT_POINTER_UP, SurfaceWire.INPUT_POINTER_CANCEL -> {
                touchActive = false
            }
            SurfaceWire.INPUT_PINCH -> {
                pinchScale = event.param1.coerceIn(0.4f, 2.2f)
            }
            SurfaceWire.INPUT_SET_PARAMS -> {
                if (event.param1 > 0f) speed = event.param1.coerceIn(0.05f, 8.0f)
                if (event.param2 > 0f) intensity = event.param2.coerceIn(0f, 4.0f)
            }
        }
    }

    override fun handleCommand(command: String, payload: Map<String, String>): Map<String, Any>? {
        return when (command) {
            "setPreset" -> {
                val preset = payload["preset"]
                if (!preset.isNullOrBlank()) {
                    activePreset = preset
                    mapOf("preset" to preset)
                } else {
                    null
                }
            }
            "setUniforms" -> {
                applyUniformPayload(payload)
                currentStateSnapshot()
            }
            "getState" -> currentStateSnapshot()
            else -> null
        }
    }

    private fun applyInitialOptions(options: Map<String, String>) {
        options["preset"]?.takeIf { it.isNotBlank() }?.let { activePreset = it }
        applyUniformPayload(options)
    }

    private fun applyUniformPayload(payload: Map<String, String>) {
        payload["speed"]?.toFloatOrNull()?.let { speed = it.coerceIn(0.05f, 8.0f) }
        payload["intensity"]?.toFloatOrNull()?.let { intensity = it.coerceIn(0f, 4.0f) }
        if (payload.containsKey("tintHex")) {
            tintRgba = NativeShaderLibrary.parseTintHex(payload["tintHex"])
        }
        if (payload.containsKey("custom")) {
            customUniforms = NativeShaderLibrary.parseCustomUniforms(payload["custom"])
        }
    }

    private fun currentStateSnapshot(): Map<String, Any> = mapOf(
        "preset" to activePreset,
        "speed" to speed,
        "intensity" to intensity
    )

    @RequiresApi(Build.VERSION_CODES.TIRAMISU)
    private fun renderWithRuntimeShader(
        canvas: Canvas,
        paint: Paint,
        cache: HashMap<String, Pair<Int, RuntimeShader>>,
        preset: String,
        w: Float,
        codedH: Float,
        elapsedSec: Float,
        rippleTimeSec: Float,
        stackedAlpha: Boolean
    ): Boolean {
        val shader = resolveRuntimeShader(cache, preset) ?: return false
        try {
            shader.setFloatUniform("u_resolution", w, codedH)
            shader.setFloatUniform("u_time", elapsedSec)
            shader.setFloatUniform("u_touch", touchX, touchY)
            shader.setFloatUniform("u_touchActive", if (touchActive) 1f else 0f)
            shader.setFloatUniform("u_ripplePos", rippleX, rippleY)
            shader.setFloatUniform("u_rippleTime", rippleTimeSec)
            shader.setFloatUniform("u_stackedAlpha", if (stackedAlpha) 1f else 0f)
            shader.setFloatUniform("u_pinchScale", pinchScale)
            shader.setFloatUniform("u_speed", speed)
            shader.setFloatUniform("u_intensity", intensity)
            val tint = tintRgba
            shader.setFloatUniform("u_tint", tint[0], tint[1], tint[2], tint[3])
            val custom = customUniforms
            shader.setFloatUniform("u_custom", custom[0], custom[1], custom[2], custom[3])
            paint.shader = shader
            canvas.drawRect(0f, 0f, w, codedH, paint)
            return true
        } catch (_: Throwable) {
            return false
        }
    }

    @RequiresApi(Build.VERSION_CODES.TIRAMISU)
    private fun resolveRuntimeShader(
        cache: HashMap<String, Pair<Int, RuntimeShader>>,
        preset: String
    ): RuntimeShader? {
        val custom = NativeShaderLibrary.getCustomShader(preset)
        if (custom != null) {
            val existing = cache[preset]
            if (existing != null && existing.first == custom.version) {
                return existing.second
            }
            return try {
                val built = RuntimeShader(custom.source)
                cache[preset] = custom.version to built
                built
            } catch (_: Throwable) {
                null
            }
        }
        val existing = cache[preset]
        if (existing != null) {
            return existing.second
        }
        return try {
            val built = RuntimeShader(NativeShaderAgslSources.sourceForPreset(preset))
            cache[preset] = 0 to built
            built
        } catch (_: Throwable) {
            null
        }
    }
}

private class CanvasPresetFallbackRenderer {
    private val mainPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val accentPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val alphaPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val ripplePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    private val gridPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(42, 120, 185, 255)
        strokeWidth = 2f
    }

    @Suppress("LongParameterList")
    fun render(
        canvas: Canvas,
        preset: String,
        w: Float,
        h: Float,
        stackedAlpha: Boolean,
        elapsedSec: Float,
        rippleElapsedSec: Float,
        touchX: Float,
        touchY: Float,
        touchActive: Boolean,
        rippleX: Float,
        rippleY: Float,
        pinchScale: Float,
        speed: Float,
        intensity: Float,
        tintRgba: FloatArray
    ) {
        val t = elapsedSec * speed
        val cx = if (touchActive) touchX * w else (0.5f + sin(t * 0.85f) * 0.18f) * w
        val cy = if (touchActive) touchY * h else (0.5f + cos(t * 0.65f) * 0.13f) * h
        val radius = min(w, h) * 0.30f * pinchScale * (1f + 0.04f * sin(t * 3.0f))

        if (!stackedAlpha) {
            canvas.drawColor(Color.rgb(10, 15, 28))
            val step = w / 10f
            var gx = 0f
            while (gx < w) {
                canvas.drawLine(gx, 0f, gx, h, gridPaint)
                gx += step
            }
            var gy = 0f
            while (gy < h) {
                canvas.drawLine(0f, gy, w, gy, gridPaint)
                gy += step
            }
        } else {
            canvas.drawColor(Color.BLACK)
        }

        val hueBase = when (preset) {
            "aurora-fluid" -> (155f + sin(t * 0.7f) * 45f) % 360f
            "plasma-mesh" -> (280f + t * 65f) % 360f
            "frosted-refraction" -> 200f
            "liquid-glass" -> (195f + sin(t * 0.8f) * 35f) % 360f
            else -> (t * 45f) % 360f
        }
        val c1 = applyTintToColor(Color.HSVToColor(floatArrayOf(hueBase, 0.72f, 1.0f)), tintRgba)
        val c2 = applyTintToColor(Color.HSVToColor(floatArrayOf((hueBase + 115f) % 360f, 0.82f, 0.88f)), tintRgba)

        when (preset) {
            "aurora-fluid" -> {
                mainPaint.shader = LinearGradient(
                    0f, cy - radius, w, cy + radius,
                    intArrayOf(Color.TRANSPARENT, c1, c2, Color.TRANSPARENT),
                    floatArrayOf(0f, 0.35f, 0.68f, 1f),
                    Shader.TileMode.CLAMP
                )
                canvas.drawOval(w * 0.05f, cy - radius * 0.85f, w * 0.95f, cy + radius * 0.85f, mainPaint)
            }
            "plasma-mesh" -> {
                mainPaint.shader = SweepGradient(cx, cy, intArrayOf(c1, c2, Color.WHITE, c1), null)
                canvas.drawCircle(cx, cy, radius * 1.35f, mainPaint)
            }
            "frosted-refraction" -> {
                mainPaint.shader = LinearGradient(
                    0f, 0f, w, h,
                    intArrayOf(Color.rgb(185, 224, 250), Color.WHITE, c1),
                    null,
                    Shader.TileMode.CLAMP
                )
                canvas.drawRoundRect(w * 0.12f, h * 0.14f, w * 0.88f, h * 0.86f, 48f, 48f, mainPaint)
            }
            else -> {
                accentPaint.shader = RadialGradient(
                    cx, cy, radius * 1.55f,
                    intArrayOf(c1, c2, Color.TRANSPARENT),
                    floatArrayOf(0f, 0.55f, 1f),
                    Shader.TileMode.CLAMP
                )
                canvas.drawCircle(cx, cy, radius * 1.55f, accentPaint)
                mainPaint.shader = RadialGradient(
                    cx - radius * 0.3f, cy - radius * 0.3f, radius * 1.15f,
                    intArrayOf(Color.WHITE, c1, c2, Color.rgb(16, 22, 38)),
                    floatArrayOf(0f, 0.28f, 0.72f, 1f),
                    Shader.TileMode.CLAMP
                )
                canvas.drawCircle(cx, cy, radius, mainPaint)
            }
        }

        if (rippleElapsedSec in 0f..1.8f) {
            val rr = rippleElapsedSec * min(w, h) * 0.6f
            val rAlpha = ((1f - rippleElapsedSec / 1.8f) * 255f * intensity.coerceAtMost(1.5f)).toInt().coerceIn(0, 255)
            ripplePaint.strokeWidth = 6f
            ripplePaint.color = Color.argb(rAlpha, 125, 238, 255)
            canvas.drawCircle(rippleX * w, rippleY * h, rr, ripplePaint)
        }

        if (stackedAlpha) {
            canvas.save()
            canvas.translate(0f, h)
            alphaPaint.shader = RadialGradient(
                cx, cy, radius * 1.55f,
                intArrayOf(Color.WHITE, Color.WHITE, Color.rgb(145, 145, 145), Color.BLACK),
                floatArrayOf(0f, 0.62f, 0.76f, 1f),
                Shader.TileMode.CLAMP
            )
            canvas.drawCircle(cx, cy, radius * 1.55f, alphaPaint)
            if (rippleElapsedSec in 0f..1.8f) {
                val rr = rippleElapsedSec * min(w, h) * 0.6f
                val rVal = ((1f - rippleElapsedSec / 1.8f) * 230f).toInt().coerceIn(0, 255)
                ripplePaint.strokeWidth = 10f
                ripplePaint.color = Color.rgb(rVal, rVal, rVal)
                canvas.drawCircle(rippleX * w, rippleY * h, rr, ripplePaint)
            }
            canvas.restore()
        }
    }

    private fun applyTintToColor(color: Int, tintRgba: FloatArray): Int {
        if (tintRgba[3] < 0.5f) return color
        val r = (Color.red(color) * 0.45f + tintRgba[0] * 255f * 0.55f).toInt().coerceIn(0, 255)
        val g = (Color.green(color) * 0.45f + tintRgba[1] * 255f * 0.55f).toInt().coerceIn(0, 255)
        val b = (Color.blue(color) * 0.45f + tintRgba[2] * 255f * 0.55f).toInt().coerceIn(0, 255)
        return Color.rgb(r, g, b)
    }
}
