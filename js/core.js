(function (root) {
  'use strict';

  var STATUS_ORDER = ['present', 'activity', 'leave', 'absent', 'truant'];

  var STATUS_META = {
    present: { key: 'present', label: 'มา', short: 'ม' },
    activity: { key: 'activity', label: 'กิจกรรม', short: 'ก' },
    leave: { key: 'leave', label: 'ลา', short: 'ล' },
    absent: { key: 'absent', label: 'ขาด', short: 'ข' },
    truant: { key: 'truant', label: 'โดดเรียน', short: 'ด' }
  };

  function normalizeStatus(rawStatus) {
    if (STATUS_META[rawStatus]) return rawStatus;
    if (rawStatus === 'late') return 'present';
    return null;
  }

  var THAI_DAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
  var THAI_DAYS_SHORT = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
  var THAI_MONTHS_SHORT = [
    'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
    'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'
  ];
  var THAI_MONTHS_FULL = [
    'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
    'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
  ];

  var DEFAULT_PERIODS = [
    { number: 1, start: '08:40', end: '09:30' },
    { number: 2, start: '09:30', end: '10:20' },
    { number: 3, start: '10:20', end: '11:10' },
    { number: 4, start: '11:10', end: '12:00' },
    { number: 5, start: '13:00', end: '13:50' },
    { number: 6, start: '13:50', end: '14:40' },
    { number: 7, start: '14:40', end: '15:30' }
  ];

  var DEFAULT_SETTINGS = {
    schoolName: 'โรงเรียนมัธยมสาธิต',
    teacherName: 'ครูผู้สอน',
    semester: '2',
    academicYear: '2569',
    minAttendancePct: 80,
    countActivityAsPresent: true,
    countLeaveAsPresent: false,
    lunchAfterPeriod: 4,
    attendanceStartDate: ''
  };

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function parseDateLocal(dateStr) {
    if (!dateStr || typeof dateStr !== 'string') return null;
    var parts = dateStr.split('-');
    if (parts.length !== 3) return null;
    var y = parseInt(parts[0], 10);
    var m = parseInt(parts[1], 10);
    var d = parseInt(parts[2], 10);
    if (isNaN(y) || isNaN(m) || isNaN(d)) return null;
    var dt = new Date(y, m - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) {
      return null;
    }
    return dt;
  }

  function formatDateISO(dateObj) {
    return (
      dateObj.getFullYear() +
      '-' +
      pad2(dateObj.getMonth() + 1) +
      '-' +
      pad2(dateObj.getDate())
    );
  }

  function getTodayISO() {
    return formatDateISO(new Date());
  }

  function addDaysISO(dateStr, delta) {
    var dt = parseDateLocal(dateStr);
    if (!dt) return dateStr;
    dt.setDate(dt.getDate() + delta);
    return formatDateISO(dt);
  }

  function getDayOfWeek(dateStr) {
    var dt = parseDateLocal(dateStr);
    if (!dt) return 1;
    var jsDay = dt.getDay();
    return jsDay === 0 ? 7 : jsDay;
  }

  function getWeekMonday(dateStr) {
    var dt = parseDateLocal(dateStr) || new Date();
    var iso = formatDateISO(dt);
    var dow = getDayOfWeek(iso);
    var diff = dow === 7 ? -6 : 1 - dow;
    return addDaysISO(iso, diff);
  }

  function formatThaiDateShort(dateStr) {
    var dt = parseDateLocal(dateStr);
    if (!dt) return dateStr || '';
    var d = dt.getDate();
    var m = THAI_MONTHS_SHORT[dt.getMonth()];
    var beShort = String((dt.getFullYear() + 543) % 100).padStart(2, '0');
    return d + ' ' + m + ' ' + beShort;
  }

  function formatThaiDateNumeric(dateStr) {
    var dt = parseDateLocal(dateStr);
    if (!dt) return dateStr || '';
    var d = pad2(dt.getDate());
    var m = pad2(dt.getMonth() + 1);
    var beShort = String((dt.getFullYear() + 543) % 100).padStart(2, '0');
    return d + '/' + m + '/' + beShort;
  }

  function formatThaiDateFull(dateStr) {
    var dt = parseDateLocal(dateStr);
    if (!dt) return dateStr || '';
    var dayName = THAI_DAYS[dt.getDay()];
    var d = dt.getDate();
    var m = THAI_MONTHS_FULL[dt.getMonth()];
    var be = dt.getFullYear() + 543;
    return dayName + 'ที่ ' + d + ' ' + m + ' ' + be;
  }

  function getWeekDays(mondayDateStr) {
    var mon = getWeekMonday(mondayDateStr);
    var days = [];
    for (var i = 0; i < 5; i++) {
      var date = addDaysISO(mon, i);
      var dt = parseDateLocal(date);
      days.push({
        dayOfWeek: i + 1,
        date: date,
        dayName: THAI_DAYS[dt.getDay()],
        dayShort: THAI_DAYS_SHORT[dt.getDay()],
        dateShort: formatThaiDateShort(date)
      });
    }
    return days;
  }

  function createId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = (Math.random() * 16) | 0;
      var v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function clonePeriods(periods) {
    return (periods || DEFAULT_PERIODS).map(function (p) {
      return { number: Number(p.number), start: String(p.start || ''), end: String(p.end || '') };
    });
  }

  function createEmptyState(overrides) {
    var base = {
      schemaVersion: 1,
      settings: Object.assign({}, DEFAULT_SETTINGS),
      periods: clonePeriods(DEFAULT_PERIODS),
      courses: [],
      students: [],
      timetable: [],
      sessions: []
    };
    if (overrides && typeof overrides === 'object') {
      if (overrides.settings) {
        base.settings = Object.assign({}, base.settings, overrides.settings);
      }
      if (Array.isArray(overrides.periods)) base.periods = clonePeriods(overrides.periods);
      if (Array.isArray(overrides.courses)) base.courses = overrides.courses;
      if (Array.isArray(overrides.students)) base.students = overrides.students;
      if (Array.isArray(overrides.timetable)) base.timetable = overrides.timetable;
      if (Array.isArray(overrides.sessions)) base.sessions = overrides.sessions;
    }
    return base;
  }

  function getCourseById(state, courseId) {
    return (state.courses || []).find(function (c) { return c.id === courseId; }) || null;
  }

  function getCourseStudents(state, courseId) {
    return (state.students || [])
      .filter(function (s) { return s.courseId === courseId; })
      .slice()
      .sort(function (a, b) {
        var noDiff = (Number(a.no) || 0) - (Number(b.no) || 0);
        if (noDiff !== 0) return noDiff;
        return String(a.fullName || '').localeCompare(String(b.fullName || ''), 'th');
      });
  }

  function getTimetableSlot(state, dayOfWeek, periodNumber) {
    return (state.timetable || []).find(function (t) {
      return Number(t.dayOfWeek) === Number(dayOfWeek) && Number(t.periodNumber) === Number(periodNumber);
    }) || null;
  }

  function upsertTimetableSlot(state, slotData) {
    var dayOfWeek = Number(slotData.dayOfWeek);
    var periodNumber = Number(slotData.periodNumber);
    var existingIdx = (state.timetable || []).findIndex(function (t) {
      return Number(t.dayOfWeek) === dayOfWeek && Number(t.periodNumber) === periodNumber;
    });
    var nextSlot = {
      id: existingIdx >= 0 ? state.timetable[existingIdx].id : createId('tt'),
      dayOfWeek: dayOfWeek,
      periodNumber: periodNumber,
      courseId: slotData.courseId,
      note: String(slotData.note || '').trim()
    };
    if (existingIdx >= 0) {
      state.timetable[existingIdx] = nextSlot;
    } else {
      state.timetable.push(nextSlot);
    }
    return nextSlot;
  }

  function removeTimetableSlot(state, dayOfWeek, periodNumber) {
    state.timetable = (state.timetable || []).filter(function (t) {
      return !(Number(t.dayOfWeek) === Number(dayOfWeek) && Number(t.periodNumber) === Number(periodNumber));
    });
  }

  function moveOrSwapTimetableSlot(state, fromDow, fromPeriod, toDow, toPeriod, options) {
    var fDow = Number(fromDow);
    var fPer = Number(fromPeriod);
    var tDow = Number(toDow);
    var tPer = Number(toPeriod);
    var opts = options || {};

    if (fDow === tDow && fPer === tPer) {
      return { changed: false, swapped: false, updatedSlots: [], movedSessions: [], sessionSkippedReason: '' };
    }

    var sourceSlot = getTimetableSlot(state, fDow, fPer);
    if (!sourceSlot) {
      return { changed: false, swapped: false, updatedSlots: [], movedSessions: [], sessionSkippedReason: '' };
    }

    var targetSlot = getTimetableSlot(state, tDow, tPer);
    var sourceCourseId = sourceSlot.courseId;
    var targetCourseId = targetSlot ? targetSlot.courseId : null;
    var swapped = false;
    var updatedSlots = [];

    if (targetSlot) {
      swapped = true;
      var tmpCourse = sourceSlot.courseId;
      var tmpNote = sourceSlot.note;
      sourceSlot.courseId = targetSlot.courseId;
      sourceSlot.note = targetSlot.note;
      targetSlot.courseId = tmpCourse;
      targetSlot.note = tmpNote;
      updatedSlots = [sourceSlot, targetSlot];
    } else {
      sourceSlot.dayOfWeek = tDow;
      sourceSlot.periodNumber = tPer;
      updatedSlots = [sourceSlot];
    }

    var movedSessions = [];
    var sessionSkippedReason = '';
    if (opts.moveSession && opts.fromDate && opts.toDate) {
      var today = opts.todayISO || getTodayISO();
      // Look up BOTH sessions BEFORE mutating either, so swapping two periods of the same course never re-matches
      var srcSes = findSession(state, sourceCourseId, opts.fromDate, fPer);
      var tgtSes = (swapped && targetCourseId)
        ? findSession(state, targetCourseId, opts.toDate, tPer)
        : null;

      var canMoveSrc = false;
      var canMoveTgt = false;

      if (srcSes) {
        if (opts.toDate > today) {
          sessionSkippedReason = 'future';
        } else {
          var existingAtDest = findSession(state, sourceCourseId, opts.toDate, tPer);
          var destIsSwappedTgt = Boolean(tgtSes && existingAtDest && existingAtDest.id === tgtSes.id && opts.fromDate <= today);
          if (existingAtDest && existingAtDest.id !== srcSes.id && !destIsSwappedTgt) {
            sessionSkippedReason = 'collision';
          } else {
            canMoveSrc = true;
          }
        }
      }

      if (tgtSes && opts.fromDate <= today) {
        var existingAtSrc = findSession(state, targetCourseId, opts.fromDate, fPer);
        var srcIsSwappedSrc = Boolean(srcSes && existingAtSrc && existingAtSrc.id === srcSes.id && canMoveSrc);
        if (!existingAtSrc || existingAtSrc.id === tgtSes.id || srcIsSwappedSrc) {
          canMoveTgt = true;
        }
      }

      var nowIso = new Date().toISOString();
      if (canMoveSrc && srcSes) {
        srcSes.date = opts.toDate;
        srcSes.periodNumber = tPer;
        srcSes.updatedAt = nowIso;
        movedSessions.push(srcSes);
      }
      if (canMoveTgt && tgtSes) {
        tgtSes.date = opts.fromDate;
        tgtSes.periodNumber = fPer;
        tgtSes.updatedAt = nowIso;
        movedSessions.push(tgtSes);
      }
    }

    return {
      changed: true,
      swapped: swapped,
      updatedSlots: updatedSlots,
      movedSessions: movedSessions,
      sessionSkippedReason: sessionSkippedReason
    };
  }

  function findSession(state, courseId, date, periodNumber) {
    return (state.sessions || []).find(function (s) {
      return s.courseId === courseId && s.date === date && Number(s.periodNumber) === Number(periodNumber);
    }) || null;
  }

  function upsertSession(state, sessionData) {
    var courseId = sessionData.courseId;
    var date = sessionData.date;
    var periodNumber = Number(sessionData.periodNumber);
    var idx = (state.sessions || []).findIndex(function (s) {
      return s.courseId === courseId && s.date === date && Number(s.periodNumber) === periodNumber;
    });

    var cleanRecords = {};
    var rawRecords = sessionData.records || {};
    Object.keys(rawRecords).forEach(function (studentId) {
      var rec = rawRecords[studentId];
      if (!rec) return;
      var status = normalizeStatus(rec.status) || 'present';
      cleanRecords[studentId] = {
        status: status,
        note: String(rec.note || '').trim()
      };
    });

    var nextSession = {
      id: idx >= 0 ? state.sessions[idx].id : createId('ses'),
      courseId: courseId,
      date: date,
      periodNumber: periodNumber,
      topic: String(sessionData.topic || '').trim(),
      isRetroactive: Boolean(sessionData.isRetroactive),
      retroReason: String(sessionData.retroReason || '').trim(),
      updatedAt: new Date().toISOString(),
      records: cleanRecords
    };

    if (idx >= 0) {
      state.sessions[idx] = nextSession;
    } else {
      state.sessions.push(nextSession);
    }
    return nextSession;
  }

  function deleteSession(state, courseId, date, periodNumber) {
    var before = (state.sessions || []).length;
    state.sessions = (state.sessions || []).filter(function (s) {
      return !(s.courseId === courseId && s.date === date && Number(s.periodNumber) === Number(periodNumber));
    });
    return state.sessions.length !== before;
  }

  function getSuggestedPeriodForDateCourse(state, courseId, date) {
    var dow = getDayOfWeek(date);
    var matches = (state.timetable || [])
      .filter(function (t) {
        return Number(t.dayOfWeek) === dow && t.courseId === courseId;
      })
      .sort(function (a, b) { return Number(a.periodNumber) - Number(b.periodNumber); });
    return matches.length > 0 ? Number(matches[0].periodNumber) : 1;
  }

  function getCourseForDatePeriod(state, date, periodNumber) {
    var dow = getDayOfWeek(date);
    var slot = getTimetableSlot(state, dow, periodNumber);
    return slot ? slot.courseId : null;
  }

  function getAttendanceStartDate(state) {
    var raw = state && state.settings && state.settings.attendanceStartDate
      ? String(state.settings.attendanceStartDate).trim()
      : '';
    return raw && parseDateLocal(raw) ? raw : '';
  }

  function getSlotAccessState(state, dayDate, periodNumber, todayISO) {
    var today = todayISO || getTodayISO();
    var startDate = getAttendanceStartDate(state);
    var dow = getDayOfWeek(dayDate);
    var slot = getTimetableSlot(state, dow, periodNumber);
    var course = slot ? getCourseById(state, slot.courseId) : null;

    if (!course) {
      return {
        hasCourse: false,
        course: null,
        session: null,
        statusColor: 'empty',
        canClickOnTimetable: false,
        requiresRetroactive: false,
        isFuture: false,
        isBeforeStart: false,
        statusLabel: ''
      };
    }

    var session = findSession(state, course.id, dayDate, periodNumber);

    if (startDate && dayDate < startDate) {
      if (session) {
        return {
          hasCourse: true,
          course: course,
          session: session,
          statusColor: 'green',
          canClickOnTimetable: dayDate === today,
          requiresRetroactive: dayDate < today,
          isFuture: false,
          isBeforeStart: true,
          statusLabel: 'เช็คแล้ว'
        };
      }
      return {
        hasCourse: true,
        course: course,
        session: null,
        statusColor: 'before_start',
        canClickOnTimetable: false,
        requiresRetroactive: false,
        isFuture: false,
        isBeforeStart: true,
        statusLabel: dayDate < today ? 'ก่อนวันเริ่มเช็คชื่อ' : ('เริ่มเช็ค ' + formatThaiDateShort(startDate))
      };
    }

    if (dayDate === today) {
      return {
        hasCourse: true,
        course: course,
        session: session,
        statusColor: session ? 'green' : 'red',
        canClickOnTimetable: true,
        requiresRetroactive: false,
        isFuture: false,
        isBeforeStart: false,
        statusLabel: session ? 'เช็คแล้ว' : 'ยังไม่เช็คชื่อ'
      };
    }

    if (dayDate < today) {
      return {
        hasCourse: true,
        course: course,
        session: session,
        statusColor: session ? 'green' : 'red',
        canClickOnTimetable: false,
        requiresRetroactive: true,
        isFuture: false,
        isBeforeStart: false,
        statusLabel: session ? 'เช็คแล้ว' : 'ยังไม่เช็ค · ย้อนหลังเท่านั้น'
      };
    }

    return {
      hasCourse: true,
      course: course,
      session: null,
      statusColor: 'future',
      canClickOnTimetable: false,
      requiresRetroactive: false,
      isFuture: true,
      isBeforeStart: false,
      statusLabel: 'ยังไม่ถึงวันเรียน'
    };
  }

  function getMissingPastSlots(state, todayISO, lookbackDays) {
    var today = todayISO || getTodayISO();
    var startDate = getAttendanceStartDate(state);
    var lookback = Number(lookbackDays) || 21;
    var earliest;

    if (startDate) {
      if (startDate >= today) return [];
      var maxStart = addDaysISO(today, -180);
      earliest = startDate < maxStart ? maxStart : startDate;
    } else {
      earliest = addDaysISO(today, -lookback);
      (state.sessions || []).forEach(function (s) {
        if (s.date && s.date < earliest) earliest = s.date;
      });
    }

    var periodMap = {};
    (state.periods || []).forEach(function (p) {
      periodMap[Number(p.number)] = p.start + '-' + p.end;
    });

    var missing = [];
    var cursor = addDaysISO(today, -1);
    while (cursor >= earliest) {
      var dow = getDayOfWeek(cursor);
      if (dow >= 1 && dow <= 5) {
        var daySlots = (state.timetable || [])
          .filter(function (t) { return Number(t.dayOfWeek) === dow; })
          .slice()
          .sort(function (a, b) { return Number(a.periodNumber) - Number(b.periodNumber); });

        daySlots.forEach(function (slot) {
          var course = getCourseById(state, slot.courseId);
          if (!course) return;
          var ses = findSession(state, course.id, cursor, slot.periodNumber);
          if (!ses) {
            var dt = parseDateLocal(cursor);
            missing.push({
              date: cursor,
              dateShort: formatThaiDateShort(cursor),
              dayName: THAI_DAYS[dt.getDay()],
              periodNumber: Number(slot.periodNumber),
              periodTime: periodMap[Number(slot.periodNumber)] || '',
              courseId: course.id,
              course: course
            });
          }
        });
      }
      cursor = addDaysISO(cursor, -1);
    }

    return missing;
  }

  function calculateSessionTally(records, studentList, settings) {
    var cfg = Object.assign({}, DEFAULT_SETTINGS, settings || {});
    var counts = { present: 0, activity: 0, leave: 0, absent: 0, truant: 0, total: 0, attended: 0 };
    (studentList || []).forEach(function (st) {
      var rec = records && records[st.id];
      var status = (rec && normalizeStatus(rec.status)) || 'present';
      counts[status] += 1;
      counts.total += 1;
    });
    var attended =
      counts.present +
      (cfg.countActivityAsPresent ? counts.activity : 0) +
      (cfg.countLeaveAsPresent ? counts.leave : 0);
    counts.attended = attended;
    counts.attendancePct = counts.total > 0 ? Number(((attended / counts.total) * 100).toFixed(2)) : 0;
    return counts;
  }

  function calculateCourseSummary(state, courseId, filter) {
    var f = filter || {};
    var settings = Object.assign({}, DEFAULT_SETTINGS, (state && state.settings) || {});
    var students = getCourseStudents(state, courseId);

    var sessions = (state.sessions || [])
      .filter(function (s) {
        if (s.courseId !== courseId) return false;
        if (f.startDate && s.date < f.startDate) return false;
        if (f.endDate && s.date > f.endDate) return false;
        return true;
      })
      .slice()
      .sort(function (a, b) {
        if (a.date !== b.date) return a.date < b.date ? -1 : 1;
        return Number(a.periodNumber) - Number(b.periodNumber);
      });

    var sessionSummaries = sessions.map(function (ses) {
      var counts = { present: 0, activity: 0, leave: 0, absent: 0, truant: 0, recorded: 0 };
      students.forEach(function (st) {
        var rec = ses.records && ses.records[st.id];
        var stKey = rec ? normalizeStatus(rec.status) : null;
        if (!stKey) return;
        counts[stKey] += 1;
        counts.recorded += 1;
      });
      var attended =
        counts.present +
        (settings.countActivityAsPresent ? counts.activity : 0) +
        (settings.countLeaveAsPresent ? counts.leave : 0);
      var pct = counts.recorded > 0 ? Number(((attended / counts.recorded) * 100).toFixed(2)) : 0;
      return {
        id: ses.id,
        date: ses.date,
        dateShort: formatThaiDateShort(ses.date),
        dateNumeric: formatThaiDateNumeric(ses.date),
        dayShort: THAI_DAYS_SHORT[(parseDateLocal(ses.date) || new Date()).getDay()],
        periodNumber: Number(ses.periodNumber),
        topic: ses.topic || '',
        present: counts.present,
        activity: counts.activity,
        leave: counts.leave,
        absent: counts.absent,
        truant: counts.truant,
        recorded: counts.recorded,
        attendancePct: pct
      };
    });

    var rows = students.map(function (student) {
      var present = 0;
      var activity = 0;
      var leave = 0;
      var absent = 0;
      var truant = 0;
      var recordedSessions = 0;

      var cells = sessions.map(function (ses) {
        var rec = ses.records && ses.records[student.id];
        var stKey = rec ? normalizeStatus(rec.status) : null;
        if (!stKey) {
          return {
            sessionId: ses.id,
            date: ses.date,
            periodNumber: Number(ses.periodNumber),
            status: null,
            symbol: '-',
            note: ''
          };
        }
        recordedSessions += 1;
        if (stKey === 'present') present += 1;
        else if (stKey === 'activity') activity += 1;
        else if (stKey === 'leave') leave += 1;
        else if (stKey === 'absent') absent += 1;
        else if (stKey === 'truant') truant += 1;

        return {
          sessionId: ses.id,
          date: ses.date,
          periodNumber: Number(ses.periodNumber),
          status: stKey,
          symbol: STATUS_META[stKey].short,
          note: rec.note || ''
        };
      });

      var baseAttended =
        present +
        (settings.countActivityAsPresent ? activity : 0) +
        (settings.countLeaveAsPresent ? leave : 0);
      var attendedUnits = Math.max(0, Math.min(recordedSessions, baseAttended));

      var percentage = recordedSessions > 0
        ? Number(((attendedUnits / recordedSessions) * 100).toFixed(2))
        : null;
      var minPct = Number(settings.minAttendancePct) || 80;
      var passed = percentage === null ? true : percentage >= minPct;

      return {
        student: student,
        cells: cells,
        recordedSessions: recordedSessions,
        present: present,
        activity: activity,
        leave: leave,
        absent: absent,
        truant: truant,
        attendedUnits: attendedUnits,
        percentage: percentage,
        passed: passed
      };
    });

    var rowsWithData = rows.filter(function (r) { return r.percentage !== null; });
    var avgPct = rowsWithData.length > 0
      ? Number((rowsWithData.reduce(function (sum, r) { return sum + r.percentage; }, 0) / rowsWithData.length).toFixed(2))
      : null;
    var belowThresholdCount = rowsWithData.filter(function (r) { return !r.passed; }).length;

    return {
      course: getCourseById(state, courseId),
      settings: settings,
      sessions: sessionSummaries,
      rows: rows,
      stats: {
        totalSessions: sessions.length,
        studentCount: students.length,
        averagePct: avgPct,
        belowThresholdCount: belowThresholdCount
      }
    };
  }

  function parseStudentLines(rawText, existingMaxNo) {
    var lines = String(rawText || '')
      .split(/\r?\n/)
      .map(function (line) { return line.trim(); })
      .filter(Boolean);

    var nextNo = Number(existingMaxNo) || 0;
    var parsed = [];

    lines.forEach(function (line) {
      var cols;
      if (line.indexOf('\t') !== -1) {
        cols = line.split('\t').map(function (c) { return c.trim(); }).filter(Boolean);
      } else if (line.indexOf(',') !== -1) {
        cols = line.split(',').map(function (c) { return c.trim(); }).filter(Boolean);
      } else {
        cols = line.split(/\s{2,}/).map(function (c) { return c.trim(); }).filter(Boolean);
        if (cols.length === 1) {
          var spaceMatch = line.match(/^(\d{1,12})\s+(.+)$/);
          if (spaceMatch) {
            cols = [spaceMatch[1], spaceMatch[2].trim()];
          }
        }
      }

      if (!cols || cols.length === 0) return;

      var no = 0;
      var studentCode = '';
      var fullName = '';

      if (cols.length >= 3) {
        var parsedNo = parseInt(cols[0], 10);
        if (!isNaN(parsedNo) && parsedNo > 0 && parsedNo < 1000) {
          no = parsedNo;
          nextNo = Math.max(nextNo, no);
        } else {
          nextNo += 1;
          no = nextNo;
        }
        studentCode = cols[1];
        fullName = cols.slice(2).join(' ').trim();
      } else if (cols.length === 2) {
        if (/^\d{1,2}$/.test(cols[0])) {
          no = parseInt(cols[0], 10);
          nextNo = Math.max(nextNo, no);
          fullName = cols[1];
        } else if (/^[A-Za-z0-9-]{3,}$/.test(cols[0])) {
          nextNo += 1;
          no = nextNo;
          studentCode = cols[0];
          fullName = cols[1];
        } else {
          nextNo += 1;
          no = nextNo;
          fullName = cols.join(' ');
        }
      } else {
        nextNo += 1;
        no = nextNo;
        fullName = cols[0];
      }

      if (fullName) {
        parsed.push({
          no: no,
          studentCode: studentCode,
          fullName: fullName
        });
      }
    });

    return parsed;
  }

  function compareClassroomNames(a, b) {
    var sa = String(a || '').trim();
    var sb = String(b || '').trim();
    var ma = sa.match(/(\d+)\s*\/\s*(\d+)/);
    var mb = sb.match(/(\d+)\s*\/\s*(\d+)/);
    if (ma && mb) {
      var gradeDiff = parseInt(ma[1], 10) - parseInt(mb[1], 10);
      if (gradeDiff !== 0) return gradeDiff;
      var roomDiff = parseInt(ma[2], 10) - parseInt(mb[2], 10);
      if (roomDiff !== 0) return roomDiff;
    }
    return sa.localeCompare(sb, 'th');
  }

  function groupSchoolRosterByClassroom(rosterList) {
    var map = {};
    (rosterList || []).forEach(function (item) {
      var room = String(item.classroom || '').trim();
      if (!room) return;
      if (!map[room]) map[room] = [];
      map[room].push({
        no: Number(item.no || item.studentNo) || 0,
        studentCode: String(item.studentCode || '').trim(),
        fullName: String(item.fullName || '').trim()
      });
    });

    return Object.keys(map)
      .sort(compareClassroomNames)
      .map(function (room) {
        var list = map[room].slice().sort(function (x, y) {
          return (Number(x.no) || 0) - (Number(y.no) || 0);
        });
        return { classroom: room, students: list };
      });
  }

  function getStudentsForClassroom(rosterList, classroom) {
    var target = String(classroom || '').trim();
    if (!target) return [];
    var groups = groupSchoolRosterByClassroom(rosterList);
    var found = groups.find(function (g) { return g.classroom === target; });
    return found ? found.students : [];
  }

  function buildMissingStudentsForCourse(existingRoster, templateStudents, courseId) {
    var existing = existingRoster || [];
    var existingCodes = {};
    var existingNames = {};
    var maxNo = 0;

    existing.forEach(function (s) {
      var code = String(s.studentCode || '').trim();
      var name = String(s.fullName || '').trim().replace(/\s+/g, ' ');
      if (code) existingCodes[code] = true;
      if (name) existingNames[name] = true;
      if (Number(s.no) > maxNo) maxNo = Number(s.no);
    });

    var isEmpty = existing.length === 0;
    var toAdd = [];
    (templateStudents || []).forEach(function (tpl, idx) {
      var code = String(tpl.studentCode || '').trim();
      var name = String(tpl.fullName || '').trim().replace(/\s+/g, ' ');
      if (!name) return;
      if ((code && existingCodes[code]) || existingNames[name]) return;
      var nextNo = isEmpty ? (Number(tpl.no) || (idx + 1)) : (++maxNo);
      toAdd.push({
        id: createId(),
        courseId: courseId,
        no: nextNo,
        studentCode: code,
        fullName: name
      });
      if (code) existingCodes[code] = true;
      existingNames[name] = true;
    });

    return toAdd;
  }

  var api = {
    STATUS_ORDER: STATUS_ORDER,
    STATUS_META: STATUS_META,
    normalizeStatus: normalizeStatus,
    THAI_DAYS: THAI_DAYS,
    THAI_DAYS_SHORT: THAI_DAYS_SHORT,
    THAI_MONTHS_SHORT: THAI_MONTHS_SHORT,
    THAI_MONTHS_FULL: THAI_MONTHS_FULL,
    DEFAULT_PERIODS: DEFAULT_PERIODS,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    parseDateLocal: parseDateLocal,
    formatDateISO: formatDateISO,
    getTodayISO: getTodayISO,
    addDaysISO: addDaysISO,
    getDayOfWeek: getDayOfWeek,
    getWeekMonday: getWeekMonday,
    getWeekDays: getWeekDays,
    formatThaiDateShort: formatThaiDateShort,
    formatThaiDateNumeric: formatThaiDateNumeric,
    formatThaiDateFull: formatThaiDateFull,
    createId: createId,
    createEmptyState: createEmptyState,
    getCourseById: getCourseById,
    getCourseStudents: getCourseStudents,
    getTimetableSlot: getTimetableSlot,
    upsertTimetableSlot: upsertTimetableSlot,
    removeTimetableSlot: removeTimetableSlot,
    moveOrSwapTimetableSlot: moveOrSwapTimetableSlot,
    findSession: findSession,
    upsertSession: upsertSession,
    deleteSession: deleteSession,
    getSuggestedPeriodForDateCourse: getSuggestedPeriodForDateCourse,
    getCourseForDatePeriod: getCourseForDatePeriod,
    getAttendanceStartDate: getAttendanceStartDate,
    getSlotAccessState: getSlotAccessState,
    getMissingPastSlots: getMissingPastSlots,
    calculateSessionTally: calculateSessionTally,
    calculateCourseSummary: calculateCourseSummary,
    parseStudentLines: parseStudentLines,
    compareClassroomNames: compareClassroomNames,
    groupSchoolRosterByClassroom: groupSchoolRosterByClassroom,
    getStudentsForClassroom: getStudentsForClassroom,
    buildMissingStudentsForCourse: buildMissingStudentsForCourse
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.AttendanceApp = root.AttendanceApp || {};
  root.AttendanceApp.Core = api;
})(typeof window !== 'undefined' ? window : globalThis);
