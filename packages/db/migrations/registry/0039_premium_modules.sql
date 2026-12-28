-- kind: backfill
-- The Premium plan is the one that sells every module. A plan already kept is never rewritten when the platform gains modules, so
-- a Premium that still holds all it was made with gets the new ones here; one an owner has changed stays as they set it. What a
-- school has does not change: its modules are its own.
update plans set modules = modules || '["syllabus","daily","progress","health","daycare","menu","inventory","inspection","campuses"]'::jsonb
 where key = 'premium'
   and modules @> '["people","attendance","fees","notices","timetable","homework","events","exams","chat","transport","library","gallery","staffAttendance","diary","ptm","visitors","certificates","payroll"]'::jsonb
   and not modules @> '["syllabus"]'::jsonb;
