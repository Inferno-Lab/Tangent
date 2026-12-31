import 'package:flutter/material.dart';
import 'package:tangent/core/theme/app_typography.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/widgets/ui.dart';

/// A button on a coloured card, in the card's own two colours.
class GroundPill extends StatelessWidget {
  const GroundPill({required this.label, required this.ground, required this.ink, required this.onTap, super.key});

  final String label;
  final Color ground;
  final Color ink;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Pressable(
    onTap: onTap,
    label: label,
    child: Container(
      height: 40,
      padding: const EdgeInsets.symmetric(horizontal: 16),
      decoration: BoxDecoration(color: ground, borderRadius: BorderRadius.circular(AppRadius.pill)),
      child: Center(widthFactor: 1, child: Text(label, style: AppText.chip(color: ink, height: 1))),
    ),
  );
}
