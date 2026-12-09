import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_theme.dart';
import 'package:tangent/core/utils/app_exception.dart';
import 'package:tangent/core/widgets/ui.dart';

void main() {
  testWidgets('what the server says is wrong shows under that field, and goes as it is changed', (tester) async {
    var day = 1;
    late StateSetter redraw;
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.build(AppColors.light),
        home: Scaffold(
          body: StatefulBuilder(
            builder: (_, set) {
              redraw = set;
              return Column(
                children: [
                  const Field(key: Key('email'), name: 'identifier'),
                  const Field(key: Key('password'), name: 'password'),
                  ProblemSpot(const ['from'], watch: day, child: const Text('Day')),
                ],
              );
            },
          ),
        ),
      ),
    );
    Finder under(String key, String text) => find.descendant(of: find.byKey(Key(key)), matching: find.text(text));

    showProblem(const AppException('No account', fields: {'identifier': 'No account', 'from': 'Pick a later day'}));
    await tester.pumpAndSettle();
    expect(under('email', 'No account'), findsOneWidget);
    expect(under('password', 'No account'), findsNothing);
    expect(find.text('Pick a later day'), findsOneWidget);

    await tester.enterText(find.byType(TextField).first, 'a@b.org');
    redraw(() => day = 2);
    await tester.pumpAndSettle();
    expect(find.text('No account'), findsNothing);
    expect(find.text('Pick a later day'), findsNothing);
  });
}
