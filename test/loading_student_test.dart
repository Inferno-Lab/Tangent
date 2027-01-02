@Tags(['school'])
library;

import 'package:flutter_test/flutter_test.dart';
import 'package:tangent/data/models/user.dart';

import 'support/loading_shape.dart';

void main() => loadingShapes(UserRole.student);
