import 'package:tangent/core/network/api_client.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/utils/app_exception.dart';

/// Same calls a real backend will expose. See docs/API_CONTRACT.md.
class RemoteDataSource {
  RemoteDataSource(this.client);

  final ApiClient client;

  Future<dynamic> get(String path, {Map<String, dynamic>? query, String? language}) =>
      client.get(path, query: query, language: language);

  /// What [read] answers, or [none] where the school does not have the module (or `module.feature`) [of]. A screen that draws on
  /// several modules (Home, Academics) then opens with those that are on, instead of failing with the one that is off.
  Future<T> ifOn<T>(String of, T none, Future<T> Function() read) async {
    final loaded = SchoolConfig.modules.isNotEmpty;
    if (loaded && !(of.contains('.') ? SchoolConfig.hasFeature(of) : SchoolConfig.has(of))) return none;
    try {
      return await read();
    } on AppException catch (e) {
      // Taken away since the app last read the school's setup.
      if (e.status == 423) return none;
      rethrow;
    }
  }

  /// A list belonging to the module (or feature) [of]: empty where the school does not have it.
  Future<List<dynamic>> list(String path, {required String of, Map<String, dynamic>? query}) =>
      ifOn(of, const [], () async => await get(path, query: query) as List);

  Future<dynamic> post(String path, Map<String, dynamic> body, {Map<String, dynamic>? query}) =>
      client.post(path, body, query: query);

  Future<dynamic> patch(String path, Map<String, dynamic> body) =>
      client.patch(path, body);

  Future<dynamic> put(String path, Map<String, dynamic> body) => client.put(path, body);

  Future<dynamic> delete(String path) => client.delete(path);
}
