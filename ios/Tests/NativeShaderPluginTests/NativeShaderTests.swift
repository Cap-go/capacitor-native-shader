import XCTest
@testable import NativeShaderPlugin

final class NativeShaderTests: XCTestCase {
    func testGetPluginVersion() {
        let implementation = NativeShader()
        XCTAssertEqual("9.0.0", implementation.getPluginVersion())
    }

    func testListPresetsIncludesAllBuiltIns() {
        let implementation = NativeShader()
        let presets = implementation.listPresets()
        for expected in ["liquid-glass", "metallic-orb", "aurora-fluid", "plasma-mesh", "frosted-refraction"] {
            XCTAssertTrue(presets.contains(expected), "Missing preset: \(expected)")
        }
    }

    func testParseTintHex() {
        let parsed = NativeShader.parseTintHex("#38bdf8")
        XCTAssertEqual(parsed.val0, 0x38 / 255.0, accuracy: 0.01)
        XCTAssertEqual(parsed.val1, 0xbd / 255.0, accuracy: 0.01)
        XCTAssertEqual(parsed.val2, 0xf8 / 255.0, accuracy: 0.01)
        XCTAssertEqual(parsed.val3, 1.0, accuracy: 0.001)

        let empty = NativeShader.parseTintHex(nil)
        XCTAssertEqual(empty.val3, 0.0, accuracy: 0.001)
    }

    func testParseCustomUniforms() {
        let parsed = NativeShader.parseCustomUniforms("1.5, 2.25, -0.5, 4")
        XCTAssertEqual(parsed.val0, 1.5, accuracy: 0.001)
        XCTAssertEqual(parsed.val1, 2.25, accuracy: 0.001)
        XCTAssertEqual(parsed.val2, -0.5, accuracy: 0.001)
        XCTAssertEqual(parsed.val3, 4.0, accuracy: 0.001)
    }

    func testProducerCommandsUpdateState() {
        let producer = NativeShaderProducer()
        XCTAssertEqual(producer.producerType, "native-shader")
        let presetResult = producer.handleCommand("setPreset", payload: ["preset": "aurora-fluid"])
        XCTAssertEqual(presetResult?["preset"] as? String, "aurora-fluid")

        let uniformResult = producer.handleCommand(
            "setUniforms",
            payload: ["speed": "2.0", "intensity": "1.5", "tintHex": "#ff00aa"]
        )
        XCTAssertEqual(uniformResult?["speed"] as? Float ?? 0, 2.0, accuracy: 0.001)
        XCTAssertEqual(uniformResult?["intensity"] as? Float ?? 0, 1.5, accuracy: 0.001)
    }
}
