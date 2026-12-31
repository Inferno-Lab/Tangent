import 'dart:async';
import 'dart:math' as math;

import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/network/api_client.dart' show appUserAgent;
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/widgets/glass.dart';
import 'package:url_launcher/url_launcher.dart';

/// The one place that names where the app's street map comes from, as BusMap.tsx is on the web (docs/integrations.md): free
/// and without a key, by OpenStreetMap's rules for its tiles: its credit in sight, the app named in each request, and every
/// picture kept on the phone.
/// shortcut: their server promises commercial apps nothing; move to a paid tile service when many schools watch at once.
String _tile(int z, int x, int y) => 'https://tile.openstreetmap.org/$z/$x/$y.png';
const _credit = 'https://www.openstreetmap.org/copyright';
const _tileSize = 256.0;
const _minZoom = 4.0, _maxZoom = 18.0;

/// A place on earth.
typedef Place = ({double lat, double lng});

/// Where a place is on the flat map of the whole world, 0 to 1 each way (web mercator, as the tiles are cut).
Offset worldOf(Place p) {
  final s = math.sin(p.lat.clamp(-85.0, 85.0) * math.pi / 180);
  return Offset((p.lng + 180) / 360, .5 - math.log((1 + s) / (1 - s)) / (4 * math.pi));
}

/// A stop with a place. With [number] its pin says which stop it is; [mine] is the family's own.
class MapPin {
  const MapPin(this.at, {this.number, this.mine = false, this.done = false});

  final Place at;
  final int? number;
  final bool mine;

  /// The bus has been there on this trip.
  final bool done;
}

/// A street map of a bus route: its stops, and where the bus is now. It follows the bus as it moves and fits the stops when
/// there is none to follow; a finger, or the buttons, moves it, and the crosshair goes back to following.
class StreetMap extends StatefulWidget {
  const StreetMap({
    required this.label,
    required this.pins,
    this.bus,
    this.heading,
    this.trail = const [],
    this.follow = false,
    this.inset = EdgeInsets.zero,
    super.key,
  });

  final String label;
  final List<MapPin> pins;
  final Place? bus;

  /// Which way the bus is going, in degrees from north; null when it stands still or the phone cannot tell.
  final double? heading;

  /// Where the bus has been on this trip.
  final List<Place> trail;

  /// Keep the bus in the middle and close up (a trip under way), instead of everything in view.
  final bool follow;

  /// What other things cover at the edges: the middle, the buttons and the credit keep clear of it.
  final EdgeInsets inset;

  /// Whether there is anything to centre it on.
  static bool canShow(List<MapPin> pins, Place? bus) => pins.isNotEmpty || bus != null;

  @override
  State<StreetMap> createState() => _StreetMapState();
}

/// What the map looks at: the middle, on the world's flat map, and how close.
class _Look {
  const _Look(this.centre, this.zoom);

  final Offset centre;
  final double zoom;

  static _Look between(_Look a, _Look b, double t) => _Look(Offset.lerp(a.centre, b.centre, t)!, a.zoom + (b.zoom - a.zoom) * t);
}

class _StreetMapState extends State<StreetMap> with SingleTickerProviderStateMixin {
  /// The bus glides from where it was to where it is, and the map with it.
  late final _glide = AnimationController(vsync: this, duration: AppMotion.celebrate, value: 1);
  Size _size = Size.zero;
  _Look _from = const _Look(Offset(.5, .5), 3);
  _Look _to = const _Look(Offset(.5, .5), 3);
  Offset? _busFrom, _busTo;

  /// Someone moved the map: it stays where they put it until the crosshair.
  bool _held = false;
  late _Look _gripped;
  late Offset _grip;

  double get _t => kFade.transform(_glide.value);
  _Look get _look => _Look.between(_from, _to, _t);
  Offset? get _bus => _busTo == null ? null : Offset.lerp(_busFrom ?? _busTo, _busTo, _t);

  @override
  void dispose() {
    _glide.dispose();
    super.dispose();
  }

  @override
  void didUpdateWidget(StreetMap old) {
    super.didUpdateWidget(old);
    _aim();
  }

  /// The view that shows what matters: close on the bus while following it, else all there is.
  _Look _best() {
    final bus = widget.bus == null ? null : worldOf(widget.bus!);
    final all = [for (final p in widget.pins) worldOf(p.at), ?bus];
    if (all.isEmpty) return _to;
    if (widget.follow && bus != null) return _Look(bus, 15.5);
    var box = Rect.fromPoints(all.first, all.first);
    for (final o in all) {
      box = box.expandToInclude(Rect.fromPoints(o, o));
    }
    // Room for a pin at the edge, and for the buttons on one side of it.
    final w = math.max(1, _size.width - widget.inset.horizontal - 160), h = math.max(1, _size.height - widget.inset.vertical - 72);
    final fit = math.min(w / math.max(box.width, 1e-9), h / math.max(box.height, 1e-9)) / _tileSize;
    return _Look(box.center, (math.log(fit) / math.ln2).clamp(_minZoom, 15.5));
  }

  void _aim() {
    final look = _held ? _look : _best();
    final bus = widget.bus == null ? null : worldOf(widget.bus!);
    if (look.centre == _to.centre && look.zoom == _to.zoom && bus == _busTo) return;
    // Everything is read before anything is set: each comes from the glide under way.
    final (fromLook, fromBus) = (_look, _bus);
    _from = _held ? look : fromLook;
    _to = look;
    _busFrom = fromBus ?? bus;
    _busTo = bus;
    // A screen reader's user or someone who asked for less motion sees it move at once; so does a jump across town.
    context.reduceMotion ? _glide.value = 1 : unawaited(_glide.forward(from: 0));
  }

  void _hold(_Look look) => setState(() {
    final bus = _bus;
    _held = true;
    _from = _to = _Look(Offset(look.centre.dx % 1, look.centre.dy.clamp(0, 1)), look.zoom.clamp(_minZoom, _maxZoom));
    // The bus goes on from where it is drawn.
    _busFrom = bus;
  });

  void _zoomBy(double by) => _hold(_Look(_look.centre, _look.zoom + by));

  void _release() => setState(() {
    _held = false;
    _aim();
  });

  /// The middle of what is not covered.
  Offset get _middle => Offset(
    widget.inset.left + (_size.width - widget.inset.horizontal) / 2,
    widget.inset.top + (_size.height - widget.inset.vertical) / 2,
  );

  static double _scale(double zoom) => _tileSize * math.pow(2, zoom);

  void _onGrip(ScaleStartDetails d) {
    _gripped = _look;
    _grip = _look.centre + (d.localFocalPoint - _middle) / _scale(_look.zoom);
  }

  void _onScale(ScaleUpdateDetails d) {
    final zoom = (_gripped.zoom + math.log(d.scale) / math.ln2).clamp(_minZoom, _maxZoom);
    // The place under the fingers stays under them.
    _hold(_Look(_grip - (d.localFocalPoint - _middle) / _scale(zoom), zoom));
  }

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    return LayoutBuilder(
      builder: (context, box) {
        if (_size != box.biggest) {
          _size = box.biggest;
          if (!_held) {
            _from = _to = _best();
            _busFrom = _busTo = widget.bus == null ? null : worldOf(widget.bus!);
          }
        }
        return ClipRect(
          child: Stack(
            children: [
              Positioned.fill(
                child: Semantics(
                  label: widget.label,
                  image: true,
                  child: RawGestureDetector(
                    behavior: HitTestBehavior.opaque,
                    gestures: {
                      _Fingers: GestureRecognizerFactoryWithHandlers<_Fingers>(_Fingers.new, (g) {
                        g
                          ..needed = Scrollable.maybeOf(context) == null ? 1 : 2
                          ..onStart = _onGrip
                          ..onUpdate = _onScale;
                      }),
                    },
                    child: AnimatedBuilder(animation: _glide, builder: (context, _) => _map(context)),
                  ),
                ),
              ),
              PositionedDirectional(
                end: 8,
                bottom: widget.inset.bottom + 8,
                child: Column(
                  children: [
                    if (_held) ...[
                      GlassIconButton(icon: PhosphorIconsRegular.crosshair, label: (widget.bus == null ? 'map.fit' : 'transport.centre').tr, onTap: _release),
                      const SizedBox(height: 8),
                    ],
                    GlassIconButton(icon: PhosphorIconsRegular.plus, label: 'map.closer'.tr, onTap: () => _zoomBy(1)),
                    const SizedBox(height: 8),
                    GlassIconButton(icon: PhosphorIconsRegular.minus, label: 'map.further'.tr, onTap: () => _zoomBy(-1)),
                  ],
                ),
              ),
              PositionedDirectional(
                start: 8,
                bottom: widget.inset.bottom + 8,
                child: GlassPress(
                  onTap: () => unawaited(launchUrl(Uri.parse(_credit), mode: LaunchMode.externalApplication)),
                  label: '© OpenStreetMap',
                  child: DecoratedBox(
                    decoration: BoxDecoration(color: c.paper, borderRadius: BorderRadius.circular(AppRadius.xs)),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                      child: Text('© OpenStreetMap', style: context.type.tiny.copyWith(color: c.ink2)),
                    ),
                  ),
                ),
              ),
            ],
          ),
        );
      },
    );
  }

  Widget _map(BuildContext context) {
    final c = context.app;
    final look = _look;
    final scale = _scale(look.zoom);
    Offset on(Offset world) => _middle + (world - look.centre) * scale;
    final bus = _bus;
    return Stack(
      children: [
        Positioned.fill(
          child: ColorFiltered(
            colorFilter: ColorFilter.matrix(c.dark ? _night : _calm),
            // Under the pictures, their own land colour: what a phone with no internet, or a late picture, shows.
            child: ColoredBox(color: AppColors.light.chalk, child: Stack(children: _tiles(look, scale))),
          ),
        ),
        if (widget.trail.length > 1)
          Positioned.fill(child: CustomPaint(painter: _Trail([for (final p in widget.trail) on(worldOf(p)), if (bus != null) on(bus)], c.brand, c.paper))),
        // The family's own stop is drawn last, over the others.
        for (final p in [...widget.pins.where((p) => !p.mine), ...widget.pins.where((p) => p.mine)])
          _centred(on(worldOf(p.at)), p.mine ? 40 : (p.number == null ? 18 : 30), _Pin(p)),
        if (bus != null) _centred(on(bus), 76, _Bus(live: widget.follow, heading: widget.heading)),
      ],
    );
  }

  Widget _centred(Offset at, double size, Widget child) =>
      Positioned(left: at.dx - size / 2, top: at.dy - size / 2, width: size, height: size, child: IgnorePointer(child: child));

  /// The pictures under the view, taken one level closer than it is drawn: their words stay sharp on a phone's screen.
  List<Widget> _tiles(_Look look, double scale) {
    final z = look.zoom.ceil().clamp(0, 19);
    final across = 1 << z;
    final side = scale / across;
    final corner = look.centre * scale - _middle;
    return [
      for (var x = (corner.dx / side).floor(); x * side < corner.dx + _size.width; x++)
        for (var y = math.max(0, (corner.dy / side).floor()); y < across && y * side < corner.dy + _size.height; y++)
          Positioned(
            key: ValueKey('$z/$x/$y'),
            left: x * side - corner.dx,
            top: y * side - corner.dy,
            // A hair over, or the seams between pictures show as they move.
            width: side + .5,
            height: side + .5,
            child: CachedNetworkImage(
              imageUrl: _tile(z, x % across, y),
              httpHeaders: {'User-Agent': appUserAgent},
              fit: BoxFit.fill,
              fadeInDuration: AppMotion.t1,
              fadeOutDuration: Duration.zero,
              errorWidget: (_, _, _) => const SizedBox.shrink(),
            ),
          ),
    ];
  }
}

/// Moves the map with one finger, or in a page that scrolls with two: there one finger is the page's.
class _Fingers extends ScaleGestureRecognizer {
  int needed = 1;

  @override
  void resolve(GestureDisposition disposition) {
    if (disposition == GestureDisposition.rejected || pointerCount >= needed) super.resolve(disposition);
  }
}

/// The street pictures quietened, so the route stands out on them: less colour, as light.
const _calm = <double>[
  .62, .34, .04, 0, 2, //
  .10, .86, .04, 0, 2,
  .10, .34, .56, 0, 2,
  0, 0, 0, 1, 0,
];

/// The same turned dark for the dark looks: light and dark change places, each colour stays itself (water stays blue).
const _night = <double>[
  .20, -.86, -.09, 0, 214, //
  -.18, -.49, -.09, 0, 216,
  -.18, -.86, .28, 0, 220,
  0, 0, 0, 1, 0,
];

class _Trail extends CustomPainter {
  _Trail(this.points, this.color, this.edge);

  final List<Offset> points;
  final Color color;
  final Color edge;

  @override
  void paint(Canvas canvas, Size size) {
    final path = Path()..addPolygon(points, false);
    Paint line(Color c, double w) => Paint()
      ..color = c
      ..style = PaintingStyle.stroke
      ..strokeWidth = w
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;
    canvas
      ..drawPath(path, line(edge, 9))
      ..drawPath(path, line(color, 5));
  }

  @override
  bool shouldRepaint(_Trail old) => true;
}

class _Pin extends StatelessWidget {
  const _Pin(this.pin);

  final MapPin pin;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final (fill, on) = pin.mine ? (c.brand, c.onBrand) : (pin.done ? (c.paper, c.ink2) : (c.ink, c.paper));
    return DecoratedBox(
      decoration: BoxDecoration(
        color: fill,
        shape: BoxShape.circle,
        border: Border.all(color: pin.done && !pin.mine ? c.ink2 : c.paper, width: 2),
        boxShadow: [BoxShadow(color: c.shadow, blurRadius: 8, offset: const Offset(0, 2))],
      ),
      child: Center(
        child: pin.mine
            ? Icon(PhosphorIconsFill.house, size: 20, color: on)
            : pin.number == null
            ? null
            : MediaQuery.withNoTextScaling(child: Text('${pin.number}', style: context.type.capB.copyWith(color: on, height: 1))),
      ),
    );
  }
}

/// The bus, 76 across with the ring around it: [live], a ring that breathes in the school's colour, and a point at its edge that says
/// which way it goes.
class _Bus extends StatefulWidget {
  const _Bus({required this.live, this.heading});

  final bool live;
  final double? heading;

  @override
  State<_Bus> createState() => _BusState();
}

class _BusState extends State<_Bus> with SingleTickerProviderStateMixin {
  late final _c = AnimationController(vsync: this, duration: AppMotion.intro);

  void _breathe() => widget.live && !context.reduceMotion ? (_c.isAnimating ? null : _c.repeat()) : _c.reset();

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _breathe();
  }

  @override
  void didUpdateWidget(_Bus old) {
    super.didUpdateWidget(old);
    _breathe();
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    return Stack(
      alignment: Alignment.center,
      children: [
        if (widget.live)
          AnimatedBuilder(
            animation: _c,
            builder: (context, _) => Container(
              width: 44 + 32 * _c.value,
              height: 44 + 32 * _c.value,
              decoration: BoxDecoration(shape: BoxShape.circle, color: c.brand.withValues(alpha: .34 * (1 - _c.value))),
            ),
          ),
        if (widget.heading case final double way)
          Transform.rotate(
            angle: way * math.pi / 180,
            child: Align(
              alignment: const Alignment(0, -.92),
              child: Icon(PhosphorIconsFill.caretUp, size: 18, color: c.brand),
            ),
          ),
        Container(
          width: 44,
          height: 44,
          decoration: BoxDecoration(
            color: c.brand,
            shape: BoxShape.circle,
            border: Border.all(color: c.paper, width: 3),
            boxShadow: [BoxShadow(color: c.shadow, blurRadius: 12, offset: const Offset(0, 4))],
          ),
          child: Icon(PhosphorIconsFill.bus, size: 22, color: c.onBrand),
        ),
      ],
    );
  }
}
