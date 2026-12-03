(function (root) {
  'use strict';

  var SUPABASE_URL = 'https://idtdoercdxhvglwtcypf.supabase.co';
  var SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_mJTD8hNY-P55uyR2l4dB3w_SVVTtbvM';
  var ADMIN_EMAIL = 'teeraponghawan104@gmail.com';

  var client = null;

  function getClient() {
    if (client) return client;
    if (!root.supabase || typeof root.supabase.createClient !== 'function') {
      throw new Error('ไม่พบไลบรารี Supabase SDK');
    }
    client = root.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false
      }
    });
    return client;
  }

  function isUuid(str) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(str || ''));
  }

  async function fetchTeacherAccount(userId) {
    var sb = getClient();
    var res = await sb
      .from('teacher_accounts')
      .select('id, email, display_name, role, is_active')
      .eq('id', userId)
      .maybeSingle();
    if (res.error) throw new Error(res.error.message);
    return res.data;
  }

  async function getSession() {
    var sb = getClient();
    var res = await sb.auth.getSession();
    if (res.error || !res.data.session) return null;
    var user = res.data.session.user;
    try {
      var acct = await fetchTeacherAccount(user.id);
      if (!acct || !acct.is_active) {
        await sb.auth.signOut();
        return null;
      }
      return {
        userId: user.id,
        email: acct.email,
        displayName: acct.display_name || '',
        role: acct.role || 'teacher'
      };
    } catch (e) {
      return null;
    }
  }

  async function signIn(emailInput, passwordInput) {
    var sb = getClient();
    var email = String(emailInput || '').trim().toLowerCase();
    var password = String(passwordInput || '');
    if (!email || email.indexOf('@') === -1) {
      return { ok: false, error: 'กรุณากรอกอีเมลครูผู้สอนให้ถูกต้อง' };
    }
    if (!password) {
      return { ok: false, error: 'กรุณากรอกรหัสเข้าใช้งาน' };
    }

    var res = await sb.auth.signInWithPassword({ email: email, password: password });
    if (res.error || !res.data.user) {
      return { ok: false, error: 'อีเมลหรือรหัสเข้าใช้งานไม่ถูกต้อง' };
    }

    var acct = await fetchTeacherAccount(res.data.user.id);
    if (!acct || !acct.is_active) {
      await sb.auth.signOut();
      return { ok: false, error: 'บัญชีนี้ถูกระงับการใช้งาน กรุณาติดต่อผู้ดูแลระบบ' };
    }

    return {
      ok: true,
      userId: res.data.user.id,
      email: acct.email,
      displayName: acct.display_name || '',
      role: acct.role || 'teacher'
    };
  }

  async function signOut() {
    var sb = getClient();
    await sb.auth.signOut();
  }

  async function updatePassword(newPassword) {
    var sb = getClient();
    var pw = String(newPassword || '');
    if (pw.length < 6) {
      throw new Error('รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร');
    }
    var res = await sb.auth.updateUser({ password: pw });
    if (res.error) throw new Error(res.error.message);
  }

  function normalizeIdsForDb(rawState) {
    var Core = root.AttendanceApp.Core;
    var courseIdMap = {};
    var studentIdMap = {};

    var courses = (rawState.courses || []).map(function (c) {
      var nextId = isUuid(c.id) ? c.id : Core.createId();
      courseIdMap[c.id] = nextId;
      return {
        id: nextId,
        code: String(c.code || ''),
        name: String(c.name || ''),
        classroom: String(c.classroom || ''),
        room: String(c.room || '')
      };
    });

    var students = (rawState.students || []).map(function (s) {
      var nextId = isUuid(s.id) ? s.id : Core.createId();
      studentIdMap[s.id] = nextId;
      return {
        id: nextId,
        courseId: courseIdMap[s.courseId] || s.courseId,
        no: Number(s.no) || 1,
        studentCode: String(s.studentCode || ''),
        fullName: String(s.fullName || '')
      };
    });

    var timetable = (rawState.timetable || []).map(function (t) {
      return {
        id: isUuid(t.id) ? t.id : Core.createId(),
        dayOfWeek: Number(t.dayOfWeek),
        periodNumber: Number(t.periodNumber),
        courseId: courseIdMap[t.courseId] || t.courseId,
        note: String(t.note || '')
      };
    });

    var sessions = (rawState.sessions || []).map(function (ses) {
      var nextRecords = {};
      Object.keys(ses.records || {}).forEach(function (oldSid) {
        var newSid = studentIdMap[oldSid] || oldSid;
        nextRecords[newSid] = ses.records[oldSid];
      });
      return {
        id: isUuid(ses.id) ? ses.id : Core.createId(),
        courseId: courseIdMap[ses.courseId] || ses.courseId,
        date: ses.date,
        periodNumber: Number(ses.periodNumber),
        topic: String(ses.topic || ''),
        isRetroactive: Boolean(ses.isRetroactive),
        retroReason: String(ses.retroReason || ''),
        updatedAt: ses.updatedAt || new Date().toISOString(),
        records: nextRecords
      };
    });

    return Core.createEmptyState({
      settings: rawState.settings,
      periods: rawState.periods,
      courses: courses,
      students: students,
      timetable: timetable,
      sessions: sessions
    });
  }

  async function saveSettings(userId, settings, periods) {
    var sb = getClient();
    var res = await sb.from('teacher_settings').upsert(
      {
        teacher_id: userId,
        school_name: String(settings.schoolName || ''),
        teacher_name: String(settings.teacherName || ''),
        semester: String(settings.semester || ''),
        academic_year: String(settings.academicYear || ''),
        min_attendance_pct: Number(settings.minAttendancePct != null ? settings.minAttendancePct : 80),
        count_activity_as_present: settings.countActivityAsPresent !== false,
        count_leave_as_present: Boolean(settings.countLeaveAsPresent),
        lunch_after_period: Number(settings.lunchAfterPeriod) || 4,
        attendance_start_date: settings.attendanceStartDate ? String(settings.attendanceStartDate) : null,
        periods: periods || [],
        is_seeded: true,
        updated_at: new Date().toISOString()
      },
      { onConflict: 'teacher_id' }
    );
    if (res.error) throw new Error(res.error.message);
  }

  async function insertFullStateRows(userId, state) {
    var sb = getClient();
    await saveSettings(userId, state.settings, state.periods);

    if (state.courses.length > 0) {
      var cRes = await sb.from('courses').insert(
        state.courses.map(function (c) {
          return {
            id: c.id,
            teacher_id: userId,
            code: c.code,
            name: c.name,
            classroom: c.classroom,
            room: c.room || ''
          };
        })
      );
      if (cRes.error) throw new Error(cRes.error.message);
    }

    if (state.students.length > 0) {
      var stRes = await sb.from('students').insert(
        state.students.map(function (s) {
          return {
            id: s.id,
            teacher_id: userId,
            course_id: s.courseId,
            student_no: Number(s.no) || 1,
            student_code: s.studentCode || '',
            full_name: s.fullName
          };
        })
      );
      if (stRes.error) throw new Error(stRes.error.message);
    }

    if (state.timetable.length > 0) {
      var ttRes = await sb.from('timetable_slots').insert(
        state.timetable.map(function (t) {
          return {
            id: t.id,
            teacher_id: userId,
            course_id: t.courseId,
            day_of_week: Number(t.dayOfWeek),
            period_number: Number(t.periodNumber),
            note: t.note || ''
          };
        })
      );
      if (ttRes.error) throw new Error(ttRes.error.message);
    }

    if (state.sessions.length > 0) {
      var sesRes = await sb.from('attendance_sessions').insert(
        state.sessions.map(function (ses) {
          return {
            id: ses.id,
            teacher_id: userId,
            course_id: ses.courseId,
            session_date: ses.date,
            period_number: Number(ses.periodNumber),
            topic: ses.topic || '',
            is_retroactive: Boolean(ses.isRetroactive),
            retro_reason: ses.retroReason || '',
            updated_at: ses.updatedAt || new Date().toISOString()
          };
        })
      );
      if (sesRes.error) throw new Error(sesRes.error.message);

      var allRecs = [];
      state.sessions.forEach(function (ses) {
        Object.keys(ses.records || {}).forEach(function (studentId) {
          var rec = ses.records[studentId];
          if (!rec) return;
          allRecs.push({
            teacher_id: userId,
            session_id: ses.id,
            student_id: studentId,
            status: rec.status || 'present',
            note: rec.note || ''
          });
        });
      });

      for (var i = 0; i < allRecs.length; i += 500) {
        var chunk = allRecs.slice(i, i + 500);
        var recRes = await sb.from('attendance_records').insert(chunk);
        if (recRes.error) throw new Error(recRes.error.message);
      }
    }
  }

  var workspaceLoadInFlight = {};

  async function selectAllRows(buildQueryFn, pageSize) {
    var limit = pageSize || 1000;
    var all = [];
    for (var page = 0; page < 50; page++) {
      var from = page * limit;
      var to = from + limit - 1;
      var res = await buildQueryFn().range(from, to);
      if (res.error) throw new Error(res.error.message);
      var rows = res.data || [];
      all = all.concat(rows);
      if (rows.length < limit) break;
    }
    return all;
  }

  async function loadSchoolRoster() {
    var sb = getClient();
    try {
      var rows = await selectAllRows(function () {
        return sb
          .from('school_roster_students')
          .select('classroom, student_no, student_code, full_name')
          .eq('is_active', true)
          .order('classroom', { ascending: true })
          .order('student_no', { ascending: true });
      });
      return (rows || []).map(function (r) {
        return {
          classroom: String(r.classroom || '').trim(),
          no: Number(r.student_no) || 1,
          studentCode: String(r.student_code || '').trim(),
          fullName: String(r.full_name || '').trim()
        };
      });
    } catch (err) {
      console.warn('Unable to load school_roster_students:', err);
      return [];
    }
  }

  async function loadWorkspace(userId) {
    if (workspaceLoadInFlight[userId]) {
      return workspaceLoadInFlight[userId];
    }

    workspaceLoadInFlight[userId] = (async function () {
      var sb = getClient();
      var Core = root.AttendanceApp.Core;
      var Seed = root.AttendanceApp.Seed;

      var results = await Promise.all([
        sb.from('teacher_settings').select('*').eq('teacher_id', userId).maybeSingle(),
        selectAllRows(function () { return sb.from('courses').select('*').eq('teacher_id', userId).order('created_at', { ascending: true }); }),
        selectAllRows(function () { return sb.from('students').select('*').eq('teacher_id', userId).order('student_no', { ascending: true }); }),
        selectAllRows(function () { return sb.from('timetable_slots').select('*').eq('teacher_id', userId).order('day_of_week', { ascending: true }); }),
        selectAllRows(function () { return sb.from('attendance_sessions').select('*').eq('teacher_id', userId).order('session_date', { ascending: true }); }),
        selectAllRows(function () { return sb.from('attendance_records').select('*').eq('teacher_id', userId).order('id', { ascending: true }); })
      ]);

      if (results[0].error) throw new Error(results[0].error.message);

      var settingsRow = results[0].data;
      if (!settingsRow) {
        var seeded = Seed.createSeedState();
        await insertFullStateRows(userId, seeded);
        return seeded;
      }

      var recordsBySession = {};
      (results[5] || []).forEach(function (r) {
        if (!recordsBySession[r.session_id]) recordsBySession[r.session_id] = {};
        recordsBySession[r.session_id][r.student_id] = {
          status: r.status,
          note: r.note || ''
        };
      });

      return Core.createEmptyState({
        settings: {
          schoolName: settingsRow.school_name,
          teacherName: settingsRow.teacher_name,
          semester: settingsRow.semester,
          academicYear: settingsRow.academic_year,
          minAttendancePct: Number(settingsRow.min_attendance_pct),
          countActivityAsPresent: settingsRow.count_activity_as_present !== false,
          countLeaveAsPresent: Boolean(settingsRow.count_leave_as_present),
          lunchAfterPeriod: Number(settingsRow.lunch_after_period) || 4,
          attendanceStartDate: settingsRow.attendance_start_date ? String(settingsRow.attendance_start_date) : ''
        },
        periods: Array.isArray(settingsRow.periods) && settingsRow.periods.length > 0
          ? settingsRow.periods
          : Core.DEFAULT_PERIODS,
        courses: (results[1] || []).map(function (c) {
          return {
            id: c.id,
            code: c.code,
            name: c.name,
            classroom: c.classroom,
            room: c.room || ''
          };
        }),
        students: (results[2] || []).map(function (s) {
          return {
            id: s.id,
            courseId: s.course_id,
            no: Number(s.student_no),
            studentCode: s.student_code || '',
            fullName: s.full_name
          };
        }),
        timetable: (results[3] || []).map(function (t) {
          return {
            id: t.id,
            dayOfWeek: Number(t.day_of_week),
            periodNumber: Number(t.period_number),
            courseId: t.course_id,
            note: t.note || ''
          };
        }),
        sessions: (results[4] || []).map(function (ses) {
          return {
            id: ses.id,
            courseId: ses.course_id,
            date: ses.session_date,
            periodNumber: Number(ses.period_number),
            topic: ses.topic || '',
            isRetroactive: Boolean(ses.is_retroactive),
            retroReason: ses.retro_reason || '',
            updatedAt: ses.updated_at,
            records: recordsBySession[ses.id] || {}
          };
        })
      });
    })();

    try {
      return await workspaceLoadInFlight[userId];
    } finally {
      delete workspaceLoadInFlight[userId];
    }
  }

  async function upsertCourse(userId, course) {
    var sb = getClient();
    var res = await sb.from('courses').upsert(
      {
        id: course.id,
        teacher_id: userId,
        code: course.code,
        name: course.name,
        classroom: course.classroom,
        room: course.room || ''
      },
      { onConflict: 'id' }
    );
    if (res.error) throw new Error(res.error.message);
  }

  async function deleteCourse(courseId) {
    var sb = getClient();
    var res = await sb.from('courses').delete().eq('id', courseId);
    if (res.error) throw new Error(res.error.message);
  }

  async function upsertStudent(userId, student) {
    var sb = getClient();
    var res = await sb.from('students').upsert(
      {
        id: student.id,
        teacher_id: userId,
        course_id: student.courseId,
        student_no: Number(student.no) || 1,
        student_code: student.studentCode || '',
        full_name: student.fullName
      },
      { onConflict: 'id' }
    );
    if (res.error) throw new Error(res.error.message);
  }

  async function insertStudentsBulk(userId, students) {
    if (!students || students.length === 0) return;
    var sb = getClient();
    var res = await sb.from('students').insert(
      students.map(function (s) {
        return {
          id: s.id,
          teacher_id: userId,
          course_id: s.courseId,
          student_no: Number(s.no) || 1,
          student_code: s.studentCode || '',
          full_name: s.fullName
        };
      })
    );
    if (res.error) throw new Error(res.error.message);
  }

  async function deleteStudent(studentId) {
    var sb = getClient();
    var res = await sb.from('students').delete().eq('id', studentId);
    if (res.error) throw new Error(res.error.message);
  }

  async function upsertTimetableSlot(userId, slot) {
    var sb = getClient();
    var res = await sb.from('timetable_slots').upsert(
      {
        id: slot.id,
        teacher_id: userId,
        course_id: slot.courseId,
        day_of_week: Number(slot.dayOfWeek),
        period_number: Number(slot.periodNumber),
        note: slot.note || ''
      },
      { onConflict: 'teacher_id,day_of_week,period_number' }
    );
    if (res.error) throw new Error(res.error.message);
  }

  async function deleteTimetableSlot(userId, dayOfWeek, periodNumber) {
    var sb = getClient();
    var res = await sb
      .from('timetable_slots')
      .delete()
      .eq('teacher_id', userId)
      .eq('day_of_week', Number(dayOfWeek))
      .eq('period_number', Number(periodNumber));
    if (res.error) throw new Error(res.error.message);
  }

  async function updateTimetableSlotsBatch(userId, slots) {
    if (!slots || slots.length === 0) return;
    var sb = getClient();
    for (var i = 0; i < slots.length; i++) {
      var s = slots[i];
      var res = await sb
        .from('timetable_slots')
        .update({
          course_id: s.courseId,
          day_of_week: Number(s.dayOfWeek),
          period_number: Number(s.periodNumber),
          note: s.note || ''
        })
        .eq('id', s.id)
        .eq('teacher_id', userId);
      if (res.error) throw new Error(res.error.message);
    }
  }

  async function moveAttendanceSessionsBatch(userId, sessions) {
    if (!sessions || sessions.length === 0) return;
    var sb = getClient();
    // If swapping 2 sessions of the same course, park the first on a temporary period (12..1) to avoid unique collision
    if (sessions.length === 2 && sessions[0].courseId === sessions[1].courseId) {
      var used = {};
      used[Number(sessions[0].periodNumber)] = true;
      used[Number(sessions[1].periodNumber)] = true;
      var tempPeriod = 12;
      while (used[tempPeriod] && tempPeriod > 1) tempPeriod -= 1;
      var parkRes = await sb
        .from('attendance_sessions')
        .update({ period_number: tempPeriod, updated_at: sessions[0].updatedAt || new Date().toISOString() })
        .eq('id', sessions[0].id)
        .eq('teacher_id', userId);
      if (parkRes.error) throw new Error(parkRes.error.message);

      var secondRes = await sb
        .from('attendance_sessions')
        .update({
          session_date: sessions[1].date,
          period_number: Number(sessions[1].periodNumber),
          updated_at: sessions[1].updatedAt || new Date().toISOString()
        })
        .eq('id', sessions[1].id)
        .eq('teacher_id', userId);
      if (secondRes.error) throw new Error(secondRes.error.message);

      var firstRes = await sb
        .from('attendance_sessions')
        .update({
          session_date: sessions[0].date,
          period_number: Number(sessions[0].periodNumber),
          updated_at: sessions[0].updatedAt || new Date().toISOString()
        })
        .eq('id', sessions[0].id)
        .eq('teacher_id', userId);
      if (firstRes.error) throw new Error(firstRes.error.message);
      return;
    }

    for (var i = 0; i < sessions.length; i++) {
      var ses = sessions[i];
      var res = await sb
        .from('attendance_sessions')
        .update({
          session_date: ses.date,
          period_number: Number(ses.periodNumber),
          updated_at: ses.updatedAt || new Date().toISOString()
        })
        .eq('id', ses.id)
        .eq('teacher_id', userId);
      if (res.error) throw new Error(res.error.message);
    }
  }

  async function upsertSessionWithRecords(userId, session) {
    var sb = getClient();
    var sesRes = await sb
      .from('attendance_sessions')
      .upsert(
        {
          id: session.id,
          teacher_id: userId,
          course_id: session.courseId,
          session_date: session.date,
          period_number: Number(session.periodNumber),
          topic: session.topic || '',
          is_retroactive: Boolean(session.isRetroactive),
          retro_reason: session.retroReason || '',
          updated_at: new Date().toISOString()
        },
        { onConflict: 'teacher_id,course_id,session_date,period_number' }
      )
      .select('id')
      .single();

    if (sesRes.error) throw new Error(sesRes.error.message);
    var savedSessionId = sesRes.data.id;
    session.id = savedSessionId;

    var recRows = Object.keys(session.records || {}).map(function (studentId) {
      var rec = session.records[studentId];
      return {
        teacher_id: userId,
        session_id: savedSessionId,
        student_id: studentId,
        status: rec.status || 'present',
        note: rec.note || '',
        updated_at: new Date().toISOString()
      };
    });

    if (recRows.length > 0) {
      var recRes = await sb
        .from('attendance_records')
        .upsert(recRows, { onConflict: 'session_id,student_id' });
      if (recRes.error) throw new Error(recRes.error.message);
    }
  }

  async function deleteSession(userId, courseId, date, periodNumber) {
    var sb = getClient();
    var res = await sb
      .from('attendance_sessions')
      .delete()
      .eq('teacher_id', userId)
      .eq('course_id', courseId)
      .eq('session_date', date)
      .eq('period_number', Number(periodNumber));
    if (res.error) throw new Error(res.error.message);
  }

  async function replaceWorkspaceData(userId, rawState) {
    var sb = getClient();
    var cleanState = normalizeIdsForDb(rawState);
    var delRes = await sb.from('courses').delete().eq('teacher_id', userId);
    if (delRes.error) throw new Error(delRes.error.message);
    await insertFullStateRows(userId, cleanState);
    return cleanState;
  }

  async function listTeacherAccounts() {
    var sb = getClient();
    var res = await sb
      .from('teacher_accounts')
      .select('id, email, display_name, role, is_active, created_at')
      .order('created_at', { ascending: false });
    if (res.error) throw new Error(res.error.message);
    return res.data || [];
  }

  async function issueTeacherAccessCode(email, displayName) {
    var sb = getClient();
    var res = await sb.functions.invoke('manage-teachers', {
      body: { action: 'issue', email: email, displayName: displayName || '' }
    });
    if (res.error) throw new Error(res.error.message || 'ไม่สามารถออกรหัสได้');
    if (!res.data || !res.data.ok) throw new Error((res.data && res.data.error) || 'ไม่สามารถออกรหัสได้');
    return res.data;
  }

  async function setTeacherActive(teacherId, isActive) {
    var sb = getClient();
    var res = await sb.functions.invoke('manage-teachers', {
      body: { action: 'toggle_active', teacherId: teacherId, isActive: isActive }
    });
    if (res.error) throw new Error(res.error.message || 'ไม่สามารถอัปเดตสถานะได้');
    if (!res.data || !res.data.ok) throw new Error((res.data && res.data.error) || 'ไม่สามารถอัปเดตสถานะได้');
    return res.data;
  }

  root.AttendanceApp = root.AttendanceApp || {};
  root.AttendanceApp.DB = {
    ADMIN_EMAIL: ADMIN_EMAIL,
    getSession: getSession,
    signIn: signIn,
    signOut: signOut,
    updatePassword: updatePassword,
    loadSchoolRoster: loadSchoolRoster,
    loadWorkspace: loadWorkspace,
    saveSettings: saveSettings,
    upsertCourse: upsertCourse,
    deleteCourse: deleteCourse,
    upsertStudent: upsertStudent,
    insertStudentsBulk: insertStudentsBulk,
    deleteStudent: deleteStudent,
    upsertTimetableSlot: upsertTimetableSlot,
    deleteTimetableSlot: deleteTimetableSlot,
    updateTimetableSlotsBatch: updateTimetableSlotsBatch,
    moveAttendanceSessionsBatch: moveAttendanceSessionsBatch,
    upsertSessionWithRecords: upsertSessionWithRecords,
    deleteSession: deleteSession,
    replaceWorkspaceData: replaceWorkspaceData,
    listTeacherAccounts: listTeacherAccounts,
    issueTeacherAccessCode: issueTeacherAccessCode,
    setTeacherActive: setTeacherActive
  };
})(window);
