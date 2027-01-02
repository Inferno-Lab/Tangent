import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_typography.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/calendar.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/formatters.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/glass.dart';
import 'package:tangent/core/widgets/glass_controls.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/campus.dart';
import 'package:tangent/features/events/controllers/events_controller.dart';
import 'package:intl/intl.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/utils/clock.dart';

const _answers = [RsvpStatus.going, RsvpStatus.maybe, RsvpStatus.cant];

/// Event pigment by category.
SubjectColor _pigment(String category) => AppColors.subject(switch (category) {
  'academic' => 'science',
  'cultural' => 'hindi',
  'sports' => 'pe',
  _ => 'social',
});

void _openEvent(SchoolEvent e) => unawaited(Get.toNamed<void>('/events/${e.id}'));

class EventsView extends GetView<EventsController> {
  const EventsView({super.key});

  @override
  Widget build(BuildContext context) {
    return Obx(() {
      controller.pending.length;
      final featured = controller.featured;
      final rest = controller.upcoming.where((e) => e.id != featured?.id).toList();
      return PageFrame(
        leading: const BackGlass(),
        actions: [
          GlassIconButton(
            icon: PhosphorIconsRegular.calendarBlank,
            label: 'events.month'.tr,
            onTap: () => unawaited(showSheet<void>(_MonthSheet(controller: controller))),
          ),
        ],
        onRefresh: controller.load,
        children: [
          const Rise(child: PageTitle('events.title')),
          ViewStateView(
            skeleton: Skeleton([
              const SizedBox(height: 16),
              SkeletonBlock(height: controller.mayReply ? 206 : 146, padding: const EdgeInsets.fromLTRB(12, 20, 12, 12), [
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 8),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      SkeletonText(context.type.capB, .6),
                      const SizedBox(height: 10),
                      SkeletonText(context.type.h2, .7),
                      const SizedBox(height: 4),
                      SkeletonText(context.type.s, .94),
                      SkeletonText(context.type.s, .5),
                    ],
                  ),
                ),
                const Spacer(),
                if (controller.mayReply) const Padding(padding: EdgeInsets.all(2), child: SkeletonBox(height: 52, radius: 26)),
              ]),
              const SkeletonLabel(width: 72),
              SkeletonRows(
                5,
                indent: 80,
                (i) => SkeletonRow(
                  [context.type.t, context.type.cap],
                  i: i,
                  lead: SizedBox(
                    width: 52,
                    child: Column(
                      children: [
                        SkeletonText(AppText.h2(height: 1), 28, align: AlignmentDirectional.center),
                        SkeletonText(AppText.o(height: 1.3), 32, align: AlignmentDirectional.center),
                      ],
                    ),
                  ),
                ),
              ),
            ]),
            state: controller.state.value,
            onRetry: controller.load,
            errorKey: controller.errorMessage.value,
            emptyTitle: 'events.empty',
            emptyBody: 'events.empty_body',
            emptyArt: EmptyArt.events,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (featured != null) ...[
                  const SizedBox(height: 16),
                  Rise(
                    index: 1,
                    child: _Featured(event: featured, controller: controller),
                  ),
                ],
                if (rest.isNotEmpty) ...[
                  const Rise(index: 2, child: SectionLabel('events.coming_up')),
                  Rise(
                    index: 3,
                    child: EduCard(
                      child: Column(
                        children: [
                          for (var i = 0; i < rest.length; i++) ...[
                            if (i > 0) const Hr(indent: 80),
                            _Row(event: rest[i], answer: controller.mine(rest[i])),
                          ],
                        ],
                      ),
                    ),
                  ),
                ],
                if (featured == null) const EmptyState(art: EmptyArt.events, title: 'events.none_coming', body: 'events.none_coming_body'),
              ],
            ),
          ),
        ],
      );
    });
  }
}

class _Featured extends StatelessWidget {
  const _Featured({required this.event, required this.controller});

  final SchoolEvent event;
  final EventsController controller;

  @override
  Widget build(BuildContext context) {
    final pigment = _pigment(event.category);
    final answer = controller.mine(event);
    final reply = controller.canReply(event);
    return Container(
      height: reply ? 206 : 146,
      decoration: BoxDecoration(color: pigment.fill, borderRadius: BorderRadius.circular(24)),
      clipBehavior: Clip.antiAlias,
      child: Stack(
        children: [
          Positioned(
            right: -30,
            top: -30,
            child: Container(
              width: 150,
              height: 150,
              decoration: BoxDecoration(color: AppColors.white.withValues(alpha: 0.1), shape: BoxShape.circle),
            ),
          ),
          Positioned.fill(
            child: Pressable(
              onTap: () => _openEvent(event),
              scale: 1,
              child: Padding(
                padding: EdgeInsets.fromLTRB(20, 20, 20, reply ? 80 : 20),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Overline(
                      '${DateFormat('EEE d MMM').format(event.date)} · ${eventWhenWhere(event, lower: true)}',
                      color: pigment.on.withValues(alpha: .8),
                    ),
                    const SizedBox(height: 10),
                    Text(
                      event.title,
                      style: context.type.h2.copyWith(color: pigment.on),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                    const SizedBox(height: 4),
                    Text(
                      reply && answer == null ? '${event.description} ${'events.coming_q'.tr}'.trim() : event.description,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: context.type.s.copyWith(color: pigment.on.withValues(alpha: .85)),
                    ),
                  ],
                ),
              ),
            ),
          ),
          if (reply)
          Positioned(
            left: 14,
            right: 14,
            bottom: 14,
            child: GlassSegmented(
              labels: const ['events.going', 'events.maybe', 'events.cant_short'],
              index: answer == null ? -1 : _answers.indexOf(answer),
              height: 52,
              onPigment: true,
              semanticLabel: 'events.rsvp'.tr,
              onChanged: (i) => unawaited(controller.rsvp(event.id, _answers[i])),
            ),
          ),
        ],
      ),
    );
  }
}

class _DateBlock extends StatelessWidget {
  const _DateBlock({required this.date});

  final DateTime date;

  @override
  Widget build(BuildContext context) {
    final now = Clock.now();
    // Dates outside this month name the month so "2" is never ambiguous.
    final sub = date.month == now.month && date.year == now.year
        ? DateFormat('EEE').format(date)
        : DateFormat('MMM').format(date);
    return SizedBox(
      width: 52,
      child: Column(
        children: [
          Text('${date.day}', style: AppText.h2(color: context.app.ink, height: 1)),
          Text(sub.toUpperCase(), style: AppText.o(color: context.app.ink3, height: 1.3)),
        ],
      ),
    );
  }
}

class _Row extends StatelessWidget {
  const _Row({required this.event, required this.answer});

  final SchoolEvent event;
  final RsvpStatus? answer;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final stamp = switch (answer) {
      RsvpStatus.going => ('events.going'.tr, AppColors.ok),
      RsvpStatus.maybe => ('events.maybe'.tr, c.dark ? AppColors.blackboard.mariText : AppColors.late),
      RsvpStatus.cant => ('events.not_going'.tr, AppColors.off),
      null => null,
    };
    return Pressable(
      onTap: () => _openEvent(event),
      scale: .985,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        child: Row(
          children: [
            _DateBlock(date: event.date),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(event.title, style: context.type.t),
                  Text(eventWhenWhere(event, lower: true), style: context.type.cap),
                ],
              ),
            ),
            if (stamp != null) ...[const SizedBox(width: 8), Stamp(stamp.$1, color: stamp.$2)],
          ],
        ),
      ),
    );
  }
}

class _MonthSheet extends StatefulWidget {
  const _MonthSheet({required this.controller});

  final EventsController controller;

  @override
  State<_MonthSheet> createState() => _MonthSheetState();
}

class _MonthSheetState extends State<_MonthSheet> {
  var _month = DateTime(Clock.now().year, Clock.now().month);

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final events = widget.controller.items;
    final lead = SchoolConfig.dayOfWeek(_month);
    final count = DateUtils.getDaysInMonth(_month.year, _month.month);
    final rows = ((lead + count) / 7).ceil();
    final today = DateUtils.dateOnly(Clock.now());
    List<SchoolEvent> on(DateTime d) => events.where((e) => DateUtils.isSameDay(e.date, d)).toList();
    final listed = events.where((e) => e.date.year == _month.year && e.date.month == _month.month).toList()
      ..sort((a, b) => a.date.compareTo(b.date));
    return SheetBody(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const SizedBox(height: 16),
          Row(
            children: [
              Expanded(child: Text(DateFormat('MMMM y').format(_month), style: context.type.h2)),
              IconButton(
                tooltip: 'leave.prev_month'.tr,
                onPressed: () => setState(() => _month = DateTime(_month.year, _month.month - 1)),
                icon: Icon(PhosphorIconsRegular.caretLeft, color: c.ink),
              ),
              IconButton(
                tooltip: 'leave.next_month'.tr,
                onPressed: () => setState(() => _month = DateTime(_month.year, _month.month + 1)),
                icon: Icon(PhosphorIconsRegular.caretRight, color: c.ink),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Row(children: [for (final w in Formatters.weekdayLetters()) Expanded(child: Text(w, textAlign: TextAlign.center, style: AppText.o(color: c.ink3)))]),
          for (var r = 0; r < rows; r++)
            Row(
              children: [
                for (var col = 0; col < 7; col++)
                  Expanded(
                    child: Builder(
                      builder: (context) {
                        final day = r * 7 + col - lead + 1;
                        if (day < 1 || day > count) return const SizedBox(height: 40);
                        final d = DateTime(_month.year, _month.month, day);
                        final has = on(d);
                        return Pressable(
                          label:
                              '${DateFormat('d MMMM').format(d)}${has.isEmpty ? '' : ', ${has.map((e) => e.title).join(', ')}'}',
                          excludeSemantics: true,
                          onTap: has.isEmpty
                              ? null
                              : () {
                                  Get.back<void>();
                                  _openEvent(has.first);
                                },
                          child: SizedBox(
                            height: 44,
                            child: Column(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                Container(
                                  width: 32,
                                  height: 32,
                                  alignment: Alignment.center,
                                  decoration: BoxDecoration(
                                    shape: BoxShape.circle,
                                    color: has.isNotEmpty ? _pigment(has.first.category).fill : null,
                                    border: d == today ? Border.all(color: c.line2, width: 1.5) : null,
                                  ),
                                  child: Text(
                                    '$day',
                                    style: (has.isNotEmpty ? AppText.chip : AppText.s)(
                                      height: 1,
                                      tabular: true,
                                      color: has.isNotEmpty ? _pigment(has.first.category).on : c.ink2,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        );
                      },
                    ),
                  ),
              ],
            ),
          const SizedBox(height: 12),
          if (listed.isEmpty)
            Padding(
              padding: const EdgeInsets.only(bottom: 16),
              child: Text('events.none_month'.tr, style: context.type.cap),
            )
          else
            for (final e in listed)
              Pressable(
                onTap: () {
                  Get.back<void>();
                  _openEvent(e);
                },
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 8),
                  child: Row(
                    children: [
                      Dot(_pigment(e.category).fill, size: 10),
                      const SizedBox(width: 12),
                      Expanded(child: Text(e.title, style: context.type.t)),
                      Text(DateFormat('EEE d').format(e.date), style: context.type.cap),
                    ],
                  ),
                ),
              ),
          const SizedBox(height: 12),
        ],
      ),
    );
  }
}

class EventDetailView extends GetView<EventsController> {
  const EventDetailView({super.key});

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final inset = MediaQuery.paddingOf(context);
    // On tablets the reading column stays phone-like and centred, as on every page (PageFrame).
    final side = math.max<double>(20, (MediaQuery.sizeOf(context).width - 720) / 2);
    final gone = EdgeInsets.fromLTRB(side, inset.top + 70, side, 0);
    return Obx(() {
      controller.pending.length;
      controller.state.value;
      final event = controller.byId(Get.parameters['id']);
      final on = event == null ? null : _pigment(event.category).on;
      final answer = event == null ? null : controller.mine(event);
      final droplet = switch (answer) {
        RsvpStatus.going => AppColors.ok,
        RsvpStatus.maybe => AppColors.late,
        _ => c.ink,
      };
      return PageFrame(
        padContent: false,
        topPadding: 0,
        leading: BackGlass(color: on),
        onRefresh: event == null ? controller.load : null,
        actions: [
          if (event != null || controller.isLoading)
            GlassIconButton(
              icon: PhosphorIconsRegular.calendarPlus,
              label: 'notices.add_calendar'.tr,
              color: on,
              onTap: event == null ? null : () => unawaited(
                addToCalendar(
                  title: event.title,
                  first: event.date,
                  details: '${eventWhenWhere(event)}\n${event.description}',
                ),
              ),
            ),
        ],
        bottomBarHeight: 60,
        bottomBar: event != null && controller.canReply(event)
            ? GlassSegmented(
                labels: const ['events.going', 'events.maybe', 'events.cant'],
                index: answer == null ? -1 : _answers.indexOf(answer),
                height: 60,
                droplet: droplet,
                dropletText: answer == null || answer == RsvpStatus.cant ? c.chalk : AppColors.white,
                semanticLabel: 'events.are_you_going'.tr,
                onChanged: (i) => unawaited(controller.rsvp(event.id, _answers[i])),
              )
            : null,
        children: [
          ViewStateView(
            inset: gone,
            skeleton: Skeleton([
              SkeletonBlock(height: 256 + inset.top, radius: BorderRadius.zero, padding: const EdgeInsets.fromLTRB(24, 0, 24, 24), align: MainAxisAlignment.end, [
                Row(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    const SkeletonBox(width: 84, height: 54, radius: AppRadius.md),
                    const SizedBox(width: 12),
                    Expanded(child: SkeletonText(context.type.h1, .8)),
                  ],
                ),
              ]),
              Padding(
                padding: EdgeInsets.fromLTRB(side, 20, side, 0),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    SkeletonRows(
                      2,
                      indent: 46,
                      (i) => SkeletonRow([context.type.t, if (i == 0) context.type.cap], i: i + 1, lead: const SkeletonBox(width: 18, height: 18)),
                    ),
                    const SizedBox(height: 16),
                    for (final w in const [1.0, .94, .6]) SkeletonText(context.type.b, w),
                  ],
                ),
              ),
            ]),
            state: controller.state.value,
            onRetry: controller.load,
            errorKey: controller.errorMessage.value,
            emptyArt: EmptyArt.search,
            emptyTitle: 'events.gone',
            emptyBody: 'events.gone_body',
            child: event == null
                ? Padding(padding: gone, child: const EmptyState(art: EmptyArt.search, title: 'events.gone', body: 'events.gone_body'))
                : _Detail(event: event, controller: controller, side: side),
          ),
        ],
      );
    });
  }
}

/// An event on its own page: its name and day on its colour, what there is to know, and how many are going.
class _Detail extends StatelessWidget {
  const _Detail({required this.event, required this.controller, required this.side});

  final SchoolEvent event;
  final EventsController controller;
  final double side;

  @override
  Widget build(BuildContext context) {
    final inset = MediaQuery.paddingOf(context);
    final pigment = _pigment(event.category);
    final going = controller.going(event);
    // An event with no time of its own (a holiday) has no gates to open; reading one as a time crashed the page.
    final gates = eventGates(event);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
          BarsOver(ink: pigment.on, child: Container(
            height: 256 + inset.top,
            color: pigment.fill,
            padding: const EdgeInsets.fromLTRB(24, 0, 24, 24),
            child: Stack(
              clipBehavior: Clip.none,
              children: [
                Positioned(
                  right: -62,
                  top: inset.top - 4,
                  child: Container(
                    width: 200,
                    height: 200,
                    decoration: BoxDecoration(color: AppColors.white.withValues(alpha: 0.08), shape: BoxShape.circle),
                  ),
                ),
                Positioned(
                  right: 28,
                  top: inset.top + 66,
                  child: Container(
                    width: 70,
                    height: 70,
                    decoration: BoxDecoration(color: AppColors.subject('pe').fill.withValues(alpha: 0.5), shape: BoxShape.circle),
                  ),
                ),
                Align(
                  alignment: Alignment.bottomLeft,
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                        decoration: BoxDecoration(color: AppColors.white, borderRadius: BorderRadius.circular(12)),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(
                              '${event.date.day}',
                              style: AppText.h2(color: AppColors.light.ink, height: 1),
                            ),
                            Text(
                              DateFormat('MMM · EEE').format(event.date).toUpperCase(),
                              style: AppText.o(color: AppColors.light.ink, height: 1.3),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Text(event.title, style: context.type.h1.copyWith(color: pigment.on)),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          )),
          Padding(
            padding: EdgeInsets.fromLTRB(side, 20, side, 0),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Rise(
                  child: EduCard(
                    child: Column(
                      children: [
                        // An all-day event (a holiday) has no time and no gates; one with no place has no place row.
                        _Fact(
                          icon: PhosphorIconsRegular.clock,
                          title: eventTime(event),
                          sub: gates == null ? null : 'events.gates'.trp({'time': DateFormat('h:mm').format(gates)}),
                        ),
                        if (event.venue.trim().isNotEmpty) ...[
                          const Hr(indent: 46),
                          _Fact(icon: PhosphorIconsRegular.mapPin, title: event.venue),
                        ],
                        if (event.needsRsvp && event.rsvpBy != null) ...[
                          const Hr(indent: 46),
                          _Fact(
                            icon: PhosphorIconsRegular.calendarCheck,
                            title: controller.canReply(event)
                                ? 'events.replies_by'.trp({'date': DateFormat('EEE d MMM').format(event.rsvpBy!)})
                                : 'events.replies_closed'.tr,
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 16),
                Rise(index: 1, child: Text(event.description, style: context.type.b)),
                if (going > 0) ...[
                  const SizedBox(height: 16),
                  Rise(
                    index: 2,
                    child: Text(
                      going == 1 ? 'events.one_going'.tr : 'events.n_going'.trn(going),
                      style: AppText.capB(color: context.app.ink3),
                    ),
                  ),
                ],
              ],
            ),
          ),
      ],
    );
  }
}

class _Fact extends StatelessWidget {
  const _Fact({required this.icon, required this.title, this.sub});

  final IconData icon;
  final String title;
  final String? sub;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.only(top: 2),
          child: Icon(icon, size: 18, color: context.app.ink),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(title, style: context.type.t),
              if (sub != null) Text(sub!, style: context.type.cap),
            ],
          ),
        ),
      ],
    ),
  );
}
