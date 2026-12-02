(function (root) {
  'use strict';

  var Core = root.AttendanceApp.Core;
  var DB = root.AttendanceApp.DB;
  var Seed = root.AttendanceApp.Seed;
  var Storage = root.AttendanceApp.Storage;
  var Export = root.AttendanceApp.Export;

  var currentSession = null;
  var appState = null;
  var schoolRoster = [];

  function getSchoolClassroomGroups() {
    return Core.groupSchoolRosterByClassroom(schoolRoster);
  }

  var ui = {
    activeTab: 'timetable',
    timetableMonday: Core.getWeekMonday(Core.getTodayISO()),
    mobileDayOfWeek: (function () {
      var d = Core.getDayOfWeek(Core.getTodayISO());
      return d >= 1 && d <= 5 ? d : 1;
    })(),
    mobileShowFullGrid: false,

    rcOpen: false,
    rcReturnTab: 'timetable',
    rcMode: 'today',
    rcDate: Core.getTodayISO(),
    rcCourseId: '',
    rcPeriod: 1,
    rcTopic: '',
    rcRetroReason: '',
    rcRecords: {},

    retroDate: Core.addDaysISO(Core.getTodayISO(), -1),

    sumCourseId: '',
    sumStartDate: '',
    sumEndDate: '',
    sumSearch: '',
    sumOnlyBelow: false,
    sumView: 'matrix',

    setupSubtab: 'courses',
    setupCourseId: '',
    mobileSetupDay: 1,
    moveSlot: null,
    lastIssued: null,
    teacherList: []
  };

  var suppressClickUntil = 0;

  function isClickSuppressed() {
    return Date.now() < suppressClickUntil;
  }

  function cancelMoveMode() {
    if (!ui.moveSlot) return;
    ui.moveSlot = null;
    renderAll();
  }

  function startMoveMode(context, dow, periodNumber, dateISO, moveSession) {
    ui.moveSlot = {
      context: context || 'timetable',
      fromDow: Number(dow),
      fromPeriod: Number(periodNumber),
      fromDate: dateISO || '',
      moveSession: moveSession !== false
    };
    if (ui.rcOpen) {
      ui.rcOpen = false;
      document.body.classList.remove('is-rollcall-open');
    }
    if (ui.moveSlot.context === 'setup') {
      ui.activeTab = 'setup';
      ui.setupSubtab = 'timetable';
      ui.mobileSetupDay = Number(dow);
    } else {
      ui.activeTab = 'timetable';
      if (dateISO) {
        ui.timetableMonday = Core.getWeekMonday(dateISO);
        var d = Core.getDayOfWeek(dateISO);
        if (d >= 1 && d <= 5) ui.mobileDayOfWeek = d;
      }
    }
    document.querySelectorAll('.nav-pill').forEach(function (btn) {
      btn.classList.toggle('is-active', btn.dataset.tab === ui.activeTab);
    });
    document.querySelectorAll('.tab-panel').forEach(function (panel) {
      panel.classList.toggle('is-active', panel.id === 'tab-' + ui.activeTab);
    });
    if (ui.activeTab === 'setup') {
      document.querySelectorAll('.subnav-btn').forEach(function (btn) {
        btn.classList.toggle('is-active', btn.dataset.subtab === ui.setupSubtab);
      });
      document.querySelectorAll('.subtab-panel').forEach(function (panel) {
        panel.classList.toggle('is-active', panel.id === 'subtab-' + ui.setupSubtab);
      });
    }
    renderAll();
  }

  async function performMoveOrSwap(fromDow, fromPeriod, toDow, toPeriod, opts) {
    var fDow = Number(fromDow);
    var fPer = Number(fromPeriod);
    var tDow = Number(toDow);
    var tPer = Number(toPeriod);
    if (fDow === tDow && fPer === tPer) {
      ui.moveSlot = null;
      renderAll();
      return;
    }

    var options = opts || {};
    var fromDate = options.fromDate || '';
    var toDate = options.toDate || (fromDate ? Core.addDaysISO(Core.getWeekMonday(fromDate), tDow - 1) : '');
    var res = Core.moveOrSwapTimetableSlot(appState, fDow, fPer, tDow, tPer, {
      moveSession: Boolean(options.moveSession && fromDate && toDate),
      fromDate: fromDate,
      toDate: toDate,
      todayISO: Core.getTodayISO()
    });
    if (!res.changed) {
      ui.moveSlot = null;
      renderAll();
      return;
    }

    var destLabel = 'วัน' + Core.THAI_DAYS[tDow] + ' คาบ ' + tPer;
    var msg = res.swapped
      ? ('สลับคาบเรียนกับ' + destLabel + ' แล้ว')
      : ('ย้ายคาบเรียนไป' + destLabel + ' แล้ว');
    if (res.movedSessions.length > 0) {
      msg += ' (ย้ายบันทึกเช็คชื่อไปด้วยแล้ว)';
    } else if (res.sessionSkippedReason === 'future') {
      msg += ' (เก็บบันทึกเช็คชื่อเดิมไว้เพราะวันที่ปลายทางยังไม่ถึง)';
    }

    await runDbTask(async function () {
      await DB.updateTimetableSlotsBatch(currentSession.userId, res.updatedSlots);
      if (res.movedSessions.length > 0) {
        await DB.moveAttendanceSessionsBatch(currentSession.userId, res.movedSessions);
      }
    }, msg);

    ui.moveSlot = null;
    if (ui.rcOpen) {
      ui.rcOpen = false;
      document.body.classList.remove('is-rollcall-open');
      ui.activeTab = 'timetable';
      document.querySelectorAll('.nav-pill').forEach(function (btn) {
        btn.classList.toggle('is-active', btn.dataset.tab === 'timetable');
      });
      document.querySelectorAll('.tab-panel').forEach(function (panel) {
        panel.classList.toggle('is-active', panel.id === 'tab-timetable');
      });
    }
    renderAll();
  }

  async function performDeleteSlot(dow, periodNumber, dateISO, alsoDeleteSession) {
    var d = Number(dow);
    var p = Number(periodNumber);
    var slot = Core.getTimetableSlot(appState, d, p);
    if (!slot) return;
    var session = dateISO ? Core.findSession(appState, slot.courseId, dateISO, p) : null;
    var delSes = Boolean(alsoDeleteSession && session);

    var msg = delSes
      ? ('ลบคาบเรียนและข้อมูลเช็คชื่อวันที่ ' + Core.formatThaiDateShort(dateISO) + ' แล้ว')
      : 'ลบคาบเรียนออกจากตารางสอนแล้ว';

    await runDbTask(async function () {
      await DB.deleteTimetableSlot(currentSession.userId, d, p);
      if (delSes) {
        await DB.deleteSession(currentSession.userId, session.courseId, session.date, p);
      }
    }, msg);

    Core.removeTimetableSlot(appState, d, p);
    if (delSes) {
      Core.deleteSession(appState, session.courseId, session.date, p);
    }

    ui.moveSlot = null;
    if (ui.rcOpen) {
      ui.rcOpen = false;
      document.body.classList.remove('is-rollcall-open');
      ui.activeTab = 'timetable';
      document.querySelectorAll('.nav-pill').forEach(function (btn) {
        btn.classList.toggle('is-active', btn.dataset.tab === 'timetable');
      });
      document.querySelectorAll('.tab-panel').forEach(function (panel) {
        panel.classList.toggle('is-active', panel.id === 'tab-timetable');
      });
    }
    renderAll();
  }

  function bindLongPress(containerEl, selector, onTrigger) {
    if (!containerEl) return;
    var timer = null;
    var activeCard = null;
    var startX = 0;
    var startY = 0;

    function clearPress() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (activeCard) {
        activeCard.classList.remove('is-pressing');
        activeCard = null;
      }
    }

    containerEl.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (ui.moveSlot) return;
      var card = e.target.closest(selector);
      if (!card) return;
      activeCard = card;
      startX = e.clientX;
      startY = e.clientY;
      card.classList.add('is-pressing');
      timer = setTimeout(function () {
        var targetCard = activeCard;
        clearPress();
        if (!targetCard) return;
        suppressClickUntil = Date.now() + 500;
        if (navigator.vibrate) {
          try { navigator.vibrate(25); } catch (err) {}
        }
        onTrigger(targetCard);
      }, 450);
    });

    containerEl.addEventListener('pointermove', function (e) {
      if (!timer) return;
      if (Math.abs(e.clientX - startX) > 10 || Math.abs(e.clientY - startY) > 10) {
        clearPress();
      }
    });

    containerEl.addEventListener('pointerup', clearPress);
    containerEl.addEventListener('pointercancel', clearPress);
    containerEl.addEventListener('pointerleave', clearPress);
    containerEl.addEventListener('dragstart', clearPress);

    containerEl.addEventListener('contextmenu', function (e) {
      var card = e.target.closest(selector);
      if (!card) return;
      e.preventDefault();
      clearPress();
      onTrigger(card);
    });
  }

  function bindDesktopDragDrop(tableEl, context) {
    if (!tableEl) return;
    var dragPayload = null;

    tableEl.addEventListener('dragstart', function (e) {
      var card = e.target.closest('.tt-slot-card[draggable="true"]');
      if (!card) return;
      dragPayload = {
        fromDow: Number(card.dataset.dow),
        fromPeriod: Number(card.dataset.period),
        fromDate: card.dataset.date || ''
      };
      card.classList.add('is-move-source');
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', JSON.stringify(dragPayload));
      }
    });

    tableEl.addEventListener('dragend', function () {
      dragPayload = null;
      tableEl.querySelectorAll('.is-move-source, .tt-cell-drop-over').forEach(function (el) {
        el.classList.remove('is-move-source', 'tt-cell-drop-over');
      });
    });

    tableEl.addEventListener('dragover', function (e) {
      if (!dragPayload) return;
      var td = e.target.closest('td[data-dow][data-period]');
      if (!td) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      tableEl.querySelectorAll('.tt-cell-drop-over').forEach(function (el) {
        if (el !== td) el.classList.remove('tt-cell-drop-over');
      });
      td.classList.add('tt-cell-drop-over');
    });

    tableEl.addEventListener('dragleave', function (e) {
      var td = e.target.closest('td[data-dow][data-period]');
      if (td) td.classList.remove('tt-cell-drop-over');
    });

    tableEl.addEventListener('drop', async function (e) {
      if (!dragPayload) return;
      var td = e.target.closest('td[data-dow][data-period]');
      if (!td) return;
      e.preventDefault();
      td.classList.remove('tt-cell-drop-over');
      var payload = dragPayload;
      dragPayload = null;
      var toDow = Number(td.dataset.dow);
      var toPeriod = Number(td.dataset.period);
      if (payload.fromDow === toDow && payload.fromPeriod === toPeriod) return;
      await performMoveOrSwap(payload.fromDow, payload.fromPeriod, toDow, toPeriod, {
        moveSession: context === 'timetable' && Boolean(payload.fromDate),
        fromDate: payload.fromDate,
        toDate: td.dataset.date || ''
      });
    });
  }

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
    }, 3000);
  }

  function setSyncState(state, customLabel) {
    var el = $('db-sync-badge');
    var mobileDot = $('mobile-sync-dot');
    if (mobileDot) {
      mobileDot.className = 'dot mobile-only-dot ' + (state === 'error' ? 'dot-red' : 'dot-green');
    }
    if (!el) return;
    el.className = 'sync-badge' + (state === 'saving' ? ' is-saving' : (state === 'error' ? ' is-error' : ''));
    var dotClass = state === 'saving' ? 'dot' : (state === 'error' ? 'dot dot-red' : 'dot dot-green');
    var label = customLabel || (state === 'saving' ? 'กำลังบันทึกลงฐานข้อมูล...' : (state === 'error' ? 'เชื่อมต่อฐานข้อมูลขัดข้อง' : 'ฐานข้อมูลออนไลน์'));
    el.innerHTML = '<span class="' + dotClass + '"></span><span class="sync-text">' + escapeHtml(label) + '</span>';
  }

  var isSavingDb = false;

  async function runDbTask(taskFn, successMsg) {
    if (isSavingDb) {
      showToast('กำลังบันทึกข้อมูลอยู่ กรุณารอสักครู่...');
      return;
    }
    isSavingDb = true;
    var saveRollBtn = $('btn-save-rollcall');
    var modalSubmit = document.querySelector('#modal-body button[type="submit"]');
    if (saveRollBtn) saveRollBtn.disabled = true;
    if (modalSubmit) modalSubmit.disabled = true;

    setSyncState('saving');
    try {
      var res = await taskFn();
      setSyncState('ok', 'บันทึกลงฐานข้อมูลแล้ว');
      if (successMsg) showToast(successMsg);
      return res;
    } catch (err) {
      console.error('Database error:', err);
      setSyncState('error', 'บันทึกไม่สำเร็จ');
      showToast('เกิดข้อผิดพลาด: ' + (err.message || err));
      throw err;
    } finally {
      isSavingDb = false;
      if (saveRollBtn) saveRollBtn.disabled = false;
      if (modalSubmit) modalSubmit.disabled = false;
    }
  }

  function ensureSelectedCourses() {
    var courses = appState.courses || [];
    var firstId = courses.length > 0 ? courses[0].id : '';
    if (!courses.some(function (c) { return c.id === ui.rcCourseId; })) ui.rcCourseId = firstId;
    if (!courses.some(function (c) { return c.id === ui.sumCourseId; })) ui.sumCourseId = firstId;
    if (!courses.some(function (c) { return c.id === ui.setupCourseId; })) ui.setupCourseId = firstId;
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

  function getLunchTimeLabel(periods, lunchAfter) {
    var list = periods || [];
    var beforeLunch = list.find(function (p) { return Number(p.number) === lunchAfter; });
    var afterLunch = list.find(function (p) { return Number(p.number) === lunchAfter + 1; });
    var start = beforeLunch && beforeLunch.end ? beforeLunch.end : '12:00';
    var end = afterLunch && afterLunch.start ? afterLunch.start : '13:00';
    return start + '-' + end;
  }

  function addMinutesToTime(hhmm, minutesToAdd) {
    var parts = String(hhmm || '08:40').split(':');
    var h = parseInt(parts[0], 10);
    var m = parseInt(parts[1], 10);
    if (isNaN(h) || isNaN(m)) return '08:40';
    var total = (h * 60 + m + minutesToAdd) % (24 * 60);
    if (total < 0) total += 24 * 60;
    var nh = Math.floor(total / 60);
    var nm = total % 60;
    return (nh < 10 ? '0' + nh : String(nh)) + ':' + (nm < 10 ? '0' + nm : String(nm));
  }

  function syncPeriodInputsToState() {
    var startInputs = document.querySelectorAll('.period-start-input');
    var endInputs = document.querySelectorAll('.period-end-input');
    if (!startInputs.length && !endInputs.length) return;
    var starts = {}, ends = {};
    startInputs.forEach(function (inp) { starts[Number(inp.dataset.period)] = inp.value.trim(); });
    endInputs.forEach(function (inp) { ends[Number(inp.dataset.period)] = inp.value.trim(); });
    appState.periods = (appState.periods || []).map(function (p) {
      return { number: p.number, start: starts[p.number] || p.start, end: ends[p.number] || p.end };
    });
  }

  function switchTab(tabName) {
    ui.rcOpen = false;
    ui.moveSlot = null;
    document.body.classList.remove('is-rollcall-open');
    ui.activeTab = tabName;
    document.querySelectorAll('.nav-pill').forEach(function (btn) {
      btn.classList.toggle('is-active', btn.dataset.tab === tabName);
    });
    document.querySelectorAll('.tab-panel').forEach(function (panel) {
      panel.classList.toggle('is-active', panel.id === 'tab-' + tabName);
    });
    renderAll();
  }

  function renderStartDateButtons() {
    var startDate = Core.getAttendanceStartDate(appState);
    var label = startDate ? ('เริ่มเช็ค: ' + Core.formatThaiDateShort(startDate)) : 'กำหนดวันเริ่มเช็คชื่อ';
    document.querySelectorAll('.btn-start-date').forEach(function (btn) {
      btn.classList.toggle('is-set', Boolean(startDate));
      var span = btn.querySelector('.start-date-btn-label');
      if (span) span.textContent = label;
    });
  }

  function renderHeader() {
    var s = appState.settings;
    $('header-meta').textContent =
      (s.schoolName || 'สถานศึกษา') + ' · ภาคเรียน ' + (s.semester || '-') + '/' + (s.academicYear || '-');
    $('user-email-badge').textContent = currentSession ? currentSession.email : '';

    renderStartDateButtons();

    var missing = Core.getMissingPastSlots(appState, Core.getTodayISO(), 21);
    var badge = $('retro-badge');
    if (missing.length > 0) {
      badge.textContent = String(missing.length);
      badge.classList.remove('is-hidden');
    } else {
      badge.classList.add('is-hidden');
    }

    var isAdmin = currentSession && currentSession.role === 'admin';
    $('subnav-btn-admin').classList.toggle('is-hidden', !isAdmin);
    if (!isAdmin && ui.setupSubtab === 'admin') {
      ui.setupSubtab = 'courses';
    }
  }

  /* ==================== TAB 1: TIMETABLE ==================== */
  function renderTimetable() {
    var days = Core.getWeekDays(ui.timetableMonday);
    var today = Core.getTodayISO();
    var periods = appState.periods || [];
    var lunchAfter = Number(appState.settings.lunchAfterPeriod) || 4;
    var lunchRange = getLunchTimeLabel(periods, lunchAfter);

    $('timetable-week-date').value = ui.timetableMonday;
    $('week-range-label').textContent = days[0].dateShort + ' – ' + days[4].dateShort;

    var moveInfo = (ui.moveSlot && ui.moveSlot.context === 'timetable') ? ui.moveSlot : null;
    var banner = $('tt-move-banner');
    if (banner) {
      if (moveInfo) {
        var srcSlot = Core.getTimetableSlot(appState, moveInfo.fromDow, moveInfo.fromPeriod);
        var srcCourse = srcSlot ? Core.getCourseById(appState, srcSlot.courseId) : null;
        var srcLabel = srcCourse ? (srcCourse.name + ' (' + srcCourse.classroom + ')') : 'คาบเรียน';
        $('tt-move-banner-text').textContent =
          'กำลังย้าย: ' + srcLabel + ' จากวัน' + Core.THAI_DAYS[moveInfo.fromDow] + ' คาบ ' + moveInfo.fromPeriod + ' — แตะช่องที่ต้องการวางหรือสลับ';
        banner.classList.remove('is-hidden');
      } else {
        banner.classList.add('is-hidden');
      }
    }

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
        var access = Core.getSlotAccessState(appState, day.date, p.number, today);
        var isMoveSource = Boolean(moveInfo && moveInfo.fromDow === day.dayOfWeek && moveInfo.fromPeriod === Number(p.number));
        if (!access.hasCourse) {
          if (moveInfo) {
            tbody += '<td data-dow="' + day.dayOfWeek + '" data-period="' + p.number + '" data-date="' + day.date + '">' +
              '<button type="button" class="tt-drop-target" data-dow="' + day.dayOfWeek + '" data-period="' + p.number + '" data-date="' + day.date + '">วางที่นี่</button></td>';
          } else {
            tbody += '<td data-dow="' + day.dayOfWeek + '" data-period="' + p.number + '" data-date="' + day.date + '"></td>';
          }
        } else {
          var course = access.course;
          var colorCls = access.statusColor === 'red'
            ? 'is-red'
            : (access.statusColor === 'green' ? 'is-green' : (access.statusColor === 'before_start' ? 'is-before-start' : 'is-future'));
          var clickCls = access.canClickOnTimetable ? 'is-clickable' : 'is-locked';
          var moveCls = moveInfo ? (isMoveSource ? ' is-move-source' : ' is-move-target') : '';

          var statusText = access.statusLabel;
          if (access.session) {
            var roster = Core.getCourseStudents(appState, course.id);
            var tally = Core.calculateSessionTally(access.session.records, roster, appState.settings);
            statusText = 'เช็คแล้ว ' + tally.attended + '/' + tally.total + ' (' + tally.attendancePct.toFixed(0) + '%)';
          }
          if (moveInfo) {
            statusText = isMoveSource ? 'ต้นทาง (กำลังย้าย)' : 'แตะเพื่อสลับคาบ';
          }

          tbody += '<td data-dow="' + day.dayOfWeek + '" data-period="' + p.number + '" data-date="' + day.date + '">' +
            '<button type="button" class="tt-slot-card ' + colorCls + ' ' + clickCls + moveCls + '" ' +
            (moveInfo ? '' : 'draggable="true" ') +
            'data-dow="' + day.dayOfWeek + '" data-date="' + day.date + '" data-period="' + p.number + '" data-course-id="' + escapeHtml(course.id) + '" ' +
            'data-clickable="' + (access.canClickOnTimetable ? '1' : '0') + '" ' +
            'data-retro="' + (access.requiresRetroactive ? '1' : '0') + '" ' +
            'data-future="' + (access.isFuture ? '1' : '0') + '" ' +
            'data-before-start="' + (access.isBeforeStart && !access.session ? '1' : '0') + '">' +
            '<div>' +
              '<div class="tt-course-code">' + escapeHtml(course.code) + ' · ' + escapeHtml(course.classroom) + '</div>' +
              '<div class="tt-course-name">' + escapeHtml(course.name) + '</div>' +
              (course.room ? '<div class="tt-course-room">ห้อง ' + escapeHtml(course.room) + '</div>' : '') +
            '</div>' +
            '<div class="tt-slot-status">' + escapeHtml(statusText) + '</div>' +
            '</button></td>';
        }

        if (Number(p.number) === lunchAfter && day.dayOfWeek === 1) {
          tbody += '<td class="tt-lunch-col" rowspan="5">พักกลางวัน ' + escapeHtml(lunchRange) + '</td>';
        }
      });

      tbody += '</tr>';
    });
    tbody += '</tbody>';

    $('timetable-table').innerHTML = thead + tbody;
    renderMobileTimetable(days, today, periods);
  }

  function renderMobileTimetable(days, today, periods) {
    var gridCard = $('timetable-grid-card');
    var fullBtn = $('btn-mobile-full-grid');
    if (gridCard) gridCard.classList.toggle('show-full-grid', ui.mobileShowFullGrid);
    if (fullBtn) fullBtn.textContent = ui.mobileShowFullGrid ? 'ซ่อนตารางเต็ม' : 'ดูตารางเต็ม';

    var pillsEl = $('mobile-day-pills');
    var listEl = $('mobile-tt-list');
    if (!pillsEl || !listEl) return;

    var moveInfo = (ui.moveSlot && ui.moveSlot.context === 'timetable') ? ui.moveSlot : null;

    pillsEl.innerHTML = days.map(function (day) {
      var isActive = day.dayOfWeek === ui.mobileDayOfWeek;
      var isToday = day.date === today;
      var dt = Core.parseDateLocal(day.date);
      var dayNum = dt ? dt.getDate() : '';

      var hasUnchecked = false;
      var hasChecked = false;
      periods.forEach(function (p) {
        var acc = Core.getSlotAccessState(appState, day.date, p.number, today);
        if (!acc.hasCourse) return;
        if (acc.statusColor === 'red') hasUnchecked = true;
        else if (acc.statusColor === 'green') hasChecked = true;
      });
      var dotCls = hasUnchecked ? 'dot dot-red' : (hasChecked ? 'dot dot-green' : 'dot dot-muted');

      var cls = 'mobile-day-pill' + (isActive ? ' is-active' : '') + (isToday ? ' is-today' : '');
      return '<button type="button" class="' + cls + '" data-dow="' + day.dayOfWeek + '">' +
        '<span class="mdp-day">' + escapeHtml(Core.THAI_DAYS_SHORT[day.dayOfWeek]) + '</span>' +
        '<span class="mdp-num">' + dayNum + '</span>' +
        '<span class="' + dotCls + '"></span>' +
      '</button>';
    }).join('');

    var selectedDay = days.find(function (d) { return d.dayOfWeek === ui.mobileDayOfWeek; }) || days[0];
    var lunchAfter = Number(appState.settings.lunchAfterPeriod) || 4;
    var lunchRange = getLunchTimeLabel(periods, lunchAfter);
    var morningCards = [];
    var afternoonCards = [];

    periods.forEach(function (p) {
      var access = Core.getSlotAccessState(appState, selectedDay.date, p.number, today);
      var isMoveSource = Boolean(moveInfo && moveInfo.fromDow === selectedDay.dayOfWeek && moveInfo.fromPeriod === Number(p.number));

      if (!access.hasCourse) {
        if (!moveInfo) return;
        var emptyCard = '<button type="button" class="mobile-tt-card is-empty-target" ' +
          'data-move-target="1" data-dow="' + selectedDay.dayOfWeek + '" data-date="' + selectedDay.date + '" data-period="' + p.number + '">' +
          '<div>' +
            '<div class="tt-course-code">คาบ ' + p.number + ' (' + escapeHtml(p.start) + '-' + escapeHtml(p.end) + ')</div>' +
            '<div class="tt-course-room">ช่องว่าง</div>' +
          '</div>' +
          '<div class="tt-slot-status" style="color:#1d4ed8;">วางที่นี่</div>' +
          '</button>';
        if (Number(p.number) <= lunchAfter) morningCards.push(emptyCard);
        else afternoonCards.push(emptyCard);
        return;
      }

      var course = access.course;
      var colorCls = access.statusColor === 'red'
        ? 'is-red'
        : (access.statusColor === 'green' ? 'is-green' : (access.statusColor === 'before_start' ? 'is-before-start' : 'is-future'));
      var clickCls = access.canClickOnTimetable ? 'is-clickable' : 'is-locked';
      var moveCls = moveInfo ? (isMoveSource ? ' is-move-source' : ' is-move-target') : '';

      var statusText = access.statusLabel;
      if (access.session) {
        var roster = Core.getCourseStudents(appState, course.id);
        var tally = Core.calculateSessionTally(access.session.records, roster, appState.settings);
        statusText = 'เช็คแล้ว ' + tally.attended + '/' + tally.total + ' (' + tally.attendancePct.toFixed(0) + '%)';
      }
      if (moveInfo) {
        statusText = isMoveSource ? 'ต้นทาง' : 'แตะสลับ';
      }

      var cardHtml = '<button type="button" class="mobile-tt-card ' + colorCls + ' ' + clickCls + moveCls + '" ' +
        'data-dow="' + selectedDay.dayOfWeek + '" data-date="' + selectedDay.date + '" data-period="' + p.number + '" data-course-id="' + escapeHtml(course.id) + '" ' +
        'data-move-target="' + (moveInfo ? '1' : '0') + '" ' +
        'data-clickable="' + (access.canClickOnTimetable ? '1' : '0') + '" ' +
        'data-retro="' + (access.requiresRetroactive ? '1' : '0') + '" ' +
        'data-future="' + (access.isFuture ? '1' : '0') + '" ' +
        'data-before-start="' + (access.isBeforeStart && !access.session ? '1' : '0') + '">' +
        '<div>' +
          '<div class="tt-course-code">คาบ ' + p.number + ' (' + escapeHtml(p.start) + '-' + escapeHtml(p.end) + ') · ' + escapeHtml(course.classroom) + '</div>' +
          '<div class="tt-course-name">' + escapeHtml(course.code + ' ' + course.name) + '</div>' +
          (course.room ? '<div class="tt-course-room">ห้อง ' + escapeHtml(course.room) + '</div>' : '') +
        '</div>' +
        '<div class="tt-slot-status">' + escapeHtml(statusText) + '</div>' +
        '</button>';

      if (Number(p.number) <= lunchAfter) morningCards.push(cardHtml);
      else afternoonCards.push(cardHtml);
    });

    var cardsHtml = morningCards.join('');
    if (morningCards.length > 0 && afternoonCards.length > 0) {
      cardsHtml += '<div class="mobile-lunch-divider">พักกลางวัน ' + escapeHtml(lunchRange) + '</div>';
    }
    cardsHtml += afternoonCards.join('');

    if (!cardsHtml) {
      cardsHtml = '<div class="empty-state">ไม่มีคาบสอนในวัน' + escapeHtml(selectedDay.dayName) + ' (' + escapeHtml(selectedDay.dateShort) + ')</div>';
    }
    listEl.innerHTML = cardsHtml;
  }

  /* ==================== ROLL CALL VIEW ==================== */
  function loadRollCallDraftFromState() {
    var roster = Core.getCourseStudents(appState, ui.rcCourseId);
    var existing = Core.findSession(appState, ui.rcCourseId, ui.rcDate, ui.rcPeriod);
    var nextRecords = {};
    roster.forEach(function (st) {
      if (existing && existing.records && existing.records[st.id]) {
        nextRecords[st.id] = {
          status: Core.normalizeStatus(existing.records[st.id].status) || 'present',
          note: existing.records[st.id].note || ''
        };
      } else {
        nextRecords[st.id] = { status: 'present', note: '' };
      }
    });
    ui.rcRecords = nextRecords;
    ui.rcTopic = existing ? (existing.topic || '') : '';
    ui.rcRetroReason = existing ? (existing.retroReason || '') : '';
  }

  function openRollCall(courseId, date, periodNumber, mode, returnTab) {
    var today = Core.getTodayISO();
    var startDate = Core.getAttendanceStartDate(appState);
    var existing = Core.findSession(appState, courseId, date, periodNumber);
    if (startDate && date < startDate && !existing) {
      showToast('ไม่สามารถเช็คชื่อก่อนวันเริ่มเช็คชื่อ (' + Core.formatThaiDateShort(startDate) + ') ได้');
      return;
    }
    if (date > today) {
      showToast('ยังไม่ถึงวันเรียน ไม่สามารถเช็คชื่อล่วงหน้าได้');
      return;
    }
    if (mode === 'today' && date !== today) {
      showToast('สามารถเช็คชื่อจากตารางสอนได้เฉพาะวันนี้เท่านั้น');
      return;
    }
    if (mode === 'retro' && date >= today) {
      showToast('การเช็คชื่อย้อนหลังใช้ได้เฉพาะวันที่ผ่านมาแล้ว');
      return;
    }

    ui.rcCourseId = courseId;
    ui.rcDate = date;
    ui.rcPeriod = Number(periodNumber) || 1;
    ui.rcMode = mode;
    ui.rcReturnTab = returnTab || 'timetable';
    ui.rcOpen = true;
    document.body.classList.add('is-rollcall-open');

    loadRollCallDraftFromState();

    document.querySelectorAll('.tab-panel').forEach(function (panel) {
      panel.classList.toggle('is-active', panel.id === 'rollcall-view');
    });
    renderRollCall();
  }

  function renderRollCallTally() {
    var roster = Core.getCourseStudents(appState, ui.rcCourseId);
    var tally = Core.calculateSessionTally(ui.rcRecords, roster, appState.settings);
    $('rc-tally-bar').innerHTML =
      '<span>ทั้งหมด <strong>' + tally.total + '</strong></span>' +
      '<span>มา <strong>' + tally.present + '</strong></span>' +
      '<span>กิจกรรม <strong>' + tally.activity + '</strong></span>' +
      '<span>ลา <strong>' + tally.leave + '</strong></span>' +
      '<span>ขาด <strong>' + tally.absent + '</strong></span>' +
      '<span>โดดเรียน <strong>' + tally.truant + '</strong></span>' +
      '<span>(<strong>' + tally.attendancePct.toFixed(1) + '%</strong>)</span>';

    var mobileTally = $('rc-mobile-tally');
    if (mobileTally) {
      mobileTally.innerHTML =
        'มา <strong>' + tally.present + '</strong> · ' +
        'กจก. <strong>' + tally.activity + '</strong> · ' +
        'ลา <strong>' + tally.leave + '</strong> · ' +
        'ขาด <strong>' + tally.absent + '</strong> · ' +
        'โดด <strong>' + tally.truant + '</strong>';
    }
  }

  function renderRollCall() {
    var course = Core.getCourseById(appState, ui.rcCourseId);
    var courseLabel = course ? (course.code + ' ' + course.name + ' (' + course.classroom + ')') : 'รายวิชา';
    $('rc-heading').textContent = courseLabel;
    var subEl = $('rc-subheading');
    if (subEl) {
      subEl.textContent = Core.formatThaiDateFull(ui.rcDate) + ' · คาบที่ ' + ui.rcPeriod;
    }

    var modeBadge = $('rc-mode-badge');
    if (ui.rcMode === 'retro') {
      modeBadge.textContent = 'เช็คชื่อย้อนหลัง';
      modeBadge.className = 'mode-badge is-retro';
      $('rc-retro-reason-wrap').classList.remove('is-hidden');
    } else {
      modeBadge.textContent = 'เช็คชื่อวันนี้';
      modeBadge.className = 'mode-badge is-today';
      $('rc-retro-reason-wrap').classList.add('is-hidden');
    }

    $('rc-topic').value = ui.rcTopic;
    $('rc-retro-reason').value = ui.rcRetroReason;

    var existing = Core.findSession(appState, ui.rcCourseId, ui.rcDate, ui.rcPeriod);
    var badge = $('rc-session-badge');
    if (existing) {
      badge.textContent = 'บันทึกแล้ว';
      badge.classList.add('is-saved');
      $('btn-delete-session').classList.remove('is-hidden');
    } else {
      badge.textContent = 'ยังไม่เช็คชื่อ';
      badge.classList.remove('is-saved');
      $('btn-delete-session').classList.add('is-hidden');
    }

    renderRollCallTally();

    var roster = Core.getCourseStudents(appState, ui.rcCourseId);
    if (roster.length === 0) {
      $('rollcall-table').innerHTML = '<tbody><tr><td class="tc" style="padding:24px;">ยังไม่มีรายชื่อนักเรียนในวิชานี้</td></tr></tbody>';
      return;
    }

    var summary = Core.calculateCourseSummary(appState, ui.rcCourseId);
    var pctByStudent = {};
    summary.rows.forEach(function (r) { pctByStudent[r.student.id] = r; });

    var html = '<thead><tr>' +
      '<th style="width:56px;" class="tc">เลขที่</th>' +
      '<th style="width:96px;" class="tc">รหัส</th>' +
      '<th>ชื่อ-นามสกุล</th>' +
      '<th style="width:110px;" class="tr">เวลาเรียนสะสม</th>' +
      '<th style="width:310px;" class="tc">สถานะ</th>' +
      '<th style="width:180px;">หมายเหตุ</th>' +
      '</tr></thead><tbody>';

    roster.forEach(function (st) {
      var rec = ui.rcRecords[st.id] || { status: 'present', note: '' };
      var sRow = pctByStudent[st.id];
      var pctText = sRow && sRow.percentage !== null ? sRow.percentage.toFixed(1) + '%' : '-';
      var pctClass = sRow && sRow.percentage !== null && !sRow.passed ? 'pct-fail' : 'pct-pass';

      var hasNote = Boolean(rec.note && rec.note.trim());
      html += '<tr class="' + (hasNote ? 'has-note-open' : '') + '" data-student-id="' + escapeHtml(st.id) + '">' +
        '<td class="tc num">' + st.no + '</td>' +
        '<td class="tc num">' + escapeHtml(st.studentCode || '-') + '</td>' +
        '<td data-no="' + st.no + '">' + escapeHtml(st.fullName) + '</td>' +
        '<td class="tr num ' + pctClass + '">' +
          '<span>' + pctText + '</span>' +
          '<button type="button" class="btn-toggle-rc-note" title="เพิ่มหมายเหตุ">' + (hasNote ? 'โน้ต' : '+ โน้ต') + '</button>' +
        '</td>' +
        '<td class="tc">' +
          '<div class="status-seg">' +
            Core.STATUS_ORDER.map(function (key) {
              var active = rec.status === key ? ' is-active' : '';
              return '<button type="button" class="status-btn' + active + '" data-student-id="' + escapeHtml(st.id) + '" data-status="' + key + '">' + Core.STATUS_META[key].label + '</button>';
            }).join('') +
          '</div>' +
        '</td>' +
        '<td class="rc-note-cell"><input type="text" class="input input-sm rc-note-input" data-student-id="' + escapeHtml(st.id) + '" value="' + escapeHtml(rec.note || '') + '" placeholder="หมายเหตุ"></td>' +
        '</tr>';
    });

    html += '</tbody>';
    $('rollcall-table').innerHTML = html;
  }

  /* ==================== TAB 2: RETROACTIVE ==================== */
  function renderRetro() {
    var today = Core.getTodayISO();
    var yesterday = Core.addDaysISO(today, -1);
    var startDate = Core.getAttendanceStartDate(appState);
    if (ui.retroDate >= today) ui.retroDate = yesterday;
    if (startDate && startDate <= yesterday && ui.retroDate < startDate) {
      ui.retroDate = startDate;
    }

    var missing = Core.getMissingPastSlots(appState, today, 21);
    var missingEl = $('retro-missing-list');
    if (missing.length === 0) {
      var emptyMsg = 'ไม่มีคาบเรียนค้างเช็คย้อนหลังในช่วง 3 สัปดาห์ที่ผ่านมา';
      if (startDate && startDate >= today) {
        emptyMsg = 'กำหนดเริ่มเช็คชื่อวัน' + Core.formatThaiDateFull(startDate) + ' (ยังไม่มีคาบค้างเช็ค)';
      } else if (startDate) {
        emptyMsg = 'ไม่มีคาบเรียนค้างเช็คชื่อตั้งแต่วันที่ ' + Core.formatThaiDateShort(startDate);
      }
      missingEl.innerHTML = '<div class="empty-state is-good">' + escapeHtml(emptyMsg) + '</div>';
    } else {
      missingEl.innerHTML = missing.map(function (m) {
        return '<div class="retro-item is-red">' +
          '<div>' +
            '<div class="retro-item-title">' + escapeHtml(m.course.code + ' ' + m.course.name + ' (' + m.course.classroom + ')') + '</div>' +
            '<div class="retro-item-sub">วัน' + escapeHtml(m.dayName) + 'ที่ ' + escapeHtml(m.dateShort) + ' · คาบที่ ' + m.periodNumber + (m.periodTime ? ' (' + escapeHtml(m.periodTime) + ')' : '') + '</div>' +
          '</div>' +
          '<button type="button" class="btn btn-danger-outline btn-sm btn-open-retro" data-course-id="' + escapeHtml(m.courseId) + '" data-date="' + m.date + '" data-period="' + m.periodNumber + '">เช็คชื่อย้อนหลัง</button>' +
        '</div>';
      }).join('');
    }

    var dateInp = $('retro-date-input');
    dateInp.max = yesterday;
    dateInp.min = (startDate && startDate <= yesterday) ? startDate : '';
    dateInp.value = ui.retroDate;
    $('retro-date-thai').textContent = Core.formatThaiDateFull(ui.retroDate);

    var dow = Core.getDayOfWeek(ui.retroDate);
    var daySlots = (appState.timetable || [])
      .filter(function (t) { return Number(t.dayOfWeek) === dow; })
      .slice()
      .sort(function (a, b) { return Number(a.periodNumber) - Number(b.periodNumber); });

    var dayEl = $('retro-day-slots');
    var isBeforeStart = Boolean(startDate && ui.retroDate < startDate);
    if (dow > 5) {
      dayEl.innerHTML = '<div class="empty-state">วันที่เลือกเป็นวันเสาร์–อาทิตย์ ไม่มีตารางสอนปกติ</div>';
    } else if (daySlots.length === 0) {
      dayEl.innerHTML = '<div class="empty-state">ไม่มีรายวิชาในตารางสอนวันนี้</div>';
    } else {
      var hasAnyExisting = daySlots.some(function (slot) {
        var c = Core.getCourseById(appState, slot.courseId);
        return c && Core.findSession(appState, c.id, ui.retroDate, slot.periodNumber);
      });
      if (isBeforeStart && !hasAnyExisting) {
        dayEl.innerHTML = '<div class="empty-state">วันที่เลือกอยู่ก่อนวันเริ่มเช็คชื่อที่กำหนดไว้ (เริ่มวันที่ ' + escapeHtml(Core.formatThaiDateShort(startDate)) + ')</div>';
      } else {
        dayEl.innerHTML = daySlots.map(function (slot) {
          var course = Core.getCourseById(appState, slot.courseId);
          if (!course) return '';
          var ses = Core.findSession(appState, course.id, ui.retroDate, slot.periodNumber);
          if (isBeforeStart && !ses) {
            return '<div class="retro-item is-muted">' +
              '<div>' +
                '<div class="retro-item-title">คาบ ' + slot.periodNumber + ' · ' + escapeHtml(course.code + ' ' + course.name + ' (' + course.classroom + ')') + '</div>' +
                '<div class="retro-item-sub">ก่อนวันเริ่มเช็คชื่อ (' + escapeHtml(Core.formatThaiDateShort(startDate)) + ')</div>' +
              '</div>' +
            '</div>';
          }
          var cls = ses ? 'is-green' : 'is-red';
          var btnLabel = ses ? 'แก้ไขย้อนหลัง' : 'เช็คชื่อย้อนหลัง';
          var btnCls = ses ? 'btn-secondary' : 'btn-danger-outline';
          var statusTxt = ses ? 'เช็คแล้ว' + (ses.isRetroactive ? ' (บันทึกย้อนหลัง)' : '') : 'ยังไม่เช็คชื่อ';
          return '<div class="retro-item ' + cls + '">' +
            '<div>' +
              '<div class="retro-item-title">คาบ ' + slot.periodNumber + ' · ' + escapeHtml(course.code + ' ' + course.name + ' (' + course.classroom + ')') + '</div>' +
              '<div class="retro-item-sub">' + escapeHtml(statusTxt) + '</div>' +
            '</div>' +
            '<button type="button" class="btn ' + btnCls + ' btn-sm btn-open-retro" data-course-id="' + escapeHtml(course.id) + '" data-date="' + ui.retroDate + '" data-period="' + slot.periodNumber + '">' + btnLabel + '</button>' +
          '</div>';
        }).join('');
      }
    }
  }

  /* ==================== TAB 3: SUMMARY ==================== */
  function getSummaryFilter() {
    return { startDate: ui.sumStartDate || '', endDate: ui.sumEndDate || '' };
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
      $('sum-kpi-grid').innerHTML = '';
      $('summary-table').innerHTML = '<tbody><tr><td class="tc" style="padding:24px;">ยังไม่มีรายวิชาในระบบ</td></tr></tbody>';
      return;
    }

    var filter = getSummaryFilter();
    var summary = Core.calculateCourseSummary(appState, ui.sumCourseId, filter);
    var avgText = summary.stats.averagePct !== null ? summary.stats.averagePct.toFixed(1) + '%' : '-';
    var minPct = summary.settings.minAttendancePct;

    $('sum-kpi-grid').innerHTML =
      '<div class="kpi-card"><div class="kpi-label">คาบที่สอนแล้ว</div><div class="kpi-value">' + summary.stats.totalSessions + '</div></div>' +
      '<div class="kpi-card"><div class="kpi-label">จำนวนนักเรียน</div><div class="kpi-value">' + summary.stats.studentCount + '</div></div>' +
      '<div class="kpi-card"><div class="kpi-label">เวลาเรียนเฉลี่ย</div><div class="kpi-value">' + avgText + '</div></div>' +
      '<div class="kpi-card"><div class="kpi-label">ต่ำกว่าเกณฑ์ (ร้อยละ ' + minPct + ')</div><div class="kpi-value ' + (summary.stats.belowThresholdCount > 0 ? 'is-warn' : '') + '">' + summary.stats.belowThresholdCount + '</div></div>';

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
          '<button type="button" class="ses-header-btn" data-date="' + ses.date + '" data-period="' + ses.periodNumber + '" title="คลิกเพื่อแก้ไขย้อนหลัง">' +
            escapeHtml(ses.dateNumeric) + '<br>ค.' + ses.periodNumber +
          '</button></th>';
      });
    }

    thead += '<th class="tc">รวม</th><th class="tc">มา</th><th class="tc">กิจกรรม</th><th class="tc">ลา</th><th class="tc">ขาด</th><th class="tc">โดดเรียน</th><th class="tr">ร้อยละ</th><th class="tc">ผล</th></tr></thead>';

    var tbody = '<tbody>';
    if (filteredRows.length === 0) {
      var colCount = 11 + (includeMatrix ? summary.sessions.length : 0);
      tbody += '<tr><td colspan="' + colCount + '" class="tc" style="padding:24px;">ไม่พบข้อมูลที่ตรงตามเงื่อนไข</td></tr>';
    } else {
      filteredRows.forEach(function (row) {
        var pctText = row.percentage !== null ? row.percentage.toFixed(1) + '%' : '-';
        var pctCls = row.percentage === null ? '' : (row.passed ? 'pct-pass' : 'pct-fail');
        var statusText = row.percentage === null ? '-' : (row.passed ? 'ผ่าน' : 'ต่ำกว่าเกณฑ์');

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
          '<td class="tc num">' + row.activity + '</td>' +
          '<td class="tc num">' + row.leave + '</td>' +
          '<td class="tc num">' + row.absent + '</td>' +
          '<td class="tc num">' + row.truant + '</td>' +
          '<td class="tr num ' + pctCls + '">' + pctText + '</td>' +
          '<td class="tc ' + pctCls + '">' + statusText + '</td>' +
          '</tr>';
      });
    }
    tbody += '</tbody>';
    var sumTable = $('summary-table');
    sumTable.className = 'data-table ' + (includeMatrix ? 'is-matrix-view' : 'is-compact-view');
    sumTable.innerHTML = thead + tbody;
  }

  function renderSummaryLogTable(summary) {
    var periodMap = {};
    (appState.periods || []).forEach(function (p) { periodMap[Number(p.number)] = p.start + '-' + p.end; });

    var thead = '<thead><tr>' +
      '<th class="tc">ครั้งที่</th><th>วันที่</th><th class="tc">คาบ</th><th class="tc">เวลา</th>' +
      '<th class="tc">มา</th><th class="tc">กิจกรรม</th><th class="tc">ลา</th><th class="tc">ขาด</th><th class="tc">โดดเรียน</th>' +
      '<th class="tr">ร้อยละ</th><th>หัวข้อที่สอน</th><th class="tc">จัดการ</th></tr></thead>';

    var tbody = '<tbody>';
    if (summary.sessions.length === 0) {
      tbody += '<tr><td colspan="12" class="tc" style="padding:24px;">ยังไม่มีบันทึกการเช็คชื่อในรายวิชานี้</td></tr>';
    } else {
      summary.sessions.forEach(function (ses, idx) {
        var rawSes = Core.findSession(appState, ui.sumCourseId, ses.date, ses.periodNumber);
        var retroNote = rawSes && rawSes.isRetroactive
          ? ' (ย้อนหลัง' + (rawSes.retroReason ? ': ' + rawSes.retroReason : '') + ')'
          : '';
        tbody += '<tr>' +
          '<td class="tc num">' + (idx + 1) + '</td>' +
          '<td>' + escapeHtml(ses.dayShort + ' ' + ses.dateShort) + '</td>' +
          '<td class="tc num">' + ses.periodNumber + '</td>' +
          '<td class="tc num">' + escapeHtml(periodMap[ses.periodNumber] || '-') + '</td>' +
          '<td class="tc num">' + ses.present + '</td>' +
          '<td class="tc num">' + ses.activity + '</td>' +
          '<td class="tc num">' + ses.leave + '</td>' +
          '<td class="tc num">' + ses.absent + '</td>' +
          '<td class="tc num">' + ses.truant + '</td>' +
          '<td class="tr num">' + ses.attendancePct.toFixed(1) + '%</td>' +
          '<td>' + escapeHtml((ses.topic || '-') + retroNote) + '</td>' +
          '<td class="tc"><button type="button" class="btn btn-sm btn-secondary ses-header-btn" data-date="' + ses.date + '" data-period="' + ses.periodNumber + '">แก้ไข</button></td>' +
          '</tr>';
      });
    }
    tbody += '</tbody>';
    var sumTable = $('summary-table');
    sumTable.className = 'data-table is-log-view';
    sumTable.innerHTML = thead + tbody;
  }

  /* ==================== TAB 4: SETUP ==================== */
  function switchSetupSubtab(subtabName) {
    ui.setupSubtab = subtabName;
    document.querySelectorAll('.subnav-btn').forEach(function (btn) {
      btn.classList.toggle('is-active', btn.dataset.subtab === subtabName);
    });
    document.querySelectorAll('.subtab-panel').forEach(function (panel) {
      panel.classList.toggle('is-active', panel.id === 'subtab-' + subtabName);
    });
    if (subtabName === 'admin') {
      refreshTeacherAccounts();
    } else {
      renderSetup();
    }
  }

  async function refreshTeacherAccounts() {
    if (!currentSession || currentSession.role !== 'admin') return;
    try {
      ui.teacherList = await DB.listTeacherAccounts();
      renderIssuedCodesTable();
    } catch (err) {
      showToast('โหลดรายชื่อครูไม่สำเร็จ: ' + err.message);
    }
  }

  function renderSetup() {
    ensureSelectedCourses();

    if (ui.setupSubtab === 'courses') {
      var courses = appState.courses || [];
      var cHtml = '<thead><tr><th>รหัส</th><th>รายวิชา</th><th>ชั้น</th><th>ห้อง</th><th class="tc">นักเรียน</th><th class="tc">จัดการ</th></tr></thead><tbody>';
      if (courses.length === 0) {
        cHtml += '<tr><td colspan="6" class="tc" style="padding:18px;">ยังไม่มีรายวิชา</td></tr>';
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
            '</td></tr>';
        });
      }
      cHtml += '</tbody>';
      $('courses-table').innerHTML = cHtml;

      populateCourseSelect($('setup-student-course'), ui.setupCourseId);
      var students = Core.getCourseStudents(appState, ui.setupCourseId);
      var sHtml = '<thead><tr><th class="tc">เลขที่</th><th class="tc">รหัส</th><th>ชื่อ-นามสกุล</th><th class="tc">จัดการ</th></tr></thead><tbody>';
      if (!ui.setupCourseId || students.length === 0) {
        sHtml += '<tr><td colspan="4" class="tc" style="padding:18px;">ยังไม่มีรายชื่อนักเรียน</td></tr>';
      } else {
        students.forEach(function (st) {
          sHtml += '<tr>' +
            '<td class="tc num">' + st.no + '</td>' +
            '<td class="tc num">' + escapeHtml(st.studentCode || '-') + '</td>' +
            '<td>' + escapeHtml(st.fullName) + '</td>' +
            '<td class="tc">' +
              '<button type="button" class="btn btn-sm btn-secondary btn-edit-student" data-id="' + escapeHtml(st.id) + '">แก้ไข</button> ' +
              '<button type="button" class="btn btn-sm btn-danger-outline btn-del-student" data-id="' + escapeHtml(st.id) + '">ลบ</button>' +
            '</td></tr>';
        });
      }
      sHtml += '</tbody>';
      $('students-table').innerHTML = sHtml;
    } else if (ui.setupSubtab === 'timetable') {
      renderSetupTimetableEditor();
      var periods = appState.periods || [];
      var lunchAfter = Number(appState.settings.lunchAfterPeriod) || 4;
      var lunchRange = getLunchTimeLabel(periods, lunchAfter);
      var hasAfterLunch = periods.some(function (p) { return Number(p.number) > lunchAfter; });
      var pHtml = '<thead><tr><th class="tc">คาบที่</th><th>เวลาเริ่ม</th><th>เวลาสิ้นสุด</th></tr></thead><tbody>';
      periods.forEach(function (p) {
        pHtml += '<tr>' +
          '<td class="tc num">คาบ ' + p.number + '</td>' +
          '<td><input type="text" class="input input-sm period-start-input" data-period="' + p.number + '" value="' + escapeHtml(p.start) + '"></td>' +
          '<td><input type="text" class="input input-sm period-end-input" data-period="' + p.number + '" value="' + escapeHtml(p.end) + '"></td>' +
          '</tr>';
        if (hasAfterLunch && Number(p.number) === lunchAfter) {
          pHtml += '<tr class="period-lunch-row"><td colspan="3" class="tc">พักกลางวัน (' + escapeHtml(lunchRange) + ')</td></tr>';
        }
      });
      pHtml += '</tbody>';
      $('periods-table').innerHTML = pHtml;
      var addBtn = $('btn-add-period');
      var remBtn = $('btn-remove-period');
      if (addBtn) addBtn.disabled = periods.length >= 12;
      if (remBtn) remBtn.disabled = periods.length <= 1;
    } else if (ui.setupSubtab === 'school') {
      var cfg = appState.settings;
      $('set-school').value = cfg.schoolName || '';
      $('set-teacher').value = cfg.teacherName || '';
      $('set-semester').value = cfg.semester || '';
      $('set-year').value = cfg.academicYear || '';
      $('set-start-date').value = cfg.attendanceStartDate || '';
      $('set-min-pct').value = cfg.minAttendancePct != null ? cfg.minAttendancePct : 80;
      $('set-activity-present').checked = cfg.countActivityAsPresent !== false;
      $('set-leave-present').checked = !!cfg.countLeaveAsPresent;
    } else if (ui.setupSubtab === 'admin') {
      renderIssuedCodesTable();
    }
  }

  function renderSetupTimetableEditor() {
    var periods = appState.periods || [];
    var lunchAfter = Number(appState.settings.lunchAfterPeriod) || 4;
    var lunchRange = getLunchTimeLabel(periods, lunchAfter);
    var moveInfo = (ui.moveSlot && ui.moveSlot.context === 'setup') ? ui.moveSlot : null;
    var banner = $('setup-move-banner');
    if (banner) {
      if (moveInfo) {
        var srcSlot = Core.getTimetableSlot(appState, moveInfo.fromDow, moveInfo.fromPeriod);
        var srcCourse = srcSlot ? Core.getCourseById(appState, srcSlot.courseId) : null;
        var srcLabel = srcCourse ? (srcCourse.name + ' (' + srcCourse.classroom + ')') : 'คาบเรียน';
        $('setup-move-banner-text').textContent =
          'กำลังย้าย: ' + srcLabel + ' จากวัน' + Core.THAI_DAYS[moveInfo.fromDow] + ' คาบ ' + moveInfo.fromPeriod + ' — แตะช่องที่ต้องการวางหรือสลับ';
        banner.classList.remove('is-hidden');
      } else {
        banner.classList.add('is-hidden');
      }
    }

    var thead = '<thead><tr><th class="tt-day-col">วัน</th>';
    periods.forEach(function (p) {
      thead += '<th>คาบ ' + p.number + '<span class="tt-time">' + escapeHtml(p.start) + '-' + escapeHtml(p.end) + '</span></th>';
      if (Number(p.number) === lunchAfter) thead += '<th class="tt-lunch-col">พัก</th>';
    });
    thead += '</tr></thead>';

    var tbody = '<tbody>';
    for (var dow = 1; dow <= 5; dow++) {
      tbody += '<tr><td class="tt-day-col"><span class="tt-day-name">' + escapeHtml(Core.THAI_DAYS[dow]) + '</span></td>';
      periods.forEach(function (p) {
        var slot = Core.getTimetableSlot(appState, dow, p.number);
        var course = slot ? Core.getCourseById(appState, slot.courseId) : null;
        var isMoveSource = Boolean(moveInfo && moveInfo.fromDow === dow && moveInfo.fromPeriod === Number(p.number));
        if (course) {
          var moveCls = moveInfo ? (isMoveSource ? ' is-move-source' : ' is-move-target') : '';
          var subTxt = moveInfo ? (isMoveSource ? 'ต้นทาง' : 'แตะเพื่อสลับ') : 'คลิกแก้ไข · กดค้างย้าย/ลบ';
          tbody += '<td data-dow="' + dow + '" data-period="' + p.number + '">' +
            '<button type="button" class="tt-slot-card is-clickable' + moveCls + '" ' +
            (moveInfo ? '' : 'draggable="true" ') +
            'data-has-course="1" data-dow="' + dow + '" data-period="' + p.number + '">' +
            '<div class="tt-course-code">' + escapeHtml(course.code) + ' · ' + escapeHtml(course.classroom) + '</div>' +
            '<div class="tt-course-name">' + escapeHtml(course.name) + '</div>' +
            '<div class="tt-slot-status" style="color:var(--text-muted);">' + escapeHtml(subTxt) + '</div>' +
          '</button></td>';
        } else {
          if (moveInfo) {
            tbody += '<td data-dow="' + dow + '" data-period="' + p.number + '">' +
              '<button type="button" class="tt-drop-target" data-dow="' + dow + '" data-period="' + p.number + '">วางที่นี่</button></td>';
          } else {
            tbody += '<td data-dow="' + dow + '" data-period="' + p.number + '">' +
              '<button type="button" class="tt-slot-card is-future is-clickable" data-has-course="0" data-dow="' + dow + '" data-period="' + p.number + '">' +
              '<div class="tt-course-room" style="margin:auto;">+ กำหนดวิชา</div>' +
            '</button></td>';
          }
        }
        if (Number(p.number) === lunchAfter && dow === 1) {
          tbody += '<td class="tt-lunch-col" rowspan="5">พักกลางวัน ' + escapeHtml(lunchRange) + '</td>';
        }
      });
      tbody += '</tr>';
    }
    tbody += '</tbody>';
    $('setup-timetable-table').innerHTML = thead + tbody;
    renderMobileSetupTimetable(periods);
  }

  function renderMobileSetupTimetable(periods) {
    var pillsEl = $('mobile-setup-day-pills');
    var listEl = $('mobile-setup-tt-list');
    if (!pillsEl || !listEl) return;

    var moveInfo = (ui.moveSlot && ui.moveSlot.context === 'setup') ? ui.moveSlot : null;

    var pillsHtml = '';
    for (var d = 1; d <= 5; d++) {
      var active = d === ui.mobileSetupDay ? ' is-active' : '';
      pillsHtml += '<button type="button" class="mobile-day-pill' + active + '" data-dow="' + d + '">' +
        escapeHtml(Core.THAI_DAYS_SHORT[d]) +
      '</button>';
    }
    pillsEl.innerHTML = pillsHtml;

    var lunchAfter = Number(appState.settings.lunchAfterPeriod) || 4;
    var lunchRange = getLunchTimeLabel(periods, lunchAfter);
    var hasAfterLunch = periods.some(function (p) { return Number(p.number) > lunchAfter; });
    var listHtml = '';
    periods.forEach(function (p) {
      var slot = Core.getTimetableSlot(appState, ui.mobileSetupDay, p.number);
      var course = slot ? Core.getCourseById(appState, slot.courseId) : null;
      var isMoveSource = Boolean(moveInfo && moveInfo.fromDow === ui.mobileSetupDay && moveInfo.fromPeriod === Number(p.number));
      if (course) {
        var moveCls = moveInfo ? (isMoveSource ? ' is-move-source' : ' is-move-target') : '';
        var subLabel = moveInfo ? (isMoveSource ? 'ต้นทาง' : 'แตะสลับ') : 'แก้ไข';
        listHtml += '<button type="button" class="mobile-tt-card is-clickable' + moveCls + '" data-has-course="1" data-dow="' + ui.mobileSetupDay + '" data-period="' + p.number + '">' +
          '<div>' +
            '<div class="tt-course-code">คาบ ' + p.number + ' (' + escapeHtml(p.start) + '-' + escapeHtml(p.end) + ')</div>' +
            '<div class="tt-course-name">' + escapeHtml(course.code + ' ' + course.name + ' (' + course.classroom + ')') + '</div>' +
          '</div>' +
          '<div class="tt-slot-status" style="color:var(--text-muted);">' + escapeHtml(subLabel) + '</div>' +
        '</button>';
      } else {
        var emptyCls = moveInfo ? ' is-empty-target' : ' is-future is-clickable';
        var emptyLabel = moveInfo ? 'วางที่นี่' : '+ กำหนด';
        listHtml += '<button type="button" class="mobile-tt-card' + emptyCls + '" data-has-course="0" data-dow="' + ui.mobileSetupDay + '" data-period="' + p.number + '">' +
          '<div>' +
            '<div class="tt-course-code">คาบ ' + p.number + ' (' + escapeHtml(p.start) + '-' + escapeHtml(p.end) + ')</div>' +
            '<div class="tt-course-room">ว่าง</div>' +
          '</div>' +
          '<div class="tt-slot-status" style="color:' + (moveInfo ? '#1d4ed8' : 'var(--accent)') + ';">' + emptyLabel + '</div>' +
        '</button>';
      }
      if (hasAfterLunch && Number(p.number) === lunchAfter) {
        listHtml += '<div class="mobile-lunch-divider">พักกลางวัน ' + escapeHtml(lunchRange) + '</div>';
      }
    });
    listEl.innerHTML = listHtml;
  }

  function renderIssuedCodesTable() {
    var list = ui.teacherList || [];
    var html = '<thead><tr><th>อีเมล / ชื่อ</th><th class="tc">สถานะ</th><th class="tc">จัดการ</th></tr></thead><tbody>';
    if (list.length === 0) {
      html += '<tr><td colspan="3" class="tc" style="padding:18px;">กำลังโหลดข้อมูล...</td></tr>';
    } else {
      list.forEach(function (item) {
        var isSelf = currentSession && item.id === currentSession.userId;
        var statusTxt = item.is_active ? 'ใช้งานปกติ' : 'ระงับสิทธิ์';
        var statusCls = item.is_active ? 'pct-pass' : 'pct-fail';
        html += '<tr>' +
          '<td><div><strong>' + escapeHtml(item.email) + '</strong></div>' +
          (item.display_name ? '<div class="retro-item-sub">' + escapeHtml(item.display_name) + '</div>' : '') +
          '</td>' +
          '<td class="tc ' + statusCls + '">' + statusTxt + '</td>' +
          '<td class="tc">' +
            (isSelf
              ? '<span class="retro-item-sub">ผู้ดูแลระบบ (บัญชีของคุณ)</span>'
              : '<button type="button" class="btn btn-sm btn-secondary btn-reissue-teacher" data-email="' + escapeHtml(item.email) + '" data-name="' + escapeHtml(item.display_name || '') + '">ออกรหัสใหม่</button> ' +
                '<button type="button" class="btn btn-sm ' + (item.is_active ? 'btn-danger-outline' : 'btn-secondary') + ' btn-toggle-teacher" data-id="' + escapeHtml(item.id) + '" data-next="' + (item.is_active ? '0' : '1') + '">' + (item.is_active ? 'ระงับ' : 'เปิดใช้') + '</button>'
            ) +
          '</td>' +
          '</tr>';
      });
    }
    html += '</tbody>';
    $('issued-codes-table').innerHTML = html;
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

  function openStartDateModal() {
    var today = Core.getTodayISO();
    var tomorrow = Core.addDaysISO(today, 1);
    var nextMonday = Core.addDaysISO(Core.getWeekMonday(today), 7);
    var currentStart = Core.getAttendanceStartDate(appState);

    function formatPreview(iso) {
      if (!iso || !Core.parseDateLocal(iso)) {
        return 'ยังไม่กำหนด (นับตามตารางสอนปกติ)';
      }
      return 'เริ่มเช็คชื่อตั้งแต่วัน' + Core.formatThaiDateFull(iso) + ' เป็นต้นไป';
    }

    openModal('กำหนดวันเริ่มเช็คชื่อ',
      '<form id="start-date-form" class="form-stack">' +
        '<p class="section-desc" style="margin-bottom:0;">เลือกวันที่ต้องการเริ่มเช็คชื่อ ระบบจะไม่แสดงสีแดงและไม่นับค้างเช็คในวันก่อนหน้าวันที่กำหนด</p>' +
        '<div class="field">' +
          '<label for="modal-start-date-input">วันที่เริ่มเช็คชื่อ</label>' +
          '<input type="date" id="modal-start-date-input" class="input" value="' + escapeHtml(currentStart) + '">' +
        '</div>' +
        '<div id="modal-start-date-preview" class="start-date-preview">' + escapeHtml(formatPreview(currentStart)) + '</div>' +
        '<div class="quick-date-row">' +
          '<button type="button" class="btn btn-sm btn-secondary btn-quick-start" data-date="' + today + '">เริ่มวันนี้</button>' +
          '<button type="button" class="btn btn-sm btn-secondary btn-quick-start" data-date="' + tomorrow + '">พรุ่งนี้</button>' +
          '<button type="button" class="btn btn-sm btn-secondary btn-quick-start" data-date="' + nextMonday + '">จันทร์หน้า</button>' +
          '<button type="button" class="btn btn-sm btn-ghost btn-quick-start" data-date="">ไม่จำกัด</button>' +
        '</div>' +
        '<div class="form-actions">' +
          '<button type="submit" class="btn btn-primary">บันทึกวันเริ่มเช็คชื่อ</button>' +
        '</div>' +
      '</form>'
    );

    var inp = $('modal-start-date-input');
    var preview = $('modal-start-date-preview');
    function updatePreview() {
      preview.textContent = formatPreview(inp.value.trim());
    }
    inp.addEventListener('input', updatePreview);
    inp.addEventListener('change', updatePreview);

    document.querySelectorAll('.btn-quick-start').forEach(function (btn) {
      btn.addEventListener('click', function () {
        inp.value = btn.dataset.date || '';
        updatePreview();
      });
    });

    $('start-date-form').addEventListener('submit', async function (e) {
      e.preventDefault();
      var nextVal = inp.value.trim();
      if (nextVal && !Core.parseDateLocal(nextVal)) {
        showToast('รูปแบบวันที่ไม่ถูกต้อง');
        return;
      }
      appState.settings.attendanceStartDate = nextVal;
      var msg = nextVal
        ? ('บันทึกวันเริ่มเช็คชื่อเป็น ' + Core.formatThaiDateShort(nextVal) + ' แล้ว')
        : 'ยกเลิกการจำกัดวันเริ่มเช็คชื่อแล้ว';
      await runDbTask(function () { return DB.saveSettings(currentSession.userId, appState.settings, appState.periods); }, msg);
      if (nextVal) {
        ui.timetableMonday = Core.getWeekMonday(nextVal);
        var dow = Core.getDayOfWeek(nextVal);
        if (dow >= 1 && dow <= 5) ui.mobileDayOfWeek = dow;
      }
      closeModal();
      renderAll();
    });
  }

  function openSlotQuickActionModal(dayOfWeek, periodNumber, dateISO, context) {
    var dow = Number(dayOfWeek);
    var period = Number(periodNumber);
    var slot = Core.getTimetableSlot(appState, dow, period);
    if (!slot) return;
    var course = Core.getCourseById(appState, slot.courseId);
    if (!course) return;

    var periods = appState.periods || [];
    var curP = periods.find(function (p) { return Number(p.number) === period; });
    var timeLabel = curP ? (curP.start + '-' + curP.end) : '';
    var session = dateISO ? Core.findSession(appState, course.id, dateISO, period) : null;
    var sessionTagHtml = '';
    if (session) {
      var roster = Core.getCourseStudents(appState, course.id);
      var tally = Core.calculateSessionTally(session.records, roster, appState.settings);
      sessionTagHtml = '<div class="slot-action-session-tag">เช็คชื่อวันที่ ' + escapeHtml(Core.formatThaiDateShort(dateISO)) + ' แล้ว (' + tally.attended + '/' + tally.total + ' คน)</div>';
    }

    var dayOpts = '';
    for (var d = 1; d <= 5; d++) {
      dayOpts += '<option value="' + d + '"' + (d === dow ? ' selected' : '') + '>วัน' + escapeHtml(Core.THAI_DAYS[d]) + '</option>';
    }
    var periodOpts = periods.map(function (p) {
      return '<option value="' + p.number + '"' + (Number(p.number) === period ? ' selected' : '') + '>คาบ ' + p.number + ' (' + escapeHtml(p.start + '-' + p.end) + ')</option>';
    }).join('');

    var courseTitle = (course.code ? course.code + ' ' : '') + course.name + ' (' + course.classroom + ')';

    openModal('ย้าย / ลบคาบเรียน',
      '<div class="form-stack">' +
        '<div class="slot-action-summary">' +
          '<div class="slot-action-title">' + escapeHtml(courseTitle) + '</div>' +
          '<div class="slot-action-meta">วัน' + escapeHtml(Core.THAI_DAYS[dow]) + ' คาบที่ ' + period + (timeLabel ? (' (' + escapeHtml(timeLabel) + ')') : '') + (dateISO ? (' · ' + escapeHtml(Core.formatThaiDateShort(dateISO))) : '') + '</div>' +
          sessionTagHtml +
        '</div>' +

        '<form id="slot-move-form" class="form-stack">' +
          '<button type="button" id="btn-pick-move-on-grid" class="btn btn-secondary btn-block">แตะเลือกช่องปลายทางบนตาราง</button>' +
          '<div class="form-row-2">' +
            '<div class="field"><label for="move-to-dow">ย้ายไปวัน</label><select id="move-to-dow" class="input">' + dayOpts + '</select></div>' +
            '<div class="field"><label for="move-to-period">คาบที่</label><select id="move-to-period" class="input">' + periodOpts + '</select></div>' +
          '</div>' +
          '<div id="move-dest-preview" class="start-date-preview"></div>' +
          (session
            ? '<div id="move-session-wrap" class="roster-auto-box">' +
                '<label class="checkbox-label"><input type="checkbox" id="move-also-session" checked><span id="move-also-session-label">ย้ายบันทึกเช็คชื่อวันที่ ' + escapeHtml(Core.formatThaiDateShort(dateISO)) + ' ไปคาบใหม่ด้วย (ข้อมูล นร. ไม่หาย)</span></label>' +
              '</div>'
            : '') +
          '<div class="form-actions"><button type="submit" class="btn btn-primary" id="btn-confirm-move-slot">ย้ายคาบเรียน</button></div>' +
        '</form>' +

        '<div class="slot-action-divider"></div>' +

        '<div class="slot-action-danger">' +
          '<div class="slot-action-danger-title">ลบคาบเรียนนี้</div>' +
          (session
            ? '<label class="checkbox-label"><input type="checkbox" id="delete-slot-also-session" checked><span>ลบข้อมูลเช็คชื่อวันที่ ' + escapeHtml(Core.formatThaiDateShort(dateISO)) + ' ที่เช็คไปแล้วด้วย</span></label>'
            : '<div class="retro-item-sub">ลบคาบนี้ออกจากตารางสอนประจำสัปดาห์ (ประวัติเช็คชื่อวันอื่นยังคงอยู่ในสรุปเวลาเรียน)</div>') +
          '<button type="button" id="btn-confirm-delete-slot" class="btn btn-danger-solid btn-block">' +
            (session ? ('ลบคาบเรียน + ข้อมูลเช็คชื่อวันที่ ' + escapeHtml(Core.formatThaiDateShort(dateISO))) : 'ลบคาบนี้ออกจากตารางสอน') +
          '</button>' +
        '</div>' +
      '</div>'
    );

    var dowSel = $('move-to-dow');
    var perSel = $('move-to-period');
    var destPreview = $('move-dest-preview');
    var moveBtn = $('btn-confirm-move-slot');
    var moveSesCheckbox = $('move-also-session');
    var moveSesLabel = $('move-also-session-label');

    function updateMovePreview() {
      var tDow = Number(dowSel.value);
      var tPer = Number(perSel.value);
      if (tDow === dow && tPer === period) {
        destPreview.textContent = 'เลือกวันหรือคาบปลายทางที่ต่างจากเดิมเพื่อย้าย';
        moveBtn.disabled = true;
        moveBtn.textContent = 'ย้ายคาบเรียน';
        return;
      }
      moveBtn.disabled = false;
      var destSlot = Core.getTimetableSlot(appState, tDow, tPer);
      var destCourse = destSlot ? Core.getCourseById(appState, destSlot.courseId) : null;
      if (destCourse) {
        destPreview.textContent = 'ปลายทางมีวิชา ' + destCourse.name + ' (' + destCourse.classroom + ') อยู่ — ระบบจะสลับที่กัน';
        moveBtn.textContent = 'สลับคาบเรียน';
      } else {
        destPreview.textContent = 'ช่องปลายทางว่าง — ย้ายไปวัน' + Core.THAI_DAYS[tDow] + ' คาบที่ ' + tPer + ' ได้เลย';
        moveBtn.textContent = 'ย้ายคาบเรียน';
      }

      if (session && moveSesCheckbox && moveSesLabel) {
        var targetDate = Core.addDaysISO(Core.getWeekMonday(dateISO), tDow - 1);
        var today = Core.getTodayISO();
        if (targetDate > today) {
          moveSesCheckbox.checked = false;
          moveSesCheckbox.disabled = true;
          moveSesLabel.textContent = 'วันที่ปลายทาง (' + Core.formatThaiDateShort(targetDate) + ') ยังไม่ถึง จึงย้ายเฉพาะตารางสอนและเก็บบันทึกเช็คชื่อเดิมไว้';
        } else {
          moveSesCheckbox.disabled = false;
          moveSesLabel.textContent = 'ย้ายบันทึกเช็คชื่อวันที่ ' + Core.formatThaiDateShort(dateISO) + ' ไปยังวัน' + Core.THAI_DAYS[tDow] + 'ที่ ' + Core.formatThaiDateShort(targetDate) + ' คาบ ' + tPer + ' ด้วย';
        }
      }
    }

    dowSel.addEventListener('change', updateMovePreview);
    perSel.addEventListener('change', updateMovePreview);
    updateMovePreview();

    $('btn-pick-move-on-grid').addEventListener('click', function () {
      var moveSesFlag = moveSesCheckbox ? moveSesCheckbox.checked : true;
      closeModal();
      startMoveMode(context || 'timetable', dow, period, dateISO || '', moveSesFlag);
    });

    $('slot-move-form').addEventListener('submit', async function (e) {
      e.preventDefault();
      var tDow = Number(dowSel.value);
      var tPer = Number(perSel.value);
      if (tDow === dow && tPer === period) return;
      var moveSesFlag = Boolean(session && moveSesCheckbox && moveSesCheckbox.checked);
      closeModal();
      await performMoveOrSwap(dow, period, tDow, tPer, {
        moveSession: moveSesFlag,
        fromDate: dateISO || ''
      });
    });

    var delSesChk = $('delete-slot-also-session');
    var delBtn = $('btn-confirm-delete-slot');
    if (delSesChk && delBtn) {
      delSesChk.addEventListener('change', function () {
        delBtn.textContent = delSesChk.checked
          ? ('ลบคาบเรียน + ข้อมูลเช็คชื่อวันที่ ' + Core.formatThaiDateShort(dateISO))
          : 'ลบเฉพาะช่องออกจากตารางสอน (เก็บประวัติเช็คชื่อเดิม)';
      });
    }

    delBtn.addEventListener('click', async function () {
      var alsoDelSes = Boolean(session && delSesChk && delSesChk.checked);
      var confirmText = alsoDelSes
        ? ('ยืนยันลบคาบ ' + courseTitle + ' (วัน' + Core.THAI_DAYS[dow] + ' คาบ ' + period + ') พร้อมลบข้อมูลเช็คชื่อวันที่ ' + Core.formatThaiDateShort(dateISO) + ' ใช่หรือไม่?')
        : ('ยืนยันลบคาบ ' + courseTitle + ' (วัน' + Core.THAI_DAYS[dow] + ' คาบ ' + period + ') ออกจากตารางสอนใช่หรือไม่?');
      if (!confirm(confirmText)) return;
      closeModal();
      await performDeleteSlot(dow, period, dateISO || '', alsoDelSes);
    });
  }

  function openTimetableSlotModal(dayOfWeek, periodNumber) {
    var courses = appState.courses || [];
    var groups = getSchoolClassroomGroups();
    var currentSlot = Core.getTimetableSlot(appState, dayOfWeek, periodNumber);
    var dayName = Core.THAI_DAYS[dayOfWeek];
    var defaultMode = (courses.length === 0 && groups.length > 0) ? 'new_room' : 'existing';

    if (courses.length === 0 && groups.length === 0) {
      openCourseModal(null);
      showToast('กรุณาเพิ่มรายวิชาก่อนจัดตารางสอน');
      return;
    }

    var optionsHtml = '<option value="">-- ว่าง (ลบรายวิชาออกจากคาบนี้) --</option>' +
      courses.map(function (c) {
        var sel = currentSlot && currentSlot.courseId === c.id ? ' selected' : '';
        var cnt = Core.getCourseStudents(appState, c.id).length;
        var prefix = c.code ? (c.code + ' ') : '';
        return '<option value="' + escapeHtml(c.id) + '"' + sel + '>' +
          escapeHtml(prefix + c.name + ' (' + c.classroom + ') · ' + cnt + ' คน') +
          '</option>';
      }).join('');

    var roomOptionsHtml = groups.map(function (g) {
      return '<option value="' + escapeHtml(g.classroom) + '">' + escapeHtml(g.classroom + ' (' + g.students.length + ' คน)') + '</option>';
    }).join('') + '<option value="__custom__">-- พิมพ์ชื่อห้องเรียนเอง --</option>';

    var switcherHtml = groups.length > 0
      ? '<div class="modal-mode-tabs">' +
          '<button type="button" class="modal-mode-btn' + (defaultMode === 'existing' ? ' is-active' : '') + '" data-mode="existing"' + (courses.length === 0 ? ' disabled' : '') + '>รายวิชาที่มีอยู่ (' + courses.length + ')</button>' +
          '<button type="button" class="modal-mode-btn' + (defaultMode === 'new_room' ? ' is-active' : '') + '" data-mode="new_room">+ เลือกห้องใหม่ (ดึงชื่อ นร.)</button>' +
        '</div>'
      : '';

    var firstRoom = groups.length > 0 ? groups[0] : null;
    var firstRoomHint = firstRoom
      ? ('ดึงรายชื่อนักเรียนห้อง ' + firstRoom.classroom + ' (' + firstRoom.students.length + ' คน) เข้าวิชานี้อัตโนมัติ')
      : '';

    openModal('กำหนดตารางสอน: วัน' + dayName + ' คาบที่ ' + periodNumber,
      '<form id="tt-slot-form" class="form-stack">' +
        switcherHtml +
        '<div id="tt-mode-existing" class="form-stack' + (defaultMode !== 'existing' ? ' is-hidden' : '') + '">' +
          '<div class="field"><label for="tt-slot-course">รายวิชา / ชั้นเรียน</label><select id="tt-slot-course" class="input">' + optionsHtml + '</select></div>' +
        '</div>' +
        (groups.length > 0
          ? '<div id="tt-mode-new-room" class="form-stack' + (defaultMode !== 'new_room' ? ' is-hidden' : '') + '">' +
              '<div class="field"><label for="tt-new-room">เลือกห้องเรียน (มีรายชื่อพร้อมเช็ค)</label><select id="tt-new-room" class="input">' + roomOptionsHtml + '</select></div>' +
              '<div id="tt-new-room-custom-wrap" class="field is-hidden"><label for="tt-new-room-custom">ระบุชื่อชั้นเรียน</label><input type="text" id="tt-new-room-custom" class="input" placeholder="เช่น ม.1/3 หรือ ชุมนุม"></div>' +
              '<div class="field"><label for="tt-new-name">ชื่อรายวิชา</label><input type="text" id="tt-new-name" class="input" placeholder="เช่น วิทยาศาสตร์พื้นฐาน"></div>' +
              '<div class="form-row-2">' +
                '<div class="field"><label for="tt-new-code">รหัสวิชา (ไม่บังคับ)</label><input type="text" id="tt-new-code" class="input" placeholder="เช่น ว21102"></div>' +
                '<div class="field"><label for="tt-new-building">ห้องเรียน / อาคาร (ไม่บังคับ)</label><input type="text" id="tt-new-building" class="input" placeholder="เช่น 121"></div>' +
              '</div>' +
              '<div id="tt-new-roster-box" class="roster-auto-box">' +
                '<label class="checkbox-label"><input type="checkbox" id="tt-new-auto-roster" checked><span id="tt-new-roster-label">' + escapeHtml(firstRoomHint) + '</span></label>' +
              '</div>' +
            '</div>'
          : '') +
        '<div class="field"><label for="tt-slot-note">หมายเหตุประจำคาบ (ถ้ามี)</label><input type="text" id="tt-slot-note" class="input" value="' + escapeHtml(currentSlot ? currentSlot.note : '') + '"></div>' +
        '<div class="form-actions">' +
          (currentSlot ? '<button type="button" class="btn btn-secondary" id="btn-tt-modal-move-delete">ย้าย / ลบคาบนี้</button>' : '') +
          '<button type="submit" class="btn btn-primary" id="tt-slot-submit-btn">' + (defaultMode === 'new_room' ? 'สร้างวิชา + ดึงชื่อ นร. และจัดลงคาบ' : 'บันทึก') + '</button>' +
        '</div>' +
      '</form>'
    );

    if ($('btn-tt-modal-move-delete')) {
      $('btn-tt-modal-move-delete').addEventListener('click', function () {
        openSlotQuickActionModal(dayOfWeek, periodNumber, '', 'setup');
      });
    }

    var activeMode = defaultMode;
    var modeBtns = document.querySelectorAll('.modal-mode-btn');
    modeBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (btn.disabled) return;
        activeMode = btn.dataset.mode;
        modeBtns.forEach(function (b) { b.classList.toggle('is-active', b.dataset.mode === activeMode); });
        $('tt-mode-existing').classList.toggle('is-hidden', activeMode !== 'existing');
        if ($('tt-mode-new-room')) $('tt-mode-new-room').classList.toggle('is-hidden', activeMode !== 'new_room');
        $('tt-slot-submit-btn').textContent = activeMode === 'new_room' ? 'สร้างวิชา + ดึงชื่อ นร. และจัดลงคาบ' : 'บันทึก';
      });
    });

    var newRoomSelect = $('tt-new-room');
    if (newRoomSelect) {
      newRoomSelect.addEventListener('change', function () {
        var val = newRoomSelect.value;
        var isCustom = val === '__custom__';
        $('tt-new-room-custom-wrap').classList.toggle('is-hidden', !isCustom);
        $('tt-new-roster-box').classList.toggle('is-hidden', isCustom);
        if (!isCustom) {
          var stList = Core.getStudentsForClassroom(schoolRoster, val);
          $('tt-new-roster-label').textContent = 'ดึงรายชื่อนักเรียนห้อง ' + val + ' (' + stList.length + ' คน) เข้าวิชานี้อัตโนมัติ';
        }
      });
    }

    $('tt-slot-form').addEventListener('submit', async function (e) {
      e.preventDefault();
      var note = $('tt-slot-note').value;

      if (activeMode === 'new_room') {
        var selRoom = $('tt-new-room').value;
        var classroom = selRoom === '__custom__' ? $('tt-new-room-custom').value.trim() : selRoom;
        var name = $('tt-new-name').value.trim();
        var code = $('tt-new-code').value.trim();
        var building = $('tt-new-building').value.trim();
        var autoImport = selRoom !== '__custom__' && $('tt-new-auto-roster').checked;

        if (!classroom) { showToast('กรุณาระบุชื่อชั้นเรียน'); return; }
        if (!name) { showToast('กรุณากรอกชื่อรายวิชา'); return; }

        var newCourse = { id: Core.createId(), code: code, name: name, classroom: classroom, room: building };
        var templateStudents = autoImport ? Core.getStudentsForClassroom(schoolRoster, classroom) : [];
        var newStudents = templateStudents.length > 0
          ? Core.buildMissingStudentsForCourse([], templateStudents, newCourse.id)
          : [];
        var slotObj = { id: Core.createId(), dayOfWeek: dayOfWeek, periodNumber: periodNumber, courseId: newCourse.id, note: note };

        var toastText = newStudents.length > 0
          ? ('เพิ่มวิชา ' + name + ' (' + classroom + ') พร้อมนักเรียน ' + newStudents.length + ' คน และจัดลงคาบแล้ว')
          : ('เพิ่มวิชา ' + name + ' (' + classroom + ') และจัดลงคาบแล้ว');

        await runDbTask(async function () {
          await DB.upsertCourse(currentSession.userId, newCourse);
          if (newStudents.length > 0) {
            await DB.insertStudentsBulk(currentSession.userId, newStudents);
          }
          await DB.upsertTimetableSlot(currentSession.userId, slotObj);
        }, toastText);

        appState.courses.push(newCourse);
        newStudents.forEach(function (st) { appState.students.push(st); });
        Core.upsertTimetableSlot(appState, slotObj);
        if (!ui.setupCourseId) ui.setupCourseId = newCourse.id;
        if (!ui.sumCourseId) ui.sumCourseId = newCourse.id;
        closeModal();
        renderAll();
        return;
      }

      var courseId = $('tt-slot-course').value;
      if (courseId) {
        var slot = Core.upsertTimetableSlot(appState, { dayOfWeek: dayOfWeek, periodNumber: periodNumber, courseId: courseId, note: note });
        await runDbTask(function () { return DB.upsertTimetableSlot(currentSession.userId, slot); }, 'บันทึกตารางสอนลงฐานข้อมูลแล้ว');
      } else {
        Core.removeTimetableSlot(appState, dayOfWeek, periodNumber);
        await runDbTask(function () { return DB.deleteTimetableSlot(currentSession.userId, dayOfWeek, periodNumber); }, 'ลบรายวิชาออกจากคาบเรียนแล้ว');
      }
      closeModal();
      renderSetup();
      renderHeader();
    });
  }

  function openCourseModal(course) {
    var isEdit = !!course;
    var groups = getSchoolClassroomGroups();
    var hasGroups = groups.length > 0;
    var matchedGroup = isEdit
      ? groups.find(function (g) { return g.classroom === String(course.classroom || '').trim(); })
      : (hasGroups ? groups[0] : null);
    var useCustomInitially = !hasGroups || (isEdit && !matchedGroup);

    var classFieldHtml;
    if (hasGroups) {
      var roomOpts = groups.map(function (g) {
        var sel = !useCustomInitially && matchedGroup && matchedGroup.classroom === g.classroom ? ' selected' : '';
        return '<option value="' + escapeHtml(g.classroom) + '"' + sel + '>' + escapeHtml(g.classroom + ' (' + g.students.length + ' คน)') + '</option>';
      }).join('') + '<option value="__custom__"' + (useCustomInitially ? ' selected' : '') + '>-- พิมพ์ชื่อห้องเอง --</option>';

      classFieldHtml =
        '<div class="field"><label for="cf-class-select">ชั้นเรียน</label><select id="cf-class-select" class="input">' + roomOpts + '</select></div>';
    } else {
      classFieldHtml =
        '<div class="field"><label for="cf-class-custom">ชั้นเรียน</label><input id="cf-class-custom" class="input" required value="' + escapeHtml(isEdit ? course.classroom : '') + '" placeholder="เช่น ม.1/1"></div>';
    }

    var autoRosterHtml = (!isEdit && hasGroups)
      ? '<div id="cf-auto-roster-box" class="roster-auto-box' + (useCustomInitially ? ' is-hidden' : '') + '">' +
          '<label class="checkbox-label">' +
            '<input type="checkbox" id="cf-auto-roster" checked>' +
            '<span id="cf-auto-roster-label">ดึงรายชื่อนักเรียนห้อง ' + escapeHtml(matchedGroup.classroom) + ' (' + matchedGroup.students.length + ' คน) เข้าวิชานี้อัตโนมัติ</span>' +
          '</label>' +
        '</div>'
      : '';

    openModal(isEdit ? 'แก้ไขรายวิชา' : 'เพิ่มรายวิชาใหม่',
      '<form id="course-form" class="form-stack">' +
        '<div class="form-row-2">' +
          '<div class="field"><label for="cf-code">รหัสวิชา (ไม่บังคับ)</label><input id="cf-code" class="input" value="' + escapeHtml(isEdit ? course.code : '') + '" placeholder="เช่น ว21102"></div>' +
          classFieldHtml +
        '</div>' +
        (hasGroups
          ? '<div id="cf-class-custom-wrap" class="field' + (useCustomInitially ? '' : ' is-hidden') + '"><label for="cf-class-custom">ระบุชื่อชั้นเรียนเอง</label><input id="cf-class-custom" class="input" value="' + escapeHtml(useCustomInitially && isEdit ? course.classroom : '') + '" placeholder="เช่น ม.1/3 หรือ ชุมนุม"></div>'
          : '') +
        '<div class="field"><label for="cf-name">ชื่อรายวิชา</label><input id="cf-name" class="input" required value="' + escapeHtml(isEdit ? course.name : '') + '" placeholder="เช่น วิทยาศาสตร์พื้นฐาน"></div>' +
        '<div class="field"><label for="cf-room">ห้องเรียน / อาคาร (ไม่บังคับ)</label><input id="cf-room" class="input" value="' + escapeHtml(isEdit ? course.room : '') + '" placeholder="เช่น 121"></div>' +
        autoRosterHtml +
        '<div class="form-actions"><button type="submit" class="btn btn-primary">' + (isEdit ? 'บันทึก' : 'เพิ่มรายวิชา') + '</button></div>' +
      '</form>'
    );

    var classSelect = $('cf-class-select');
    if (classSelect) {
      classSelect.addEventListener('change', function () {
        var val = classSelect.value;
        var isCustom = val === '__custom__';
        if ($('cf-class-custom-wrap')) $('cf-class-custom-wrap').classList.toggle('is-hidden', !isCustom);
        if ($('cf-auto-roster-box')) {
          $('cf-auto-roster-box').classList.toggle('is-hidden', isCustom);
          if (!isCustom) {
            var stList = Core.getStudentsForClassroom(schoolRoster, val);
            $('cf-auto-roster-label').textContent = 'ดึงรายชื่อนักเรียนห้อง ' + val + ' (' + stList.length + ' คน) เข้าวิชานี้อัตโนมัติ';
          }
        }
      });
    }

    $('course-form').addEventListener('submit', async function (e) {
      e.preventDefault();
      var code = $('cf-code').value.trim();
      var classroom = classSelect
        ? (classSelect.value === '__custom__' ? $('cf-class-custom').value.trim() : classSelect.value)
        : $('cf-class-custom').value.trim();
      var name = $('cf-name').value.trim();
      var room = $('cf-room').value.trim();
      if (!classroom) { showToast('กรุณาระบุชั้นเรียน'); return; }
      if (!name) { showToast('กรุณากรอกชื่อรายวิชา'); return; }

      var target = course;
      var newStudents = [];
      if (isEdit) {
        target.code = code; target.classroom = classroom; target.name = name; target.room = room;
      } else {
        target = { id: Core.createId(), code: code, name: name, classroom: classroom, room: room };
        var shouldImport = classSelect && classSelect.value !== '__custom__' && $('cf-auto-roster') && $('cf-auto-roster').checked;
        if (shouldImport) {
          var tpl = Core.getStudentsForClassroom(schoolRoster, classroom);
          newStudents = Core.buildMissingStudentsForCourse([], tpl, target.id);
        }
      }

      var doneMsg = isEdit
        ? 'แก้ไขรายวิชาแล้ว'
        : (newStudents.length > 0 ? ('เพิ่มรายวิชาพร้อมนักเรียน ' + newStudents.length + ' คนแล้ว') : 'เพิ่มรายวิชาใหม่แล้ว');

      await runDbTask(async function () {
        await DB.upsertCourse(currentSession.userId, target);
        if (!isEdit && newStudents.length > 0) {
          await DB.insertStudentsBulk(currentSession.userId, newStudents);
        }
      }, doneMsg);

      if (!isEdit) {
        appState.courses.push(target);
        newStudents.forEach(function (st) { appState.students.push(st); });
        ui.setupCourseId = target.id;
        ui.sumCourseId = target.id;
      }
      closeModal();
      renderAll();
    });
  }

  function openImportSchoolRosterModal() {
    if (!ui.setupCourseId) { showToast('กรุณาสร้างรายวิชาก่อน'); return; }
    var groups = getSchoolClassroomGroups();
    if (groups.length === 0) {
      showToast('ยังไม่มีรายชื่อนักเรียนแยกห้องในฐานข้อมูล');
      return;
    }
    var course = Core.getCourseById(appState, ui.setupCourseId);
    var existingRoster = Core.getCourseStudents(appState, ui.setupCourseId);
    var matched = course
      ? groups.find(function (g) { return g.classroom === String(course.classroom || '').trim(); })
      : null;
    var defaultRoom = matched ? matched.classroom : groups[0].classroom;

    var optsHtml = groups.map(function (g) {
      var sel = g.classroom === defaultRoom ? ' selected' : '';
      return '<option value="' + escapeHtml(g.classroom) + '"' + sel + '>' + escapeHtml(g.classroom + ' (' + g.students.length + ' คน)') + '</option>';
    }).join('');

    openModal('ดึงรายชื่อนักเรียนจากฐานข้อมูลโรงเรียน',
      '<form id="import-roster-form" class="form-stack">' +
        '<p class="section-desc" style="margin-bottom:0;">นำเข้าสู่รายวิชา: <strong>' + escapeHtml((course.code ? course.code + ' ' : '') + course.name + ' (' + course.classroom + ')') + '</strong></p>' +
        '<div class="field"><label for="import-room-select">เลือกห้องเรียนที่ต้องการดึงรายชื่อ</label><select id="import-room-select" class="input">' + optsHtml + '</select></div>' +
        '<div id="import-room-preview" class="roster-preview-box"></div>' +
        '<div class="form-actions"><button type="submit" class="btn btn-primary" id="btn-confirm-import-roster">นำเข้ารายชื่อ</button></div>' +
      '</form>'
    );

    var selEl = $('import-room-select');
    var previewEl = $('import-room-preview');
    var submitBtn = $('btn-confirm-import-roster');

    function updatePreview() {
      var room = selEl.value;
      var tpl = Core.getStudentsForClassroom(schoolRoster, room);
      var missing = Core.buildMissingStudentsForCourse(existingRoster, tpl, ui.setupCourseId);
      var sample = tpl.slice(0, 5).map(function (s) {
        return s.no + '. ' + s.fullName + (s.studentCode ? ' (' + s.studentCode + ')' : '');
      }).join('<br>');
      var moreText = tpl.length > 5 ? ('<div class="retro-item-sub" style="margin-top:4px;">... และอีก ' + (tpl.length - 5) + ' คน</div>') : '';
      var statusNote = missing.length === 0
        ? '<div class="pct-pass" style="margin-bottom:6px;">รายชื่อห้อง ' + escapeHtml(room) + ' ทั้งหมด ' + tpl.length + ' คน อยู่ในวิชานี้ครบแล้ว</div>'
        : '<div style="font-weight:700;margin-bottom:6px;">จะเพิ่มนักเรียนใหม่ ' + missing.length + ' คน (จากทั้งหมด ' + tpl.length + ' คน · ข้ามชื่อซ้ำอัตโนมัติ)</div>';
      previewEl.innerHTML = statusNote + '<div class="retro-item-sub">' + sample + '</div>' + moreText;
      submitBtn.disabled = missing.length === 0;
      submitBtn.textContent = missing.length > 0 ? ('นำเข้ารายชื่อ ' + missing.length + ' คน') : 'มีรายชื่อครบแล้ว';
    }

    selEl.addEventListener('change', updatePreview);
    updatePreview();

    $('import-roster-form').addEventListener('submit', async function (e) {
      e.preventDefault();
      var room = selEl.value;
      var tpl = Core.getStudentsForClassroom(schoolRoster, room);
      var toAdd = Core.buildMissingStudentsForCourse(existingRoster, tpl, ui.setupCourseId);
      if (toAdd.length === 0) {
        showToast('รายชื่อห้องนี้ถูกเพิ่มครบแล้ว');
        return;
      }
      await runDbTask(function () { return DB.insertStudentsBulk(currentSession.userId, toAdd); }, 'ดึงรายชื่อนักเรียนห้อง ' + room + ' จำนวน ' + toAdd.length + ' คนแล้ว');
      toAdd.forEach(function (st) { appState.students.push(st); });
      closeModal();
      renderSetup();
    });
  }

  function openStudentModal(student) {
    if (!ui.setupCourseId) { showToast('กรุณาสร้างรายวิชาก่อน'); return; }
    var isEdit = !!student;
    var roster = Core.getCourseStudents(appState, ui.setupCourseId);
    var nextNo = roster.length > 0 ? Math.max.apply(null, roster.map(function (s) { return Number(s.no) || 0; })) + 1 : 1;

    openModal(isEdit ? 'แก้ไขข้อมูลนักเรียน' : 'เพิ่มนักเรียนใหม่',
      '<form id="student-form" class="form-stack">' +
        '<div class="form-row-2">' +
          '<div class="field"><label>เลขที่</label><input type="number" id="sf-no" class="input" min="1" required value="' + (isEdit ? student.no : nextNo) + '"></div>' +
          '<div class="field"><label>รหัสประจำตัว</label><input id="sf-code" class="input" value="' + escapeHtml(isEdit ? student.studentCode : '') + '" placeholder="เช่น 68001"></div>' +
        '</div>' +
        '<div class="field"><label>ชื่อ-นามสกุล</label><input id="sf-name" class="input" required value="' + escapeHtml(isEdit ? student.fullName : '') + '"></div>' +
        '<div class="form-actions"><button type="submit" class="btn btn-primary">บันทึก</button></div>' +
      '</form>'
    );

    $('student-form').addEventListener('submit', async function (e) {
      e.preventDefault();
      var no = parseInt($('sf-no').value, 10) || nextNo;
      var studentCode = $('sf-code').value.trim();
      var fullName = $('sf-name').value.trim();
      var target = student;
      if (isEdit) {
        target.no = no; target.studentCode = studentCode; target.fullName = fullName;
      } else {
        target = { id: Core.createId(), courseId: ui.setupCourseId, no: no, studentCode: studentCode, fullName: fullName };
        appState.students.push(target);
      }
      await runDbTask(function () { return DB.upsertStudent(currentSession.userId, target); }, isEdit ? 'แก้ไขข้อมูลนักเรียนแล้ว' : 'เพิ่มนักเรียนแล้ว');
      closeModal();
      renderSetup();
    });
  }

  function openBulkStudentsModal() {
    if (!ui.setupCourseId) { showToast('กรุณาสร้างรายวิชาก่อน'); return; }
    var course = Core.getCourseById(appState, ui.setupCourseId);
    openModal('วางรายชื่อนักเรียนจาก Excel (' + (course ? course.classroom : '') + ')',
      '<form id="bulk-students-form" class="form-stack">' +
        '<p class="section-desc" style="margin-bottom:0;">คัดลอกจาก Excel (เลขที่ [Tab] รหัส [Tab] ชื่อ-นามสกุล) หรือพิมพ์ทีละบรรทัด</p>' +
        '<div class="field"><textarea id="bulk-textarea" class="input" placeholder="1\t68001\tเด็กชาย สมชาย ใจดี\n2\t68002\tเด็กหญิง สมหญิง รักเรียน"></textarea></div>' +
        '<div class="form-actions"><button type="submit" class="btn btn-primary">นำเข้ารายชื่อ</button></div>' +
      '</form>'
    );

    $('bulk-students-form').addEventListener('submit', async function (e) {
      e.preventDefault();
      var roster = Core.getCourseStudents(appState, ui.setupCourseId);
      var maxNo = roster.length > 0 ? Math.max.apply(null, roster.map(function (s) { return Number(s.no) || 0; })) : 0;
      var parsed = Core.parseStudentLines($('bulk-textarea').value, maxNo);
      if (parsed.length === 0) { showToast('ไม่พบรายชื่อที่นำเข้าได้'); return; }
      var newStudents = parsed.map(function (item) {
        return { id: Core.createId(), courseId: ui.setupCourseId, no: item.no, studentCode: item.studentCode, fullName: item.fullName };
      });
      await runDbTask(function () { return DB.insertStudentsBulk(currentSession.userId, newStudents); }, 'นำเข้านักเรียน ' + newStudents.length + ' คนลงฐานข้อมูลแล้ว');
      newStudents.forEach(function (st) { appState.students.push(st); });
      closeModal();
      renderSetup();
    });
  }

  function renderAll() {
    if (!currentSession || !appState) return;
    ensureSelectedCourses();
    renderHeader();
    if (ui.rcOpen) {
      renderRollCall();
      return;
    }
    if (ui.activeTab === 'timetable') renderTimetable();
    else if (ui.activeTab === 'retro') renderRetro();
    else if (ui.activeTab === 'summary') renderSummary();
    else if (ui.activeTab === 'setup') renderSetup();
  }

  async function showAuthenticatedApp(session) {
    currentSession = session;
    $('login-screen').classList.add('is-hidden');
    $('app-shell').classList.remove('is-hidden');
    setSyncState('saving', 'กำลังโหลดข้อมูลจากฐานข้อมูล...');
    try {
      var loaded = await Promise.all([
        DB.loadWorkspace(session.userId),
        DB.loadSchoolRoster()
      ]);
      appState = loaded[0];
      schoolRoster = loaded[1] || [];
      setSyncState('ok', 'ฐานข้อมูลออนไลน์');
      switchTab('timetable');
    } catch (err) {
      setSyncState('error', 'โหลดข้อมูลไม่สำเร็จ');
      showToast('โหลดข้อมูลจากฐานข้อมูลไม่สำเร็จ: ' + (err.message || err));
    }
  }

  function showLoginScreen() {
    currentSession = null;
    appState = null;
    schoolRoster = [];
    $('app-shell').classList.add('is-hidden');
    $('login-screen').classList.remove('is-hidden');
    $('login-code').value = '';
    $('login-error').classList.add('is-hidden');
  }

  /* ==================== EVENTS ==================== */
  function bindEvents() {
    $('btn-toggle-pw').addEventListener('click', function () {
      var inp = $('login-code');
      var isPw = inp.type === 'password';
      inp.type = isPw ? 'text' : 'password';
      this.textContent = isPw ? 'ซ่อน' : 'แสดง';
    });

    $('btn-copy-admin-email').addEventListener('click', function () {
      navigator.clipboard.writeText(DB.ADMIN_EMAIL).then(function () {
        showToast('คัดลอกอีเมล ' + DB.ADMIN_EMAIL + ' แล้ว');
      }).catch(function () {
        showToast(DB.ADMIN_EMAIL);
      });
    });

    $('login-form').addEventListener('submit', async function (e) {
      e.preventDefault();
      var errEl = $('login-error');
      var submitBtn = $('btn-login-submit');
      errEl.classList.add('is-hidden');
      submitBtn.disabled = true;
      submitBtn.textContent = 'กำลังตรวจสอบ...';

      try {
        var email = $('login-email').value.trim();
        var code = $('login-code').value;
        var res = await DB.signIn(email, code);
        if (!res.ok) {
          errEl.textContent = res.error;
          errEl.classList.remove('is-hidden');
          return;
        }
        await showAuthenticatedApp(res);
      } catch (err) {
        errEl.textContent = err.message || 'ไม่สามารถเชื่อมต่อฐานข้อมูลได้';
        errEl.classList.remove('is-hidden');
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'เข้าสู่ระบบ';
      }
    });

    $('btn-logout').addEventListener('click', async function () {
      await DB.signOut();
      showLoginScreen();
    });

    document.querySelectorAll('.nav-pill').forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchTab(btn.dataset.tab);
      });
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

    $('btn-cancel-move').addEventListener('click', cancelMoveMode);
    $('btn-cancel-setup-move').addEventListener('click', cancelMoveMode);

    $('timetable-table').addEventListener('click', async function (e) {
      if (isClickSuppressed()) return;
      var moveInfo = (ui.moveSlot && ui.moveSlot.context === 'timetable') ? ui.moveSlot : null;
      if (moveInfo) {
        var targetEl = e.target.closest('.tt-drop-target, .tt-slot-card');
        if (!targetEl) return;
        await performMoveOrSwap(moveInfo.fromDow, moveInfo.fromPeriod, Number(targetEl.dataset.dow), Number(targetEl.dataset.period), {
          moveSession: moveInfo.moveSession,
          fromDate: moveInfo.fromDate,
          toDate: targetEl.dataset.date || ''
        });
        return;
      }

      var card = e.target.closest('.tt-slot-card');
      if (!card) return;
      if (card.dataset.clickable !== '1') {
        if (card.dataset.beforeStart === '1') {
          var sd = Core.getAttendanceStartDate(appState);
          showToast('ยังไม่เปิดเช็คชื่อ (กำหนดเริ่มเช็คตั้งแต่วันที่ ' + Core.formatThaiDateShort(sd) + ')');
        } else if (card.dataset.retro === '1') {
          showToast('เลยวันเรียนแล้ว กรุณาเช็คชื่อผ่านเมนู "เช็คชื่อย้อนหลัง"');
        } else if (card.dataset.future === '1') {
          showToast('ยังไม่ถึงวันเรียน ไม่สามารถเช็คชื่อล่วงหน้าได้');
        }
        return;
      }
      openRollCall(card.dataset.courseId, card.dataset.date, Number(card.dataset.period), 'today', 'timetable');
    });

    bindLongPress($('timetable-table'), '.tt-slot-card', function (card) {
      openSlotQuickActionModal(Number(card.dataset.dow), Number(card.dataset.period), card.dataset.date || '', 'timetable');
    });
    bindDesktopDragDrop($('timetable-table'), 'timetable');

    document.querySelectorAll('.btn-start-date').forEach(function (btn) {
      btn.addEventListener('click', openStartDateModal);
    });

    // Roll Call View
    $('btn-rc-back').addEventListener('click', function () {
      switchTab(ui.rcReturnTab || 'timetable');
    });
    $('btn-rc-manage-slot').addEventListener('click', function () {
      var dow = Core.getDayOfWeek(ui.rcDate);
      var slot = Core.getTimetableSlot(appState, dow, ui.rcPeriod);
      if (!slot) {
        showToast('ไม่พบคาบเรียนนี้ในตารางสอนประจำสัปดาห์');
        return;
      }
      openSlotQuickActionModal(dow, ui.rcPeriod, ui.rcDate, 'timetable');
    });
    $('rc-topic').addEventListener('input', function (e) { ui.rcTopic = e.target.value; });
    $('rc-retro-reason').addEventListener('input', function (e) { ui.rcRetroReason = e.target.value; });

    $('btn-mark-all-present').addEventListener('click', function () {
      Object.keys(ui.rcRecords).forEach(function (stId) { ui.rcRecords[stId].status = 'present'; });
      renderRollCall();
    });
    $('btn-reset-rollcall').addEventListener('click', function () {
      loadRollCallDraftFromState();
      renderRollCall();
    });
    $('btn-save-rollcall').addEventListener('click', saveRollCallSession);
    $('btn-save-rollcall-mobile').addEventListener('click', saveRollCallSession);

    async function saveRollCallSession() {
      var ses = Core.upsertSession(appState, {
        courseId: ui.rcCourseId,
        date: ui.rcDate,
        periodNumber: ui.rcPeriod,
        topic: ui.rcTopic,
        isRetroactive: ui.rcMode === 'retro',
        retroReason: ui.rcMode === 'retro' ? ui.rcRetroReason : '',
        records: ui.rcRecords
      });
      await runDbTask(function () { return DB.upsertSessionWithRecords(currentSession.userId, ses); }, 'บันทึกการเช็คชื่อลงฐานข้อมูลแล้ว');
      renderHeader();
      renderRollCall();
    }
    $('btn-delete-session').addEventListener('click', async function () {
      if (!confirm('ต้องการลบข้อมูลการเช็คชื่อของคาบนี้ใช่หรือไม่?')) return;
      await runDbTask(function () { return DB.deleteSession(currentSession.userId, ui.rcCourseId, ui.rcDate, ui.rcPeriod); }, 'ลบข้อมูลคาบนี้แล้ว');
      Core.deleteSession(appState, ui.rcCourseId, ui.rcDate, ui.rcPeriod);
      renderHeader();
      loadRollCallDraftFromState();
      renderRollCall();
    });

    $('rollcall-table').addEventListener('click', function (e) {
      var noteToggle = e.target.closest('.btn-toggle-rc-note');
      if (noteToggle) {
        var tr = noteToggle.closest('tr');
        tr.classList.toggle('has-note-open');
        var inp = tr.querySelector('.rc-note-input');
        if (tr.classList.contains('has-note-open') && inp) inp.focus();
        return;
      }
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

    // Tab 2: Retroactive
    $('retro-date-input').addEventListener('change', function (e) {
      var today = Core.getTodayISO();
      var val = e.target.value;
      if (!val) return;
      if (val >= today) {
        showToast('เลือกได้เฉพาะวันที่ผ่านมาแล้ว (ก่อนวันนี้) เท่านั้น');
        e.target.value = ui.retroDate;
        return;
      }
      ui.retroDate = val;
      renderRetro();
    });

    $('tab-retro').addEventListener('click', function (e) {
      var btn = e.target.closest('.btn-open-retro');
      if (!btn) return;
      openRollCall(btn.dataset.courseId, btn.dataset.date, Number(btn.dataset.period), 'retro', 'retro');
    });

    // Tab 3: Summary
    $('sum-course').addEventListener('change', function (e) { ui.sumCourseId = e.target.value; renderSummary(); });
    $('sum-start').addEventListener('change', function (e) { ui.sumStartDate = e.target.value; renderSummary(); });
    $('sum-end').addEventListener('change', function (e) { ui.sumEndDate = e.target.value; renderSummary(); });
    $('sum-search').addEventListener('input', function (e) { ui.sumSearch = e.target.value; renderSummary(); });
    $('sum-only-below').addEventListener('change', function (e) { ui.sumOnlyBelow = e.target.checked; renderSummary(); });
    $('btn-clear-sum-dates').addEventListener('click', function () {
      ui.sumStartDate = ''; ui.sumEndDate = ''; ui.sumOnlyBelow = false;
      $('date-filter-popover').classList.add('is-hidden');
      renderSummary();
    });

    document.querySelectorAll('.seg-btn[data-view]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        ui.sumView = btn.dataset.view;
        renderSummary();
      });
    });

    $('btn-date-filter-toggle').addEventListener('click', function (e) {
      e.stopPropagation();
      $('export-dropdown').classList.add('is-hidden');
      $('date-filter-popover').classList.toggle('is-hidden');
    });
    $('btn-export-menu').addEventListener('click', function (e) {
      e.stopPropagation();
      $('date-filter-popover').classList.add('is-hidden');
      $('export-dropdown').classList.toggle('is-hidden');
    });
    document.addEventListener('click', function (e) {
      if (!e.target.closest('.dropdown-wrap')) {
        $('date-filter-popover').classList.add('is-hidden');
        $('export-dropdown').classList.add('is-hidden');
      }
    });

    $('summary-table').addEventListener('click', function (e) {
      var btn = e.target.closest('.ses-header-btn');
      if (!btn) return;
      var date = btn.dataset.date;
      var today = Core.getTodayISO();
      var mode = date === today ? 'today' : 'retro';
      openRollCall(ui.sumCourseId, date, Number(btn.dataset.period), mode, 'summary');
    });

    $('btn-export-xlsx').addEventListener('click', function () {
      $('export-dropdown').classList.add('is-hidden');
      try { Export.exportCourseExcel(appState, ui.sumCourseId, getSummaryFilter()); showToast('ส่งออกไฟล์ Excel เรียบร้อย'); }
      catch (err) { showToast(err.message || 'ส่งออก Excel ไม่สำเร็จ'); }
    });
    $('btn-export-all-xlsx').addEventListener('click', function () {
      $('export-dropdown').classList.add('is-hidden');
      try { Export.exportAllCoursesExcel(appState, getSummaryFilter()); showToast('ส่งออกไฟล์ Excel ทุกวิชาเรียบร้อย'); }
      catch (err) { showToast(err.message || 'ส่งออก Excel ไม่สำเร็จ'); }
    });
    $('btn-export-pdf-matrix').addEventListener('click', async function () {
      $('export-dropdown').classList.add('is-hidden');
      try { showToast('กำลังสร้างไฟล์ PDF...'); await Export.exportCoursePDF(appState, ui.sumCourseId, getSummaryFilter(), 'matrix'); showToast('ส่งออกไฟล์ PDF เรียบร้อย'); }
      catch (err) { showToast(err.message || 'ส่งออก PDF ไม่สำเร็จ'); }
    });
    $('btn-export-pdf-summary').addEventListener('click', async function () {
      $('export-dropdown').classList.add('is-hidden');
      try { showToast('กำลังสร้างไฟล์ PDF...'); await Export.exportCoursePDF(appState, ui.sumCourseId, getSummaryFilter(), 'summary'); showToast('ส่งออกไฟล์ PDF เรียบร้อย'); }
      catch (err) { showToast(err.message || 'ส่งออก PDF ไม่สำเร็จ'); }
    });
    $('btn-print-summary').addEventListener('click', function () {
      $('export-dropdown').classList.add('is-hidden');
      window.print();
    });

    // Tab 4: Setup Subtabs
    document.querySelectorAll('.subnav-btn').forEach(function (btn) {
      btn.addEventListener('click', function () { switchSetupSubtab(btn.dataset.subtab); });
    });

    $('setup-timetable-table').addEventListener('click', async function (e) {
      if (isClickSuppressed()) return;
      var moveInfo = (ui.moveSlot && ui.moveSlot.context === 'setup') ? ui.moveSlot : null;
      if (moveInfo) {
        var targetEl = e.target.closest('.tt-drop-target, .tt-slot-card');
        if (!targetEl) return;
        await performMoveOrSwap(moveInfo.fromDow, moveInfo.fromPeriod, Number(targetEl.dataset.dow), Number(targetEl.dataset.period), {
          moveSession: false
        });
        return;
      }
      var btn = e.target.closest('.tt-slot-card');
      if (!btn) return;
      openTimetableSlotModal(Number(btn.dataset.dow), Number(btn.dataset.period));
    });
    bindLongPress($('setup-timetable-table'), '.tt-slot-card[data-has-course="1"]', function (card) {
      openSlotQuickActionModal(Number(card.dataset.dow), Number(card.dataset.period), '', 'setup');
    });
    bindDesktopDragDrop($('setup-timetable-table'), 'setup');

    $('mobile-setup-day-pills').addEventListener('click', function (e) {
      var btn = e.target.closest('.mobile-day-pill');
      if (!btn) return;
      ui.mobileSetupDay = Number(btn.dataset.dow) || 1;
      renderSetup();
    });
    $('mobile-setup-tt-list').addEventListener('click', async function (e) {
      if (isClickSuppressed()) return;
      var moveInfo = (ui.moveSlot && ui.moveSlot.context === 'setup') ? ui.moveSlot : null;
      var btn = e.target.closest('.mobile-tt-card');
      if (!btn) return;
      if (moveInfo) {
        await performMoveOrSwap(moveInfo.fromDow, moveInfo.fromPeriod, Number(btn.dataset.dow), Number(btn.dataset.period), {
          moveSession: false
        });
        return;
      }
      openTimetableSlotModal(Number(btn.dataset.dow), Number(btn.dataset.period));
    });
    bindLongPress($('mobile-setup-tt-list'), '.mobile-tt-card[data-has-course="1"]', function (card) {
      openSlotQuickActionModal(Number(card.dataset.dow), Number(card.dataset.period), '', 'setup');
    });

    $('btn-add-course').addEventListener('click', function () { openCourseModal(null); });
    $('courses-table').addEventListener('click', async function (e) {
      var editBtn = e.target.closest('.btn-edit-course');
      if (editBtn) { openCourseModal(Core.getCourseById(appState, editBtn.dataset.id)); return; }
      var delBtn = e.target.closest('.btn-del-course');
      if (delBtn) {
        var cid = delBtn.dataset.id;
        var course = Core.getCourseById(appState, cid);
        if (!confirm('ลบรายวิชา "' + (course ? course.name : '') + '" พร้อมนักเรียน ตารางสอน และประวัติทั้งหมด?')) return;
        await runDbTask(function () { return DB.deleteCourse(cid); }, 'ลบรายวิชาเรียบร้อย');
        appState.courses = appState.courses.filter(function (c) { return c.id !== cid; });
        appState.students = appState.students.filter(function (s) { return s.courseId !== cid; });
        appState.timetable = appState.timetable.filter(function (t) { return t.courseId !== cid; });
        appState.sessions = appState.sessions.filter(function (s) { return s.courseId !== cid; });
        renderAll();
      }
    });

    $('setup-student-course').addEventListener('change', function (e) { ui.setupCourseId = e.target.value; renderSetup(); });
    $('btn-import-school-roster').addEventListener('click', function () { openImportSchoolRosterModal(); });
    $('btn-add-student').addEventListener('click', function () { openStudentModal(null); });
    $('btn-bulk-students').addEventListener('click', function () { openBulkStudentsModal(); });
    $('students-table').addEventListener('click', async function (e) {
      var editBtn = e.target.closest('.btn-edit-student');
      if (editBtn) {
        var st = appState.students.find(function (s) { return s.id === editBtn.dataset.id; });
        if (st) openStudentModal(st);
        return;
      }
      var delBtn = e.target.closest('.btn-del-student');
      if (delBtn) {
        var sid = delBtn.dataset.id;
        if (!confirm('ต้องการลบนักเรียนคนนี้?')) return;
        await runDbTask(function () { return DB.deleteStudent(sid); }, 'ลบนักเรียนแล้ว');
        appState.students = appState.students.filter(function (s) { return s.id !== sid; });
        renderSetup();
      }
    });

    $('settings-form').addEventListener('submit', async function (e) {
      e.preventDefault();
      appState.settings.schoolName = $('set-school').value.trim();
      appState.settings.teacherName = $('set-teacher').value.trim();
      appState.settings.semester = $('set-semester').value.trim();
      appState.settings.academicYear = $('set-year').value.trim();
      appState.settings.attendanceStartDate = $('set-start-date').value.trim();
      appState.settings.minAttendancePct = Math.max(0, Math.min(100, Number($('set-min-pct').value) || 80));
      appState.settings.countActivityAsPresent = $('set-activity-present').checked;
      appState.settings.countLeaveAsPresent = $('set-leave-present').checked;
      await runDbTask(function () { return DB.saveSettings(currentSession.userId, appState.settings, appState.periods); }, 'บันทึกการตั้งค่าลงฐานข้อมูลแล้ว');
      renderAll();
    });

    $('password-form').addEventListener('submit', async function (e) {
      e.preventDefault();
      var pw1 = $('new-password').value;
      var pw2 = $('confirm-password').value;
      if (pw1 !== pw2) {
        showToast('รหัสผ่านทั้งสองช่องไม่ตรงกัน');
        return;
      }
      try {
        await DB.updatePassword(pw1);
        $('new-password').value = '';
        $('confirm-password').value = '';
        showToast('เปลี่ยนรหัสผ่านเรียบร้อย');
      } catch (err) {
        showToast('เปลี่ยนรหัสผ่านไม่สำเร็จ: ' + err.message);
      }
    });

    $('btn-add-period').addEventListener('click', function () {
      syncPeriodInputsToState();
      var list = appState.periods || [];
      if (list.length >= 12) {
        showToast('เพิ่มได้สูงสุด 12 คาบเรียนต่อวัน');
        return;
      }
      var last = list[list.length - 1];
      var nextNum = last ? Number(last.number) + 1 : 1;
      var nextStart = last ? last.end : '08:40';
      var nextEnd = addMinutesToTime(nextStart, 50);
      list.push({ number: nextNum, start: nextStart, end: nextEnd });
      appState.periods = list;
      renderSetup();
      showToast('เพิ่มคาบ ' + nextNum + ' แล้ว กด "บันทึกเวลาเรียน" เพื่อบันทึกลงฐานข้อมูล');
    });

    $('btn-remove-period').addEventListener('click', function () {
      syncPeriodInputsToState();
      var list = appState.periods || [];
      if (list.length <= 1) {
        showToast('ต้องมีอย่างน้อย 1 คาบเรียน');
        return;
      }
      var lastPeriod = Number(list[list.length - 1].number);
      var hasSlot = (appState.timetable || []).some(function (t) { return Number(t.periodNumber) === lastPeriod; });
      if (hasSlot && !confirm('มีรายวิชาจัดอยู่ในคาบ ' + lastPeriod + ' ต้องการลบคาบสุดท้ายนี้หรือไม่?')) {
        return;
      }
      appState.periods = list.slice(0, -1);
      renderSetup();
      showToast('นำคาบ ' + lastPeriod + ' ออกแล้ว กด "บันทึกเวลาเรียน" เพื่อบันทึกลงฐานข้อมูล');
    });

    $('btn-save-periods').addEventListener('click', async function () {
      syncPeriodInputsToState();
      await runDbTask(function () { return DB.saveSettings(currentSession.userId, appState.settings, appState.periods); }, 'บันทึกเวลาเรียนแต่ละคาบลงฐานข้อมูลแล้ว');
      renderSetup();
    });

    $('btn-backup-json').addEventListener('click', function () {
      Storage.downloadBackupJSON(appState);
      showToast('ดาวน์โหลดไฟล์สำรองข้อมูลแล้ว');
    });
    $('input-restore-json').addEventListener('change', function (e) {
      var file = e.target.files && e.target.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = async function () {
        try {
          var parsed = Storage.parseBackupJSON(reader.result);
          appState = await runDbTask(function () { return DB.replaceWorkspaceData(currentSession.userId, parsed); }, 'นำเข้าข้อมูลลงฐานข้อมูลเรียบร้อย');
          renderAll();
        } catch (err) {
          showToast(err.message || 'ไฟล์สำรองข้อมูลไม่ถูกต้อง');
        }
      };
      reader.readAsText(file, 'utf-8');
      e.target.value = '';
    });
    $('btn-clear-sample').addEventListener('click', async function () {
      if (!confirm('ล้างรายวิชา นักเรียน ตารางสอน และประวัติทั้งหมดเพื่อเริ่มใช้งานจริง?')) return;
      var blank = Storage.createBlankStateKeepSchool(appState);
      appState = await runDbTask(function () { return DB.replaceWorkspaceData(currentSession.userId, blank); }, 'ล้างข้อมูลเรียบร้อย พร้อมเริ่มต้นใช้งานจริง');
      renderAll();
    });
    $('btn-load-sample').addEventListener('click', async function () {
      if (!confirm('โหลดข้อมูลตัวอย่างใหม่? (ข้อมูลปัจจุบันในฐานข้อมูลจะถูกแทนที่)')) return;
      var seeded = Seed.createSeedState();
      appState = await runDbTask(function () { return DB.replaceWorkspaceData(currentSession.userId, seeded); }, 'โหลดข้อมูลตัวอย่างลงฐานข้อมูลเรียบร้อย');
      renderAll();
    });

    // Admin issue code
    $('issue-code-form').addEventListener('submit', async function (e) {
      e.preventDefault();
      var errEl = $('issue-error');
      var btn = $('btn-issue-submit');
      errEl.classList.add('is-hidden');
      btn.disabled = true;
      btn.textContent = 'กำลังสร้างรหัส...';

      try {
        var teacherEmail = $('issue-teacher-email').value.trim();
        var teacherName = $('issue-teacher-name').value.trim();
        if (currentSession && teacherEmail.toLowerCase() === currentSession.email.toLowerCase()) {
          if (!confirm('อีเมลนี้คือบัญชีผู้ดูแลระบบของคุณเอง การออกรหัสใหม่จะเปลี่ยนรหัสผ่านของคุณ ต้องการดำเนินการต่อหรือไม่?')) {
            return;
          }
        }
        var res = await DB.issueTeacherAccessCode(teacherEmail, teacherName);
        ui.lastIssued = res;
        $('issued-email-text').textContent = res.email;
        $('issued-code-text').textContent = res.code;
        var appUrl = window.location.href.split('?')[0] + '?email=' + encodeURIComponent(res.email);
        var mailBody = 'รหัสเข้าใช้งานระบบเช็คชื่อนักเรียนสำหรับ ' + res.email + '\n\nรหัสเข้าใช้งาน: ' + res.code + '\nลิงก์เข้าใช้งาน: ' + appUrl;
        $('btn-mailto-reply').href = 'mailto:' + encodeURIComponent(res.email) +
          '?subject=' + encodeURIComponent('รหัสเข้าใช้งานระบบเช็คชื่อนักเรียน') +
          '&body=' + encodeURIComponent(mailBody);
        $('issue-result-box').classList.remove('is-hidden');
        await refreshTeacherAccounts();
        showToast('สร้างรหัสเข้าใช้งานในระบบเรียบร้อย');
      } catch (err) {
        errEl.textContent = err.message || 'ไม่สามารถออกรหัสได้';
        errEl.classList.remove('is-hidden');
      } finally {
        btn.disabled = false;
        btn.textContent = 'ออกรหัสเข้าใช้งาน';
      }
    });

    $('btn-copy-issued-code').addEventListener('click', function () {
      if (!ui.lastIssued) return;
      navigator.clipboard.writeText(ui.lastIssued.code).then(function () { showToast('คัดลอกรหัสแล้ว'); });
    });
    $('btn-copy-reply-msg').addEventListener('click', function () {
      if (!ui.lastIssued) return;
      var appUrl = window.location.href.split('?')[0] + '?email=' + encodeURIComponent(ui.lastIssued.email);
      var msg = 'รหัสเข้าใช้งานระบบเช็คชื่อนักเรียน\nอีเมล: ' + ui.lastIssued.email + '\nรหัสเข้าใช้งาน: ' + ui.lastIssued.code + '\nเข้าใช้งานได้ที่: ' + appUrl;
      navigator.clipboard.writeText(msg).then(function () { showToast('คัดลอกข้อความตอบกลับอีเมลแล้ว'); });
    });

    $('issued-codes-table').addEventListener('click', async function (e) {
      var reissueBtn = e.target.closest('.btn-reissue-teacher');
      if (reissueBtn) {
        $('issue-teacher-email').value = reissueBtn.dataset.email;
        $('issue-teacher-name').value = reissueBtn.dataset.name || '';
        $('issue-code-form').dispatchEvent(new Event('submit', { cancelable: true }));
        return;
      }
      var toggleBtn = e.target.closest('.btn-toggle-teacher');
      if (toggleBtn) {
        var tid = toggleBtn.dataset.id;
        var nextActive = toggleBtn.dataset.next === '1';
        try {
          await DB.setTeacherActive(tid, nextActive);
          await refreshTeacherAccounts();
          showToast(nextActive ? 'เปิดใช้งานบัญชีแล้ว' : 'ระงับสิทธิ์บัญชีแล้ว');
        } catch (err) {
          showToast(err.message || 'ไม่สามารถเปลี่ยนสถานะได้');
        }
      }
    });

    $('modal-close').addEventListener('click', closeModal);
    $('modal-backdrop').addEventListener('click', function (e) {
      if (e.target === $('modal-backdrop')) closeModal();
    });

    // Mobile timetable day switcher & full-grid toggle
    $('mobile-day-pills').addEventListener('click', function (e) {
      var btn = e.target.closest('.mobile-day-pill');
      if (!btn) return;
      ui.mobileDayOfWeek = Number(btn.dataset.dow) || 1;
      renderTimetable();
    });
    $('btn-mobile-full-grid').addEventListener('click', function () {
      ui.mobileShowFullGrid = !ui.mobileShowFullGrid;
      renderTimetable();
    });
    $('mobile-tt-list').addEventListener('click', async function (e) {
      if (isClickSuppressed()) return;
      var card = e.target.closest('.mobile-tt-card');
      if (!card) return;
      var moveInfo = (ui.moveSlot && ui.moveSlot.context === 'timetable') ? ui.moveSlot : null;
      if (moveInfo) {
        await performMoveOrSwap(moveInfo.fromDow, moveInfo.fromPeriod, Number(card.dataset.dow), Number(card.dataset.period), {
          moveSession: moveInfo.moveSession,
          fromDate: moveInfo.fromDate,
          toDate: card.dataset.date || ''
        });
        return;
      }
      if (card.dataset.clickable !== '1') {
        if (card.dataset.beforeStart === '1') {
          var sd = Core.getAttendanceStartDate(appState);
          showToast('ยังไม่เปิดเช็คชื่อ (กำหนดเริ่มเช็คตั้งแต่วันที่ ' + Core.formatThaiDateShort(sd) + ')');
        } else if (card.dataset.retro === '1') {
          showToast('เลยวันเรียนแล้ว กรุณาเช็คชื่อผ่านเมนู "เช็คชื่อย้อนหลัง"');
        } else if (card.dataset.future === '1') {
          showToast('ยังไม่ถึงวันเรียน ไม่สามารถเช็คชื่อล่วงหน้าได้');
        }
        return;
      }
      openRollCall(card.dataset.courseId, card.dataset.date, Number(card.dataset.period), 'today', 'timetable');
    });
    bindLongPress($('mobile-tt-list'), '.mobile-tt-card:not(.is-empty-target)', function (card) {
      openSlotQuickActionModal(Number(card.dataset.dow), Number(card.dataset.period), card.dataset.date || '', 'timetable');
    });

    // PWA Install buttons
    $('btn-install-login').addEventListener('click', handleInstallClick);
    $('btn-install-topbar').addEventListener('click', handleInstallClick);
  }

  var deferredInstallPrompt = null;

  function isRunningStandalone() {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      window.navigator.standalone === true;
  }

  function updateInstallButtonsVisibility() {
    var hide = isRunningStandalone();
    document.querySelectorAll('.btn-install-app').forEach(function (btn) {
      btn.classList.toggle('is-hidden', hide);
    });
  }

  async function handleInstallClick() {
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      var choice = await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      if (choice && choice.outcome === 'accepted') {
        showToast('กำลังติดตั้งเว็บแอปลงเครื่อง...');
      }
      return;
    }

    var ua = navigator.userAgent || '';
    var isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    var isAndroid = /Android/i.test(ua);
    var stepsHtml = '';

    if (isIOS) {
      stepsHtml =
        '<p class="section-desc">สำหรับ iPhone / iPad (Safari) สามารถเพิ่มเป็นแอปบนหน้าจอโฮมได้ดังนี้:</p>' +
        '<ol class="install-guide-steps">' +
          '<li>เปิดหน้าเว็บนี้ด้วยเบราว์เซอร์ <strong>Safari</strong></li>' +
          '<li>แตะปุ่ม <strong>แชร์ (Share)</strong> ที่แถบเมนูด้านล่างหรือด้านบน</li>' +
          '<li>เลื่อนลงแล้วเลือก <strong>เพิ่มไปยังหน้าจอโฮม (Add to Home Screen)</strong></li>' +
          '<li>แตะ <strong>เพิ่ม (Add)</strong> เพื่อใช้งานแบบเต็มจอเหมือนแอป</li>' +
        '</ol>';
    } else if (isAndroid) {
      stepsHtml =
        '<p class="section-desc">สำหรับมือถือ Android (Chrome) สามารถติดตั้งเป็นแอปได้ดังนี้:</p>' +
        '<ol class="install-guide-steps">' +
          '<li>แตะเมนู <strong>จุดสามจุด (⋮)</strong> มุมขวาบนของ Chrome</li>' +
          '<li>เลือก <strong>ติดตั้งแอป (Install app)</strong> หรือ <strong>เพิ่มลงในหน้าจอหลัก</strong></li>' +
          '<li>กด <strong>ติดตั้ง</strong> เพื่อสร้างไอคอนแอปบนหน้าจอ</li>' +
        '</ol>';
    } else {
      stepsHtml =
        '<p class="section-desc">สำหรับคอมพิวเตอร์ Windows / macOS (Chrome หรือ Edge) สามารถติดตั้งเป็นโปรแกรมได้ดังนี้:</p>' +
        '<ol class="install-guide-steps">' +
          '<li>คลิกไอคอน <strong>ติดตั้ง (รูปหน้าจอมีลูกศรลง)</strong> ที่แถบที่อยู่ด้านขวาบนของเบราว์เซอร์</li>' +
          '<li>หรือเปิดเมนู <strong>⋮ / …</strong> → <strong>บันทึกและแชร์ / แอป</strong> → <strong>ติดตั้งระบบเช็คชื่อนักเรียน</strong></li>' +
          '<li>เปิดใช้งานได้ทันทีจาก Desktop หรือ Start Menu</li>' +
        '</ol>';
    }

    openModal('ติดตั้งเว็บแอปลงเครื่อง', stepsHtml);
  }

  function setupPwa() {
    updateInstallButtonsVisibility();
    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      deferredInstallPrompt = e;
      updateInstallButtonsVisibility();
    });
    window.addEventListener('appinstalled', function () {
      deferredInstallPrompt = null;
      updateInstallButtonsVisibility();
      showToast('ติดตั้งเว็บแอปเรียบร้อยแล้ว');
    });

    if ('serviceWorker' in navigator &&
      (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('./sw.js').catch(function (err) {
          console.warn('Service worker registration skipped:', err);
        });
      });
    }
  }

  async function init() {
    setupPwa();
    bindEvents();
    var params = new URLSearchParams(window.location.search);
    var prefillEmail = params.get('email');
    if (prefillEmail) {
      $('login-email').value = prefillEmail;
    }

    var session = await DB.getSession();
    if (session) {
      await showAuthenticatedApp(session);
    } else {
      showLoginScreen();
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})(window);
