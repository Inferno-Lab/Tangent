class AppException implements Exception {
  const AppException(this.message, {this.status, this.fields = const {}});

  final String message;

  /// The server's HTTP status, when the error came from it (409: the PIN is not set yet).
  final int? status;

  /// What the server said about each field it named, by the field's name.
  final Map<String, String> fields;

  @override
  String toString() => message;
}
