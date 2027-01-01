import Foundation
import Metal

public struct ShaderVec4: Equatable, Sendable {
    public var val0: Float
    public var val1: Float
    public var val2: Float
    public var val3: Float

    public init(_ val0: Float, _ val1: Float, _ val2: Float, _ val3: Float) {
        self.val0 = val0
        self.val1 = val1
        self.val2 = val2
        self.val3 = val3
    }
}

public struct CustomShaderEntry {
    public let shaderId: String
    public let source: String
    public let fragmentName: String
    public let version: Int
}

public final class NativeShaderLibrary {
    public static let shared = NativeShaderLibrary()

    private let lock = NSLock()
    private var customShaders: [String: CustomShaderEntry] = [:]
    private var versionCounter = 0

    private init() {}

    public func listPresets() -> [String] {
        lock.lock()
        let customIds = customShaders.keys.sorted()
        lock.unlock()
        return NativeShaderSources.builtInPresets + customIds
    }

    public func compileCustomShader(shaderId: String, metalSource: String) throws -> Bool {
        let trimmedId = shaderId.trimmingCharacters(in: .whitespacesAndNewlines)
        let trimmedSource = metalSource.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedId.isEmpty, !trimmedSource.isEmpty else {
            return false
        }

        let fullSource = NativeShaderSources.wrapCustomMetalSource(trimmedSource)
        var resolvedFragmentName = "fs_custom"

        if let device = MTLCreateSystemDefaultDevice() {
            let library = try device.makeLibrary(source: fullSource, options: nil)
            if let fragment = findFragmentFunctionName(in: library) {
                resolvedFragmentName = fragment
            } else {
                return false
            }
        }

        lock.lock()
        versionCounter += 1
        customShaders[trimmedId] = CustomShaderEntry(
            shaderId: trimmedId,
            source: fullSource,
            fragmentName: resolvedFragmentName,
            version: versionCounter
        )
        lock.unlock()
        return true
    }

    public func customShader(for shaderId: String) -> CustomShaderEntry? {
        lock.lock()
        defer { lock.unlock() }
        return customShaders[shaderId]
    }

    private func findFragmentFunctionName(in library: MTLLibrary) -> String? {
        if let preferred = library.makeFunction(name: "fs_custom"), preferred.functionType == .fragment {
            return preferred.name
        }
        for name in library.functionNames {
            if let function = library.makeFunction(name: name), function.functionType == .fragment {
                return name
            }
        }
        return nil
    }
}

@objc public class NativeShader: NSObject {
    public static let pluginVersion = "9.0.2"

    @objc public func getPluginVersion() -> String {
        return Self.pluginVersion
    }

    public func listPresets() -> [String] {
        return NativeShaderLibrary.shared.listPresets()
    }

    public func compileShader(shaderId: String, metalSource: String) throws -> Bool {
        return try NativeShaderLibrary.shared.compileCustomShader(shaderId: shaderId, metalSource: metalSource)
    }

    public static func parseTintHex(_ hex: String?) -> ShaderVec4 {
        guard let raw = hex?.trimmingCharacters(in: .whitespacesAndNewlines), !raw.isEmpty else {
            return ShaderVec4(0.22, 0.74, 0.97, 0.0)
        }
        let clean = raw.hasPrefix("#") ? String(raw.dropFirst()) : raw
        let expanded: String
        if clean.count == 3 {
            expanded = clean.map { "\($0)\($0)" }.joined()
        } else if clean.count == 6 {
            expanded = clean
        } else {
            return ShaderVec4(0.22, 0.74, 0.97, 0.0)
        }
        guard let value = UInt32(expanded, radix: 16) else {
            return ShaderVec4(0.22, 0.74, 0.97, 0.0)
        }
        let red = Float((value >> 16) & 0xFF) / 255.0
        let green = Float((value >> 8) & 0xFF) / 255.0
        let blue = Float(value & 0xFF) / 255.0
        return ShaderVec4(red, green, blue, 1.0)
    }

    public static func parseCustomUniforms(_ raw: String?) -> ShaderVec4 {
        guard let raw = raw, !raw.isEmpty else {
            return ShaderVec4(0, 0, 0, 0)
        }
        let values = raw
            .split(separator: ",")
            .compactMap { Float($0.trimmingCharacters(in: .whitespaces)) }
        let val0 = values.indices.contains(0) ? values[0] : 0
        let val1 = values.indices.contains(1) ? values[1] : 0
        let val2 = values.indices.contains(2) ? values[2] : 0
        let val3 = values.indices.contains(3) ? values[3] : 0
        return ShaderVec4(val0, val1, val2, val3)
    }
}
