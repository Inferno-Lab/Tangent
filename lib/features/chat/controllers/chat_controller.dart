import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:image_picker/image_picker.dart';
import 'package:tangent/data/datasources/remote_datasource.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/live_stream.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/utils/app_exception.dart';
import 'package:tangent/core/utils/loadable.dart';
import 'package:tangent/core/widgets/toast.dart';
import 'package:tangent/core/widgets/ui/labels.dart';
import 'package:tangent/core/widgets/ui/problems.dart';
import 'package:tangent/data/models/campus.dart';
import 'package:tangent/data/models/student.dart';
import 'package:tangent/data/models/user.dart';
import 'package:tangent/data/repositories/campus_repository.dart';
import 'package:tangent/data/repositories/directory_repository.dart';
import 'package:tangent/core/utils/clock.dart';

/// Threads are stored from the family's side ("Kavita Iyer, class teacher").
/// For the person that title names, show the other side instead.
Future<ChatThread> threadForMe(ChatThread t, AppUser me) async {
  if (t.title != me.name) return t;
  final other = t.participantIds.where((id) => id != me.id).firstOrNull;
  final name = other == null ? null : await Get.find<DirectoryRepository>().userName(other);
  if (name == null) return t;
  return ChatThread(
    id: t.id,
    title: name,
    subtitle: 'chat.family'.tr,
    participantIds: t.participantIds,
    avatarUrl: t.avatarUrl,
    online: t.online,
  );
}

class ChatListController extends GetxController with Loadable, LiveListen {
  @override
  void onInit() {
    super.onInit();
    // A new message or a read receipt changes the list and its unread counts.
    listenLive('chat.', (_) => unawaited(load()));
    // The console can switch chat on or off while the app runs (or pause it for every school).
    watch(SchoolConfig.modules, (_) => unawaited(load()));
  }

  List<ChatThread> threads = [];

  /// What was said in each conversation, oldest first: a conversation opens with it.
  final said = <String, List<ChatMessage>>{};
  final unreadBy = <String, int>{};
  final unread = 0.obs;
  final query = ''.obs;

  /// Teachers of the child's class with no conversation yet.
  List<Teacher> suggested = [];

  /// Every teacher they may write to, with those they already talk to.
  List<Teacher> contacts = [];

  String? get me => Get.find<AuthService>().user.value?.id;

  ChatMessage? last(String threadId) => said[threadId]?.lastOrNull;

  /// The feature that lets this person start a conversation: families and students each have their own, staff start none here.
  static String? get startsWith => switch (Get.find<AuthService>().user.value?.role) {
    UserRole.parent => 'chat.familyChat',
    UserRole.student => 'chat.studentChat',
    _ => null,
  };

  /// Whether they may write to this teacher: Search and More offer a message only then (the server refuses the rest).
  bool mayWriteTo(Teacher teacher) => contacts.any((c) => c.id == teacher.id);

  List<ChatThread> get visible {
    final needle = query.value.trim().toLowerCase();
    final list = [...threads]
      ..sort((a, b) {
        final at = last(a.id)?.sentAt;
        final bt = last(b.id)?.sentAt;
        if (at == null || bt == null) return at == null ? 1 : -1;
        return bt.compareTo(at);
      });
    if (needle.isEmpty) return list;
    return list
        .where(
          (t) =>
              t.title.toLowerCase().contains(needle) ||
              t.subtitle.toLowerCase().contains(needle) ||
              (last(t.id)?.text.toLowerCase().contains(needle) ?? false),
        )
        .toList();
  }

  @override
  Future<void> load() => run(() async {
    final user = Get.find<AuthService>().user.value;
    // Without chat at the school there is nothing to ask for (the server would refuse), and no unread badge.
    if (user == null || !SchoolConfig.has('chat')) {
      threads = [];
      suggested = contacts = [];
      unread.value = 0;
      return;
    }
    final bundle = await Get.find<ChatRepository>().inbox(user.id);
    threads = [for (final t in bundle.threads) await threadForMe(t, user)];
    said.clear();
    unreadBy.clear();
    for (final message in bundle.messages) {
      (said[message.threadId] ??= []).add(message);
      if (!message.read && message.senderId != user.id) {
        unreadBy[message.threadId] = (unreadBy[message.threadId] ?? 0) + 1;
      }
    }
    unread.value = unreadBy.values.fold(0, (a, b) => a + b);
    final key = startsWith;
    contacts = key != null && SchoolConfig.hasFeature(key) ? await Get.find<ChatRepository>().contacts() : [];
    final titles = threads.map((t) => t.title).toSet();
    suggested = contacts.where((t) => !titles.contains(t.name)).toList();
  }, isEmpty: () => threads.isEmpty && suggested.isEmpty);

  Future<void> startWith(Teacher teacher) async {
    if (!SchoolConfig.allows(startsWith ?? 'chat.familyChat')) return;
    final userId = me;
    if (userId == null) return;
    try {
      final id = await Get.find<ChatRepository>().start(userId: userId, teacher: teacher);
      // A new one is in the list at once, so its page opens knowing who it is with.
      if (!threads.any((t) => t.id == id)) {
        threads = [
          ...threads,
          ChatThread(id: id, title: teacher.name, subtitle: subjectName(teacher.subject), participantIds: [userId, teacher.id], avatarUrl: teacher.avatarUrl, online: false),
        ];
      }
      unawaited(Get.toNamed<void>('/chat/$id'));
    } on AppException catch (error) {
      showProblem(error);
    }
  }
}

class ChatThreadController extends GetxController with Loadable, LiveListen {
  final text = TextEditingController();
  final draft = ''.obs;

  /// The other side is typing: from the school's live events, for four seconds after each.
  final typing = false.obs;
  Timer? _typingOff;
  DateTime _saidTyping = DateTime(2000);
  List<ChatMessage> messages = [];
  ChatThread? thread;

  String? get me => Get.find<AuthService>().user.value?.id;

  @override
  void onInit() {
    // The list knows who this is with and what was said.
    final list = ifOpen<ChatListController>();
    thread = list?.threads.where((t) => t.id == Get.parameters['id']).firstOrNull;
    if (thread != null) {
      messages = list!.said[thread!.id] ?? [];
      known();
    }
    text.addListener(() {
      draft.value = text.text;
      final id = thread?.id;
      if (id != null && text.text.isNotEmpty && Clock.now().difference(_saidTyping) > const Duration(seconds: 5)) {
        _saidTyping = Clock.now();
        unawaited(Get.find<ChatRepository>().typing(id).catchError((Object _) {}));
      }
    });
    super.onInit();
    bool here(LiveEvent e) => e.data['threadId'] == Get.parameters['id'];
    listenLive('chat.message', (e) => here(e) ? unawaited(load()) : null);
    listenLive('chat.read', (e) => here(e) ? unawaited(load()) : null);
    listenLive('chat.typing', (e) {
      if (!here(e) || e.data['userId'] == me) return;
      typing.value = true;
      _typingOff?.cancel();
      _typingOff = Timer(const Duration(seconds: 4), () => typing.value = false);
    });
  }

  @override
  Future<void> load() => run(() async {
    final id = Get.parameters['id'];
    final userId = me;
    if (id == null || userId == null) return;
    final repo = Get.find<ChatRepository>();
    final account = Get.find<AuthService>().user.value!;
    final found = (await repo.threadsFor(userId)).where((t) => t.id == id).firstOrNull;
    thread = found == null ? null : await threadForMe(found, account);
    messages = await repo.messages(id);
    if (messages.any((m) => !m.read && m.senderId != userId)) {
      unawaited(repo.markRead(threadId: id, userId: userId).catchError((Object _) {}));
    }
  }, isEmpty: () => thread == null);

  Future<void> send() async {
    final value = text.text.trim();
    final id = thread?.id;
    final userId = me;
    if (value.isEmpty || id == null || userId == null) return;
    text.clear();
    try {
      await Get.find<ChatRepository>().send(threadId: id, senderId: userId, text: value);
    } on AppException catch (error) {
      text.text = value;
      showProblem(error);
    }
  }

  final attaching = false.obs;

  /// A photo or a picture of a page from the phone, sent in the conversation (the one upload path: checked and scanned on the server).
  Future<void> attach({bool camera = false}) async {
    final id = thread?.id;
    final userId = me;
    if (id == null || userId == null || attaching.value) return;
    final picked = await ImagePicker().pickImage(source: camera ? ImageSource.camera : ImageSource.gallery, imageQuality: 80, maxWidth: 2400);
    if (picked == null) return;
    attaching.value = true;
    try {
      final fileId = await Get.find<RemoteDataSource>().client.upload(kind: 'chat', ownerId: id, path: picked.path);
      final value = text.text.trim();
      text.clear();
      await Get.find<ChatRepository>().send(threadId: id, senderId: userId, text: value, fileIds: [fileId]);
    } on AppException catch (error) {
      showProblem(error);
    } finally {
      attaching.value = false;
    }
  }

  /// Long-press on a message: take back one's own, or report someone else's to the office.
  Future<void> onHold(ChatMessage m) async {
    final mine = m.senderId == me;
    final reason = mine
        ? (await confirmSheet(title: 'chat.delete_title', body: 'chat.delete_body', confirm: 'chat.delete', icon: PhosphorIconsRegular.trash) ? '' : null)
        : await reportSheet(title: 'chat.report_title', body: 'chat.report_body', confirm: 'chat.report', reasons: const ['chat.reason_hurtful', 'chat.reason_not_for_me', 'chat.reason_other']);
    if (reason == null) return;
    try {
      final repo = Get.find<ChatRepository>();
      if (mine) {
        await repo.delete(m.id);
      } else {
        await repo.report(m.id, reason);
      }
      await load();
      ToastHelper.show(mine ? 'chat.deleted' : 'chat.reported', kind: ToastKind.success);
    } on AppException catch (error) {
      showProblem(error);
    }
  }

  @override
  void onClose() {
    text.dispose();
    super.onClose();
  }
}
