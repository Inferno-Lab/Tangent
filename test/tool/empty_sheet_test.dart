// Draws every empty screen's picture (EmptyArt) on one sheet, light and dark, for a look at them together. Not part of the suite:
//   flutter test test/tool/empty_sheet_test.dart --dart-define=SHEET=D:/out/empty      (writes D:/out/empty-light.png and -dark.png)
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_theme.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/widgets/empty_kit.dart';

import '../support/harness.dart';

const _out = String.fromEnvironment('SHEET');

void main() {
  setUpAll(loadAppFonts);

  testWidgets('every empty picture on one sheet', skip: _out.isEmpty, (tester) async {
    final key = GlobalKey();
    tester.view.physicalSize = const Size(1860, 2020);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    // Real shadows, not the black outlines a test draws in their place.
    debugDisableShadows = false;
    for (final (name, colours) in [('light', AppColors.light), ('dark', AppColors.amoled)]) {
      await tester.pumpWidget(
        MaterialApp(
          key: UniqueKey(),
          theme: AppTheme.build(colours),
          home: RepaintBoundary(
            key: key,
            child: Scaffold(
              body: Padding(
                padding: const EdgeInsets.all(20),
                child: Wrap(
                  spacing: 20,
                  runSpacing: 16,
                  children: [
                    for (final art in EmptyArt.values)
                      SizedBox(
                        width: EmptyArtView.canvas.width,
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            EmptyArtView(art),
                            const SizedBox(height: 4),
                            Builder(builder: (context) => Text(art.name, style: context.type.cap)),
                          ],
                        ),
                      ),
                  ],
                ),
              ),
            ),
          ),
        ),
      );
      await tester.runAsync(() async {
        final image = await (key.currentContext!.findRenderObject()! as RenderRepaintBoundary).toImage();
        final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
        (File('$_out-$name.png')..createSync(recursive: true)).writeAsBytesSync(bytes!.buffer.asUint8List());
      });
    }
    debugDisableShadows = true;
  });
}
