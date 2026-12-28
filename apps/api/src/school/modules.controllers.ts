import { Body, Controller, Delete, Get, Header, HttpCode, Param, Patch, Post, Put, Query, Req, Res } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  DataRequestCreate, DataRequestDecision, AdmissionGrade, AdmissionSlotPut, type AdmissionSlotRow, ApplyFileStart, type ApplyResult, EnquiryCreate, EnquiryEnrol, EnquiryPatch, EventSave, ExamCreate, ExamMarksPut, HomeworkCreate, HomeworkMarks, InvoiceListQuery, StaffCreate, StaffPatch,
  ThreadCreate, ThreadPatch, ThreadReply, ReportQuery, StudentImport, schoolToday, tx, IsoDate,
  type DataRequestRow, type EnquiryRow, type AdmissionRanking, type EventReply, type EventRow, type HomeworkBreak, type HomeworkDayLoad, type ExamMarksView, type ImportResult, type ExamResults, type ExamRow, type HomeworkDetail, type HomeworkRow, type InvoiceListRow, type InvoiceListSummary, type Paged,
  type ReceiptRow, type ReportData, type ReportInfo, RoleDefSave, type RoleRow, type StaffRow, type StaffName, type SubjectRow, EnquiryApply, type ApplyInfo, ExamRemarksPut, type StudentDetail, type ThreadDetail, type ThreadRow,
} from '@tangent/contracts';
import { z } from 'zod';
import { ZodPipe, asXlsx } from '@tangent/nest-kit';
import { fileName, ownKind, templateXlsx } from '@tangent/db';
import { Core, CurrentUser, Public, Require, RequireModule } from '../auth/guards.js';
import { Tenant, type AuthedUser, type TenantCtx } from '../tenancy/tenant.js';
import { LearningService } from './learning.service.js';
import { OfficeService } from './office.service.js';
import { PeopleService } from './people.service.js';
import { classScope, maySee, mayTeach } from './support.js';

/** Whose family conversations a person sees: everyone's with whole-school access (and Tangent's read-only support), else their own. */
const mine = (u: AuthedUser): string | null => (u.permissions.includes('classes.all') || u.id.startsWith('support:') ? null : u.id);

const DayQuery = z.object({ classId: z.string().min(1), day: IsoDate });
const ClassFilter = z.object({ classId: z.string().optional(), subjectId: z.string().optional(), breakId: z.string().optional() });
const Q = z.object({ query: z.string().trim().max(80).optional() });

const Reopen = z.object({ note: z.string().trim().min(5, 'Say what is being corrected; families are told.').max(200) });

@Controller('v1')
@Core()
export class LearningController {
  constructor(private readonly learning: LearningService) {}

  @Get('subjects') @Require('students.read')
  async subjects(@Tenant() t: TenantCtx): Promise<SubjectRow[]> {
    // Who teaches it and in which grades, from the staff's subjects and the timetable as it is now.
    return (await t.pool.query<SubjectRow>(`select s.id, s.name, s.color, s.per_week as "perWeek",
        (select count(*) from (select user_id from staff_subjects where subject_id = s.id union select teacher_id from timetable_slots where subject_id = s.id) x)::int as teachers,
        g.lo as "gradeFrom", g.hi as "gradeTo"
      from subjects s left join lateral (select min(c.grade) lo, max(c.grade) hi from timetable_slots ts join classes c on c.id = ts.class_id where ts.subject_id = s.id) g on true
      order by s.name`)).rows;
  }

  @Get('homework') @RequireModule('homework') @Require('homework.read')
  async homework(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Query(new ZodPipe(ClassFilter)) q: z.infer<typeof ClassFilter>): Promise<HomeworkRow[]> {
    return this.learning.homework(t, q, await classScope(t, u));
  }

  @Post('homework') @RequireModule('homework') @Require('homework.write')
  createHomework(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(HomeworkCreate)) b: HomeworkCreate): Promise<HomeworkDetail> {
    return this.learning.createHomework(t, u, b);
  }

  /** The subjects of a class this person may set homework for (null: any it takes), as the school's homework.setBy says. */
  @Get('homework/subjects') @RequireModule('homework') @Require('homework.write')
  async homeworkSubjects(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Query(new ZodPipe(ClassFilter)) q: z.infer<typeof ClassFilter>): Promise<{ mine: string[] | null }> {
    if (!q.classId) return { mine: null };
    await mayTeach(t, u, q.classId);
    return { mine: await this.learning.homeworkSubjects(t, u, q.classId) };
  }

  /** What a class has on a day (homework due, exam papers), for whoever sets homework due then. */
  @Get('homework/day') @RequireModule('homework') @Require('homework.write')
  async homeworkDay(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Query(new ZodPipe(DayQuery)) q: z.infer<typeof DayQuery>): Promise<HomeworkDayLoad> {
    await mayTeach(t, u, q.classId);
    return this.learning.dayLoad(t, q.classId, q.day);
  }

  /** The holidays on the calendar holiday homework can be set for: from three months back (a set to print) to the year ahead. */
  @Get('homework/breaks') @RequireModule('homework.holiday') @Require('homework.read')
  homeworkBreaks(@Tenant() t: TenantCtx): Promise<HomeworkBreak[]> {
    return this.learning.homeworkBreaks(t);
  }

  @Get('homework/:id') @RequireModule('homework') @Require('homework.read')
  async homeworkDetail(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string): Promise<HomeworkDetail> {
    const d = await this.learning.homeworkDetail(t, id);
    await maySee(t, u, d.classId);
    return d;
  }

  @Put('homework/:id') @RequireModule('homework') @Require('homework.write')
  updateHomework(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(HomeworkCreate)) b: HomeworkCreate): Promise<HomeworkDetail> {
    return this.learning.updateHomework(t, u, id, b);
  }

  @Put('homework/:id/marks') @RequireModule('homework') @Require('homework.write')
  markHomework(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(HomeworkMarks)) b: HomeworkMarks): Promise<HomeworkDetail> {
    return this.learning.markHomework(t, u, id, b);
  }

  @Delete('homework/:id') @HttpCode(204) @RequireModule('homework') @Require('homework.write')
  async deleteHomework(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string): Promise<void> {
    await this.learning.deleteHomework(t, u, id);
  }

  @Get('exams') @RequireModule('exams') @Require('exams.read')
  async exams(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Query(new ZodPipe(ClassFilter)) q: z.infer<typeof ClassFilter>): Promise<ExamRow[]> {
    return this.learning.exams(t, q.classId, undefined, await classScope(t, u));
  }

  @Post('exams') @RequireModule('exams') @Require('exams.write')
  createExam(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(ExamCreate)) b: ExamCreate): Promise<ExamRow> {
    return this.learning.createExam(t, u, b);
  }

  @Put('exams/:id') @RequireModule('exams') @Require('exams.write')
  updateExam(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(ExamCreate)) b: ExamCreate): Promise<ExamRow> {
    return this.learning.updateExam(t, u, id, b);
  }

  @Post('exams/:id/reopen') @HttpCode(200) @RequireModule('exams') @Require('exams.publish')
  reopen(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(Reopen)) b: z.infer<typeof Reopen>): Promise<ExamRow> {
    return this.learning.reopenExam(t, u, id, b.note);
  }

  @Get('exams/:id/marks') @RequireModule('exams') @Require('exams.read')
  async marks(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string): Promise<ExamMarksView> {
    const v = await this.learning.marksView(t, id, u);
    await maySee(t, u, v.exam.classId);
    return v;
  }

  @Put('exams/:id/marks') @RequireModule('exams') @Require('exams.write')
  putMarks(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(ExamMarksPut)) b: ExamMarksPut): Promise<ExamMarksView> {
    return this.learning.putMarks(t, u, id, b);
  }

  @Put('exams/:id/remarks') @RequireModule('exams') @Require('exams.write')
  putRemarks(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(ExamRemarksPut)) b: ExamRemarksPut): Promise<ExamMarksView> {
    return this.learning.putRemarks(t, u, id, b);
  }

  @Get('exams/:id/results') @RequireModule('exams') @Require('exams.read')
  async results(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string): Promise<ExamResults> {
    await maySee(t, u, (await this.learning.exams(t, undefined, id))[0]?.classId);
    return this.learning.results(t, id);
  }

  // Who may publish, or send them to be checked, is the service's to say (approvals.results).
  @Post('exams/:id/publish') @HttpCode(200) @RequireModule('exams') @Require('exams.read')
  publish(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string): Promise<{ families: number; exam: ExamRow }> {
    return this.learning.publishExam(t, u, id);
  }

  @Delete('exams/:id') @HttpCode(204) @RequireModule('exams') @Require('exams.write')
  async deleteExam(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string): Promise<void> {
    await this.learning.deleteExam(t, u, id);
  }
}

@Controller('v1')
@Core()
export class PeopleController {
  constructor(private readonly people: PeopleService) {}

  @Get('staff') @Require('staff.read')
  staff(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Query(new ZodPipe(Q)) q: z.infer<typeof Q>): Promise<StaffRow[]> {
    return this.people.staff(t, q, u);
  }

  // Everyone on the staff picks colleagues by name (a lesson's teacher, a meeting's, a report's reader): no contacts in it.
  @Get('staff/names')
  staffNames(@Tenant() t: TenantCtx): Promise<StaffName[]> {
    return this.people.names(t);
  }

  @Post('staff') @Require('staff.write')
  createStaff(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(StaffCreate)) b: StaffCreate): Promise<StaffRow> {
    return this.people.createStaff(t, u, b);
  }

  @Get('staff/template') @Require('staff.write') @Header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  async staffTemplate(@Tenant() t: TenantCtx): Promise<Buffer> {
    return templateXlsx((await ownKind(t.pool, 'staff'))!);
  }

  @Post('staff/import') @HttpCode(200) @Require('staff.write')
  importStaff(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(StudentImport)) b: StudentImport): Promise<ImportResult> {
    return this.people.importStaff(t, b.csv, u);
  }

  @Get('staff/export') @Require('staff.read')
  exportStaff(@Tenant() t: TenantCtx, @Res({ passthrough: true }) reply: FastifyReply): Promise<Buffer> {
    asXlsx(reply, fileName(tx('Staff'), schoolToday()));
    return this.people.exportStaff(t);
  }

  @Post('staff/:id/invite') @HttpCode(200) @Require('staff.write')
  inviteStaff(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string): Promise<{ to: string }> {
    return this.people.inviteOne(t, u, id);
  }

  @Patch('staff/:id') @Require('staff.write')
  patchStaff(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(StaffPatch)) b: StaffPatch): Promise<StaffRow> {
    return this.people.patchStaff(t, u, id, b);
  }

  @Get('admissions') @RequireModule('people.admissions') @Require('admissions.read')
  enquiries(@Tenant() t: TenantCtx): Promise<EnquiryRow[]> {
    return this.people.enquiries(t);
  }

  @Post('admissions') @RequireModule('people.admissions') @Require('admissions.write')
  createEnquiry(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(EnquiryCreate)) b: EnquiryCreate): Promise<EnquiryRow> {
    return this.people.createEnquiry(t, u, b);
  }

  @Patch('admissions/:id') @RequireModule('people.admissions') @Require('admissions.write')
  patchEnquiry(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(EnquiryPatch)) b: EnquiryPatch): Promise<EnquiryRow> {
    return this.people.patchEnquiry(t, u, id, b);
  }

  @Get('admissions/ranking') @RequireModule('people.admissions') @Require('admissions.read')
  ranking(@Tenant() t: TenantCtx, @Query('grade') grade: string): Promise<AdmissionRanking> {
    return this.people.ranking(t, AdmissionGrade.parse({ grade: Number(grade) }).grade);
  }

  @Get('admissions/slots') @RequireModule('people.admissions') @Require('admissions.read')
  slots(@Tenant() t: TenantCtx): Promise<AdmissionSlotRow[]> {
    return this.people.slots(t);
  }

  @Post('admissions/slots') @RequireModule('people.admissions') @HttpCode(200) @Require('admissions.write')
  addSlot(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(AdmissionSlotPut)) b: AdmissionSlotPut): Promise<AdmissionSlotRow[]> {
    return this.people.putSlot(t, u, null, b);
  }

  @Put('admissions/slots/:id') @RequireModule('people.admissions') @Require('admissions.write')
  putSlot(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(AdmissionSlotPut)) b: AdmissionSlotPut): Promise<AdmissionSlotRow[]> {
    return this.people.putSlot(t, u, id, b);
  }

  @Delete('admissions/slots/:id') @RequireModule('people.admissions') @Require('admissions.write')
  deleteSlot(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string): Promise<AdmissionSlotRow[]> {
    return this.people.deleteSlot(t, u, id);
  }

  @Post('admissions/draw') @RequireModule('people.admissions') @HttpCode(200) @Require('admissions.write')
  draw(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(AdmissionGrade)) b: AdmissionGrade): Promise<AdmissionRanking> {
    return this.people.draw(t, u, b.grade);
  }

  @Post('admissions/:id/enrol') @RequireModule('people.admissions') @HttpCode(200) @Require('admissions.write', 'students.write')
  enrol(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(EnquiryEnrol)) b: EnquiryEnrol): Promise<StudentDetail> {
    return this.people.enrol(t, u, id, b);
  }

  // The school's own application page, before anyone signs in (the service checks the school takes applications online).
  @Public() @Core() @Get('apply')
  applyInfo(@Tenant() t: TenantCtx): Promise<ApplyInfo> {
    return this.people.applyInfo(t);
  }

  @Public() @Core() @Post('apply') @HttpCode(200)
  apply(@Tenant() t: TenantCtx, @Req() req: FastifyRequest, @Body(new ZodPipe(EnquiryApply)) b: EnquiryApply): Promise<ApplyResult> {
    return this.people.apply(t, b, req.ip);
  }

  /** A paper sent with the application: an upload address first, then done once the browser has sent it. */
  @Public() @Core() @Post('apply/files') @HttpCode(200)
  applyFile(@Tenant() t: TenantCtx, @Req() req: FastifyRequest, @Body(new ZodPipe(ApplyFileStart)) b: ApplyFileStart) {
    return this.people.applyFile(t, b, req.ip);
  }

  @Public() @Core() @Post('apply/files/:id/done') @HttpCode(200)
  applyFileDone(@Tenant() t: TenantCtx, @Req() req: FastifyRequest, @Param('id') id: string) {
    return this.people.applyFileDone(t, id, req.ip);
  }


  @Get('roles') @Require('staff.read')
  roles(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser): Promise<RoleRow[]> {
    return this.people.roles(t, u);
  }

  // The school makes and changes its own roles (D4) unless Tangent holds them (roles.schoolEdits), within its plan's permissions.
  @Post('roles') @Require('settings.manage')
  createRole(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(RoleDefSave)) b: RoleDefSave): Promise<RoleRow[]> {
    return this.people.saveRole(t, u, null, b);
  }

  @Put('roles/:id') @Require('settings.manage')
  saveRole(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(RoleDefSave)) b: RoleDefSave): Promise<RoleRow[]> {
    return this.people.saveRole(t, u, id, b);
  }

  @Delete('roles/:id') @Require('settings.manage')
  deleteRole(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string): Promise<RoleRow[]> {
    return this.people.deleteRole(t, u, id);
  }
}

@Controller('v1')
@Core()
export class OfficeController {
  constructor(private readonly office: OfficeService) {}

  @Get('fees/invoice-list') @RequireModule('fees') @Require('fees.read')
  invoiceList(@Tenant() t: TenantCtx, @Query(new ZodPipe(InvoiceListQuery)) q: InvoiceListQuery): Promise<Paged<InvoiceListRow> & { summary: InvoiceListSummary }> {
    return this.office.invoiceList(t, q);
  }

  /** The invoice list as a spreadsheet, with the same filters as on screen, every page of it. */
  @Get('fees/invoice-list/export') @RequireModule('fees') @Require('fees.read')
  async invoiceExport(@Tenant() t: TenantCtx, @Query(new ZodPipe(InvoiceListQuery)) q: InvoiceListQuery, @Res({ passthrough: true }) reply: FastifyReply): Promise<Buffer> {
    const rows: InvoiceListRow[] = [];
    for (let page = 1; page <= 200; page++) {
      const r = await this.office.invoiceList(t, { ...q, page, limit: 100 });
      rows.push(...r.items);
      if (rows.length >= r.total || !r.items.length) break;
    }
    asXlsx(reply, fileName(tx('Invoices'), schoolToday()));
    return this.office.invoiceSheet(t, rows);
  }

  @Get('fees/receipts') @RequireModule('fees') @Require('fees.read')
  receipts(@Tenant() t: TenantCtx, @Query(new ZodPipe(Q.extend({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(25) }))) q: z.infer<typeof Q> & { page: number; limit: number }): Promise<Paged<ReceiptRow>> {
    return this.office.receipts(t, q.query, q.page, q.limit);
  }

  @Get('reports') @RequireModule('school.reports') @Require('reports.read')
  reports(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser): Promise<ReportInfo[]> {
    return this.office.reportList(t, u.permissions);
  }

  /** The current year's terms and reporting periods: the dates a report can cover in one pick. */
  @Get('reports/periods') @RequireModule('school.reports') @Require('reports.read')
  reportPeriods(@Tenant() t: TenantCtx): Promise<{ name: string; from: string; to: string; kind: 'term' | 'period' }[]> {
    return this.office.reportPeriods(t);
  }

  @Get('reports/:id') @RequireModule('school.reports') @Require('reports.read')
  report(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Query(new ZodPipe(ReportQuery)) q: ReportQuery): Promise<ReportData> {
    return this.office.report(t, id, q, u.permissions);
  }

  @Get('reports/:id/xlsx') @RequireModule('school.reports') @Require('reports.read')
  async reportSheet(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Query(new ZodPipe(ReportQuery)) q: ReportQuery, @Res({ passthrough: true }) reply: FastifyReply): Promise<Buffer> {
    const r = await this.office.report(t, id, q, u.permissions);
    // Named after the report, what it covers and the day: "Low attendance - Class 8 A - 2026-11-11.xlsx".
    asXlsx(reply, fileName(r.title, r.scope, schoolToday()));
    return this.office.sheet(t, r);
  }

  @Get('messages') @RequireModule('chat') @Require('messages.read')
  threads(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser): Promise<ThreadRow[]> {
    return this.office.threads(t, mine(u));
  }

  @Post('messages') @RequireModule('chat') @Require('messages.write')
  startThread(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(ThreadCreate)) b: ThreadCreate): Promise<ThreadDetail> {
    return this.office.startThread(t, u, b);
  }

  @Get('messages/staff') @RequireModule('chat') @Require('messages.write')
  async messageStaff(@Tenant() t: TenantCtx): Promise<{ id: string; name: string }[]> {
    return (await t.pool.query<{ id: string; name: string }>("select distinct u.id, u.name from users u join user_roles ur on ur.user_id = u.id join roles r on r.id = ur.role_id where u.status = 'active' and u.kind = 'staff' and r.permissions ? 'messages.write' order by u.name")).rows;
  }

  @Get('messages/:id') @RequireModule('chat') @Require('messages.read')
  thread(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string): Promise<ThreadDetail> {
    return this.office.thread(t, id, !u.id.startsWith('support:'), mine(u));
  }

  @Post('messages/:id/reply') @HttpCode(200) @RequireModule('chat') @Require('messages.write')
  reply(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(ThreadReply)) b: ThreadReply): Promise<ThreadDetail> {
    return this.office.reply(t, u, id, b, mine(u));
  }

  @Patch('messages/:id') @RequireModule('chat') @Require('messages.write')
  patchThread(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(ThreadPatch)) b: ThreadPatch): Promise<ThreadDetail> {
    return this.office.patchThread(t, u, id, b, mine(u));
  }

  @Get('events') @RequireModule('events') @Require('events.read')
  events(@Tenant() t: TenantCtx): Promise<EventRow[]> {
    return this.office.events(t);
  }

  @Post('events') @RequireModule('events') @Require('events.write')
  createEvent(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(EventSave)) b: EventSave): Promise<EventRow> {
    return this.office.saveEvent(t, u, null, b);
  }

  @Get('events/:id/replies') @RequireModule('events') @Require('events.read')
  async eventReplies(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string): Promise<EventReply[]> {
    return this.office.eventReplies(t, id, await classScope(t, u));
  }

  @Put('events/:id') @RequireModule('events') @Require('events.write')
  saveEvent(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(EventSave)) b: EventSave): Promise<EventRow> {
    return this.office.saveEvent(t, u, id, b);
  }

  @Delete('events/:id') @HttpCode(204) @RequireModule('events') @Require('events.write')
  async deleteEvent(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string): Promise<void> {
    await this.office.deleteEvent(t, u, id);
  }

  @Get('privacy/requests') @Require('settings.read')
  dataRequests(@Tenant() t: TenantCtx): Promise<DataRequestRow[]> {
    return this.office.dataRequests(t);
  }

  @Post('privacy/requests') @Require('privacy.manage')
  createDataRequest(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(DataRequestCreate)) b: DataRequestCreate): Promise<DataRequestRow> {
    return this.office.createDataRequest(t, u, b);
  }

  /** The copy of a family's data an access request is answered with (a spreadsheet, a sheet for each kind of record). */
  @Get('privacy/requests/:id/export') @Require('privacy.manage')
  async exportData(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Res({ passthrough: true }) reply: FastifyReply): Promise<Buffer> {
    const r = await this.office.dataExport(t, u, id);
    asXlsx(reply, r.name);
    return r.data;
  }

  @Post('privacy/requests/:id/decision') @HttpCode(200) @Require('privacy.manage')
  decideDataRequest(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(DataRequestDecision)) b: DataRequestDecision): Promise<DataRequestRow> {
    return this.office.decideDataRequest(t, u, id, b);
  }
}
