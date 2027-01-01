package app.capgo.nativeshader

import app.capgo.nativesurface.core.NativeSurfaceManager
import app.capgo.nativesurface.core.NativeSurfaceRegistry
import app.capgo.nativesurface.plugin.CapacitorNativeSurfacePlugin
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "NativeShader")
class NativeShaderPlugin : Plugin() {

    private val implementation = NativeShader()

    override fun load() {
        super.load()
        // Apps never install Native Surface: register its bridge when the app does not list it.
        CapacitorNativeSurfacePlugin.ensureRegistered(bridge)
        NativeSurfaceRegistry.registerProducer("native-shader") {
            NativeShaderProducer()
        }
    }

    @PluginMethod
    fun getPluginVersion(call: PluginCall) {
        val ret = JSObject().apply {
            put("version", implementation.getPluginVersion())
        }
        call.resolve(ret)
    }

    @PluginMethod
    fun listPresets(call: PluginCall) {
        val presets = JSArray()
        for (preset in implementation.listPresets()) {
            presets.put(preset)
        }
        val ret = JSObject().apply {
            put("presets", presets)
        }
        call.resolve(ret)
    }

    @PluginMethod
    fun compileShader(call: PluginCall) {
        val id = call.getString("id")?.trim().orEmpty()
        if (id.isEmpty()) {
            call.reject("id is required")
            return
        }
        val glslSource = call.getString("glslSource")?.trim().orEmpty()
        val compiled = if (glslSource.isNotEmpty()) {
            implementation.compileShader(id, glslSource)
        } else {
            false
        }
        val ret = JSObject().apply {
            put("id", id)
            put("compiled", compiled)
        }
        call.resolve(ret)
    }

    @PluginMethod
    fun setPreset(call: PluginCall) {
        val surfaceId = call.getString("surfaceId")?.trim().orEmpty()
        val preset = call.getString("preset")?.trim().orEmpty()
        if (surfaceId.isEmpty()) {
            call.reject("surfaceId is required")
            return
        }
        if (preset.isEmpty()) {
            call.reject("preset is required")
            return
        }
        try {
            NativeSurfaceManager.sendCommand(surfaceId, "setPreset", mapOf("preset" to preset))
            call.resolve()
        } catch (t: Throwable) {
            call.reject("Failed to set preset '$preset' on '$surfaceId': ${t.message}")
        }
    }

    @PluginMethod
    fun setUniforms(call: PluginCall) {
        val surfaceId = call.getString("surfaceId")?.trim().orEmpty()
        if (surfaceId.isEmpty()) {
            call.reject("surfaceId is required")
            return
        }
        val payload = HashMap<String, String>()
        call.getDouble("speed")?.let { payload["speed"] = it.toString() }
        call.getDouble("intensity")?.let { payload["intensity"] = it.toString() }
        call.getString("tintHex")?.let { payload["tintHex"] = it }
        call.getArray("custom")?.let { arr ->
            val values = ArrayList<String>(arr.length())
            for (i in 0 until arr.length()) {
                values.add(arr.optDouble(i, 0.0).toString())
            }
            payload["custom"] = values.joinToString(",")
        }
        try {
            NativeSurfaceManager.sendCommand(surfaceId, "setUniforms", payload)
            call.resolve()
        } catch (t: Throwable) {
            call.reject("Failed to set uniforms on '$surfaceId': ${t.message}")
        }
    }
}
