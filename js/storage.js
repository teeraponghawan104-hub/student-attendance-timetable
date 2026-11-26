(function (root) {
  'use strict';

  var STORAGE_KEY = 'timetable_attendance_app_v1';

  function loadState() {
    var Core = root.AttendanceApp.Core;
    var Seed = root.AttendanceApp.Seed;
    try {
      var raw = root.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && Array.isArray(parsed.courses)) {
          return Core.createEmptyState(parsed);
        }
      }
    } catch (err) {
      console.warn('Unable to load localStorage state, falling back to seed:', err);
    }

    var seeded = Seed.createSeedState();
    saveState(seeded);
    return seeded;
  }

  function saveState(state) {
    try {
      root.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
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
    return Core.createEmptyState({
      settings: Object.assign({}, Core.DEFAULT_SETTINGS, {
        schoolName: currentSettings.schoolName || Core.DEFAULT_SETTINGS.schoolName,
        teacherName: currentSettings.teacherName || Core.DEFAULT_SETTINGS.teacherName,
        semester: currentSettings.semester || Core.DEFAULT_SETTINGS.semester,
        academicYear: currentSettings.academicYear || Core.DEFAULT_SETTINGS.academicYear
      })
    });
  }

  root.AttendanceApp = root.AttendanceApp || {};
  root.AttendanceApp.Storage = {
    STORAGE_KEY: STORAGE_KEY,
    loadState: loadState,
    saveState: saveState,
    downloadBackupJSON: downloadBackupJSON,
    parseBackupJSON: parseBackupJSON,
    createBlankStateKeepSchool: createBlankStateKeepSchool
  };
})(window);
