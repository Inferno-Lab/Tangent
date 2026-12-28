import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:intl/intl.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/early_years.dart';
import 'package:tangent/features/early_years/widgets/parts.dart';

/// One accident: what happened, what was done, its photos; [footer] is what the reader can do about it.
class AccidentCard extends StatelessWidget {
  const AccidentCard(this.a, {this.showChild = false, this.footer, super.key});

  final Accident a;
  final bool showChild;
  final Widget? footer;

  @override
  Widget build(BuildContext context) => EduCard(
    padding: const EdgeInsets.all(16),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (showChild) Text(a.child, style: context.type.ts),
        Text([if (a.at != null) DateFormat('EEE, d MMM').add_jm().format(a.at!), if (a.place.isNotEmpty) a.place].join(' · '), style: context.type.cap),
        const SizedBox(height: 8),
        Text(a.what, style: context.type.b),
        const SizedBox(height: 6),
        Text('health.done_line'.trp({'done': a.done}), style: context.type.s),
        Shots(a.files),
        if (showChild && a.read) ...[const SizedBox(height: 8), Text('health.family_read'.tr, style: context.type.cap)],
        if (footer != null) ...[const SizedBox(height: 12), footer!],
      ],
    ),
  );
}
