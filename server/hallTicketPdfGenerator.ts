import PDFDocument from 'pdfkit';
import fs from 'fs';
import path from 'path';
import { UPLOAD_PHOTOS_DIR } from './database.ts';
import { resolveConfinedPath } from './security.ts';
import { drawInstitutionalPageBorder } from './reportPdfGenerator.ts';
import { drawSignatureAboveLine, resolveSignatureBufferForLabel } from './signatureHelpers.ts';

const OFFICIAL_HEADER_IMAGE_PATH = path.resolve(
  process.cwd(),
  'public/assets/aistudio/Screenshot_2026-10-30-19-18-32-18_e2d5b3f32b79de1d45acd1fad96fbb0f_ef117906.jpg'
);

const OFFICIAL_LOGO_IMAGE_PATH = path.resolve(
  process.cwd(),
  'public/assets/aistudio/sharana1_f13a014e.jpg'
);

export interface HallTicketTimetableEntry {
  subject_name: string;
  subject_code: string;
  exam_date: string;
  exam_day: string;
  start_time: string;
  end_time: string;
  max_marks: number;
}

export interface HallTicketPdfItem {
  hallTicketNumber: string;
  examName: string;
  examType: string;
  academicYear: string;
  startDate: string;
  endDate: string;
  issueDate: string;
  examCenter: string;
  instructions: string;
  studentName: string;
  admissionNumber: string;
  rollNumber: string;
  fatherName: string;
  motherName: string;
  classId?: number;
  className: string;
  section: string;
  photoUrl?: string;
  schoolName: string;
  schoolAddress: string;
  schoolPhone: string;
  schoolMotto: string;
  timetable: HallTicketTimetableEntry[];
}

function getOfficialHeaderBuffer(): Buffer | null {
  try {
    if (fs.existsSync(OFFICIAL_HEADER_IMAGE_PATH)) {
      return fs.readFileSync(OFFICIAL_HEADER_IMAGE_PATH);
    }
  } catch {
    // ignore missing file
  }
  return null;
}

function getOfficialLogoBuffer(): Buffer | null {
  try {
    if (fs.existsSync(OFFICIAL_LOGO_IMAGE_PATH)) {
      return fs.readFileSync(OFFICIAL_LOGO_IMAGE_PATH);
    }
  } catch {
    // ignore missing file
  }
  return null;
}

function resolveUploadedPhotoPath(photoUrl?: string): string | null {
  if (!photoUrl || !photoUrl.startsWith('/api/files/photos/')) return null;
  const filename = photoUrl.replace('/api/files/photos/', '');
  const fullPath = resolveConfinedPath(UPLOAD_PHOTOS_DIR, filename);
  if (fullPath && fs.existsSync(fullPath)) return fullPath;
  return null;
}

function formatDateDisplay(iso: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '—';
  const [y, m, d] = iso.split('-');
  return `${d}-${m}-${y}`;
}

function drawCircularLogo(
  doc: PDFKit.PDFDocument,
  logoBuf: Buffer,
  centerX: number,
  centerY: number,
  radius: number
): void {
  doc.save();
  doc.circle(centerX, centerY, radius).clip();
  doc.image(logoBuf, centerX - radius, centerY - radius, {
    width: radius * 2,
    height: radius * 2,
  });
  doc.restore();
  doc
    .save()
    .circle(centerX, centerY, radius)
    .lineWidth(1.2)
    .strokeColor('#ffffff')
    .stroke()
    .restore();
}

function drawHallTicketPage(
  doc: PDFKit.PDFDocument,
  item: HallTicketPdfItem,
  headerBuf: Buffer | null,
  logoBuf: Buffer | null,
  pageIndex: number,
  totalPages: number
): void {
  const pageW = doc.page.width; // 595.28
  const pageH = doc.page.height; // 841.89
  const margin = 34;
  const contentW = pageW - margin * 2;

  // Unified institutional double-line border with corner accents
  drawInstitutionalPageBorder(doc);

  let y = 32;

  // 1. Official School Letterhead (preserve original proportions — never stretch)
  if (headerBuf) {
    const maxH = 82;
    doc.image(headerBuf, margin, y, {
      fit: [contentW, maxH],
      align: 'center',
    });
    y += maxH + 4;
  } else {
    // Clean fallback header if letterhead image is unavailable
    if (logoBuf) {
      drawCircularLogo(doc, logoBuf, margin + 26, y + 26, 24);
    }
    doc
      .font('Helvetica-Bold')
      .fontSize(13)
      .fillColor('#1e3a8a')
      .text(item.schoolName || 'SHARNBASVA RESIDENTIAL PUBLIC SCHOOL, SHORAPUR', margin + 56, y + 6, {
        width: contentW - 56,
        align: 'center',
      });
    doc
      .font('Helvetica')
      .fontSize(8.5)
      .fillColor('#334155')
      .text(item.schoolAddress, margin + 56, y + 24, {
        width: contentW - 56,
        align: 'center',
      });
    doc
      .font('Helvetica-Oblique')
      .fontSize(8.5)
      .fillColor('#1d4ed8')
      .text(`"${item.schoolMotto}"`, margin + 56, y + 37, {
        width: contentW - 56,
        align: 'center',
      });
    y += 58;
  }

  // Contact & Motto institutional sub-strip
  doc
    .save()
    .rect(margin, y, contentW, 20)
    .fillColor('#eff6ff')
    .fill()
    .strokeColor('#bfdbfe')
    .lineWidth(0.6)
    .stroke()
    .restore();

  doc
    .font('Helvetica-Bold')
    .fontSize(7.5)
    .fillColor('#1e3a8a')
    .text(
      `${item.schoolAddress}  |  Contact: ${item.schoolPhone}  |  Motto: ${item.schoolMotto}`,
      margin + 6,
      y + 6,
      { width: contentW - 12, align: 'center', lineBreak: false }
    );
  y += 24;

  // 2. Royal-Blue Official Hall Ticket Title Banner with Circular School Logo
  const bannerH = 44;
  doc.save().rect(margin, y, contentW, bannerH).fillColor('#1e3a8a').fill().restore();

  if (logoBuf) {
    drawCircularLogo(doc, logoBuf, margin + 26, y + bannerH / 2, 17);
  }

  doc
    .font('Helvetica-Bold')
    .fontSize(13)
    .fillColor('#ffffff')
    .text('EXAMINATION HALL TICKET', margin + 48, y + 7, {
      width: contentW - 96,
      align: 'center',
    });

  doc
    .font('Helvetica')
    .fontSize(8.5)
    .fillColor('#dbeafe')
    .text(
      `${item.examName} (${item.examType})  ·  Academic Year ${item.academicYear}`,
      margin + 48,
      y + 25,
      { width: contentW - 96, align: 'center' }
    );

  y += bannerH + 10;

  // 3. Hall Ticket Meta Bar (HT Number, Dates, Issue Date, Exam Centre)
  const metaH = item.examCenter ? 32 : 20;
  doc
    .save()
    .rect(margin, y, contentW, metaH)
    .fillColor('#f8fafc')
    .fill()
    .strokeColor('#cbd5e1')
    .lineWidth(0.7)
    .stroke()
    .restore();

  doc
    .font('Helvetica-Bold')
    .fontSize(8)
    .fillColor('#0f172a')
    .text(`Hall Ticket No: ${item.hallTicketNumber}`, margin + 8, y + 6, { width: 175 });
  doc
    .font('Helvetica-Bold')
    .fontSize(8)
    .fillColor('#0f172a')
    .text(
      `Exam Dates: ${formatDateDisplay(item.startDate)} to ${formatDateDisplay(item.endDate)}`,
      margin + 185,
      y + 6,
      { width: 215, align: 'center' }
    );
  doc
    .font('Helvetica')
    .fontSize(8)
    .fillColor('#334155')
    .text(`Issued: ${formatDateDisplay(item.issueDate)}`, margin + contentW - 128, y + 6, {
      width: 120,
      align: 'right',
    });

  if (item.examCenter) {
    doc
      .font('Helvetica-Bold')
      .fontSize(8)
      .fillColor('#1e3a8a')
      .text(`Examination Centre: ${item.examCenter}`, margin + 8, y + 19, {
        width: contentW - 16,
      });
  }

  y += metaH + 10;

  // 4. Student Candidate Information Box + Student Photograph
  const photoBoxW = 78;
  const photoBoxH = 92;
  const infoBoxH = 104;
  const infoW = contentW - photoBoxW - 12;

  doc
    .save()
    .rect(margin, y, infoW, infoBoxH)
    .fillColor('#ffffff')
    .fill()
    .strokeColor('#cbd5e1')
    .lineWidth(0.8)
    .stroke()
    .restore();

  // Header strip inside candidate box
  doc
    .save()
    .rect(margin, y, infoW, 18)
    .fillColor('#f1f5f9')
    .fill()
    .strokeColor('#cbd5e1')
    .lineWidth(0.5)
    .stroke()
    .restore();
  doc
    .font('Helvetica-Bold')
    .fontSize(8)
    .fillColor('#1e3a8a')
    .text('CANDIDATE INFORMATION', margin + 8, y + 5);

  const leftColX = margin + 8;
  const rightColX = margin + infoW / 2 + 4;
  const colW = infoW / 2 - 12;
  const fieldsLeft: Array<[string, string]> = [
    ['Student Name', item.studentName],
    ['Admission No.', item.admissionNumber || '—'],
    ["Father's Name", item.fatherName || '—'],
    ['Class & Section', `${item.className} - Section ${item.section}`],
  ];
  const fieldsRight: Array<[string, string]> = [
    ['Roll Number', item.rollNumber || '—'],
    ['Academic Year', item.academicYear],
    ["Mother's Name", item.motherName || '—'],
    ['Exam Type', item.examType],
  ];

  let fy = y + 24;
  for (let i = 0; i < fieldsLeft.length; i++) {
    const [lk, lv] = fieldsLeft[i];
    const [rk, rv] = fieldsRight[i];

    doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#64748b').text(`${lk}:`, leftColX, fy, {
      width: 72,
    });
    doc
      .font(i === 0 ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(8.5)
      .fillColor('#0f172a')
      .text(lv, leftColX + 74, fy - 0.5, { width: colW - 74, lineBreak: false });

    doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#64748b').text(`${rk}:`, rightColX, fy, {
      width: 68,
    });
    doc
      .font(i === 0 ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(8.5)
      .fillColor(i === 0 ? '#1e3a8a' : '#0f172a')
      .text(rv, rightColX + 70, fy - 0.5, { width: colW - 70, lineBreak: false });

    fy += 19;
  }

  // Student Photo Box
  const photoX = margin + infoW + 12;
  const photoY = y + 6;
  doc
    .save()
    .rect(photoX, photoY, photoBoxW, photoBoxH)
    .fillColor('#f8fafc')
    .fill()
    .strokeColor('#94a3b8')
    .lineWidth(0.8)
    .stroke()
    .restore();

  const resolvedPhoto = resolveUploadedPhotoPath(item.photoUrl);
  if (resolvedPhoto) {
    try {
      doc.image(resolvedPhoto, photoX + 2, photoY + 2, {
        fit: [photoBoxW - 4, photoBoxH - 4],
        align: 'center',
        valign: 'center',
      });
    } catch {
      doc
        .font('Helvetica')
        .fontSize(7)
        .fillColor('#64748b')
        .text('Passport Size\nStudent Photo', photoX + 4, photoY + 34, {
          width: photoBoxW - 8,
          align: 'center',
        });
    }
  } else {
    doc
      .font('Helvetica')
      .fontSize(7.5)
      .fillColor('#64748b')
      .text('Affix Recent\nPassport Size\nPhotograph', photoX + 6, photoY + 28, {
        width: photoBoxW - 12,
        align: 'center',
      });
  }

  y += infoBoxH + 12;

  // 5. Subject-Wise Examination Timetable Table
  doc
    .font('Helvetica-Bold')
    .fontSize(9)
    .fillColor('#1e3a8a')
    .text('SUBJECT-WISE EXAMINATION TIMETABLE', margin, y);
  y += 14;

  const cols = [
    { label: 'Sl.', w: 26, align: 'center' as const },
    { label: 'Date', w: 68, align: 'center' as const },
    { label: 'Day', w: 68, align: 'left' as const },
    { label: 'Subject Name', w: 173, align: 'left' as const },
    { label: 'Code', w: 50, align: 'center' as const },
    { label: 'Timing', w: 96, align: 'center' as const },
    { label: 'Max Marks', w: 54, align: 'right' as const },
  ];

  // Header row
  const thH = 21;
  doc.save().rect(margin, y, contentW, thH).fillColor('#1e3a8a').fill().restore();
  let cx = margin;
  for (const col of cols) {
    doc
      .font('Helvetica-Bold')
      .fontSize(7.5)
      .fillColor('#ffffff')
      .text(col.label, cx + 4, y + 6.5, { width: col.w - 8, align: col.align });
    cx += col.w;
  }
  y += thH;

  // Limit rows cleanly to fit A4 page while still supporting up to 12 subjects comfortably
  const maxRows = Math.min(item.timetable.length, 13);
  const rowH = maxRows > 9 ? 18 : 21;

  if (item.timetable.length === 0) {
    doc
      .save()
      .rect(margin, y, contentW, 24)
      .strokeColor('#cbd5e1')
      .lineWidth(0.6)
      .stroke()
      .restore();
    doc
      .font('Helvetica-Oblique')
      .fontSize(8)
      .fillColor('#64748b')
      .text('No subject examination timetable entries recorded.', margin + 8, y + 7, {
        width: contentW - 16,
        align: 'center',
      });
    y += 28;
  } else {
    for (let i = 0; i < maxRows; i++) {
      const tt = item.timetable[i];
      doc
        .save()
        .rect(margin, y, contentW, rowH)
        .fillColor(i % 2 === 0 ? '#ffffff' : '#f8fafc')
        .fill()
        .strokeColor('#cbd5e1')
        .lineWidth(0.5)
        .stroke()
        .restore();

      const vals = [
        String(i + 1),
        formatDateDisplay(tt.exam_date),
        tt.exam_day || '—',
        tt.subject_name,
        tt.subject_code || '—',
        `${tt.start_time} – ${tt.end_time}`,
        String(tt.max_marks),
      ];

      let rx = margin;
      for (let c = 0; c < cols.length; c++) {
        doc
          .font(c === 3 ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(8)
          .fillColor('#0f172a')
          .text(vals[c], rx + 4, y + (rowH - 9) / 2, {
            width: cols[c].w - 8,
            align: cols[c].align,
            lineBreak: false,
          });
        rx += cols[c].w;
      }
      y += rowH;
    }
    y += 10;
  }

  // 6. Editable Examination Instructions Box
  const rawInstructions = (item.instructions || '').trim();
  const instructionLines = rawInstructions
    ? rawInstructions
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
    : [
        '1. Candidates must carry this official Hall Ticket to the examination hall for every paper.',
        '2. Report to the examination hall at least 15 minutes before the scheduled start time in full school uniform.',
        '3. Electronic gadgets, calculators (unless permitted), and written chits are strictly prohibited.',
      ];

  const instBoxH = Math.min(115, 22 + instructionLines.length * 13 + 8);
  const sigBlockTop = pageH - 114;
  const clampedInstY = Math.min(y, sigBlockTop - instBoxH - 10);

  doc
    .save()
    .rect(margin, clampedInstY, contentW, instBoxH)
    .fillColor('#f8fafc')
    .fill()
    .strokeColor('#cbd5e1')
    .lineWidth(0.7)
    .stroke()
    .restore();

  doc
    .font('Helvetica-Bold')
    .fontSize(8)
    .fillColor('#1e3a8a')
    .text('IMPORTANT EXAMINATION INSTRUCTIONS', margin + 8, clampedInstY + 6);

  let iy = clampedInstY + 20;
  for (const line of instructionLines.slice(0, 6)) {
    doc
      .font('Helvetica')
      .fontSize(7.8)
      .fillColor('#334155')
      .text(line, margin + 8, iy, { width: contentW - 16, lineBreak: false });
    iy += 13;
  }

  // 7. Signature Section (Student line stays blank; Class Teacher & Headmaster render saved digital signatures if available)
  const sigY = pageH - 68;
  const sigLabels = ['Student Signature', 'Class Teacher', 'Headmaster'];
  const sigColW = contentW / 3;

  for (let i = 0; i < sigLabels.length; i++) {
    const sx = margin + i * sigColW;
    const sigBuf = resolveSignatureBufferForLabel(sigLabels[i], { classId: item.classId });
    drawSignatureAboveLine(doc, sigBuf, sx + 12, sigY, sigColW - 24, 28);
    doc
      .save()
      .moveTo(sx + 18, sigY)
      .lineTo(sx + sigColW - 18, sigY)
      .lineWidth(0.8)
      .strokeColor('#475569')
      .stroke()
      .restore();
    doc
      .font('Helvetica-Bold')
      .fontSize(8)
      .fillColor('#0f172a')
      .text(sigLabels[i], sx + 6, sigY + 5, { width: sigColW - 12, align: 'center' });
  }

  // Footer (clear bottom margin temporarily to avoid PDFKit blank overflow page)
  const prevBottomMargin = doc.page.margins.bottom;
  doc.page.margins.bottom = 0;
  doc
    .font('Helvetica')
    .fontSize(7)
    .fillColor('#64748b')
    .text(
      `Sharnbasva Residential Public School, Shorapur · Official Hall Ticket · Page ${pageIndex + 1} of ${totalPages}`,
      margin,
      pageH - 34,
      { width: contentW, align: 'center', lineBreak: false }
    );
  doc.page.margins.bottom = prevBottomMargin;
}

export function generateHallTicketsPdf(items: HallTicketPdfItem[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      layout: 'portrait',
      margin: 30,
      autoFirstPage: false,
      info: {
        Title:
          items.length === 1
            ? `Hall Ticket - ${items[0].studentName} (${items[0].examName})`
            : `Examination Hall Tickets (${items.length} Students)`,
        Author: 'Sharnbasva Residential Public School, Shorapur',
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const headerBuf = getOfficialHeaderBuffer();
    const logoBuf = getOfficialLogoBuffer();

    items.forEach((item, index) => {
      doc.addPage({ size: 'A4', layout: 'portrait', margin: 30 });
      drawHallTicketPage(doc, item, headerBuf, logoBuf, index, items.length);
    });

    doc.end();
  });
}
