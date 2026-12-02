const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../js/core.js');

test('parseDateLocal and Thai date formatting handle Buddhist Era accurately', () => {
  const dt = Core.parseDateLocal('2026-11-26');
  assert.equal(dt.getFullYear(), 2026);
  assert.equal(dt.getMonth(), 10);
  assert.equal(dt.getDate(), 26);

  assert.equal(Core.getDayOfWeek('2026-11-26'), 4); // Thursday
  assert.equal(Core.getDayOfWeek('2026-11-29'), 7); // Sunday
  assert.equal(Core.formatThaiDateShort('2026-11-26'), '26 พ.ย. 69');
  assert.equal(Core.formatThaiDateNumeric('2026-11-26'), '26/11/69');
  assert.equal(Core.formatThaiDateFull('2026-11-26'), 'พฤหัสบดีที่ 26 พฤศจิกายน 2569');
});

test('getWeekMonday and getWeekDays return Mon-Fri for any day in the week', () => {
  assert.equal(Core.getWeekMonday('2026-11-26'), '2026-11-23');
  assert.equal(Core.getWeekMonday('2026-11-29'), '2026-11-23');
  const days = Core.getWeekDays('2026-11-26');
  assert.equal(days.length, 5);
  assert.equal(days[0].date, '2026-11-23');
  assert.equal(days[0].dayName, 'จันทร์');
  assert.equal(days[4].date, '2026-11-27');
  assert.equal(days[4].dayName, 'ศุกร์');
});

test('calculateCourseSummary computes percentages for present, activity, leave, absent, truant, and mid-term students', () => {
  const state = Core.createEmptyState({
    settings: {
      minAttendancePct: 80,
      countActivityAsPresent: true,
      countLeaveAsPresent: false
    }
  });

  state.courses.push({ id: 'c1', code: 'ว22101', name: 'วิทยาศาสตร์', classroom: 'ม.2/1', room: '302' });
  state.students.push(
    { id: 's1', courseId: 'c1', no: 1, studentCode: '10001', fullName: 'เด็กชาย ก' },
    { id: 's2', courseId: 'c1', no: 2, studentCode: '10002', fullName: 'เด็กหญิง ข' },
    { id: 's3', courseId: 'c1', no: 3, studentCode: '10003', fullName: 'เด็กชาย ค' }
  );

  // 4 sessions, inserted out of chronological order to test sorting
  Core.upsertSession(state, {
    courseId: 'c1',
    date: '2026-11-12',
    periodNumber: 2,
    topic: 'เรื่องที่ 2',
    records: {
      s1: { status: 'activity', note: 'แข่งทักษะ' },
      s2: { status: 'absent', note: '' },
      s3: { status: 'present', note: '' }
    }
  });
  Core.upsertSession(state, {
    courseId: 'c1',
    date: '2026-11-10',
    periodNumber: 1,
    topic: 'เรื่องที่ 1',
    records: {
      s1: { status: 'truant', note: 'โดดเรียน' },
      s2: { status: 'present', note: '' }
      // s3 transferred in later: no record in session 1
    }
  });
  Core.upsertSession(state, {
    courseId: 'c1',
    date: '2026-11-17',
    periodNumber: 1,
    topic: 'เรื่องที่ 3',
    records: {
      s1: { status: 'present', note: '' },
      s2: { status: 'leave', note: 'ลาป่วย' },
      s3: { status: 'activity', note: 'กิจกรรมโรงเรียน' }
    }
  });
  Core.upsertSession(state, {
    courseId: 'c1',
    date: '2026-11-19',
    periodNumber: 2,
    topic: 'เรื่องที่ 4',
    records: {
      s1: { status: 'present', note: '' },
      s2: { status: 'truant', note: 'ไม่เข้าห้อง' },
      s3: { status: 'present', note: '' }
    }
  });

  const summary = Core.calculateCourseSummary(state, 'c1');
  assert.equal(summary.sessions.length, 4);
  assert.equal(summary.sessions[0].date, '2026-11-10');
  assert.equal(summary.sessions[3].date, '2026-11-19');

  // s1: 2 present + 1 activity (counted) + 1 truant (not counted) -> 3/4 = 75% (below 80%)
  const row1 = summary.rows[0];
  assert.equal(row1.present, 2);
  assert.equal(row1.activity, 1);
  assert.equal(row1.truant, 1);
  assert.equal(row1.percentage, 75);
  assert.equal(row1.passed, false);
  assert.equal(row1.cells[0].symbol, 'ด');
  assert.equal(row1.cells[1].symbol, 'ก');

  // s2: 1 present + 1 leave (not counted) + 1 absent + 1 truant -> 1/4 = 25% (below 80%)
  const row2 = summary.rows[1];
  assert.equal(row2.absent, 1);
  assert.equal(row2.truant, 1);
  assert.equal(row2.percentage, 25);
  assert.equal(row2.passed, false);

  // s3: missing session 1 -> recorded 3 sessions (2 present + 1 activity) -> 100%
  const row3 = summary.rows[2];
  assert.equal(row3.recordedSessions, 3);
  assert.equal(row3.activity, 1);
  assert.equal(row3.cells[0].symbol, '-');
  assert.equal(row3.percentage, 100);
  assert.equal(row3.passed, true);

  assert.equal(summary.stats.belowThresholdCount, 2);
});

test('upsertSession overwrites existing session for same courseId, date, periodNumber', () => {
  const state = Core.createEmptyState();
  Core.upsertSession(state, {
    courseId: 'c1',
    date: '2026-11-26',
    periodNumber: 3,
    topic: 'เดิม',
    records: { s1: { status: 'present', note: '' } }
  });
  Core.upsertSession(state, {
    courseId: 'c1',
    date: '2026-11-26',
    periodNumber: 3,
    topic: 'แก้ไขแล้ว',
    records: { s1: { status: 'absent', note: 'ไม่มา' } }
  });
  assert.equal(state.sessions.length, 1);
  assert.equal(state.sessions[0].topic, 'แก้ไขแล้ว');
  assert.equal(state.sessions[0].records.s1.status, 'absent');
});

test('parseStudentLines handles Excel tab-separated, 2-column, and plain name lists', () => {
  const raw = [
    '1\t65001\tเด็กชาย\tสมชาย\tใจดี',
    '2\t65002\tเด็กหญิง สมหญิง รักเรียน',
    '65003\tเด็กชาย อนันต์ มั่นคง',
    'เด็กหญิง ปวีณา สุขใจ'
  ].join('\n');

  const parsed = Core.parseStudentLines(raw, 0);
  assert.equal(parsed.length, 4);
  assert.deepEqual(parsed[0], { no: 1, studentCode: '65001', fullName: 'เด็กชาย สมชาย ใจดี' });
  assert.deepEqual(parsed[1], { no: 2, studentCode: '65002', fullName: 'เด็กหญิง สมหญิง รักเรียน' });
  assert.deepEqual(parsed[2], { no: 3, studentCode: '65003', fullName: 'เด็กชาย อนันต์ มั่นคง' });
  assert.deepEqual(parsed[3], { no: 4, studentCode: '', fullName: 'เด็กหญิง ปวีณา สุขใจ' });
});

test('getSlotAccessState enforces same-day clicking, red unchecked status, and retroactive past rules', () => {
  const state = Core.createEmptyState();
  state.courses.push({ id: 'c1', code: 'ว22101', name: 'วิทยาศาสตร์', classroom: 'ม.2/1', room: '302' });
  // Mon P1 and Thu P3
  Core.upsertTimetableSlot(state, { dayOfWeek: 1, periodNumber: 1, courseId: 'c1' });
  Core.upsertTimetableSlot(state, { dayOfWeek: 4, periodNumber: 3, courseId: 'c1' });
  Core.upsertTimetableSlot(state, { dayOfWeek: 5, periodNumber: 4, courseId: 'c1' });

  const today = '2026-11-26'; // Thursday

  // Today unchecked -> red & clickable
  const todayUnchecked = Core.getSlotAccessState(state, '2026-11-26', 3, today);
  assert.equal(todayUnchecked.statusColor, 'red');
  assert.equal(todayUnchecked.canClickOnTimetable, true);
  assert.equal(todayUnchecked.requiresRetroactive, false);

  // Past unchecked (Mon 2026-11-23) -> red & NOT clickable on timetable (retroactive only)
  const pastUnchecked = Core.getSlotAccessState(state, '2026-11-23', 1, today);
  assert.equal(pastUnchecked.statusColor, 'red');
  assert.equal(pastUnchecked.canClickOnTimetable, false);
  assert.equal(pastUnchecked.requiresRetroactive, true);

  // Future (Fri 2026-11-27) -> future & NOT clickable
  const futureSlot = Core.getSlotAccessState(state, '2026-11-27', 4, today);
  assert.equal(futureSlot.statusColor, 'future');
  assert.equal(futureSlot.canClickOnTimetable, false);
  assert.equal(futureSlot.isFuture, true);

  // Save today -> turns green & still clickable today
  Core.upsertSession(state, { courseId: 'c1', date: '2026-11-26', periodNumber: 3, records: {} });
  const todayChecked = Core.getSlotAccessState(state, '2026-11-26', 3, today);
  assert.equal(todayChecked.statusColor, 'green');
  assert.equal(todayChecked.canClickOnTimetable, true);
});

test('getMissingPastSlots lists unchecked past weekday slots strictly before today', () => {
  const state = Core.createEmptyState();
  state.courses.push({ id: 'c1', code: 'ว22101', name: 'วิทยาศาสตร์', classroom: 'ม.2/1', room: '302' });
  Core.upsertTimetableSlot(state, { dayOfWeek: 1, periodNumber: 1, courseId: 'c1' }); // Mon

  const today = '2026-11-26'; // Thu
  const missing = Core.getMissingPastSlots(state, today, 10);
  assert.ok(missing.some((m) => m.date === '2026-11-23' && m.periodNumber === 1));
  assert.ok(!missing.some((m) => m.date >= today));

  // Save Mon 2026-11-23 with retroactive flag -> disappears from missing list
  Core.upsertSession(state, {
    courseId: 'c1',
    date: '2026-11-23',
    periodNumber: 1,
    isRetroactive: true,
    retroReason: 'ลืมเช็คชื่อ',
    records: {}
  });
  const after = Core.getMissingPastSlots(state, today, 10);
  assert.ok(!after.some((m) => m.date === '2026-11-23' && m.periodNumber === 1));
  assert.equal(state.sessions[0].isRetroactive, true);
  assert.equal(state.sessions[0].retroReason, 'ลืมเช็คชื่อ');
});

test('DEFAULT_PERIODS uses 08:40-12:00 morning and 13:00-15:30 afternoon with lunch after period 4', () => {
  assert.equal(Core.DEFAULT_PERIODS.length, 7);
  assert.deepEqual(Core.DEFAULT_PERIODS[0], { number: 1, start: '08:40', end: '09:30' });
  assert.deepEqual(Core.DEFAULT_PERIODS[3], { number: 4, start: '11:10', end: '12:00' });
  assert.deepEqual(Core.DEFAULT_PERIODS[4], { number: 5, start: '13:00', end: '13:50' });
  assert.deepEqual(Core.DEFAULT_PERIODS[6], { number: 7, start: '14:40', end: '15:30' });
  assert.equal(Core.DEFAULT_SETTINGS.lunchAfterPeriod, 4);
});

test('attendanceStartDate suppresses red status and missing past slots before chosen start date', () => {
  const state = Core.createEmptyState({
    settings: { attendanceStartDate: '2026-11-25' } // Wednesday
  });
  state.courses.push({ id: 'c1', code: 'ว22101', name: 'วิทยาศาสตร์', classroom: 'ม.2/1', room: '302' });
  Core.upsertTimetableSlot(state, { dayOfWeek: 1, periodNumber: 1, courseId: 'c1' }); // Mon
  Core.upsertTimetableSlot(state, { dayOfWeek: 3, periodNumber: 2, courseId: 'c1' }); // Wed
  Core.upsertTimetableSlot(state, { dayOfWeek: 4, periodNumber: 3, courseId: 'c1' }); // Thu

  const today = '2026-11-26'; // Thursday

  // Mon Nov 23 (< start date Nov 25) -> NOT red, locked before_start
  const beforeStart = Core.getSlotAccessState(state, '2026-11-23', 1, today);
  assert.equal(beforeStart.statusColor, 'before_start');
  assert.equal(beforeStart.isBeforeStart, true);
  assert.equal(beforeStart.canClickOnTimetable, false);
  assert.equal(beforeStart.requiresRetroactive, false);

  // Wed Nov 25 (== start date, past) -> red & requiresRetroactive
  const onStartPast = Core.getSlotAccessState(state, '2026-11-25', 2, today);
  assert.equal(onStartPast.statusColor, 'red');
  assert.equal(onStartPast.requiresRetroactive, true);

  // Thu Nov 26 (today >= start date) -> red & clickable
  const todaySlot = Core.getSlotAccessState(state, '2026-11-26', 3, today);
  assert.equal(todaySlot.statusColor, 'red');
  assert.equal(todaySlot.canClickOnTimetable, true);

  // Missing past slots should include Wed Nov 25 ONLY, NOT Mon Nov 23
  const missing = Core.getMissingPastSlots(state, today, 21);
  assert.equal(missing.length, 1);
  assert.equal(missing[0].date, '2026-11-25');

  // Future start date (Mon Nov 30) -> even today is locked before_start and 0 missing past slots
  state.settings.attendanceStartDate = '2026-11-30';
  const todayBeforeFutureStart = Core.getSlotAccessState(state, '2026-11-26', 3, today);
  assert.equal(todayBeforeFutureStart.statusColor, 'before_start');
  assert.equal(todayBeforeFutureStart.canClickOnTimetable, false);
  assert.equal(Core.getMissingPastSlots(state, today, 21).length, 0);
});

test('groupSchoolRosterByClassroom sorts classrooms naturally and buildMissingStudentsForCourse avoids duplicates', () => {
  const roster = [
    { classroom: 'ม.2/1', no: 2, studentCode: '7651', fullName: 'นักเรียน ข' },
    { classroom: 'ม.1/2', no: 1, studentCode: '7743', fullName: 'นักเรียน ค' },
    { classroom: 'ม.1/1', no: 1, studentCode: '7718', fullName: 'นักเรียน ก' },
    { classroom: 'ม.2/1', no: 1, studentCode: '7650', fullName: 'นักเรียน ง' }
  ];

  const grouped = Core.groupSchoolRosterByClassroom(roster);
  assert.deepEqual(grouped.map((g) => g.classroom), ['ม.1/1', 'ม.1/2', 'ม.2/1']);
  assert.deepEqual(grouped[2].students.map((s) => s.no), [1, 2]);

  const m21 = Core.getStudentsForClassroom(roster, 'ม.2/1');
  const existing = [{ id: 's1', courseId: 'c1', no: 1, studentCode: '7650', fullName: 'นักเรียน ง' }];
  const missing = Core.buildMissingStudentsForCourse(existing, m21, 'c1');
  assert.equal(missing.length, 1);
  assert.equal(missing[0].studentCode, '7651');
  assert.equal(missing[0].no, 2);

  // Empty course keeps template numbers 1..N
  const allNew = Core.buildMissingStudentsForCourse([], m21, 'c2');
  assert.equal(allNew.length, 2);
  assert.deepEqual(allNew.map((s) => s.no), [1, 2]);
});

test('moveOrSwapTimetableSlot moves and swaps slots along with checked attendance sessions', () => {
  const state = Core.createEmptyState();
  state.courses.push(
    { id: 'c1', code: 'ว21102', name: 'วิทยาศาสตร์', classroom: 'ม.1/1', room: '121' },
    { id: 'c2', code: 'ว23102', name: 'วิทยาศาสตร์ 6', classroom: 'ม.3/1', room: '121' }
  );
  Core.upsertTimetableSlot(state, { dayOfWeek: 3, periodNumber: 2, courseId: 'c1', note: 'แล็บ' });
  Core.upsertTimetableSlot(state, { dayOfWeek: 3, periodNumber: 4, courseId: 'c2', note: '' });
  Core.upsertSession(state, {
    courseId: 'c1',
    date: '2026-12-02',
    periodNumber: 2,
    records: { s1: { status: 'present', note: '' } }
  });

  // Move checked Wed P2 -> empty Wed P3 with moveSession=true
  const resMove = Core.moveOrSwapTimetableSlot(state, 3, 2, 3, 3, {
    moveSession: true,
    fromDate: '2026-12-02',
    toDate: '2026-12-02',
    todayISO: '2026-12-02'
  });
  assert.equal(resMove.changed, true);
  assert.equal(resMove.swapped, false);
  assert.equal(resMove.movedSessions.length, 1);
  assert.equal(Core.getTimetableSlot(state, 3, 2), null);
  assert.equal(Core.getTimetableSlot(state, 3, 3).courseId, 'c1');
  assert.equal(Core.findSession(state, 'c1', '2026-12-02', 2), null);
  assert.ok(Core.findSession(state, 'c1', '2026-12-02', 3));

  // Swap Wed P3 (c1, checked) <-> Wed P4 (c2, unchecked)
  const resSwap = Core.moveOrSwapTimetableSlot(state, 3, 3, 3, 4, {
    moveSession: true,
    fromDate: '2026-12-02',
    toDate: '2026-12-02',
    todayISO: '2026-12-02'
  });
  assert.equal(resSwap.changed, true);
  assert.equal(resSwap.swapped, true);
  assert.equal(resSwap.updatedSlots.length, 2);
  assert.equal(Core.getTimetableSlot(state, 3, 3).courseId, 'c2');
  assert.equal(Core.getTimetableSlot(state, 3, 4).courseId, 'c1');
  assert.ok(Core.findSession(state, 'c1', '2026-12-02', 4));

  // Moving into a future date skips moving session but moves timetable slot
  const resFuture = Core.moveOrSwapTimetableSlot(state, 3, 4, 4, 4, {
    moveSession: true,
    fromDate: '2026-12-02',
    toDate: '2026-12-03',
    todayISO: '2026-12-02'
  });
  assert.equal(resFuture.changed, true);
  assert.equal(resFuture.movedSessions.length, 0);
  assert.equal(resFuture.sessionSkippedReason, 'future');
  assert.equal(Core.getTimetableSlot(state, 4, 4).courseId, 'c1');
  assert.ok(Core.findSession(state, 'c1', '2026-12-02', 4));

  // Swapping two periods of the SAME course (one checked, one unchecked) moves the checked session cleanly once
  Core.upsertTimetableSlot(state, { dayOfWeek: 3, periodNumber: 1, courseId: 'c2', note: '' });
  Core.upsertTimetableSlot(state, { dayOfWeek: 3, periodNumber: 2, courseId: 'c2', note: '' });
  Core.upsertSession(state, {
    courseId: 'c2',
    date: '2026-12-02',
    periodNumber: 2,
    records: { s1: { status: 'activity', note: '' } }
  });
  const resSameCourse = Core.moveOrSwapTimetableSlot(state, 3, 2, 3, 1, {
    moveSession: true,
    fromDate: '2026-12-02',
    toDate: '2026-12-02',
    todayISO: '2026-12-02'
  });
  assert.equal(resSameCourse.changed, true);
  assert.equal(resSameCourse.swapped, true);
  assert.equal(resSameCourse.movedSessions.length, 1);
  assert.ok(Core.findSession(state, 'c2', '2026-12-02', 1));
  assert.equal(Core.findSession(state, 'c2', '2026-12-02', 2), null);
});
