import 'package:flutter/services.dart';

/// A small JPEG of a photo or a video on the phone (at most 480 pixels), made by the phone itself; null when it cannot make one.
abstract final class MediaPicture {
  static const _channel = MethodChannel('tangent/media');

  static Future<Uint8List?> of(String path) async {
    try {
      return await _channel.invokeMethod<Uint8List>('picture', {'path': path});
    } on PlatformException {
      return null;
    } on MissingPluginException {
      return null;
    }
  }
}
