package app.capgo.nativeshader

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class NativeShaderUnitTest {

    @Test
    fun pluginVersionIs900() {
        val shader = NativeShader()
        assertEquals("9.0.0", shader.getPluginVersion())
    }

    @Test
    fun listPresetsContainsAllBuiltIns() {
        val presets = NativeShader().listPresets()
        val expected = listOf(
            "liquid-glass",
            "metallic-orb",
            "aurora-fluid",
            "plasma-mesh",
            "frosted-refraction"
        )
        for (preset in expected) {
            assertTrue("Missing preset: $preset", presets.contains(preset))
        }
    }

    @Test
    fun parseTintHexWorks() {
        val parsed = NativeShaderLibrary.parseTintHex("#38bdf8")
        assertEquals(0x38 / 255f, parsed[0], 0.01f)
        assertEquals(0xbd / 255f, parsed[1], 0.01f)
        assertEquals(0xf8 / 255f, parsed[2], 0.01f)
        assertEquals(1f, parsed[3], 0.001f)

        val empty = NativeShaderLibrary.parseTintHex(null)
        assertEquals(0f, empty[3], 0.001f)
    }

    @Test
    fun parseCustomUniformsWorks() {
        val parsed = NativeShaderLibrary.parseCustomUniforms("1.5, 2.25, -0.5, 4")
        assertEquals(1.5f, parsed[0], 0.001f)
        assertEquals(2.25f, parsed[1], 0.001f)
        assertEquals(-0.5f, parsed[2], 0.001f)
        assertEquals(4f, parsed[3], 0.001f)
    }

    @Test
    fun producerCommandsUpdateState() {
        val producer = NativeShaderProducer()
        assertEquals("native-shader", producer.producerType)
        val presetResult = producer.handleCommand("setPreset", mapOf("preset" to "aurora-fluid"))
        assertEquals("aurora-fluid", presetResult?.get("preset"))

        val uniformResult = producer.handleCommand(
            "setUniforms",
            mapOf("speed" to "2.0", "intensity" to "1.5", "tintHex" to "#ff00aa")
        )
        assertEquals(2.0f, uniformResult?.get("speed") as Float, 0.001f)
        assertEquals(1.5f, uniformResult?.get("intensity") as Float, 0.001f)
    }
}
