part of 'more_view.dart';

/// One card of "Right now at school": a page's live content (the bus on its way, the next event, the newest notice…).
typedef _Spot = ({String colour, IconData icon, String kicker, String title, String line, VoidCallback onTap, Widget? art, Widget? foot});

/// What is happening at school, from what More's glance already read; only what has something to say is shown.
List<_Spot> _spots(BuildContext context, SchoolGlance g) {
  final c = context.app;
  void go(String route) => unawaited(Get.toNamed<void>(route));
  String day(DateTime d) => DateFormat('EEE d MMM').format(d);
  final bus = g.bus;
  final mine = bus?.stops.where((s) => s.isMine).firstOrNull;
  final busSpot = bus == null
      ? null
      : (
          colour: 'amber',
          icon: AppIcons.transport,
          kicker: 'school.bus_title'.trp({'route': bus.routeName}),
          title: bus.running
              ? 'transport.eta'.trp({'min': '${bus.etaMinutes}'})
              : mine != null
              ? 'more.bus_at'.trp({'stop': mine.name, 'time': mine.time})
              : 'school.bus_stops'.trn(bus.stops.length),
          line: bus.running && mine != null ? 'transport.your_stop'.trp({'stop': mine.name}) : bus.busNumber,
          onTap: () => go(AppRoutes.transport),
          art: null,
          foot: _BusTrack(bus: bus, tone: c.spectrumFor('amber')),
        );
  final e = g.nextEvent;
  final n = g.latestNotice;
  final m = g.meeting;
  final d = g.diary;
  final b = g.book;
  final a = g.album;
  final photos = [for (final p in a?.photos ?? const <GalleryPhoto>[]) if ((p.thumbUrl.isNotEmpty ? p.thumbUrl : p.url).startsWith('http')) p.thumbUrl.isNotEmpty ? p.thumbUrl : p.url];
  final inDays = e == null ? 0 : Formatters.daysUntil(e.date);
  return [
    if (bus != null && bus.running) busSpot!,
    if (e != null)
      (
        colour: 'pink',
        icon: AppIcons.events,
        kicker: 'menu.events'.tr,
        title: e.title,
        line: [if (inDays == 0) 'school.today_short'.tr else 'more.in_days'.trn(inDays), if (e.venue.isNotEmpty) e.venue].join(' · '),
        onTap: () => go(AppRoutes.eventDetail.replaceFirst(':id', e.id)),
        art: _DateLeaf(date: e.date, tone: c.spectrumFor('pink')),
        foot: null,
      ),
    if (n != null)
      (
        colour: 'red',
        icon: AppIcons.notices,
        kicker: 'menu.notices'.tr,
        title: n.title,
        line: [day(n.date), if (n.author.isNotEmpty) n.author].join(' · '),
        onTap: () => go(AppRoutes.noticeDetail.replaceFirst(':id', n.id)),
        art: null,
        foot: null,
      ),
    if (m != null && m.canBook)
      (
        colour: 'violet',
        icon: AppIcons.meetings,
        kicker: 'menu.meetings'.tr,
        title: m.title,
        line: g.slots.isEmpty ? 'more.meetings_line'.tr : 'more.meeting_next'.trp({'date': day(g.slots.first)}),
        onTap: () => go(AppRoutes.meetings),
        art: null,
        foot: null,
      ),
    if (d != null)
      (
        colour: 'amber',
        icon: AppIcons.diary,
        kicker: 'menu.diary'.tr,
        title: d.text,
        line: 'more.diary_from'.trp({'name': d.by}),
        onTap: () => go(AppRoutes.diary),
        art: null,
        foot: null,
      ),
    if (b != null && b.dueDate != null)
      (
        colour: 'green',
        icon: AppIcons.library,
        kicker: 'menu.library'.tr,
        title: b.title,
        line: 'school.return_by'.trp({'date': day(b.dueDate!)}),
        onTap: () => go(AppRoutes.library),
        art: b.coverUrl.startsWith('http') ? _Photos(urls: [b.coverUrl], tone: c.spectrumFor('green'), book: true) : null,
        foot: null,
      ),
    if (a != null)
      (
        colour: 'lime',
        icon: AppIcons.gallery,
        kicker: 'menu.gallery'.tr,
        title: a.title,
        line: 'gallery.photos'.trn(a.photos.length),
        onTap: () => go(AppRoutes.gallery),
        art: photos.isEmpty ? null : _Photos(urls: photos.take(3).toList(), tone: c.spectrumFor('lime')),
        foot: null,
      ),
    if (bus != null && !bus.running) busSpot!,
  ];
}

/// The strip of spots, swiped sideways and running to the screen's edges, the next card peeking in to say there is more.
class _Spotlight extends StatelessWidget {
  const _Spotlight({required this.spots});

  final List<_Spot> spots;

  @override
  Widget build(BuildContext context) {
    final screen = MediaQuery.sizeOf(context).width;
    return LayoutBuilder(
      builder: (context, box) {
        final bleed = (screen - box.maxWidth) / 2;
        final width = math.min<double>(box.maxWidth * .84, 320);
        return Semantics(
          container: true,
          label: 'more.now'.tr,
          child: SizedBox(
            height: 176,
            child: OverflowBox(
              maxWidth: screen,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                physics: const BouncingScrollPhysics(),
                padding: EdgeInsets.symmetric(horizontal: bleed),
                itemCount: spots.length,
                separatorBuilder: (_, _) => const SizedBox(width: 12),
                itemBuilder: (context, i) => SizedBox(width: width, child: _SpotCard(spot: spots[i], index: i)),
              ),
            ),
          ),
        );
      },
    );
  }
}

class _SpotCard extends StatelessWidget {
  const _SpotCard({required this.spot, required this.index});

  final _Spot spot;
  final int index;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final tone = c.spectrumFor(spot.colour);
    return Pressable(
      onTap: spot.onTap,
      label: '${spot.kicker}. ${spot.title}. ${spot.line}',
      child: Container(
        clipBehavior: Clip.antiAlias,
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          gradient: LinearGradient(
            begin: AlignmentDirectional.topStart,
            end: AlignmentDirectional.bottomEnd,
            colors: [tone.soft, Color.lerp(tone.soft, tone.fill, .22)!],
          ),
          borderRadius: BorderRadius.circular(AppRadius.card),
          border: Border.all(color: tone.fill.withValues(alpha: .22)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            // The page it comes from on the left, its picture (a date, photos, a cover) in the corner across from it.
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                _PopIcon(icon: spot.icon, tone: tone, size: 32, index: index),
                const SizedBox(width: 8),
                Expanded(
                  child: Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Text(spot.kicker, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.capB.copyWith(color: tone.ink)),
                  ),
                ),
                if (spot.art != null) ...[const SizedBox(width: 12), spot.art!],
              ],
            ),
            const Spacer(),
            Text(spot.title, maxLines: 2, overflow: TextOverflow.ellipsis, style: context.type.h3.copyWith(color: c.ink, height: 1.2)),
            const SizedBox(height: 2),
            Text(spot.line, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.s),
            if (spot.foot != null) ...[const SizedBox(height: 12), spot.foot!],
          ],
        ),
      ),
    );
  }
}

/// An icon in a solid chip of its colour that springs in as the cards arrive; with [ring], it swings now and then like a
/// bell (something new waits there). Still under Reduce motion, and muted by the tab while hidden.
class _PopIcon extends StatefulWidget {
  const _PopIcon({required this.icon, required this.tone, this.size = 40, this.index = 0, this.ring = false});

  final IconData icon;
  final SubjectColor tone;
  final double size;
  final int index;
  final bool ring;

  @override
  State<_PopIcon> createState() => _PopIconState();
}

class _PopIconState extends State<_PopIcon> with TickerProviderStateMixin {
  // kSpring overshoots a little, so the icon lands with a bounce.
  late final _pop = AnimationController(vsync: this, duration: AppMotion.t4);
  late final _popped = CurvedAnimation(parent: _pop, curve: kSpring);
  AnimationController? _bell;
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
    _ringIfNew();
  }

  @override
  void didUpdateWidget(_PopIcon old) {
    super.didUpdateWidget(old);
    if (old.ring != widget.ring) _ringIfNew();
  }

  void _ringIfNew() {
    if (widget.ring && !_still) {
      _bell ??= AnimationController(vsync: this, duration: AppMotion.loop * 2);
      if (!_bell!.isAnimating) unawaited(_bell!.repeat());
    } else {
      _bell?.dispose();
      _bell = null;
    }
  }

  @override
  void dispose() {
    _start?.cancel();
    _bell?.dispose();
    _popped.dispose();
    _pop.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final bell = _bell;
    final size = widget.size;
    return AnimatedBuilder(
      animation: bell == null ? _pop : Listenable.merge([_pop, bell]),
      builder: (context, child) {
        final p = _popped.value;
        // The first fifth of each loop rings (three swings, dying away); the rest of it is still.
        final t = bell == null ? 1.0 : bell.value / .2;
        final swing = t < 1 ? math.sin(t * math.pi * 3) * .16 * (1 - t) : 0.0;
        return Transform.rotate(angle: (1 - p) * -.4 + swing, child: Transform.scale(scale: .4 + .6 * p, child: child));
      },
      child: Container(
        width: size,
        height: size,
        decoration: BoxDecoration(color: widget.tone.fill, borderRadius: BorderRadius.circular(size >= 40 ? AppRadius.md : AppRadius.sm)),
        child: Icon(widget.icon, size: size * .55, color: widget.tone.on),
      ),
    );
  }
}

/// The bus's route as a line of its stops, filled as far as the bus has come, the bus riding on it (bobbing while it runs)
/// and your stop ringed.
class _BusTrack extends StatefulWidget {
  const _BusTrack({required this.bus, required this.tone});

  final TransportInfo bus;
  final SubjectColor tone;

  @override
  State<_BusTrack> createState() => _BusTrackState();
}

class _BusTrackState extends State<_BusTrack> with SingleTickerProviderStateMixin {
  late final _bob = AnimationController(vsync: this, duration: AppMotion.loopFast);

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (widget.bus.running && !context.reduceMotion) {
      if (!_bob.isAnimating) unawaited(_bob.repeat(reverse: true));
    } else {
      _bob.stop();
    }
  }

  @override
  void dispose() {
    _bob.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final tone = widget.tone;
    final bus = widget.bus;
    final stops = bus.stops;
    final at = bus.running ? bus.progress.clamp(0.0, 1.0) : 0.0;
    return SizedBox(
      height: 24,
      child: LayoutBuilder(
        builder: (context, box) {
          final w = box.maxWidth - 24;
          return Stack(
            clipBehavior: Clip.none,
            children: [
              Positioned(
                left: 12,
                right: 12,
                top: 11,
                height: 3,
                child: DecoratedBox(decoration: BoxDecoration(color: tone.fill.withValues(alpha: .25), borderRadius: BorderRadius.circular(AppRadius.pill))),
              ),
              Positioned(
                left: 12,
                top: 11,
                height: 3,
                width: w * at,
                child: DecoratedBox(decoration: BoxDecoration(color: tone.fill, borderRadius: BorderRadius.circular(AppRadius.pill))),
              ),
              for (final (i, s) in stops.indexed)
                Positioned(
                  left: 12 + (stops.length == 1 ? 0 : w * i / (stops.length - 1)) - (s.isMine ? 6 : 4),
                  top: s.isMine ? 6 : 8,
                  child: Container(
                    width: s.isMine ? 12 : 8,
                    height: s.isMine ? 12 : 8,
                    decoration: BoxDecoration(
                      color: s.reached ? tone.fill : tone.soft,
                      shape: BoxShape.circle,
                      border: Border.all(color: tone.fill, width: s.isMine ? 3 : 1.5),
                    ),
                  ),
                ),
              AnimatedBuilder(
                animation: _bob,
                builder: (context, child) => Positioned(left: w * at, top: -2 * _bob.value, child: child!),
                child: Container(
                  width: 24,
                  height: 24,
                  decoration: BoxDecoration(color: tone.fill, shape: BoxShape.circle),
                  child: Icon(AppIcons.transport, size: 14, color: tone.on),
                ),
              ),
            ],
          );
        },
      ),
    );
  }
}

/// An event's day as a calendar leaf: the month over a big date.
class _DateLeaf extends StatelessWidget {
  const _DateLeaf({required this.date, required this.tone});

  final DateTime date;
  final SubjectColor tone;

  @override
  Widget build(BuildContext context) => Container(
    width: 56,
    padding: const EdgeInsets.symmetric(vertical: 8),
    decoration: BoxDecoration(color: context.app.paper, borderRadius: BorderRadius.circular(AppRadius.field)),
    child: Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(DateFormat('MMM').format(date), style: context.type.tiny.copyWith(color: tone.ink)),
        Text('${date.day}', style: context.type.h2.copyWith(color: tone.ink, height: 1.1)),
      ],
    ),
  );
}

/// An album's newest photos fanned like prints on a table, or a book's cover.
class _Photos extends StatelessWidget {
  const _Photos({required this.urls, required this.tone, this.book = false});

  final List<String> urls;
  final SubjectColor tone;
  final bool book;

  @override
  Widget build(BuildContext context) {
    final w = book ? 44.0 : 52.0;
    final h = book ? 60.0 : 52.0;
    Widget print(String url) => Container(
      width: w,
      height: h,
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(
        color: tone.soft,
        borderRadius: BorderRadius.circular(AppRadius.sm),
        border: Border.all(color: context.app.paper, width: 2),
      ),
      child: CachedNetworkImage(
        imageUrl: url,
        fit: BoxFit.cover,
        fadeInDuration: AppMotion.t3,
        placeholder: (_, _) => const SizedBox.shrink(),
        errorWidget: (_, _, _) => Icon(AppIcons.gallery, size: 18, color: tone.ink),
      ),
    );
    if (urls.length == 1) return print(urls.first);
    const angles = [-.14, .1, 0.0];
    return SizedBox(
      width: w + 24,
      height: h + 8,
      child: Stack(
        alignment: Alignment.center,
        children: [
          for (final (i, url) in urls.indexed)
            Transform.translate(offset: Offset((i - 1) * 10.0, 0), child: Transform.rotate(angle: angles[i], child: print(url))),
        ],
      ),
    );
  }
}
