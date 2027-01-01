# API contract

> **Status:** implemented. The school API serves these calls under the prefix `/v1/f` (for example `GET /v1/f/students/:id/fees`), scoped to the signed-in person, in the shapes below (`apps/api/src/school/family.controller.ts`, tests in `apps/api/test/family.test.ts`). The app's `ApiClient` adds the prefix, the `X-School` header and the token. Paths below without `/v1` are under that prefix. Leave requests, attendance marks and homework hand-ins are stored in the same tables the admin uses; notifications are the messages the school sent to the person's phone (read and dismiss state is kept per person). Every route here is one the server has, and `apps/api/test/plan.test.ts` fails when the server has a family route this file does not name. The assistant (`POST /users/:userId/assistant`) is the one call that is planned and not built: the app makes it only with `--dart-define=ASSISTANT=true`.

Each repository method maps to one REST call. The repositories call these paths through `RemoteDataSource` and `ApiClient` (`lib/core/network/api_client.dart`). Every build has `SCHOOL` and `API_BASE_URL` and refuses to start without them; there is no offline or sample mode.

JSON bodies and responses use the shapes in [APP_MODELS.md](APP_MODELS.md). Dates on the wire are ISO-8601. Enum fields use the JSON values listed there (`late`, not the Dart name `lateArrival`; `class`, not `klass`).

## Errors

Failures are a JSON object:

```json
{ "code": "validation", "message": "Say what to redo", "fields": { "note": "Say what to redo" } }
```

`message` is a sentence for people in their language (the client shows it as is), `code` a machine word, and `fields` (when there is a form) what is wrong with each field. HTTP status is 400 for validation, 401 for auth, 403 for a missing permission (or a module or feature the school's plan does not include), 404 for a missing id, 409 for a conflict, 423 for a locked account, 429 for too many requests (`retryAfter` in seconds, also the `retry-after` header) and 500 for anything else. `ApiClient` turns a non-2xx body into `AppException(message)` and a failed connection into `errors.network`.

## Auth

`POST /v1/auth/login` `{ "identifier", "password" | "pin", "client"? }` answers the tokens, or `{ "step": "otp", "challenge": { "challengeId", "channel", "maskedTo", "expiresInSeconds" } }` when a code is asked too (`channel` is `sms`, `email`, or `app` for the person's authenticator). `client` is `web` or `mobile` (mobile if omitted). `POST /v1/auth/verify` `{ "challengeId", "code", "client"? }` answers `{ "accessToken", "expiresInSeconds", "user", "refreshToken"? }`.

**In the app, how each role signs in is the console's** (`app.signIn`, one rule per role: `{ "with": "phone" | "email" | "both", "secret": "password" | "pin", "codeAfter", "codeInstead" }`; a password with no code is the default). `codeAfter` asks for a code after the password or PIN; `codeInstead` lets the person use `POST /v1/auth/code` `{ "identifier" }`, which answers the same challenge, and `POST /v1/auth/verify` signs them in. **`security.schoolGivesSecrets`** (Tangent's setting) is for a school with no SMS or email codes: every rule then carries `"given": true`, no code is ever asked or sent, `POST /v1/auth/code`, `/v1/auth/reset/start` and the change of a phone, email, password or PIN are refused (403: ask the school), and the office makes each password or PIN itself: `GET /v1/sign-ins?who=family|student|staff&classId=` lists who has one, `POST /v1/sign-ins` `{ "who", "ids" }` (at most 40) makes new ones, ends those people's sessions and answers them once (they are never kept in readable form). A person changes only what their role signs in with: `POST /v1/f/me/contact` refuses an email where the role uses its phone, and the other way round. A role that is not in `app.roles` is refused with 403. On the web, staff are asked for a code when the school's `security.twoFactor` is on. An email also finds a parent by the one the school has for them (their login is made with the phone alone), unless it is another login's own or two parents share it; their codes still go to the phone.

A first or a forgotten password or PIN is set with a code: `POST /v1/auth/reset/start` `{ "identifier" }` answers the challenge, and `POST /v1/auth/reset/finish` `{ "challengeId", "code", "password" | "pin" }` sets it (204). A PIN is six digits, and an easy one (111111, 123456) is refused. `POST /v1/auth/password` `{ "current", "next" }` changes a password. One account is sent at most five codes in fifteen minutes; the sixth answers 429.

Before sign-in, `GET /v1/brand` (public) answers who the school is and its privacy notice: `{ "name", "shortName", "color", "hue", "palette": { "light", "dark", "amoled" }, "logoText", "logoUrl", "logoId", "splash": { "ground": "school" | "theme" | "night", "tagline", "poweredBy" }, "tagline", "language", "phone"?, "email"?, "signIn", "roles", "askRole", "privacy": { "notice", "officerName", "officerEmail", "officerPhone" } }` (`palette` is the app's colours for each theme, `logoId` the logo's file, the same while its link changes, `splash` the app's first screen, `signIn` each role's rule, `roles` the roles that use the app, `askRole` whether the sign-in page always asks who is signing in (`app.askRole`) and not only where the roles sign in differently; the choice is never sent, the account decides the role). After sign-in, `GET /v1/config` is the school's resolved configuration: modules, features, `app` (`roles`, and per role `layout` with its `dock`, `home` and `quick`, already limited to what the school has), `payBy` (`page` or `upi`: how a family pays), `timetable` and `subjects`, `settings` (including `app.languages`, `privacy.consentRequired`, `privacy.photoConsent`), `vocabulary`, `year` (the school's current year as it writes it, "2026-27", which may start in any month; empty before it has one) and `closed` (the dates, from the start of the school year to two months ahead, when students have no school: the week's rules such as the 2nd and 4th Saturday, holidays, and the kinds of day in `calendar.studentsAway`).

The phone app (`client: "mobile"`) gets `refreshToken` in the body, keeps both tokens in secure storage, and renews with `POST /v1/auth/refresh` `{ "refreshToken" }`. Each renewal returns a new refresh token; reusing an old one ends every session for that person and writes `auth.refresh_replayed`. Sessions last at most 30 days (14 idle).

The websites (`client: "web"`) keep the refresh token in an httpOnly cookie (`gd_rt_<slug>` locally, `__Secure-gd_rt_<slug>` in production, `Path=/v1/auth`, `SameSite=Strict`). The body has no refresh token. Refresh and logout send that cookie, an allowed `Origin`, and `x-csrf` matching the readable `gd_csrf` cookie. Web sessions last 7 days. `POST /v1/auth/logout-all` ends every session for that person.

Every later request sends `Authorization: Bearer <accessToken>` and `X-School: <slug>`. The access JWT is 15 minutes, bound to the school (`aud`), and carries `sid` and `ver` (`users.token_version`). A revoked session, a role change, deactivation, or logout-all is refused on the next request (cached about 30 seconds). The app then reads the person from `GET /v1/f/me`, which also carries `consentedAt` and `photoConsent`; a family consents once with `POST /v1/f/consent` `{ "photos"? }` (answers `{ "consentedAt", "photoConsent" }`; a second call changes nothing but the photo answer) and withdraws with `DELETE /v1/f/consent`.

## Pagination

Collection GETs accept `page` (default 1) and `pageSize` (default 50). The response is either the raw array the repositories parse today, or:

```json
{ "items": [], "page": 1, "pageSize": 50, "total": 0 }
```

The family API answers the raw array (or a single object) today. When a route starts paginating, unwrap `items` in that repository only.

## Auth repository

| Method | Call |
| --- | --- |
| `login`, `loginWithPin` | `POST /v1/auth/login` `{ "identifier", "password" or "pin", "client": "mobile" }` → the tokens, or the code challenge (`OtpRequired`) where the role's rule asks a code after; then `GET /me` |
| `loginWithOtp` | `POST /v1/auth/verify` `{ "challengeId", "code", "client": "mobile" }` → the tokens; then `GET /me` |
| `requestCode` | `POST /v1/auth/code` `{ "identifier", "client": "mobile" }` → the code challenge (roles that may use a code instead) |
| `setPin` | `PUT /me/pin` `{ "pin", "current"? }` (`current` is not asked within fifteen minutes of signing in) |
| account | `POST /me/contact` `{ "phone" }` or `{ "email" }` → a challenge sent to the new one, `POST /me/contact/confirm` `{ "challengeId", "code" }`; `GET /me/sessions` → where the person is signed in, `DELETE /me/sessions/:id` signs one out |
| their data | `GET /data-requests`; `POST /data-requests` `{ "kind": "access" \| "correction" \| "erasure", "note" }` (the office answers in Privacy requests) |

## Directory

| Method | Call |
| --- | --- |
| `student` | `GET /students/:id` → student |
| `studentsIn` | `GET /classes/:classId/students` → student[] |
| `schoolClass` | `GET /classes/:id` → class `{ id, name, section, classTeacherId, room, medium, studentIds }` (`medium` is the medium's name, `''` where the school lists none) |
| `classesForTeacher` | `GET /teachers/:teacherId/classes` → class[] (one's own only: the classes one teaches, covers or looks after, or every class for a role with `classes.all`) |
| `teachDay` | `GET /teach/day` → everything a teacher's Home needs for each of those classes: `[{ "class", "students", "timetable", "attendance", "homework", "marks", "rolls" }]`; a part whose module is off, or that the person may not see, is empty; `rolls` is whether they take that class's roll call (their own, one they cover, or any, as the school and their role say) |
| `teacher` / `teacherOrNull` | `GET /teachers/:id` → teacher |
| `teachers` | `GET /teachers` → teacher[] |
| `school` | `GET /school` → school info |
| `userName` | `GET /users/:id` → `{ "id", "name" }` |
| `birthdays` | `GET /birthdays` → the next seven days (a family's own children; the people a member of staff works with) |
| photo | `POST /students/:id/photo` `{ "fileId" }` (a parent, or the student themselves; the file is a `student_photo` owned by `pending:<studentId>`; the office approves it first). One’s own goes up as a file of the kind `guardian_photo` (a parent) or `staff_photo` (staff) owned by one’s own user id, and shows at once: `/me`, students, teachers and threads carry it as `avatarUrl`, the admin reads it from `GET /v1/files/faces?ids=` |
| `corrections` / `askCorrection` | `GET /students/:id/corrections` → `{ "fields", "asks" }`; `POST /students/:id/corrections` `{ "field", "value", "note"? }` (a parent; feature `people.corrections`) |
| `options` / `choose` | `GET /options?studentId=` → the grade's option groups with what is chosen, the places left and whether choosing is open; `PUT /options/:id` `{ "students": [{ "studentId", "choiceIds" }] }` (a parent, one child; feature `school.options`) |

## Academics

| Method | Call |
| --- | --- |
| `AttendanceRepository.forStudent` | `GET /students/:studentId/attendance` → attendance[], the school year so far (never less than four months) |
| `summary` | Derived on the client from `forStudent`. No extra route. |
| `todayForClass` | `GET /attendance/today?students=id,id` → `{ "stu_aarav": "present" }` |
| `standing` | `GET /attendance/standing?studentId=` → `{ "terms": [{ "name", "workingDays", "present" }], "workingDays", "present", "pct", "minPct", "short", "excused", "request": { "status", "note" } \| null, "canAsk" }`: the year against the minimum to sit the finals (`exams.structures`) |
| `askExcuse` | `POST /attendance/standing` `{ "studentId", "reason" }` → the standing: a parent asks the school to excuse a shortfall (the `attendance.condonation` feature; 423 when off, 409 when not short, excused or already waiting); it goes to the school's `condonation` steps in Approvals |
| `rollCall` | `GET /attendance/roll?classId=&date=` → the class's roll for a day, with approved leave filled in; `mayChange` says whether a mark already saved may still be changed (`attendance.changeSaved`): when not, saving a changed one answers 423 `locked` (feature `attendance.teacherApp`) |
| `markDay` | `POST /attendance?date=` `{ "<studentId>": "present" }` (today without `date`) |
| every period | `GET /attendance/periods?classId=&date=`; `PUT /attendance/periods` `{ "classId", "date", "period", "slotId"?, "marks": [{ "studentId", "status" }] }` (feature `attendance.periodWise`; `present`, `late` or `absent`) |
| `TimetableRepository.forClass` | `GET /classes/:classId/timetable` → timetable[] |
| `HomeworkRepository.forClass` | `GET /classes/:classId/homework` → homework[] |
| `byId` | `GET /homework/:id` → homework |
| `subjectsFor` | `GET /classes/:classId/homework-subjects` → `{ "subjects": [subject] \| null, "takes": [subject] }` (`subjects` null: any the class takes; the school's `homework.setBy`. `takes`: every subject of the class, offered where there is no timetable) |
| `dayLoad` | `GET /classes/:classId/homework-day?day=` → `{ "busy", "homework", "papers" }`: what the class already has due that day |
| `submit` | `POST /homework/:id/submissions` `{ "studentId", "fileIds", "answer"? }`; `POST /homework/:id/withdraw` `{ "studentId" }` takes it back |
| `grade` | `POST /homework/:id/grades` `{ "studentId", "marks", "feedback"? }` (the grade comes from the school's scale); `POST /homework/:id/return` `{ "studentId", "note" }` sends it back to redo |
| `assign` | `POST /homework` `{ "classId", "subject", "title", "description"?, "dueOn", "maxMarks"?, "graded"?, "draft"?, "fileIds"? }` → homework; `PUT /homework/:id` the same body; `DELETE /homework/:id` |
| `ExamRepository.forClass` | `GET /classes/:classId/exams` → exam[] |
| `result` | `GET /results/:examId/:studentId` → result |
| recheck | `POST /results/:examId/:studentId/recheck` `{ subject, reason?, kind? }` (`kind`: `verify`, or `reevaluate` where the school marks a paper again) → `{ status: 'pending' }` (a parent, within `recheckUntil`; a result carries `recheckUntil`, `recheckFee` and each subject's `recheck`: '', pending, approved, done or rejected) |
| `resultsFor` | `GET /students/:studentId/results` → result[] |
| `marksDraft` | `GET /classes/:classId/marks?subject=maths[&examId=]` → `{ marks: { "<studentId>": 91 }, skips, maxMarks, grades, gradeMarks, exams: [{ id, name }], examId, markable }` (the exams open in the subject, one per part it is marked in; `markable`: the subjects this person may mark here, null for all) |
| `saveMarks` | `POST /classes/:classId/marks` `{ "subject", "examId"?, "values", "grades"? }` (an exam not open in the subject: 409) |
| `yearsFor` | `GET /results/year?studentId=` → the years sent home, each with its subjects, areas and outcome; `POST /results/year/:yearId/link?studentId=` → `{ "url" }` of its card |
| `reportAreas` / `rate` | `GET /classes/:classId/report-areas` → `{ className, terms, areas, releasedAt, students }`; `PUT /classes/:classId/report-areas` `{ "termId", "ratings": [{ "studentId", "area", "value" }] }` (`area` `''` is the year's remark; feature `exams.reportCards`) |
| admit card | `POST /exams/:examId/admit-card/link?studentId=` → `{ "url" }` (feature `exams.admitCards`) |

## Campus

| Method | Call |
| --- | --- |
| `FeeRepository.forStudent` | `GET /students/:studentId/fees` → fee account |
| `pay` | `POST /fees/:installmentId/order` `{ "studentId" }` → `{ "orderId", "url", "amount" }`; the app opens `url` (the provider's checkout) and asks `GET /orders/:orderId` → `{ "status": "created"\|"paid"\|"failed", "receipt" }` until it is paid. The old `POST /fees/:id/pay` answers 409. `POST /fees/order` `{ "studentId", "invoiceIds" }` is the same for several bills in one payment, on one receipt |
| `payUpi` | Where `GET /v1/config` says `"payBy": "upi"`: the same order with `"payBy": "upi"` in its body, whose `url` is an `upi://pay` link for a UPI app; then `POST /orders/:orderId/upi` `{ "outcome": "failed" }` or `{ "outcome": "paid", "utr": "412345678901" }` → `{ "status" }`. A bill then carries `"check": { "status": "checking"\|"not_received", "utr", "note" }` until the office answers |
| `pay`, `payUpi` with an amount | Either order takes an optional `"amount"`, what the family typed: it pays the chosen bills first, then the child's others by due date; more than is owed answers 400 under `amount`. A school that takes each fee whole (`fees.anyAmount` off) refuses any other amount |
| tax certificate | `POST /fees/tax-statement/link` `{ "studentId", "year" }` → `{ "url" }`: what was paid in a tax year (feature `fees.taxStatement`) |
| receipt PDF | `GET /receipts/:paymentId/pdf`; report card `GET /results/:examId/:studentId/pdf` |
| open outside the app | `POST /receipts/:paymentId/link` or `POST /results/:examId/:studentId/link` → `{ "url" }`: a ten-minute signed link (`/hooks/doc/:token`) the phone opens in its browser to view, save or share the PDF, for the same children the app may read |
| phone's calendar | `POST /calendar/link` `{ "events": [{ "title", "start", "end"?, "details"?, "place"?, "alarmMinutes"? }] }` (at most two; `start` a day or a day and time on the school's clock) → `{ "url" }`; `POST /timetable/calendar-link` `{ "classId"? }` (a class's week, or the teacher's own) → `{ "url" }`. The link serves a calendar file (`text/calendar`) the phone opens in its calendar app; lessons repeat weekly until the term ends |
| file to open | `GET /v1/files/:id/url?download=1` → `{ "url" }` (homework and notice files carry `files: [{ "id", "name" }]`) |
| `NoticeRepository.all` | `GET /notices` → notice[]; `number` is its circular number where the school numbers them (feature `notices.numbered`), else null |
| `post` | `POST /notices` → `{ "id", "status" }` (feature `notices.teacherPosts`); `GET /notices/mine`, `GET /notices/categories` (those this person may post in), `PUT /notices/:id` (the same body and `tellAgain`), `DELETE /notices/:id` |
| `read` / `acknowledge` | `POST /notices/:id/read`, `POST /notices/:id/acknowledge` |
| `EventRepository.all` | `GET /events` → event[] |
| `rsvp` | `POST /events/:eventId/rsvp` `{ "status", "studentIds"?, "adults"? }` |
| `ChatRepository.threadsFor` | `GET /users/:userId/threads` → thread[] |
| `messages` | `GET /threads/:threadId/messages` → message[] |
| `inbox` | `GET /users/:userId/threads` plus `GET /users/:userId/messages` → message[], oldest first; at most 1,000: each conversation's last message, then the newest of the rest |
| `send` | `POST /threads/:threadId/messages` `{ "text", "fileIds"? }` |
| `contacts` / `start` | `GET /contacts` → `[{ "id", "name", "subject", "subjectId", "classTeacher" }]`, the teachers a family may write to (Messages → Settings); `POST /threads` `{ "teacherId" }` → the conversation, the one already open if there is one |
| `typing`, `markRead` | `POST /threads/:threadId/typing`, `POST /threads/:threadId/read` |
| `delete`, `report` | `DELETE /messages/:id`; `POST /messages/:id/report` `{ "reason" }` |
| `LibraryRepository.shelf` | `GET /library/books` → the shelf: books (with the family's loans on them), past loans and holds; `GET /library/catalogue?q=` searches the catalogue; `GET /library/mine` → `{ "loans", "reservations" }` |
| `reserve` | `POST /library/books/:bookId/reserve` `{ "studentId" }` → reservation |
| `renew` | `POST /library/books/:bookId/renew` `{}` (the child's open loan of that book), or `POST /library/loans/:id/renew` by the loan |
| `cancelHold` | `DELETE /library/reservations/:id` |
| `TransportRepository.forStudent` | `GET /students/:studentId/transport` → transport (`routeId`; `bus`, `{ lat, lng }` of where it is while it is live, else null; stops with `isMine`, their place `lat` and `lng` once the office has put them on the map, else null, and `reached`: the bus is at the stop or past it, worked out from its place along the placed stops; the bus's `etaMinutes` when it is live, 0 when the school has no maps connection to work it out; on the way home, the bus that brings the child home and its drop times; and `rides`: how the child rides when it is not both ways from one stop, in the reader's language, else `''`); `GET /students/:id/bus` → the bus alone |
| `DriverRepository` | `GET /driver/day` (the routes this staff member drives today; each trip in `sessions` has its `way`, `to` school or `from` it, and each stop's riders their `way`, `both`, `to` or `from`: the app lists a rider on the trips that go their way; with `transport.crewCalls` on, each rider's `calls` are the parents to ring, `{ name, phone }`); `POST /driver/trips` starts a trip; `POST /driver/trips/:id/position` `{ "lat", "lng" }`; `POST /driver/trips/:id/marks` `{ "studentId", "event", "stopId"? }` (`boarded`, `dropped` or `absent`); `POST /driver/trips/:id/delay` `{ "minutes", "reason" }`; `POST /driver/trips/:id/end` (`transport.liveBus`) |
| `LeaveRepository.forStudent` | `GET /students/:studentId/leave` → leave[] (all of leave: feature `attendance.leave`) |
| `apply` | `POST /leave` `{ "studentId", "from", "to", "reason", "halfDay"?, "note"?, "fileIds"? }` → leave; `PUT /leave/:id` the same body while it waits; `POST /leave/:id/withdraw` |
| a class's leave | `GET /classes/:id/leave` → what waits, for the class's staff; `POST /leave/:id/review` `{ "status", "note"? }` |
| `RequestsRepository` | `GET /requests` → every request the school's steps send this member of staff (`approvals.inApp`); `POST /requests/:id/decision` `{ "decision": "approve" \| "reject", "note"?, "step"? }` |
| `GalleryRepository.all` | `GET /gallery` → album[] (shared albums; a photo's `url` lasts five minutes, a video's an hour, and `video` says which it is; those with a child without photo consent are left out; `downloads` says whether it may be saved). Someone who adds to the gallery also gets the albums being made (`shared: false`) for the classes they work with, with `mayAdd` and `mayShare`; `GET /albums` and `GET /albums/:id/photos` read them an album at a time; `POST /photos/:fileId/report` `{ "reason" }` |
| `GalleryRepository.create` / `share` / `tag` | `POST /albums` `{ "title", "classId"? }` → `{ id }` (`gallery.write`; the whole school needs `gallery.publish`); `POST /albums/:id/publish` `{ "published" }` (`gallery.publish`); `POST /photos/:fileId/tags` `{ "studentIds" }`. Photos and videos go up as files of the kind `gallery` (videos with the feature `gallery.videos`, up to `gallery.videoMb`) |
| phones | `POST /devices` `{ "token", "platform", "appVersion"? }` after sign-in, `DELETE /devices/:token` at sign-out |
| files | `POST /v1/files` `{ "kind", "ownerId", "name", "mime", "bytes" }` → `{ "fileId", "upload": { "url", "method", "headers" } }`; PUT the bytes to `url`; `POST /v1/files/:id/done`. Homework hand-in: kind `homework_submission`, owner `<homeworkId>:<studentId>`, then `POST /homework/:id/submissions` `{ "studentId", "fileIds" }` |
| `NotificationRepository.forUser` | `GET /users/:userId/notifications` → notification[] |
| `dismiss` / `restore` | `POST /notifications/:id/dismiss` `{}`; `POST /notifications/:id/restore` `{}` undoes it |
| `markRead` | `POST /notifications/:id/read` `{}` (the one the person opened) |
| `markAllRead` | `POST /users/:userId/notifications/read` `{}` |
| `AssistantRepository.ask` (planned, not built) | `POST /users/:userId/assistant` `{ "prompt", "history": [{ "role", "text" }] }` → `{ "text", "suggestions"?, "route"? }` |

## School life (`SchoolLifeRepository`)

Staff attendance and leave, the service book and payslips, forms, the class diary, parent-teacher meetings, leave early and pick-up, invited visitors and certificates. Each answers 423 when the school does not have its module, or the feature named here.

| Method | Call |
| --- | --- |
| `staffDay` | `GET /staff/me` → `{ today, closed, checkIn, checkOut, late, early, status, leave: { typeName, half }?, canCheckIn, why, window: { from, until, lateAfter }, needsPlace, balances: [{ type, name, allowance, carried, adjusted, used, pending, available? }], requests: [...], types: [{ key, name, halfDays }] }` (staff only; `balances`, `requests` and `types` are empty without the feature `staffAttendance.leave`) |
| `checkIn` / `checkOut` | `POST /staff/check-in` `{ lat?, lng?, accuracy? }` (location needed when `needsPlace`), `POST /staff/check-out` `{}` → the day again; 409 with the reason outside the window, on a closed day, on leave or too far away |
| `askLeave` / `withdrawLeave` | `POST /staff/leave` `{ type, from, to, halfDay: am\|pm\|null, reason }`; `POST /staff/leave/:id/withdraw` (only while it waits; feature `staffAttendance.leave`) |
| `serviceBook` | `GET /staff/service` → the person's own service book (feature `people.serviceBook`) |
| `payslips` | `GET /payslips`; `GET /payslips/:id.pdf`; `POST /payslips/:id/link` → `{ "url" }` (the person's own paid slips; feature `payroll.appSlips`) |
| forms | `GET /forms` → the forms this person is asked to fill in; `POST /forms/:id` `{ "answers": { "<field>": … }, "studentId"? }` (feature `school.forms`) |
| `diary` / `acknowledge` | `GET /diary/student/:studentId` → `[{ id, date, kind, kindName, subject, text, files, remark, by, acknowledged, needsAck }]`; `POST /diary/:id/ack` `{ studentId }` |
| teacher diary | `GET /diary/classes` → `{ classes: [{ classId, className, classTeacher, subjects }], kinds: [{ key, name }] }`; `GET /diary?classId=`; `POST /diary` `{ classId, date, kind, subjectId, text, fileIds, remarks: [{ studentId, text }] }`; `PUT /diary/:id` the same body; `DELETE /diary/:id` |
| `meetings` / `book` / `cancelBooking` | `GET /meetings` → meetings with `children[].teachers[]` (`booked`, `slots`), `canBook`, `canCancel`; `POST /meetings/book` `{ slotId, studentId, mode? }`; `POST /meetings/slots/:id/cancel` |
| teacher meetings | `GET /meetings/mine`; `PATCH /meetings/slots/:id` `{ closed?, link? }` (closing a booked time cancels it and tells the family) |
| `gatePasses` | `GET /gate-pass` → `{ code, passes, people }` (parents); `POST /gate-pass` `{ studentId, leaveAt, reason, pickupId?, collector, returns }`; `POST /gate-pass/:id/consent` `{ yes }`; `POST /gate-pass/:id/cancel`; `POST /pickup-people` `{ studentIds, name, relation, phone }`; `DELETE /pickup-people/:id`. Leaving early is the feature `visitors.gatePass`, who collects `visitors.pickup`: without one, its part of the answer is empty and its writes answer 423 |
| `invites` | `GET /visitors` → `{ visitors, purposes }` (staff); `POST /visitors` `{ name, phone, purpose, expectedOn }`; `POST /visitors/:id/cancel` (feature `visitors.invites`) |
| `certificates` | `GET /certificates` → `{ types: [{ key, name, fee, leaving, held, duplicates, duplicateFee }], certificates }` (parents); `POST /certificates` `{ type, studentId, purpose, duplicate?, leaving? }`; `GET /certificates/:id/certificate.pdf`; `POST /certificates/:id/cancel`; `POST /certificates/:id/link` → `{ url }` (the issued PDF, ten minutes) |

## Early years (`EarlyYearsRepository`)

The syllabus, the daily report, progress cards, health, daycare, the menu and handing children over. Each is a module (or a
feature) of its own: a school without it answers 423. A teacher reaches the classes the school lets them work with, a family its
own children. Every `files` entry is `{ id, name, url }`, `url` a short-lived address the app shows the picture from.

| Call | Route |
| --- | --- |
| this week's topics (teacher) | `GET /syllabus/week?classId=` → `{ from, to, states: [{ key, name, means }], topics: [{ id, classId, className, subjectName, unit, title, detail, from, to, state, stateName, means, late, note, files }] }`; `POST /syllabus/:id/mark` `{ state, note, fileIds }` |
| what a child learns (family) | `GET /syllabus/student/:id` → `{ from, to, topics: [{ id, subject, unit, title, detail, note, done, files }] }` |
| the class's daily report (teacher) | `GET /daily/class?classId=&date=` → `{ items: [{ key, name, kind, choices }], students: [{ studentId, name, present, values, note, files, alerts, sentAt }], sendAt }`; `PUT /daily/class` `{ classId, date, rows: [{ studentId, values, note, fileIds }] }`; `POST /daily/class/send` `{ classId, date }` → `{ sent }` |
| a child's days (family) | `GET /daily/student/:id` → `{ days: [{ date, sentAt, by, items: [{ name, value }], note, files }] }` |
| progress cards (teacher) | `GET /progress/class?classId=&termId=` → `{ terms, termId, skills, levels, childAsks, students: [{ studentId, name, ratings, remark, child, observations, sentAt }] }`; `PUT /progress/class` `{ classId, termId, rows }` |
| teachers' notes | `GET /progress/notes?classId=&studentId=`; `POST /progress/notes` `{ studentId, on, skill, text, fileIds, onCard }` |
| a child's cards (family) | `GET /progress/student/:id` → `{ cards }`; `POST /progress/student/:id/answers` `{ termId, answers }`; `POST /progress/student/:id/link?termId=` → `{ url }` (the card as a PDF, for ten minutes) |
| health of the classes (teacher) | `GET /health/class?classId=` → `{ canWrite, notes, medicine, accidents }`; `POST /health/medicine/:id/give` `{ time, note }`; `POST /health/accidents` `{ studentId, at, place, what, done, fileIds }` |
| a child's health (family) | `GET /health/student/:id` → `{ parts, canAsk, kinds, notes, medicine, accidents, checkups }`; `POST /health/notes`; `POST /health/medicine`; `POST /health/medicine/:id/answer` `{ yes, note }`; `POST /health/accidents/:id/read` |
| daycare today (teacher) | `GET /daycare/day`; `POST /daycare/day/:studentId/:way` (`in` or `out`, at the school's own time) |
| a child's daycare (family) | `GET /daycare/student/:id` → `{ plans, canAsk, bookings, days }`; `POST /daycare/bookings` `{ studentId, plan, from, to, days, note }`; `DELETE /daycare/bookings/:id` |
| the week's menu | `GET /menu` → `{ from, meals: [{ key, name }], days: [{ date, open, meals }] }` |
| handing over (teacher) | `GET /handover` → `[{ classId, className, needCode, namedOnly, students: [{ studentId, name, photoUrl, collected, people }] }]`; `GET /handover/code/:code`; `POST /handover` `{ studentId, pickupId, name, code }` |

## Live updates, push, payments and the bus

**Live updates.** `GET /stream` is one server-sent event stream per open app (`core/services/live_stream.dart`): `chat.message`, `chat.typing`, `chat.read`, `notification`, `bus.position`, `bus.trip` and `config`. The app refetches what an event names. A stream ends with its token, and five per person may be open.

**Push.** `PushService` (`lib/core/services/push_service.dart`) registers the phone with `POST /devices` once the school has connected Firebase Cloud Messaging in the console (Integrations) and the build workflow put its files into the school's build; a build without them gets no push. Tapping a push opens the `route` stored on its notification; the in-app list is `NotificationRepository`.

**Payments.** `FeeRepository.pay` asks for an order (`POST /fees/:installmentId/order`), opens the provider's checkout that the school's payment provider in the Hub returned, and asks `GET /orders/:orderId` until it is settled (`fees.onlinePayment`). A school paid on its own UPI ID has no provider to answer: the family sends the payment's 12-digit number, the bill shows as being checked (it cannot be paid again meanwhile), and the receipt comes when the office confirms it.

**The bus.** The driver's phone sends its position over a WebSocket, `/v1/live` (at most every 5 seconds, and once a minute from a bus standing still, or it would drop off the map), and by `POST /driver/trips/:id/position` whenever that line is down (older apps always do). Families receive it on the live stream (`GET /v1/f/stream`), at most every 15 seconds, and `TransportRepository.forStudent` is the snapshot (route, stops, driver, the bus's ETA when it is live). The school's office has the same socket on Transport → Live bus and gets every move. Who sees the bus is two settings, `transport.families` and `transport.officeLive`; with neither, the position is not kept and the driver's phone does not share it.

The first message on `/v1/live` says who is calling, within 10 seconds: `{ "type": "hello", "school", "token" }`, with `"watch": "buses"` for the office. Then:

| Who | Sends | Gets |
| --- | --- | --- |
| the driver | `{ "type": "position", "trip", "lat", "lng" }` | `{ "type": "sent", "status" }`: what the same `POST` would have answered |
| the office (`transport.read`) | nothing | `{ "type": "ready" }`, `{ "type": "bus.position", "data": { "routeId", "lat", "lng", "at" } }`, `{ "type": "bus.trip", "data" }` |

A refusal is `{ "type": "refused", "status" }`, the HTTP status it stands for (401: renew the token and come back; 403: not theirs to see), and the socket closes with 4000 + that status. Go by the message: a proxy in front may drop the closing code, as Render's does. The checks are the HTTP routes' own (`apps/api/src/school/live-socket.ts`).
