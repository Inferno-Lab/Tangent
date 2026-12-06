import 'package:flutter/services.dart';

abstract final class Haptics {
  static void light() => HapticFeedback.lightImpact();

  static void medium() => HapticFeedback.mediumImpact();

  static void selection() => HapticFeedback.selectionClick();

  /// Something the person did worked (fired by its success toast).
  // Medium, so it is not the light tap of every press, and not the heavy one of a failure.
  static void success() => HapticFeedback.mediumImpact();

  /// Something the person did failed (fired by its error toast).
  static void error() => HapticFeedback.heavyImpact();
}
