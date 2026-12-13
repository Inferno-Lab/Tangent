part of 'more_view.dart';

/// The bell beside More's title, with a dot while something is unread.
class _Bell extends StatelessWidget {
  const _Bell();

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    return Obx(() {
      final unread = Get.find<NotificationsController>().unread > 0;
      return Pressable(
        onTap: () => Get.toNamed<void>(AppRoutes.notifications),
        label: unread ? 'more.bell_unread'.tr : 'menu.notifications'.tr,
        button: true,
        child: Container(
          width: 48,
          height: 48,
          decoration: BoxDecoration(color: c.paper, shape: BoxShape.circle, border: Border.all(color: c.line)),
          child: Stack(
            alignment: Alignment.center,
            children: [
              Icon(AppIcons.notifications, size: 22, color: c.ink),
              if (unread)
                PositionedDirectional(
                  end: 12,
                  top: 12,
                  child: Container(
                    width: 8,
                    height: 8,
                    decoration: BoxDecoration(color: c.bright, shape: BoxShape.circle, border: Border.all(color: c.paper, width: 2)),
                  ),
                ),
            ],
          ),
        ),
      );
    });
  }
}

/// The search: a pill under the title that finds a page, a notice, a fee or a chat.
class _Find extends StatefulWidget {
  const _Find({required this.controller});

  final MoreController controller;

  @override
  State<_Find> createState() => _FindState();
}

class _FindState extends State<_Find> {
  // Starts from what the controller holds: the list builds this field again after it scrolls away and back.
  late final _text = TextEditingController(text: widget.controller.query.value);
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
    return AnimatedContainer(
      duration: AppMotion.t1,
      curve: kFade,
      height: 52,
      padding: const EdgeInsetsDirectional.only(start: 16, end: 4),
      decoration: BoxDecoration(
        color: c.paper,
        borderRadius: BorderRadius.circular(AppRadius.pill),
        border: Border.all(color: _focus.hasFocus ? c.ink : c.line),
      ),
      child: Row(
        children: [
          Icon(PhosphorIconsRegular.magnifyingGlass, size: 20, color: c.ink3),
          const SizedBox(width: 10),
          Expanded(
            child: TextField(
              controller: _text,
              focusNode: _focus,
              textInputAction: TextInputAction.search,
              onChanged: (v) => setState(() => widget.controller.find(v)),
              style: context.type.b.copyWith(color: c.ink),
              cursorColor: c.ink,
              decoration: InputDecoration(
                isCollapsed: true,
                filled: false,
                border: InputBorder.none,
                enabledBorder: InputBorder.none,
                focusedBorder: InputBorder.none,
                hintText: hint.tr,
                hintMaxLines: 1,
                hintStyle: context.type.b.copyWith(color: c.ink3),
              ),
            ),
          ),
          if (_text.text.isNotEmpty)
            Pressable(
              onTap: _clear,
              label: 'common.clear'.tr,
              child: SizedBox(width: 44, height: 44, child: Icon(PhosphorIconsFill.xCircle, size: 20, color: c.ink3)),
            )
          else
            const SizedBox(width: 12),
        ],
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
      final tone = c.spectrumFor('violet');
      return EduCard(
        onTap: () => Get.toNamed<void>(AppRoutes.profile),
        child: Semantics(
          button: true,
          label: name,
          child: Container(
            constraints: const BoxConstraints(minHeight: 76),
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
            child: Row(
              children: [
                Avatar(name, size: 48, background: tone.soft, foreground: tone.ink),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(name, style: context.type.t.copyWith(height: 1.3)),
                      if (line.isNotEmpty) Text(line, style: context.type.s),
                    ],
                  ),
                ),
                const SizedBox(width: 12),
                _caret(context),
              ],
            ),
          ),
        ),
      );
    });
  }
}

/// A card of rows with a heading in it (the boards' `.gh`) and a hairline between rows.
class _Card extends StatelessWidget {
  const _Card({required this.title, required this.children});

  final String title;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => EduCard(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(padding: const EdgeInsets.fromLTRB(16, 16, 16, 4), child: Text(title, style: context.type.label)),
        for (final (i, r) in children.indexed)
          DecoratedBox(
            decoration: BoxDecoration(border: i == 0 ? null : Border(top: BorderSide(color: context.app.line))),
            child: r,
          ),
      ],
    ),
  );
}

/// A group's pages as tiles, four to a row.
class _Tiles extends StatelessWidget {
  const _Tiles({required this.group});

  final MoreGroup group;

  @override
  Widget build(BuildContext context) => EduCard(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(padding: const EdgeInsets.fromLTRB(16, 16, 16, 4), child: Text(group.name.tr, style: context.type.label)),
        Padding(
          padding: const EdgeInsets.fromLTRB(8, 4, 8, 10),
          child: LayoutBuilder(
            builder: (context, box) => Wrap(
              runSpacing: 4,
              children: [
                for (final t in group.tiles) SizedBox(width: box.maxWidth / 4, child: _TileView(tile: t, colour: group.colour)),
              ],
            ),
          ),
        ),
      ],
    ),
  );
}

class _TileView extends StatelessWidget {
  const _TileView({required this.tile, required this.colour});

  final MoreTile tile;
  final String colour;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final tone = c.spectrumFor(colour);
    return Pressable(
      onTap: tile.onTap,
      label: tile.count > 0 ? 'more.tile_new'.trp({'name': tile.title, 'n': '${tile.count}'}) : tile.title,
      scale: .94,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 2, vertical: 10),
        child: Column(
          children: [
            Stack(
              clipBehavior: Clip.none,
              children: [
                Container(
                  width: 54,
                  height: 54,
                  decoration: BoxDecoration(color: tone.soft, borderRadius: BorderRadius.circular(AppRadius.field)),
                  child: Icon(tile.icon, size: 26, color: tone.ink),
                ),
                if (tile.count > 0)
                  PositionedDirectional(
                    end: -6,
                    top: -6,
                    child: Container(
                      constraints: const BoxConstraints(minWidth: 22),
                      height: 22,
                      padding: const EdgeInsets.symmetric(horizontal: 6),
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        color: c.bright,
                        borderRadius: BorderRadius.circular(AppRadius.pill),
                        boxShadow: [BoxShadow(color: c.paper, spreadRadius: 3)],
                      ),
                      child: Text('${tile.count}', style: context.type.capB.copyWith(color: c.onBright, height: 1)),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 8),
            Text(tile.title, textAlign: TextAlign.center, style: context.type.cap.copyWith(color: c.ink, height: 1.2)),
          ],
        ),
      ),
    );
  }
}

/// Settings, Help and signing out.
class _You extends StatelessWidget {
  const _You();

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    return EduCard(
      child: Semantics(
        container: true,
        label: 'more.you'.tr,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            _Line(
              leading: Icon(PhosphorIconsRegular.gearSix, size: 22, color: c.ink2),
              title: 'menu.settings'.tr,
              onTap: () => unawaited(Get.toNamed<void>(AppRoutes.settings)),
              end: _caret(context),
            ),
            DecoratedBox(
              decoration: BoxDecoration(border: Border(top: BorderSide(color: c.line))),
              child: _Line(
                leading: Icon(PhosphorIconsRegular.lifebuoy, size: 22, color: c.ink2),
                title: 'menu.help'.tr,
                onTap: () => unawaited(Get.toNamed<void>(AppRoutes.help)),
                end: _caret(context),
              ),
            ),
            DecoratedBox(
              decoration: BoxDecoration(border: Border(top: BorderSide(color: c.line))),
              child: _Line(
                leading: Icon(PhosphorIconsRegular.signOut, size: 22, color: c.badText),
                title: 'common.logout'.tr,
                danger: true,
                onTap: () => unawaited(signOut()),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// A tile in a spectrum colour, by its name ('teal', 'blue'…).
class _Square extends StatelessWidget {
  const _Square(this.icon, this.colour, {this.size = 44});

  final IconData icon;
  final String colour;
  final double size;

  @override
  Widget build(BuildContext context) {
    final tone = context.app.spectrumFor(colour);
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(color: tone.soft, borderRadius: BorderRadius.circular(size > 44 ? AppRadius.field : AppRadius.md)),
      child: Icon(icon, size: size > 44 ? 24 : 22, color: tone.ink),
    );
  }
}

/// A notice's or an event's day as a small calendar leaf.
class _DateTile extends StatelessWidget {
  const _DateTile(this.date);

  final DateTime date;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    return Container(
      width: 44,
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

/// One row: what leads it, its name, its line, the search's words marked in the school's colour, and what ends it.
class _Line extends StatelessWidget {
  const _Line({required this.leading, required this.title, required this.onTap, this.line = '', this.q = '', this.end, this.danger = false});

  final Widget leading;
  final String title;
  final String line;
  final String q;
  final Widget? end;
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
      child: Container(
        constraints: const BoxConstraints(minHeight: 60),
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
        child: Row(
          children: [
            leading,
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text.rich(markMatch(context, title, q, style: mark), style: context.type.t.copyWith(color: danger ? c.badText : c.ink, height: 1.3)),
                  if (line.isNotEmpty) Text.rich(markMatch(context, line, q, style: mark), style: context.type.s),
                ],
              ),
            ),
            if (end != null) ...[const SizedBox(width: 12), end!],
          ],
        ),
      ),
    );
  }
}
