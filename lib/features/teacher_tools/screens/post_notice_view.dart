import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:get/get.dart';
import 'package:image_picker/image_picker.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/utils/pick_photos.dart';
import 'package:tangent/core/utils/validators.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_typography.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/widgets/glass_controls.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/skeleton.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/features/teacher_tools/controllers/teacher_controller.dart';
import 'package:tangent/features/teacher_tools/widgets/teacher_action_bar.dart';

class PostNoticeView extends GetView<PostNoticeController> {
  const PostNoticeView({super.key});

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final me = Get.find<AuthService>().user.value?.name ?? '';
    return Obx(() {
      controller.preview.value;
      final cls = controller.own == null ? '' : classLabel(controller.own!);
      final title = controller.title.text.trim();
      final body = controller.body.text.trim();
      final picked = controller.categories.firstWhereOrNull((x) => x.key == controller.category.value);
      final tone = noticeTone(context, controller.category.value);
      return PageFrame(
        formKey: controller.form,
        leading: const BackGlass(close: true),
        actions: [Text('teacher.preview_live'.tr, style: AppText.capB(color: c.ink3))],
        topPadding: MediaQuery.paddingOf(context).top + 56,
        edgeBar: true,
        bottomBar: TeacherActionBar(
          text: Text(
            controller.reachLine,
          ),
          action: 'teacher.post',
          loading: controller.saving.value,
          onPressed: controller.saving.value ? null : () => unawaited(controller.submit()),
        ),
        children: [
          Builder(builder: (context) => Text('teacher.new_notice'.tr, style: context.type.h2)),
          const SizedBox(height: 12),
          Padding(
            padding: const EdgeInsets.only(left: 4, bottom: 8),
            child: Text('teacher.who'.tr, style: AppText.capB(color: c.ink2, height: 1.2)),
          ),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final a in controller.audiences)
                Chip2(
                  a == 'school' ? 'teacher.aud_school'.tr : cls.isEmpty ? 'teacher.aud_${a}_plain'.tr : 'teacher.aud_$a'.trp({'class': cls}),
                  on: controller.audience.value == a,
                  onTap: () => controller.audience.value = a,
                ),
            ],
          ),
          // A teacher of several classes picks which one hears of it.
          if (controller.audience.value != 'school' && controller.classes.length > 1) ...[
            const SizedBox(height: 12),
            Padding(
              padding: const EdgeInsets.only(left: 4, bottom: 8),
              child: Text('teacher.which_class'.tr, style: AppText.capB(color: c.ink2, height: 1.2)),
            ),
            ProblemSpot(const ['classId'], watch: controller.classId.value, child: Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final k in controller.classes)
                  Chip2(classLabel(k), on: controller.classId.value == k.id, onTap: () => unawaited(controller.pickClass(k.id))),
              ],
            )),
          ],
          // A school whose categories are all kept to other roles (Notices → Settings) has none to pick here.
          if (controller.asking.value || controller.categories.isNotEmpty) ...[
            const SizedBox(height: 12),
            Padding(
              padding: const EdgeInsets.only(left: 4, bottom: 8),
              child: Text('teacher.type'.tr, style: AppText.capB(color: c.ink2, height: 1.2)),
            ),
            if (controller.asking.value)
              const Skeleton([SkeletonChips([84, 96, 72, 104, 80])])
            else
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  for (final k in controller.categories)
                    Chip2(k.name, on: controller.category.value == k.key, onTap: () => controller.category.value = k.key),
                ],
              ),
          ],
          const SizedBox(height: 12),
          Field(controller: controller.title, name: 'title', hint: 'teacher.notice_title', help: 'field.notice_title', textInputAction: TextInputAction.next, maxLength: 120, validator: Validators.text(min: 3, max: 120)),
          const SizedBox(height: 10),
          Field(
            controller: controller.body,
            name: 'body',
            hint: 'teacher.notice_body',
            help: 'field.notice_body',
            maxLines: 5,
            minHeight: 66,
            keyboard: TextInputType.multiline,
            maxLength: 4000,
            validator: Validators.text(min: 3, max: 4000),
          ),
          const SizedBox(height: 12),
          // Photos go with the notice; families see them in it (where the school sends notices with photos).
          if (SchoolConfig.hasFeature('notices.attachments')) Wrap(
            spacing: 8,
            runSpacing: 8,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              for (final path in controller.photos)
                Chip2(fileName(path), icon: PhosphorIconsRegular.x, height: 32, onTap: () => controller.photos.remove(path)),
              if (controller.photos.length < 5) ...[
                Chip2('teacher.notice_photo', icon: PhosphorIconsRegular.camera, height: 32, onTap: () => unawaited(_pick(ImageSource.camera))),
                Chip2('teacher.notice_photos', icon: PhosphorIconsRegular.image, height: 32, onTap: () => unawaited(_pick(ImageSource.gallery))),
              ],
            ],
          ),
          if (controller.canPin) ...[
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('teacher.pin'.tr, style: context.type.ts),
                    Text('teacher.pin_hint'.tr, style: context.type.cap),
                  ],
                ),
              ),
              GlassSwitch(
                value: controller.pinned.value,
                label: 'teacher.pin'.tr,
                onChanged: (v) => controller.pinned.value = v,
              ),
            ],
          ),
          ],
          SectionLabel('teacher.preview'.tr, top: 18),
          const SizedBox(height: 4),
          Transform.rotate(
            angle: context.reduceMotion ? 0 : -.0175,
            child: Stack(
              clipBehavior: Clip.none,
              children: [
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.fromLTRB(16, 16, 16, 16),
                  decoration: BoxDecoration(
                    color: c.paper,
                    borderRadius: BorderRadius.circular(7),
                    border: Border.all(color: c.line),
                    boxShadow: [
                      BoxShadow(color: AppColors.light.ink.withValues(alpha: 0.45), blurRadius: 24, spreadRadius: -14, offset: const Offset(0, 10)),
                    ],
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      if (picked != null) ...[Stamp(picked.name, color: tone, size: 10), const SizedBox(height: 10)] else if (controller.asking.value) ...[const SkeletonBox.stamp(64), const SizedBox(height: 10)],
                      Text(
                        title.isEmpty ? 'teacher.notice_title'.tr : title,
                        style: context.type.t.copyWith(color: title.isEmpty ? c.ink3 : null),
                      ),
                      if (body.isNotEmpty) ...[
                        const SizedBox(height: 4),
                        Text(body, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.s),
                      ],
                      const SizedBox(height: 6),
                      Text('$me · ${'teacher.now'.tr}', style: context.type.cap),
                    ],
                  ),
                ),
                Positioned(
                  top: -7,
                  left: 0,
                  right: 0,
                  child: Center(
                    child: Container(
                      width: 16,
                      height: 16,
                      decoration: BoxDecoration(color: AppColors.subject('maths').fill, shape: BoxShape.circle),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ],
      );
    });
  }

  Future<void> _pick(ImageSource source) async {
    controller.photos.addAll(await pickPhotos(source, room: 5 - controller.photos.length));
  }
}
