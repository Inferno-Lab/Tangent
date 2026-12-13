import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/theme/app_typography.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/app_exception.dart';
import 'package:tangent/core/widgets/toast.dart';

/// A place on screen that can say what is wrong with it: a `Field` or a [ProblemSpot], by the names the server gives it.
mixin ProblemPlace<T extends StatefulWidget> on State<T> {
  static final _places = <ProblemPlace>[];

  List<String> get problemNames;

  /// What it says now, until its value changes.
  String? problem;

  void clearProblem() {
    if (problem != null) setState(() => problem = null);
  }

  @override
  void initState() {
    super.initState();
    _places.add(this);
  }

  @override
  void dispose() {
    _places.remove(this);
    super.dispose();
  }
}

/// Says [fields] (name → message) each under its own place on the screen in front, after the frame that shows it. What has no
/// place there is said in a toast, as [otherwise] or in its own words.
void showProblems(Map<String, String> fields, {String? otherwise}) {
  WidgetsBinding.instance
    ..addPostFrameCallback((_) {
      ProblemPlace? first;
      for (final MapEntry(:key, :value) in fields.entries) {
        final at = ProblemPlace._places.reversed.toList().firstWhereOrNull((p) => p.mounted && p.problemNames.contains(key) && (ModalRoute.of(p.context)?.isCurrent ?? true));
        if (at == null) continue;
        // A State's own setState, from the mixin's library.
        at._say(value);
        first ??= at;
      }
      if (first == null) {
        final text = otherwise ?? fields.values.firstOrNull;
        if (text != null) ToastHelper.show(text, kind: ToastKind.error);
      } else {
        unawaited(Scrollable.maybeOf(first.context) == null ? null : Scrollable.ensureVisible(first.context, duration: AppMotion.t3, curve: kEase, alignment: .3));
      }
    })
    ..scheduleFrame();
}

/// What went wrong with a save: under the field the server named, or in a toast when no field on screen has that name.
void showProblem(AppException e) => showProblems(e.fields, otherwise: e.message);

extension on ProblemPlace {
  // The state change lives here because only this library sets another place's message.
  // ignore: invalid_use_of_protected_member
  void _say(String message) => setState(() => problem = message);
}

/// The room under a field for what is wrong with it, opening and closing smoothly.
class ProblemRoom extends StatelessWidget {
  const ProblemRoom(this.message, {super.key});

  final String? message;

  @override
  Widget build(BuildContext context) {
    final line = message == null ? const SizedBox(width: double.infinity) : ProblemLine(message!);
    // No AnimatedSize at all when motion is off: one with no duration re-lays itself out mid-layout and throws.
    if (context.reduceMotion) return line;
    return AnimatedSize(duration: AppMotion.t2, curve: kEase, alignment: AlignmentDirectional.topStart, child: line);
  }
}

/// The line under a field that says what is wrong.
class ProblemLine extends StatelessWidget {
  const ProblemLine(this.message, {super.key});

  /// A translation key, or the server's own words.
  final String message;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    return Semantics(
      liveRegion: true,
      child: Padding(
        padding: const EdgeInsetsDirectional.only(top: 8, start: 4),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(Icons.error_outline_rounded, size: 15, color: c.badText),
            const SizedBox(width: 6),
            Expanded(child: Text(message.tr, style: AppText.capB(color: c.badText))),
          ],
        ),
      ),
    );
  }
}

/// Choices, a date or code boxes ([child]) with room under them for what is wrong; it goes once [watch] (their value) changes.
class ProblemSpot extends StatefulWidget {
  const ProblemSpot(this.names, {required this.child, this.watch, super.key});

  final List<String> names;
  final Object? watch;
  final Widget child;

  @override
  State<ProblemSpot> createState() => _ProblemSpotState();
}

class _ProblemSpotState extends State<ProblemSpot> with ProblemPlace {
  @override
  List<String> get problemNames => widget.names;

  @override
  void didUpdateWidget(ProblemSpot old) {
    super.didUpdateWidget(old);
    if (old.watch != widget.watch) problem = null;
  }

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    mainAxisSize: MainAxisSize.min,
    children: [widget.child, ProblemRoom(problem)],
  );
}
