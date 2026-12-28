import AVFoundation
import Flutter
import UIKit

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
    // The small picture lists show for a photo or a video, made off the main thread by iOS itself.
    guard let registrar = engineBridge.pluginRegistry.registrar(forPlugin: "TangentMedia") else { return }
    FlutterMethodChannel(name: "tangent/media", binaryMessenger: registrar.messenger()).setMethodCallHandler { call, result in
      guard call.method == "picture", let path = (call.arguments as? [String: Any])?["path"] as? String else {
        return result(FlutterMethodNotImplemented)
      }
      DispatchQueue.global(qos: .userInitiated).async {
        let jpeg = Self.smallPicture(URL(fileURLWithPath: path))
        DispatchQueue.main.async { result(jpeg.map { FlutterStandardTypedData(bytes: $0) }) }
      }
    }
  }

  /// A JPEG of at most 480 pixels a side, the right way up; nil when iOS cannot read the file.
  private static func smallPicture(_ url: URL) -> Data? {
    let picture: CGImage?
    if ["mp4", "mov", "webm"].contains(url.pathExtension.lowercased()) {
      let frames = AVAssetImageGenerator(asset: AVURLAsset(url: url))
      frames.appliesPreferredTrackTransform = true
      frames.maximumSize = CGSize(width: 480, height: 480)
      picture = try? frames.copyCGImage(at: CMTime(seconds: 1, preferredTimescale: 600), actualTime: nil)
    } else {
      let options: [CFString: Any] = [
        kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: 480,
      ]
      picture = CGImageSourceCreateWithURL(url as CFURL, nil).flatMap { CGImageSourceCreateThumbnailAtIndex($0, 0, options as CFDictionary) }
    }
    return picture.flatMap { UIImage(cgImage: $0).jpegData(compressionQuality: 0.8) }
  }
}
