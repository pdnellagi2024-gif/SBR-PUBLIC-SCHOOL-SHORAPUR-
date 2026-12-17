import PDFDocument from 'pdfkit';
import fs from 'fs';
import path from 'path';
import { UPLOAD_PHOTOS_DIR } from './database.ts';
import { resolveConfinedPath } from './security.ts';
import { drawSignatureAboveLine } from './signatureHelpers.ts';

const OFFICIAL_LOGO_IMAGE_PATH = path.resolve(
  process.cwd(),
  'public/assets/aistudio/sharana1_f13a014e.jpg'
);

export interface StarCertificateStudent {
  id: number;
  student_id: number;
  student_code: string;
  student_name: string;
  roll_number?: number;
  class_id: number;
  class_name: string;
  section: string;
  week_start: string;
  week_end: string;
  week_label: string;
  selected_month?: string;
  week_of_month?: string;
  academic_year?: string;
  criteria_classwork?: string;
  criteria_test_scores?: string;
  criteria_improvement?: string;
  criteria_participation?: string;
  achievements?: string;
  appreciation_message?: string;
  photo_url?: string;
  photo_data_url?: string;
  nominated_by_role?: string;
  nominated_by_id?: number | null;
  nominated_by_name?: string;
  approved_by_name?: string;
}

export interface StarCertificateSignatures {
  classTeacher?: Buffer | null;
  coordinator?: Buffer | null;
  headmaster?: Buffer | null;
}

export interface StarCertificateOptions {
  students: StarCertificateStudent[];
  classLabel: string;
  weekLabel: string;
  selectedMonth?: string;
  weekOfMonth?: string;
  monthLabel?: string;
  academicYear?: string;
  generatedBy?: string;
  signatures?: StarCertificateSignatures;
}

function formatAcademicYearDisplay(ay?: string): string {
  const trimmed = (ay || '2026-2027').trim();
  const m = /^(\d{4})\s*[-–]\s*(\d{4})$/.exec(trimmed);
  if (m) return `${m[1]}–${m[2].slice(2)}`;
  return trimmed.replace('-', '–');
}

function formatMonthWeekTitle(selectedMonth?: string, weekOfMonth?: string, fallbackLabel?: string): string {
  const m = (selectedMonth || '').trim();
  const w = (weekOfMonth || '').trim();
  if (m && w) return `${m} – ${w}`;
  if (m) return m;
  if (w) return w;
  return (fallbackLabel || '').trim();
}

function getOfficialLogoBuffer(): Buffer | null {
  try {
    if (fs.existsSync(OFFICIAL_LOGO_IMAGE_PATH)) {
      return fs.readFileSync(OFFICIAL_LOGO_IMAGE_PATH);
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * Resolves a student's saved photo into a JPEG/PNG Buffer suitable for PDFKit.
 * Reads from disk first, then falls back to durable photo_data_url (for Cloud Run restarts).
 * Never returns dummy images.
 */
function resolveStudentPhotoBuffer(student: StarCertificateStudent): Buffer | null {
  // 1. Try disk file in confined UPLOAD_PHOTOS_DIR
  if (student.photo_url && student.photo_url.startsWith('/api/files/photos/')) {
    const filename = student.photo_url.replace('/api/files/photos/', '');
    const fullPath = resolveConfinedPath(UPLOAD_PHOTOS_DIR, filename);
    if (fullPath && fs.existsSync(fullPath)) {
      try {
        const buf = fs.readFileSync(fullPath);
        if (isPdfKitSupportedImage(buf)) return buf;
      } catch {
        // fallback to data url
      }
    }
  }

  // 2. Try durable photo_data_url from SQLite/Firestore
  if (student.photo_data_url) {
    const m = /^data:image\/(jpeg|jpg|png);base64,([A-Za-z0-9+/=]+)$/.exec(student.photo_data_url);
    if (m) {
      try {
        const buf = Buffer.from(m[2], 'base64');
        if (isPdfKitSupportedImage(buf)) return buf;
      } catch {
        // ignore
      }
    }
  }

  return null;
}

function isPdfKitSupportedImage(buf: Buffer): boolean {
  if (!buf || buf.length < 8) return false;
  // JPEG SOI marker FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  // PNG signature 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return true;
  }
  return false;
}

function getInitials(name: string): string {
  return (name || 'S')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');
}

/**
 * Draws a crisp 5-point vector star at (cx, cy) with outer radius R and inner radius r.
 */
function drawVectorStar(
  doc: PDFKit.PDFDocument,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  fillColor: string,
  strokeColor?: string
): void {
  doc.save();
  for (let i = 0; i < 10; i++) {
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    const rad = i % 2 === 0 ? outerR : innerR;
    const x = cx + Math.cos(angle) * rad;
    const y = cy + Math.sin(angle) * rad;
    if (i === 0) doc.moveTo(x, y);
    else doc.lineTo(x, y);
  }
  doc.closePath();
  if (strokeColor) {
    doc.fillAndStroke(fillColor, strokeColor);
  } else {
    doc.fill(fillColor);
  }
  doc.restore();
}

/**
 * Draws a decorative Royal Navy & Warm Gold institutional poster border
 * cleanly around the full A4 page without touching logos, photos, or text.
 */
function drawCertificatePageBorder(doc: PDFKit.PDFDocument): void {
  const pageW = doc.page.width;
  const pageH = doc.page.height;

  doc.save();
  // Soft warm ivory certificate background inside the border
  doc.rect(18, 18, pageW - 36, pageH - 36).fill('#FFFEFA');

  // Outer Royal Navy heavy frame (18pt inset — matches unified app border spec)
  doc
    .rect(18, 18, pageW - 36, pageH - 36)
    .lineWidth(2.2)
    .strokeColor('#1E3A8A')
    .stroke();

  // Middle Warm Gold decorative frame (22pt inset)
  doc
    .rect(22, 22, pageW - 44, pageH - 44)
    .lineWidth(1.0)
    .strokeColor('#D97706')
    .stroke();

  // Inner subtle sky-blue hairline (26pt inset)
  doc
    .rect(26, 26, pageW - 52, pageH - 52)
    .lineWidth(0.45)
    .strokeColor('#93C5FD')
    .stroke();

  // Corner ornaments strictly inside the outer border corners
  const corners: Array<[number, number]> = [
    [18, 18],
    [pageW - 26, 18],
    [18, pageH - 26],
    [pageW - 26, pageH - 26],
  ];
  for (const [cx, cy] of corners) {
    doc.rect(cx, cy, 8, 8).fill('#1E3A8A');
    doc.rect(cx + 2, cy + 2, 4, 4).fill('#F59E0B');
  }
  doc.restore();
}

function drawCircularLogo(
  doc: PDFKit.PDFDocument,
  logoBuf: Buffer | null,
  cx: number,
  cy: number,
  radius: number
): void {
  doc.save();
  doc.circle(cx, cy, radius + 3).fill('#FFFFFF');
  doc.circle(cx, cy, radius + 3).lineWidth(1.5).strokeColor('#D97706').stroke();
  if (logoBuf) {
    try {
      doc.save();
      doc.circle(cx, cy, radius).clip();
      doc.image(logoBuf, cx - radius, cy - radius, { width: radius * 2, height: radius * 2 });
      doc.restore();
      doc.circle(cx, cy, radius).lineWidth(1.0).strokeColor('#1E3A8A').stroke();
    } catch {
      doc.circle(cx, cy, radius).fill('#1E3A8A');
    }
  } else {
    doc.circle(cx, cy, radius).fill('#1E3A8A');
    doc
      .font('Helvetica-Bold')
      .fontSize(radius * 0.65)
      .fillColor('#FFFFFF')
      .text('SBR', cx - radius, cy - radius * 0.35, { width: radius * 2, align: 'center' });
  }
  doc.restore();
}

/**
 * Draws a student's photograph strictly preserving its natural aspect ratio (no cropping/distortion),
 * centered neatly inside a double gold & royal-navy portrait mat.
 */
function drawStudentPhotoFrame(
  doc: PDFKit.PDFDocument,
  student: StarCertificateStudent,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  const photoBuf = resolveStudentPhotoBuffer(student);

  doc.save();
  // Clean white photo mat + outer navy & inner gold borders
  doc.roundedRect(x, y, w, h, 8).fill('#FFFFFF');
  doc.roundedRect(x, y, w, h, 8).lineWidth(1.6).strokeColor('#1E3A8A').stroke();
  doc
    .roundedRect(x + 3, y + 3, w - 6, h - 6, 6)
    .lineWidth(0.9)
    .strokeColor('#D97706')
    .stroke();

  const innerPad = 6;
  const innerX = x + innerPad;
  const innerY = y + innerPad;
  const innerW = w - innerPad * 2;
  const innerH = h - innerPad * 2;

  // Soft neutral canvas behind fitted photo so portrait/landscape photos never stretch or crop faces
  doc.roundedRect(innerX, innerY, innerW, innerH, 4).fill('#F8FAFC');

  if (photoBuf) {
    try {
      doc.save();
      doc.roundedRect(innerX, innerY, innerW, innerH, 4).clip();
      doc.image(photoBuf, innerX, innerY, {
        fit: [innerW, innerH],
        align: 'center',
        valign: 'center',
      });
      doc.restore();
    } catch {
      drawInitialsFallback(doc, student.student_name, innerX, innerY, innerW, innerH);
    }
  } else {
    drawInitialsFallback(doc, student.student_name, innerX, innerY, innerW, innerH);
  }

  doc.restore();
}

function drawInitialsFallback(
  doc: PDFKit.PDFDocument,
  studentName: string,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  doc.roundedRect(x, y, w, h, 4).fill('#EFF6FF');
  const r = Math.min(w, h) * 0.28;
  const cx = x + w / 2;
  const cy = y + h / 2 - 8;
  doc.circle(cx, cy, r).fill('#1E3A8A');
  doc
    .font('Helvetica-Bold')
    .fontSize(Math.max(18, Math.round(r * 0.85)))
    .fillColor('#FDE68A')
    .text(getInitials(studentName), cx - r, cy - r * 0.42, {
      width: r * 2,
      align: 'center',
      lineBreak: false,
    });
  doc
    .font('Helvetica')
    .fontSize(7.5)
    .fillColor('#64748B')
    .text('Photo Not Uploaded', x + 4, y + h - 18, {
      width: w - 8,
      align: 'center',
      lineBreak: false,
    });
}

function collectPdfBuffer(doc: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
}

/**
 * Generates an official A4 Star of the Week Certificate / Poster PDF:
 *  - 1 student  => A4 Portrait Individual Certificate
 *  - 2 students => A4 Landscape Balanced Two-Student Poster
 *  - 3 students => A4 Landscape Balanced Three-Student Poster
 */
export async function generateStarOfWeekPosterPdf(
  options: StarCertificateOptions
): Promise<Buffer> {
  const {
    students,
    classLabel,
    weekLabel,
    selectedMonth,
    weekOfMonth,
    monthLabel,
    academicYear,
    generatedBy,
    signatures,
  } = options;
  if (!students || students.length < 1 || students.length > 3) {
    throw new Error('Star of the Week poster requires 1, 2, or 3 students.');
  }

  const isCombined = students.length >= 2;
  const logoBuf = getOfficialLogoBuffer();

  const doc = new PDFDocument({
    size: 'A4',
    layout: isCombined ? 'landscape' : 'portrait',
    margin: 36,
    info: {
      Title: isCombined
        ? `Star of the Week – ${classLabel} (${students.length} Students)`
        : `Star of the Week – ${students[0].student_name} (${classLabel})`,
      Author: 'SBR Public School, Shorapur',
    },
  });

  const bufferPromise = collectPdfBuffer(doc);
  drawCertificatePageBorder(doc);

  const meta: PosterRenderMeta = {
    classLabel,
    weekLabel,
    selectedMonth: (selectedMonth || '').trim(),
    weekOfMonth: (weekOfMonth || '').trim(),
    monthLabel: (monthLabel || '').trim(),
    academicYear: (academicYear || '2026-2027').trim(),
    generatedBy,
    signatures,
  };

  if (!isCombined) {
    renderIndividualPortraitPoster(doc, students[0], logoBuf, meta);
  } else {
    renderCombinedLandscapePoster(doc, students, logoBuf, meta);
  }

  doc.end();
  return bufferPromise;
}

interface PosterRenderMeta {
  classLabel: string;
  weekLabel: string;
  selectedMonth: string;
  weekOfMonth: string;
  monthLabel: string;
  academicYear: string;
  generatedBy?: string;
  signatures?: StarCertificateSignatures;
}

function renderIndividualPortraitPoster(
  doc: PDFKit.PDFDocument,
  student: StarCertificateStudent,
  logoBuf: Buffer | null,
  meta: PosterRenderMeta
): void {
  const { classLabel, weekLabel, selectedMonth, weekOfMonth, academicYear, generatedBy, signatures } = meta;
  const periodTitle = formatMonthWeekTitle(selectedMonth, weekOfMonth, weekLabel);
  const academicYearDisplay = formatAcademicYearDisplay(academicYear);
  const pageW = doc.page.width; // 595.28
  const pageH = doc.page.height; // 841.89
  const marginX = 42;
  const contentW = pageW - marginX * 2;

  // 1. Top Official School Logo (centered, generous whitespace — completely unobstructed)
  const logoCenterY = 74;
  drawCircularLogo(doc, logoBuf, pageW / 2, logoCenterY, 31);

  // 2. School Name & Address
  let y = 114;
  doc
    .font('Helvetica-Bold')
    .fontSize(17.5)
    .fillColor('#1E3A8A')
    .text('SBR PUBLIC SCHOOL, SHORAPUR', marginX, y, { width: contentW, align: 'center' });
  y += 22;
  doc
    .font('Helvetica')
    .fontSize(9.5)
    .fillColor('#475569')
    .text(
      'Sharnbasva Residential Public School · Hasnapur, Tq. Shorapur, Dist. Yadgir, Karnataka',
      marginX,
      y,
      { width: contentW, align: 'center' }
    );
  y += 14;
  doc
    .font('Helvetica-Oblique')
    .fontSize(8.8)
    .fillColor('#B45309')
    .text('Quality Education, Strong Values, Bright Futures', marginX, y, {
      width: contentW,
      align: 'center',
    });

  // 3. Royal Navy & Gold STAR OF THE WEEK Ribbon Banner
  y += 18;
  const bannerH = 44;
  doc.roundedRect(marginX + 16, y, contentW - 32, bannerH, 8).fill('#1E3A8A');
  doc
    .roundedRect(marginX + 19, y + 3, contentW - 38, bannerH - 6, 6)
    .lineWidth(0.9)
    .strokeColor('#F59E0B')
    .stroke();

  drawVectorStar(doc, marginX + 46, y + bannerH / 2, 10, 4.5, '#FBBF24');
  drawVectorStar(doc, pageW - marginX - 46, y + bannerH / 2, 10, 4.5, '#FBBF24');

  doc
    .font('Helvetica-Bold')
    .fontSize(20)
    .fillColor('#FFFFFF')
    .text('STAR OF THE WEEK', marginX + 64, y + 11, {
      width: contentW - 128,
      align: 'center',
    });

  // 4. Prominent Month – Week & Academic Year Strip directly below STAR OF THE WEEK
  y += bannerH + 10;
  const infoStripH = 44;
  doc.roundedRect(marginX + 20, y, contentW - 40, infoStripH, 6).fill('#FEF3C7');
  doc
    .roundedRect(marginX + 20, y, contentW - 40, infoStripH, 6)
    .lineWidth(0.9)
    .strokeColor('#F59E0B')
    .stroke();
  doc
    .font('Helvetica-Bold')
    .fontSize(12)
    .fillColor('#92400E')
    .text(periodTitle.toUpperCase(), marginX + 26, y + 6, {
      width: contentW - 52,
      align: 'center',
      lineBreak: false,
      ellipsis: true,
    });
  doc
    .font('Helvetica-Bold')
    .fontSize(9.5)
    .fillColor('#1E3A8A')
    .text(`Academic Year: ${academicYearDisplay}   •   ${classLabel}`, marginX + 26, y + 25, {
      width: contentW - 52,
      align: 'center',
      lineBreak: false,
      ellipsis: true,
    });

  // 5. Centered Portrait Student Photograph Frame (equal aspect fit — no cropping)
  y += infoStripH + 10;
  const photoW = 158;
  const photoH = 178;
  const photoX = (pageW - photoW) / 2;
  drawStudentPhotoFrame(doc, student, photoX, y, photoW, photoH);

  // Decorative mini gold stars flanking the photo frame
  drawVectorStar(doc, photoX - 24, y + photoH / 2, 8, 3.6, '#F59E0B');
  drawVectorStar(doc, photoX + photoW + 24, y + photoH / 2, 8, 3.6, '#F59E0B');

  // 6. Student Name directly below photo + Class & ID
  y += photoH + 16;
  doc
    .font('Helvetica-Bold')
    .fontSize(19)
    .fillColor('#0F172A')
    .text(student.student_name.toUpperCase(), marginX, y, {
      width: contentW,
      align: 'center',
    });
  y += 24;
  doc
    .font('Helvetica-Bold')
    .fontSize(10.5)
    .fillColor('#1D4ED8')
    .text(
      `${student.class_name} – Section ${student.section}${
        student.roll_number ? `  ·  Roll #${student.roll_number}` : ''
      }  ·  ID: ${student.student_code}`,
      marginX,
      y,
      { width: contentW, align: 'center' }
    );

  // Gold accent divider
  y += 20;
  doc
    .moveTo(marginX + 110, y)
    .lineTo(pageW - marginX - 110, y)
    .lineWidth(1.2)
    .strokeColor('#F59E0B')
    .stroke();

  // 7. Achievements & Appreciation Message Box
  y += 14;
  const boxX = marginX + 12;
  const boxW = contentW - 24;

  const achievementsText = (student.achievements || '').trim();
  const messageText = (student.appreciation_message || '').trim();

  if (achievementsText) {
    doc
      .font('Helvetica-Bold')
      .fontSize(9)
      .fillColor('#1E3A8A')
      .text('KEY ACHIEVEMENTS', boxX, y, { width: boxW, align: 'center' });
    y += 13;
    doc
      .font('Helvetica')
      .fontSize(10.5)
      .fillColor('#1E293B')
      .text(achievementsText, boxX + 8, y, {
        width: boxW - 16,
        align: 'center',
        height: 46,
        ellipsis: true,
      });
    y += Math.min(48, doc.heightOfString(achievementsText, { width: boxW - 16 }) + 12);
  }

  // Criteria pills line (if present)
  const criteriaItems = [
    student.criteria_classwork ? `Classwork: ${student.criteria_classwork}` : '',
    student.criteria_test_scores ? `Tests: ${student.criteria_test_scores}` : '',
    student.criteria_improvement ? `Improvement: ${student.criteria_improvement}` : '',
    student.criteria_participation ? `Participation: ${student.criteria_participation}` : '',
  ].filter(Boolean);

  if (criteriaItems.length > 0 && y < pageH - 225) {
    const critH = 42;
    doc.roundedRect(boxX, y, boxW, critH, 6).fill('#F8FAFC');
    doc.roundedRect(boxX, y, boxW, critH, 6).lineWidth(0.6).strokeColor('#CBD5E1').stroke();
    doc
      .font('Helvetica')
      .fontSize(8.5)
      .fillColor('#334155')
      .text(criteriaItems.join('   ·   '), boxX + 10, y + 8, {
        width: boxW - 20,
        height: critH - 12,
        align: 'center',
        ellipsis: true,
      });
    y += critH + 12;
  }

  // Warm Appreciation Quote Box (clamped strictly above signature space)
  const quoteText =
    messageText ||
    'Heartiest congratulations on your dedication, discipline, and outstanding weekly performance!';
  const quoteBoxH = 60;
  const quoteY = Math.min(y + 4, pageH - 186);
  doc.roundedRect(boxX, quoteY, boxW, quoteBoxH, 8).fill('#FFFBEB');
  doc.roundedRect(boxX, quoteY, boxW, quoteBoxH, 8).lineWidth(1.0).strokeColor('#F59E0B').stroke();
  doc.rect(boxX, quoteY + 8, 4, quoteBoxH - 16).fill('#D97706');

  doc
    .font('Helvetica-Bold')
    .fontSize(8.5)
    .fillColor('#92400E')
    .text('APPRECIATION MESSAGE', boxX + 14, quoteY + 8, { width: boxW - 28, align: 'center' });
  doc
    .font('Helvetica-Oblique')
    .fontSize(10.4)
    .fillColor('#1E3A8A')
    .text(`"${quoteText}"`, boxX + 16, quoteY + 21, {
      width: boxW - 32,
      height: 34,
      align: 'center',
      ellipsis: true,
    });

  // 8. Official 3-Column Digital Signatures & Footer (strictly bounded, zero overlap)
  const prevBottom = doc.page.margins.bottom;
  doc.page.margins.bottom = 0;

  const sigY = pageH - 72;
  const sigCols: Array<{ label: string; buf: Buffer | null }> = [
    { label: 'Class Teacher', buf: signatures?.classTeacher ?? null },
    { label: 'Coordinator', buf: signatures?.coordinator ?? null },
    { label: 'Headmaster', buf: signatures?.headmaster ?? null },
  ];
  const sigGap = 16;
  const sigAreaX = marginX + 6;
  const sigAreaW = contentW - 12;
  const sigColW = (sigAreaW - sigGap * 2) / 3;

  sigCols.forEach((col, i) => {
    const colX = sigAreaX + i * (sigColW + sigGap);
    drawSignatureAboveLine(doc, col.buf, colX, sigY, sigColW, 28);
    doc
      .moveTo(colX + 6, sigY)
      .lineTo(colX + sigColW - 6, sigY)
      .lineWidth(0.8)
      .strokeColor('#475569')
      .stroke();
    doc
      .font('Helvetica-Bold')
      .fontSize(8.3)
      .fillColor('#1E293B')
      .text(col.label, colX, sigY + 5, {
        width: sigColW,
        align: 'center',
        lineBreak: false,
      });
  });

  doc
    .font('Helvetica')
    .fontSize(7.4)
    .fillColor('#64748B')
    .text(
      `SBR Public School, Shorapur · Official Star of the Week Certificate${
        generatedBy ? ` · Issued by ${generatedBy}` : ''
      }`,
      marginX,
      pageH - 42,
      { width: contentW, align: 'center', lineBreak: false }
    );

  doc.page.margins.bottom = prevBottom;
}

function renderCombinedLandscapePoster(
  doc: PDFKit.PDFDocument,
  students: StarCertificateStudent[],
  logoBuf: Buffer | null,
  meta: PosterRenderMeta
): void {
  const { classLabel, weekLabel, selectedMonth, weekOfMonth, academicYear, generatedBy, signatures } = meta;
  const periodTitle = formatMonthWeekTitle(selectedMonth, weekOfMonth, weekLabel);
  const academicYearDisplay = formatAcademicYearDisplay(academicYear);
  const pageW = doc.page.width; // 841.89
  const pageH = doc.page.height; // 595.28
  const marginX = 38;
  const contentW = pageW - marginX * 2; // 765.89
  const count = students.length; // 2 or 3

  // 1. Official School Header Bar with Unobstructed Circular Logo
  const headerY = 34;
  drawCircularLogo(doc, logoBuf, marginX + 34, headerY + 29, 25);

  doc
    .font('Helvetica-Bold')
    .fontSize(16.5)
    .fillColor('#1E3A8A')
    .text('SBR PUBLIC SCHOOL, SHORAPUR', marginX + 70, headerY + 6, {
      width: contentW - 290,
      align: 'left',
      lineBreak: false,
    });
  doc
    .font('Helvetica')
    .fontSize(8.6)
    .fillColor('#475569')
    .text(
      'Sharnbasva Residential Public School · Hasnapur, Tq. Shorapur, Dist. Yadgir, Karnataka',
      marginX + 70,
      headerY + 26,
      { width: contentW - 290, align: 'left', lineBreak: false }
    );
  doc
    .font('Helvetica-Oblique')
    .fontSize(8.3)
    .fillColor('#B45309')
    .text('Quality Education, Strong Values, Bright Futures', marginX + 70, headerY + 40, {
      width: contentW - 290,
      align: 'left',
      lineBreak: false,
    });

  // Right-side Class & Academic Year badge box
  const badgeW = 248;
  const badgeX = pageW - marginX - badgeW;
  doc.roundedRect(badgeX, headerY + 2, badgeW, 52, 7).fill('#FEF3C7');
  doc
    .roundedRect(badgeX, headerY + 2, badgeW, 52, 7)
    .lineWidth(1.0)
    .strokeColor('#F59E0B')
    .stroke();
  doc
    .font('Helvetica-Bold')
    .fontSize(10)
    .fillColor('#1E3A8A')
    .text(classLabel.toUpperCase(), badgeX + 8, headerY + 9, {
      width: badgeW - 16,
      align: 'center',
      lineBreak: false,
      ellipsis: true,
    });
  doc
    .font('Helvetica-Bold')
    .fontSize(8.8)
    .fillColor('#92400E')
    .text(periodTitle.toUpperCase(), badgeX + 8, headerY + 24, {
      width: badgeW - 16,
      align: 'center',
      lineBreak: false,
      ellipsis: true,
    });
  doc
    .font('Helvetica')
    .fontSize(8)
    .fillColor('#78350F')
    .text(`Academic Year: ${academicYearDisplay}`, badgeX + 8, headerY + 38, {
      width: badgeW - 16,
      align: 'center',
      lineBreak: false,
      ellipsis: true,
    });

  // 2. Full-Width Royal Navy & Gold STAR OF THE WEEK Title Banner
  const bannerY = 94;
  const bannerH = 30;
  doc.roundedRect(marginX, bannerY, contentW, bannerH, 8).fill('#1E3A8A');
  doc
    .roundedRect(marginX + 3, bannerY + 3, contentW - 6, bannerH - 6, 6)
    .lineWidth(0.85)
    .strokeColor('#F59E0B')
    .stroke();

  drawVectorStar(doc, marginX + 28, bannerY + bannerH / 2, 8.5, 3.8, '#FBBF24');
  drawVectorStar(doc, marginX + 52, bannerY + bannerH / 2, 5.5, 2.5, '#FDE68A');
  drawVectorStar(doc, pageW - marginX - 28, bannerY + bannerH / 2, 8.5, 3.8, '#FBBF24');
  drawVectorStar(doc, pageW - marginX - 52, bannerY + bannerH / 2, 5.5, 2.5, '#FDE68A');

  doc
    .font('Helvetica-Bold')
    .fontSize(16.5)
    .fillColor('#FFFFFF')
    .text('STAR OF THE WEEK', marginX + 70, bannerY + 7, {
      width: contentW - 140,
      align: 'center',
      lineBreak: false,
    });

  // 2b. Prominent Month – Week & Academic Year Sub-Header directly below STAR OF THE WEEK
  const subBarY = bannerY + bannerH + 5;
  const subBarH = 22;
  doc.roundedRect(marginX + 80, subBarY, contentW - 160, subBarH, 5).fill('#FEF3C7');
  doc
    .roundedRect(marginX + 80, subBarY, contentW - 160, subBarH, 5)
    .lineWidth(0.8)
    .strokeColor('#F59E0B')
    .stroke();
  doc
    .font('Helvetica-Bold')
    .fontSize(10.2)
    .fillColor('#92400E')
    .text(
      `${periodTitle.toUpperCase()}    •    Academic Year: ${academicYearDisplay}`,
      marginX + 88,
      subBarY + 5,
      {
        width: contentW - 176,
        align: 'center',
        lineBreak: false,
        ellipsis: true,
      }
    );

  // 3. Balanced Student Cards Grid (2-column or 3-column, identical photo sizes & spacing)
  const cardsY = subBarY + subBarH + 7;
  const cardH = 324;
  const gap = count === 2 ? 28 : 16;
  const sideInset = count === 2 ? 32 : 0;
  const totalGridW = contentW - sideInset * 2;
  const cardW = (totalGridW - gap * (count - 1)) / count;

  const photoW = count === 2 ? 138 : 114;
  const photoH = count === 2 ? 146 : 126;

  students.forEach((student, idx) => {
    const cx = marginX + sideInset + idx * (cardW + gap);

    // Card background & crisp border
    doc.roundedRect(cx, cardsY, cardW, cardH, 10).fill('#FFFFFF');
    doc.roundedRect(cx, cardsY, cardW, cardH, 10).lineWidth(1.2).strokeColor('#CBD5E1').stroke();

    // Top golden accent bar on card
    doc.save();
    doc.roundedRect(cx, cardsY, cardW, 24, 10).clip();
    doc.rect(cx, cardsY, cardW, 24).fill('#EFF6FF');
    doc.restore();
    doc
      .moveTo(cx, cardsY + 24)
      .lineTo(cx + cardW, cardsY + 24)
      .lineWidth(0.75)
      .strokeColor('#BFDBFE')
      .stroke();

    // Small star + Star badge inside top strip
    drawVectorStar(doc, cx + 18, cardsY + 12, 5.5, 2.5, '#F59E0B');
    doc
      .font('Helvetica-Bold')
      .fontSize(8)
      .fillColor('#1E3A8A')
      .text(
        `STAR OF THE WEEK · ${student.class_name} (${student.section})`,
        cx + 28,
        cardsY + 8,
        { width: cardW - 38, align: 'left', lineBreak: false, ellipsis: true }
      );

    // Centered, equal-sized photo box (never crops or distorts faces)
    const px = cx + (cardW - photoW) / 2;
    const py = cardsY + 34;
    drawStudentPhotoFrame(doc, student, px, py, photoW, photoH);

    // Student Full Name directly below photo
    let ty = py + photoH + 10;
    doc
      .font('Helvetica-Bold')
      .fontSize(count === 2 ? 13 : 11.2)
      .fillColor('#0F172A')
      .text(student.student_name, cx + 10, ty, {
        width: cardW - 20,
        align: 'center',
        lineBreak: false,
        ellipsis: true,
      });

    ty += count === 2 ? 17 : 15;
    doc
      .font('Helvetica-Bold')
      .fontSize(8.2)
      .fillColor('#1D4ED8')
      .text(
        `${student.class_name} - Sec ${student.section}${
          student.roll_number ? ` · Roll #${student.roll_number}` : ''
        }`,
        cx + 10,
        ty,
        { width: cardW - 20, align: 'center', lineBreak: false, ellipsis: true }
      );

    // Gold divider under student identity
    ty += 14;
    doc
      .moveTo(cx + 28, ty)
      .lineTo(cx + cardW - 28, ty)
      .lineWidth(0.9)
      .strokeColor('#F59E0B')
      .stroke();

    // Achievements line (if present)
    ty += 7;
    const ach = (student.achievements || '').trim();
    const msg = (student.appreciation_message || '').trim();
    const remainingBottom = cardsY + cardH - 10;

    if (ach) {
      const achH = msg ? (count === 2 ? 32 : 34) : remainingBottom - ty;
      doc
        .font('Helvetica-Bold')
        .fontSize(7.5)
        .fillColor('#475569')
        .text('ACHIEVEMENT', cx + 12, ty, { width: cardW - 24, align: 'center', lineBreak: false });
      ty += 10;
      doc
        .font('Helvetica')
        .fontSize(count === 2 ? 8.6 : 8)
        .fillColor('#1E293B')
        .text(ach, cx + 12, ty, {
          width: cardW - 24,
          height: achH,
          align: 'center',
          ellipsis: true,
        });
      ty += achH + 4;
    }

    // Individual Appreciation Message box below name/achievement
    const quoteBoxY = Math.min(ty, remainingBottom - 44);
    const quoteBoxH = Math.max(40, remainingBottom - quoteBoxY);
    doc.roundedRect(cx + 10, quoteBoxY, cardW - 20, quoteBoxH, 6).fill('#FFFBEB');
    doc
      .roundedRect(cx + 10, quoteBoxY, cardW - 20, quoteBoxH, 6)
      .lineWidth(0.75)
      .strokeColor('#F59E0B')
      .stroke();

    const displayQuote =
      msg || ach || 'Congratulations on your outstanding performance this week!';
    doc
      .font('Helvetica-Oblique')
      .fontSize(count === 2 ? 8.8 : 8.1)
      .fillColor('#1E3A8A')
      .text(`"${displayQuote}"`, cx + 16, quoteBoxY + 7, {
        width: cardW - 32,
        height: quoteBoxH - 12,
        align: 'center',
        ellipsis: true,
      });
  });

  // 4. Official 3-Column Digital Signatures & Footer (clear bottom margin to prevent trailing blank page)
  const prevBottom = doc.page.margins.bottom;
  doc.page.margins.bottom = 0;

  const sigY = pageH - 62;
  const sigColW = 190;
  const sigPositions: Array<{ x: number; label: string; buf: Buffer | null }> = [
    { x: marginX + 22, label: 'Class Teacher', buf: signatures?.classTeacher ?? null },
    { x: (pageW - sigColW) / 2, label: 'Coordinator', buf: signatures?.coordinator ?? null },
    { x: pageW - marginX - 22 - sigColW, label: 'Headmaster', buf: signatures?.headmaster ?? null },
  ];

  for (const col of sigPositions) {
    drawSignatureAboveLine(doc, col.buf, col.x, sigY, sigColW, 28);
    doc
      .moveTo(col.x + 12, sigY)
      .lineTo(col.x + sigColW - 12, sigY)
      .lineWidth(0.75)
      .strokeColor('#475569')
      .stroke();
    doc
      .font('Helvetica-Bold')
      .fontSize(8.2)
      .fillColor('#1E293B')
      .text(col.label, col.x, sigY + 4, {
        width: sigColW,
        align: 'center',
        lineBreak: false,
      });
  }

  doc
    .font('Helvetica')
    .fontSize(7.3)
    .fillColor('#64748B')
    .text(
      `SBR Public School, Shorapur · Official Star of the Week Honour Poster (${count} Students)${
        periodTitle ? ` · ${periodTitle}` : ''
      }${generatedBy ? ` · Issued by ${generatedBy}` : ''}`,
      marginX,
      pageH - 40,
      { width: contentW, align: 'center', lineBreak: false }
    );

  doc.page.margins.bottom = prevBottom;
}
