(function (root) {
  'use strict';

  function sanitizeFilename(str) {
    return String(str || 'export').replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, '_');
  }

  function sanitizeSheetName(name, fallback) {
    var clean = String(name || fallback || 'Sheet').replace(/[\\/?*[\]:]/g, '-').trim();
    return clean.slice(0, 31) || 'Sheet';
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function buildSummaryAOA(summary, filter) {
    var Core = root.AttendanceApp.Core;
    var course = summary.course || {};
    var settings = summary.settings;
    var f = filter || {};
    var rangeText = (f.startDate || f.endDate)
      ? (f.startDate ? Core.formatThaiDateShort(f.startDate) : 'เริ่มต้น') + ' - ' + (f.endDate ? Core.formatThaiDateShort(f.endDate) : 'ปัจจุบัน')
      : 'ทั้งหมด';

    var aoa = [
      ['แบบสรุปเวลาเรียนนักเรียน (ตามตารางสอน)'],
      ['สถานศึกษา:', settings.schoolName || '-', '', 'ครูผู้สอน:', settings.teacherName || '-'],
      ['รายวิชา:', (course.code || '') + ' ' + (course.name || ''), '', 'ชั้นเรียน / ห้อง:', (course.classroom || '-') + (course.room ? ' (ห้อง ' + course.room + ')' : '')],
      ['ภาคเรียน/ปีการศึกษา:', (settings.semester || '-') + '/' + (settings.academicYear || '-'), '', 'ช่วงวันที่:', rangeText],
      ['เกณฑ์เวลาเรียนขั้นต่ำ:', 'ร้อยละ ' + settings.minAttendancePct, '', 'หมายเหตุสัญลักษณ์:', 'ม = มา, ก = กิจกรรม, ล = ลา, ข = ขาด, ด = โดดเรียน'],
      []
    ];

    var headerRow = ['เลขที่', 'รหัสประจำตัว', 'ชื่อ-นามสกุล'];
    summary.sessions.forEach(function (ses) {
      headerRow.push(ses.dateNumeric + ' ค.' + ses.periodNumber);
    });
    headerRow.push('รวมคาบ', 'มา', 'กิจกรรม', 'ลา', 'ขาด', 'โดดเรียน', 'ร้อยละ (%)', 'ผลการประเมิน');
    aoa.push(headerRow);

    summary.rows.forEach(function (row) {
      var line = [row.student.no, row.student.studentCode || '-', row.student.fullName];
      row.cells.forEach(function (c) {
        line.push(c.symbol);
      });
      line.push(
        row.recordedSessions,
        row.present,
        row.activity,
        row.leave,
        row.absent,
        row.truant,
        row.percentage !== null ? row.percentage : '-',
        row.percentage === null ? 'ยังไม่มีข้อมูล' : (row.passed ? 'ผ่านเกณฑ์' : 'ต่ำกว่าเกณฑ์')
      );
      aoa.push(line);
    });

    aoa.push([]);
    aoa.push([
      'สรุปภาพรวม',
      'นักเรียน ' + summary.stats.studentCount + ' คน',
      'เช็คชื่อแล้ว ' + summary.stats.totalSessions + ' คาบ',
      'เวลาเรียนเฉลี่ย ' + (summary.stats.averagePct !== null ? summary.stats.averagePct.toFixed(2) + '%' : '-'),
      'ต่ำกว่าเกณฑ์ ' + summary.stats.belowThresholdCount + ' คน'
    ]);

    return aoa;
  }

  function buildSessionsAOA(summary, state) {
    var Core = root.AttendanceApp.Core;
    var course = summary.course || {};
    var periodMap = {};
    (state.periods || []).forEach(function (p) {
      periodMap[Number(p.number)] = p.start + '-' + p.end;
    });

    var aoa = [
      ['บันทึกการสอนและสถิติการมาเรียนรายคาบ'],
      ['รายวิชา:', (course.code || '') + ' ' + (course.name || ''), 'ชั้นเรียน:', course.classroom || '-'],
      [],
      ['ครั้งที่', 'วันที่', 'วัน', 'คาบที่', 'เวลา', 'มา', 'กิจกรรม', 'ลา', 'ขาด', 'โดดเรียน', 'ร้อยละเข้าเรียน (%)', 'หัวข้อที่สอน / บันทึก']
    ];

    summary.sessions.forEach(function (ses, idx) {
      aoa.push([
        idx + 1,
        Core.formatThaiDateShort(ses.date),
        ses.dayShort,
        ses.periodNumber,
        periodMap[ses.periodNumber] || '-',
        ses.present,
        ses.activity,
        ses.leave,
        ses.absent,
        ses.truant,
        ses.attendancePct,
        ses.topic || '-'
      ]);
    });

    return aoa;
  }

  function applySummaryColumnWidths(ws, sessionCount) {
    var cols = [
      { wch: 7 },
      { wch: 14 },
      { wch: 28 }
    ];
    for (var i = 0; i < sessionCount; i++) {
      cols.push({ wch: 11 });
    }
    cols.push(
      { wch: 9 },
      { wch: 7 },
      { wch: 9 },
      { wch: 7 },
      { wch: 7 },
      { wch: 9 },
      { wch: 12 },
      { wch: 14 }
    );
    ws['!cols'] = cols;
  }

  function exportCourseExcel(state, courseId, filter) {
    if (!root.XLSX) {
      throw new Error('ไม่พบไลบรารี Excel (SheetJS)');
    }
    var Core = root.AttendanceApp.Core;
    var summary = Core.calculateCourseSummary(state, courseId, filter);
    if (!summary.course) {
      throw new Error('ไม่พบรายวิชาที่เลือก');
    }

    var wb = root.XLSX.utils.book_new();
    var wsSummary = root.XLSX.utils.aoa_to_sheet(buildSummaryAOA(summary, filter));
    applySummaryColumnWidths(wsSummary, summary.sessions.length);
    root.XLSX.utils.book_append_sheet(wb, wsSummary, 'สรุปและประวัติรายคาบ');

    var wsLog = root.XLSX.utils.aoa_to_sheet(buildSessionsAOA(summary, state));
    wsLog['!cols'] = [
      { wch: 8 }, { wch: 14 }, { wch: 8 }, { wch: 8 }, { wch: 14 },
      { wch: 7 }, { wch: 9 }, { wch: 7 }, { wch: 7 }, { wch: 9 }, { wch: 18 }, { wch: 36 }
    ];
    root.XLSX.utils.book_append_sheet(wb, wsLog, 'บันทึกการสอนรายคาบ');

    var fileName = sanitizeFilename(summary.course.code + '_' + summary.course.classroom + '_เวลาเรียน_' + Core.getTodayISO()) + '.xlsx';
    root.XLSX.writeFile(wb, fileName);
  }

  function exportAllCoursesExcel(state, filter) {
    if (!root.XLSX) {
      throw new Error('ไม่พบไลบรารี Excel (SheetJS)');
    }
    var Core = root.AttendanceApp.Core;
    var courses = state.courses || [];
    if (courses.length === 0) {
      throw new Error('ยังไม่มีรายวิชาในระบบ');
    }

    var wb = root.XLSX.utils.book_new();
    var overviewAoa = [
      ['สรุปเวลาเรียนรวมทุกรายวิชา'],
      ['สถานศึกษา:', state.settings.schoolName || '-', 'ครูผู้สอน:', state.settings.teacherName || '-'],
      ['ภาคเรียน/ปีการศึกษา:', (state.settings.semester || '-') + '/' + (state.settings.academicYear || '-')],
      [],
      ['รหัสวิชา', 'ชื่อรายวิชา', 'ชั้นเรียน', 'จำนวนนักเรียน', 'คาบที่เช็คแล้ว', 'เวลาเรียนเฉลี่ย (%)', 'ต่ำกว่าเกณฑ์ (คน)']
    ];

    var usedNames = { 'ภาพรวมทุกรายวิชา': true };

    courses.forEach(function (course, idx) {
      var summary = Core.calculateCourseSummary(state, course.id, filter);
      overviewAoa.push([
        course.code,
        course.name,
        course.classroom,
        summary.stats.studentCount,
        summary.stats.totalSessions,
        summary.stats.averagePct !== null ? summary.stats.averagePct : '-',
        summary.stats.belowThresholdCount
      ]);

      var ws = root.XLSX.utils.aoa_to_sheet(buildSummaryAOA(summary, filter));
      applySummaryColumnWidths(ws, summary.sessions.length);
      var baseName = sanitizeSheetName(course.code + ' ' + course.classroom, 'วิชา_' + (idx + 1));
      var uniqueName = baseName;
      var suffix = 2;
      while (usedNames[uniqueName]) {
        uniqueName = sanitizeSheetName(baseName.slice(0, 28) + '_' + suffix);
        suffix += 1;
      }
      usedNames[uniqueName] = true;
      root.XLSX.utils.book_append_sheet(wb, ws, uniqueName);
    });

    var wsOverview = root.XLSX.utils.aoa_to_sheet(overviewAoa);
    wsOverview['!cols'] = [
      { wch: 12 }, { wch: 28 }, { wch: 12 }, { wch: 15 }, { wch: 15 }, { wch: 18 }, { wch: 18 }
    ];
    root.XLSX.utils.book_append_sheet(wb, wsOverview, 'ภาพรวมทุกรายวิชา');

    var fileName = sanitizeFilename('สรุปเวลาเรียนรวมทุกวิชา_' + Core.getTodayISO()) + '.xlsx';
    root.XLSX.writeFile(wb, fileName);
  }

  function chunkArray(arr, size) {
    var out = [];
    for (var i = 0; i < arr.length; i += size) {
      out.push(arr.slice(i, i + size));
    }
    return out;
  }

  function renderPdfPageHeaderHtml(summary, filter, pageIdx, totalPages, subtitleExtra) {
    var Core = root.AttendanceApp.Core;
    var course = summary.course || {};
    var settings = summary.settings;
    var f = filter || {};
    var rangeText = (f.startDate || f.endDate)
      ? (f.startDate ? Core.formatThaiDateShort(f.startDate) : 'เริ่มต้น') + ' ถึง ' + (f.endDate ? Core.formatThaiDateShort(f.endDate) : 'ปัจจุบัน')
      : 'ทั้งหมด';

    return (
      '<div class="pdf-header">' +
        '<div class="pdf-title-row">' +
          '<div>' +
            '<div class="pdf-doc-title">แบบบันทึกเวลาเรียนนักเรียน (ปพ.5 ออนไลน์)</div>' +
            '<div class="pdf-school-sub">' + escapeHtml(settings.schoolName) + ' | ภาคเรียนที่ ' + escapeHtml(settings.semester) + '/' + escapeHtml(settings.academicYear) + '</div>' +
          '</div>' +
          '<div class="pdf-page-num">หน้า ' + pageIdx + ' / ' + totalPages + '</div>' +
        '</div>' +
        '<div class="pdf-meta-grid">' +
          '<div><strong>รายวิชา:</strong> ' + escapeHtml(course.code + ' ' + course.name) + '</div>' +
          '<div><strong>ชั้นเรียน:</strong> ' + escapeHtml(course.classroom) + (course.room ? ' (ห้อง ' + escapeHtml(course.room) + ')' : '') + '</div>' +
          '<div><strong>ครูผู้สอน:</strong> ' + escapeHtml(settings.teacherName) + '</div>' +
          '<div><strong>ช่วงข้อมูล:</strong> ' + escapeHtml(rangeText) + ' (เกณฑ์ ≥ ' + settings.minAttendancePct + '%)</div>' +
        '</div>' +
        (subtitleExtra ? '<div class="pdf-sub-note">' + escapeHtml(subtitleExtra) + '</div>' : '') +
      '</div>'
    );
  }

  function renderPdfSignatureHtml(summary) {
    var Core = root.AttendanceApp.Core;
    return (
      '<div class="pdf-footer-sign">' +
        '<div class="pdf-legend">สัญลักษณ์: ม = มาเรียน, ก = กิจกรรม, ล = ลา, ข = ขาดเรียน, ด = โดดเรียน, - = ยังไม่บันทึก | พิมพ์เมื่อ ' + escapeHtml(Core.formatThaiDateFull(Core.getTodayISO())) + '</div>' +
        '<div class="pdf-sign-box">' +
          '<div>ลงชื่อ ....................................................... ครูผู้สอน</div>' +
          '<div class="pdf-sign-name">(' + escapeHtml(summary.settings.teacherName) + ')</div>' +
        '</div>' +
      '</div>'
    );
  }

  function buildPdfPages(summary, filter, mode) {
    var isLandscape = mode === 'matrix';
    var rowsPerPage = isLandscape ? 18 : 25;
    var rowChunks = chunkArray(summary.rows, rowsPerPage);
    if (rowChunks.length === 0) rowChunks = [[]];

    var pages = [];

    if (isLandscape) {
      var sessionChunks = summary.sessions.length > 0
        ? chunkArray(summary.sessions.map(function (s, idx) { return { session: s, index: idx }; }), 14)
        : [[]];

      var totalPages = rowChunks.length * sessionChunks.length;
      var currentPage = 0;

      sessionChunks.forEach(function (sesChunk, sBlockIdx) {
        var isLastSessionBlock = sBlockIdx === sessionChunks.length - 1;
        rowChunks.forEach(function (rowChunk, rIdx) {
          currentPage += 1;
          var isVeryLastPage = currentPage === totalPages;
          var blockLabel = sessionChunks.length > 1
            ? 'ตารางรายคาบ ช่วงที่ ' + (sBlockIdx + 1) + '/' + sessionChunks.length
            : '';

          var html = renderPdfPageHeaderHtml(summary, filter, currentPage, totalPages, blockLabel);
          html += '<table class="pdf-table">';
          html += '<thead><tr>' +
            '<th style="width:36px;">ที่</th>' +
            '<th style="width:74px;">รหัส</th>' +
            '<th class="col-name">ชื่อ-นามสกุล</th>';

          sesChunk.forEach(function (item) {
            html += '<th class="col-ses">' + escapeHtml(item.session.dateNumeric) + '<br>ค.' + item.session.periodNumber + '</th>';
          });

          if (isLastSessionBlock) {
            html += '<th style="width:36px;">รวม</th>' +
              '<th style="width:30px;">มา</th>' +
              '<th style="width:42px;">กิจกรรม</th>' +
              '<th style="width:30px;">ลา</th>' +
              '<th style="width:30px;">ขาด</th>' +
              '<th style="width:36px;">โดด</th>' +
              '<th style="width:54px;">ร้อยละ</th>' +
              '<th style="width:68px;">ผล</th>';
          }
          html += '</tr></thead><tbody>';

          rowChunk.forEach(function (row) {
            html += '<tr>' +
              '<td class="tc">' + row.student.no + '</td>' +
              '<td class="tc">' + escapeHtml(row.student.studentCode || '-') + '</td>' +
              '<td class="tl">' + escapeHtml(row.student.fullName) + '</td>';

            sesChunk.forEach(function (item) {
              var cell = row.cells[item.index] || { symbol: '-', status: null };
              var cls = cell.status ? 'sym-' + cell.status : '';
              html += '<td class="tc ' + cls + '">' + escapeHtml(cell.symbol) + '</td>';
            });

            if (isLastSessionBlock) {
              var pctText = row.percentage !== null ? row.percentage.toFixed(1) + '%' : '-';
              var statusText = row.percentage === null ? '-' : (row.passed ? 'ผ่าน' : 'ต่ำกว่าเกณฑ์');
              var statusCls = row.percentage !== null && !row.passed ? 'pdf-fail' : '';
              html += '<td class="tc">' + row.recordedSessions + '</td>' +
                '<td class="tc">' + row.present + '</td>' +
                '<td class="tc">' + row.activity + '</td>' +
                '<td class="tc">' + row.leave + '</td>' +
                '<td class="tc">' + row.absent + '</td>' +
                '<td class="tc">' + row.truant + '</td>' +
                '<td class="tr ' + statusCls + '">' + pctText + '</td>' +
                '<td class="tc ' + statusCls + '">' + statusText + '</td>';
            }
            html += '</tr>';
          });

          html += '</tbody></table>';
          if (isVeryLastPage) {
            html += renderPdfSignatureHtml(summary);
          }
          pages.push(html);
        });
      });
    } else {
      var totalPortraitPages = rowChunks.length;
      rowChunks.forEach(function (rowChunk, pIdx) {
        var pageNum = pIdx + 1;
        var html = renderPdfPageHeaderHtml(summary, filter, pageNum, totalPortraitPages, 'สรุปร้อยละเวลาเรียนสะสม');
        html += '<table class="pdf-table">';
        html += '<thead><tr>' +
          '<th style="width:34px;">เลขที่</th>' +
          '<th style="width:74px;">รหัสประจำตัว</th>' +
          '<th class="col-name">ชื่อ-นามสกุล</th>' +
          '<th style="width:44px;">รวม</th>' +
          '<th style="width:36px;">มา</th>' +
          '<th style="width:48px;">กิจกรรม</th>' +
          '<th style="width:36px;">ลา</th>' +
          '<th style="width:36px;">ขาด</th>' +
          '<th style="width:46px;">โดดเรียน</th>' +
          '<th style="width:68px;">ร้อยละ (%)</th>' +
          '<th style="width:82px;">ผลการประเมิน</th>' +
          '</tr></thead><tbody>';

        rowChunk.forEach(function (row) {
          var pctText = row.percentage !== null ? row.percentage.toFixed(2) + '%' : '-';
          var statusText = row.percentage === null ? 'ยังไม่มีข้อมูล' : (row.passed ? 'ผ่านเกณฑ์' : 'ต่ำกว่าเกณฑ์');
          var statusCls = row.percentage !== null && !row.passed ? 'pdf-fail' : '';
          html += '<tr>' +
            '<td class="tc">' + row.student.no + '</td>' +
            '<td class="tc">' + escapeHtml(row.student.studentCode || '-') + '</td>' +
            '<td class="tl">' + escapeHtml(row.student.fullName) + '</td>' +
            '<td class="tc">' + row.recordedSessions + '</td>' +
            '<td class="tc">' + row.present + '</td>' +
            '<td class="tc">' + row.activity + '</td>' +
            '<td class="tc">' + row.leave + '</td>' +
            '<td class="tc">' + row.absent + '</td>' +
            '<td class="tc">' + row.truant + '</td>' +
            '<td class="tr ' + statusCls + '">' + pctText + '</td>' +
            '<td class="tc ' + statusCls + '">' + statusText + '</td>' +
            '</tr>';
        });

        html += '</tbody></table>';
        if (pageNum === totalPortraitPages) {
          html += renderPdfSignatureHtml(summary);
        }
        pages.push(html);
      });
    }

    return pages;
  }

  async function exportCoursePDF(state, courseId, filter, mode) {
    if (!root.html2canvas || !root.jspdf || !root.jspdf.jsPDF) {
      throw new Error('ไม่พบไลบรารีสร้าง PDF (html2canvas / jsPDF)');
    }
    var Core = root.AttendanceApp.Core;
    var summary = Core.calculateCourseSummary(state, courseId, filter);
    if (!summary.course) {
      throw new Error('ไม่พบรายวิชาที่เลือก');
    }

    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready;
    }

    var isLandscape = mode === 'matrix';
    var pageWidthPx = isLandscape ? 1123 : 794;
    var pageHeightPx = isLandscape ? 794 : 1123;
    var pagesHtml = buildPdfPages(summary, filter, mode);

    var stage = document.createElement('div');
    stage.className = 'pdf-render-stage';
    stage.style.position = 'fixed';
    stage.style.left = '-99999px';
    stage.style.top = '0';
    stage.style.width = pageWidthPx + 'px';
    stage.style.background = '#ffffff';
    stage.style.zIndex = '-1';
    document.body.appendChild(stage);

    try {
      var pdf = new root.jspdf.jsPDF({
        orientation: isLandscape ? 'landscape' : 'portrait',
        unit: 'pt',
        format: 'a4'
      });
      var pdfW = pdf.internal.pageSize.getWidth();
      var pdfH = pdf.internal.pageSize.getHeight();

      for (var i = 0; i < pagesHtml.length; i++) {
        stage.innerHTML = '';
        var pageEl = document.createElement('div');
        pageEl.className = 'pdf-sheet ' + (isLandscape ? 'pdf-landscape' : 'pdf-portrait');
        pageEl.style.width = pageWidthPx + 'px';
        pageEl.style.minHeight = pageHeightPx + 'px';
        pageEl.innerHTML = pagesHtml[i];
        stage.appendChild(pageEl);

        var canvas = await root.html2canvas(pageEl, {
          scale: 2,
          useCORS: true,
          backgroundColor: '#ffffff',
          logging: false
        });

        var imgData = canvas.toDataURL('image/jpeg', 0.92);
        if (i > 0) pdf.addPage();
        pdf.addImage(imgData, 'JPEG', 0, 0, pdfW, pdfH, undefined, 'FAST');
      }

      var suffix = isLandscape ? 'ตารางรายคาบ' : 'สรุปร้อยละ';
      var fileName = sanitizeFilename(summary.course.code + '_' + summary.course.classroom + '_' + suffix + '_' + Core.getTodayISO()) + '.pdf';
      pdf.save(fileName);
    } finally {
      if (stage.parentNode) {
        stage.parentNode.removeChild(stage);
      }
    }
  }

  root.AttendanceApp = root.AttendanceApp || {};
  root.AttendanceApp.Export = {
    exportCourseExcel: exportCourseExcel,
    exportAllCoursesExcel: exportAllCoursesExcel,
    exportCoursePDF: exportCoursePDF
  };
})(window);
