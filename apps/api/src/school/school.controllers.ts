import { Body, Controller, Delete, Get, Header, HttpCode, Param, Patch, Post, Put, Query, Res } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { ChequeResult, CreditPayBack, ReceiptCreate, type FeeCredit, type ReceiptDone, ConcessionPut, type ConcessionRow,
  schoolToday, tx, SchoolSettingsPatch, type SchoolSettingsView, StudentLeaveInput, REGISTER_PARTS, RoomSave, RoomBookingCreate, PeriodTimesPut, type RoomRow, type RoomDay, type PeriodTimesRow, type CoverRow, type LessonOn,
  APPROVAL_KINDS, ApprovalDecision, AssignFee, FeeHeadsPut, AttendanceDayPut, PeriodMarksPut, CoverRequest, TimetableGenerate, SlotCreate, WaiverRequest, ReceiptCancel, IsoDate, MessageRequest, NoticeCreate, PaymentCreate, SlotPatch, StudentCreate, StudentImport, StudentPatch, SiblingLink, GuardiansPut, StudentQuery, StudentFilter,
  type ApprovalRow, type AttendanceDay, type AttendanceWeekPoint, type PeriodRoll, type AuditRow, type ClassInfo, type ContactReveal, type DashboardData, type FeeHead, type FeeSummary, type ImportResult, type InvoiceRow, type InvoiceDetail,
  type NoticeRow, type SearchHit, type SettingsResponse, type ShellData, type GuardianRow, type StudentDetail, type StudentRow, type StudentSummary, type StudentViews, type TeacherLoad, type TeacherOption, type TimetableView, type WeekOf, type Paged,
} from '@tangent/contracts';
import { MODULES, activeModules, maySeeSettings } from '@tangent/config-engine';
import { fileName, ownKind, templateXlsx } from '@tangent/db';
import { z } from 'zod';
import { ZodPipe, asXlsx, forbidden } from '@tangent/nest-kit';
import { Core, CurrentUser, Require, RequireModule } from '../auth/guards.js';
import { NoTenant, Tenant, type AuthedUser, type TenantCtx } from '../tenancy/tenant.js';
import { ApprovalsService } from './approvals.service.js';
import { AttendanceService } from './attendance.service.js';
import { DashboardService } from './dashboard.service.js';
import { FeesService } from './fees.service.js';
import { StudentsService } from './students.service.js';
import { NoticesService } from './notices.service.js';
import { AuditService, Messenger, SettingsService, classScope, maySee } from './support.js';
import { TimetableService } from './timetable.service.js';

const DayQuery = z.object({ classId: z.string().min(1), date: IsoDate, part: z.enum(REGISTER_PARTS).optional() });
const InvoiceQuery = z.object({ studentId: z.string().min(1) });
const NoticeEdit = NoticeCreate.and(z.object({ tellAgain: z.boolean().default(false) }));
const ListApprovals = z.object({ view: z.enum(['waiting', 'sent', 'decided']).default('waiting'), kind: z.enum(APPROVAL_KINDS).optional() });
const ClassQuery = z.object({ classId: z.string().min(1) });
const DashQuery = z.object({ days: z.coerce.number().int().min(1).max(30).default(6) });
const SearchQuery = z.object({ q: z.string().max(80).default('') });
const IdsQuery = z.object({ ids: z.string().optional() });
const Summ = StudentFilter;
const CoverDay = z.object({ slotId: z.string().min(1), date: IsoDate });
const CoversQuery = z.object({ teacherId: z.string().optional(), date: IsoDate.optional() });
const LessonsOnQuery = z.object({ teacherId: z.string().min(1), date: IsoDate });

@Controller('v1/classes')
@Core()
export class ClassesController {
  constructor(private readonly tt: TimetableService) {}

  @Get() @Require('students.read')
  async list(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser): Promise<ClassInfo[]> {
    const scope = await classScope(t, u);
    return (await this.tt.classes(t)).filter((c) => !scope || scope.includes(c.id));
  }
}

@Controller('v1/students')
@Core()
export class StudentsController {
  constructor(private readonly students: StudentsService) {}

  @Get() @Require('students.read')
  async list(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Query(new ZodPipe(StudentQuery)) q: StudentQuery): Promise<Paged<StudentRow>> {
    return this.students.list(t, q, await classScope(t, u), u.permissions);
  }

  @Get('summary') @Require('students.read')
  async summary(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Query(new ZodPipe(Summ)) q: z.infer<typeof Summ>): Promise<StudentSummary> {
    return this.students.summary(t, q, await classScope(t, u), u.permissions);
  }

  @Get('views') @Require('students.read')
  async views(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser): Promise<StudentViews> {
    return this.students.views(t, u.id, await classScope(t, u), u.permissions);
  }

  @Get('export') @Require('students.read')
  async export(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Query(new ZodPipe(IdsQuery)) q: z.infer<typeof IdsQuery>, @Res({ passthrough: true }) reply: FastifyReply): Promise<Buffer> {
    asXlsx(reply, fileName(tx('Students'), schoolToday()));
    return this.students.exportSheet(t, q.ids ? q.ids.split(',').slice(0, 500) : null, await classScope(t, u), u.permissions);
  }

  @Post() @Require('students.write')
  create(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(StudentCreate)) body: StudentCreate): Promise<StudentDetail> {
    return this.students.create(t, body, u);
  }

  /** The students sheet to fill (the import engine's template: columns, an example row, dropdowns). */
  @Get('template') @Require('students.write') @Header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  async template(@Tenant() t: TenantCtx): Promise<Buffer> {
    return templateXlsx((await ownKind(t.pool, 'students'))!);
  }

  @Post('import') @HttpCode(200) @Require('students.write')
  import(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(StudentImport)) body: StudentImport): Promise<ImportResult> {
    return this.students.importCsv(t, body.csv, u);
  }

  @Post('message') @HttpCode(200) @Require('students.read')
  async message(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(MessageRequest)) body: MessageRequest): Promise<{ sent: number }> {
    return this.students.message(t, body, u, await classScope(t, u));
  }

  @Patch(':id') @Require('students.write')
  update(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(StudentPatch)) body: StudentPatch): Promise<StudentDetail> {
    return this.students.update(t, id, body, u);
  }

  // A brother or sister whose guardians are kept apart from this student's, linked by hand (both ways).
  @Post(':id/siblings') @HttpCode(200) @Require('students.write')
  async linkSibling(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(SiblingLink)) b: SiblingLink): Promise<StudentDetail['siblings']> {
    const scope = await classScope(t, u);
    await this.students.mayOpen(t, scope, id);
    await this.students.mayOpen(t, scope, b.otherId);
    return this.students.linkSibling(t, u, id, b.otherId);
  }

  @Delete(':id/siblings/:otherId') @Require('students.write')
  async unlinkSibling(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Param('otherId') otherId: string): Promise<StudentDetail['siblings']> {
    await this.students.mayOpen(t, await classScope(t, u), id);
    return this.students.unlinkSibling(t, u, id, otherId);
  }

  @Put(':id/guardians') @Require('students.write')
  guardians(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(GuardiansPut)) body: GuardiansPut): Promise<GuardianRow[]> {
    return this.students.setGuardians(t, id, body, u);
  }

  // Leave the office records itself (approved at once; the roll call starts with it).
  @Post(':id/leave') @Require('students.write')
  recordLeave(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(StudentLeaveInput)) body: StudentLeaveInput): Promise<{ id: string }> {
    return this.students.recordLeave(t, id, body, u);
  }

  @Post(':id/app-account') @HttpCode(200) @Require('students.write')
  studentAccount(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(z.object({ phone: z.string().max(20).optional(), email: z.string().email().max(120).optional() }))) b: { phone?: string; email?: string }): Promise<{ sent: boolean }> {
    return this.students.studentAccount(t, u, id, b);
  }

  @Post('invite') @HttpCode(200) @Require('students.write')
  invite(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(z.object({ ids: z.array(z.string()).min(1).max(500) }))) body: { ids: string[] }): Promise<{ sent: number }> {
    return this.students.invite(t, body.ids, u);
  }

  @Post('assign-fee') @HttpCode(200) @Require('fees.collect') @RequireModule('fees')
  assignFee(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(AssignFee)) body: AssignFee): Promise<{ created: number }> {
    return this.students.assignFee(t, body, u);
  }

  @Get(':id') @Require('students.read')
  async detail(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string): Promise<StudentDetail> {
    await this.students.mayOpen(t, await classScope(t, u), id);
    return this.students.detail(t, id, u.permissions);
  }

  @Post(':id/reveal') @HttpCode(200) @Require('students.contacts')
  async reveal(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string): Promise<ContactReveal> {
    await this.students.mayOpen(t, await classScope(t, u), id);
    return this.students.reveal(t, id, u);
  }
}

@Controller('v1/attendance')
@RequireModule('attendance')
export class AttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  @Get('day') @Require('attendance.read')
  async day(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Query(new ZodPipe(DayQuery)) q: z.infer<typeof DayQuery>): Promise<AttendanceDay> {
    await maySee(t, u, q.classId);
    return this.attendance.day(t, q.classId, q.date, q.part, u);
  }

  // Whoever approves requests corrects a saved roll without attendance.mark: the service says who may save what.
  @Put('day') @Require('attendance.read')
  put(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(AttendanceDayPut)) body: AttendanceDayPut): Promise<AttendanceDay> {
    return this.attendance.put(t, u, body);
  }

  @Get('periods') @RequireModule('attendance.periodWise') @Require('attendance.read')
  async periods(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Query(new ZodPipe(DayQuery)) q: z.infer<typeof DayQuery>): Promise<PeriodRoll> {
    await maySee(t, u, q.classId);
    return this.attendance.periods(t, u, q.classId, q.date);
  }

  @Put('periods') @RequireModule('attendance.periodWise') @Require('attendance.read')
  putPeriod(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(PeriodMarksPut)) body: PeriodMarksPut): Promise<PeriodRoll> {
    return this.attendance.putPeriod(t, u, body);
  }

  @Get('week') @Require('attendance.read')
  async week(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser): Promise<AttendanceWeekPoint[]> {
    return this.attendance.week(t, 6, await classScope(t, u));
  }

  // Reminding every class that has not marked is the office's: it is for whoever sees every class.
  @Post('remind') @HttpCode(200) @Require('attendance.read', 'classes.all')
  remind(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser): Promise<{ sent: number; classes: string[] }> {
    return this.attendance.remind(t, u);
  }
}

@Controller('v1/fees')
@RequireModule('fees')
export class FeesController {
  constructor(private readonly fees: FeesService) {}

  @Get('summary') @Require('fees.read')
  summary(@Tenant() t: TenantCtx, @Query(new ZodPipe(z.object({ period: z.enum(['month', 'term', 'year']).default('month') }))) q: { period: 'month' | 'term' | 'year' }): Promise<FeeSummary> {
    return this.fees.summary(t, 6, q.period);
  }

  @Get('heads') @Require('fees.read')
  heads(@Tenant() t: TenantCtx): Promise<FeeHead[]> {
    return this.fees.heads(t);
  }

  @Put('heads') @Require('fees.setup')
  setHeads(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(FeeHeadsPut)) body: FeeHeadsPut): Promise<FeeHead[]> {
    return this.fees.setHeads(t, body, u);
  }

  @Get('invoices') @Require('fees.read')
  invoices(@Tenant() t: TenantCtx, @Query(new ZodPipe(InvoiceQuery)) q: z.infer<typeof InvoiceQuery>): Promise<InvoiceRow[]> {
    return this.fees.invoices(t, q.studentId);
  }

  @Post('receipts') @HttpCode(200) @Require('fees.collect')
  receipt(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(ReceiptCreate)) body: ReceiptCreate): Promise<ReceiptDone> {
    return this.fees.receipt(t, u, body);
  }

  @Get('family') @Require('fees.read')
  family(@Tenant() t: TenantCtx, @Query(new ZodPipe(InvoiceQuery)) q: z.infer<typeof InvoiceQuery>) {
    return this.fees.family(t, q.studentId);
  }

  @Get('credit') @Require('fees.read')
  credit(@Tenant() t: TenantCtx, @Query(new ZodPipe(InvoiceQuery)) q: z.infer<typeof InvoiceQuery>): Promise<FeeCredit> {
    return this.fees.credit(t, q.studentId);
  }

  // Credit is paid back by someone who may refund.
  @Post('credit/:studentId/pay-back') @HttpCode(200) @Require('fees.refund')
  payBack(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('studentId') id: string, @Body(new ZodPipe(CreditPayBack)) body: CreditPayBack): Promise<FeeCredit> {
    return this.fees.payBack(t, u, id, body);
  }

  // A cheque is cleared or bounced by whoever banks the school's money: someone who may refund.
  @Post('receipts/:no/cheque') @HttpCode(204) @Require('fees.refund')
  cheque(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('no') no: string, @Body(new ZodPipe(ChequeResult)) body: ChequeResult): Promise<void> {
    return this.fees.cheque(t, u, no, body);
  }

  @Get('concessions') @RequireModule('fees.concessions') @Require('fees.read')
  concessions(@Tenant() t: TenantCtx, @Query(new ZodPipe(InvoiceQuery)) q: z.infer<typeof InvoiceQuery>): Promise<ConcessionRow[]> {
    return this.fees.concessions(t, q.studentId);
  }

  @Put('concessions') @RequireModule('fees.concessions') @Require('fees.waive')
  giveConcession(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(ConcessionPut)) body: ConcessionPut): Promise<ConcessionRow[]> {
    return this.fees.giveConcession(t, u, body);
  }

  @Get('invoice/:id') @Require('fees.read')
  invoice(@Tenant() t: TenantCtx, @Param('id') id: string): Promise<InvoiceDetail> {
    return this.fees.invoice(t, id);
  }

  @Post('invoice/:id/waive') @HttpCode(200) @Require('fees.collect')
  waive(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(WaiverRequest)) body: WaiverRequest): Promise<InvoiceDetail> {
    return this.fees.requestWaiver(t, u, id, body);
  }

  @Post('receipts/:id/cancel') @HttpCode(200) @Require('fees.collect')
  cancelReceipt(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(ReceiptCancel)) body: ReceiptCancel): Promise<InvoiceDetail> {
    return this.fees.requestReceiptCancel(t, u, id, body);
  }

  @Post('payments') @HttpCode(200) @Require('fees.collect')
  async pay(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(PaymentCreate)) body: PaymentCreate): Promise<{ receiptNo: string; amount: number; outstanding: number }> {
    await this.fees.checkMethod(t, body.method);
    return this.fees.pay(t, u, body);
  }

  @Post('reminders') @RequireModule('fees.reminders') @HttpCode(200) @Require('fees.read')
  remind(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(z.object({ ids: z.array(z.string()).min(1).max(500).optional(), overdue: z.literal(true).optional() }).refine((b) => !!b.ids !== !!b.overdue, 'Name the students, or every overdue family'))) body: { ids?: string[]; overdue?: true }): Promise<{ sent: number }> {
    return this.fees.remind(t, u, body.overdue ? 'overdue' : body.ids!);
  }
}

@Controller('v1')
@Core()
export class ApprovalsController {
  constructor(private readonly approvals: ApprovalsService) {}

  @Get('needs-you') @Require('approvals.read')
  needsYou(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser): Promise<ApprovalRow[]> {
    return this.approvals.needsYou(t, u);
  }

  @Get('approvals') @Require('approvals.read')
  list(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Query(new ZodPipe(ListApprovals)) q: z.infer<typeof ListApprovals>): Promise<ApprovalRow[]> {
    return this.approvals.list(t, u, q.view, q.kind);
  }

  // Who may take a request's step is the school's steps (ApprovalsService.takes): a step can name a role without approvals.decide.
  @Post('approvals/:id/decision') @HttpCode(200) @Require('approvals.read')
  decide(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(ApprovalDecision)) body: ApprovalDecision): Promise<ApprovalRow> {
    return this.approvals.decide(t, u, id, body);
  }

}

@Controller('v1/notices')
@RequireModule('notices')
export class NoticesController {
  constructor(private readonly notices: NoticesService) {}

  @Get() @Require('notices.read')
  list(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser): Promise<NoticeRow[]> {
    return this.notices.list(t, u);
  }

  @Post() @Require('notices.write')
  create(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(NoticeCreate)) body: NoticeCreate): Promise<NoticeRow> {
    return this.notices.create(t, u, body);
  }

  @Put(':id') @Require('notices.write')
  update(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(NoticeEdit)) body: z.infer<typeof NoticeEdit>): Promise<NoticeRow> {
    return this.notices.update(t, u, id, body);
  }

  @Delete(':id') @HttpCode(204) @Require('notices.write')
  async remove(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string): Promise<void> {
    await this.notices.remove(t, u, id);
  }

  /** How many families opened it, class by class (the classes this person sees). */
  @Get(':id/by-class') @Require('notices.read')
  async byClass(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string) {
    return this.notices.byClass(t, id, await classScope(t, u));
  }

  /** Who has not acknowledged a notice that asked for it, to remind them. */
  @Get(':id/not-acknowledged') @Require('notices.read')
  async notAcked(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string) {
    return this.notices.notAcked(t, id, await classScope(t, u));
  }

  /** Reminds them (the people this person sees). */
  @Post(':id/remind') @HttpCode(200) @Require('notices.write')
  async remindAck(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string) {
    return this.notices.remindAck(t, u, id, await classScope(t, u));
  }
}

@Controller('v1/timetable')
@RequireModule('timetable')
export class TimetableController {
  constructor(private readonly tt: TimetableService) {}

  @Get() @Require('timetable.read')
  view(@Tenant() t: TenantCtx, @Query(new ZodPipe(ClassQuery)) q: z.infer<typeof ClassQuery>): Promise<TimetableView> {
    return this.tt.view(t, q.classId);
  }

  @Get('loads') @Require('timetable.read')
  loads(@Tenant() t: TenantCtx, @Query(new ZodPipe(ClassQuery)) q: z.infer<typeof ClassQuery>): Promise<TeacherLoad[]> {
    return this.tt.loads(t, q.classId);
  }

  @Get('teachers') @Require('timetable.read')
  teachers(@Tenant() t: TenantCtx, @Query(new ZodPipe(z.object({ slotId: z.string().min(1) }))) q: { slotId: string }): Promise<TeacherOption[]> {
    return this.tt.teachers(t, q.slotId);
  }

  @Get('week') @Require('timetable.read')
  week(@Tenant() t: TenantCtx, @Query(new ZodPipe(z.object({ teacherId: z.string().optional(), room: z.string().max(20).optional() }).refine((q) => !!q.teacherId !== !!q.room, 'Name a teacher or a room'))) q: { teacherId?: string; room?: string }): Promise<WeekOf> {
    return this.tt.weekOf(t, q);
  }

  @Get('rooms') @Require('timetable.read')
  rooms(@Tenant() t: TenantCtx): Promise<string[]> {
    return this.tt.rooms(t);
  }

  // The school's rooms (Timetable → Rooms) and their bookings.
  @Get('room-list') @RequireModule('timetable.rooms') @Require('timetable.read')
  roomList(@Tenant() t: TenantCtx): Promise<RoomRow[]> { return this.tt.roomList(t); }

  @Post('room-list') @RequireModule('timetable.rooms') @Require('timetable.edit')
  addRoom(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(RoomSave)) b: RoomSave): Promise<RoomRow[]> { return this.tt.saveRoom(t, u, null, b); }

  @Put('room-list/:id') @RequireModule('timetable.rooms') @Require('timetable.edit')
  saveRoom(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(RoomSave)) b: RoomSave): Promise<RoomRow[]> { return this.tt.saveRoom(t, u, id, b); }

  @Delete('room-list/:id') @RequireModule('timetable.rooms') @Require('timetable.edit')
  deleteRoom(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string): Promise<RoomRow[]> { return this.tt.deleteRoom(t, u, id); }

  @Get('room-list/:id/day') @RequireModule('timetable.rooms') @Require('timetable.read')
  roomDay(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Query(new ZodPipe(z.object({ date: IsoDate }))) q: { date: string }): Promise<RoomDay> { return this.tt.roomDay(t, u, id, q.date); }

  // Anyone who can see the timetable may book a free room; the booking says who.
  @Post('bookings') @RequireModule('timetable.rooms') @Require('timetable.read')
  book(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(RoomBookingCreate)) b: RoomBookingCreate): Promise<RoomDay> { return this.tt.book(t, u, b); }

  @Delete('bookings/:id') @RequireModule('timetable.rooms') @HttpCode(204) @Require('timetable.read')
  cancelBooking(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string): Promise<void> { return this.tt.cancelBooking(t, u, id); }

  @Get('times') @Require('timetable.read')
  periodTimes(@Tenant() t: TenantCtx): Promise<PeriodTimesRow[]> { return this.tt.periodTimes(t); }

  @Put('times') @Require('timetable.edit')
  putPeriodTimes(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(PeriodTimesPut)) b: PeriodTimesPut): Promise<PeriodTimesRow[]> { return this.tt.putPeriodTimes(t, u, b); }

  @Post('slots') @Require('timetable.edit')
  place(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(SlotCreate)) body: SlotCreate): Promise<{ id: string }> {
    return this.tt.createSlot(t, u, body);
  }

  @Delete('slots/:id') @HttpCode(204) @Require('timetable.edit')
  async free(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string): Promise<void> {
    await this.tt.removeSlot(t, u, id);
  }

  @Patch('slots/:id') @HttpCode(204) @Require('timetable.edit')
  async patch(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(SlotPatch)) body: SlotPatch): Promise<void> {
    await this.tt.patchSlot(t, u, id, body);
  }

  @Post('generate') @RequireModule('timetable.generate') @HttpCode(200) @Require('timetable.edit')
  generate(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(TimetableGenerate)) body: TimetableGenerate) {
    return this.tt.generate(t, u, body);
  }

  @Post('cover') @RequireModule('timetable.cover') @HttpCode(204) @Require('timetable.edit')
  async cover(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(CoverRequest)) body: CoverRequest): Promise<void> {
    await this.tt.cover(t, u, body);
  }

  /** A day's cover taken away: the lesson's own teacher takes it. */
  @Delete('cover') @RequireModule('timetable.cover') @HttpCode(204) @Require('timetable.edit')
  async uncover(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Query(new ZodPipe(CoverDay)) q: z.infer<typeof CoverDay>): Promise<void> {
    await this.tt.uncover(t, u, q.slotId, q.date);
  }

  @Get('covers') @RequireModule('timetable.cover') @Require('timetable.read')
  covers(@Tenant() t: TenantCtx, @Query(new ZodPipe(CoversQuery)) q: z.infer<typeof CoversQuery>): Promise<CoverRow[]> { return this.tt.covers(t, q); }

  @Get('lessons-on') @RequireModule('timetable.cover') @Require('timetable.read')
  lessonsOn(@Tenant() t: TenantCtx, @Query(new ZodPipe(LessonsOnQuery)) q: z.infer<typeof LessonsOnQuery>): Promise<LessonOn[]> { return this.tt.lessonsOn(t, q.teacherId, q.date); }

  @Get('free') @RequireModule('timetable.cover') @Require('timetable.read')
  freeOn(@Tenant() t: TenantCtx, @Query(new ZodPipe(CoverDay)) q: z.infer<typeof CoverDay>): Promise<TeacherOption[]> { return this.tt.freeOn(t, q.slotId, q.date); }

  @Post('publish') @HttpCode(200) @Require('timetable.publish')
  publish(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser): Promise<{ families: number; teachers: number; version: number }> {
    return this.tt.publish(t, u);
  }
}

@Controller('v1')
@Core()
export class DashboardController {
  constructor(
    private readonly dash: DashboardService,
    private readonly settings: SettingsService,
  ) {}

  @Get('dashboard')
  get(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Query(new ZodPipe(DashQuery)) q: z.infer<typeof DashQuery>): Promise<DashboardData> {
    return this.dash.get(t, u, q.days);
  }

  @Get('shell')
  async shell(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser): Promise<ShellData> {
    const cfg = await this.settings.effective(t, u.permissions);
    return this.dash.shell(t, cfg.modules, cfg.features, u);
  }

  @Get('search')
  async search(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Query(new ZodPipe(SearchQuery)) q: z.infer<typeof SearchQuery>): Promise<SearchHit[]> {
    const cfg = await this.settings.effective(t, u.permissions);
    return this.dash.search(t, q.q, u.permissions, cfg.modules, await classScope(t, u));
  }
}

@Controller('v1/settings')
@Core()
export class SettingsController {
  constructor(
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly messenger: Messenger,
  ) {}

  @Get() @Require('settings.read')
  async get(@Tenant() t: TenantCtx): Promise<SettingsResponse> {
    const [doc, counts, smsUsed] = await Promise.all([
      this.settings.doc(t),
      t.pool.query<{ students: string; staff: string }>("select (select count(*) from students where status = 'active') students, (select count(*) from staff) staff"),
      this.messenger.smsThisMonth(t.info.slug),
    ]);
    const entitled = activeModules(t.info.entitlement);
    const { limits, plan } = t.info.entitlement;
    const usage = { plan, students: Number(counts.rows[0]!.students), staff: Number(counts.rows[0]!.staff), studentLimit: limits.students, smsUsed, smsLimit: limits.smsPerMonth };
    return { ...doc, usage, modules: MODULES.map((m) => ({ key: m.key, name: m.name, blurb: m.blurb, requires: m.requires, core: !!m.core, backend: m.backend, entitled: entitled.includes(m.key) })) };
  }

  /** The school's own settings as its admin edits them on each module's Settings tab; Tangent's and locked ones are read-only. */
  // Whoever reads the school's settings, or holds a module's own setup permission (the accountant's fees.setup), reads them here.
  @Get('edit')
  edit(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser): Promise<SchoolSettingsView> {
    if (!MODULES.some((m) => maySeeSettings(m.key, u.permissions))) throw forbidden('You are not allowed to see the school’s settings.');
    return this.settings.view(t);
  }

  /** A change the school makes itself (its own settings only, each checked against who may change it: `maySetting`); a risky one waits for a second person. */
  @Patch()
  change(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body() raw: unknown): ReturnType<SettingsService['change']> {
    // Someone who may see no settings at all is refused before the change is read, as a permission guard would.
    if (!MODULES.some((m) => maySeeSettings(m.key, u.permissions))) throw forbidden('You are not allowed to change the school’s settings.');
    return this.settings.change(t, u, new ZodPipe(SchoolSettingsPatch).transform(raw));
  }

  @Get('audit') @Require('audit.read')
  auditLog(@Tenant() t: TenantCtx): Promise<AuditRow[]> {
    return this.audit.list(t);
  }
}

@Controller()
export class HealthController {
  @NoTenant() @Get('health')
  health(): { ok: true } {
    return { ok: true };
  }

  /** Cheap check the console uses to see a school's database answering, and how fast. */
  @Core() @Get('v1/ping')
  async ping(@Tenant() t: TenantCtx): Promise<{ ok: true; ms: number; apiVersion: string }> {
    const started = Date.now();
    await t.pool.query('select 1');
    return { ok: true, ms: Date.now() - started, apiVersion: t.info.apiVersion };
  }
}

