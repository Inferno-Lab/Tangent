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
  const _Find({required this.controller, required this.hint});

  final MoreController controller;
  final String hint;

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
                hintText: widget.hint,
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

/// A group: the first two of its pages with something to say lead it, the rest are its list.
class _Group extends StatelessWidget {
  const _Group(this.group);

  final MoreGroup group;

  @override
  Widget build(BuildContext context) {
    final leads = group.tiles.where((t) => t.line != null).take(2).toList();
    final rest = group.tiles.where((t) => !leads.contains(t)).toList();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SectionLabel(group.name),
        if (leads.length == 1)
          _Lead(leads.single, group.colour, wide: true)
        else if (leads.isNotEmpty)
          IntrinsicHeight(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Expanded(child: _Lead(leads.first, group.colour)),
                const SizedBox(width: 8),
                Expanded(child: _Lead(leads.last, group.colour)),
              ],
            ),
          ),
        if (leads.isNotEmpty && rest.isNotEmpty) const SizedBox(height: 8),
        if (rest.isNotEmpty) _Cells(tiles: rest, colour: group.colour),
      ],
    );
  }
}

/// How many wait on a page.
class _Count extends StatelessWidget {
  const _Count(this.n);

  final int n;

  @override
  Widget build(BuildContext context) => Container(
    constraints: const BoxConstraints(minWidth: 24),
    height: 24,
    padding: const EdgeInsets.symmetric(horizontal: 8),
    decoration: BoxDecoration(color: context.app.bright, borderRadius: BorderRadius.circular(AppRadius.pill)),
    child: Center(widthFactor: 1, child: Text('$n', style: context.type.capB.copyWith(color: context.app.onBright, height: 1))),
  );
}

String _spoken(MoreTile t) => [if (t.count > 0) 'more.tile_new'.trp({'name': t.title, 'n': '${t.count}'}) else t.title, ?t.line].join('. ');

/// A page that leads its group, in the group's colour: its picture, its name and what is on. [wide] takes the whole row, with
/// [end] (a button) under the words.
class _Lead extends StatelessWidget {
  const _Lead(this.tile, this.colour, {this.wide = false, this.end});

  final MoreTile tile;
  final String colour;
  final bool wide;
  final Widget? end;

  @override
  Widget build(BuildContext context) {
    final tone = context.app.spectrumFor(colour);
    final icon = Icon(tile.icon, size: 28, color: tone.ink);
    final words = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(tile.title, style: context.type.t.copyWith(color: tone.ink)),
        if (tile.line != null) const SizedBox(height: 2),
        if (tile.line != null) Text(tile.line!, maxLines: 2, overflow: TextOverflow.ellipsis, style: context.type.cap.copyWith(color: tone.ink.withValues(alpha: .84))),
      ],
    );
    return Pressable(
      onTap: tile.onTap,
      label: _spoken(tile),
      scale: .98,
      child: Container(
        clipBehavior: Clip.antiAlias,
        decoration: BoxDecoration(color: tone.soft, borderRadius: BorderRadius.circular(AppRadius.panel)),
        child: Stack(
          children: [
            // The page's picture again, large and faint in the corner, as the timetable's lessons wear theirs.
            PositionedDirectional(
              end: -18,
              bottom: -22,
              child: Icon(tile.icon, size: 92, color: tone.ink.withValues(alpha: .07)),
            ),
            Padding(
              padding: const EdgeInsets.all(16),
              child: wide
                  ? Row(
                      children: [
                        icon,
                        const SizedBox(width: 16),
                        Expanded(child: words),
                        if (tile.count > 0) ...[const SizedBox(width: 12), _Count(tile.count)],
                        if (end != null) ...[const SizedBox(width: 12), end!],
                      ],
                    )
                  : Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(children: [icon, const Spacer(), if (tile.count > 0) _Count(tile.count)]),
                        const SizedBox(height: 20),
                        words,
                      ],
                    ),
            ),
          ],
        ),
      ),
    );
  }
}

/// The rest of a group: two to a row on one card, ruled like a timetable. An odd last one takes the whole row.
class _Cells extends StatelessWidget {
  const _Cells({required this.tiles, required this.colour});

  final List<MoreTile> tiles;
  final String colour;

  @override
  Widget build(BuildContext context) {
    final line = BorderSide(color: context.app.line);
    final tone = context.app.spectrumFor(colour);
    return EduCard(
      radius: AppRadius.panel,
      child: Column(
        children: [
          for (var i = 0; i < tiles.length; i += 2)
            DecoratedBox(
              decoration: BoxDecoration(border: i == 0 ? null : Border(top: line)),
              child: IntrinsicHeight(
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Expanded(child: _Cell(tiles[i], tone.ink)),
                    if (i + 1 < tiles.length)
                      Expanded(
                        child: DecoratedBox(
                          decoration: BoxDecoration(border: BorderDirectional(start: line)),
                          child: _Cell(tiles[i + 1], tone.ink),
                        ),
                      ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _Cell extends StatelessWidget {
  const _Cell(this.tile, this.colour, {this.text});

  final MoreTile tile;
  final Color colour;
  final Color? text;

  @override
  Widget build(BuildContext context) => Pressable(
    onTap: tile.onTap,
    label: _spoken(tile),
    scale: .97,
    child: Container(
      constraints: const BoxConstraints(minHeight: 60),
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      child: Row(
        children: [
          Icon(tile.icon, size: 24, color: colour),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(tile.title, style: context.type.ts.copyWith(color: text)),
                if (tile.line != null) Text(tile.line!, maxLines: 2, overflow: TextOverflow.ellipsis, style: context.type.cap),
              ],
            ),
          ),
          if (tile.count > 0) ...[const SizedBox(width: 8), _Count(tile.count)],
        ],
      ),
    ),
  );
}

/// Settings and Help, then signing out on a row of its own.
class _You extends StatelessWidget {
  const _You();

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SectionLabel('more.you'),
        EduCard(
          radius: AppRadius.panel,
          child: Column(
            children: [
              IntrinsicHeight(
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Expanded(child: _Cell(MoreTile(PhosphorIconsRegular.gearSix, 'menu.settings'.tr, () => unawaited(Get.toNamed<void>(AppRoutes.settings))), c.ink2)),
                    Expanded(
                      child: DecoratedBox(
                        decoration: BoxDecoration(border: BorderDirectional(start: BorderSide(color: c.line))),
                        child: _Cell(MoreTile(PhosphorIconsRegular.lifebuoy, 'menu.help'.tr, () => unawaited(Get.toNamed<void>(AppRoutes.help))), c.ink2),
                      ),
                    ),
                  ],
                ),
              ),
              DecoratedBox(
                decoration: BoxDecoration(border: Border(top: BorderSide(color: c.line))),
                child: _Cell(MoreTile(PhosphorIconsRegular.signOut, 'common.logout'.tr, () => unawaited(signOut())), c.badText, text: c.badText),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

/// A tile in a spectrum colour, by its name ('teal', 'blue'…).
class _Square extends StatelessWidget {
  const _Square(this.icon, this.colour);

  final IconData icon;
  final String colour;

  @override
  Widget build(BuildContext context) {
    final tone = context.app.spectrumFor(colour);
    return Container(
      width: 44,
      height: 44,
      decoration: BoxDecoration(color: tone.soft, borderRadius: BorderRadius.circular(AppRadius.md)),
      child: Icon(icon, size: 22, color: tone.ink),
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
  const _Line({required this.leading, required this.title, required this.onTap, this.line = '', this.q = '', this.end});

  final Widget leading;
  final String title;
  final String line;
  final String q;
  final Widget? end;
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
                  Text.rich(markMatch(context, title, q, style: mark), style: context.type.t.copyWith(height: 1.3)),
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
