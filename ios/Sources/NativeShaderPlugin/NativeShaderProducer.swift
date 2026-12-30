#if canImport(CapgoNativeSurfaceCore)
import CapgoNativeSurfaceCore
#elseif canImport(CapgoCapacitorNativeSurface)
import CapgoCapacitorNativeSurface
#endif
import CoreVideo
import Foundation
import Metal
import QuartzCore

private struct ShaderUniforms {
    var time: Float
    var aspect: Float
    var touchX: Float
    var touchY: Float
    var touchActive: Float
    var rippleTime: Float
    var rippleX: Float
    var rippleY: Float
    var stackedAlpha: Float
    var pinchScale: Float
    var speed: Float
    var intensity: Float
    var tintR: Float
    var tintG: Float
    var tintB: Float
    var tintStrength: Float
    var custom0: Float
    var custom1: Float
    var custom2: Float
    var custom3: Float
}

/// Metal GPU fragment shader producer registered under `"native-shader"` for `@capgo/capacitor-native-surface`.
public final class NativeShaderProducer: NativeSurfaceProducer {
    public let producerType = "native-shader"

    private let device: MTLDevice?
    private let commandQueue: MTLCommandQueue?
    private var builtInLibrary: MTLLibrary?
    private var pipelineCache: [String: MTLRenderPipelineState] = [:]
    private var customVersions: [String: Int] = [:]
    private var textureCache: CVMetalTextureCache?
    private var pixelBufferPool: CVPixelBufferPool?

    private weak var sink: NativeSurfaceSink?
    private var config: NativeSurfaceConfig?
    private var displayLink: CADisplayLink?
    private let renderQueue = DispatchQueue(label: "app.capgo.nativeshader.metal", qos: .userInteractive)
    private let stateLock = NSLock()

    private var startTime: CFTimeInterval = 0
    private var activePreset = "liquid-glass"
    private var touchX: Float = 0.5
    private var touchY: Float = 0.5
    private var touchActive: Float = 0.0
    private var rippleTime: Float = -10.0
    private var rippleX: Float = 0.5
    private var rippleY: Float = 0.5
    private var pinchScale: Float = 1.0
    private var speed: Float = 1.0
    private var intensity: Float = 1.0
    private var tint = ShaderVec4(0.22, 0.74, 0.97, 0.0)
    private var customUniforms = ShaderVec4(0, 0, 0, 0)
    private var isRenderingFrame = false

    public init() {
        let metalDevice = MTLCreateSystemDefaultDevice()
        self.device = metalDevice
        self.commandQueue = metalDevice?.makeCommandQueue()
    }

    public func start(config: NativeSurfaceConfig, sink: NativeSurfaceSink) throws {
        self.config = config
        self.sink = sink
        self.startTime = CACurrentMediaTime()
        applyInitialOptions(config.options)

        if let device = device {
            try setupMetal(device: device, width: config.width, codedHeight: config.codedHeight)
        } else {
            try setupPixelBufferPool(width: config.width, codedHeight: config.codedHeight)
        }

        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            self.displayLink?.invalidate()
            let link = CADisplayLink(target: self, selector: #selector(self.onDisplayLink(_:)))
            let target = Float(config.fps)
            link.preferredFrameRateRange = CAFrameRateRange(
                minimum: min(30, target),
                maximum: target,
                preferred: target
            )
            link.add(to: .main, forMode: .common)
            self.displayLink = link
        }
    }

    public func stop() {
        DispatchQueue.main.async { [weak self] in
            self?.displayLink?.invalidate()
            self?.displayLink = nil
        }
        renderQueue.sync {
            self.pixelBufferPool = nil
            self.textureCache = nil
            self.pipelineCache.removeAll()
            self.customVersions.removeAll()
            self.sink = nil
        }
    }

    public func resize(width: Int, height: Int) {
        renderQueue.async { [weak self] in
            guard let self = self, let prev = self.config else { return }
            let updated = NativeSurfaceConfig(
                surfaceId: prev.surfaceId,
                width: width,
                height: height,
                fps: prev.fps,
                bitrate: prev.bitrate,
                stackedAlpha: prev.stackedAlpha,
                options: prev.options
            )
            self.config = updated
            try? self.setupPixelBufferPool(width: updated.width, codedHeight: updated.codedHeight)
        }
    }

    public func handleInput(_ event: SurfaceInputEvent) {
        let now = Float(CACurrentMediaTime() - startTime)
        stateLock.lock()
        switch event.type {
        case .pointerDown:
            touchX = event.x
            touchY = event.y
            touchActive = 1.0
            rippleX = event.x
            rippleY = event.y
            rippleTime = now
        case .pointerMove:
            touchX = event.x
            touchY = event.y
            touchActive = 1.0
        case .pointerUp, .pointerCancel:
            touchActive = 0.0
        case .pinch:
            pinchScale = max(0.4, min(2.2, event.param1))
        case .setParams:
            if event.param1 > 0 {
                speed = max(0.05, min(8.0, event.param1))
            }
            if event.param2 > 0 {
                intensity = max(0.0, min(4.0, event.param2))
            }
        default:
            break
        }
        stateLock.unlock()
    }

    public func handleCommand(_ command: String, payload: [String: String]) -> [String: Any]? {
        switch command {
        case "setPreset":
            guard let preset = payload["preset"], !preset.isEmpty else { return nil }
            stateLock.lock()
            activePreset = preset
            stateLock.unlock()
            return ["preset": preset]
        case "setUniforms":
            applyUniformPayload(payload)
            return currentStateSnapshot()
        case "getState":
            return currentStateSnapshot()
        default:
            return nil
        }
    }

    private func applyInitialOptions(_ options: [String: String]) {
        stateLock.lock()
        if let preset = options["preset"], !preset.isEmpty {
            activePreset = preset
        }
        stateLock.unlock()
        applyUniformPayload(options)
    }

    private func applyUniformPayload(_ payload: [String: String]) {
        stateLock.lock()
        if let rawSpeed = payload["speed"], let parsed = Float(rawSpeed) {
            speed = max(0.05, min(8.0, parsed))
        }
        if let rawIntensity = payload["intensity"], let parsed = Float(rawIntensity) {
            intensity = max(0.0, min(4.0, parsed))
        }
        if let rawTint = payload["tintHex"] {
            tint = NativeShader.parseTintHex(rawTint)
        }
        if let rawCustom = payload["custom"] {
            customUniforms = NativeShader.parseCustomUniforms(rawCustom)
        }
        stateLock.unlock()
    }

    private func currentStateSnapshot() -> [String: Any] {
        stateLock.lock()
        defer { stateLock.unlock() }
        return ["preset": activePreset, "speed": speed, "intensity": intensity]
    }

    @objc private func onDisplayLink(_ link: CADisplayLink) {
        renderQueue.async { [weak self] in
            self?.renderFrame()
        }
    }

    private func renderFrame() {
        guard !isRenderingFrame, let config = config, let sink = sink, let pool = pixelBufferPool else {
            return
        }
        isRenderingFrame = true

        var pixelBufferOpt: CVPixelBuffer?
        let status = CVPixelBufferPoolCreatePixelBuffer(kCFAllocatorDefault, pool, &pixelBufferOpt)
        guard status == kCVReturnSuccess, let pixelBuffer = pixelBufferOpt else {
            isRenderingFrame = false
            return
        }

        let now = CACurrentMediaTime()
        let elapsed = Float(now - startTime)
        let (presetName, uniforms) = snapshotUniforms(elapsed: elapsed, config: config)

        guard let device = device,
              let pipelineState = resolvePipeline(for: presetName, device: device) else {
            fillFallbackBuffer(pixelBuffer, time: elapsed, preset: presetName, stackedAlpha: config.stackedAlpha)
            isRenderingFrame = false
            sink.pushPixelBuffer(pixelBuffer, presentationTimeMs: now * 1000.0)
            return
        }

        encodeMetalFrame(pixelBuffer: pixelBuffer, pool: pool, pipelineState: pipelineState, uniforms: uniforms, now: now)
    }

    private func snapshotUniforms(elapsed: Float, config: NativeSurfaceConfig) -> (String, ShaderUniforms) {
        stateLock.lock()
        defer { stateLock.unlock() }
        let uniforms = ShaderUniforms(
            time: elapsed,
            aspect: Float(config.width) / Float(max(1, config.height)),
            touchX: touchX,
            touchY: touchY,
            touchActive: touchActive,
            rippleTime: rippleTime,
            rippleX: rippleX,
            rippleY: rippleY,
            stackedAlpha: config.stackedAlpha ? 1.0 : 0.0,
            pinchScale: pinchScale,
            speed: speed,
            intensity: intensity,
            tintR: tint.val0,
            tintG: tint.val1,
            tintB: tint.val2,
            tintStrength: tint.val3,
            custom0: customUniforms.val0,
            custom1: customUniforms.val1,
            custom2: customUniforms.val2,
            custom3: customUniforms.val3
        )
        return (activePreset, uniforms)
    }
}

private extension NativeShaderProducer {
    func encodeMetalFrame(
        pixelBuffer: CVPixelBuffer,
        pool: CVPixelBufferPool,
        pipelineState: MTLRenderPipelineState,
        uniforms: ShaderUniforms,
        now: CFTimeInterval
    ) {
        guard let config = config,
              let sink = sink,
              let commandQueue = commandQueue,
              let textureCache = textureCache else {
            isRenderingFrame = false
            return
        }

        var mutableUniforms = uniforms
        var cvTextureOpt: CVMetalTexture?
        let texStatus = CVMetalTextureCacheCreateTextureFromImage(
            kCFAllocatorDefault,
            textureCache,
            pixelBuffer,
            nil,
            .bgra8Unorm,
            config.width,
            config.codedHeight,
            0,
            &cvTextureOpt
        )
        guard texStatus == kCVReturnSuccess,
              let cvTexture = cvTextureOpt,
              let metalTexture = CVMetalTextureGetTexture(cvTexture),
              let commandBuffer = commandQueue.makeCommandBuffer() else {
            isRenderingFrame = false
            return
        }

        let pass = MTLRenderPassDescriptor()
        pass.colorAttachments[0].texture = metalTexture
        pass.colorAttachments[0].loadAction = .clear
        pass.colorAttachments[0].storeAction = .store
        pass.colorAttachments[0].clearColor = MTLClearColor(red: 0, green: 0, blue: 0, alpha: 1)

        guard let encoder = commandBuffer.makeRenderCommandEncoder(descriptor: pass) else {
            isRenderingFrame = false
            return
        }

        encoder.setRenderPipelineState(pipelineState)
        encoder.setFragmentBytes(&mutableUniforms, length: MemoryLayout<ShaderUniforms>.stride, index: 0)
        encoder.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: 3)
        encoder.endEncoding()

        commandBuffer.addCompletedHandler { [weak self] _ in
            _ = cvTexture
            self?.renderQueue.async { [weak self] in
                guard let self = self else { return }
                self.isRenderingFrame = false
                guard self.sink != nil, self.pixelBufferPool === pool else { return }
                sink.pushPixelBuffer(pixelBuffer, presentationTimeMs: now * 1000.0)
            }
        }
        commandBuffer.commit()
    }

    func setupMetal(device: MTLDevice, width: Int, codedHeight: Int) throws {
        var cache: CVMetalTextureCache?
        let status = CVMetalTextureCacheCreate(kCFAllocatorDefault, nil, device, nil, &cache)
        guard status == kCVReturnSuccess, let cache = cache else {
            throw NSError(
                domain: "CapgoNativeShader.Metal",
                code: Int(status),
                userInfo: [NSLocalizedDescriptionKey: "Failed to create CVMetalTextureCache"]
            )
        }
        self.textureCache = cache
        self.builtInLibrary = try device.makeLibrary(
            source: NativeShaderSources.builtInShaderLibrarySource,
            options: nil
        )
        _ = resolvePipeline(for: "liquid-glass", device: device)
        try setupPixelBufferPool(width: width, codedHeight: codedHeight)
    }

    func resolvePipeline(for preset: String, device: MTLDevice) -> MTLRenderPipelineState? {
        if let customEntry = NativeShaderLibrary.shared.customShader(for: preset) {
            if customVersions[preset] == customEntry.version, let cached = pipelineCache[preset] {
                return cached
            }
            if let library = try? device.makeLibrary(source: customEntry.source, options: nil),
               let vertexFn = library.makeFunction(name: "vs_fullscreen")
                ?? builtInLibrary?.makeFunction(name: "vs_fullscreen"),
               let fragmentFn = library.makeFunction(name: customEntry.fragmentName),
               let state = makePipelineState(device: device, vertex: vertexFn, fragment: fragmentFn) {
                pipelineCache[preset] = state
                customVersions[preset] = customEntry.version
                return state
            }
        }

        let resolvedPreset = NativeShaderSources.fragmentFunctionName(for: preset) != nil ? preset : "liquid-glass"
        if let cached = pipelineCache[resolvedPreset] {
            return cached
        }
        guard let library = builtInLibrary,
              let fnName = NativeShaderSources.fragmentFunctionName(for: resolvedPreset),
              let vertexFn = library.makeFunction(name: "vs_fullscreen"),
              let fragmentFn = library.makeFunction(name: fnName),
              let state = makePipelineState(device: device, vertex: vertexFn, fragment: fragmentFn) else {
            return nil
        }
        pipelineCache[resolvedPreset] = state
        return state
    }

    func makePipelineState(
        device: MTLDevice,
        vertex: MTLFunction,
        fragment: MTLFunction
    ) -> MTLRenderPipelineState? {
        let desc = MTLRenderPipelineDescriptor()
        desc.vertexFunction = vertex
        desc.fragmentFunction = fragment
        desc.colorAttachments[0].pixelFormat = .bgra8Unorm
        return try? device.makeRenderPipelineState(descriptor: desc)
    }

    func setupPixelBufferPool(width: Int, codedHeight: Int) throws {
        let attrs: [CFString: Any] = [
            kCVPixelBufferPixelFormatTypeKey: kCVPixelFormatType_32BGRA,
            kCVPixelBufferWidthKey: width,
            kCVPixelBufferHeightKey: codedHeight,
            kCVPixelBufferMetalCompatibilityKey: true,
            kCVPixelBufferIOSurfacePropertiesKey: [:] as CFDictionary
        ]
        var pool: CVPixelBufferPool?
        let status = CVPixelBufferPoolCreate(kCFAllocatorDefault, nil, attrs as CFDictionary, &pool)
        guard status == kCVReturnSuccess, let pool = pool else {
            throw NSError(
                domain: "CapgoNativeShader.Metal",
                code: Int(status),
                userInfo: [NSLocalizedDescriptionKey: "Failed to create CVPixelBufferPool"]
            )
        }
        self.pixelBufferPool = pool
    }

    func fillFallbackBuffer(
        _ pixelBuffer: CVPixelBuffer,
        time: Float,
        preset: String,
        stackedAlpha: Bool
    ) {
        CVPixelBufferLockBaseAddress(pixelBuffer, [])
        defer { CVPixelBufferUnlockBaseAddress(pixelBuffer, []) }
        guard let base = CVPixelBufferGetBaseAddress(pixelBuffer) else { return }
        let width = CVPixelBufferGetWidth(pixelBuffer)
        let height = CVPixelBufferGetHeight(pixelBuffer)
        let bytesPerRow = CVPixelBufferGetBytesPerRow(pixelBuffer)
        let bufferPtr = base.assumingMemoryBound(to: UInt8.self)
        let logicalH = stackedAlpha ? height / 2 : height
        let phase = UInt8((sin(time * 2.0) * 0.5 + 0.5) * 180.0 + 60.0)
        let presetBias: UInt8 = preset == "aurora-fluid" ? 180 : (preset == "plasma-mesh" ? 230 : 120)

        for yPos in 0..<height {
            let row = bufferPtr + yPos * bytesPerRow
            let isAlphaHalf = stackedAlpha && yPos >= logicalH
            for xPos in 0..<width {
                let offset = xPos * 4
                if isAlphaHalf {
                    row[offset] = 220
                    row[offset + 1] = 220
                    row[offset + 2] = 220
                    row[offset + 3] = 255
                } else {
                    row[offset] = UInt8((xPos * 255) / max(1, width))
                    row[offset + 1] = phase
                    row[offset + 2] = presetBias
                    row[offset + 3] = 255
                }
            }
        }
    }
}
