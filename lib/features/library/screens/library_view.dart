import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_typography.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/formatters.dart';
import 'package:tangent/core/widgets/app_icons.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/glass.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/campus.dart';
import 'package:tangent/features/library/controllers/library_controller.dart';
import 'package:intl/intl.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';

class LibraryView extends GetView<LibraryController> {
  const LibraryView({super.key});

  @override
  Widget build(BuildContext context) {
    return Obx(() {
      controller.query.value;
      final fair = controller.fair;
      final mine = controller.mine;
      final shelf = controller.shelf;
      return PageFrame(
        leading: const BackGlass(),
        actions: [
          if (fair != null)
            Chip2(
              'library.fair'.trp({
                'title': fair.title.replaceFirst(RegExp('^library ', caseSensitive: false), '').capitalizeFirst!,
                'date': DateFormat('EEE d MMM').format(fair.date),
              }),
              background: context.app.mariSoft,
              foreground: context.app.mariText,
              onTap: () => Get.toNamed<void>('/events/${fair.id}'),
            ),
        ],
        onRefresh: controller.load,
        bottomBarHeight: 56,
        bottomBar: controller.isLoading
            ? Glass(
                height: 56,
                radius: 999,
                padding: const EdgeInsets.symmetric(horizontal: 20),
                child: Row(
                  children: [
                    Icon(PhosphorIconsRegular.magnifyingGlass, color: context.app.ink, size: 22),
                    const SizedBox(width: 10),
                    Sweep(child: SkeletonText(AppText.b(), 132)),
                  ],
                ),
              )
            : controller.books.isEmpty
            ? null
            : _SearchBar(controller: controller, count: controller.books.length),
        children: [
          const Rise(child: PageTitle('library.title')),
          ViewStateView(
            skeleton: Skeleton([
              const SkeletonLabel(top: 18, width: 132),
              SkeletonRows(1, (i) => SkeletonRow([context.type.t, context.type.cap], lead: const SkeletonBox(width: 38, height: 56))),
              const SectionLabel('library.available_now', top: 22),
              _Shelf(count: 9, book: (_) => const _BookToCome()),
            ]),
            state: controller.state.value,
            onRetry: controller.load,
            errorKey: controller.errorMessage.value,
            emptyTitle: 'library.empty',
            emptyBody: 'library.empty_body',
            emptyArt: EmptyArt.library,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Rise(
                  index: 1,
                  child: SectionLabel(
                    controller.said('library.on_shelf', {'n': '${mine.length}', 'max': '${LibraryController.limit}'}),
                    top: 18,
                  ),
                ),
                Rise(
                  index: 1,
                  child: EduCard(
                    child: Column(
                      children: [
                        if (mine.isEmpty) const _NoneOut(),
                        for (var i = 0; i < mine.length; i++) ...[
                          if (i > 0) const Hr(indent: 64),
                          _MineRow(book: mine[i], controller: controller),
                        ],
                      ],
                    ),
                  ),
                ),
                if (controller.myHolds.isNotEmpty) ...[
                  Rise(index: 1, child: SectionLabel(controller.said('library.holds'), top: 22)),
                  Rise(
                    index: 1,
                    child: EduCard(
                      child: Column(
                        children: [
                          for (final (i, h) in controller.myHolds.indexed) ...[if (i > 0) const Hr(indent: 16), _HoldRow(hold: h, controller: controller)],
                        ],
                      ),
                    ),
                  ),
                ],
                const Rise(index: 2, child: SectionLabel('library.available_now', top: 22)),
                if (shelf.isEmpty)
                  const EmptyState(art: EmptyArt.search, title: 'library.no_match', body: 'library.no_match_body')
                else
                  Rise(
                    index: 3,
                    child: _Shelf(count: shelf.length, book: (i) => _Book(book: shelf[i], style: i % _styles.length, controller: controller)),
                  ),
                if (controller.myHistory.isNotEmpty) ...[
                  Rise(index: 4, child: SectionLabel(controller.said('library.history'), top: 22)),
                  Rise(
                    index: 4,
                    child: EduCard(
                      child: Column(
                        children: [
                          for (final (i, h) in controller.myHistory.indexed) ...[if (i > 0) const Hr(indent: 16), _PastRow(loan: h)],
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

/// The books beside each other: three to a row on a phone, five on a tablet.
class _Shelf extends StatelessWidget {
  const _Shelf({required this.count, required this.book});

  final int count;
  final Widget Function(int i) book;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, box) {
      final columns = box.maxWidth >= 600 ? 5 : 3;
      final w = (box.maxWidth - 12 * (columns - 1)) / columns;
      return Wrap(
        spacing: 12,
        runSpacing: 12,
        children: [for (var i = 0; i < count; i++) SizedBox(width: w, child: book(i))],
      );
    },
  );
}

/// A book to come, its title at the top of its cover and its author at the foot.
class _BookToCome extends StatelessWidget {
  const _BookToCome();

  @override
  Widget build(BuildContext context) => Padding(
    // The ribbon hangs below a book's cover.
    padding: const EdgeInsets.only(bottom: 16),
    child: SkeletonBlock(height: 168, radius: BorderRadius.circular(AppRadius.sm), padding: const EdgeInsets.fromLTRB(20, 12, 10, 24), [
      SkeletonText(AppText.chip(height: 1.05), .9),
      SkeletonText(AppText.chip(height: 1.05), .6),
      const Spacer(),
      SkeletonText(AppText.tiny(height: 1.2), .7),
    ]),
  );
}

/// A place in the queue, or a copy set aside at the desk, with a way to give it up.
class _HoldRow extends StatelessWidget {
  const _HoldRow({required this.hold, required this.controller});

  final LibraryHold hold;
  final LibraryController controller;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(hold.title, style: context.type.t),
                Text(hold.ready ? 'library.hold_ready'.tr : 'library.hold_waiting'.tr, style: context.type.cap.copyWith(color: hold.ready ? c.okText : null)),
              ],
            ),
          ),
          const SizedBox(width: 10),
          Btn(
            'library.cancel_hold',
            kind: BtnKind.quiet,
            small: true,
            height: 34,
            action: () async {
              final ok = await confirmSheet(
                title: 'library.cancel_hold_title'.trp({'title': hold.title}),
                body: 'library.cancel_hold_body',
                confirm: 'library.cancel_hold_yes',
                icon: PhosphorIconsRegular.bookmarkSimple,
              );
              if (ok) await controller.cancelHold(hold);
            },
          ),
        ],
      ),
    );
  }
}

/// A book borrowed before: when it came back, and any fine it carried.
class _PastRow extends StatelessWidget {
  const _PastRow({required this.loan});

  final LibraryPastLoan loan;

  @override
  Widget build(BuildContext context) {
    final back = 'library.returned_on'.trp({'date': DateFormat('d MMM y').format(loan.returnedOn)});
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(loan.title, style: context.type.t),
          Text(loan.fine > 0 ? '$back · ${'library.fine'.trp({'amount': Formatters.money(loan.fine)})}' : back, style: context.type.cap),
        ],
      ),
    );
  }
}

/// No book out: as tall as one, so the shelf under it stands in the same place either way.
class _NoneOut extends StatelessWidget {
  const _NoneOut();

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
    child: Row(
      children: [
        Container(
          width: 38,
          height: 56,
          decoration: BoxDecoration(color: context.app.paper2, borderRadius: BorderRadius.circular(AppRadius.xs)),
          child: Icon(AppIcons.library, size: 20, color: context.app.ink3),
        ),
        const SizedBox(width: 12),
        Expanded(child: Text('library.none_out'.tr, style: context.type.ts.copyWith(color: context.app.ink2))),
      ],
    ),
  );
}

class _MineRow extends StatelessWidget {
  const _MineRow({required this.book, required this.controller});

  final LibraryBook book;
  final LibraryController controller;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final due = book.dueDate;
    final days = due == null ? null : Formatters.daysUntil(due);
    final Widget trailing;
    final canRenew = SchoolConfig.hasFeature('library.reservations') && (book.renewalsLeft ?? 1) > 0;
    if (days != null && days < 0) {
      trailing = Stamp('library.overdue'.tr, color: c.badText);
    } else if (canRenew) {
      // Renewing matters most when the day is close: the button wins over the countdown (the date is in the line).
      trailing = Btn(
        'library.renew',
        kind: BtnKind.quiet,
        small: true,
        height: 34,
        action: () => controller.renew(book),
      );
    } else if (days != null && days <= 5) {
      trailing = Stamp(
        days == 0 ? 'library.today'.tr : 'library.days'.trn(days),
        color: c.dark ? AppColors.blackboard.mariText : AppColors.late,
      );
    } else {
      trailing = const SizedBox.shrink();
    }
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      child: Row(
        children: [
          SizedBox(width: 38, child: Book3D(height: 56, radius: 5, colour: AppColors.subject(book.category.toLowerCase()).fill, child: const SizedBox.expand())),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(book.title, style: context.type.t, maxLines: 1, overflow: TextOverflow.ellipsis),
                Text(
                  due == null
                      ? book.author
                      : [
                          'library.return_by'.trp({'author': book.author, 'date': DateFormat('EEE d MMM').format(due)}),
                          if (book.fine > 0) 'library.fine'.trp({'amount': Formatters.money(book.fine)}),
                        ].join(' · '),
                  style: context.type.cap,
                  maxLines: 2,
                ),
              ],
            ),
          ),
          const SizedBox(width: 10),
          trailing,
        ],
      ),
    );
  }
}

/// Cover styles in shelf order, each with its own printed shape.
const _styles = ['computer', 'art', 'night', 'english', 'pe', 'hindi'];

class _Book extends StatelessWidget {
  const _Book({required this.book, required this.style, required this.controller});

  final LibraryBook book;
  final int style;
  final LibraryController controller;

  @override
  Widget build(BuildContext context) {
    final id = _styles[style];
    final night = id == 'night';
    final pigment = night ? AppColors.spectrum('indigo') : AppColors.subject(id);
    final away = !book.available;
    final hold = controller.holdOn(book);
    final tappable = controller.canReserve && hold == null;
    final shapes = switch (id) {
      'computer' => [_shape(right: -24, top: 40, w: 80, h: 80, color: AppColors.white.withValues(alpha: 0.14))],
      'art' => [_shape(left: -10, top: 70, w: 120, h: 40, color: AppColors.white.withValues(alpha: 0.4), radius: 999)],
      'night' => [
        _shape(left: 30, top: 76, w: 6, h: 6, color: context.app.brand),
        _shape(left: 70, top: 96, w: 4, h: 4, color: AppColors.white),
        _shape(left: 52, top: 58, w: 5, h: 5, color: AppColors.white),
      ],
      'english' => [_shape(left: -30, bottom: -30, w: 90, h: 90, color: AppColors.white.withValues(alpha: 0.12))],
      'pe' => [
        Positioned(
          right: 10,
          top: 62,
          child: Container(
            width: 50,
            height: 20,
            decoration: BoxDecoration(
              color: AppColors.light.ink.withValues(alpha: 0.25),
              borderRadius: const BorderRadius.only(
                topLeft: Radius.elliptical(25, 10),
                topRight: Radius.elliptical(25, 10),
                bottomRight: Radius.elliptical(5, 2),
                bottomLeft: Radius.elliptical(25, 10),
              ),
            ),
          ),
        ),
      ],
      _ => const <Widget>[],
    };
    final cover = Book3D(
      height: 184,
      colour: pigment.fill,
      child: ClipRect(
        child: Stack(
          children: [
            ...shapes,
            Padding(
              padding: const EdgeInsets.fromLTRB(10, 12, 8, 10),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  // A narrow cover breaks a long word mid-way ("Environmen-tal"): the title shrinks until its longest word fits.
                  LayoutBuilder(
                    builder: (context, box) {
                      final style = AppText.chip(color: pigment.on, height: 1.05);
                      final longest = book.title.split(RegExp(r'\s+')).fold(0.0, (w, word) {
                        final p = TextPainter(text: TextSpan(text: word, style: style), textDirection: Directionality.of(context), textScaler: MediaQuery.textScalerOf(context))..layout();
                        final width = p.width;
                        p.dispose();
                        return width > w ? width : w;
                      });
                      final scale = longest > box.maxWidth ? (box.maxWidth / longest).clamp(.58, 1.0) : 1.0;
                      return Text(
                        book.title,
                        maxLines: 5,
                        overflow: TextOverflow.ellipsis,
                        style: style.copyWith(fontSize: (style.fontSize ?? 14) * scale),
                      );
                    },
                  ),
                  SizedBox(
                    width: double.infinity,
                    child: Text(
                      hold != null
                          ? (hold.ready ? 'library.hold_ready_short'.tr : 'library.hold_waiting_short'.tr)
                          : away && book.dueDate != null
                          ? 'library.back_on'.trp({'date': DateFormat('d MMM').format(book.dueDate!)})
                          : book.author,
                      maxLines: 2,
                      style: AppText.tiny(color: pigment.on.withValues(alpha: .85), height: 1.2),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
    return Pressable(
      label: [
        book.title,
        book.author,
        if (away) 'library.borrowed_by_someone'.tr,
        if (tappable) (away ? 'library.tap_queue'.tr : 'library.tap_reserve'.tr),
      ].join(', '),
      excludeSemantics: true,
      onTap: tappable ? () => unawaited(_confirm(context, away)) : null,
      child: Opacity(opacity: away && hold == null ? .45 : 1, child: cover),
    );
  }

  Future<void> _confirm(BuildContext context, bool away) async {
    final ok = await confirmSheet(
      title: (away ? 'library.queue_title' : 'library.reserve_title').trp({'title': book.title}),
      body: (away ? 'library.queue_body' : 'library.reserve_body').trp({'author': book.author}),
      confirm: 'library.reserve',
      danger: false,
      icon: PhosphorIconsRegular.bookmarkSimple,
    );
    if (ok) await controller.reserve(book);
  }

  static Widget _shape({
    required double w,
    required double h,
    required Color color,
    double? left,
    double? right,
    double? top,
    double? bottom,
    double? radius,
  }) => Positioned(
    left: left,
    right: right,
    top: top,
    bottom: bottom,
    child: Container(
      width: w,
      height: h,
      decoration: BoxDecoration(
        color: color,
        borderRadius: radius == null ? null : BorderRadius.circular(radius),
        shape: radius == null ? BoxShape.circle : BoxShape.rectangle,
      ),
    ),
  );
}

class _SearchBar extends StatefulWidget {
  const _SearchBar({required this.controller, required this.count});

  final LibraryController controller;
  final int count;

  @override
  State<_SearchBar> createState() => _SearchBarState();
}

class _SearchBarState extends State<_SearchBar> {
  late final _text = TextEditingController(text: widget.controller.query.value);

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    return Glass(
      height: 56,
      radius: 999,
      padding: const EdgeInsets.only(left: 20, right: 6),
      child: Row(
        children: [
          Icon(PhosphorIconsRegular.magnifyingGlass, color: c.ink, size: 22),
          const SizedBox(width: 10),
          Expanded(
            child: TextField(
              controller: _text,
              onChanged: (v) => setState(() => widget.controller.query.value = v),
              textInputAction: TextInputAction.search,
              style: AppText.b(color: c.ink),
              cursorColor: c.ink,
              decoration: InputDecoration(
                isCollapsed: true,
                filled: false,
                border: InputBorder.none,
                enabledBorder: InputBorder.none,
                focusedBorder: InputBorder.none,
                hintText: 'library.search'.trp({'n': Formatters.count(widget.count)}),
                hintStyle: AppText.b(color: c.ink3),
              ),
            ),
          ),
          if (_text.text.isNotEmpty)
            IconButton(
              tooltip: 'common.clear'.tr,
              onPressed: () {
                _text.clear();
                widget.controller.query.value = '';
                setState(() {});
              },
              icon: Icon(PhosphorIconsRegular.x, color: c.ink, size: 20),
            )

        ],
      ),
    );
  }
}
