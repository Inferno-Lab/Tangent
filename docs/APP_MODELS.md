# The app's data shapes

The JSON the family API (`/v1/f/*`) answers and the app's models (`lib/data/models`) read: field names, enum values and how a
few values are worked out on the phone. The app has no data of its own; everything comes from the school
(`docs/API_CONTRACT.md` for the routes, `docs/test-school.md` for the school the tests read).

## Computed fee status

`Installment.paid` is stored. The badge is not. `moneyStatus` returns:

- `paid` when `paid` is true
- `overdue` when unpaid and the due date is before today
- `due` when unpaid and the due date is today or within 21 days
- `upcoming` otherwise

## Enums (JSON values)

- Role: `student`, `parent`, `teacher`, `driver`
- Attendance: `present`, `absent`, `late`, `holiday` (the server may also send `half_day`, read as present, and `leave`, read as absent; `label` has the school's own word)
- Period kind: `class`, `break`, `recess`
- Homework status: `pending`, `submitted`, `graded`, `returned` (sent back to do again)
- Exam status: `upcoming`, `completed`
- Leave: `pending`, `approved`, `rejected`, `withdrawn`
- RSVP: `going`, `maybe`, `cant`

## Relationships

- `users.studentId` → `students.id`
- `users.teacherId` → `teachers.id`
- `users.childIds[]` → `students.id`
- `students.classId` → `classes.id`
- `classes.classTeacherId` → class teacher
- `attendance.studentId` → `students.id`
- `timetable.classId` → `classes.id`; each period's `teacherId` → `teachers.id`
- `homework.classId` → `classes.id`; `submissions[].studentId` → `students.id`
- `exams.classId` → `classes.id`
- `results.examId` + `results.studentId`
- `fees.studentId` → `students.id`; `installments[].id` is the payment key
- `events.rsvps[].userId` → `users.id`
- `chat_threads.participantIds[]` → `users.id`; `messages.threadId` → `chat_threads.id`
- `library_books.borrowedBy` → `students.id` when borrowed
- `transport.studentId` → `students.id`
- `leave_requests.studentId` → `students.id`
- `notifications.userId` → `users.id`; `route` is an in-app path

## Field notes

**User:** `id`, `role`, `name`, `email`, `phone`, `avatarUrl`, `password` (always empty: the server never sends one), `childIds`, `permissions[]`, `hasPin`, optional `studentId`, optional `teacherId`.

**Student:** `id`, `userId`, `name`, `classId`, `rollNo`, `dob`, `bloodGroup`, `house`, `avatarUrl`, `guardianName`, `guardianPhone`, `address`, `admissionNo`, `nameLocal` (the name in the school's own script), and optional `fields` (the school's own fields it shows in the app, label → value; `{}` when none).

**Class:** `id`, `name`, `section`, `classTeacherId`, `room`, `studentIds`, `medium`.

**Teacher:** `id`, optional `userId`, `name`, `subject`, `email`, `phone`, `avatarUrl`, `classIds`.

**Attendance day:** `studentId`, `date`, `status`, optional `label`.

**Attendance standing:** `terms[]` (`name`, `present`, `workingDays`), `workingDays`, `present`, `pct`, `minPct` (0: no minimum), `short`, `excused`, `request` (`status`, `note`), `canAsk`.

**Timetable day:** `classId`, `day` (a key of the school's cycle: `mon`…`sun`, or its own days such as `d1`), `periods[]` of `id`, `subject`, optional `teacherId`, `start`, `end`, `room`, `kind`, `covering` (someone else takes it today).

**Homework:** `id`, `classId`, `subject`, `title`, `description`, `assignedOn`, `dueOn`, `teacherId`, `maxMarks`, `graded` (false: checked, with no marks), optional `breakName` (holiday homework), `attachments[]`, `files[]` (`id`, `name`), `submissions[]` (`studentId`, `status`, optional `submittedAt`, `fileName`, `marks`, `grade`, `feedback`, `returnNote`, `answer`).

**Exam:** `id`, `name`, `classId`, `startDate`, `endDate`, `status`, `subjects[]`, `papers[]` (`subject`, `subjectName`, optional `date`, `startsAt`, `endsAt`, `room`, `maxMarks`).

**Result:** `id`, `examId`, `studentId`, `overallPercent`, `grade`, `rank`, `totalStudents`, `subjects[]` (`subject`, `marks` (null when absent or graded without marks), `maxMarks`, `grade`, `absent`, `recheck`, `reevaluation`), `trend[]` (`label`, `percent`), optional `recheckUntil`, `recheckFee`, `reevaluation`, `reevaluationFee`.

**Year result:** `yearId`, `year`, `pct`, `grade`, `gpa`, `outcome`, `outcomeName`, `attendancePct`, `remark`, `subjects[]` with their parts, `terms[]`, `termPcts`, `areaList[]` and `areas` (what the report rates beside the marks). **Report areas** (a teacher rating a class): `className`, `terms[]`, `areas[]` (`key`, `name`, `group`, `scale[]`), `releasedAt`, `students[]`.

**Fee account:** `studentId`, `academicYear`, `installments[]` (`id`, `title`, `amount`, `dueDate`, `paid`, `balance`, `full`, `concession`, optional `paidOn`, `method`, `reference`, and `check` (`status`, `utr`, `note`: a UPI payment the office is checking)), `receipts[]` (`id`, `installmentId`, `title`, `amount`, `paidOn`, `method`, `reference`, `number`, `lines[]` of `title`, `student`, `amount`).

**Notice:** `id`, `title`, `body`, `category` (a key of the school's own list), `audience`, `pinned`, `date`, `author`, `attachments[]`, `files[]`, `needsAck`, `acked`, optional `number` (a numbered circular).

**Event:** `id`, `title`, `description`, `date`, `time`, `venue`, `category`, `imageUrl`, `rsvps[]` (`userId`, `status`), `needsRsvp`, optional `rsvpBy`.

**Chat thread:** `id`, `title`, `subtitle`, `avatarUrl`, `participantIds[]`, `online`.

**Message:** `id`, `threadId`, `senderId`, `text`, `sentAt`, `read`, `files[]`.

**Library book:** `id`, `title`, `author`, `category`, `isbn`, `available`, `coverUrl`, `fine`, `overdueDays`, `waiting`, optional `borrowedBy`, `dueDate`, `loanId`, `renewalsLeft`. **Past loan:** `id`, `title`, `borrowedBy`, `issuedOn`, `returnedOn`, `fine`. **Hold:** `id`, `bookId`, `title`, `studentId`, `ready`.

**Transport:** `studentId`, `routeName`, `busNumber`, `etaMinutes`, `progress`, `driverName`, `call` (`name`, `phone`: who a family may ring, never the driver's own number unless the school says so), `running`, `live`, `lastSeen`, `rides`, `stops[]` (`name`, `time`, `reached`, `isMine`).

**Leave:** `id`, `studentId`, `from`, `to`, `reason`, `status`, `appliedOn`, optional `reviewedBy`, `reviewNote`, `note`, `files[]` (`id`, `name`). **Waiting request** (a member of staff's to answer): `id`, `kind`, `title`, `subtitle`, `from`, `note`, `files[]`, optional `step`.

**Gallery album:** `id`, `title`, `date`, `blurb`, `yearLabel`, `photos[]` (`id`, `url`, `thumbUrl`, `caption`, `tagged[]`).

**Notification:** `id`, `userId`, `title`, `body`, `type`, `date`, `read`, `route`.

**School:** `name`, `tagline`, `address`, `phone`, `email`, `website`, `principal`, `founded`, `officeHours`, `termStart`, `about`.

**The driver's day** (`driver.dart`): routes with `stops[]` and their riders, `trips[]`, `marks[]`, `sessions[]` (the runs of the day, each `in` or `out`) and `papersDue[]`.

**School life** (`school_life.dart`): the staff member's own day with leave balances and requests, the diary, parent-teacher meetings, gate passes and pick-up people, visitors a family expects, certificates, subject options, the service book, payslips and corrections.

Avatars and photos are short-lived links to the school's file store. The app falls back to initials when there is no picture or no connection.
