import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/utils/app_exception.dart';
import 'package:tangent/core/utils/clock.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/loadable.dart';
import 'package:tangent/core/widgets/toast.dart';
import 'package:tangent/data/models/campus.dart';
import 'package:tangent/data/models/user.dart';
import 'package:tangent/data/repositories/campus_repository.dart';
import 'package:tangent/data/repositories/directory_repository.dart';

class LibraryController extends GetxController with Loadable {
  /// Books one borrower may hold at once (the school's library rule).
  static int get limit => SchoolConfig.libraryMaxLoans;

  final query = ''.obs;
  List<LibraryBook> books = [];
  List<LibraryPastLoan> history = [];
  List<LibraryHold> holds = [];
  SchoolEvent? fair;

  /// The child whose books these are, by first name; null when they are the reader's own (a student, a member of staff).
  String? childName;

  UserRole? get _role => Get.find<AuthService>().role;

  /// Whose books the page shows: a parent's chosen child, a student themselves, or a member of staff's own loans.
  String? get _me {
    final auth = Get.find<AuthService>();
    return _role == UserRole.parent || _role == UserRole.student ? auth.activeStudentId.value : auth.user.value?.id;
  }

  /// Reserving is for a child: the school's queue is kept per student, so staff borrow at the desk.
  bool get canReserve => SchoolConfig.allows('library.reservations') && (_role == UserRole.parent || _role == UserRole.student);

  List<LibraryBook> get mine =>
      books.where((b) => b.borrowedBy != null && b.borrowedBy == _me).toList()
        ..sort((a, b) => (a.dueDate ?? DateTime(9999)).compareTo(b.dueDate ?? DateTime(9999)));

  /// This child's places in the queue and copies waiting at the desk.
  List<LibraryHold> get myHolds => holds.where((h) => h.studentId == _me).toList();

  /// What this child (or member of staff) borrowed before, newest first.
  List<LibraryPastLoan> get myHistory => history.where((h) => h.borrowedBy == _me).toList()..sort((a, b) => b.returnedOn.compareTo(a.returnedOn));

  LibraryHold? holdOn(LibraryBook book) => myHolds.where((h) => h.bookId == book.id).firstOrNull;

  /// The shelf: books on it first, then ones others have borrowed, filtered by the search.
  List<LibraryBook> get shelf {
    final needle = query.value.trim().toLowerCase();
    return books
        .where((b) => b.borrowedBy == null || b.borrowedBy != _me)
        .where(
          (b) =>
              needle.isEmpty ||
              b.title.toLowerCase().contains(needle) ||
              b.author.toLowerCase().contains(needle) ||
              b.category.toLowerCase().contains(needle) ||
              b.isbn.contains(needle),
        )
        .toList()
      ..sort((a, b) => (a.available ? 0 : 1).compareTo(b.available ? 0 : 1));
  }

  @override
  Future<void> load() => run(() async {
    final all = await Get.find<LibraryRepository>().shelf();
    books = all.books;
    history = all.history;
    holds = all.holds;
    final id = _me;
    childName = _role == UserRole.parent && id != null ? (await Get.find<DirectoryRepository>().student(id)).name.split(' ').first : null;
    final today = DateUtils.dateOnly(Clock.now());
    final events = await Get.find<EventRepository>().all();
    // A library event coming up gets a chip in the header.
    fair =
        (events.where((e) => e.venue.toLowerCase().contains('library') && !e.date.isBefore(today)).toList()
              ..sort((a, b) => a.date.compareTo(b.date)))
            .firstOrNull;
  }, isEmpty: () => books.isEmpty);

  /// Copy that names the child for a parent ("Abhinav's books") and speaks to the reader for their own.
  String said(String key, [Map<String, String> params = const {}]) =>
      childName == null ? key.trp(params) : '${key}_child'.trp({...params, 'name': childName!});

  Future<void> reserve(LibraryBook book) async {
    final id = _me;
    if (!canReserve || id == null) return;
    try {
      await Get.find<LibraryRepository>().reserve(bookId: book.id, studentId: id);
      ToastHelper.show(said(book.available ? 'library.held' : 'library.queued'), kind: ToastKind.success);
    } on AppException catch (error) {
      ToastHelper.show(error.message, kind: ToastKind.error);
    }
  }

  Future<void> cancelHold(LibraryHold hold) async {
    try {
      await Get.find<LibraryRepository>().cancelHold(hold.id);
      ToastHelper.show('library.hold_cancelled', kind: ToastKind.success);
    } on AppException catch (error) {
      ToastHelper.show(error.message, kind: ToastKind.error);
    }
  }

  Future<void> renew(LibraryBook book) async {
    if (!SchoolConfig.allows('library.reservations')) return;
    try {
      await Get.find<LibraryRepository>().renew(book.id);
      ToastHelper.show('library.renewed', kind: ToastKind.success);
    } on AppException catch (error) {
      ToastHelper.show(error.message, kind: ToastKind.error);
    }
  }
}
