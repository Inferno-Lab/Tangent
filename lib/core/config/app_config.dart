import 'package:flutter/foundation.dart';
import 'package:flutter/painting.dart';

/// Single place for the product name and the school this build is for.
class AppConfig {
  const AppConfig._();

  static const appName = 'Tangent';

  /// Which school this build is for, and where its API lives:
  /// `--dart-define=SCHOOL=<slug> --dart-define=API_BASE_URL=<address>`; the console's build workflow sets both, and a
  /// local run names the school tools/dev-reset.sh moves in (SCHOOL=sunrise-valley API_BASE_URL=http://10.0.2.2:4000).
  static const schoolSlug = String.fromEnvironment('SCHOOL');
  static const apiBase = String.fromEnvironment('API_BASE_URL');

  /// Every build talks to a real school; a release build only over https.
  static void assertSchool() {
    if (schoolSlug == '' || apiBase == '') throw StateError('Build the app for a school: --dart-define=SCHOOL=<slug> --dart-define=API_BASE_URL=<address>.');
    if (!kReleaseMode) return;
    final uri = Uri.tryParse(apiBase);
    if (uri == null || uri.scheme != 'https') {
      throw StateError('API_BASE_URL must use https in a release build.');
    }
  }

  /// The school's name and tagline, from its API (`SchoolProfileService`); empty until the first answer.
  static String schoolName = '';
  static String schoolTagline = '';

  /// The school's mark: its brand colour and logo letters (console: Identity and branding). Null colour: the app's own ink.
  static Color? schoolColor;
  static String schoolMark = '';

  /// The school's logo image: a link that lasts an hour, and the file it is, which the phone's copy is kept under.
  static String schoolLogoUrl = '';
  static String schoolLogoId = '';

  /// The logo built into the school's own app (`assets/brand/logo.png`); empty in a build without one.
  static String builtInLogoId = '';

  /// The splash screen (console: The app → Splash screen background): 'school', 'theme' or 'night' (black), its tagline and
  /// the line that says who made the app.
  static String splashGround = 'school';
  static bool splashTagline = true;
  static bool splashPoweredBy = true;

  /// The school's privacy notice and grievance officer (console: Privacy). Empty until the school sets them.
  static String privacyNotice = '';
  static String privacyOfficer = '';

  /// The office's phone and email, from the sign-in brand: Help reaches the school with them before anyone signs in.
  static String schoolPhone = '';
  static String schoolEmail = '';

  /// How each role signs in to the app (console: The app → How each role signs in), by role key ('parent', 'teacher'…).
  static Map<String, SignInRule> signIn = const {};

  /// The roles the school uses the app for (console: The app → Who uses the app), in the console's order.
  static List<String> appRoles = const ['parent', 'teacher'];

  /// The sign-in page always asks who is signing in (console: The app), not only where the roles sign in differently.
  static bool askRole = false;

  static SignInRule signInFor(String role) => signIn[role] ?? const SignInRule();
  static const version = '2.0.9';
  static const build = 219;

  /// Feature switches. Off until the screen and the backend for it exist, so unfinished work
  /// never reaches families. A school's build profile can turn them on with --dart-define.
  static const assistantEnabled = bool.fromEnvironment('ASSISTANT');
}

/// How one role signs in to the app: its phone, its email or either; a password or a 6-digit PIN; a code after it, or instead.
class SignInRule {
  const SignInRule({this.by = 'both', this.pin = false, this.codeAfter = false, this.codeInstead = false, this.given = false});

  factory SignInRule.from(Object? json) {
    final m = json is Map ? json : const <String, dynamic>{};
    return SignInRule(
      by: switch (m['with']) { 'phone' => 'phone', 'email' => 'email', _ => 'both' },
      pin: m['secret'] == 'pin',
      codeAfter: m['codeAfter'] == true,
      codeInstead: m['codeInstead'] == true,
      given: m['given'] == true,
    );
  }

  /// 'phone', 'email' or 'both'.
  final String by;
  final bool pin;
  final bool codeAfter;
  final bool codeInstead;

  /// The school makes the password or PIN and hands it over: nobody sets or changes their own, nor the phone or email they sign in
  /// with, and the app says how to reach the school instead.
  final bool given;

  @override
  bool operator ==(Object other) => other is SignInRule && other.by == by && other.pin == pin && other.codeAfter == codeAfter && other.codeInstead == codeInstead && other.given == given;

  @override
  int get hashCode => Object.hash(by, pin, codeAfter, codeInstead, given);
}
