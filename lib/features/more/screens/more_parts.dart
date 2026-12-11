part of 'more_view.dart';

/// The deep head: the title, the child's capsule (a parent) or the bell, and the search field.
class _Head extends StatefulWidget {
  const _Head({required this.controller, required this.side});

  final MoreController controller;
  final double side;

  @override
  State<_Head> createState() => _HeadState();
}

class _HeadState extends State<_Head> {
  final _text = TextEditingController();
  final _focus = FocusNode();

  @override
  void initState() {
    super.initState();
    _focus.addListener(() => setState(() {}));
  }

  @override
  void dispose() {
    _text.dispose();
    _focus.dispose();
    super.dispose();
  }

  void _clear() {
    _text.clear();
    widget.controller.find('');
    setState(() {});
  }

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final role = Get.find<AuthService>().role;
    final hint = switch (role) { UserRole.teacher => 'more.find_staff', UserRole.driver => 'more.find_driver', _ => 'more.find_family' };
    return ColoredBox(
      color: c.deep,
      child: Padding(
        padding: EdgeInsets.fromLTRB(widget.side + 20, MediaQuery.paddingOf(context).top + 8, widget.side + 20, 48),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            SizedBox(
              height: 44,
              child: Row(
                children: [
                  Expanded(child: Text('nav.more'.tr, style: context.type.h1.copyWith(color: c.onDeep))),
                  if (role == UserRole.parent && (Get.find<AuthService>().user.value?.childIds.length ?? 0) > 1)
                    const ChildCapsule(onDeep: true)
                  else
                    Obx(
                      () => GlassIconButton(
                        icon: AppIcons.notifications,
                        label: 'menu.notifications'.tr,
                        color: c.onDeep,
                        badge: Get.find<NotificationsController>().unread > 0,
                        onTap: () => Get.toNamed<void>(AppRoutes.notifications),
                      ),
                    ),
                ],
              ),
            ),
            const SizedBox(height: 16),
            AnimatedContainer(
              duration: AppMotion.t1,
              height: 48,
              padding: const EdgeInsetsDirectional.only(start: 16, end: 4),
              decoration: BoxDecoration(
                color: c.deep2,
                borderRadius: BorderRadius.circular(AppRadius.field),
                border: Border.all(color: _focus.hasFocus ? c.bright : c.deep2, width: 2),
              ),
              child: Row(
                children: [
                  Icon(PhosphorIconsRegular.magnifyingGlass, size: 20, color: _focus.hasFocus ? c.onDeep : c.onDeep2),
                  const SizedBox(width: 10),
                  Expanded(
                    child: TextField(
                      controller: _text,
                      focusNode: _focus,
                      textInputAction: TextInputAction.search,
                      onChanged: (v) => setState(() => widget.controller.find(v)),
                      style: AppText.t(color: c.onDeep),
                      cursorColor: c.bright,
                      decoration: InputDecoration(
                        isCollapsed: true,
                        filled: false,
                        border: InputBorder.none,
                        enabledBorder: InputBorder.none,
                        focusedBorder: InputBorder.none,
                        hintText: hint.tr,
                        hintMaxLines: 1,
                        hintStyle: AppText.s(color: c.onDeep2),
                      ),
                    ),
                  ),
                  if (_text.text.isNotEmpty)
                    Pressable(
                      onTap: _clear,
                      label: 'common.clear'.tr,
                      child: SizedBox(width: 40, height: 40, child: Icon(PhosphorIconsFill.xCircle, size: 20, color: c.onDeep2)),
                    )
                  else
                    const SizedBox(width: 12),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Who you are: the avatar, the name and a line (a parent's children, a teacher's class and subject), opening Profile.
class _ProfileCard extends StatelessWidget {
  const _ProfileCard();

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final auth = Get.find<AuthService>();
    final more = Get.find<MoreController>();
    return Obx(() {
      final user = auth.user.value;
      final name = user?.name ?? '';
      final String line;
      if (auth.role == UserRole.teacher && Get.isRegistered<TeacherHomeController>()) {
        final t = Get.find<TeacherHomeController>();
        t.state.value;
        final subject = t.teacher == null ? '' : subjectName(t.teacher!.subject);
        line = t.own == null ? subject : 'more.class_teacher'.trp({'class': classLabel(t.own!), 'subject': subject});
      } else if (auth.role == UserRole.parent) {
        line = more.kids.map((k) => '${k.$1.name.split(' ').first}, ${shortClass(k.$2)}').join(' · ');
      } else {
        line = 'more.profile_line'.tr;
      }
      final tone = c.spectrumFor(auth.role == UserRole.teacher ? 'blue' : 'violet');
      return Pressable(
        onTap: () => Get.toNamed<void>(AppRoutes.profile),
        label: name,
        child: Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(color: c.paper, borderRadius: BorderRadius.circular(AppRadius.card)),
          child: Row(
            children: [
              Avatar(name, size: 56, background: tone.soft, foreground: tone.ink),
              const SizedBox(width: 16),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(name, style: context.type.h3),
                    if (line.isNotEmpty) Text(line, style: context.type.s),
                  ],
                ),
              ),
              Icon(PhosphorIconsBold.caretRight, size: 16, color: c.ink3),
            ],
          ),
        ),
      );
    });
  }
}

/// A card of rows under a small label (Hue `.pcard` with `.lbl` and `.prows`).
class _Card extends StatelessWidget {
  const _Card({required this.label, required this.children});

  final String label;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    return Container(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 6),
      decoration: BoxDecoration(color: c.paper, borderRadius: BorderRadius.circular(AppRadius.card)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(label.toUpperCase(), style: context.type.o),
          for (var i = 0; i < children.length; i++)
            DecoratedBox(
              decoration: BoxDecoration(border: i == 0 ? null : Border(top: BorderSide(color: c.line))),
              child: children[i],
            ),
        ],
      ),
    );
  }
}

class _Group extends StatelessWidget {
  const _Group({required this.label, required this.rows});

  final String label;
  final List<MoreRow> rows;

  @override
  Widget build(BuildContext context) => _Card(label: label.tr, children: [for (final r in rows) _RowView(row: r)]);
}

/// The square tile a row starts with, in its group's colour.
class _Tile extends StatelessWidget {
  const _Tile(this.icon, this.tone);

  final IconData icon;
  final SubjectColor tone;

  @override
  Widget build(BuildContext context) => Container(
    width: 40,
    height: 40,
    decoration: BoxDecoration(color: tone.soft, borderRadius: BorderRadius.circular(AppRadius.md)),
    child: Icon(icon, size: 20, color: tone.ink),
  );
}

/// A notice's or an event's day as a small calendar leaf.
class _DateTile extends StatelessWidget {
  const _DateTile(this.date);

  final DateTime date;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    return Container(
      width: 40,
      height: 44,
      decoration: BoxDecoration(color: c.mariSoft, borderRadius: BorderRadius.circular(AppRadius.md)),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Text(DateFormat('EEE').format(date).toUpperCase(), style: context.type.tiny.copyWith(color: c.mariText)),
          Text('${date.day}', style: context.type.t.copyWith(color: c.mariText, height: 1)),
        ],
      ),
    );
  }
}

class _RowView extends StatelessWidget {
  const _RowView({required this.row, this.q = ''});

  final MoreRow row;
  final String q;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final tone = switch (row.colour) {
      '' => SubjectColor(c.paper2, c.ink2, soft: c.paper2, ink: c.ink2),
      'bad' => SubjectColor(c.badSoft, c.badText, soft: c.badSoft, ink: c.badText),
      final s => c.spectrumFor(s),
    };
    return _Found(
      leading: _Tile(row.icon, tone),
      title: row.title,
      line: row.line,
      q: q,
      danger: row.colour == 'bad',
      onTap: row.onTap,
      trailing: row.end ?? (row.tag != null ? Stamp(row.tag!.$1, color: row.tag!.$2) : row.colour == 'bad' ? null : Icon(PhosphorIconsBold.caretRight, size: 16, color: c.ink3)),
    );
  }
}

/// One row: what it is, its line, the search's words marked in the school's colour.
class _Found extends StatelessWidget {
  const _Found({required this.leading, required this.title, required this.line, required this.onTap, this.q = '', this.trailing, this.danger = false});

  final Widget leading;
  final String title;
  final String line;
  final String q;
  final Widget? trailing;
  final bool danger;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final mark = TextStyle(color: c.mariText);
    return Pressable(
      onTap: onTap,
      label: line.isEmpty ? title : '$title. $line',
      scale: .985,
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 64),
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 10),
          child: Row(
            children: [
              leading,
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text.rich(markMatch(context, title, q, style: mark), style: context.type.ts.copyWith(color: danger ? c.badText : c.ink)),
                    if (line.isNotEmpty) Text.rich(markMatch(context, line, q, style: mark), style: context.type.s),
                  ],
                ),
              ),
              if (trailing != null) ...[const SizedBox(width: 12), trailing!],
            ],
          ),
        ),
      ),
    );
  }
}
