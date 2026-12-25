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

/// A group's pages under its name in one card, four to a row: a round icon in the page's colour with its name under it,
/// as the payment apps lay out their services.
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
          padding: const EdgeInsets.fromLTRB(8, 4, 8, 12),
          child: LayoutBuilder(
            builder: (context, box) => Wrap(
              runSpacing: 4,
              children: [
                for (final (i, t) in group.tiles.indexed) SizedBox(width: box.maxWidth / 4, child: _TileView(tile: t, index: i)),
              ],
            ),
          ),
        ),
      ],
    ),
  );
}

class _TileView extends StatelessWidget {
  const _TileView({required this.tile, this.index = 0});

  final MoreTile tile;

  /// Its place in the group: the icons pop in one after another.
  final int index;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final tone = c.spectrumFor(tile.colour);
    final style = context.type.cap.copyWith(color: c.ink, height: 1.2);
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
                _PopIcon(icon: tile.icon, tone: tone, index: index, ring: tile.count > 0),
                if (tile.count > 0)
                  PositionedDirectional(
                    end: -4,
                    top: -4,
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
            // A name of one long word (Certificates on a 360 phone) shrinks to fit; it never breaks between its letters.
            if (tile.title.contains(' '))
              Text(tile.title, textAlign: TextAlign.center, style: style)
            else
              FittedBox(fit: BoxFit.scaleDown, child: Text(tile.title, maxLines: 1, style: style)),
          ],
        ),
      ),
    );
  }
}

/// How a page's icon moves now and then, chosen to fit what it shows.
enum _Motion { hop, swing, drive, flip, pulse }

/// Each icon's motion: the bus drives, a megaphone or a door swings, a calendar or a certificate turns over, a book or a
/// photo breathes, and the rest hop.
final _motions = <IconData, _Motion>{
  AppIcons.transport: _Motion.drive,
  AppIcons.notices: _Motion.swing,
  AppIcons.messages: _Motion.swing,
  AppIcons.visitors: _Motion.swing,
  AppIcons.timetable: _Motion.flip,
  PhosphorIconsRegular.calendarX: _Motion.flip,
  AppIcons.certificates: _Motion.flip,
  AppIcons.reportCard: _Motion.flip,
  AppIcons.exams: _Motion.flip,
  AppIcons.fees: _Motion.flip,
  AppIcons.meetings: _Motion.pulse,
  AppIcons.gallery: _Motion.pulse,
  AppIcons.library: _Motion.pulse,
  AppIcons.diary: _Motion.pulse,
  AppIcons.attendance: _Motion.pulse,
};

/// A page's icon in a round soft disc of its colour. The disc springs in as the page opens; then, every few seconds and
/// one icon after another across the grid, the icon inside moves in its own way ([_motions]). A page with something new
/// [ring]s like a bell, twice as often. Still under Reduce motion, and muted by the tab while hidden.
class _PopIcon extends StatefulWidget {
  const _PopIcon({required this.icon, required this.tone, this.index = 0, this.ring = false});

  final IconData icon;
  final SubjectColor tone;
  final int index;
  final bool ring;

  @override
  State<_PopIcon> createState() => _PopIconState();
}

class _PopIconState extends State<_PopIcon> with TickerProviderStateMixin {
  // kSpring overshoots a little, so the disc lands with a bounce.
  late final _pop = AnimationController(vsync: this, duration: AppMotion.t4);
  late final _popped = CurvedAnimation(parent: _pop, curve: kSpring);
  // One loop of the icon's own motion: it moves in the loop's first part and rests for the rest.
  late final _idle = AnimationController(vsync: this);
  Timer? _start;
  var _still = false;

  @override
  void initState() {
    super.initState();
    _start = Timer(AppMotion.stagger * widget.index.clamp(0, 7), () {
      if (mounted) unawaited(_pop.forward());
    });
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _still = context.reduceMotion;
    if (_still) _pop.value = 1;
    _loop();
  }

  @override
  void didUpdateWidget(_PopIcon old) {
    super.didUpdateWidget(old);
    if (old.ring != widget.ring) _loop();
  }

  void _loop() {
    if (_still) {
      _idle
        ..stop()
        ..value = 0;
      return;
    }
    // Something new rings twice as often; the wave starts each icon a beat after the one before it.
    _idle.duration = widget.ring ? AppMotion.intro : AppMotion.intro * 1.5;
    _idle.value = (1 - (widget.index % 8) * .12) % 1;
    unawaited(_idle.repeat());
  }

  @override
  void dispose() {
    _start?.cancel();
    _idle.dispose();
    _popped.dispose();
    _pop.dispose();
    super.dispose();
  }

  /// The icon at [t] of its loop: still past the loop's first part, so a grid of them never moves all at once.
  Widget _move(double t, Widget icon) {
    final active = widget.ring ? .4 : .28;
    if (t >= active) return icon;
    final u = t / active;
    final fade = 1 - u;
    return switch (widget.ring ? _Motion.swing : _motions[widget.icon] ?? _Motion.hop) {
      // Three swings from the top, dying away.
      _Motion.swing => Transform.rotate(alignment: Alignment.topCenter, angle: math.sin(u * math.pi * 3) * .45 * fade, child: icon),
      _Motion.hop => Transform.translate(
        offset: Offset(0, -math.sin(u * math.pi) * 10),
        child: Transform.scale(scaleX: 1 + math.sin(u * math.pi * 2) * .1, scaleY: 1 - math.sin(u * math.pi * 2) * .1, child: icon),
      ),
      _Motion.drive => Transform.translate(
        offset: Offset(math.sin(u * math.pi * 2) * 9, -math.sin(u * math.pi * 4).abs() * 2.5),
        child: Transform.rotate(angle: math.sin(u * math.pi * 2) * -.1, child: icon),
      ),
      _Motion.flip => Transform(
        alignment: Alignment.center,
        transform: Matrix4.identity()
          ..setEntry(3, 2, .002)
          ..rotateY(u * math.pi * 2),
        child: icon,
      ),
      _Motion.pulse => Transform.scale(scale: 1 + math.sin(u * math.pi) * .3, child: icon),
    };
  }

  @override
  Widget build(BuildContext context) {
    const size = 56.0;
    final icon = Icon(widget.icon, size: size * .48, color: widget.tone.fill);
    return AnimatedBuilder(
      animation: _pop,
      builder: (context, child) {
        final p = _popped.value;
        return Transform.rotate(angle: (1 - p) * -.4, child: Transform.scale(scale: .4 + .6 * p, child: child));
      },
      child: Container(
        width: size,
        height: size,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          gradient: LinearGradient(
            begin: AlignmentDirectional.topStart,
            end: AlignmentDirectional.bottomEnd,
            colors: [widget.tone.soft, Color.lerp(widget.tone.soft, widget.tone.fill, .28)!],
          ),
        ),
        child: Center(
          child: AnimatedBuilder(animation: _idle, builder: (context, child) => _move(_idle.value, child!), child: icon),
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
