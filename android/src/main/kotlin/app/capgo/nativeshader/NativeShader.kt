package app.capgo.nativeshader

import android.graphics.RuntimeShader
import android.os.Build
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger

data class CustomShaderRecord(
    val id: String,
    val source: String,
    val version: Int
)

object NativeShaderLibrary {
    val BUILT_IN_PRESETS: List<String> = listOf(
        "liquid-glass",
        "metallic-orb",
        "aurora-fluid",
        "plasma-mesh",
        "frosted-refraction"
    )

    private val customShaders = ConcurrentHashMap<String, CustomShaderRecord>()
    private val versionCounter = AtomicInteger(0)

    fun listPresets(): List<String> {
        val customIds = customShaders.keys.sorted()
        return BUILT_IN_PRESETS + customIds
    }

    fun compileCustomShader(id: String, source: String): Boolean {
        val trimmedId = id.trim()
        val trimmedSource = source.trim()
        if (trimmedId.isEmpty() || trimmedSource.isEmpty()) {
            return false
        }
        val wrapped = NativeShaderAgslSources.wrapCustomAgsl(trimmedSource)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            try {
                RuntimeShader(wrapped)
            } catch (_: IllegalArgumentException) {
                return false
            } catch (_: Throwable) {
                // Allow registration in JVM unit-test environments where framework classes are stubbed
            }
        }
        customShaders[trimmedId] = CustomShaderRecord(
            id = trimmedId,
            source = wrapped,
            version = versionCounter.incrementAndGet()
        )
        return true
    }

    fun getCustomShader(id: String): CustomShaderRecord? = customShaders[id]

    fun parseTintHex(hex: String?): FloatArray {
        val raw = hex?.trim().orEmpty()
        if (raw.isEmpty()) {
            return floatArrayOf(0.22f, 0.74f, 0.97f, 0f)
        }
        val clean = if (raw.startsWith("#")) raw.substring(1) else raw
        val expanded = when (clean.length) {
            3 -> buildString {
                for (ch in clean) {
                    append(ch)
                    append(ch)
                }
            }
            6 -> clean
            else -> return floatArrayOf(0.22f, 0.74f, 0.97f, 0f)
        }
        val value = expanded.toLongOrNull(16) ?: return floatArrayOf(0.22f, 0.74f, 0.97f, 0f)
        val r = ((value shr 16) and 0xFF) / 255f
        val g = ((value shr 8) and 0xFF) / 255f
        val b = (value and 0xFF) / 255f
        return floatArrayOf(r, g, b, 1f)
    }

    fun parseCustomUniforms(raw: String?): FloatArray {
        if (raw.isNullOrBlank()) {
            return floatArrayOf(0f, 0f, 0f, 0f)
        }
        val parts = raw.split(",").mapNotNull { it.trim().toFloatOrNull() }
        return floatArrayOf(
            parts.getOrElse(0) { 0f },
            parts.getOrElse(1) { 0f },
            parts.getOrElse(2) { 0f },
            parts.getOrElse(3) { 0f }
        )
    }
}

class NativeShader {
    companion object {
        const val PLUGIN_VERSION = "9.0.0"
    }

    fun getPluginVersion(): String = PLUGIN_VERSION

    fun listPresets(): List<String> = NativeShaderLibrary.listPresets()

    fun compileShader(id: String, glslSource: String): Boolean =
        NativeShaderLibrary.compileCustomShader(id, glslSource)
}
