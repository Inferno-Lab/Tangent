import 'package:image_picker/image_picker.dart';
import 'package:tangent/core/widgets/toast.dart';

/// Photos from the camera (one) or the phone's gallery (as many as there is still [room] for), as paths on the phone; none when
/// the person changes their mind, or the phone cannot open them (which is said).
Future<List<String>> pickPhotos(ImageSource source, {required int room}) async {
  final picker = ImagePicker();
  try {
    final files = [
      if (source == ImageSource.camera)
        ?await picker.pickImage(source: source, imageQuality: 80, maxWidth: 2000)
      else
        ...await picker.pickMultiImage(imageQuality: 80, maxWidth: 2000),
    ];
    return [for (final f in files.take(room)) f.path];
  } on Exception {
    ToastHelper.show('teacher.attach_failed', kind: ToastKind.error);
    return const [];
  }
}
