(function (root) {
  'use strict';

  var Core = root.AttendanceApp.Core;
  var Seed = root.AttendanceApp.Seed;
  var Storage = root.AttendanceApp.Storage;
  var Export = root.AttendanceApp.Export;

  var appState = null;

  var ui = {
    activeTab: 'timetable',
    timetableMonday: Core.getWeekMonday(Core.getTodayISO()),
    timetableEditMode: false,

    rcDate: Core.getTodayISO(),
    rcCourseId: '',
    rcPeriod: 1,
    rcTopic: '',
    rcRecords: {},

    sumCourseId: '',
    sumStartDate: '',
    sumEndDate: '',
    sumSearch: '',
    sumOnlyBelow: false,
    sumView: 'matrix',

    setupCourseId: ''
  };

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  var toastTimer = null;
  function showToast(msg) {
    var el = $('toast');
    el.textContent = msg;
    el.classList.remove('is-hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.add('is-hidden');
    }, 2800);
  }

  function persistState(msg) {
    var ok = Storage.saveState(appState);
    var ind = $('save-indicator');
    if (ok) {
      var now = new Date();
      var hh = String(now.getHours()).padStart(2, '0');
      var mm = String(now.getMinutes()).padStart(2, '0');
      ind.textContent = 'บันทึกล่าสุด ' + hh + ':' + mm + ' น.';
    } else {
      ind.textContent = 'ไม่สามารถบันทึกข้อมูลลงเบราว์เซอร์ได้';
    }
    if (msg) showToast(msg);
  }

  function ensureSelectedCourses() {
    var courses = appState.courses || [];
    var firstId = courses.length > 0 ? courses[0].id : '';
    if (!courses.some(function (c) { return c.id === ui.rcCourseId; })) {
      ui.rcCourseId = firstId;
    }
    if (!courses.some(function (c) { return c.id === ui.sumCourseId; })) {
      ui.sumCourseId = firstId;
    }
    if (!courses.some(function (c) { return c.id === ui.setupCourseId; })) {
      ui.setupCourseId = firstId;
    }
  }

  function switchTab(tabName) {
    ui.activeTab = tabName;
    document.querySelectorAll('.nav-tab').forEach(function (btn) {
      btn.classList.toggle('is-active', btn.dataset.tab === tabName);
    });
    document.querySelectorAll('.tab-panel').forEach(function (panel) {
      panel.classList.toggle('is-active', panel.id === 'tab-' + tabName);
    });
    renderAll();
  }

  function renderHeader() {
    var s = appState.settings;
    $('header-meta').textContent =
      (s.schoolName || 'สถานศึกษา') +
      ' | ภาคเรียนที่ ' + (s.semester || '-') + '/' + (s.academicYear || '-') +
      ' | ครูผู้สอน: ' + (s.teacherName || '-');
  }

  function populateCourseSelect(selectEl, selectedId) {
    var courses = appState.courses || [];
    if (courses.length === 0) {
      selectEl.innerHTML = '<option value="">-- ยังไม่มีรายวิชา --</option>';
      return;
    }
    selectEl.innerHTML = courses.map(function (c) {
      var label = c.code + ' ' + c.name + ' (' + c.classroom + ')';
      var sel = c.id === selectedId ? ' selected' : '';
      return '<option value="' + escapeHtml(c.id) + '"' + sel + '>' + escapeHtml(label) + '</option>';
    }).join('');
  }

  /* ==================== TAB 1: TIMETABLE ==================== */
  function renderTimetable() {
    var days = Core.getWeekDays(ui.timetableMonday);
    var today = Core.getTodayISO();
    var periods = appState.periods || [];
    var lunchAfter = Number(appState.settings.lunchAfterPeriod) || 4;

    $('timetable-week-date').value = ui.timetableMonday;
    $('week-range-label').textContent =
      'สัปดาห์: ' + days[0].dateShort + ' - ' + days[4].dateShort;

    var editBtn = $('btn-toggle-tt-edit');
    editBtn.classList.toggle('is-active', ui.timetableEditMode);
    editBtn.textContent = ui.timetableEditMode ? 'กำลังจัดการตารางสอน' : 'จัดการช่องตารางสอน';
    $('tt-edit-banner').classList.toggle('is-hidden', !ui.timetableEditMode);

    var thead = '<thead><tr><th class="tt-day-col">วัน / วันที่</th>';
    periods.forEach(function (p) {
      thead += '<th>คาบ ' + p.number + '<span class="tt-time">' + escapeHtml(p.start) + '-' + escapeHtml(p.end) + '</span></th>';
      if (Number(p.number) === lunchAfter) {
        thead += '<th class="tt-lunch-col">พัก</th>';
      }
    });
    thead += '</tr></thead>';

    var tbody = '<tbody>';
    days.forEach(function (day) {
      var isToday = day.date === today;
      tbody += '<tr class="' + (isToday ? 'tt-row-today' : '') + '">';
      tbody += '<td class="tt-day-col">' +
        '<span class="tt-day-name">' + escapeHtml(day.dayName) + (isToday ? ' (วันนี้)' : '') + '</span>' +
        '<span class="tt-day-date">' + escapeHtml(day.dateShort) + '</span>' +
        '</td>';

      periods.forEach(function (p) {
        var slot = Core.getTimetableSlot(appState, day.dayOfWeek, p.number);
        var course = slot ? Core.getCourseById(appState, slot.courseId) : null;

        if (course) {
          var ses = Core.findSession(appState, course.id, day.date, p.number);
          var roster = Core.getCourseStudents(appState, course.id);
          var statusHtml = '';
          if (ses) {
            var tally = Core.calculateSessionTally(ses.records, roster, appState.settings);
            var attended = tally.present + (appState.settings.countLateAsPresent ? tally.late : 0);
            statusHtml = '<div class="tt-status-line tt-status-done">เช็คแล้ว: ' + attended + '/' + tally.total + ' (' + tally.attendancePct.toFixed(0) + '%)</div>';
          } else {
            statusHtml = '<div class="tt-status-line tt-status-pending">ยังไม่เช็คชื่อ</div>';
          }

          tbody += '<td><button type="button" class="tt-cell-btn" data-dow="' + day.dayOfWeek + '" data-date="' + day.date + '" data-period="' + p.number + '">' +
            '<div>' +
              '<div class="tt-course-code">' + escapeHtml(course.code) + ' · ' + escapeHtml(course.classroom) + '</div>' +
              '<div class="tt-course-name">' + escapeHtml(course.name) + '</div>' +
              (course.room ? '<div class="tt-course-meta">ห้อง ' + escapeHtml(course.room) + '</div>' : '') +
            '</div>' +
            statusHtml +
            '</button></td>';
        } else if (ui.timetableEditMode) {
          tbody += '<td><button type="button" class="tt-cell-btn is-empty" data-dow="' + day.dayOfWeek + '" data-date="' + day.date + '" data-period="' + p.number + '">+ กำหนดวิชา</button></td>';
        } else {
          tbody += '<td><div class="tt-cell-btn is-empty is-empty-locked">—</div></td>';
        }

        if (Number(p.number) === lunchAfter) {
          if (day.dayOfWeek === 1) {
            tbody += '<td class="tt-lunch-col" rowspan="5">พักกลางวัน</td>';
          }
        }
      });

      tbody += '</tr>';
    });
    tbody += '</tbody>';

    $('timetable-table').innerHTML = thead + tbody;
  }

  function openTimetableSlotModal(dayOfWeek, periodNumber) {
    var courses = appState.courses || [];
    if (courses.length === 0) {
      showToast('กรุณาเพิ่มรายวิชาในแท็บ "รายวิชา นักเรียน และตั้งค่า" ก่อน');
      return;
    }
    var currentSlot = Core.getTimetableSlot(appState, dayOfWeek, periodNumber);
    var dayName = Core.THAI_DAYS[dayOfWeek === 7 ? 0 : dayOfWeek];

    var optionsHtml = '<option value="">-- ว่าง (ลบรายวิชาออกจากคาบนี้) --</option>' +
      courses.map(function (c) {
        var sel = currentSlot && currentSlot.courseId === c.id ? ' selected' : '';
        return '<option value="' + escapeHtml(c.id) + '"' + sel + '>' + escapeHtml(c.code + ' ' + c.name + ' (' + c.classroom + ')') + '</option>';
      }).join('');

    openModal('กำหนดตารางสอน: วัน' + dayName + ' คาบที่ ' + periodNumber,
      '<form id="tt-slot-form" class="form-stack">' +
        '<div class="field">' +
          '<label for="tt-slot-course">รายวิชา / ชั้นเรียน</label>' +
          '<select id="tt-slot-course" class="input">' + optionsHtml + '</select>' +
        '</div>' +
        '<div class="field">' +
          '<label for="tt-slot-note">หมายเหตุเพิ่มเติม (ถ้ามี)</label>' +
          '<input type="text" id="tt-slot-note" class="input" value="' + escapeHtml(currentSlot ? currentSlot.note : '') + '" placeholder="เช่น ปฏิบัติการ, ห้องคอม">' +
        '</div>' +
        '<div class="form-actions">' +
          '<button type="submit" class="btn btn-primary">บันทึกช่องตารางสอน</button>' +
        '</div>' +
      '</form>'
    );

    $('tt-slot-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var courseId = $('tt-slot-course').value;
      var note = $('tt-slot-note').value;
      if (courseId) {
        Core.upsertTimetableSlot(appState, {
          dayOfWeek: dayOfWeek,
          periodNumber: periodNumber,
          courseId: courseId,
          note: note
        });
        persistState('บันทึกตารางสอนเรียบร้อย');
      } else {
        Core.removeTimetableSlot(appState, dayOfWeek, periodNumber);
        persistState('ลบรายวิชาออกจากคาบเรียนแล้ว');
      }
      closeModal();
      renderTimetable();
    });
  }

  /* ==================== TAB 2: ROLL CALL ==================== */
  function loadRollCallDraftFromState() {
    var roster = Core.getCourseStudents(appState, ui.rcCourseId);
    var existing = Core.findSession(appState, ui.rcCourseId, ui.rcDate, ui.rcPeriod);
    var nextRecords = {};
    roster.forEach(function (st) {
      if (existing && existing.records && existing.records[st.id]) {
        nextRecords[st.id] = {
          status: existing.records[st.id].status,
          note: existing.records[st.id].note || ''
        };
      } else {
        nextRecords[st.id] = { status: 'present', note: '' };
      }
    });
    ui.rcRecords = nextRecords;
    ui.rcTopic = existing ? (existing.topic || '') : '';
  }

  function openRollCallFor(courseId, date, periodNumber) {
    ui.rcCourseId = courseId;
    ui.rcDate = date;
    ui.rcPeriod = Number(periodNumber) || 1;
    loadRollCallDraftFromState();
    switchTab('rollcall');
  }

  function renderRollCallTally() {
    var roster = Core.getCourseStudents(appState, ui.rcCourseId);
    var tally = Core.calculateSessionTally(ui.rcRecords, roster, appState.settings);
    $('rc-tally-bar').innerHTML =
      '<span class="tally-item">ทั้งหมด <strong>' + tally.total + '</strong> คน</span>' +
      '<span class="tally-item">มา <strong>' + tally.present + '</strong></span>' +
      '<span class="tally-item">สาย <strong>' + tally.late + '</strong></span>' +
      '<span class="tally-item">ลา <strong>' + tally.leave + '</strong></span>' +
      '<span class="tally-item">ขาด <strong>' + tally.absent + '</strong></span>' +
      '<span class="tally-item">คิดเป็นมาเรียนคาบนี้ <strong>' + tally.attendancePct.toFixed(2) + '%</strong></span>';
  }

  function renderRollCall() {
    ensureSelectedCourses();
    $('rc-date').value = ui.rcDate;
    $('rc-date-thai').textContent = Core.formatThaiDateFull(ui.rcDate);

    populateCourseSelect($('rc-course'), ui.rcCourseId);

    var periods = appState.periods || [];
    $('rc-period').innerHTML = periods.map(function (p) {
      var sel = Number(p.number) === Number(ui.rcPeriod) ? ' selected' : '';
      return '<option value="' + p.number + '"' + sel + '>คาบ ' + p.number + ' (' + escapeHtml(p.start) + '-' + escapeHtml(p.end) + ')</option>';
    }).join('');

    $('rc-topic').value = ui.rcTopic;

    var existing = Core.findSession(appState, ui.rcCourseId, ui.rcDate, ui.rcPeriod);
    var badge = $('rc-session-badge');
    if (existing) {
      badge.textContent = 'บันทึกแล้ว (แก้ไขย้อนหลังได้)';
      badge.classList.add('is-saved');
      $('btn-delete-session').classList.remove('is-hidden');
    } else {
      badge.textContent = 'ยังไม่เคยเช็คชื่อคาบนี้';
      badge.classList.remove('is-saved');
      $('btn-delete-session').classList.add('is-hidden');
    }

    renderRollCallTally();

    var roster = Core.getCourseStudents(appState, ui.rcCourseId);
    if (!ui.rcCourseId || roster.length === 0) {
      $('rollcall-table').innerHTML = '<tbody><tr><td class="tc" style="padding:24px;">ยังไม่มีรายชื่อนักเรียนในวิชานี้ กรุณาเพิ่มรายชื่อในแท็บ "รายวิชา นักเรียน และตั้งค่า"</td></tr></tbody>';
      return;
    }

    var summary = Core.calculateCourseSummary(appState, ui.rcCourseId);
    var pctByStudent = {};
    summary.rows.forEach(function (r) { pctByStudent[r.student.id] = r; });

    var html = '<thead><tr>' +
      '<th style="width:56px;" class="tc">เลขที่</th>' +
      '<th style="width:100px;" class="tc">รหัสประจำตัว</th>' +
      '<th>ชื่อ-นามสกุล</th>' +
      '<th style="width:120px;" class="tr">เวลาเรียนสะสม</th>' +
      '<th style="width:240px;" class="tc">สถานะการมาเรียน</th>' +
      '<th style="width:200px;">หมายเหตุ</th>' +
      '</tr></thead><tbody>';

    roster.forEach(function (st) {
      var rec = ui.rcRecords[st.id] || { status: 'present', note: '' };
      var sRow = pctByStudent[st.id];
      var pctText = sRow && sRow.percentage !== null ? sRow.percentage.toFixed(1) + '%' : '-';
      var pctClass = sRow && sRow.percentage !== null && !sRow.passed ? 'pct-fail' : 'pct-pass';

      html += '<tr data-student-id="' + escapeHtml(st.id) + '">' +
        '<td class="tc num">' + st.no + '</td>' +
        '<td class="tc num">' + escapeHtml(st.studentCode || '-') + '</td>' +
        '<td>' + escapeHtml(st.fullName) + '</td>' +
        '<td class="tr num ' + pctClass + '">' + pctText + '</td>' +
        '<td class="tc">' +
          '<div class="status-seg">' +
            ['present', 'late', 'leave', 'absent'].map(function (key) {
              var active = rec.status === key ? ' is-active' : '';
              return '<button type="button" class="status-btn' + active + '" data-student-id="' + escapeHtml(st.id) + '" data-status="' + key + '">' + Core.STATUS_META[key].label + '</button>';
            }).join('') +
          '</div>' +
        '</td>' +
        '<td><input type="text" class="input input-sm rc-note-input" data-student-id="' + escapeHtml(st.id) + '" value="' + escapeHtml(rec.note || '') + '" placeholder="บันทึกเพิ่มเติม"></td>' +
        '</tr>';
    });

    html += '</tbody>';
    $('rollcall-table').innerHTML = html;
  }

  /* ==================== TAB 3: SUMMARY & HISTORY ==================== */
  function getSummaryFilter() {
    return {
      startDate: ui.sumStartDate || '',
      endDate: ui.sumEndDate || ''
    };
  }

  function renderSummary() {
    ensureSelectedCourses();
    populateCourseSelect($('sum-course'), ui.sumCourseId);
    $('sum-start').value = ui.sumStartDate;
    $('sum-end').value = ui.sumEndDate;
    $('sum-search').value = ui.sumSearch;
    $('sum-only-below').checked = ui.sumOnlyBelow;

    document.querySelectorAll('.seg-btn[data-view]').forEach(function (btn) {
      btn.classList.toggle('is-active', btn.dataset.view === ui.sumView);
    });

    if (!ui.sumCourseId) {
      $('sum-stats-strip').innerHTML = '';
      $('summary-table').innerHTML = '<tbody><tr><td class="tc" style="padding:24px;">ยังไม่มีรายวิชาในระบบ</td></tr></tbody>';
      return;
    }

    var filter = getSummaryFilter();
    var summary = Core.calculateCourseSummary(appState, ui.sumCourseId, filter);
    var avgText = summary.stats.averagePct !== null ? summary.stats.averagePct.toFixed(2) + '%' : '-';
    var minPct = summary.settings.minAttendancePct;

    $('sum-stats-strip').innerHTML =
      '<span class="stat-item">คาบที่เช็คแล้ว <strong>' + summary.stats.totalSessions + '</strong> คาบ</span>' +
      '<span class="stat-item">จำนวนนักเรียน <strong>' + summary.stats.studentCount + '</strong> คน</span>' +
      '<span class="stat-item">เวลาเรียนเฉลี่ย <strong>' + avgText + '</strong></span>' +
      '<span class="stat-item ' + (summary.stats.belowThresholdCount > 0 ? 'stat-warn' : '') + '">ต่ำกว่าเกณฑ์ (ร้อยละ ' + minPct + ') <strong>' + summary.stats.belowThresholdCount + '</strong> คน</span>';

    var course = summary.course || {};
    $('print-header').innerHTML =
      '<strong>' + escapeHtml(summary.settings.schoolName) + '</strong> | ' +
      'รายวิชา ' + escapeHtml(course.code + ' ' + course.name) + ' (' + escapeHtml(course.classroom) + ') | ' +
      'ครูผู้สอน: ' + escapeHtml(summary.settings.teacherName);

    var searchLower = ui.sumSearch.trim().toLowerCase();
    var filteredRows = summary.rows.filter(function (row) {
      if (ui.sumOnlyBelow && (row.percentage === null || row.passed)) return false;
      if (searchLower) {
        var hay = (row.student.fullName + ' ' + (row.student.studentCode || '')).toLowerCase();
        if (hay.indexOf(searchLower) === -1) return false;
      }
      return true;
    });

    if (ui.sumView === 'log') {
      renderSummaryLogTable(summary);
      return;
    }

    var includeMatrix = ui.sumView === 'matrix';
    var thead = '<thead><tr>' +
      '<th class="tc sticky-col-1">เลขที่</th>' +
      '<th class="tc sticky-col-2">รหัส</th>' +
      '<th class="tl sticky-col-3">ชื่อ-นามสกุล</th>';

    if (includeMatrix) {
      summary.sessions.forEach(function (ses) {
        thead += '<th class="tc">' +
          '<button type="button" class="ses-header-btn" data-date="' + ses.date + '" data-period="' + ses.periodNumber + '" title="คลิกเพื่อแก้ไขการเช็คชื่อคาบนี้">' +
            escapeHtml(ses.dateNumeric) + '<br>ค.' + ses.periodNumber +
          '</button></th>';
      });
    }

    thead +=
      '<th class="tc">รวมคาบ</th>' +
      '<th class="tc">มา</th>' +
      '<th class="tc">สาย</th>' +
      '<th class="tc">ลา</th>' +
      '<th class="tc">ขาด</th>' +
      '<th class="tr">ร้อยละ (%)</th>' +
      '<th class="tc">ผลการประเมิน</th>' +
      '</tr></thead>';

    var tbody = '<tbody>';
    if (filteredRows.length === 0) {
      var colCount = 10 + (includeMatrix ? summary.sessions.length : 0);
      tbody += '<tr><td colspan="' + colCount + '" class="tc" style="padding:22px;">ไม่พบข้อมูลที่ตรงตามเงื่อนไข</td></tr>';
    } else {
      filteredRows.forEach(function (row) {
        var pctText = row.percentage !== null ? row.percentage.toFixed(2) + '%' : '-';
        var pctCls = row.percentage === null ? '' : (row.passed ? 'pct-pass' : 'pct-fail');
        var statusText = row.percentage === null ? 'ยังไม่มีข้อมูล' : (row.passed ? 'ผ่านเกณฑ์' : 'ต่ำกว่าเกณฑ์');

        tbody += '<tr>' +
          '<td class="tc num sticky-col-1">' + row.student.no + '</td>' +
          '<td class="tc num sticky-col-2">' + escapeHtml(row.student.studentCode || '-') + '</td>' +
          '<td class="tl sticky-col-3">' + escapeHtml(row.student.fullName) + '</td>';

        if (includeMatrix) {
          row.cells.forEach(function (cell) {
            var symCls = cell.status ? 'sym-cell sym-' + cell.status : 'sym-cell';
            var titleAttr = cell.note ? ' title="' + escapeHtml(cell.note) + '"' : '';
            tbody += '<td class="tc ' + symCls + '"' + titleAttr + '>' + escapeHtml(cell.symbol) + '</td>';
          });
        }

        tbody +=
          '<td class="tc num">' + row.recordedSessions + '</td>' +
          '<td class="tc num">' + row.present + '</td>' +
          '<td class="tc num">' + row.late + '</td>' +
          '<td class="tc num">' + row.leave + '</td>' +
          '<td class="tc num">' + row.absent + '</td>' +
          '<td class="tr num ' + pctCls + '">' + pctText + '</td>' +
          '<td class="tc ' + pctCls + '">' + statusText + '</td>' +
          '</tr>';
      });
    }
    tbody += '</tbody>';
    $('summary-table').innerHTML = thead + tbody;
  }

  function renderSummaryLogTable(summary) {
    var periodMap = {};
    (appState.periods || []).forEach(function (p) {
      periodMap[Number(p.number)] = p.start + '-' + p.end;
    });

    var thead = '<thead><tr>' +
      '<th class="tc">ครั้งที่</th>' +
      '<th>วันที่</th>' +
      '<th class="tc">คาบที่</th>' +
      '<th class="tc">เวลา</th>' +
      '<th class="tc">มา</th>' +
      '<th class="tc">สาย</th>' +
      '<th class="tc">ลา</th>' +
      '<th class="tc">ขาด</th>' +
      '<th class="tr">ร้อยละเข้าเรียน</th>' +
      '<th>หัวข้อที่สอน / บันทึก</th>' +
      '<th class="tc">จัดการ</th>' +
      '</tr></thead>';

    var tbody = '<tbody>';
    if (summary.sessions.length === 0) {
      tbody += '<tr><td colspan="11" class="tc" style="padding:22px;">ยังไม่มีบันทึกการเช็คชื่อในรายวิชานี้</td></tr>';
    } else {
      summary.sessions.forEach(function (ses, idx) {
        tbody += '<tr>' +
          '<td class="tc num">' + (idx + 1) + '</td>' +
          '<td>' + escapeHtml(ses.dayShort + ' ' + ses.dateShort) + '</td>' +
          '<td class="tc num">' + ses.periodNumber + '</td>' +
          '<td class="tc num">' + escapeHtml(periodMap[ses.periodNumber] || '-') + '</td>' +
          '<td class="tc num">' + ses.present + '</td>' +
          '<td class="tc num">' + ses.late + '</td>' +
          '<td class="tc num">' + ses.leave + '</td>' +
          '<td class="tc num">' + ses.absent + '</td>' +
          '<td class="tr num">' + ses.attendancePct.toFixed(2) + '%</td>' +
          '<td>' + escapeHtml(ses.topic || '-') + '</td>' +
          '<td class="tc"><button type="button" class="btn btn-sm btn-secondary ses-header-btn" data-date="' + ses.date + '" data-period="' + ses.periodNumber + '">เปิด/แก้ไข</button></td>' +
          '</tr>';
      });
    }
    tbody += '</tbody>';
    $('summary-table').innerHTML = thead + tbody;
  }

  /* ==================== TAB 4: SETUP ==================== */
  function renderSetup() {
    ensureSelectedCourses();

    var courses = appState.courses || [];
    var cHtml = '<thead><tr><th>รหัสวิชา</th><th>ชื่อรายวิชา</th><th>ชั้นเรียน</th><th>ห้อง</th><th class="tc">นักเรียน</th><th class="tc">จัดการ</th></tr></thead><tbody>';
    if (courses.length === 0) {
      cHtml += '<tr><td colspan="6" class="tc" style="padding:18px;">ยังไม่มีรายวิชา กด "+ เพิ่มรายวิชา" เพื่อเริ่มต้น</td></tr>';
    } else {
      courses.forEach(function (c) {
        var count = Core.getCourseStudents(appState, c.id).length;
        cHtml += '<tr>' +
          '<td>' + escapeHtml(c.code) + '</td>' +
          '<td>' + escapeHtml(c.name) + '</td>' +
          '<td>' + escapeHtml(c.classroom) + '</td>' +
          '<td>' + escapeHtml(c.room || '-') + '</td>' +
          '<td class="tc num">' + count + '</td>' +
          '<td class="tc">' +
            '<button type="button" class="btn btn-sm btn-secondary btn-edit-course" data-id="' + escapeHtml(c.id) + '">แก้ไข</button> ' +
            '<button type="button" class="btn btn-sm btn-danger-outline btn-del-course" data-id="' + escapeHtml(c.id) + '">ลบ</button>' +
          '</td>' +
          '</tr>';
      });
    }
    cHtml += '</tbody>';
    $('courses-table').innerHTML = cHtml;

    populateCourseSelect($('setup-student-course'), ui.setupCourseId);
    var students = Core.getCourseStudents(appState, ui.setupCourseId);
    var sHtml = '<thead><tr><th class="tc">เลขที่</th><th class="tc">รหัสประจำตัว</th><th>ชื่อ-นามสกุล</th><th class="tc">จัดการ</th></tr></thead><tbody>';
    if (!ui.setupCourseId || students.length === 0) {
      sHtml += '<tr><td colspan="4" class="tc" style="padding:18px;">ยังไม่มีรายชื่อนักเรียนในวิชานี้</td></tr>';
    } else {
      students.forEach(function (st) {
        sHtml += '<tr>' +
          '<td class="tc num">' + st.no + '</td>' +
          '<td class="tc num">' + escapeHtml(st.studentCode || '-') + '</td>' +
          '<td>' + escapeHtml(st.fullName) + '</td>' +
          '<td class="tc">' +
            '<button type="button" class="btn btn-sm btn-secondary btn-edit-student" data-id="' + escapeHtml(st.id) + '">แก้ไข</button> ' +
            '<button type="button" class="btn btn-sm btn-danger-outline btn-del-student" data-id="' + escapeHtml(st.id) + '">ลบ</button>' +
          '</td>' +
          '</tr>';
      });
    }
    sHtml += '</tbody>';
    $('students-table').innerHTML = sHtml;

    var cfg = appState.settings;
    $('set-school').value = cfg.schoolName || '';
    $('set-teacher').value = cfg.teacherName || '';
    $('set-semester').value = cfg.semester || '';
    $('set-year').value = cfg.academicYear || '';
    $('set-min-pct').value = cfg.minAttendancePct != null ? cfg.minAttendancePct : 80;
    $('set-late-penalty').value = cfg.latePenaltyEvery != null ? cfg.latePenaltyEvery : 0;
    $('set-late-present').checked = !!cfg.countLateAsPresent;
    $('set-leave-present').checked = !!cfg.countLeaveAsPresent;

    var pHtml = '<thead><tr><th class="tc">คาบที่</th><th>เวลาเริ่ม</th><th>เวลาสิ้นสุด</th></tr></thead><tbody>';
    (appState.periods || []).forEach(function (p) {
      pHtml += '<tr>' +
        '<td class="tc num">คาบ ' + p.number + '</td>' +
        '<td><input type="text" class="input input-sm period-start-input" data-period="' + p.number + '" value="' + escapeHtml(p.start) + '"></td>' +
        '<td><input type="text" class="input input-sm period-end-input" data-period="' + p.number + '" value="' + escapeHtml(p.end) + '"></td>' +
        '</tr>';
    });
    pHtml += '</tbody>';
    $('periods-table').innerHTML = pHtml;
  }

  /* ==================== MODALS ==================== */
  function openModal(title, bodyHtml) {
    $('modal-title').textContent = title;
    $('modal-body').innerHTML = bodyHtml;
    $('modal-backdrop').classList.remove('is-hidden');
  }

  function closeModal() {
    $('modal-backdrop').classList.add('is-hidden');
    $('modal-body').innerHTML = '';
  }

  function openCourseModal(course) {
    var isEdit = !!course;
    openModal(isEdit ? 'แก้ไขรายวิชา' : 'เพิ่มรายวิชาใหม่',
      '<form id="course-form" class="form-stack">' +
        '<div class="form-row-2">' +
          '<div class="field"><label>รหัสวิชา</label><input id="cf-code" class="input" required value="' + escapeHtml(isEdit ? course.code : '') + '" placeholder="เช่น ว22101"></div>' +
          '<div class="field"><label>ชั้นเรียน / ห้อง</label><input id="cf-class" class="input" required value="' + escapeHtml(isEdit ? course.classroom : '') + '" placeholder="เช่น ม.2/1"></div>' +
        '</div>' +
        '<div class="field"><label>ชื่อรายวิชา</label><input id="cf-name" class="input" required value="' + escapeHtml(isEdit ? course.name : '') + '" placeholder="เช่น วิทยาศาสตร์พื้นฐาน"></div>' +
        '<div class="field"><label>ห้องเรียน / อาคาร (ไม่บังคับ)</label><input id="cf-room" class="input" value="' + escapeHtml(isEdit ? course.room : '') + '" placeholder="เช่น 302"></div>' +
        '<div class="form-actions"><button type="submit" class="btn btn-primary">' + (isEdit ? 'บันทึกการแก้ไข' : 'เพิ่มรายวิชา') + '</button></div>' +
      '</form>'
    );

    $('course-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var code = $('cf-code').value.trim();
      var classroom = $('cf-class').value.trim();
      var name = $('cf-name').value.trim();
      var room = $('cf-room').value.trim();
      if (isEdit) {
        course.code = code;
        course.classroom = classroom;
        course.name = name;
        course.room = room;
        persistState('แก้ไขรายวิชาแล้ว');
      } else {
        var newCourse = { id: Core.createId('c'), code: code, name: name, classroom: classroom, room: room };
        appState.courses.push(newCourse);
        ui.setupCourseId = newCourse.id;
        ui.rcCourseId = newCourse.id;
        ui.sumCourseId = newCourse.id;
        persistState('เพิ่มรายวิชาใหม่แล้ว');
      }
      closeModal();
      renderAll();
    });
  }

  function openStudentModal(student) {
    if (!ui.setupCourseId) {
      showToast('กรุณาสร้างรายวิชาก่อน');
      return;
    }
    var isEdit = !!student;
    var roster = Core.getCourseStudents(appState, ui.setupCourseId);
    var nextNo = roster.length > 0 ? Math.max.apply(null, roster.map(function (s) { return Number(s.no) || 0; })) + 1 : 1;

    openModal(isEdit ? 'แก้ไขข้อมูลนักเรียน' : 'เพิ่มนักเรียนใหม่',
      '<form id="student-form" class="form-stack">' +
        '<div class="form-row-2">' +
          '<div class="field"><label>เลขที่</label><input type="number" id="sf-no" class="input" min="1" required value="' + (isEdit ? student.no : nextNo) + '"></div>' +
          '<div class="field"><label>รหัสประจำตัว</label><input id="sf-code" class="input" value="' + escapeHtml(isEdit ? student.studentCode : '') + '" placeholder="เช่น 68001"></div>' +
        '</div>' +
        '<div class="field"><label>ชื่อ-นามสกุล</label><input id="sf-name" class="input" required value="' + escapeHtml(isEdit ? student.fullName : '') + '" placeholder="เช่น เด็กชาย กิตติภพ วงศ์สุวรรณ"></div>' +
        '<div class="form-actions"><button type="submit" class="btn btn-primary">บันทึก</button></div>' +
      '</form>'
    );

    $('student-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var no = parseInt($('sf-no').value, 10) || nextNo;
      var studentCode = $('sf-code').value.trim();
      var fullName = $('sf-name').value.trim();
      if (isEdit) {
        student.no = no;
        student.studentCode = studentCode;
        student.fullName = fullName;
        persistState('แก้ไขข้อมูลนักเรียนแล้ว');
      } else {
        appState.students.push({
          id: Core.createId('st'),
          courseId: ui.setupCourseId,
          no: no,
          studentCode: studentCode,
          fullName: fullName
        });
        persistState('เพิ่มนักเรียนแล้ว');
      }
      closeModal();
      renderSetup();
    });
  }

  function openBulkStudentsModal() {
    if (!ui.setupCourseId) {
      showToast('กรุณาสร้างรายวิชาก่อน');
      return;
    }
    var course = Core.getCourseById(appState, ui.setupCourseId);
    openModal('วางรายชื่อนักเรียนจาก Excel (' + (course ? course.classroom : '') + ')',
      '<form id="bulk-students-form" class="form-stack">' +
        '<p class="helper-note" style="margin-top:0;">คัดลอกจาก Excel หรือพิมพ์ทีละบรรทัด รองรับรูปแบบ:<br>• <code>เลขที่ [Tab] รหัส [Tab] ชื่อ-นามสกุล</code><br>• <code>รหัส [Tab] ชื่อ-นามสกุล</code> หรือ <code>ชื่อ-นามสกุล</code> อย่างเดียว</p>' +
        '<div class="field">' +
          '<textarea id="bulk-textarea" class="input" placeholder="1\t68001\tเด็กชาย สมชาย ใจดี\n2\t68002\tเด็กหญิง สมหญิง รักเรียน"></textarea>' +
        '</div>' +
        '<div class="form-actions"><button type="submit" class="btn btn-primary">นำเข้ารายชื่อ</button></div>' +
      '</form>'
    );

    $('bulk-students-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var roster = Core.getCourseStudents(appState, ui.setupCourseId);
      var maxNo = roster.length > 0 ? Math.max.apply(null, roster.map(function (s) { return Number(s.no) || 0; })) : 0;
      var parsed = Core.parseStudentLines($('bulk-textarea').value, maxNo);
      if (parsed.length === 0) {
        showToast('ไม่พบรายชื่อที่นำเข้าได้');
        return;
      }
      parsed.forEach(function (item) {
        appState.students.push({
          id: Core.createId('st'),
          courseId: ui.setupCourseId,
          no: item.no,
          studentCode: item.studentCode,
          fullName: item.fullName
        });
      });
      persistState('นำเข้านักเรียน ' + parsed.length + ' คนเรียบร้อย');
      closeModal();
      renderSetup();
    });
  }

  function renderAll() {
    ensureSelectedCourses();
    renderHeader();
    if (ui.activeTab === 'timetable') renderTimetable();
    else if (ui.activeTab === 'rollcall') renderRollCall();
    else if (ui.activeTab === 'summary') renderSummary();
    else if (ui.activeTab === 'setup') renderSetup();
  }

  /* ==================== EVENTS ==================== */
  function bindEvents() {
    document.querySelectorAll('.nav-tab').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (btn.dataset.tab === 'rollcall') {
          loadRollCallDraftFromState();
        }
        switchTab(btn.dataset.tab);
      });
    });

    $('header-meta').addEventListener('click', function () {
      switchTab('setup');
    });

    // Tab 1: Timetable
    $('btn-prev-week').addEventListener('click', function () {
      ui.timetableMonday = Core.addDaysISO(ui.timetableMonday, -7);
      renderTimetable();
    });
    $('btn-next-week').addEventListener('click', function () {
      ui.timetableMonday = Core.addDaysISO(ui.timetableMonday, 7);
      renderTimetable();
    });
    $('btn-this-week').addEventListener('click', function () {
      ui.timetableMonday = Core.getWeekMonday(Core.getTodayISO());
      renderTimetable();
    });
    $('timetable-week-date').addEventListener('change', function (e) {
      if (e.target.value) {
        ui.timetableMonday = Core.getWeekMonday(e.target.value);
        renderTimetable();
      }
    });
    $('btn-toggle-tt-edit').addEventListener('click', function () {
      ui.timetableEditMode = !ui.timetableEditMode;
      renderTimetable();
    });
    $('btn-done-tt-edit').addEventListener('click', function () {
      ui.timetableEditMode = false;
      renderTimetable();
    });

    $('timetable-table').addEventListener('click', function (e) {
      var btn = e.target.closest('.tt-cell-btn');
      if (!btn || btn.classList.contains('is-empty-locked')) return;
      var dow = Number(btn.dataset.dow);
      var date = btn.dataset.date;
      var period = Number(btn.dataset.period);
      if (ui.timetableEditMode) {
        openTimetableSlotModal(dow, period);
      } else {
        var slot = Core.getTimetableSlot(appState, dow, period);
        if (slot) {
          openRollCallFor(slot.courseId, date, period);
        }
      }
    });

    // Tab 2: Roll Call
    $('rc-date').addEventListener('change', function (e) {
      if (!e.target.value) return;
      ui.rcDate = e.target.value;
      ui.rcPeriod = Core.getSuggestedPeriodForDateCourse(appState, ui.rcCourseId, ui.rcDate);
      loadRollCallDraftFromState();
      renderRollCall();
    });
    $('rc-course').addEventListener('change', function (e) {
      ui.rcCourseId = e.target.value;
      ui.rcPeriod = Core.getSuggestedPeriodForDateCourse(appState, ui.rcCourseId, ui.rcDate);
      loadRollCallDraftFromState();
      renderRollCall();
    });
    $('rc-period').addEventListener('change', function (e) {
      ui.rcPeriod = Number(e.target.value) || 1;
      loadRollCallDraftFromState();
      renderRollCall();
    });
    $('rc-topic').addEventListener('input', function (e) {
      ui.rcTopic = e.target.value;
    });

    $('btn-mark-all-present').addEventListener('click', function () {
      Object.keys(ui.rcRecords).forEach(function (stId) {
        ui.rcRecords[stId].status = 'present';
      });
      renderRollCall();
    });
    $('btn-reset-rollcall').addEventListener('click', function () {
      loadRollCallDraftFromState();
      renderRollCall();
    });
    $('btn-save-rollcall').addEventListener('click', function () {
      if (!ui.rcCourseId) {
        showToast('กรุณาเลือกรายวิชาก่อนบันทึก');
        return;
      }
      Core.upsertSession(appState, {
        courseId: ui.rcCourseId,
        date: ui.rcDate,
        periodNumber: ui.rcPeriod,
        topic: ui.rcTopic,
        records: ui.rcRecords
      });
      persistState('บันทึกการเช็คชื่อคาบที่ ' + ui.rcPeriod + ' เรียบร้อย');
      renderRollCall();
    });
    $('btn-delete-session').addEventListener('click', function () {
      if (!confirm('ต้องการลบข้อมูลการเช็คชื่อของคาบนี้ใช่หรือไม่?')) return;
      Core.deleteSession(appState, ui.rcCourseId, ui.rcDate, ui.rcPeriod);
      persistState('ลบข้อมูลการเช็คชื่อคาบนี้แล้ว');
      loadRollCallDraftFromState();
      renderRollCall();
    });

    $('rollcall-table').addEventListener('click', function (e) {
      var btn = e.target.closest('.status-btn');
      if (!btn) return;
      var stId = btn.dataset.studentId;
      var status = btn.dataset.status;
      if (!ui.rcRecords[stId]) ui.rcRecords[stId] = { status: 'present', note: '' };
      ui.rcRecords[stId].status = status;

      var row = btn.closest('tr');
      row.querySelectorAll('.status-btn').forEach(function (b) {
        b.classList.toggle('is-active', b.dataset.status === status);
      });
      renderRollCallTally();
    });
    $('rollcall-table').addEventListener('input', function (e) {
      if (!e.target.classList.contains('rc-note-input')) return;
      var stId = e.target.dataset.studentId;
      if (!ui.rcRecords[stId]) ui.rcRecords[stId] = { status: 'present', note: '' };
      ui.rcRecords[stId].note = e.target.value;
    });

    // Tab 3: Summary
    $('sum-course').addEventListener('change', function (e) {
      ui.sumCourseId = e.target.value;
      renderSummary();
    });
    $('sum-start').addEventListener('change', function (e) {
      ui.sumStartDate = e.target.value;
      renderSummary();
    });
    $('sum-end').addEventListener('change', function (e) {
      ui.sumEndDate = e.target.value;
      renderSummary();
    });
    $('sum-search').addEventListener('input', function (e) {
      ui.sumSearch = e.target.value;
      renderSummary();
    });
    $('sum-only-below').addEventListener('change', function (e) {
      ui.sumOnlyBelow = e.target.checked;
      renderSummary();
    });
    $('btn-clear-sum-dates').addEventListener('click', function () {
      ui.sumStartDate = '';
      ui.sumEndDate = '';
      renderSummary();
    });
    document.querySelectorAll('.seg-btn[data-view]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        ui.sumView = btn.dataset.view;
        renderSummary();
      });
    });

    $('summary-table').addEventListener('click', function (e) {
      var btn = e.target.closest('.ses-header-btn');
      if (!btn) return;
      openRollCallFor(ui.sumCourseId, btn.dataset.date, Number(btn.dataset.period));
    });

    $('btn-export-xlsx').addEventListener('click', function () {
      try {
        Export.exportCourseExcel(appState, ui.sumCourseId, getSummaryFilter());
        showToast('ส่งออกไฟล์ Excel เรียบร้อย');
      } catch (err) {
        showToast(err.message || 'ส่งออก Excel ไม่สำเร็จ');
      }
    });
    $('btn-export-all-xlsx').addEventListener('click', function () {
      try {
        Export.exportAllCoursesExcel(appState, getSummaryFilter());
        showToast('ส่งออกไฟล์ Excel ทุกวิชาเรียบร้อย');
      } catch (err) {
        showToast(err.message || 'ส่งออก Excel ไม่สำเร็จ');
      }
    });
    $('btn-export-pdf-matrix').addEventListener('click', async function () {
      try {
        showToast('กำลังสร้างไฟล์ PDF ตารางรายคาบ...');
        await Export.exportCoursePDF(appState, ui.sumCourseId, getSummaryFilter(), 'matrix');
        showToast('ส่งออกไฟล์ PDF เรียบร้อย');
      } catch (err) {
        console.error(err);
        showToast(err.message || 'ส่งออก PDF ไม่สำเร็จ');
      }
    });
    $('btn-export-pdf-summary').addEventListener('click', async function () {
      try {
        showToast('กำลังสร้างไฟล์ PDF สรุปร้อยละ...');
        await Export.exportCoursePDF(appState, ui.sumCourseId, getSummaryFilter(), 'summary');
        showToast('ส่งออกไฟล์ PDF เรียบร้อย');
      } catch (err) {
        console.error(err);
        showToast(err.message || 'ส่งออก PDF ไม่สำเร็จ');
      }
    });
    $('btn-print-summary').addEventListener('click', function () {
      window.print();
    });

    // Tab 4: Setup
    $('btn-add-course').addEventListener('click', function () { openCourseModal(null); });
    $('courses-table').addEventListener('click', function (e) {
      var editBtn = e.target.closest('.btn-edit-course');
      if (editBtn) {
        openCourseModal(Core.getCourseById(appState, editBtn.dataset.id));
        return;
      }
      var delBtn = e.target.closest('.btn-del-course');
      if (delBtn) {
        var cid = delBtn.dataset.id;
        var course = Core.getCourseById(appState, cid);
        if (!confirm('ลบรายวิชา "' + (course ? course.name : '') + '" พร้อมนักเรียน ตารางสอน และประวัติเช็คชื่อทั้งหมด?')) return;
        appState.courses = appState.courses.filter(function (c) { return c.id !== cid; });
        appState.students = appState.students.filter(function (s) { return s.courseId !== cid; });
        appState.timetable = appState.timetable.filter(function (t) { return t.courseId !== cid; });
        appState.sessions = appState.sessions.filter(function (s) { return s.courseId !== cid; });
        persistState('ลบรายวิชาเรียบร้อย');
        renderAll();
      }
    });

    $('setup-student-course').addEventListener('change', function (e) {
      ui.setupCourseId = e.target.value;
      renderSetup();
    });
    $('btn-add-student').addEventListener('click', function () { openStudentModal(null); });
    $('btn-bulk-students').addEventListener('click', function () { openBulkStudentsModal(); });
    $('students-table').addEventListener('click', function (e) {
      var editBtn = e.target.closest('.btn-edit-student');
      if (editBtn) {
        var st = appState.students.find(function (s) { return s.id === editBtn.dataset.id; });
        if (st) openStudentModal(st);
        return;
      }
      var delBtn = e.target.closest('.btn-del-student');
      if (delBtn) {
        var sid = delBtn.dataset.id;
        if (!confirm('ต้องการลบนักเรียนคนนี้ออกจากรายวิชาใช่หรือไม่?')) return;
        appState.students = appState.students.filter(function (s) { return s.id !== sid; });
        persistState('ลบรายชื่อนักเรียนแล้ว');
        renderSetup();
      }
    });

    $('settings-form').addEventListener('submit', function (e) {
      e.preventDefault();
      appState.settings.schoolName = $('set-school').value.trim();
      appState.settings.teacherName = $('set-teacher').value.trim();
      appState.settings.semester = $('set-semester').value.trim();
      appState.settings.academicYear = $('set-year').value.trim();
      appState.settings.minAttendancePct = Math.max(0, Math.min(100, Number($('set-min-pct').value) || 80));
      appState.settings.latePenaltyEvery = Math.max(0, parseInt($('set-late-penalty').value, 10) || 0);
      appState.settings.countLateAsPresent = $('set-late-present').checked;
      appState.settings.countLeaveAsPresent = $('set-leave-present').checked;
      persistState('บันทึกการตั้งค่าเรียบร้อย');
      renderHeader();
    });

    $('btn-save-periods').addEventListener('click', function () {
      var starts = {};
      var ends = {};
      document.querySelectorAll('.period-start-input').forEach(function (inp) {
        starts[Number(inp.dataset.period)] = inp.value.trim();
      });
      document.querySelectorAll('.period-end-input').forEach(function (inp) {
        ends[Number(inp.dataset.period)] = inp.value.trim();
      });
      appState.periods = (appState.periods || []).map(function (p) {
        return {
          number: p.number,
          start: starts[p.number] || p.start,
          end: ends[p.number] || p.end
        };
      });
      persistState('บันทึกเวลาเรียนแต่ละคาบแล้ว');
    });

    $('btn-backup-json').addEventListener('click', function () {
      Storage.downloadBackupJSON(appState);
      showToast('ดาวน์โหลดไฟล์สำรองข้อมูลแล้ว');
    });
    $('input-restore-json').addEventListener('change', function (e) {
      var file = e.target.files && e.target.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        try {
          appState = Storage.parseBackupJSON(reader.result);
          persistState('นำเข้าข้อมูลจากไฟล์สำรองเรียบร้อย');
          loadRollCallDraftFromState();
          renderAll();
        } catch (err) {
          showToast(err.message || 'ไฟล์สำรองข้อมูลไม่ถูกต้อง');
        }
      };
      reader.readAsText(file, 'utf-8');
      e.target.value = '';
    });
    $('btn-clear-sample').addEventListener('click', function () {
      if (!confirm('ล้างรายวิชา นักเรียน ตารางสอน และประวัติทั้งหมดเพื่อเริ่มใช้งานจริง? (ชื่อโรงเรียนและครูจะยังคงอยู่)')) return;
      appState = Storage.createBlankStateKeepSchool(appState);
      persistState('ล้างข้อมูลเรียบร้อย พร้อมเริ่มต้นใช้งานจริง');
      loadRollCallDraftFromState();
      renderAll();
    });
    $('btn-load-sample').addEventListener('click', function () {
      if (!confirm('โหลดข้อมูลตัวอย่างใหม่? (ข้อมูลปัจจุบันจะถูกแทนที่)')) return;
      appState = Seed.createSeedState();
      persistState('โหลดข้อมูลตัวอย่างเรียบร้อย');
      loadRollCallDraftFromState();
      renderAll();
    });

    // Modal
    $('modal-close').addEventListener('click', closeModal);
    $('modal-backdrop').addEventListener('click', function (e) {
      if (e.target === $('modal-backdrop')) closeModal();
    });
  }

  function init() {
    appState = Storage.loadState();
    ensureSelectedCourses();
    ui.rcPeriod = Core.getSuggestedPeriodForDateCourse(appState, ui.rcCourseId, ui.rcDate);
    loadRollCallDraftFromState();
    bindEvents();
    renderAll();
  }

  document.addEventListener('DOMContentLoaded', init);
})(window);
