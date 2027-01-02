# A request for a copy, a correction or deletion of personal data

The school is the controller of its families' and staff's data; Tangent processes it for the school. Requests go to the
school, which answers them; Tangent helps when asked.

## Where requests arrive

- Families ask in the app (Settings → Privacy → Ask for a copy / a correction / to delete it, or Withdraw my consent).
- The school's office records requests made in person or by letter: admin → Privacy requests → Log a request.
- Console → Compliance → Data requests lists every school's open requests and how long they have waited.

## Answering (the school's office)

1. **Copy (access).** For a request made in the app: Privacy requests → the request → **Download their data**, a zip with one
   spreadsheet for each kind of record (account, students, guardians, attendance, marks, fees, payments, library,
   messages, leave, forms). For a request logged at the office (a name in words), gather the same from the student's
   record, Fees, Exams and Reports. Send the copy through the school's usual channel, then answer the request (Answer →
   Done, saying what was sent).
2. **Correction.** The office corrects the record where it lives and answers the request with what changed.
3. **Deletion.** What the law makes the school keep (fee receipts, attendance registers for the country's minimum) is
   kept. A student who has left is erased with the other leavers past the school's retention period: console → the
   school → Data → Students who left → Request erasure (a second person approves, and the school's code is typed to confirm).
   The office answers the request saying what was erased and what is kept, and why.

   **What goes** (`apps/api/src/school/erasure.ts`, one list for every table): the child's name, birth date, address, photos and
   papers, health, diary, pickup and conduct records, chats, requests, remarks; their name in the log and in the files the school
   imported; messages sent to the family and anything sent before the retention period; and the parents' own records and
   sign-ins, unless they have another child at the school or work there. **What stays, under “Erased student” and the admission
   number:** bills and receipts, attendance registers, class changes, marks and results, event results, and that a certificate
   was issued (its QR code still says it is genuine). An import made in the last 30 days can still be undone, so what it keeps
   is cleared by a second run 31 days later. **Not searched:** photos of a group in the gallery, the visitors' log, text written
   for a whole class, the data requests themselves, and backups, which go when their own time is up. Look at those by hand.
4. **Withdrawn consent.** The app records it and opens a deletion request; the office answers it as above.

A request the school will not carry out is answered with Decline and the reason (the family reads it).

## Deadlines

The country's legal deadline applies (for example one month under UK GDPR). Answer within it, and note any extension and
its reason in the answer.
