(function (root) {
  'use strict';

  var LEGACY_KEY = 'timetable_attendance_app_v1';

  function getStorageKey(userEmail) {
    var clean = String(userEmail || 'default').trim().toLowerCase();
    return 'timetable_attendance_v2_' + encodeURIComponent(clean);
  }

  function loadState(userEmail) {
    var Core = root.AttendanceApp.Core;
    var Seed = root.AttendanceApp.Seed;
    var key = getStorageKey(userEmail);
    try {
      var raw = root.localStorage.getItem(key);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && Array.isArray(parsed.courses)) {
          return Core.createEmptyState(parsed);
        }
      }
      // Migrate legacy v1 data for admin on first v2 load if present
      if (userEmail && userEmail.toLowerCase() === 'teeraponghawan104@gmail.com') {
        var legacyRaw = root.localStorage.getItem(LEGACY_KEY);
        if (legacyRaw) {
          var legacyParsed = JSON.parse(legacyRaw);
          if (legacyParsed && typeof legacyParsed === 'object' && Array.isArray(legacyParsed.courses)) {
            var migrated = Core.createEmptyState(legacyParsed);
            saveState(migrated, userEmail);
            return migrated;
          }
        }
      }
    } catch (err) {
      console.warn('Unable to load localStorage state, falling back to seed:', err);
    }

    var seeded = Seed.createSeedState();
    saveState(seeded, userEmail);
    return seeded;
  }

  function saveState(state, userEmail) {
    try {
      root.localStorage.setItem(getStorageKey(userEmail), JSON.stringify(state));
      return true;
    } catch (err) {
      console.error('Failed to save state:', err);
      return false;
    }
  }

  function downloadBackupJSON(state) {
    var Core = root.AttendanceApp.Core;
    var payload = JSON.stringify(state, null, 2);
    var blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'สำรองข้อมูล_เช็คชื่อ_' + Core.getTodayISO() + '.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function parseBackupJSON(rawText) {
    var Core = root.AttendanceApp.Core;
    var parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('ไฟล์สำรองข้อมูลไม่ถูกต้อง');
    }
    if (!Array.isArray(parsed.courses) || !Array.isArray(parsed.students) || !Array.isArray(parsed.sessions)) {
      throw new Error('โครงสร้างข้อมูลไม่ครบถ้วน (ต้องมี courses, students, sessions)');
    }
    return Core.createEmptyState(parsed);
  }

  function createBlankStateKeepSchool(currentState) {
    var Core = root.AttendanceApp.Core;
    var currentSettings = currentState && currentState.settings ? currentState.settings : {};
    var currentPeriods = currentState && Array.isArray(currentState.periods) && currentState.periods.length > 0
      ? currentState.periods.map(function (p) { return { number: p.number, start: p.start, end: p.end }; })
      : null;
    return Core.createEmptyState({
      settings: Object.assign({}, Core.DEFAULT_SETTINGS, {
        schoolName: currentSettings.schoolName || Core.DEFAULT_SETTINGS.schoolName,
        teacherName: currentSettings.teacherName || Core.DEFAULT_SETTINGS.teacherName,
        semester: currentSettings.semester || Core.DEFAULT_SETTINGS.semester,
        academicYear: currentSettings.academicYear || Core.DEFAULT_SETTINGS.academicYear,
        lunchAfterPeriod: currentSettings.lunchAfterPeriod != null ? currentSettings.lunchAfterPeriod : Core.DEFAULT_SETTINGS.lunchAfterPeriod,
        attendanceStartDate: currentSettings.attendanceStartDate || ''
      }),
      periods: currentPeriods || undefined
    });
  }

  root.AttendanceApp = root.AttendanceApp || {};
  root.AttendanceApp.Storage = {
    getStorageKey: getStorageKey,
    loadState: loadState,
    saveState: saveState,
    downloadBackupJSON: downloadBackupJSON,
    parseBackupJSON: parseBackupJSON,
    createBlankStateKeepSchool: createBlankStateKeepSchool
  };
})(window);
