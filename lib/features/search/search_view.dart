import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/services/storage_service.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_typography.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/formatters.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/glass.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/academics.dart';
import 'package:tangent/data/models/campus.dart';
import 'package:tangent/data/models/student.dart';
import 'package:tangent/data/repositories/academic_repository.dart';
import 'package:tangent/data/repositories/campus_repository.dart';
import 'package:tangent/data/repositories/directory_repository.dart';
import 'package:tangent/features/chat/controllers/chat_controller.dart';
import 'package:intl/intl.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';

const searchScopes = ['all', 'homework', 'notices', 'people', 'events'];

class AppSearchController extends GetxController {
  final query = ''.obs;
  final scope = 'all'.obs;
  final ready = false.obs;
  final recent = <String>[].obs;

  final List<Homework> _homework = [];
  List<Notice> _notices = [];
  List<Teacher> _people = [];
  List<SchoolEvent> _events = [];
  final List<Installment> _fees = [];
  final Map<String, SchoolClass> _classes = {};
  String? studentId;

  @override
  void onInit() {
    super.onInit();
    final args = Get.arguments;
    if (args is Map && searchScopes.contains(args['scope'])) scope.value = args['scope'] as String;
    recent.assignAll(
      Get.find<StorageService>().read<List<dynamic>>(StorageKeys.recentSearches)?.cast<String>() ?? const [],
    );
    unawaited(_load());
  }

  Future<void> _load() async {
    final auth = Get.find<AuthService>();
    final directory = Get.find<DirectoryRepository>();
    studentId = auth.activeStudentId.value;
    final user = auth.user.value;
    // Whatever fails to load is simply not searchable; the rest still works.
    Future<T?> soft<T>(Future<T> Function() f) async {
      try {
        return await f();
      } on Exception {
        return null;
      }
    }

    final classIds = <String>[];
    if (studentId != null) {
      final s = await soft(() => directory.student(studentId!));
      if (s != null) classIds.add(s.classId);
    } else if (user?.teacherId != null) {
      classIds.addAll((await soft(() => directory.classesForTeacher(user!.teacherId!)) ?? []).map((c) => c.id));
    }
    for (final id in classIds) {
      _homework.addAll(await soft(() => Get.find<HomeworkRepository>().forClass(id)) ?? []);
      final cls = await soft(() => directory.schoolClass(id));
      if (cls != null) _classes[id] = cls;
    }
    _notices = await soft(() => Get.find<NoticeRepository>().all()) ?? [];
    _people = await soft(directory.teachers) ?? [];
    _events = await soft(() => Get.find<EventRepository>().all()) ?? [];
    // A child's fees, where the school bills through Tangent (staff have none of their own here).
    if (studentId != null && SchoolConfig.has('fees')) _fees.addAll((await soft(() => Get.find<FeeRepository>().forStudent(studentId!)))?.installments ?? []);
    ready.value = true;
  }

  bool _has(String text) => text.toLowerCase().contains(query.value.trim().toLowerCase());

  List<Homework> get homework => query.value.trim().isEmpty
      ? []
      : (_homework.where((h) => _has(h.title) || _has(h.description) || _has(subjectName(h.subject))).toList()
          ..sort((a, b) => b.dueOn.compareTo(a.dueOn)));

  List<Notice> get notices =>
      query.value.trim().isEmpty ? [] : _notices.where((n) => _has(n.title) || _has(n.body)).toList();

  List<Teacher> get people =>
      query.value.trim().isEmpty ? [] : _people.where((t) => _has(t.name) || _has(subjectName(t.subject))).toList();

  List<SchoolEvent> get events => query.value.trim().isEmpty
      ? []
      : _events.where((e) => _has(e.title) || _has(e.description) || _has(e.venue)).toList();

  List<Installment> get fees => query.value.trim().isEmpty ? [] : _fees.where((f) => _has(f.title)).toList();

  String? classLabel(String classId) {
    final c = _classes[classId];
    return c?.label;
  }

  void remember() {
    final q = query.value.trim();
    if (q.length < 2) return;
    recent
      ..remove(q)
      ..insert(0, q);
    if (recent.length > 6) recent.removeRange(6, recent.length);
    unawaited(Get.find<StorageService>().write(StorageKeys.recentSearches, recent.toList()));
  }
}

/// Search, opened from Home's header: the field on the school's deep colour (as Home's header), the results on the sheet.
class SearchView extends StatefulWidget {
  const SearchView({super.key});

  @override
  State<SearchView> createState() => _SearchViewState();
}

class _SearchViewState extends State<SearchView> {
  final _text = TextEditingController();
  final _focus = FocusNode();
  AppSearchController get c => Get.find<AppSearchController>();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _focus.requestFocus());
  }

  @override
  void dispose() {
    _text.dispose();
    _focus.dispose();
    super.dispose();
  }

  void _set(String v) {
    _text
      ..text = v
      ..selection = TextSelection.collapsed(offset: v.length);
    c.query.value = v;
    setState(() {});
  }

  void _go(String route, {Object? arguments}) {
    c.remember();
    unawaited(Get.toNamed<void>(route, arguments: arguments));
  }

  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final inset = MediaQuery.paddingOf(context);
    final side = (MediaQuery.sizeOf(context).width - 720) / 2;
    final gutter = side > 16 ? side : 16.0;
    return Scaffold(
      backgroundColor: app.chalk,
      body: Stack(
        children: [
          Positioned.fill(
            top: inset.top + 84,
            child: ClipRRect(
              borderRadius: const BorderRadius.vertical(top: Radius.circular(AppRadius.sheet)),
              child: ColoredBox(color: app.chalk, child: Obx(() {
              c.query.value;
              c.scope.value;
              c.ready.value;
              c.recent.length;
              final q = c.query.value.trim();
              final s = c.scope.value;
              final hw = s == 'all' || s == 'homework' ? c.homework : <Homework>[];
              final nt = s == 'all' || s == 'notices' ? c.notices : <Notice>[];
              final pp = s == 'all' || s == 'people' ? c.people : <Teacher>[];
              final ev = s == 'all' || s == 'events' ? c.events : <SchoolEvent>[];
              final total = c.homework.length + c.notices.length + c.people.length + c.events.length;
              return ListView(
                keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
                padding: EdgeInsets.fromLTRB(gutter + 4, 16, gutter + 4, inset.bottom + 32),
                children: [
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    clipBehavior: Clip.none,
                    child: Row(
                      children: [
                        for (final key in searchScopes) ...[
                          Semantics(
                            selected: s == key,
                            child: Chip2(
                              key == 'all' && q.isNotEmpty
                                  ? 'search.all_n'.trp({'n': '$total'})
                                  : 'search.scope_$key'.tr,
                              on: s == key,
                              onTap: () => c.scope.value = key,
                            ),
                          ),
                          const SizedBox(width: 8),
                        ],
                      ],
                    ),
                  ),
                  if (q.isEmpty) ...[
                    if (c.recent.isNotEmpty) ...[
                      SectionLabel('search.recent'.tr),
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: [
                          for (final r in c.recent)
                            Chip2(r, icon: PhosphorIconsRegular.clockCounterClockwise, onTap: () => _set(r)),
                        ],
                      ),
                    ] else
                      const EmptyState(art: EmptyArt.search, title: 'search.start', body: 'search.start_body'),
                  ] else if (!c.ready.value)
                    const Padding(padding: EdgeInsets.only(top: 24), child: SkeletonList())
                  else if (hw.isEmpty && nt.isEmpty && pp.isEmpty && ev.isEmpty)
                    EmptyState(art: EmptyArt.search, title: 'search.nothing', body: 'search.nothing_body'.trp({'q': q}))
                  else ...[
                    if (hw.isNotEmpty)
                      ..._section('search.scope_homework', [
                        for (final h in hw)
                          _Result(
                            leading: Cover(subject: h.subject),
                            title: markMatch(context, h.title, q),
                            sub: _homeworkLine(h),
                            onTap: () => _go(AppRoutes.homeworkDetail.replaceFirst(':id', h.id)),
                          ),
                      ]),
                    if (nt.isNotEmpty)
                      ..._section('search.scope_notices', [
                        for (final n in nt)
                          _Result(
                            leading: _IconTile(
                              icon: PhosphorIconsRegular.megaphone,
                              fill: app.mariSoft,
                              on: app.mariText,
                            ),
                            title: markMatch(context, n.title, q),
                            subSpan: _snippet(context, n.body, q),
                            onTap: () => _go('/notices/${n.id}'),
                          ),
                      ]),
                    if (pp.isNotEmpty)
                      ..._section('search.scope_people', [
                        for (final t in pp)
                          _Result(
                            leading: Avatar(
                              t.name,
                              background: AppColors.subject(t.subject).fill,
                              foreground: AppColors.subject(t.subject).on,
                            ),
                            title: markMatch(context, t.name, q),
                            sub: [
                              subjectName(t.subject),
                              ...t.classIds.map(c.classLabel).whereType<String>(),
                            ].join(' · '),
                            trailing: Icon(PhosphorIconsRegular.chatCircle, size: 18, color: app.ink3),
                            onTap: () {
                              c.remember();
                              if (Get.isRegistered<ChatListController>()) {
                                unawaited(Get.find<ChatListController>().startWith(t));
                              }
                            },
                          ),
                      ]),
                    if (ev.isNotEmpty)
                      ..._section('search.scope_events', [
                        for (final e in ev)
                          _Result(
                            leading: _IconTile(
                              icon: PhosphorIconsRegular.calendarBlank,
                              fill: AppColors.subject('science').fill,
                              on: AppColors.white,
                            ),
                            title: markMatch(context, e.title, q),
                            sub: tidySeparators('${DateFormat('EEE d MMM').format(e.date)} · ${e.venue}'),
                            onTap: () => _go('/events/${e.id}'),
                          ),
                      ]),
                  ],
                ],
              );
            })),
            ),
          ),
          Positioned(
            left: gutter,
            right: gutter,
            top: inset.top + 12,
            child: TweenAnimationBuilder<double>(
              tween: Tween(begin: context.reduceMotion ? 1 : 0, end: 1),
              duration: AppMotion.t4,
              curve: const Cubic(.3, 1.45, .45, 1),
              builder: (context, t, child) => Opacity(
                opacity: t.clamp(0, 1),
                child: Transform.translate(
                  offset: Offset(0, -30 * (1 - t)),
                  child: Transform.scale(scale: .94 + .06 * t, child: child),
                ),
              ),
              child: Glass(
                height: 56,
                radius: 999,
                padding: const EdgeInsets.only(left: 20, right: 8),
                child: Row(
                  children: [
                    Icon(PhosphorIconsRegular.magnifyingGlass, color: app.ink, size: 22),
                    const SizedBox(width: 10),
                    Expanded(
                      child: TextField(
                        controller: _text,
                        focusNode: _focus,
                        textInputAction: TextInputAction.search,
                        onChanged: (v) => setState(() => c.query.value = v),
                        onSubmitted: (_) => c.remember(),
                        style: AppText.t(color: app.ink),
                        cursorColor: app.ink,
                        decoration: InputDecoration(
                          isCollapsed: true,
                          filled: false,
                          border: InputBorder.none,
                          enabledBorder: InputBorder.none,
                          focusedBorder: InputBorder.none,
                          hintText: 'search.hint'.tr,
                          hintStyle: AppText.t(color: app.ink3),
                        ),
                      ),
                    ),
                    Semantics(
                      button: true,
                      label: _text.text.isEmpty ? 'common.close'.tr : 'common.clear'.tr,
                      child: Pressable(
                        onTap: _text.text.isEmpty ? () => Get.back<void>() : () => _set(''),
                        child: Container(
                          width: 40,
                          height: 40,
                          decoration: BoxDecoration(color: app.ink.withValues(alpha: .08), shape: BoxShape.circle),
                          child: Icon(PhosphorIconsRegular.x, size: 18, color: app.ink),
                        ),),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  String _homeworkLine(Homework h) {
    final sub = c.studentId == null ? null : h.forStudent(c.studentId!);
    final graded = sub?.grade;
    if (graded != null) {
      return '${subjectName(h.subject)} · ${'search.graded'.trp({'grade': graded})} · ${DateFormat('d MMM').format(h.dueOn)}';
    }
    final days = Formatters.daysUntil(h.dueOn);
    final when = days == 0
        ? 'common.today'.tr.toLowerCase()
        : days == 1
        ? 'common.tomorrow'.tr.toLowerCase()
        : DateFormat('EEE d MMM').format(h.dueOn);
    return '${subjectName(h.subject)} · ${'search.due'.trp({'when': when})}';
  }

  List<Widget> _section(String key, List<Widget> rows) => [
    SectionLabel(key.tr, top: 20),
    EduCard(
      child: Column(
        children: [
          for (var i = 0; i < rows.length; i++) ...[if (i > 0) const Hr(indent: 68), rows[i]],
        ],
      ),
    ),
  ];
}

/// Highlights every match of [q] in [text]: a marigold wash, or [style] (More marks the words in the school's colour).
TextSpan markMatch(BuildContext context, String text, String q, {TextStyle? style}) {
  style ??= TextStyle(backgroundColor: context.app.mariSoft);
  final lower = text.toLowerCase();
  final needle = q.toLowerCase();
  final spans = <TextSpan>[];
  var i = 0;
  while (needle.isNotEmpty) {
    final at = lower.indexOf(needle, i);
    if (at < 0) break;
    if (at > i) spans.add(TextSpan(text: text.substring(i, at)));
    spans.add(TextSpan(text: text.substring(at, at + needle.length), style: style));
    i = at + needle.length;
  }
  if (i < text.length) spans.add(TextSpan(text: text.substring(i)));
  return TextSpan(children: spans);
}

/// A quoted window of [body] around the first match.
TextSpan _snippet(BuildContext context, String body, String q) {
  final at = body.toLowerCase().indexOf(q.toLowerCase());
  if (at < 0) return TextSpan(text: body);
  final from = (at - 24).clamp(0, body.length);
  final to = (at + q.length + 36).clamp(0, body.length);
  final cut = body.substring(from, to);
  return TextSpan(
    children: [
      TextSpan(text: from > 0 ? '“…' : '“'),
      markMatch(context, cut, q),
      TextSpan(text: to < body.length ? '…”' : '”'),
    ],
  );
}

class _IconTile extends StatelessWidget {
  const _IconTile({required this.icon, required this.fill, required this.on});

  final IconData icon;
  final Color fill;
  final Color on;

  @override
  Widget build(BuildContext context) => Container(
    width: 40,
    height: 40,
    decoration: BoxDecoration(color: fill, borderRadius: BorderRadius.circular(10)),
    child: Icon(icon, size: 18, color: on),
  );
}

class _Result extends StatelessWidget {
  const _Result({
    required this.leading,
    required this.title,
    required this.onTap,
    this.sub,
    this.subSpan,
    this.trailing,
  });

  final Widget leading;
  final TextSpan title;
  final String? sub;
  final TextSpan? subSpan;
  final Widget? trailing;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Pressable(
    onTap: onTap,
    scale: .985,
    child: Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      child: Row(
        children: [
          leading,
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text.rich(title, style: context.type.t),
                if (subSpan != null)
                  Text.rich(subSpan!, style: context.type.cap, maxLines: 2, overflow: TextOverflow.ellipsis)
                else if (sub != null)
                  Text(sub!, style: context.type.cap, maxLines: 2, overflow: TextOverflow.ellipsis),
              ],
            ),
          ),
          if (trailing != null) ...[const SizedBox(width: 8), trailing!],
        ],
      ),
    ),
  );
}

/// Today's periods as blocks, the Home ribbon peeking out behind the field.
