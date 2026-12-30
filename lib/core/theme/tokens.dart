import 'package:flutter/animation.dart';

/// What moves, arriving: the web's --e. It settles softly; the sharper curve before it was nearly done in its first frames.
const kEase = Cubic(.25, .75, .2, 1);

/// What fades, changes colour or leaves: the web's --es.
const kFade = Cubic(.4, 0, .2, 1);

/// Under the finger only (dock pill, segmented knob, switch, slider, press release): a gentle ~6% overshoot.
const kSpring = Cubic(.3, 1.45, .45, 1);

/// Endless loops that breathe (pulse, scan line).
const kLoop = Curves.easeInOut;

/// Every timing in the app. Leaving uses the step below arriving; nothing a person waits on takes longer than [t4].
abstract final class AppMotion {
  /// Finger down.
  static const press = Duration(milliseconds: 90);

  /// Colour changes, fades of small things.
  static const t1 = Duration(milliseconds: 180);

  /// Chips, stamps, crossfades, skeleton to content.
  static const t2 = Duration(milliseconds: 280);

  /// Screens, theme changes, sheets and toasts leaving.
  static const t3 = Duration(milliseconds: 360);

  /// Sheets and toasts arriving, the Rise entrance.
  static const t4 = Duration(milliseconds: 460);

  /// Between neighbours arriving together (the first few only).
  static const stagger = Duration(milliseconds: 45);

  /// With [kSpring]: what the finger moves settles in this.
  static const spring = Duration(milliseconds: 280);

  /// The new theme opening over the old one, as on the web.
  static const reveal = Duration(milliseconds: 560);

  /// A one-off moment the person caused (the paid stamp on a receipt).
  static const celebrate = Duration(milliseconds: 900);

  /// Fast loops (a spinner turning once).
  static const loopFast = Duration(milliseconds: 1000);

  /// Breathing loops (live dot, skeleton shimmer, scan line).
  static const loop = Duration(milliseconds: 1600);

  /// One step of the opening sequence (splash, first welcome).
  static const introStep = Duration(milliseconds: 1800);

  /// The whole opening sequence.
  static const intro = Duration(milliseconds: 2400);

  /// How long a toast stays: a moment to notice it, a little per word, more for an error, within min and max.
  static const toastBase = Duration(milliseconds: 1200);
  static const toastPerWord = Duration(milliseconds: 260);
  static const toastError = Duration(milliseconds: 800);
  static const toastMin = Duration(milliseconds: 2200);
  static const toastMax = Duration(milliseconds: 6000);

  /// An error is not replaced by a success or a note before it has been up this long.
  static const toastErrorFloor = Duration(milliseconds: 1500);
}

abstract final class AppBreakpoints {
  static const tablet = 840.0;
}

/// Corner radii, Tangent Hue's app scale: tags 7, small controls 10, controls 12, buttons and fields 16, panels 20,
/// cards and the hero 24, the sheet 28. A pill is [pill]; nothing else is rounder than [sheet].
abstract final class AppRadius {
  static const hair = 2.0;
  static const xs = 7.0;
  static const sm = 10.0;
  static const md = 12.0;
  static const field = 16.0;
  static const panel = 20.0;
  static const card = 24.0;
  static const sheet = 28.0;
  static const pill = 999.0;
}
