import 'dart:async';

import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/utils/open_link.dart';
import 'package:tangent/core/utils/copy.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/routes/page_access.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_typography.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/calendar.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/widgets/app_icons.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/glass.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/academics.dart';
import 'package:tangent/data/models/campus.dart';
import 'package:tangent/features/notices/controllers/notices_controller.dart';
import 'package:intl/intl.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/utils/clock.dart';

/// Category tile: an icon on the category's soft colour, as the boards' row tiles.
({IconData icon, Color fill, Color on}) _category(BuildContext context, String category) {
  final c = context.app;
  SubjectColor sp(String colour) => c.spectrumFor(colour);
  return switch (category) {
    'sports' => (icon: PhosphorIconsRegular.soccerBall, fill: sp('lime').soft, on: sp('lime').ink),
    'fees' => (icon: AppIcons.fees, fill: c.lateSoft, on: c.lateText),
    'holiday' => (icon: PhosphorIconsRegular.sun, fill: sp('cyan').soft, on: sp('cyan').ink),
    'exams' => (icon: AppIcons.exams, fill: c.badSoft, on: c.badText),
    'academic' => (icon: AppIcons.homework, fill: c.mariSoft, on: c.mariText),
    'events' => (icon: AppIcons.events, fill: sp('teal').soft, on: sp('teal').ink),
    _ => (icon: AppIcons.notices, fill: c.paper2, on: c.ink2),
  };
}

String _when(DateTime d) {
  final today = DateUtils.dateOnly(Clock.now());
  final day = DateUtils.dateOnly(d);
  if (day == today) return 'common.today'.tr;
  if (day == today.subtract(const Duration(days: 1))) return 'common.yesterday'.tr;
  return DateFormat('EEE d MMM').format(d);
}

/// Same as [_when] but reads inside a sentence: "today", "yesterday".
String _whenInline(DateTime d) {
  final w = _when(d);
  final ago = DateUtils.dateOnly(Clock.now()).difference(DateUtils.dateOnly(d)).inDays;
  return ago == 0 || ago == 1 ? w.toLowerCase() : w;
}

void _openNotice(Notice n) => unawaited(Get.toNamed<void>('/notices/${n.id}'));

class NoticesView extends GetView<NoticesController> {
  const NoticesView({super.key});

  @override
  Widget build(BuildContext context) {
    final tab = ModalRoute.of(context)?.settings.name != AppRoutes.notices;
    return Obx(() {
      controller.filter.value;
      controller.read.length;
      final pinned = controller.pinned;
      final week = controller.thisWeek;
      final earlier = controller.earlier;
      return PageFrame(
        dockPage: tab,
        leading: tab ? null : const BackGlass(),
        actions: [
          GlassIconButton(
            icon: PhosphorIconsRegular.magnifyingGlass,
            label: 'notices.search'.tr,
            onTap: () => Get.toNamed<void>(AppRoutes.search, arguments: {'scope': 'notices'}),
          ),
          if (mayOpen(AppRoutes.teacherNotice))
            GlassIconButton(
              icon: PhosphorIconsRegular.plus,
              label: 'notices.post'.tr,
              onTap: () => Get.toNamed<void>(AppRoutes.teacherNotice),
            ),
        ],
        onRefresh: controller.load,
        children: [
          const Rise(child: PageTitle('notices.title')),
          ViewStateView(
            skeleton: Skeleton([
              const SizedBox(height: 12),
              _Filters(controller: controller),
              const SkeletonLabel(),
              SkeletonRows(
                7,
                indent: 66,
                (i) => SkeletonRow([context.type.t, context.type.cap], i: i, lead: const SkeletonBox(width: 40, height: 40, radius: AppRadius.md), align: CrossAxisAlignment.start),
              ),
            ]),
            state: controller.state.value,
            onRetry: controller.load,
            errorKey: controller.errorMessage.value,
            emptyTitle: 'notices.empty',
            emptyBody: 'notices.empty_body',
            emptyArt: EmptyArt.notices,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const SizedBox(height: 12),
                Rise(index: 1, child: _Filters(controller: controller)),
                if (pinned.isNotEmpty) ...[
                  const SizedBox(height: 20),
                  Rise(
                    index: 1,
                    child: IntrinsicHeight(
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          for (var i = 0; i < pinned.length; i++) ...[
                            if (i > 0) const SizedBox(width: 12),
                            Expanded(
                              child: _Slip(
                                notice: pinned[i],
                                tilt: i.isEven ? -1.5 : 1.2,
                                pin: i.isEven ? AppColors.bad : AppColors.subject('maths').fill,
                              ),
                            ),
                          ],
                          if (pinned.length == 1) const Expanded(child: SizedBox()),
                        ],
                      ),
                    ),
                  ),
                ],
                if (week.isNotEmpty) ...[
                  Rise(index: 2, child: SectionLabel('notices.this_week'.tr, top: 24)),
                  Rise(
                    index: 3,
                    child: _NoticeList(items: week, controller: controller),
                  ),
                ],
                if (earlier.isNotEmpty) ...[
                  Rise(index: 3, child: SectionLabel('notices.earlier'.tr, top: 24)),
                  Rise(
                    index: 4,
                    child: _NoticeList(items: earlier, controller: controller),
                  ),
                ],
                if (pinned.isEmpty && week.isEmpty && earlier.isEmpty)
                  const EmptyState(art: EmptyArt.notices, title: 'notices.none_here', body: 'notices.none_here_body'),
              ],
            ),
          ),
        ],
      );
    });
  }
}

class _Slip extends StatelessWidget {
  const _Slip({required this.notice, required this.tilt, required this.pin});

  final Notice notice;
  final double tilt;
  final Color pin;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final tilted = context.reduceMotion ? 0.0 : tilt;
    return Pressable(
      label: '${'notices.pinned'.tr}, ${notice.title}',
      onTap: () => _openNotice(notice),
      child: Transform.rotate(
        angle: tilted * 3.14159 / 180,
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
                  Stamp(noticeLabel(notice.category), color: noticeTone(context, notice.category), size: 10),
                  const SizedBox(height: 10),
                  Text(notice.title, style: context.type.t),
                  const SizedBox(height: 6),
                  Text(tidySeparators('${notice.number ?? ''} · ${_when(notice.date)} · ${notice.author}'), style: context.type.cap),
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
                  decoration: BoxDecoration(
                    color: pin,
                    shape: BoxShape.circle,
                    boxShadow: [BoxShadow(color: AppColors.amoled.chalk.withValues(alpha: 0.25), blurRadius: 6, offset: const Offset(0, 3))],
                  ),
                  foregroundDecoration: BoxDecoration(
                    shape: BoxShape.circle,
                    gradient: RadialGradient(
                      center: const Alignment(-.35, -.35),
                      radius: .9,
                      colors: [Colors.transparent, Colors.transparent, AppColors.amoled.chalk.withValues(alpha: 0.2)],
                      stops: const [0, .6, 1],
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _NoticeList extends StatelessWidget {
  const _NoticeList({required this.items, required this.controller});

  final List<Notice> items;
  final NoticesController controller;

  @override
  Widget build(BuildContext context) => EduCard(
    child: Column(
      children: [
        for (var i = 0; i < items.length; i++) ...[
          if (i > 0) const Hr(indent: 66),
          _Row(notice: items[i], unread: controller.unread(items[i])),
        ],
      ],
    ),
  );
}

class _Row extends StatelessWidget {
  const _Row({required this.notice, required this.unread});

  final Notice notice;
  final bool unread;

  @override
  Widget build(BuildContext context) {
    final cat = _category(context, notice.category);
    final holiday = notice.category == 'holiday';
    return Pressable(
      label: '${unread ? '${'notices.unread'.tr}, ' : ''}${notice.title}, ${notice.number != null ? '${notice.number}, ' : ''}${_when(notice.date)}, ${notice.author}',
      excludeSemantics: true,
      onTap: () => _openNotice(notice),
      scale: .985,
      child: Stack(
        children: [
          if (unread) Positioned(left: 5, top: 22, child: Dot(context.app.brand, size: 7)),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Container(
                  width: 40,
                  height: 40,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(color: cat.fill, borderRadius: BorderRadius.circular(AppRadius.md)),
                  child: Icon(cat.icon, size: 20, color: cat.on),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(notice.title, style: context.type.t),
                      Text(tidySeparators('${notice.number ?? ''} · ${_when(notice.date)} · ${notice.author}'), style: context.type.cap),
                    ],
                  ),
                ),
                if (holiday) ...[
                  const SizedBox(width: 8),
                  Pressable(
                    label: 'notices.add_calendar'.tr,
                    onTap: () =>
                        unawaited(addToCalendar(title: notice.title, first: notice.date, details: notice.body)),
                    child: Padding(
                      padding: const EdgeInsets.all(4),
                      child: Stamp('notices.plus_cal'.tr, color: AppColors.off, size: 10),
                    ),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// Filters sit under the title, like every other list screen; a floating bar at the bottom hid behind the dock.
class _Filters extends StatelessWidget {
  const _Filters({required this.controller});

  final NoticesController controller;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label: 'notices.filter'.tr,
      container: true,
      child: SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        clipBehavior: Clip.none,
        child: Row(
          children: [
            for (final key in noticeFilters.keys) ...[
              if (key != noticeFilters.keys.first) const SizedBox(width: 8),
              Semantics(
                selected: controller.filter.value == key,
                child: Chip2(
                  'notices.filter_$key',
                  on: controller.filter.value == key,
                  onTap: () => controller.filter.value = key,
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class NoticeDetailView extends GetView<NoticeDetailController> {
  const NoticeDetailView({super.key});

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    return Obx(() {
      controller.state.value;
      final notice = controller.notice;
      final sittings = controller.sittings;
      final holiday = notice?.category == 'holiday';
      final calendar = notice != null && (sittings.isNotEmpty || holiday);
      return PageFrame(
        leading: const BackGlass(),
        actions: [
          if (notice != null || controller.isLoading)
            GlassIconButton(
              icon: PhosphorIconsRegular.export,
              label: 'notices.share'.tr,
              onTap: notice == null ? null : () => unawaited(copyText('${notice.title}\n\n${notice.body}')),
            ),
        ],
        topPadding: MediaQuery.paddingOf(context).top + 60,
        onRefresh: controller.load,
        // A notice that asks families to say they have read it: one button until they do.
        bottomBar: notice != null && notice.needsAck && !notice.acked
            ? Glass(
                height: 64,
                radius: 999,
                padding: const EdgeInsets.only(left: 20, right: 8),
                child: Row(
                  children: [
                    Expanded(child: Text('notices.ack_asked'.tr, style: AppText.capB(color: c.ink3))),
                    Btn('notices.ack', icon: PhosphorIconsRegular.checkCircle, height: 48, loading: controller.acking.value, action: () => controller.acknowledge()),
                  ],
                ),
              )
            : !calendar
            ? null
            : Glass(
                height: 64,
                radius: 999,
                padding: const EdgeInsets.only(left: 20, right: 8),
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        sittings.isNotEmpty
                            ? 'notices.exam_days'.trn(sittings.length)
                            : 'notices.school_closed'.tr,
                        style: AppText.capB(color: c.ink3),
                      ),
                    ),
                    Btn(
                      'notices.add_calendar',
                      icon: PhosphorIconsRegular.calendarPlus,
                      height: 48,
                      onPressed: () => unawaited(
                        addToCalendar(
                          title: notice.title,
                          first: sittings.isNotEmpty ? sittings.first.$1 : notice.date,
                          last: sittings.isNotEmpty ? sittings.last.$1 : null,
                          details: notice.body,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
        children: [
          ViewStateView(
            skeleton: Skeleton([
              const Row(children: [SkeletonBox.stamp(84)]),
              const SizedBox(height: 12),
              SkeletonText(context.type.h1, .9),
              SkeletonText(context.type.h1, .5),
              const SizedBox(height: 12),
              SkeletonRow([AppText.capB()], i: 1, lead: const SkeletonBox.round(32), padding: EdgeInsets.zero),
              const SizedBox(height: 16),
              for (final w in const [1.0, .95, .98, .9, .55]) SkeletonText(context.type.b, w),
            ]),
            state: controller.state.value,
            onRetry: controller.load,
            errorKey: controller.errorMessage.value,
            emptyArt: EmptyArt.search,
            emptyTitle: 'notices.gone',
            emptyBody: 'notices.gone_body',
            child: notice == null
                ? const SizedBox.shrink()
                : Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Rise(
                        child: Wrap(
                          spacing: 8,
                          children: [
                            Stamp(noticeLabel(notice.category), color: noticeTone(context, notice.category)),
                            if (notice.pinned) Stamp('notices.pinned'.tr, color: c.mariText),
                          ],
                        ),
                      ),
                      const SizedBox(height: 12),
                      Rise(index: 1, child: Builder(builder: (context) => Text(notice.title, style: context.type.h1))),
                      const SizedBox(height: 12),
                      Rise(
                        index: 2,
                        child: Row(
                          children: [
                            Avatar(notice.author, size: 32, background: c.ink, foreground: c.chalk),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Text(
                                tidySeparators('${notice.author} · ${_whenInline(notice.date)} · ${notice.number ?? ''}'),
                                style: AppText.capB(color: c.ink2),
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 16),
                      Rise(index: 3, child: Text(notice.body, style: context.type.b)),
                      if (sittings.isNotEmpty) ...[
                        const SizedBox(height: 16),
                        Rise(
                          index: 4,
                          child: EduCard(
                            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
                            child: Column(
                              children: [
                                for (var i = 0; i < sittings.length; i++)
                                  _Sitting(
                                    day: sittings[i].$1,
                                    papers: sittings[i].$2,
                                    last: i == sittings.length - 1,
                                  ),
                              ],
                            ),
                          ),
                        ),
                      ],
                      // Photos show in the notice; a tap opens one full size. Other files are links.
                      for (final f in notice.files.where((f) => '${f['url'] ?? ''}'.isNotEmpty && '${f['mime']}'.startsWith('image/'))) ...[
                        const SizedBox(height: 12),
                        Rise(
                          index: 5,
                          child: Pressable(
                            label: '${f['name']}',
                            onTap: () => unawaited(openFile('${f['id']}')),
                            child: ClipRRect(
                              borderRadius: BorderRadius.circular(16),
                              child: CachedNetworkImage(
                                imageUrl: '${f['url']}',
                                fit: BoxFit.cover,
                                width: double.infinity,
                                fadeInDuration: AppMotion.t3,
                                placeholder: (_, _) => AspectRatio(aspectRatio: 4 / 3, child: ColoredBox(color: c.paper2)),
                                errorWidget: (_, _, _) => AspectRatio(
                                  aspectRatio: 4 / 3,
                                  child: ColoredBox(color: c.paper2, child: Center(child: Icon(PhosphorIconsRegular.imageBroken, color: c.ink3))),
                                ),
                              ),
                            ),
                          ),
                        ),
                      ],
                      for (final file in notice.attachments.where((name) => !notice.files.any((f) => f['name'] == name && '${f['url'] ?? ''}'.isNotEmpty && '${f['mime']}'.startsWith('image/')))) ...[
                        const SizedBox(height: 12),
                        Rise(
                          index: 5,
                          child: Pressable(
                            onTap: () => unawaited(openFile(notice.fileId(file))),
                            child: Row(
                              children: [
                                Icon(PhosphorIconsRegular.paperclip, size: 18, color: c.ink3),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: Text(file, style: AppText.capB(color: c.ink3)),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
          ),
        ],
      );
    });
  }
}

class _Sitting extends StatelessWidget {
  const _Sitting({required this.day, required this.papers, required this.last});

  final DateTime day;
  final List<ExamPaper> papers;
  final bool last;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 10),
          child: Row(
            children: [
              SizedBox(
                width: 46,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('${day.day}', style: AppText.h3(color: c.ink, height: 1)),
                    Text(
                      DateFormat('EEE').format(day).toUpperCase(),
                      style: AppText.o(color: c.ink3, height: 1.2),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 12),
              Cover(subject: papers.first.subject, label: '', width: 30, height: 38),
              const SizedBox(width: 12),
              Expanded(child: Text(papers.map((p) => subjectName(p.subject)).join(' · '), style: context.type.t)),
              Text(
                papers.length > 1 ? 'notices.sittings'.trn(papers.length) : papers.first.hours,
                style: context.type.mono.copyWith(color: c.ink3),
              ),
            ],
          ),
        ),
        if (!last) const DashedLine(dash: 4, gap: 3, thickness: 1),
      ],
    );
  }
}
