import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/features/profile/controllers/profile_controller.dart';

/// The small camera on a photo: choose a new one. [child]: the photo is the child's, on their card.
class PhotoButton extends StatelessWidget {
  const PhotoButton({required this.controller, this.child = false, super.key});

  final ProfileController controller;
  final bool child;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    return Pressable(
      onTap: () => unawaited(controller.editPhoto(child: child)),
      label: 'profile.new_photo'.tr,
      child: Container(
        width: 32,
        height: 32,
        alignment: Alignment.center,
        decoration: BoxDecoration(color: c.brand, shape: BoxShape.circle, border: Border.all(color: c.chalk, width: 3)),
        child: Obx(
          () => controller.sendingPhoto.value
              ? SizedBox.square(dimension: 12, child: CircularProgressIndicator(strokeWidth: 2, color: c.onBrand))
              : Icon(PhosphorIconsBold.camera, size: 14, color: c.onBrand),
        ),
      ),
    );
  }
}
