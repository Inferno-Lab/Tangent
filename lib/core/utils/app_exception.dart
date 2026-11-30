class AppException implements Exception {
  const AppException(this.message, {this.status});

  final String message;

  /// The server's HTTP status, when the error came from it (409: the PIN is not set yet).
  final int? status;

  @override
  String toString() => message;
}
