import 'package:json_annotation/json_annotation.dart';

part 'user.g.dart';

enum UserRole {
  @JsonValue('student')
  student,
  @JsonValue('parent')
  parent,
  @JsonValue('teacher')
  teacher,
  @JsonValue('driver')
  driver,
}

@JsonSerializable()
class AppUser {
  const AppUser({
    required this.id,
    required this.role,
    required this.name,
    required this.email,
    required this.phone,
    required this.avatarUrl,
    required this.password,
    required this.childIds,
    this.studentId,
    this.teacherId,
    this.permissions = const [],
    this.hasPin = false,
  });

  factory AppUser.fromJson(Map<String, dynamic> json) => _$AppUserFromJson(json);

  final String id;
  final UserRole role;
  final String name;
  final String email;
  final String phone;
  final String avatarUrl;
  final String password;
  final List<String> childIds;
  final String? studentId;
  final String? teacherId;

  /// What the person's role lets them do (staff): the app offers only those actions; the server checks each again.
  @JsonKey(defaultValue: <String>[])
  final List<String> permissions;

  bool can(String permission) => permissions.contains(permission);

  /// The person has set their app PIN (the school's app signs in with PINs).
  @JsonKey(defaultValue: false)
  final bool hasPin;

  AppUser copyWith({String? avatarUrl, String? name, bool? hasPin}) => AppUser(
    id: id,
    role: role,
    name: name ?? this.name,
    email: email,
    phone: phone,
    avatarUrl: avatarUrl ?? this.avatarUrl,
    password: password,
    childIds: childIds,
    studentId: studentId,
    teacherId: teacherId,
    permissions: permissions,
    hasPin: hasPin ?? this.hasPin,
  );

  Map<String, dynamic> toJson() => _$AppUserToJson(this);
}
