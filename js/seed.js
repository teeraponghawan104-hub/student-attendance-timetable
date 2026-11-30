(function (root) {
  'use strict';

  function createSeedState() {
    var Core = root.AttendanceApp.Core;
    var state = Core.createEmptyState({
      settings: {
        schoolName: 'โรงเรียนมัธยมสาธิต',
        teacherName: 'ครูธีรภัทร วิทยาการ',
        semester: '2',
        academicYear: '2569',
        minAttendancePct: 80,
        countActivityAsPresent: true,
        countLeaveAsPresent: false,
        lunchAfterPeriod: 4
      }
    });

    var cSci21Id = Core.createId();
    var cSci22Id = Core.createId();
    var cProj31Id = Core.createId();

    var courses = [
      { id: cSci21Id, code: 'ว22101', name: 'วิทยาศาสตร์พื้นฐาน', classroom: 'ม.2/1', room: '302' },
      { id: cSci22Id, code: 'ว22101', name: 'วิทยาศาสตร์พื้นฐาน', classroom: 'ม.2/2', room: '304' },
      { id: cProj31Id, code: 'ว23202', name: 'โครงงานวิทยาศาสตร์', classroom: 'ม.3/1', room: 'Lab 1' }
    ];
    state.courses = courses;

    var namesM21 = [
      ['68001', 'เด็กชาย กิตติภพ วงศ์สุวรรณ'],
      ['68002', 'เด็กชาย จิรภัทร แสงทอง'],
      ['68003', 'เด็กชาย ธนกร รัตนชัย'],
      ['68004', 'เด็กชาย นนทพัทธ์ ศรีสุข'],
      ['68005', 'เด็กชาย พีรพล แก้วมณี'],
      ['68006', 'เด็กชาย วรัญญู ทองดี'],
      ['68007', 'เด็กชาย อภิวัฒน์ มั่นคง'],
      ['68008', 'เด็กหญิง กัญญารัตน์ ใจดี'],
      ['68009', 'เด็กหญิง ชนิกานต์ บุญมี'],
      ['68010', 'เด็กหญิง ณัฐณิชา สุขสำราญ'],
      ['68011', 'เด็กหญิง ปวีณา จันทร์เพ็ญ'],
      ['68012', 'เด็กหญิง พิมพ์ชนก วัฒนา'],
      ['68013', 'เด็กหญิง สิริวิมล พงษ์ไพศาล'],
      ['68014', 'เด็กหญิง อรปรียา เจริญผล']
    ];

    var namesM22 = [
      ['68101', 'เด็กชาย ก้องภพ มีทรัพย์'],
      ['68102', 'เด็กชาย ชญานนท์ พรหมมา'],
      ['68103', 'เด็กชาย ณัฐวุฒิ ศิริวงศ์'],
      ['68104', 'เด็กชาย ภูมิพัฒน์ อินทร์แก้ว'],
      ['68105', 'เด็กชาย รัชชานนท์ คำดี'],
      ['68106', 'เด็กชาย อนุชา สมบูรณ์'],
      ['68107', 'เด็กหญิง กมลชนก ประเสริฐ'],
      ['68108', 'เด็กหญิง จิราพร ดวงจันทร์'],
      ['68109', 'เด็กหญิง ธัญชนก นามวงศ์'],
      ['68110', 'เด็กหญิง นันทพร ภู่ทอง'],
      ['68111', 'เด็กหญิง พรรณิภา ชูช่วย'],
      ['68112', 'เด็กหญิง สุภาวดี เหลืองอ่อน']
    ];

    var namesM31 = [
      ['67001', 'นาย กันตพัฒน์ โชติช่วง'],
      ['67002', 'นาย ทัตเทพ พานิช'],
      ['67003', 'นาย ปฏิภาณ รุ่งเรือง'],
      ['67004', 'นาย วีรภัทร คงคา'],
      ['67005', 'นาย ศุภกร อ่อนน้อม'],
      ['67006', 'นางสาว กชกร สวัสดี'],
      ['67007', 'นางสาว ชุติมา ทวีทรัพย์'],
      ['67008', 'นางสาว ณัฐธิดา ปัญญา'],
      ['67009', 'นางสาว ปณิดา ไชยยศ'],
      ['67010', 'นางสาว เมธาวี งามยิ่ง']
    ];

    function addRoster(courseId, list) {
      list.forEach(function (item, idx) {
        state.students.push({
          id: Core.createId(),
          courseId: courseId,
          no: idx + 1,
          studentCode: item[0],
          fullName: item[1]
        });
      });
    }

    addRoster(cSci21Id, namesM21);
    addRoster(cSci22Id, namesM22);
    addRoster(cProj31Id, namesM31);

    var slots = [
      { dayOfWeek: 1, periodNumber: 1, courseId: cSci21Id, note: '' },
      { dayOfWeek: 1, periodNumber: 2, courseId: cSci21Id, note: 'ปฏิบัติการ' },
      { dayOfWeek: 1, periodNumber: 5, courseId: cSci22Id, note: '' },
      { dayOfWeek: 2, periodNumber: 2, courseId: cProj31Id, note: '' },
      { dayOfWeek: 2, periodNumber: 3, courseId: cProj31Id, note: 'โครงงาน' },
      { dayOfWeek: 2, periodNumber: 6, courseId: cSci21Id, note: '' },
      { dayOfWeek: 3, periodNumber: 1, courseId: cSci22Id, note: '' },
      { dayOfWeek: 3, periodNumber: 2, courseId: cSci22Id, note: '' },
      { dayOfWeek: 4, periodNumber: 3, courseId: cSci21Id, note: '' },
      { dayOfWeek: 4, periodNumber: 4, courseId: cSci22Id, note: '' },
      { dayOfWeek: 5, periodNumber: 4, courseId: cProj31Id, note: 'นำเสนอความคืบหน้า' }
    ];
    slots.forEach(function (s) { Core.upsertTimetableSlot(state, s); });

    var topicsByCourse = {};
    topicsByCourse[cSci21Id] = [
      'บทที่ 1 ระบบนิเวศและสิ่งแวดล้อม',
      'ความสัมพันธ์ของสิ่งมีชีวิตในระบบนิเวศ',
      'สายใยอาหารและการถ่ายทอดพลังงาน',
      'วัฏจักรสารในธรรมชาติ',
      'การเปลี่ยนแปลงแทนที่ของระบบนิเวศ',
      'ทรัพยากรธรรมชาติและการอนุรักษ์',
      'แบบฝึกหัดทบทวนหน่วยที่ 1',
      'บทที่ 2 พันธุกรรมและความหลากหลาย'
    ];
    topicsByCourse[cSci22Id] = [
      'บทที่ 1 ระบบนิเวศและสิ่งแวดล้อม',
      'ความสัมพันธ์ของสิ่งมีชีวิตในระบบนิเวศ',
      'สายใยอาหารและการถ่ายทอดพลังงาน',
      'วัฏจักรสารในธรรมชาติ',
      'การเปลี่ยนแปลงแทนที่ของระบบนิเวศ',
      'ทรัพยากรธรรมชาติและการอนุรักษ์',
      'แบบฝึกหัดทบทวนหน่วยที่ 1',
      'บทที่ 2 พันธุกรรมและความหลากหลาย'
    ];
    topicsByCourse[cProj31Id] = [
      'การกำหนดหัวข้อโครงงานวิทยาศาสตร์',
      'การสืบค้นเอกสารและงานวิจัยที่เกี่ยวข้อง',
      'การเขียนเค้าโครงโครงงานวิทยาศาสตร์',
      'การออกแบบการทดลองและตัวแปร',
      'การเก็บข้อมูลและบันทึกผลการทดลอง',
      'การวิเคราะห์ข้อมูลและสรุปผล'
    ];

    var today = Core.getTodayISO();
    var currentMonday = Core.getWeekMonday(today);
    var topicCounter = {};

    // Collect all past scheduled slots across 2 prior weeks + earlier days of current week
    var pastQueue = [];
    for (var weekOffset = -2; weekOffset <= 0; weekOffset++) {
      var monday = Core.addDaysISO(currentMonday, weekOffset * 7);
      var weekDays = Core.getWeekDays(monday);
      weekDays.forEach(function (dayInfo) {
        if (dayInfo.date >= today) return;
        var daySlots = slots.filter(function (s) { return s.dayOfWeek === dayInfo.dayOfWeek; });
        daySlots.forEach(function (slot) {
          pastQueue.push({ dayInfo: dayInfo, slot: slot });
        });
      });
    }

    // Leave the most recent 2 past slots unchecked so overdue red alerts & retroactive queue are visible immediately
    var limit = Math.max(0, pastQueue.length - 2);
    for (var qIdx = 0; qIdx < limit; qIdx++) {
      var dayInfo = pastQueue[qIdx].dayInfo;
      var slot = pastQueue[qIdx].slot;
      var roster = Core.getCourseStudents(state, slot.courseId);
      var tIdx = topicCounter[slot.courseId] || 0;
      var topicList = topicsByCourse[slot.courseId] || ['การเรียนการสอนปกติ'];
      var topic = topicList[tIdx % topicList.length];
      topicCounter[slot.courseId] = tIdx + 1;

      var records = {};
      roster.forEach(function (st, stIdx) {
        var status = 'present';
        var note = '';
        if (slot.courseId === cSci21Id && stIdx === 2) {
          status = (tIdx % 3 === 0) ? 'present' : 'absent';
          if (status === 'absent') note = 'ขาดเรียน';
        } else if (slot.courseId === cSci21Id && stIdx === 5) {
          status = (tIdx % 2 === 0) ? 'leave' : (tIdx % 4 === 1 ? 'absent' : 'present');
          if (status === 'leave') note = 'ลากิจ';
        } else if (stIdx === 1 && tIdx % 3 === 1) {
          status = 'activity';
          note = 'ร่วมกิจกรรมโรงเรียน';
        } else if (stIdx === 4 && tIdx % 4 === 1) {
          status = 'truant';
          note = 'ไม่เข้าห้องเรียน';
        } else if (stIdx === 7 && tIdx % 5 === 2) {
          status = 'leave';
          note = 'ลาป่วย';
        }
        records[st.id] = { status: status, note: note };
      });

      Core.upsertSession(state, {
        courseId: slot.courseId,
        date: dayInfo.date,
        periodNumber: slot.periodNumber,
        topic: topic,
        records: records
      });
    }

    return state;
  }

  root.AttendanceApp = root.AttendanceApp || {};
  root.AttendanceApp.Seed = {
    createSeedState: createSeedState
  };
})(window);
