import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/open_link.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/academics.dart';

/// A whole year's result in one card; it opens the subjects, what was rated beside the marks and the report card.
class YearResultCard extends StatelessWidget {
  const YearResultCard({required this.year, super.key});

  final YearResult year;

  String get _line => [
    if (year.pct != null) '${year.pct}%',
    if (year.grade.isNotEmpty) year.grade,
    year.outcome,
  ].join(' · ');

  @override
  Widget build(BuildContext context) => EduCard(
    padding: const EdgeInsets.all(16),
    onTap: () => unawaited(showSheet<void>(_YearSheet(year: year))),
    child: Row(
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('results.year_of'.trp({'year': year.year}), style: context.type.t),
              const SizedBox(height: 4),
              Text(_line, style: context.type.s),
            ],
          ),
        ),
        const SizedBox(width: 12),
        Icon(PhosphorIconsBold.caretRight, size: 16, color: context.app.ink2),
      ],
    ),
  );
}

class _YearSheet extends StatelessWidget {
  const _YearSheet({required this.year});

  final YearResult year;

  Widget _row(BuildContext context, String name, String value, {bool bad = false, String sub = ''}) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 8),
    child: Row(
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(name, style: context.type.b),
              if (sub.isNotEmpty) Text(sub, style: context.type.s),
            ],
          ),
        ),
        const SizedBox(width: 12),
        Flexible(child: Text(value, textAlign: TextAlign.end, style: bad ? context.type.ts.copyWith(color: context.app.badText) : context.type.ts)),
      ],
    ),
  );

  @override
  Widget build(BuildContext context) => SheetBody(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const SizedBox(height: 16),
        Text('results.year_of'.trp({'year': year.year}), style: context.type.h2),
        const SizedBox(height: 4),
        Text(
          [
            if (year.pct != null) '${year.pct}%',
            if (year.grade.isNotEmpty) year.grade,
            if (year.gpa != null) 'results.gpa'.trp({'n': '${year.gpa}'}),
            if (year.attended != null) 'results.attended'.trp({'n': '${year.attended}'}),
            year.outcome,
          ].join(' · '),
          style: context.type.s,
        ),
        const SizedBox(height: 12),
        for (final s in year.subjects)
          _row(
            context,
            s.name,
            // Said in words as well as in red, for a reader who cannot tell the colour.
            [if (s.got == null) '–' else '${s.got} / ${s.max}', if (s.grade.isNotEmpty) s.grade, if (!s.passed && s.got != null) 'results.not_passed'.tr].join(' · '),
            bad: !s.passed,
            sub: s.detail,
          ),
        if (year.areas.isNotEmpty) ...[
          const SizedBox(height: 12),
          Text('results.beside_marks'.tr, style: context.type.h3),
          for (final a in year.areas) _row(context, a.term.isEmpty ? a.name : '${a.name} · ${a.term}', a.value),
        ],
        if (year.remark.isNotEmpty) ...[
          const SizedBox(height: 12),
          Text('results.remark'.tr, style: context.type.h3),
          const SizedBox(height: 4),
          Text(year.remark, style: context.type.b),
        ],
        const SizedBox(height: 16),
        Btn(
          'results.download'.tr,
          action: () => openFromServer((r) => r.post('/results/year/${year.yearId}/link?studentId=${Get.find<AuthService>().activeStudentId.value}', {})),
        ),
        const SizedBox(height: 16),
      ],
    ),
  );
}
