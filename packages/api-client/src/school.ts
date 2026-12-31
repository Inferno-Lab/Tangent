import type { PayRun, PayRunDetail, StaffPay, StaffPayPut } from '@tangent/contracts';
import type { CardBatchRow, SeatingInput, SeatingOptions, ChequeResult, CreditPayBack, FeeCredit, ReceiptCreate, ReceiptDone, ConcessionPut, ConcessionRow,
  YearResults, AreasPut, WaiverPut, TaughtRow, OptionGroup, OptionStudent, OptionsPut,
  FormInput, SessionRow, FormRow, FormResponseRow, ChangeRequestCreate, ChangeRequestRow, PasswordChange, ReportQuery, EventReply, InvoiceDetail, WaiverRequest, ReceiptCancel, SlotCreate, WeekOf, StudentPatch, SiblingLink, GuardiansPut, GuardianRow, DataRequestCreate, DataRequestDecision, DataRequestRow, EnquiryCreate, EnquiryEnrol, EnquiryPatch, EnquiryRow, AdmissionRanking, AdmissionSlotPut, AdmissionSlotRow, EventCertificatesInput, EventEntriesPut, EventResults, EventRow, EventSave, ExamCreate, ExamMarksPut, ExamMarksView, ExamResults, ExamRow,
  HomeworkBreak, HomeworkDayLoad, HomeworkCreate, HomeworkDetail, HomeworkMarks, HomeworkRow, InvoiceListQuery, InvoiceListRow, InvoiceListSummary, ReceiptRow, ReportData, ReportInfo, RoleDefSave, RoleRow, StudentLeaveInput, ApplyInfo, EnquiryApply, ApplyResult, ServiceEntry, ServiceEntryPut, RegisterPart, RoomRow, RoomSave, RoomDay, RoomBookingCreate, PeriodTimesRow, PeriodTimesPut, ExamRemarksPut, StaffCreate, StaffPatch, StaffRow, StaffName,
  ThreadCreate, ThreadDetail, ThreadPatch, ThreadReply, ThreadRow,
  AttendanceDayPut, PeriodMarksPut, PeriodRoll, GalleryReportRow, ApprovalDecision, ApprovalKind, ApprovalRow, AssignFee, AttendanceDay, AuditRow, ClassInfo, SubjectRow, ContactReveal, CoverRequest, TimetableGenerate, TimetableGenerated, CoverRow, LessonOn, DashboardData, EffectiveConfig, FeeHead, FeeHeadsPut, FeeSummary, ImportResult, InvoiceRow,
  LoginChallenge, LoginRequest, LoginResponse, MessageRequest, NoticeClassReach, NoticeCreate, NoticeRow, Paged, PaymentCreate, SearchHit, SchoolSettingsPatch, SchoolSettingsView, SessionUser, SettingsResponse, ShellData, SlotPatch, StudentCreate, StudentDetail,
  StudentRow, StudentSummary, StudentViews, TeacherLoad, TeacherOption, TimetableView, TokenPair, VerifyRequest,
  SignInGiven, SignInPerson, SignInsGive, SignInWho,
  Activation, ImportBatchRow, SetupSection, UploadCreate, UploadRow,
  AlbumInput, AlbumRow, BookInput, BookRow, CopyPut, CopyRow, ScannedBook, BusRouteInput, BusRouteRow, TransportDocsPut, FileKind, FileRow, FileStart, FileUpload, GiveBack, IssueInput, LeaverInput, LibraryView, LoanRow, NewYearInput, OnlinePaymentRow, PhotoRow,
  PromotionInput, PromotionPreview, ReconRow, UpiCheckRow, UpiDecide, RefundRequest, RefundRow, RiderInput, SchoolChannels, TransportView, YearView,
  StaffDayRow, StaffMarksPut, StaffMonthRow, StaffLeaveRow, StaffLeaveInput, LeaveBalance, LeaveAdjustInput, DiaryInput, DiaryPages, DiaryRow, SyllabusAdd, SyllabusCopy, SyllabusCoverage, SyllabusEdit, SyllabusMark, 
  DailyPage, DailyPut, ProgressPage, ProgressPut, ProgressSend, ProgressCard, ObservationRow, ObservationInput, HealthNoteRow, HealthNoteInput, MedicineRow, MedicineInput, MedicineAnswer, MedicineGive, AccidentRow, AccidentInput, CheckupDue, CheckupPage, CheckupPut, DaycareDay, DaycareMark, DaycareBooking, DaycareBook, DaycareBillLine, DaycareBill, MenuWeek, MenuPut, StockItem, StockItemPut, StockIn, StockMove, StockGive, InspectionPage, CentrePaperPut, ConcernRow, ConcernFull, ConcernInput, ConcernNote, CommitteePage, CommitteeMemberPut, CommitteeMeetingPut, FollowupsPage, FollowupPut, BranchesPage,
  SyllabusPage, SyllabusPlanRef, SyllabusTopicRow, MeetingInput, MeetingRegister, MeetingRegisterPut, MeetingRow, MeetingSlotRow, MeetingBookInput,
  VisitorInput, VisitorRow, GatePassInput, GatePassRow, PickupInput, PickupPerson, PickupRecord, LateInput, RollCall, CertificateRequest, CertificateRow, CertificateType, CertificateCheck, IdCardsInput,
} from '@tangent/contracts';
import type { Http, Query } from './http';

import type { SchoolBrand } from '@tangent/contracts';
export type BrandInfo = SchoolBrand;

export type StudentListQuery = {
  query?: string; classId?: string; medium?: string; house?: string; feeStatus?: 'paid' | 'due' | 'overdue'; attendance?: 'low' | 'perfect'; newThisYear?: boolean; left?: boolean;
  sort?: 'name' | 'class' | 'attendance' | 'due'; dir?: 'asc' | 'desc'; page?: number; limit?: number;
};

/** Every call the school admin and apps make, typed from the shared contracts. */
export function schoolApi(h: Http) {
  return {
    brand: () => h.get<BrandInfo>('/v1/brand'),
    login: (b: LoginRequest) => h.post<LoginResponse>('/v1/auth/login', b),
    verify: (b: VerifyRequest) => h.post<TokenPair>('/v1/auth/verify', b),
    resetStart: (identifier: string) => h.post<LoginChallenge>('/v1/auth/reset/start', { identifier }),
    resetFinish: (b: { challengeId: string; code: string; password?: string; pin?: string }) => h.post<void>('/v1/auth/reset/finish', b),
    logout: () => h.post<void>('/v1/auth/logout'),
    logoutAll: () => h.post<void>('/v1/auth/logout-all'),
    changePassword: (b: PasswordChange) => h.post<void>('/v1/auth/password', b),
    /** Where the signed-in person is signed in, and signing one of those out. */
    sessions: () => h.get<SessionRow[]>('/v1/me/sessions'),
    endSession: (id: string) => h.del<void>(`/v1/me/sessions/${encodeURIComponent(id)}`),
    /** The signed-in person's own choices (USER_PREFS), kept with their account. */
    prefs: {
      get: () => h.get<Record<string, unknown>>('/v1/me/prefs'),
      put: (key: string, value: unknown) => h.put<void>('/v1/me/prefs', { key, value }),
    },
    me: () => h.get<SessionUser>('/v1/me'),
    config: () => h.get<EffectiveConfig>('/v1/config'),
    shell: () => h.get<ShellData>('/v1/shell'),
    dashboard: (days = 6) => h.get<DashboardData>('/v1/dashboard', { days }),
    search: (q: string) => h.get<SearchHit[]>('/v1/search', { q }),
    classes: () => h.get<ClassInfo[]>('/v1/classes'),
    students: {
      appAccount: (id: string, b: { phone?: string; email?: string }) => h.post<{ sent: boolean }>(`/v1/students/${id}/app-account`, b),
      update: (id: string, b: StudentPatch) => h.patch<StudentDetail>(`/v1/students/${id}`, b),
      setGuardians: (id: string, b: GuardiansPut) => h.put<GuardianRow[]>(`/v1/students/${id}/guardians`, b),
      linkSibling: (id: string, b: SiblingLink) => h.post<StudentDetail['siblings']>(`/v1/students/${id}/siblings`, b),
      unlinkSibling: (id: string, otherId: string) => h.del<StudentDetail['siblings']>(`/v1/students/${id}/siblings/${otherId}`),
      recordLeave: (id: string, b: StudentLeaveInput) => h.post<{ id: string }>(`/v1/students/${id}/leave`, b),
      list: (q: StudentListQuery) => h.get<Paged<StudentRow>>('/v1/students', q as Query),
      summary: (q: Omit<StudentListQuery, 'sort' | 'dir' | 'page' | 'limit'>) => h.get<StudentSummary>('/v1/students/summary', q as Query),
      views: () => h.get<StudentViews>('/v1/students/views'),
      detail: (id: string) => h.get<StudentDetail>(`/v1/students/${id}`),
      reveal: (id: string) => h.post<ContactReveal>(`/v1/students/${id}/reveal`),
      create: (b: StudentCreate) => h.post<StudentDetail>('/v1/students', b),
      import: (csv: string) => h.post<ImportResult>('/v1/students/import', { csv }),
      template: () => h.blob('/v1/students/template'),
      exportSheet: (ids?: string[]) => h.blob('/v1/students/export', ids?.length ? { ids: ids.join(',') } : undefined),
      message: (b: MessageRequest) => h.post<{ sent: number }>('/v1/students/message', b),
      assignFee: (b: AssignFee) => h.post<{ created: number }>('/v1/students/assign-fee', b),
      invite: (ids: string[]) => h.post<{ sent: number }>('/v1/students/invite', { ids }),
    },
    attendance: {
      day: (classId: string, date: string, part?: RegisterPart) => h.get<AttendanceDay>('/v1/attendance/day', part ? { classId, date, part } : { classId, date }),
      save: (b: AttendanceDayPut) => h.put<AttendanceDay>('/v1/attendance/day', b),
      remind: () => h.post<{ sent: number; classes: string[] }>('/v1/attendance/remind'),
      periods: (classId: string, date: string) => h.get<PeriodRoll>('/v1/attendance/periods', { classId, date }),
      savePeriod: (b: PeriodMarksPut) => h.put<PeriodRoll>('/v1/attendance/periods', b),
    },
    fees: {
      summary: (period: 'month' | 'term' | 'year' = 'month') => h.get<FeeSummary>('/v1/fees/summary', { period }),
      heads: () => h.get<FeeHead[]>('/v1/fees/heads'),
      setHeads: (b: FeeHeadsPut) => h.put<FeeHead[]>('/v1/fees/heads', b),
      invoices: (studentId: string) => h.get<InvoiceRow[]>('/v1/fees/invoices', { studentId }),
      receipt: (b: ReceiptCreate) => h.post<ReceiptDone>('/v1/fees/receipts', b),
      family: (studentId: string) => h.get<{ studentId: string; name: string; className: string; bills: InvoiceRow[] }[]>('/v1/fees/family', { studentId }),
      credit: (studentId: string) => h.get<FeeCredit>('/v1/fees/credit', { studentId }),
      taxStatement: (studentId: string, year: number) => h.blob(`/v1/fees/tax-statement.pdf?studentId=${encodeURIComponent(studentId)}&year=${year}`),
      payBack: (studentId: string, b: CreditPayBack) => h.post<FeeCredit>(`/v1/fees/credit/${encodeURIComponent(studentId)}/pay-back`, b),
      cheque: (receiptNo: string, b: ChequeResult) => h.post<void>(`/v1/fees/receipts/${encodeURIComponent(receiptNo)}/cheque`, b),
      concessions: (studentId: string) => h.get<ConcessionRow[]>('/v1/fees/concessions', { studentId }),
      giveConcession: (b: ConcessionPut) => h.put<ConcessionRow[]>('/v1/fees/concessions', b),
      pay: (b: PaymentCreate) => h.post<{ receiptNo: string; amount: number; outstanding: number }>('/v1/fees/payments', b),
      remind: (ids: string[]) => h.post<{ sent: number }>('/v1/fees/reminders', { ids }),
      remindOverdue: () => h.post<{ sent: number }>('/v1/fees/reminders', { overdue: true }),
    },
    approvals: {
      needsYou: () => h.get<ApprovalRow[]>('/v1/needs-you'),
      decide: (id: string, b: ApprovalDecision) => h.post<ApprovalRow>(`/v1/approvals/${id}/decision`, b),
      list: (view: 'waiting' | 'sent' | 'decided' = 'waiting', kind?: ApprovalKind) => h.get<ApprovalRow[]>('/v1/approvals', { view, ...(kind ? { kind } : {}) }),
    },
    notices: {
      list: () => h.get<NoticeRow[]>('/v1/notices'),
      create: (b: NoticeCreate) => h.post<NoticeRow>('/v1/notices', b),
      update: (id: string, b: NoticeCreate & { tellAgain?: boolean }) => h.put<NoticeRow>(`/v1/notices/${id}`, b),
      remove: (id: string) => h.del<void>(`/v1/notices/${id}`),
      byClass: (id: string) => h.get<NoticeClassReach[]>(`/v1/notices/${id}/by-class`),
      notAcknowledged: (id: string) => h.get<{ id: string; name: string; phone: string | null }[]>(`/v1/notices/${id}/not-acknowledged`),
      remind: (id: string) => h.post<{ sent: number }>(`/v1/notices/${id}/remind`),
    },
    timetable: {
      view: (classId: string) => h.get<TimetableView>('/v1/timetable', { classId }),
      loads: (classId: string) => h.get<TeacherLoad[]>('/v1/timetable/loads', { classId }),
      teachers: (slotId: string) => h.get<TeacherOption[]>('/v1/timetable/teachers', { slotId }),
      patch: (id: string, b: SlotPatch) => h.patch<void>(`/v1/timetable/slots/${id}`, b),
      place: (b: SlotCreate) => h.post<{ id: string }>('/v1/timetable/slots', b),
      free: (id: string) => h.del<void>(`/v1/timetable/slots/${id}`),
      week: (by: { teacherId: string } | { room: string }) => h.get<WeekOf>('/v1/timetable/week', by as Query),
      rooms: () => h.get<string[]>('/v1/timetable/rooms'),
      cover: (b: CoverRequest) => h.post<void>('/v1/timetable/cover', b),
      generate: (b: TimetableGenerate) => h.post<TimetableGenerated>('/v1/timetable/generate', b),
      uncover: (slotId: string, date: string) => h.del<void>(`/v1/timetable/cover?slotId=${encodeURIComponent(slotId)}&date=${date}`),
      covers: (q: { teacherId?: string; date?: string } = {}) => h.get<CoverRow[]>('/v1/timetable/covers', q as Query),
      lessonsOn: (teacherId: string, date: string) => h.get<LessonOn[]>('/v1/timetable/lessons-on', { teacherId, date }),
      freeOn: (slotId: string, date: string) => h.get<TeacherOption[]>('/v1/timetable/free', { slotId, date }),
      publish: () => h.post<{ families: number; teachers: number; version: number }>('/v1/timetable/publish'),
      roomList: () => h.get<RoomRow[]>('/v1/timetable/room-list'),
      addRoom: (b: RoomSave) => h.post<RoomRow[]>('/v1/timetable/room-list', b),
      saveRoom: (id: string, b: RoomSave) => h.put<RoomRow[]>(`/v1/timetable/room-list/${id}`, b),
      deleteRoom: (id: string) => h.del<RoomRow[]>(`/v1/timetable/room-list/${id}`),
      roomDay: (id: string, date: string) => h.get<RoomDay>(`/v1/timetable/room-list/${id}/day`, { date }),
      book: (b: RoomBookingCreate) => h.post<RoomDay>('/v1/timetable/bookings', b),
      cancelBooking: (id: string) => h.del<void>(`/v1/timetable/bookings/${id}`),
      times: () => h.get<PeriodTimesRow[]>('/v1/timetable/times'),
      putTimes: (b: PeriodTimesPut) => h.put<PeriodTimesRow[]>('/v1/timetable/times', b),
    },
    subjects: () => h.get<SubjectRow[]>('/v1/subjects'),
    homework: {
      list: (q: { classId?: string; subjectId?: string; breakId?: string } = {}) => h.get<HomeworkRow[]>('/v1/homework', q as Query),
      detail: (id: string) => h.get<HomeworkDetail>(`/v1/homework/${id}`),
      subjects: (classId: string) => h.get<{ mine: string[] | null }>('/v1/homework/subjects', { classId }),
      breaks: () => h.get<HomeworkBreak[]>('/v1/homework/breaks'),
      day: (classId: string, day: string) => h.get<HomeworkDayLoad>('/v1/homework/day', { classId, day }),
      create: (b: HomeworkCreate) => h.post<HomeworkDetail>('/v1/homework', b),
      update: (id: string, b: HomeworkCreate) => h.put<HomeworkDetail>(`/v1/homework/${id}`, b),
      mark: (id: string, b: HomeworkMarks) => h.put<HomeworkDetail>(`/v1/homework/${id}/marks`, b),
      remove: (id: string) => h.del<void>(`/v1/homework/${id}`),
    },
    exams: {
      list: (classId?: string) => h.get<ExamRow[]>('/v1/exams', classId ? { classId } : undefined),
      create: (b: ExamCreate) => h.post<ExamRow>('/v1/exams', b),
      update: (id: string, b: ExamCreate) => h.put<ExamRow>(`/v1/exams/${id}`, b),
      reopen: (id: string, note: string) => h.post<ExamRow>(`/v1/exams/${id}/reopen`, { note }),
      marks: (id: string) => h.get<ExamMarksView>(`/v1/exams/${id}/marks`),
      putMarks: (id: string, b: ExamMarksPut) => h.put<ExamMarksView>(`/v1/exams/${id}/marks`, b),
      putRemarks: (id: string, b: ExamRemarksPut) => h.put<ExamMarksView>(`/v1/exams/${id}/remarks`, b),
      results: (id: string) => h.get<ExamResults>(`/v1/exams/${id}/results`),
      publish: (id: string) => h.post<{ families: number; exam: ExamRow }>(`/v1/exams/${id}/publish`),
      remove: (id: string) => h.del<void>(`/v1/exams/${id}`),
      year: (classId: string) => h.get<YearResults>('/v1/results/year', { classId }),
      rate: (b: AreasPut) => h.put<YearResults>('/v1/results/year/areas', b),
      waive: (b: WaiverPut) => h.put<YearResults>('/v1/results/year/waivers', b),
      releaseYear: (classId: string) => h.post<{ families: number; results: YearResults }>(`/v1/results/year/${classId}/release`),
      takeBackYear: (classId: string) => h.post<YearResults>(`/v1/results/year/${classId}/take-back`),
      yearSheet: (classId: string) => h.blob(`/v1/results/year/${classId}/sheet`),
      yearCards: (classId: string, studentId?: string) => h.blob(`/v1/results/year/${classId}/cards${studentId ? `?studentId=${encodeURIComponent(studentId)}` : ''}`),
      cardBatches: () => h.get<CardBatchRow[]>('/v1/results/year/batches'),
      startCardBatch: (classIds: string[]) => h.post<CardBatchRow[]>('/v1/results/year/batches', { classIds }),
      seating: () => h.get<SeatingOptions>('/v1/exams/seating'),
      seatingPlan: (b: SeatingInput) => h.postBlob('/v1/exams/seating', b),
      admitCards: (examId: string, studentId?: string) => h.blob(`/v1/exams/${examId}/admit-cards${studentId ? `?studentId=${encodeURIComponent(studentId)}` : ''}`),
    },
    staff: {
      list: (query?: string) => h.get<StaffRow[]>('/v1/staff', query ? { query } : undefined),
      names: () => h.get<StaffName[]>('/v1/staff/names'),
      create: (b: StaffCreate) => h.post<StaffRow>('/v1/staff', b),
      patch: (id: string, b: StaffPatch) => h.patch<StaffRow>(`/v1/staff/${id}`, b),
      invite: (id: string) => h.post<{ to: string }>(`/v1/staff/${id}/invite`),
      template: () => h.blob('/v1/staff/template'),
      import: (csv: string) => h.post<ImportResult>('/v1/staff/import', { csv }),
      exportSheet: () => h.blob('/v1/staff/export'),
      service: (id: string) => h.get<ServiceEntry[]>(`/v1/staff/${id}/service`),
      addService: (id: string, b: ServiceEntryPut) => h.post<ServiceEntry>(`/v1/staff/${id}/service`, b),
      putService: (id: string, entry: string, b: ServiceEntryPut) => h.put<ServiceEntry>(`/v1/staff/${id}/service/${entry}`, b),
      removeService: (id: string, entry: string) => h.del<void>(`/v1/staff/${id}/service/${entry}`),
    },
    admissions: {
      list: () => h.get<EnquiryRow[]>('/v1/admissions'),
      create: (b: EnquiryCreate) => h.post<EnquiryRow>('/v1/admissions', b),
      patch: (id: string, b: EnquiryPatch) => h.patch<EnquiryRow>(`/v1/admissions/${id}`, b),
      enrol: (id: string, b: EnquiryEnrol) => h.post<StudentDetail>(`/v1/admissions/${id}/enrol`, b),
      ranking: (grade: number) => h.get<AdmissionRanking>(`/v1/admissions/ranking?grade=${grade}`),
      draw: (grade: number) => h.post<AdmissionRanking>('/v1/admissions/draw', { grade }),
      slots: () => h.get<AdmissionSlotRow[]>('/v1/admissions/slots'),
      putSlot: (id: string | null, b: AdmissionSlotPut) => (id ? h.put<AdmissionSlotRow[]>(`/v1/admissions/slots/${id}`, b) : h.post<AdmissionSlotRow[]>('/v1/admissions/slots', b)),
      deleteSlot: (id: string) => h.del<AdmissionSlotRow[]>(`/v1/admissions/slots/${id}`),
    },
    // The school's application page, before anyone signs in.
    forms: {
      list: () => h.get<FormRow[]>('/v1/forms'),
      add: (b: FormInput) => h.post<FormRow>('/v1/forms', b),
      save: (id: string, b: FormInput) => h.put<FormRow>(`/v1/forms/${id}`, b),
      remove: (id: string) => h.del<void>(`/v1/forms/${id}`),
      responses: (id: string) => h.get<{ form: FormRow; rows: FormResponseRow[] }>(`/v1/forms/${id}/responses`),
      sheet: (id: string) => h.blob(`/v1/forms/${id}/responses.xlsx`),
      link: (token: string) => h.get<Pick<FormRow, 'title' | 'intro' | 'fields' | 'conditions'> & { open: boolean }>(`/v1/forms/link/${encodeURIComponent(token)}`),
      answerLink: (token: string, b: { answers: Record<string, unknown>; website?: string }) => h.post<{ ok: true }>(`/v1/forms/link/${encodeURIComponent(token)}`, b),
    },
    apply: {
      info: () => h.get<ApplyInfo>('/v1/apply'),
      send: (b: EnquiryApply) => h.post<ApplyResult>('/v1/apply', b),
      /** A paper for the application: its upload address, the upload itself, then its check. */
      file: async (file: File) => {
        const { fileId, upload } = await h.post<FileUpload>('/v1/apply/files', { name: file.name, mime: file.type, bytes: file.size });
        await send(upload, file);
        return h.post<{ id: string; name: string; bytes: number }>(`/v1/apply/files/${fileId}/done`);
      },
    },
    roles: {
      list: () => h.get<RoleRow[]>('/v1/roles'),
      create: (b: RoleDefSave) => h.post<RoleRow[]>('/v1/roles', b),
      save: (id: string, b: RoleDefSave) => h.put<RoleRow[]>(`/v1/roles/${id}`, b),
      remove: (id: string) => h.del<RoleRow[]>(`/v1/roles/${id}`),
    },
    invoices: {
      list: (q: Partial<InvoiceListQuery>) => h.get<Paged<InvoiceListRow> & { summary: InvoiceListSummary }>('/v1/fees/invoice-list', q as Query),
      receipts: (query?: string, page = 1) => h.get<Paged<ReceiptRow>>('/v1/fees/receipts', { ...(query ? { query } : {}), page }),
      one: (id: string) => h.get<InvoiceDetail>(`/v1/fees/invoice/${id}`),
      waive: (id: string, b: WaiverRequest) => h.post<InvoiceDetail>(`/v1/fees/invoice/${id}/waive`, b),
      cancelReceipt: (id: string, b: ReceiptCancel) => h.post<InvoiceDetail>(`/v1/fees/receipts/${id}/cancel`, b),
      exportSheet: (q: Partial<InvoiceListQuery>) => h.blob('/v1/fees/invoice-list/export', q as Query),
    },
    reports: {
      list: () => h.get<ReportInfo[]>('/v1/reports'),
      periods: () => h.get<{ name: string; from: string; to: string; kind: 'term' | 'period' }[]>('/v1/reports/periods'),
      schedules: () => h.get<ReportScheduleRow[]>('/v1/reports/schedules'),
      schedule: (b: { reportId: string; classId: string | null; every: 'week' | 'month'; day: number; to: string[] }) => h.post<ReportScheduleRow[]>('/v1/reports/schedules', b),
      unschedule: (id: string) => h.del<ReportScheduleRow[]>(`/v1/reports/schedules/${id}`),
      get: (id: string, q: ReportQuery = {}) => h.get<ReportData>(`/v1/reports/${id}`, q as Query),
      sheet: (id: string, q: ReportQuery = {}) => h.blob(`/v1/reports/${id}/xlsx`, q as Query),
    },
    messages: {
      list: () => h.get<ThreadRow[]>('/v1/messages'),
      get: (id: string) => h.get<ThreadDetail>(`/v1/messages/${id}`),
      start: (b: ThreadCreate) => h.post<ThreadDetail>('/v1/messages', b),
      reply: (id: string, b: ThreadReply) => h.post<ThreadDetail>(`/v1/messages/${id}/reply`, b),
      patch: (id: string, b: ThreadPatch) => h.patch<ThreadDetail>(`/v1/messages/${id}`, b),
      /** Colleagues who may write to families, to hand a conversation to. */
      staff: () => h.get<{ id: string; name: string }[]>('/v1/messages/staff'),
    },
    events: {
      list: () => h.get<EventRow[]>('/v1/events'),
      replies: (id: string) => h.get<EventReply[]>(`/v1/events/${id}/replies`),
      create: (b: EventSave) => h.post<EventRow>('/v1/events', b),
      save: (id: string, b: EventSave) => h.put<EventRow>(`/v1/events/${id}`, b),
      remove: (id: string) => h.del<void>(`/v1/events/${id}`),
      results: (id: string) => h.get<EventResults>(`/v1/events/${id}/results`),
      putResults: (id: string, b: EventEntriesPut) => h.put<EventResults>(`/v1/events/${id}/results`, b),
      certify: (id: string, b: EventCertificatesInput) => h.post<{ asked: number; skipped: { name: string; why: string }[] }>(`/v1/events/${id}/certificates`, b),
    },
    setup: {
      sections: () => h.get<SetupSection[]>('/v1/setup'),
      publicHolidays: () => h.get<{ date: string; name: string; have: boolean }[]>('/v1/setup/holidays/public'),
      save: (kind: string, row: Record<string, string>) => h.put<SetupSection[]>(`/v1/setup/${kind}`, { row }),
      remove: (kind: string, id: string) => h.del<SetupSection[]>(`/v1/setup/${kind}/${encodeURIComponent(id)}`),
      applyFee: (id: string) => h.post<{ created: number }>(`/v1/setup/fee_structures/${id}/apply`),
    },
    /** Passwords and PINs the school makes itself (security.schoolGivesSecrets). */
    signIns: {
      list: (who: SignInWho, classId?: string) => h.get<SignInPerson[]>('/v1/sign-ins', { who, ...(classId ? { classId } : {}) }),
      give: (b: SignInsGive) => h.post<SignInGiven[]>('/v1/sign-ins', b),
    },
    movingIn: {
      uploads: () => h.get<UploadRow[]>('/v1/moving-in/uploads'),
      photos: () => h.get<PhotoImportRow[]>('/v1/moving-in/photos'),
      readPhotos: (fileId: string) => h.post<PhotoImportRow[]>('/v1/moving-in/photos', { fileId }),
      batches: () => h.get<ImportBatchRow[]>('/v1/moving-in/batches'),
      upload: (b: UploadCreate) => h.post<UploadRow[]>('/v1/moving-in/uploads', b),
      activation: () => h.get<Activation>('/v1/moving-in/activation'),
      inviteFamilies: (classId?: string, remind = false) => h.post<{ sent: number }>('/v1/moving-in/families/invite', { ...(classId ? { classId } : {}), remind }),
      inviteStaff: (remind = false) => h.post<{ sent: number; skipped: string[] }>('/v1/moving-in/staff/invite', { remind }),
      letterPdf: (classId: string | undefined, role: 'family' | 'student') => h.blob('/v1/moving-in/letters.pdf', { ...(classId ? { classId } : {}), role }),
      template: (kind: string) => h.blob(`/v1/moving-in/template/${kind}`),
      exportAll: () => h.blob('/v1/moving-in/export'),
    },
    privacy: {
      requests: () => h.get<DataRequestRow[]>('/v1/privacy/requests'),
      create: (b: DataRequestCreate) => h.post<DataRequestRow>('/v1/privacy/requests', b),
      decide: (id: string, b: DataRequestDecision) => h.post<DataRequestRow>(`/v1/privacy/requests/${id}/decision`, b),
      exportData: (id: string) => h.blob(`/v1/privacy/requests/${id}/export`),
    },
    /** The school asks Tangent to change its setup. */
    changeRequests: {
      list: () => h.get<ChangeRequestRow[]>('/v1/change-requests'),
      create: (b: ChangeRequestCreate) => h.post<ChangeRequestRow[]>('/v1/change-requests', b),
    },
    settings: {
      get: () => h.get<SettingsResponse>('/v1/settings'),
      edit: () => h.get<SchoolSettingsView>('/v1/settings/edit'),
      change: (b: SchoolSettingsPatch) => h.patch<{ pending: true; approvalId: string } | { version: number }>('/v1/settings', b),
      audit: () => h.get<AuditRow[]>('/v1/settings/audit'),
      channels: () => h.get<SchoolChannels>('/v1/settings/channels'),
      /** A printed document's template as it is being edited, as a PDF (§3.6.2). */
      previewDocument: (kind: string, template: unknown) => h.postBlob('/v1/school/documents/preview', { kind, template }),
    },
    files: {
      start: (b: FileStart) => h.post<FileUpload>('/v1/files', b),
      done: (id: string) => h.post<FileRow>(`/v1/files/${id}/done`),
      thumb: (id: string, data: string) => h.post<FileRow>(`/v1/files/${id}/thumb`, { data }),
      url: (id: string, download = false) => h.get<{ url: string }>(`/v1/files/${id}/url`, download ? { download: '1' } : undefined),
      /** People's photos by their ids (students, accounts, guardians); one without a photo is left out. */
      faces: (ids: string[]) => h.get<Record<string, string>>('/v1/files/faces', { ids: ids.join(',') }),
      /** The copy a list shows: '' for a video without a picture. */
      small: (id: string) => h.get<{ url: string }>(`/v1/files/${id}/url`, { small: '1' }),
      list: (kind: FileKind, owner: string) => h.get<FileRow[]>('/v1/files', { kind, owner }),
      remove: (id: string) => h.del<void>(`/v1/files/${id}`),
    },
    online: {
      payments: () => h.get<OnlinePaymentRow[]>('/v1/fees/online'),
      refunds: () => h.get<RefundRow[]>('/v1/fees/refunds'),
      refund: (b: RefundRequest) => h.post<RefundRow>('/v1/fees/refunds', b),
      decide: (id: string, approve: boolean, note = '', password?: string) => h.post<RefundRow>(`/v1/fees/refunds/${id}/decide`, { approve, note, password }),
      upi: () => h.get<UpiCheckRow[]>('/v1/fees/upi'),
      upiDecide: (id: string, b: UpiDecide) => h.post<UpiCheckRow>(`/v1/fees/upi/${id}/decide`, b),
      reconciliation: () => h.get<ReconRow[]>('/v1/fees/reconciliation'),
      resolve: (id: string, note: string) => h.post<void>(`/v1/fees/reconciliation/${id}/resolve`, { note }),
      receipt: (paymentId: string) => h.blob(`/v1/fees/payments/${paymentId}/receipt.pdf`),
      reportCard: (examId: string, studentId: string) => h.blob(`/v1/exams/${examId}/report-cards/${studentId}`),
    },
    library: {
      view: () => h.get<LibraryView>('/v1/library'),
      scan: (code: string) => h.get<ScannedBook>(`/v1/library/scan?code=${encodeURIComponent(code)}`),
      copies: (bookId: string) => h.get<CopyRow[]>(`/v1/library/books/${bookId}/copies`),
      putCopy: (id: string, b: CopyPut) => h.put<CopyRow>(`/v1/library/copies/${id}`, b),
      history: (bookId?: string) => h.get<LoanRow[]>(`/v1/library/history${bookId ? `?bookId=${encodeURIComponent(bookId)}` : ''}`),
      add: (b: BookInput) => h.post<BookRow>('/v1/library/books', b),
      save: (id: string, b: BookInput) => h.put<BookRow>(`/v1/library/books/${id}`, b),
      remove: (id: string) => h.del<void>(`/v1/library/books/${id}`),
      issue: (b: IssueInput) => h.post<LoanRow>('/v1/library/loans', b),
      giveBack: (id: string, b: GiveBack) => h.post<{ fine: number; billed: boolean }>(`/v1/library/loans/${id}/return`, b),
      renew: (id: string) => h.post<LoanRow>(`/v1/library/loans/${id}/renew`),
      cancel: (id: string, reason: string) => h.post<void>(`/v1/library/reservations/${id}/cancel`, { reason }),
    },
    payroll: {
      pays: () => h.get<StaffPay[]>('/v1/payroll/pay'),
      setPay: (userId: string, b: StaffPayPut) => h.put<StaffPay>(`/v1/payroll/pay/${userId}`, b),
      runs: () => h.get<PayRun[]>('/v1/payroll/runs'),
      run: (id: string) => h.get<PayRunDetail>(`/v1/payroll/runs/${id}`),
      make: (month: string) => h.post<PayRunDetail>('/v1/payroll/runs', { month }),
      remove: (id: string) => h.del<void>(`/v1/payroll/runs/${id}`),
      approve: (id: string) => h.post<PayRunDetail>(`/v1/payroll/runs/${id}/approve`),
      paid: (id: string) => h.post<PayRunDetail>(`/v1/payroll/runs/${id}/paid`),
      bankFile: (id: string) => h.blob(`/v1/payroll/runs/${id}/bank.xlsx`),
      register: (id: string) => h.blob(`/v1/payroll/runs/${id}/register.xlsx`),
      slip: (id: string) => h.blob(`/v1/payroll/slips/${id}.pdf`),
      taxForm: (userId: string, year: number) => h.blob(`/v1/payroll/tax-form/${userId}.pdf?year=${year}`),
    },
    staffTime: {
      day: (date: string) => h.get<StaffDayRow[]>('/v1/staff-attendance', { date }),
      today: () => h.get<{ total: number; in: number; late: number; leave: number; missing: number }>('/v1/staff-attendance/today'),
      mark: (date: string, b: StaffMarksPut) => h.put<{ ok: true }>(`/v1/staff-attendance/${date}`, b),
      month: (month: string) => h.get<StaffMonthRow[]>('/v1/staff-attendance/month', { month }),
      monthSheet: (month: string) => h.blob(`/v1/staff-attendance/month.xlsx?month=${encodeURIComponent(month)}`),
      leave: (status?: string) => h.get<StaffLeaveRow[]>('/v1/staff-leave', status ? { status } : undefined),
      record: (b: StaffLeaveInput) => h.post<StaffLeaveRow>('/v1/staff-leave', b),
      cancel: (id: string, note: string) => h.post<{ ok: true }>(`/v1/staff-leave/${id}/cancel`, { note }),
      balances: () => h.get<{ year: string; rows: { userId: string; name: string; balances: LeaveBalance[] }[] }>('/v1/staff-leave/balances'),
      adjust: (b: LeaveAdjustInput) => h.post<{ ok: true }>('/v1/staff-leave/adjust', b),
    },
    daily: {
      page: (classId: string, date: string) => h.get<DailyPage>('/v1/daily', { classId, date }),
      save: (b: DailyPut) => h.put<DailyPage>('/v1/daily', b),
      send: (classId: string, date: string) => h.post<{ sent: number }>('/v1/daily/send', { classId, date }),
    },
    progress: {
      page: (classId: string, termId?: string) => h.get<ProgressPage>('/v1/progress', { classId, termId }),
      save: (b: ProgressPut) => h.put<ProgressPage>('/v1/progress', b),
      send: (b: ProgressSend) => h.post<{ sent: number; empty: number }>('/v1/progress/send', b),
      takeBack: (b: ProgressSend & { studentId?: string }) => h.post<{ back: number }>('/v1/progress/take-back', b),
      card: (studentId: string, termId?: string) => h.get<ProgressCard>(`/v1/progress/card/${studentId}`, { termId }),
      pdf: (q: { studentId?: string; classId?: string; termId?: string }) => h.blob(`/v1/progress/cards.pdf?${new URLSearchParams(Object.entries(q).filter((e): e is [string, string] => !!e[1]))}`),
      notes: (q: { classId?: string; studentId?: string }) => h.get<ObservationRow[]>('/v1/progress/notes', q),
      addNote: (b: ObservationInput) => h.post<ObservationRow>('/v1/progress/notes', b),
      removeNote: (id: string) => h.del<void>(`/v1/progress/notes/${id}`),
    },
    health: {
      notes: (q: { classId?: string; studentId?: string } = {}) => h.get<HealthNoteRow[]>('/v1/health/notes', q),
      saveNote: (b: HealthNoteInput, id?: string) => (id ? h.put<HealthNoteRow>(`/v1/health/notes/${id}`, b) : h.post<HealthNoteRow>('/v1/health/notes', b)),
      removeNote: (id: string) => h.del<void>(`/v1/health/notes/${id}`),
      medicines: (q: { classId?: string; studentId?: string } = {}) => h.get<MedicineRow[]>('/v1/health/medicine', q),
      addMedicine: (b: MedicineInput) => h.post<MedicineRow>('/v1/health/medicine', b),
      answerMedicine: (id: string, b: MedicineAnswer) => h.post<MedicineRow>(`/v1/health/medicine/${id}/answer`, b),
      stopMedicine: (id: string) => h.post<MedicineRow>(`/v1/health/medicine/${id}/stop`),
      give: (id: string, b: MedicineGive) => h.post<MedicineRow>(`/v1/health/medicine/${id}/give`, b),
      accidents: (q: { classId?: string; studentId?: string } = {}) => h.get<AccidentRow[]>('/v1/health/accidents', q),
      addAccident: (b: AccidentInput) => h.post<AccidentRow>('/v1/health/accidents', b),
      due: () => h.get<CheckupDue[]>('/v1/health/checkups/due'),
      checkups: (classId: string, on: string) => h.get<CheckupPage>('/v1/health/checkups', { classId, on }),
      saveCheckups: (b: CheckupPut) => h.put<CheckupPage>('/v1/health/checkups', b),
    },
    daycare: {
      day: (date: string) => h.get<DaycareDay[]>('/v1/daycare/day', { date }),
      mark: (b: DaycareMark) => h.post<DaycareDay[]>('/v1/daycare/mark', b),
      bookings: () => h.get<DaycareBooking[]>('/v1/daycare/bookings'),
      book: (b: DaycareBook) => h.post<DaycareBooking>('/v1/daycare/bookings', b),
      answer: (id: string, b: MedicineAnswer) => h.post<DaycareBooking>(`/v1/daycare/bookings/${id}/answer`, b),
      end: (id: string) => h.del<void>(`/v1/daycare/bookings/${id}`),
      lines: (month: string) => h.get<DaycareBillLine[]>('/v1/daycare/bill', { month }),
      bill: (b: DaycareBill) => h.post<{ billed: number; amount: number }>('/v1/daycare/bill', b),
    },
    menu: {
      week: (day: string) => h.get<MenuWeek>('/v1/menu', { day }),
      save: (b: MenuPut) => h.put<MenuWeek>('/v1/menu', b),
    },
    stock: {
      items: () => h.get<StockItem[]>('/v1/stock/items'),
      saveItem: (b: StockItemPut, id?: string) => (id ? h.put<StockItem[]>(`/v1/stock/items/${id}`, b) : h.post<StockItem[]>('/v1/stock/items', b)),
      count: (b: StockIn) => h.post<StockItem[]>('/v1/stock/count', b),
      moves: (q: { itemId?: string; studentId?: string } = {}) => h.get<StockMove[]>('/v1/stock/moves', q),
      give: (b: StockGive) => h.post<{ given: number }>('/v1/stock/give', b),
      takeBack: (id: string) => h.post<{ stillCharged: boolean }>(`/v1/stock/moves/${id}/back`),
    },
    inspection: {
      page: () => h.get<InspectionPage>('/v1/inspection'),
      savePaper: (b: CentrePaperPut, id?: string) => (id ? h.put<InspectionPage>(`/v1/inspection/papers/${id}`, b) : h.post<InspectionPage>('/v1/inspection/papers', b)),
      removePaper: (id: string) => h.del<void>(`/v1/inspection/papers/${id}`),
      registers: () => h.blob('/v1/inspection/registers.xlsx'),
      concerns: () => h.get<ConcernRow[]>('/v1/inspection/concerns'),
      concern: (id: string) => h.get<ConcernFull>(`/v1/inspection/concerns/${id}`),
      addConcern: (b: ConcernInput) => h.post<ConcernRow[]>('/v1/inspection/concerns', b),
      noteConcern: (id: string, b: ConcernNote) => h.post<ConcernFull>(`/v1/inspection/concerns/${id}/notes`, b),
    },
    committee: {
      page: () => h.get<CommitteePage>('/v1/committee'),
      saveMember: (b: CommitteeMemberPut, id?: string) => (id ? h.put<CommitteePage>(`/v1/committee/members/${id}`, b) : h.post<CommitteePage>('/v1/committee/members', b)),
      removeMember: (id: string) => h.del<void>(`/v1/committee/members/${id}`),
      saveMeeting: (b: CommitteeMeetingPut, id?: string) => (id ? h.put<CommitteePage>(`/v1/committee/meetings/${id}`, b) : h.post<CommitteePage>('/v1/committee/meetings', b)),
      removeMeeting: (id: string) => h.del<void>(`/v1/committee/meetings/${id}`),
    },
    followups: {
      page: () => h.get<FollowupsPage>('/v1/followups'),
      plan: (b: FollowupPut) => h.post<FollowupsPage>('/v1/followups', b),
      done: (id: string, outcome: string) => h.post<FollowupsPage>(`/v1/followups/${id}/done`, { outcome }),
      remove: (id: string) => h.del<void>(`/v1/followups/${id}`),
    },
    branches: () => h.get<BranchesPage>('/v1/branches'),
    syllabus: {
      page: (classId: string) => h.get<SyllabusPage>('/v1/syllabus', { classId }),
      coverage: () => h.get<SyllabusCoverage[]>('/v1/syllabus/coverage'),
      add: (b: SyllabusAdd) => h.post<{ added: number }>('/v1/syllabus', b),
      save: (id: string, b: SyllabusEdit) => h.put<SyllabusTopicRow>(`/v1/syllabus/${id}`, b),
      remove: (id: string) => h.del<void>(`/v1/syllabus/${id}`),
      copy: (b: SyllabusCopy) => h.post<{ added: number }>('/v1/syllabus/copy', b),
      send: (b: SyllabusPlanRef) => h.post<{ ok: true }>('/v1/syllabus/send', b),
      mark: (id: string, b: SyllabusMark) => h.post<SyllabusTopicRow>(`/v1/syllabus/${id}/mark`, b),
    },
    diary: {
      list: (q: { classId?: string; from?: string; to?: string }) => h.get<DiaryRow[]>('/v1/diary', q),
      pages: (classId: string) => h.get<DiaryPages>('/v1/diary/pages', { classId }),
      classes: () => h.get<{ classId: string; className: string; classTeacher: boolean; subjects: { id: string; name: string }[] }[]>('/v1/diary/classes'),
      add: (b: DiaryInput) => h.post<DiaryRow>('/v1/diary', b),
      save: (id: string, b: DiaryInput) => h.put<DiaryRow>(`/v1/diary/${id}`, b),
      remove: (id: string) => h.del<void>(`/v1/diary/${id}`),
      acks: (id: string) => h.get<{ studentId: string; name: string; at: string | null }[]>(`/v1/diary/${id}/acks`),
    },
    meetings: {
      list: () => h.get<MeetingRow[]>('/v1/meetings'),
      add: (b: MeetingInput) => h.post<MeetingRow>('/v1/meetings', b),
      save: (id: string, b: MeetingInput) => h.put<MeetingRow>(`/v1/meetings/${id}`, b),
      remove: (id: string) => h.del<void>(`/v1/meetings/${id}`),
      slots: (id: string) => h.get<MeetingSlotRow[]>(`/v1/meetings/${id}/slots`),
      register: (id: string, classId?: string) => h.get<MeetingRegister>(`/v1/meetings/${id}/register`, classId ? { classId } : undefined),
      putRegister: (id: string, b: MeetingRegisterPut) => h.put<MeetingRegister>(`/v1/meetings/${id}/register`, b),
      cancel: (slotId: string) => h.post<{ ok: true }>(`/v1/meetings/slots/${slotId}/cancel`),
      book: (b: MeetingBookInput) => h.post<MeetingSlotRow>('/v1/meetings/book', b),
    },
    visitors: {
      list: (view: string, q = '') => h.get<VisitorRow[]>('/v1/visitors', { view, q }),
      add: (b: VisitorInput) => h.post<VisitorRow>('/v1/visitors', b),
      save: (id: string, b: VisitorInput) => h.put<VisitorRow>(`/v1/visitors/${id}`, b),
      byCode: (code: string) => h.post<VisitorRow>('/v1/visitors/code', { code }),
      signIn: (id: string) => h.post<VisitorRow>(`/v1/visitors/${id}/in`),
      signOut: (id: string) => h.post<VisitorRow>(`/v1/visitors/${id}/out`),
      cancel: (id: string) => h.post<VisitorRow>(`/v1/visitors/${id}/cancel`),
      badge: (id: string) => h.blob(`/v1/visitors/${id}/badge.pdf`),
      rollCall: () => h.get<RollCall>('/v1/visitors/roll-call'),
      rollCallPdf: () => h.blob('/v1/visitors/roll-call.pdf'),
      passes: (day: string) => h.get<GatePassRow[]>('/v1/gate-passes', { day }),
      askPass: (b: GatePassInput) => h.post<GatePassRow>('/v1/gate-passes', b),
      passOut: (id: string) => h.post<GatePassRow>(`/v1/gate-passes/${id}/out`),
      cancelPass: (id: string) => h.post<GatePassRow>(`/v1/gate-passes/${id}/cancel`),
      passPdf: (id: string) => h.blob(`/v1/gate-passes/${id}/pass.pdf`),
      people: (studentId: string) => h.get<PickupPerson[]>('/v1/pickup/people', { studentId }),
      addPerson: (b: PickupInput) => h.post<PickupPerson[]>('/v1/pickup/people', b),
      removePerson: (id: string) => h.del<void>(`/v1/pickup/people/${id}`),
      check: (code: string) => h.post<{ parent: string; students: { id: string; name: string; className: string }[]; people: PickupPerson[] }>('/v1/pickup/check', { code }),
      pickup: (b: PickupRecord) => h.post<{ ok: true }>('/v1/pickup', b),
      pickups: (day: string) => h.get<{ id: string; studentId: string; studentName: string; className: string; name: string; byCode: boolean; at: string }[]>('/v1/pickup', { day }),
      late: (b: LateInput) => h.post<{ ok: true }>('/v1/late-arrivals', b),
      lateList: (day: string) => h.get<{ id: string; studentId: string; studentName: string; className: string; at: string; reason: string }[]>('/v1/late-arrivals', { day }),
    },
    options: {
      taught: () => h.get<TaughtRow[]>('/v1/subjects/taught'),
      list: () => h.get<OptionGroup[]>('/v1/options'),
      students: (id: string) => h.get<OptionStudent[]>(`/v1/options/${id}/students`),
      choose: (id: string, b: OptionsPut) => h.put<OptionStudent[]>(`/v1/options/${id}/students`, b),
    },
    certificates: {
      list: (q: { state?: string; studentId?: string; q?: string } = {}) => h.get<CertificateRow[]>('/v1/certificates', q),
      types: () => h.get<CertificateType[]>('/v1/certificates/types'),
      request: (b: CertificateRequest) => h.post<CertificateRow>('/v1/certificates', b),
      cancel: (id: string) => h.post<CertificateRow>(`/v1/certificates/${id}/cancel`),
      revoke: (id: string, note: string) => h.post<CertificateRow>(`/v1/certificates/${id}/revoke`, { note }),
      pdf: (id: string) => h.blob(`/v1/certificates/${id}/certificate.pdf`),
      register: () => h.blob('/v1/certificates/register.pdf'),
      idCards: (b: IdCardsInput) => h.postBlob('/v1/certificates/id-cards', b),
      verify: (token: string) => h.get<CertificateCheck>(`/v1/certificates/verify/${encodeURIComponent(token)}`),
    },
    transport: {
      view: () => h.get<TransportView>('/v1/transport'),
      add: (b: BusRouteInput) => h.post<BusRouteRow>('/v1/transport/routes', b),
      save: (id: string, b: BusRouteInput) => h.put<BusRouteRow>(`/v1/transport/routes/${id}`, b),
      remove: (id: string) => h.del<void>(`/v1/transport/routes/${id}`),
      rider: (b: RiderInput) => h.put<void>('/v1/transport/riders', b),
      documents: (routeId: string, b: TransportDocsPut) => h.put<BusRouteRow>(`/v1/transport/routes/${routeId}/documents`, b),
      places: (q: string) => h.get<{ label: string; lat: number; lng: number }[]>('/v1/transport/places', { q }),
      /** Every bus as it moves (`bus.position`), and each trip's start, end, delay and marks (`bus.trip`). */
      live: (on: Parameters<typeof h.live>[2]) => h.live('/v1/live', { watch: 'buses' }, on),
      bill: (routeId: string, b: { title: string; dueOn: string; from?: string; to?: string }) => h.post<{ created: number; skipped: number; total: number }>(`/v1/transport/routes/${routeId}/bill`, b),
    },
    gallery: {
      albums: () => h.get<AlbumRow[]>('/v1/gallery'),
      add: (b: AlbumInput) => h.post<AlbumRow>('/v1/gallery', b),
      save: (id: string, b: AlbumInput) => h.put<AlbumRow>(`/v1/gallery/${id}`, b),
      publish: (id: string, published: boolean) => h.post<AlbumRow>(`/v1/gallery/${id}/publish`, { published }),
      remove: (id: string) => h.del<void>(`/v1/gallery/${id}`),
      photos: (id: string) => h.get<PhotoRow[]>(`/v1/gallery/${id}/photos`),
      tag: (fileId: string, studentIds: string[]) => h.put<void>(`/v1/gallery/photos/${fileId}/tags`, { studentIds }),
      reports: () => h.get<GalleryReportRow[]>('/v1/gallery/reports'),
      resolve: (id: string, remove: boolean) => h.post<void>(`/v1/gallery/reports/${id}/resolve`, { remove }),
    },
    year: {
      view: () => h.get<YearView>('/v1/year'),
      create: (b: NewYearInput) => h.post<void>('/v1/year', b),
      start: (id: string) => h.post<void>(`/v1/year/${id}/start`),
      remove: (id: string) => h.del<void>(`/v1/year/${id}`),
      preview: () => h.get<PromotionPreview>('/v1/year/promotion'),
      promote: (b: PromotionInput) => h.post<{ runId: string; moved: number; left: number }>('/v1/year/promotion', b),
      undo: (runId: string) => h.post<void>(`/v1/year/promotion/${runId}/undo`),
      leaver: (b: LeaverInput) => h.post<void>('/v1/year/leavers', b),
      rejoin: (id: string) => h.post<void>(`/v1/year/leavers/${id}/rejoin`),
    },
  };
}

/** A report sent by itself every week or month to chosen staff. */
export interface ReportScheduleRow { id: string; reportId: string; classId: string | null; every: 'week' | 'month'; day: number; to: string[]; title: string; toNames: string[]; lastSent: string | null }

/** How far a zip of students' photos got (Moving in). */
export interface PhotoImportRow { id: string; status: 'waiting' | 'running' | 'done' | 'failed'; total: number; done: number; matched: number; unmatched: string[]; error: string | null; by: string; createdAt: string; doneAt: string | null }

/** The upload itself, straight to storage. A browser says only "Failed to fetch" when storage cannot be reached or refuses it. */
async function send(to: FileUpload['upload'], file: File): Promise<void> {
  const res = await fetch(to.url, { method: to.method, headers: to.headers, body: file }).catch(() => null);
  if (!res?.ok) throw new Error('The upload did not go through. Try again.');
}

/** Uploads a file straight to storage (the address comes from the API), then tells the API it arrived. */
export async function uploadFile(api: ReturnType<typeof schoolApi>, kind: FileKind, ownerId: string, file: File, doc?: string): Promise<FileRow> {
  const { fileId, upload } = await api.files.start({ kind, ownerId, name: file.name, mime: file.type, bytes: file.size, doc });
  await send(upload, file).catch(async (e) => { await api.files.remove(fileId).catch(() => undefined); throw e; });
  const row = await api.files.done(fileId);
  // A photo gets a small copy for lists and a video a picture of itself, made here by the browser; without one, lists show the photo
  // itself, or a plain tile for the video.
  if (/^(image|video)\//.test(file.type) && typeof createImageBitmap === 'function') await (file.type.startsWith('video/') ? videoFrame(file).then(smallCopy) : smallCopy(file)).then((data) => (data ? api.files.thumb(fileId, data) : null)).catch(() => undefined);
  return row;
}

/** A video a second in, ready to be drawn; fails when this browser cannot play it, or takes longer than ten seconds to. */
function videoFrame(file: File): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video');
    const src = URL.createObjectURL(file);
    const end = (ok: boolean) => { clearTimeout(late); URL.revokeObjectURL(src); if (ok) resolve(v); else reject(new Error('This browser cannot play the video.')); };
    const late = setTimeout(() => end(false), 10_000);
    v.muted = true;
    v.preload = 'auto';
    v.onerror = () => end(false);
    v.onloadeddata = () => { v.onseeked = () => end(true); v.currentTime = Math.min(1, (v.duration || 0) / 2); };
    v.src = src;
  });
}

/** A photo at most 480 pixels on its long side, as a JPEG data URL (null when the browser cannot read it). */
async function smallCopy(file: File | HTMLVideoElement): Promise<string | null> {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 480 / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
  img.close();
  const url = canvas.toDataURL('image/jpeg', 0.8);
  return url.startsWith('data:image/jpeg') ? url : null;
}

