import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:get/get.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/features/auth/controllers/pin_controller.dart';
import 'package:tangent/features/teacher_tools/widgets/teacher_action_bar.dart';

/// Choosing the app PIN: six digits on the number pad, typed twice. After the first sign-in it cannot be skipped.
class SetPinView extends GetView<PinController> {
  const SetPinView({super.key});

  @override
  Widget build(BuildContext context) {
    return Obx(() {
      final step = controller.step.value;
      // After signing in it is the only screen: back sends the app to the background, as on any first screen.
      return PageFrame(
        leading: controller.afterSignIn ? null : const BackGlass(close: true),
        topPadding: MediaQuery.paddingOf(context).top + 56,
        edgeBar: true,
        bottomBar: TeacherActionBar(
          text: Text('pin.private'.tr),
          action: step == 'again' ? 'pin.save' : 'pin.next',
          loading: controller.saving.value,
          onPressed: controller.saving.value ? null : () => unawaited(controller.next()),
        ),
        children: [
          Text('pin.title_$step'.tr, style: context.type.h2),
          const SizedBox(height: 8),
          if (step == 'new') Text('pin.body_new'.tr, style: context.type.b),
          const SizedBox(height: 20),
          Field(
            key: ValueKey(step),
            name: 'pin',
            controller: controller.field,
            hint: 'pin.hint',
            keyboard: TextInputType.number,
            obscure: true,
            maxLength: 6,
            inputFormatters: [FilteringTextInputFormatter.digitsOnly],
            onSubmitted: (_) => unawaited(controller.next()),
          ),
        ],
      );
    });
  }
}
