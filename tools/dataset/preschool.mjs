// A fictional preschool in Pune, mid-year: Playgroup to UKG, one section each, three dozen children, five teachers and one
// van. It is set up with the Preschool type in the console's wizard (its classes, day and learning areas come from the type),
// and its people, fees and roll come in from the simple sheets a small school keeps. Every value is made up, from one seed.
// See docs/test-school.md.
import { toCsv } from '../../packages/db/dist/index.js';
import { SCHOOL_TYPES } from '../../packages/contracts/dist/index.js';

const DAY = 86_400_000;
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const add = (d, n) => iso(Date.parse(`${d}T00:00:00Z`) + n * DAY);
const weekday = (d) => new Date(`${d}T00:00:00Z`).getUTCDay();
const pad = (n, w = 2) => String(n).padStart(w, '0');

const GIRLS = ['Anvi', 'Kiara', 'Myra', 'Saanvi', 'Pari', 'Siya', 'Ira', 'Aadhya', 'Zoya', 'Tara', 'Navya', 'Ruhi', 'Mahi', 'Inaya', 'Aarohi', 'Vanya', 'Kyra', 'Meher'];
const BOYS = ['Vihaan', 'Reyansh', 'Ayaan', 'Kabir', 'Shaurya', 'Advik', 'Rudra', 'Arnav', 'Yuvan', 'Atharv', 'Ishaan', 'Zain', 'Neel', 'Veer', 'Ivaan', 'Darsh', 'Aarav', 'Samar'];
const PARENTS = [['Rohan', 'Pooja'], ['Amit', 'Sneha'], ['Imran', 'Sana'], ['Nikhil', 'Rutuja'], ['Kunal', 'Priya'], ['Sachin', 'Manasi'], ['Vikram', 'Neha'], ['Joel', 'Sharon'], ['Aditya', 'Ketaki'], ['Harsh', 'Disha']];
const SURNAMES = ['Kulkarni', 'Deshmukh', 'Shaikh', 'Joshi', 'Patil', 'Shah', 'Mehta', 'Fernandes', 'Gokhale', 'Chavan', 'Pawar', 'Rao'];
const SEATS = { Playgroup: 7, Nursery: 10, LKG: 10, UKG: 9 };
const FEES = { Playgroup: 9000, Nursery: 10500, LKG: 11500, UKG: 11500 };

export function generatePreschool({ today = iso(Date.now()), seed = 20261227 } = {}) {
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const Y = Number(today.slice(5, 7)) >= 4 ? Number(today.slice(0, 4)) : Number(today.slice(0, 4)) - 1;
  const phone = (() => { let n = 7100; return () => `98220${pad(n++, 5)}`; })();
  const type = SCHOOL_TYPES.find((t) => t.key === 'preschool');
  const domain = 'littlelanterns.example';

  const head = { name: 'Revati Sathe', email: `head@${domain}`, phone: phone() };
  const teachers = ['Shalaka Bhide', 'Farah Shaikh', 'Mrunal Jadhav', 'Leena D’Souza', 'Gauri Phadke'].map((name) => ({ name, email: `${name.split(' ')[0].toLowerCase()}@${domain}`, phone: phone(), designation: 'Teacher', department: 'Teaching', role: 'Teacher', joined: `${Y - 2}-06-01` }));
  const driver = { name: 'Santosh Kamble', email: `santosh@${domain}`, phone: phone(), designation: 'Van driver', department: 'Transport', role: 'Driver', joined: `${Y - 1}-06-01` };
  const classes = type.classes.map((c) => c.name);

  const students = [];
  let seq = 1, girl = 0, boy = 0;
  for (const cls of classes) for (let i = 0; i < SEATS[cls]; i++) {
    const last = pick(SURNAMES), [father, mother] = PARENTS[students.length % PARENTS.length];
    // Two families have two children here: the last of LKG and the last of UKG are the first two of Nursery's brothers or sisters.
    const sibling = (cls === 'LKG' || cls === 'UKG') && i === SEATS[cls] - 1 ? students.filter((x) => x.cls === 'Nursery')[cls === 'LKG' ? 0 : 1] : null;
    const isGirl = rnd() < 0.5;
    const grade = type.classes.find((c) => c.name === cls).grade;
    const first = isGirl ? GIRLS[girl++ % GIRLS.length] : BOYS[boy++ % BOYS.length];
    students.push({ adm: `LL-${Y}-${pad(seq++, 3)}`, name: `${first} ${sibling?.last ?? last}`, last: sibling?.last ?? last, cls, roll: i + 1, girl: isGirl,
      dob: `${Y - 5 - grade}-${pad(1 + Math.floor(rnd() * 12))}-${pad(1 + Math.floor(rnd() * 28))}`, father: sibling?.father ?? `${father} ${last}`, mother: sibling?.mother ?? `${mother} ${last}`,
      fatherPhone: sibling?.fatherPhone ?? phone(), motherPhone: sibling?.motherPhone ?? phone(), email: sibling?.email ?? `${father}.${last}${students.length}@example.com`.toLowerCase(), van: rnd() < 0.4, joined: `${Y}-06-${pad(10 + (i % 5))}`, attendance: 0.86 + rnd() * 0.12 });
  }
  const holidays = [['Independence Day', `${Y}-08-15`, ''], ['Gandhi Jayanti', `${Y}-10-02`, ''], ['Diwali holidays', `${Y}-11-06`, `${Y}-11-13`], ['Christmas', `${Y}-12-25`, ''], ['Republic Day', `${Y + 1}-01-26`, '']];
  const closed = new Set(holidays.flatMap(([, a, b]) => { const out = []; for (let d = a; d <= (b || a); d = add(d, 1)) out.push(d); return out; }));
  const days = [];
  // The last six weeks of the roll, Monday to Friday: present or absent, nothing else.
  for (let d = add(today, -42); d < today; d = add(d, 1)) if (![0, 6].includes(weekday(d)) && !closed.has(d) && d >= `${Y}-06-15`) days.push(d);
  const roll = days.flatMap((d) => students.map((x) => [d, x.adm, rnd() < x.attendance ? 'present' : 'absent']));

  const quarters = [[`${Y}-06-15`, 'Q1'], [`${Y}-09-10`, 'Q2'], [`${Y}-12-10`, 'Q3'], [`${Y + 1}-03-10`, 'Q4']].filter(([d]) => d <= add(today, 30));
  const dues = quarters.flatMap(([due, q]) => students.flatMap((x) => [[x.adm, 'Preschool fee', `Preschool fee ${q}`, String(FEES[x.cls]), due, '0'], ...(x.van ? [[x.adm, 'Van', `Van ${q}`, '4500', due, '0']] : [])]));
  let receipt = 1;
  const payments = dues.flatMap(([adm, , title, amount, due]) => { const on = add(due, Math.floor(rnd() * 20)); return on < today && rnd() < 0.88 ? [[`LL/${pad(Y % 100)}/${pad(receipt++, 4)}`, adm, title, amount, on, pick(['UPI', 'UPI', 'Cash', 'NEFT']), '']] : []; });

  const files = [];
  const put = (name, rows, kind) => files.push({ name, content: toCsv(rows), kind, from: 'The school’s own sheet' });
  put('01-holidays.csv', [['name', 'starts_on', 'ends_on'], ...holidays], 'holidays');
  put('02-staff.csv', [['name', 'email', 'phone', 'designation', 'department', 'joined_on', 'role'], ...[...teachers, driver].map((t) => [t.name, t.email, t.phone, t.designation, t.department, t.joined, t.role])], 'staff');
  put('03-classes.csv', [['class', 'class_teacher'], ...classes.map((c, i) => [c, teachers[i].email])], 'classes');
  put('04-children.csv', [['Admission no', 'First name', 'Last name', 'Class', 'Roll number', 'Date of birth', 'Gender', 'Admission date', 'Father name', 'Father mobile phone', 'Father email', 'Mother name', 'Mother mobile phone'],
    ...students.map((x) => [x.adm, x.name.split(' ')[0], x.last, x.cls, String(x.roll), x.dob, x.girl ? 'Female' : 'Male', x.joined, x.father, x.fatherPhone, x.email, x.mother, x.motherPhone])], 'students');
  put('05-enquiries.csv', [['child_name', 'grade_sought', 'guardian_name', 'phone', 'source', 'stage', 'note'],
    ...Array.from({ length: 6 }, (_, i) => { const last = pick(SURNAMES); return [`${pick(i % 2 ? GIRLS : BOYS)} ${last}`, classes[i % 4], `${pick(PARENTS)[0]} ${last}`, phone(), pick(['walk-in', 'referral', 'website']), 'enquiry', i % 3 ? '' : 'Wants to see the play area first']; })], 'admissions');
  put('06-fee-heads.csv', [['name', 'order', 'concession'], ['Preschool fee', '1', 'yes'], ['Van', '2', 'no'], ['Kit', '3', 'no']], 'fee_heads');
  put('07-dues.csv', [['admission_no', 'head', 'title', 'amount', 'due_on', 'waived'], ...dues], 'fee_dues');
  put('08-payments.csv', [['Receipt No', 'Admn No', 'Particular', 'Amount Paid', 'Receipt Date', 'Payment Mode', 'Cheque No'], ...payments], 'payments');
  put('09-roll.csv', [['date', 'admission_no', 'status'], ...roll], 'attendance');
  put('10-van.csv', [['Route', 'Stop', 'Stop No', 'Pick up', 'Drop', 'Bus No', 'Driver Email'], ...[['Kothrud Depot', '08:25', '12:55'], ['Paud Road', '08:35', '12:45'], ['Karve Statue', '08:45', '12:35']].map(([stop, up, down], i) => ['Van', stop, String(i + 1), up, down, 'MH12 V 2207', driver.email])], 'transport_routes');
  put('11-van-riders.csv', [['Admn No', 'Route Name', 'Stop'], ...students.filter((x) => x.van).map((x, i) => [x.adm, 'Van', ['Kothrud Depot', 'Paud Road', 'Karve Statue'][i % 3]])], 'transport');

  const who = (x) => ({ name: x.name, email: x.email, phone: `+91${x.phone}` });
  const child = (x) => ({ name: x.name, admissionNo: x.adm, class: x.cls });
  const two = students.find((x) => students.filter((y) => y.fatherPhone === x.fatherPhone).length === 2);
  const one = students.find((x) => x.van && students.filter((y) => y.fatherPhone === x.fatherPhone).length === 1);
  const parent = (x) => ({ name: x.father, phone: `+91${x.fatherPhone}`, email: x.email, children: students.filter((y) => y.fatherPhone === x.fatherPhone).map(child) });
  const manifest = {
    generatedFor: today, seed,
    school: { name: 'Little Lanterns Preschool', shortName: 'Little Lanterns', slug: 'little-lanterns', board: 'Other', address: '14 Karve Road, Kothrud', city: 'Pune', country: 'IN', timezone: 'Asia/Kolkata', locale: 'en-IN', currency: 'INR', language: 'en',
      color: '#D9622B', logoText: 'L', appName: 'Little Lanterns', tagline: 'Small steps, bright days', contactName: head.name, contactPhone: `+91 ${head.phone}`, contactEmail: head.email },
    lift: ['transport.liveBus'],
    // What the wizard is given: the type's own plan, modules, features, classes and the first admin's post.
    type: type.key, start: 'empty', plan: type.plan, features: type.features, classes: type.classes, post: type.admin, students: 60,
    // The type leaves daycare, the menu and stock for a school that wants them; the test school runs them, so their pages have records,
    // and shows families what their class learns.
    modules: [...type.modules, 'daycare', 'menu', 'inventory', 'campuses'],
    settings: { 'calendar.weeklyOff': ['sat', 'sun'], 'syllabus.families': true, 'menu.meals': [{ key: 'snack', name: 'Snack' }, { key: 'lunch', name: 'Lunch' }],
      'daycare.plans': [{ key: 'half', name: 'Until 3 pm', from: '12:30', to: '15:00', by: 'month', price: 2500 }, { key: 'full', name: 'Until 6 pm', from: '12:30', to: '18:00', by: 'month', price: 4500 }] },
    people: { principal: who(head), classTeacher: { ...who(teachers[2]), class: 'LKG' }, otherTeacher: who(teachers[4]), driver: { ...who(driver), route: 'Van' }, parentOfTwo: parent(two), parentOfOne: parent(one) },
    files: files.map(({ name, kind, from }) => ({ name, kind, upload: null, from })),
    expect: { students: students.length, classes: classes.length, staff: teachers.length + 2, riders: students.filter((x) => x.van).length, receipts: payments.length },
  };
  return { manifest, files };
}
