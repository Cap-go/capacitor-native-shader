import Capacitor
#if canImport(CapgoNativeSurfaceCore)
import CapgoNativeSurfaceCore
#elseif canImport(CapgoCapacitorNativeSurface)
import CapgoCapacitorNativeSurface
#endif
#if canImport(CapacitorNativeSurfacePlugin)
import CapacitorNativeSurfacePlugin
#endif
import Foundation

@objc(NativeShaderPlugin)
public class NativeShaderPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NativeShaderPlugin"
    public let jsName = "NativeShader"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getPluginVersion", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "listPresets", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "compileShader", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setPreset", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setUniforms", returnType: CAPPluginReturnPromise)
    ]

    private let implementation = NativeShader()

    override public func load() {
        super.load()
        // Apps never install Native Surface: register its bridge when the app does not list it.
        CapacitorNativeSurfacePlugin.ensureRegistered(on: bridge)
        NativeSurfaceRegistry.shared.registerProducer(type: "native-shader") {
            NativeShaderProducer()
        }
    }

    @objc func getPluginVersion(_ call: CAPPluginCall) {
        call.resolve([
            "version": implementation.getPluginVersion()
        ])
    }

    @objc func listPresets(_ call: CAPPluginCall) {
        call.resolve([
            "presets": implementation.listPresets()
        ])
    }

    @objc func compileShader(_ call: CAPPluginCall) {
        guard let shaderId = call.getString("id")?.trimmingCharacters(in: .whitespacesAndNewlines),
              !shaderId.isEmpty else {
            call.reject("id is required")
            return
        }
        guard let metalSource = call.getString("metalSource"), !metalSource.isEmpty else {
            call.resolve([
                "id": shaderId,
                "compiled": false
            ])
            return
        }
        do {
            let compiled = try implementation.compileShader(shaderId: shaderId, metalSource: metalSource)
            call.resolve([
                "id": shaderId,
                "compiled": compiled
            ])
        } catch {
            call.reject("Failed to compile Metal shader '\(shaderId)': \(error.localizedDescription)")
        }
    }

    @objc func setPreset(_ call: CAPPluginCall) {
        guard let surfaceId = call.getString("surfaceId"), !surfaceId.isEmpty else {
            call.reject("surfaceId is required")
            return
        }
        guard let preset = call.getString("preset"), !preset.isEmpty else {
            call.reject("preset is required")
            return
        }
        do {
            _ = try NativeSurfaceManager.shared.sendCommand(
                surfaceId: surfaceId,
                command: "setPreset",
                payload: ["preset": preset]
            )
            call.resolve()
        } catch {
            call.reject("Failed to set preset '\(preset)' on '\(surfaceId)': \(error.localizedDescription)")
        }
    }

    @objc func setUniforms(_ call: CAPPluginCall) {
        guard let surfaceId = call.getString("surfaceId"), !surfaceId.isEmpty else {
            call.reject("surfaceId is required")
            return
        }
        var payload: [String: String] = [:]
        if let speed = call.getDouble("speed") {
            payload["speed"] = String(speed)
        }
        if let intensity = call.getDouble("intensity") {
            payload["intensity"] = String(intensity)
        }
        if let tintHex = call.getString("tintHex") {
            payload["tintHex"] = tintHex
        }
        if let customArr = call.getArray("custom") as? [NSNumber] {
            payload["custom"] = customArr.map { "\($0.doubleValue)" }.joined(separator: ",")
        }
        do {
            _ = try NativeSurfaceManager.shared.sendCommand(
                surfaceId: surfaceId,
                command: "setUniforms",
                payload: payload
            )
            call.resolve()
        } catch {
            call.reject("Failed to update uniforms on '\(surfaceId)': \(error.localizedDescription)")
        }
    }
}
