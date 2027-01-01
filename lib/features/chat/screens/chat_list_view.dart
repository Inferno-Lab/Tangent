import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_typography.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/view_state.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/glass.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/utils/open_link.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/campus.dart';
import 'package:tangent/data/models/student.dart';
import 'package:tangent/data/models/user.dart';
import 'package:tangent/features/chat/controllers/chat_controller.dart';
import 'package:intl/intl.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/utils/clock.dart';

/// Avatar pigment for a thread: the teacher's subject, ink for the office.
({Color fill, Color on}) _threadColor(BuildContext context, ChatThread t) {
  final sub = t.subtitle.toLowerCase();
  for (final id in AppColors.subjects.keys) {
    if (sub.contains(id) || sub.contains(subjectName(id).toLowerCase())) {
      final p = AppColors.subject(id);
      return (fill: p.fill, on: p.on);
    }
  }
  return (fill: context.app.ink, on: context.app.chalk);
}

String _stamp(DateTime t) {
  final today = DateUtils.dateOnly(Clock.now());
  final day = DateUtils.dateOnly(t);
  final ago = today.difference(day).inDays;
  if (ago == 0) return DateFormat('H:mm').format(t);
  if (ago == 1) return 'common.yesterday'.tr;
  if (ago < 7) return DateFormat('EEE').format(t);
  return DateFormat('d MMM').format(t);
}

class ChatListView extends GetView<ChatListController> {
  const ChatListView({super.key});

  @override
  Widget build(BuildContext context) {
    final tab = ModalRoute.of(context)?.settings.name != '/chat';
    return Obx(() {
      controller.query.value;
      controller.state.value;
      final threads = controller.visible;
      final suggested = controller.suggested;
      return PageFrame(
        dockPage: tab,
        leading: tab ? null : const BackGlass(),
        topPadding: tab ? MediaQuery.paddingOf(context).top + 14 : null,
        onRefresh: controller.load,
        children: [
          Row(
            children: [
              const Expanded(child: PageTitle('chat.title')),
              // In its place from the start; it opens once there is somebody to write to.
              if (controller.isLoading || suggested.isNotEmpty || controller.threads.isNotEmpty)
                GlassIconButton(
                  icon: PhosphorIconsRegular.pencilSimple,
                  label: 'chat.new'.tr,
                  onTap: controller.isLoading ? null : () => unawaited(showSheet<void>(_NewChatSheet(controller: controller))),
                ),
            ],
          ),
          const SizedBox(height: 16),
          ViewStateView(
            skeleton: Skeleton([
              const SkeletonBox(height: 48, radius: AppRadius.field),
              const SizedBox(height: 16),
              SkeletonRows(
                7,
                indent: 66,
                (i) => SkeletonRow([context.type.t, context.type.s, context.type.tiny], i: i, gap: 1, lead: const SkeletonBox.round(40)),
              ),
            ]),
            state: controller.state.value,
            onRetry: controller.load,
            errorKey: controller.errorMessage.value,
            emptyTitle: 'chat.empty',
            emptyBody: 'chat.empty_body',
            emptyArt: EmptyArt.chat,
            emptyActions: [EmptyAction('common.ask_office', icon: PhosphorIconsRegular.lifebuoy, onTap: () => Get.toNamed<void>(AppRoutes.help))],
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (controller.threads.isNotEmpty) Rise(child: _Search(controller: controller)),
                if (threads.isNotEmpty) ...[
                  const SizedBox(height: 16),
                  Rise(
                    index: 1,
                    child: EduCard(
                      child: Column(
                        children: [
                          for (var i = 0; i < threads.length; i++) ...[
                            if (i > 0) const Hr(indent: 66),
                            _ThreadRow(thread: threads[i], controller: controller),
                          ],
                        ],
                      ),
                    ),
                  ),
                ] else if (controller.query.value.isNotEmpty)
                  EmptyState(
                    title: 'chat.no_match',
                    body: 'chat.no_match_body'.trp({'q': controller.query.value}),
                  ),
                if (threads.isEmpty && controller.query.value.isEmpty && suggested.isNotEmpty)
                  const EmptyState(art: EmptyArt.chat, title: 'chat.no_chats', body: 'chat.no_chats_body'),
                if (suggested.isNotEmpty && controller.query.value.isEmpty) ...[
                  Rise(index: 2, child: SectionLabel('chat.start_with'.tr)),
                  Rise(
                    index: 3,
                    child: SingleChildScrollView(
                      scrollDirection: Axis.horizontal,
                      clipBehavior: Clip.none,
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          for (var i = 0; i < suggested.length; i++) ...[
                            if (i > 0) const SizedBox(width: 12),
                            _Suggested(teacher: suggested[i], controller: controller),
                          ],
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

class _Search extends StatefulWidget {
  const _Search({required this.controller});

  final ChatListController controller;

  @override
  State<_Search> createState() => _SearchState();
}

class _SearchState extends State<_Search> {
  late final _text = TextEditingController(text: widget.controller.query.value);

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Field(
    controller: _text,
    hint: 'chat.search',
    icon: PhosphorIconsRegular.magnifyingGlass,
    minHeight: 48,
    fill: context.app.paper2,
    borderless: true,
    textInputAction: TextInputAction.search,
    onChanged: (v) => setState(() => widget.controller.query.value = v),
    trailing: _text.text.isEmpty
        ? null
        : IconButton(
            tooltip: 'common.clear'.tr,
            onPressed: () {
              _text.clear();
              setState(() => widget.controller.query.value = '');
            },
            icon: Icon(PhosphorIconsRegular.x, size: 18, color: context.app.ink3),
          ),
  );
}

class _ThreadRow extends StatelessWidget {
  const _ThreadRow({required this.thread, required this.controller});

  final ChatThread thread;
  final ChatListController controller;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final last = controller.last(thread.id);
    final unread = controller.unreadBy[thread.id] ?? 0;
    final color = _threadColor(context, thread);
    final mine = last != null && last.senderId == controller.me;
    final preview = last == null
        ? 'chat.no_messages'.tr
        : (mine ? 'chat.you'.trp({'text': last.text}) : last.text);
    return Pressable(
      label: [
        thread.title,
        if (unread > 0) 'chat.n_unread'.trp({'n': '$unread'}),
        preview,
      ].join(', '),
      excludeSemantics: true,
      onTap: () => Get.toNamed<void>('/chat/${thread.id}'),
      scale: .985,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        child: Row(
          children: [
            Avatar(
              thread.title,
              photo: thread.avatarUrl,
              background: color.fill,
              foreground: color.on,
              ring: thread.online ? color.fill : null,
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          thread.title,
                          style: context.type.t,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                      if (last != null) Text(_stamp(last.sentAt), style: context.type.cap),
                    ],
                  ),
                  const SizedBox(height: 2),
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          preview,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: context.type.s.copyWith(color: unread > 0 ? c.ink : null),
                        ),
                      ),
                      if (unread > 0) ...[
                        const SizedBox(width: 8),
                        Container(
                          constraints: const BoxConstraints(minWidth: 22),
                          height: 22,
                          padding: const EdgeInsets.symmetric(horizontal: 6),
                          alignment: Alignment.center,
                          decoration: BoxDecoration(color: context.app.brand, borderRadius: BorderRadius.circular(10)),
                          child: Text('$unread', style: AppText.capB(color: context.app.onBrand, height: 1)),
                        ),
                      ],
                    ],
                  ),
                  Text(thread.subtitle, style: context.type.tiny),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _Suggested extends StatelessWidget {
  const _Suggested({required this.teacher, required this.controller});

  final Teacher teacher;
  final ChatListController controller;

  @override
  Widget build(BuildContext context) {
    final p = AppColors.subject(teacher.subject);
    return Pressable(
      label: 'chat.start_named'.trp({'name': teacher.name}),
      excludeSemantics: true,
      onTap: () => unawaited(controller.startWith(teacher)),
      child: SizedBox(
        width: 64,
        child: Column(
          children: [
            Avatar(teacher.name, photo: teacher.avatarUrl, size: 56, background: p.fill, foreground: p.on),
            const SizedBox(height: 6),
            Text(
              tidySeparators('${teacher.name.split(' ').first} · ${subjectName(teacher.subject)}'),
              textAlign: TextAlign.center,
              maxLines: 2,
              style: context.type.tiny,
            ),
          ],
        ),
      ),
    );
  }
}

class _NewChatSheet extends StatelessWidget {
  const _NewChatSheet({required this.controller});

  final ChatListController controller;

  @override
  Widget build(BuildContext context) {
    final threads = controller.threads;
    return SheetBody(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const SizedBox(height: 16),
          Text('chat.new'.tr, style: context.type.h2),
          const SizedBox(height: 8),
          for (final t in threads)
            _SheetRow(
              title: t.title,
              sub: t.subtitle,
              color: _threadColor(context, t),
              onTap: () {
                Get.back<void>();
                unawaited(Get.toNamed<void>('/chat/${t.id}'));
              },
            ),
          for (final t in controller.suggested)
            _SheetRow(
              title: t.name,
              sub: subjectName(t.subject),
              color: (fill: AppColors.subject(t.subject).fill, on: AppColors.subject(t.subject).on),
              onTap: () {
                Get.back<void>();
                unawaited(controller.startWith(t));
              },
            ),
          const SizedBox(height: 16),
        ],
      ),
    );
  }
}

class _SheetRow extends StatelessWidget {
  const _SheetRow({required this.title, required this.sub, required this.color, required this.onTap});

  final String title;
  final String sub;
  final ({Color fill, Color on}) color;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Pressable(
    onTap: onTap,
    child: Padding(
      padding: const EdgeInsets.symmetric(vertical: 10),
      child: Row(
        children: [
          Avatar(title, background: color.fill, foreground: color.on),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title, style: context.type.t),
                Text(sub, style: context.type.cap),
              ],
            ),
          ),
        ],
      ),
    ),
  );
}

/// One conversation: glass header, bubbles, quick replies and a glass composer.
class ChatThreadView extends GetView<ChatThreadController> {
  const ChatThreadView({super.key});

  static const _quick = ['chat.q_thanks', 'chat.q_late', 'chat.q_absent', 'chat.q_will_do'];

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final inset = MediaQuery.paddingOf(context);
    final keyboard = MediaQuery.viewInsetsOf(context).bottom;
    final bottom = keyboard > 0 ? keyboard + 12 : 28 + inset.bottom;
    final side = (MediaQuery.sizeOf(context).width - 720) / 2;
    final gutter = side > 16 ? side : 16.0;
    // The school's quick replies when it keeps some, else the app's own; families only see the office hours line.
    final quick = SchoolConfig.quickReplies.isNotEmpty ? SchoolConfig.quickReplies : [for (final k in _quick) k.tr];
    final hours = SchoolConfig.officeHours;
    final now = Clock.now();
    final hm = '${now.hour.toString().padLeft(2, '0')}:${now.minute.toString().padLeft(2, '0')}';
    final family = Get.find<AuthService>().user.value?.role != UserRole.teacher;
    // The server takes a message only from staff whose role may write to families.
    final writes = family || (Get.find<AuthService>().user.value?.can('messages.write') ?? false);
    final afterHours = family && hours != null && (hm.compareTo(hours.from) < 0 || hm.compareTo(hours.to) >= 0)
        ? 'chat.after_hours'.trp({'from': hours.from, 'to': hours.to})
        : null;
    return Obx(() {
      controller.state.value;
      final thread = controller.thread;
      final messages = controller.messages;
      final color = thread == null ? (fill: c.ink, on: c.chalk) : _threadColor(context, thread);
      final empty = controller.draft.value.trim().isEmpty;
      final myName = Get.find<AuthService>().user.value?.name.split(' ').first ?? '';
      // The box to write in stands where it will be from the start; a conversation that is gone or did not load has none.
      final open = controller.isLoading || controller.state.value == ViewState.success;
      final room = EdgeInsets.fromLTRB(gutter, inset.top + 120, gutter, bottom + 56 + 60);
      return Scaffold(
        backgroundColor: c.chalk,
        resizeToAvoidBottomInset: false,
        body: StatusCover(child: Stack(
          children: [
            Positioned.fill(
              child: ViewStateView(
                skeleton: Skeleton([Expanded(child: _MessagesToCome(room))]),
                state: controller.state.value,
                onRetry: controller.load,
                errorKey: controller.errorMessage.value,
                inset: EdgeInsets.fromLTRB(20, inset.top + 90, 20, 0),
                emptyArt: EmptyArt.search,
                emptyTitle: 'chat.gone',
                emptyBody: 'chat.gone_body',
                child: messages.isEmpty
                    ? Padding(
                        padding: EdgeInsets.fromLTRB(20, inset.top + 90, 20, 0),
                        child: EmptyState(
                          title: 'chat.say_hello',
                          body: 'chat.say_hello_body'.trp({'name': thread?.title ?? ''}),
                          art: EmptyArt.chat,
                        ),
                      )
                    : ListView.builder(
                        reverse: true,
                        physics: const BouncingScrollPhysics(parent: AlwaysScrollableScrollPhysics()),
                        padding: room,
                        itemCount: messages.length + (controller.typing.value ? 1 : 0),
                        itemBuilder: (context, row) {
                          final typing = controller.typing.value;
                          if (typing && row == 0) {
                            return const Align(alignment: Alignment.centerLeft, child: _Typing());
                          }
                          final index = messages.length - 1 - (typing ? row - 1 : row);
                          final m = messages[index];
                          final mine = m.senderId == controller.me;
                          final next = index + 1 < messages.length ? messages[index + 1] : null;
                          // A time line closes each run of messages from one side.
                          final endsRun =
                              next == null ||
                              next.senderId != m.senderId ||
                              next.sentAt.difference(m.sentAt).inMinutes > 10;
                          final firstRunOfSender = !messages.take(index).any((x) => x.senderId == m.senderId);
                          final who = mine ? myName : thread?.title ?? '';
                          return Padding(
                            padding: const EdgeInsets.only(top: 8),
                            child: Column(
                              crossAxisAlignment: mine ? CrossAxisAlignment.end : CrossAxisAlignment.start,
                              children: [
                                if (m.text.isNotEmpty) GestureDetector(onLongPress: () => unawaited(controller.onHold(m)), child: _Bubble(text: m.text, mine: mine)),
                                for (final f in m.files)
                                  Padding(
                                    padding: const EdgeInsets.only(top: 4),
                                    child: Pressable(
                                      onTap: () => unawaited(openFile(f)),
                                      label: 'chat.open_file'.tr,
                                      child: Chip2('chat.attachment'.tr, icon: PhosphorIconsRegular.paperclip, background: c.paper, foreground: c.ink),
                                    ),
                                  ),
                                if (endsRun)
                                  Padding(
                                    padding: const EdgeInsets.fromLTRB(6, 4, 6, 0),
                                    child: Text(
                                      firstRunOfSender
                                          ? '$who · ${DateFormat('H:mm').format(m.sentAt)}'
                                          : _stamp(m.sentAt),
                                      style: AppText.tiny(color: c.ink3, height: 1.2),
                                    ),
                                  ),
                              ],
                            ),
                          );
                        },
                      ),
              ),
            ),
            // Glass header: messages scroll beneath it.
            Positioned(
              left: gutter,
              right: gutter,
              top: inset.top + 8,
              child: Glass(
                height: 56,
                radius: 999,
                padding: const EdgeInsets.symmetric(horizontal: 6),
                child: Row(
                  children: [
                    Pressable(
                      label: 'common.back'.tr,
                      onTap: () => Get.back<void>(),
                      child: SizedBox(
                        width: 44,
                        height: 44,
                        child: Icon(PhosphorIconsRegular.caretLeft, color: c.ink),
                      ),
                    ),
                    const SizedBox(width: 4),
                    if (thread != null) ...[
                      Avatar(thread.title, photo: thread.avatarUrl, size: 32, background: color.fill, foreground: color.on),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(thread.title, style: context.type.ts, maxLines: 1, overflow: TextOverflow.ellipsis),
                            Text(
                              thread.online ? 'chat.online'.trp({'sub': thread.subtitle}) : thread.subtitle,
                              style: context.type.cap,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                            ),
                          ],
                        ),
                      ),
                    ] else if (controller.isLoading)
                      Expanded(
                        child: Skeleton([SkeletonRow([context.type.ts, context.type.cap], i: 1, lead: const SkeletonBox.round(32), padding: EdgeInsets.zero)]),
                      )
                    else
                      const Spacer(),
                    if (SchoolConfig.hasFeature('chat.calls') && SchoolConfig.schoolPhone.isNotEmpty) Pressable(
                      label: 'chat.call_office'.tr,
                      onTap: () => unawaited(openContact(Uri(scheme: 'tel', path: SchoolConfig.schoolPhone))),
                      child: SizedBox(
                        width: 44,
                        height: 44,
                        child: Icon(PhosphorIconsRegular.phone, size: 20, color: c.ink),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            if (open && !writes)
              Positioned(
                left: gutter,
                right: gutter,
                bottom: bottom,
                child: Text('chat.read_only'.tr, textAlign: TextAlign.center, style: context.type.cap.copyWith(color: c.ink2)),
              ),
            if (open && writes) ...[
              // A family writing outside the hours teachers answer is told when to expect an answer.
              if (afterHours != null)
                Positioned(
                  left: gutter,
                  right: gutter,
                  bottom: bottom + 56 + 12 + 36 + 8,
                  child: Text(afterHours, textAlign: TextAlign.center, style: context.type.cap.copyWith(color: c.ink2)),
                ),
              Positioned(
                left: 0,
                right: 0,
                bottom: bottom + 56 + 12,
                height: 36,
                child: ListView.separated(
                  scrollDirection: Axis.horizontal,
                  padding: EdgeInsets.symmetric(horizontal: gutter),
                  itemCount: quick.length,
                  separatorBuilder: (_, _) => const SizedBox(width: 8),
                  itemBuilder: (context, i) => Pressable(
                    onTap: () {
                      controller.text
                        ..text = quick[i]
                        ..selection = TextSelection.collapsed(offset: quick[i].length);
                    },
                    child: Container(
                      height: 36,
                      padding: const EdgeInsets.symmetric(horizontal: 16),
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        color: c.paper,
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(color: c.line2),
                      ),
                      child: Text(quick[i], style: AppText.chip(color: c.ink, height: 1)),
                    ),
                  ),
                ),
              ),
              Positioned(
                left: gutter,
                right: gutter,
                bottom: bottom,
                child: Glass(
                  height: 56,
                  radius: 999,
                  padding: const EdgeInsets.symmetric(horizontal: 6),
                  child: Row(
                    children: [
                      Pressable(
                        label: 'chat.attach'.tr,
                        onTap: () => unawaited(controller.attach()),
                        child: Container(
                          width: 44,
                          height: 44,
                          decoration: BoxDecoration(color: c.ink.withValues(alpha: .06), shape: BoxShape.circle),
                          child: Icon(PhosphorIconsRegular.plus, color: c.ink),
                        ),
                      ),
                      const SizedBox(width: 6),
                      Expanded(
                        child: TextField(
                          controller: controller.text,
                          minLines: 1,
                          maxLines: 3,
                          textCapitalization: TextCapitalization.sentences,
                          textInputAction: TextInputAction.send,
                          onSubmitted: (_) => unawaited(controller.send()),
                          style: AppText.b(color: c.ink, height: 1.3),
                          cursorColor: c.ink,
                          decoration: InputDecoration(
                            isCollapsed: true,
                            filled: false,
                            border: InputBorder.none,
                            enabledBorder: InputBorder.none,
                            focusedBorder: InputBorder.none,
                            contentPadding: const EdgeInsets.symmetric(horizontal: 6, vertical: 8),
                            hintText: thread == null ? null : 'chat.message_to'.trp({'name': thread.title}),
                            hintStyle: AppText.b(color: c.ink3, height: 1.3),
                          ),
                        ),
                      ),
                      const SizedBox(width: 6),
                      GlassPress(
                        label: 'chat.send'.tr,
                        onTap: empty ? null : () => unawaited(controller.send()),
                        child: AnimatedOpacity(
                          duration: AppMotion.t2,
                          opacity: empty ? .45 : 1,
                          child: Container(
                            width: 46,
                            height: 46,
                            decoration: BoxDecoration(
                              color: context.app.brand.withValues(alpha: 0.85),
                              shape: BoxShape.circle,
                              border: Border.all(color: AppColors.white, width: .6),
                              boxShadow: [
                                BoxShadow(
                                  color: AppColors.late.withValues(alpha: 0.6),
                                  blurRadius: 10,
                                  spreadRadius: -2,
                                  offset: const Offset(0, 4),
                                ),
                              ],
                            ),
                            child: Icon(PhosphorIconsBold.arrowUp, color: context.app.onBrand, size: 22),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ],
        )),
      );
    });
  }
}

/// The messages to come: bubbles from both sides, the latest at the bottom, each run closed by its time.
class _MessagesToCome extends StatelessWidget {
  const _MessagesToCome(this.padding);

  final EdgeInsets padding;

  // From the latest up: whose it is, how wide, its lines, and whether its time is under it.
  static const _bubbles = [
    (true, .44, 1, true),
    (false, .7, 2, true),
    (false, .46, 1, false),
    (true, .62, 2, true),
    (false, .58, 1, true),
    (true, .7, 2, true),
    (true, .4, 1, false),
    (false, .66, 2, true),
  ];

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, box) => ListView(
      reverse: true,
      physics: const NeverScrollableScrollPhysics(),
      padding: padding,
      children: [
        for (final (mine, share, lines, timed) in _bubbles)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Column(
              crossAxisAlignment: mine ? CrossAxisAlignment.end : CrossAxisAlignment.start,
              children: [
                SizedBox(
                  width: (box.maxWidth * share).clamp(0, 270),
                  child: SkeletonBlock(
                    radius: const BorderRadius.all(Radius.circular(AppRadius.field)),
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                    [for (var i = 0; i < lines; i++) SkeletonText(AppText.b(height: 1.4), i == lines - 1 ? .7 : 1)],
                  ),
                ),
                if (timed)
                  Padding(
                    padding: const EdgeInsets.fromLTRB(6, 4, 6, 0),
                    child: SizedBox(width: 72, child: SkeletonText(AppText.tiny(height: 1.2), 1)),
                  ),
              ],
            ),
          ),
      ],
    ),
  );
}

class _Bubble extends StatelessWidget {
  const _Bubble({required this.text, required this.mine});

  final String text;
  final bool mine;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    return ConstrainedBox(
      constraints: BoxConstraints(
        maxWidth: MediaQuery.sizeOf(context).width * .72 > 270 ? 270 : MediaQuery.sizeOf(context).width * .72,
      ),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
        decoration: BoxDecoration(
          color: mine ? c.ink : c.paper,
          border: mine ? null : Border.all(color: c.line),
          borderRadius: BorderRadius.only(
            topLeft: const Radius.circular(16),
            topRight: const Radius.circular(16),
            bottomLeft: Radius.circular(mine ? 20 : 6),
            bottomRight: Radius.circular(mine ? 6 : 20),
          ),
        ),
        child: Text(text, style: AppText.b(color: mine ? c.chalk : c.ink, height: 1.4)),
      ),
    );
  }
}

class _Typing extends StatefulWidget {
  const _Typing();

  @override
  State<_Typing> createState() => _TypingState();
}

class _TypingState extends State<_Typing> with SingleTickerProviderStateMixin {
  late final _c = AnimationController(vsync: this, duration: AppMotion.loopFast);

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    // Still under Reduce motion, as every loop: the three dots and the words "typing" still say it.
    if (context.reduceMotion) {
      _c
        ..stop()
        ..value = .5;
    } else if (!_c.isAnimating) {
      _c.repeat();
    }
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    return Semantics(
      label: 'chat.typing'.tr,
      child: Container(
        width: 70,
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
        decoration: BoxDecoration(
          color: c.paper,
          border: Border.all(color: c.line),
          borderRadius: const BorderRadius.only(
            topLeft: Radius.circular(16),
            topRight: Radius.circular(16),
            bottomRight: Radius.circular(16),
            bottomLeft: Radius.circular(7),
          ),
        ),
        child: AnimatedBuilder(
          animation: _c,
          builder: (context, _) => Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              for (var i = 0; i < 3; i++)
                Builder(
                  builder: (context) {
                    final t = ((_c.value - i * .15) % 1 + 1) % 1;
                    final bob = kEase.transform(t < .5 ? t * 2 : (1 - t) * 2);
                    return Transform.translate(
                      offset: Offset(0, -4 * bob),
                      child: Opacity(opacity: .5 + .5 * bob, child: Dot(c.ink3, size: 7)),
                    );
                  },
                ),
            ],
          ),
        ),
      ),
    );
  }
}
