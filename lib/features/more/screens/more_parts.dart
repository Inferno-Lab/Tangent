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

/// A group's pages as soft tiles in their own colours, three to a row; a last row that is not full shares the width, so
/// no row ends half empty.
class _Tiles extends StatelessWidget {
  const _Tiles({required this.group});

  final MoreGroup group;

  @override
  Widget build(BuildContext context) {
    final tiles = group.tiles;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(padding: const EdgeInsets.fromLTRB(4, 8, 4, 10), child: Text(group.name.tr, style: context.type.label)),
        for (var i = 0; i < tiles.length; i += 3) ...[
          if (i > 0) const SizedBox(height: 10),
          // Tiles side by side are one height, the longest name setting it.
          IntrinsicHeight(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                for (var k = i; k < math.min(i + 3, tiles.length); k++) ...[
                  if (k > i) const SizedBox(width: 10),
                  Expanded(child: _TileView(tile: tiles[k], index: k, wide: i + 1 == tiles.length)),
                ],
              ],
            ),
          ),
        ],
      ],
    );
  }
}

class _TileView extends StatelessWidget {
  const _TileView({required this.tile, this.index = 0, this.wide = false});

  final MoreTile tile;

  /// Its place in the group: the icons pop in one after another.
  final int index;

  /// Alone on the group's last row: a slim row, its icon beside its name, rather than a wide tile with nothing in it.
  final bool wide;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final tone = c.spectrumFor(tile.colour);
    final style = context.type.ts.copyWith(color: c.ink, height: 1.2);
    final badge = tile.count > 0
        ? Container(
            constraints: const BoxConstraints(minWidth: 24),
            height: 24,
            padding: const EdgeInsets.symmetric(horizontal: 6),
            alignment: Alignment.center,
            decoration: BoxDecoration(color: c.bright, borderRadius: BorderRadius.circular(AppRadius.pill)),
            child: Text('${tile.count}', style: context.type.capB.copyWith(color: c.onBright, height: 1)),
          )
        : null;
    return Pressable(
      onTap: tile.onTap,
      label: tile.count > 0 ? 'more.tile_new'.trp({'name': tile.title, 'n': '${tile.count}'}) : tile.title,
      scale: .95,
      child: Container(
        constraints: BoxConstraints(minHeight: wide ? 64 : 108),
        padding: const EdgeInsets.all(12),
        decoration: _squareLook(tone, AppRadius.card),
        child: wide
            ? Row(
                children: [
                  _PopIcon(icon: tile.icon, tone: tone, index: index, ring: tile.count > 0),
                  const SizedBox(width: 12),
                  Expanded(child: Text(tile.title, style: style)),
                  if (badge != null) ...[const SizedBox(width: 8), badge],
                  const SizedBox(width: 8),
                  Icon(PhosphorIconsBold.caretRight, size: 16, color: tone.ink),
                ],
              )
            : Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                _PopIcon(icon: tile.icon, tone: tone, index: index, ring: tile.count > 0),
                const Spacer(),
                ?badge,
              ],
            ),
            const Spacer(),
            const SizedBox(height: 12),
            // A name of one long word (Certificates on a 360 phone) shrinks to fit; it never breaks between its letters.
            if (tile.title.contains(' '))
              Text(tile.title, style: style)
            else
              FittedBox(fit: BoxFit.scaleDown, alignment: AlignmentDirectional.centerStart, child: Text(tile.title, maxLines: 1, style: style)),
          ],
        ),
      ),
    );
  }
}

/// An icon's square in More: its colour's soft tint deepening toward the corner, with a faint edge in the colour, so a
/// tile reads as a small object rather than a flat patch.
BoxDecoration _squareLook(SubjectColor tone, double radius) => BoxDecoration(
  gradient: LinearGradient(
    begin: AlignmentDirectional.topStart,
    end: AlignmentDirectional.bottomEnd,
    colors: [tone.soft, Color.lerp(tone.soft, tone.fill, .3)!],
  ),
  borderRadius: BorderRadius.circular(radius),
  border: Border.all(color: tone.fill.withValues(alpha: .22)),
);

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
      decoration: _squareLook(tone, size > 44 ? AppRadius.field : AppRadius.md),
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
                  Text.rich(markMatch(context, title, q, style: mark), style: context.type.t.copyWith(color: c.ink, height: 1.3)),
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
