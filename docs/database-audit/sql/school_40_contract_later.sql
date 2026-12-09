-- kind: contract
-- Proposed for LATER (not applied, not part of this release). Each step needs its code change shipped and live on every
-- school first; the expand/contract order is the one packages/db/migrations already follows.
set local lock_timeout = '5s';

-- 1. transport_assignments.route copies transport_routes.name (transport.service.ts:119 keeps it in step on rename; 0 of 308
--    rows differ today). Before dropping it, these readers must join transport_routes instead:
--      students.service.ts:226, transport.service.ts:381, packages/db/src/import/kinds.ts:888 and :895 (export and import).
alter table transport_assignments drop column route;

-- 2. exam_results.exam duplicates exam_id (learning.service.ts:538 writes the same id to both) and the only rows that differ
--    are pre-0021 ones with exam_id null (0 on the test school). Before this, office.service.ts:239 and :274 drop their
--    "r.exam_id is null and r.exam = e.name" fallback and learning.service.ts:538 stops writing exam.
--    Precondition, must return 0:  select count(*) from exam_results where exam_id is null;
alter table exam_results drop constraint exam_results_student_id_exam_pk,
  alter column exam_id set not null,
  add constraint exam_results_pkey primary key (student_id, exam_id);
alter table exam_results drop column exam;  -- exam_results_exam_idx (exam_id) stays: it serves lookups by exam

-- 3. fee_invoices.head and fee_structures.head reference fee_heads.key. Two writers insert a head that may not exist yet:
--    fees.service.ts:309 ('fine') and transport.service.ts:193 ('transport'). Both must first upsert their head the way
--    library.service.ts:202 and certificates.service.ts:160 already do. Then:
alter table fee_invoices   add constraint fee_invoices_head_fk   foreign key (head) references fee_heads(key) on update cascade not valid;
alter table fee_structures add constraint fee_structures_head_fk foreign key (head) references fee_heads(key) on update cascade not valid;
alter table fee_invoices   validate constraint fee_invoices_head_fk;
alter table fee_structures validate constraint fee_structures_head_fk;
