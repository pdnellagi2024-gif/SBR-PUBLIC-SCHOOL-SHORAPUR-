import PDFDocument from 'pdfkit';
import fs from 'fs';
import path from 'path';
import { UPLOAD_PHOTOS_DIR } from './database.ts';
import { resolveConfinedPath } from './security.ts';
import {
  drawSignatureAboveLine,
  resolveSignatureBufferForLabel,
  type PdfSignatureContext,
} from './signatureHelpers.ts';

const OFFICIAL_HEADER_IMAGE_PATH = path.resolve(
  process.cwd(),
  'public/assets/aistudio/Screenshot_2026-10-30-19-18-32-18_e2d5b3f32b79de1d45acd1fad96fbb0f_ef117906.jpg'
);

const OFFICIAL_LOGO_IMAGE_PATH = path.resolve(
  process.cwd(),
  'public/assets/aistudio/sharana1_f13a014e.jpg'
);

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

export interface MarksCardPdfOptions {
  examName: string;
  academicYear: string;
  studentName: string;
  admissionNumber: string;
  studentCode: string;
  fatherName: string;
  className: string;
  section: string;
  rollNumber: string;
  dob: string;
  photoUrl?: string;
  subjects: Array<{ subject: string; maxMarks: number; obtainedMarks: number }>;
  totalMax: number;
  totalObtained: number;
  percentage: number;
  grade: string;
  status: string;
  remarks?: string;
  publishedBy?: string;
  generatedBy?: string;
  signatureContext?: PdfSignatureContext;
}

export interface TableColumn {
  header: string;
  key: string;
  width: number; // proportional weight or exact px (normalized automatically)
  align?: 'left' | 'center' | 'right';
}

export interface KeyValueItem {
  label: string;
  value: string;
}

export interface PdfReportMetadata {
  title: string;
  subtitle?: string;
  generatedBy?: string;
  landscape?: boolean;
}

export interface TableReportOptions extends PdfReportMetadata {
  columns: TableColumn[];
  rows: Array<Record<string, string | number | null | undefined>>;
  summaryLine?: string;
  emptyMessage?: string;
}

export interface ProfileSection {
  heading: string;
  fields: KeyValueItem[];
}

export interface ProfileReportOptions extends PdfReportMetadata {
  photoUrl?: string;
  badgeText?: string;
  sections: ProfileSection[];
  tables?: Array<{
    heading: string;
    columns: TableColumn[];
    rows: Array<Record<string, string | number | null | undefined>>;
  }>;
  signatureBlocks?: string[];
  signatureContext?: PdfSignatureContext;
}

function getOfficialHeaderBuffer(): Buffer | null {
  try {
    if (fs.existsSync(OFFICIAL_HEADER_IMAGE_PATH)) {
      return fs.readFileSync(OFFICIAL_HEADER_IMAGE_PATH);
    }
  } catch {
    // ignore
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

function formatGeneratedDate(): string {
  const d = new Date();
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * Draws the unified SBR Public School double-line institutional border around
 * the full A4/Letter page (portrait or landscape) with generous inset margins so
 * school logos, letterheads, tables, and signatures never overlap the border.
 */
export function drawInstitutionalPageBorder(doc: PDFKit.PDFDocument): void {
  const pageW = doc.page.width;
  const pageH = doc.page.height;
  const outer = 18;
  const inner = 22;

  doc.save();
  // Outer Royal Navy frame
  doc
    .rect(outer, outer, pageW - outer * 2, pageH - outer * 2)
    .lineWidth(1.5)
    .strokeColor('#1E3A8A')
    .stroke();
  // Inner Institutional Sky accent frame
  doc
    .rect(inner, inner, pageW - inner * 2, pageH - inner * 2)
    .lineWidth(0.55)
    .strokeColor('#93C5FD')
    .stroke();
  // Crisp solid corner accents strictly inside the 4pt gap between outer & inner border
  const cornerSize = inner - outer;
  doc.fillColor('#1E3A8A');
  doc.rect(outer, outer, cornerSize, cornerSize).fill();
  doc.rect(pageW - inner, outer, cornerSize, cornerSize).fill();
  doc.rect(outer, pageH - inner, cornerSize, cornerSize).fill();
  doc.rect(pageW - inner, pageH - inner, cornerSize, cornerSize).fill();
  doc.restore();
}

function drawOfficialHeaderOnCurrentPage(
  doc: PDFKit.PDFDocument,
  headerBuf: Buffer | null,
  meta: PdfReportMetadata
): number {
  const marginX = 36;
  const pageWidth = doc.page.width;
  const contentWidth = pageWidth - marginX * 2;
  let y = 32;

  // Draw the exact uploaded official letterhead preserving its 2324:740 aspect ratio (3.1405:1)
  if (headerBuf) {
    const naturalRatio = 2324 / 740;
    const maxHeaderHeight = meta.landscape ? 88 : 104;
    let drawW = contentWidth;
    let drawH = drawW / naturalRatio;
    if (drawH > maxHeaderHeight) {
      drawH = maxHeaderHeight;
      drawW = drawH * naturalRatio;
    }
    const drawX = marginX + (contentWidth - drawW) / 2;
    try {
      doc.image(headerBuf, drawX, y, { width: drawW, height: drawH });
      y += drawH + 8;
    } catch {
      y += 8;
    }
  } else {
    doc
      .font('Helvetica-Bold')
      .fontSize(15)
      .fillColor('#1E3A8A')
      .text('SHARNBASVA RESIDENTIAL PUBLIC SCHOOL, SHORAPUR', marginX, y, {
        width: contentWidth,
        align: 'center',
      });
    y += 22;
  }

  // Crisp divider bar
  doc
    .moveTo(marginX, y)
    .lineTo(pageWidth - marginX, y)
    .lineWidth(1.2)
    .strokeColor('#1E3A8A')
    .stroke();
  y += 8;

  // Document Title & Subtitle bar
  doc
    .font('Helvetica-Bold')
    .fontSize(12.5)
    .fillColor('#0F172A')
    .text(meta.title.toUpperCase(), marginX, y, {
      width: contentWidth - 130,
      align: 'left',
    });

  doc
    .font('Helvetica')
    .fontSize(8.5)
    .fillColor('#475569')
    .text(`Date: ${formatGeneratedDate()}`, pageWidth - marginX - 130, y + 2, {
      width: 130,
      align: 'right',
    });

  y += 16;

  if (meta.subtitle) {
    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor('#334155')
      .text(meta.subtitle, marginX, y, { width: contentWidth, align: 'left' });
    y += 14;
  }

  doc
    .moveTo(marginX, y)
    .lineTo(pageWidth - marginX, y)
    .lineWidth(0.5)
    .strokeColor('#CBD5E1')
    .stroke();

  return y + 10;
}

function stampFootersOnAllPages(doc: PDFKit.PDFDocument, meta: PdfReportMetadata): void {
  const range = doc.bufferedPageRange();
  const totalPages = range.count;
  const marginX = 36;

  for (let i = 0; i < totalPages; i++) {
    doc.switchToPage(range.start + i);
    const pageWidth = doc.page.width;
    const pageHeight = doc.page.height;
    const footerY = pageHeight - 34;

    // Stamp consistent double-line page border on EVERY page
    drawInstitutionalPageBorder(doc);

    // Temporarily clear bottom margin so footer text inside the border never triggers PDFKit auto-pagination
    const prevBottomMargin = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;

    doc
      .moveTo(marginX, footerY - 6)
      .lineTo(pageWidth - marginX, footerY - 6)
      .lineWidth(0.5)
      .strokeColor('#CBD5E1')
      .stroke();

    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor('#64748B')
      .text(
        `SBR Public School, Shorapur · Official Record${meta.generatedBy ? ` · Generated by ${meta.generatedBy}` : ''}`,
        marginX,
        footerY,
        { width: pageWidth - marginX * 2 - 90, align: 'left', lineBreak: false }
      );

    doc
      .font('Helvetica-Bold')
      .fontSize(8)
      .fillColor('#334155')
      .text(`Page ${i + 1} of ${totalPages}`, pageWidth - marginX - 90, footerY, {
        width: 90,
        align: 'right',
        lineBreak: false,
      });

    doc.page.margins.bottom = prevBottomMargin;
  }
}

function collectPdfBuffer(doc: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
}

function computeColumnWidths(columns: TableColumn[], contentWidth: number): number[] {
  const totalWeight = columns.reduce((sum, c) => sum + c.width, 0) || 1;
  return columns.map((c) => (c.width / totalWeight) * contentWidth);
}

function drawTableHeader(
  doc: PDFKit.PDFDocument,
  columns: TableColumn[],
  colWidths: number[],
  marginX: number,
  y: number
): number {
  const headerH = 22;
  const totalW = colWidths.reduce((a, b) => a + b, 0);

  doc.rect(marginX, y, totalW, headerH).fill('#1E3A8A');

  let x = marginX;
  doc.font('Helvetica-Bold').fontSize(8.2).fillColor('#FFFFFF');
  for (let i = 0; i < columns.length; i++) {
    const col = columns[i];
    const w = colWidths[i];
    doc.text(col.header, x + 4, y + 6, {
      width: Math.max(w - 8, 10),
      align: col.align || 'left',
      lineBreak: false,
      ellipsis: true,
    });
    x += w;
  }

  return y + headerH;
}

export async function generateTablePdf(options: TableReportOptions): Promise<Buffer> {
  const headerBuf = getOfficialHeaderBuffer();
  const doc = new PDFDocument({
    size: 'A4',
    layout: options.landscape ? 'landscape' : 'portrait',
    margin: 36,
    bufferPages: true,
    info: {
      Title: options.title,
      Author: 'SBR Public School, Shorapur',
    },
  });

  const bufferPromise = collectPdfBuffer(doc);
  const marginX = 36;
  const contentWidth = doc.page.width - marginX * 2;
  const colWidths = computeColumnWidths(options.columns, contentWidth);
  const bottomLimit = doc.page.height - 54;

  let y = drawOfficialHeaderOnCurrentPage(doc, headerBuf, options);

  if (options.summaryLine) {
    doc
      .font('Helvetica-Bold')
      .fontSize(8.8)
      .fillColor('#1E3A8A')
      .text(options.summaryLine, marginX, y, { width: contentWidth });
    y += 16;
  }

  if (options.rows.length === 0) {
    y = drawTableHeader(doc, options.columns, colWidths, marginX, y);
    doc
      .font('Helvetica')
      .fontSize(9.5)
      .fillColor('#64748B')
      .text(options.emptyMessage || 'No matching records found for the selected filter.', marginX, y + 14, {
        width: contentWidth,
        align: 'center',
      });
  } else {
    y = drawTableHeader(doc, options.columns, colWidths, marginX, y);

    for (let rowIdx = 0; rowIdx < options.rows.length; rowIdx++) {
      const row = options.rows[rowIdx];

      // Calculate required row height across wrapped cells
      doc.font('Helvetica').fontSize(8.2);
      let rowHeight = 18;
      for (let i = 0; i < options.columns.length; i++) {
        const col = options.columns[i];
        const text = String(row[col.key] ?? '');
        const h = doc.heightOfString(text, { width: Math.max(colWidths[i] - 8, 10) });
        if (h + 8 > rowHeight) rowHeight = Math.min(h + 8, 60);
      }

      if (y + rowHeight > bottomLimit) {
        doc.addPage();
        y = drawOfficialHeaderOnCurrentPage(doc, headerBuf, options);
        y = drawTableHeader(doc, options.columns, colWidths, marginX, y);
      }

      const totalW = colWidths.reduce((a, b) => a + b, 0);
      if (rowIdx % 2 === 1) {
        doc.rect(marginX, y, totalW, rowHeight).fill('#F8FAFC');
      }

      // Draw row border
      doc
        .rect(marginX, y, totalW, rowHeight)
        .lineWidth(0.35)
        .strokeColor('#CBD5E1')
        .stroke();

      let x = marginX;
      doc.font('Helvetica').fontSize(8.2).fillColor('#0F172A');
      for (let i = 0; i < options.columns.length; i++) {
        const col = options.columns[i];
        const w = colWidths[i];
        const text = String(row[col.key] ?? '');

        if (i > 0) {
          doc
            .moveTo(x, y)
            .lineTo(x, y + rowHeight)
            .lineWidth(0.25)
            .strokeColor('#E2E8F0')
            .stroke();
        }

        doc.text(text, x + 4, y + 4, {
          width: Math.max(w - 8, 10),
          height: rowHeight - 6,
          align: col.align || 'left',
          ellipsis: true,
        });
        x += w;
      }

      y += rowHeight;
    }
  }

  stampFootersOnAllPages(doc, options);
  doc.end();
  return bufferPromise;
}

export async function generateProfilePdf(options: ProfileReportOptions): Promise<Buffer> {
  const headerBuf = getOfficialHeaderBuffer();
  const doc = new PDFDocument({
    size: 'A4',
    layout: 'portrait',
    margin: 36,
    bufferPages: true,
    info: {
      Title: options.title,
      Author: 'SBR Public School, Shorapur',
    },
  });

  const bufferPromise = collectPdfBuffer(doc);
  const marginX = 36;
  const contentWidth = doc.page.width - marginX * 2;
  const bottomLimit = doc.page.height - 56;

  const ensureSpace = (needed: number, currentY: number): number => {
    if (currentY + needed > bottomLimit) {
      doc.addPage();
      return drawOfficialHeaderOnCurrentPage(doc, headerBuf, options);
    }
    return currentY;
  };

  let y = drawOfficialHeaderOnCurrentPage(doc, headerBuf, options);

  // Photo box on top-right of first section if provided
  const photoPath = resolveUploadedPhotoPath(options.photoUrl);
  const hasPhoto = Boolean(photoPath);
  const photoW = 84;
  const photoH = 98;
  const photoX = marginX + contentWidth - photoW;
  const photoTopY = y;

  if (hasPhoto && photoPath) {
    try {
      doc
        .rect(photoX - 2, photoTopY - 2, photoW + 4, photoH + 4)
        .lineWidth(0.8)
        .strokeColor('#94A3B8')
        .stroke();
      doc.image(photoPath, photoX, photoTopY, { fit: [photoW, photoH], align: 'center', valign: 'center' });
    } catch {
      // ignore unreadable photo
    }
  }

  for (let sIdx = 0; sIdx < options.sections.length; sIdx++) {
    const sec = options.sections[sIdx];
    const effectiveWidth = sIdx === 0 && hasPhoto ? contentWidth - photoW - 14 : contentWidth;

    y = ensureSpace(46, y);

    // Section heading strip
    doc.rect(marginX, y, effectiveWidth, 20).fill('#EFF6FF');
    doc
      .rect(marginX, y, 3.5, 20)
      .fill('#1E3A8A');
    doc
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .fillColor('#1E3A8A')
      .text(sec.heading, marginX + 10, y + 5, { width: effectiveWidth - 16 });
    y += 24;

    // 2-column key-value grid
    const colW = effectiveWidth / 2;
    for (let i = 0; i < sec.fields.length; i += 2) {
      const left = sec.fields[i];
      const right = sec.fields[i + 1];

      doc.font('Helvetica').fontSize(8.8);
      const hLeft = doc.heightOfString(left.value || '—', { width: colW - 12 });
      const hRight = right ? doc.heightOfString(right.value || '—', { width: colW - 12 }) : 0;
      const blockH = Math.max(26, Math.max(hLeft, hRight) + 16);

      y = ensureSpace(blockH, y);

      doc
        .font('Helvetica-Bold')
        .fontSize(7.5)
        .fillColor('#64748B')
        .text(left.label.toUpperCase(), marginX + 4, y, { width: colW - 10 });
      doc
        .font('Helvetica')
        .fontSize(9)
        .fillColor('#0F172A')
        .text(left.value || '—', marginX + 4, y + 10, { width: colW - 10 });

      if (right) {
        doc
          .font('Helvetica-Bold')
          .fontSize(7.5)
          .fillColor('#64748B')
          .text(right.label.toUpperCase(), marginX + colW + 6, y, { width: colW - 10 });
        doc
          .font('Helvetica')
          .fontSize(9)
          .fillColor('#0F172A')
          .text(right.value || '—', marginX + colW + 6, y + 10, { width: colW - 10 });
      }

      y += blockH;
      doc
        .moveTo(marginX, y - 3)
        .lineTo(marginX + effectiveWidth, y - 3)
        .lineWidth(0.3)
        .strokeColor('#E2E8F0')
        .stroke();
    }

    if (sIdx === 0 && hasPhoto && y < photoTopY + photoH + 10) {
      y = photoTopY + photoH + 10;
    } else {
      y += 8;
    }
  }

  // Optional embedded tables (e.g., Marks Table, Attendance Table)
  if (options.tables && options.tables.length > 0) {
    for (const tbl of options.tables) {
      y = ensureSpace(56, y);

      doc.rect(marginX, y, contentWidth, 20).fill('#EFF6FF');
      doc.rect(marginX, y, 3.5, 20).fill('#1E3A8A');
      doc
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .fillColor('#1E3A8A')
        .text(tbl.heading, marginX + 10, y + 5, { width: contentWidth - 16 });
      y += 24;

      const colWidths = computeColumnWidths(tbl.columns, contentWidth);
      y = drawTableHeader(doc, tbl.columns, colWidths, marginX, y);

      if (tbl.rows.length === 0) {
        doc
          .font('Helvetica')
          .fontSize(8.5)
          .fillColor('#64748B')
          .text('No records available.', marginX + 6, y + 6, { width: contentWidth });
        y += 24;
      } else {
        for (let rIdx = 0; rIdx < tbl.rows.length; rIdx++) {
          const row = tbl.rows[rIdx];
          let rowH = 19;
          doc.font('Helvetica').fontSize(8.4);
          for (let cIdx = 0; cIdx < tbl.columns.length; cIdx++) {
            const val = String(row[tbl.columns[cIdx].key] ?? '');
            const h = doc.heightOfString(val, { width: Math.max(colWidths[cIdx] - 8, 10) });
            if (h + 8 > rowH) rowH = Math.min(h + 8, 52);
          }

          if (y + rowH > bottomLimit) {
            doc.addPage();
            y = drawOfficialHeaderOnCurrentPage(doc, headerBuf, options);
            y = drawTableHeader(doc, tbl.columns, colWidths, marginX, y);
          }

          const totalW = colWidths.reduce((a, b) => a + b, 0);
          if (rIdx % 2 === 1) {
            doc.rect(marginX, y, totalW, rowH).fill('#F8FAFC');
          }
          doc.rect(marginX, y, totalW, rowH).lineWidth(0.35).strokeColor('#CBD5E1').stroke();

          let x = marginX;
          doc.font('Helvetica').fontSize(8.4).fillColor('#0F172A');
          for (let cIdx = 0; cIdx < tbl.columns.length; cIdx++) {
            const col = tbl.columns[cIdx];
            const w = colWidths[cIdx];
            doc.text(String(row[col.key] ?? ''), x + 4, y + 5, {
              width: Math.max(w - 8, 10),
              height: rowH - 6,
              align: col.align || 'left',
              ellipsis: true,
            });
            x += w;
          }
          y += rowH;
        }
        y += 10;
      }
    }
  }

  // Optional Signature Block (e.g., Admission Form, Student Profile, Staff Leave, Staff Profile)
  if (options.signatureBlocks && options.signatureBlocks.length > 0) {
    y = ensureSpace(82, y + 16);
    const sigCount = options.signatureBlocks.length;
    const slotW = contentWidth / sigCount;
    const lineY = y + 42;
    for (let i = 0; i < sigCount; i++) {
      const label = options.signatureBlocks[i];
      const sx = marginX + i * slotW + 14;
      const sw = slotW - 28;
      const sigBuf = resolveSignatureBufferForLabel(label, options.signatureContext);
      drawSignatureAboveLine(doc, sigBuf, sx, lineY, sw, 32);
      doc
        .moveTo(sx, lineY)
        .lineTo(sx + sw, lineY)
        .lineWidth(0.7)
        .strokeColor('#475569')
        .stroke();
      doc
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .fillColor('#334155')
        .text(label, sx, lineY + 4, { width: sw, align: 'center' });
    }
  }

  stampFootersOnAllPages(doc, options);
  doc.end();
  return bufferPromise;
}

export async function generateMarksCardPdf(options: MarksCardPdfOptions): Promise<Buffer> {
  const headerBuf = getOfficialHeaderBuffer();
  const logoBuf = getOfficialLogoBuffer();
  const doc = new PDFDocument({
    size: 'A4',
    layout: 'portrait',
    margin: 36,
    bufferPages: true,
    info: {
      Title: `Statement of Marks - ${options.studentName} - ${options.examName}`,
      Author: 'SBR Public School, Shorapur',
    },
  });

  const bufferPromise = collectPdfBuffer(doc);
  const marginX = 36;
  const pageWidth = doc.page.width;
  const contentWidth = pageWidth - marginX * 2;
  const bottomLimit = doc.page.height - 56;

  const meta: PdfReportMetadata = {
    title: 'Statement of Marks',
    subtitle: `${options.examName} · Academic Year ${options.academicYear}`,
    generatedBy: options.generatedBy,
  };

  let y = 32;
  // 1. Official School Letterhead Photograph at top (exact natural 2324:740 aspect ratio)
  if (headerBuf) {
    const naturalRatio = 2324 / 740;
    let drawW = contentWidth;
    let drawH = drawW / naturalRatio;
    if (drawH > 102) {
      drawH = 102;
      drawW = drawH * naturalRatio;
    }
    const drawX = marginX + (contentWidth - drawW) / 2;
    try {
      doc.image(headerBuf, drawX, y, { width: drawW, height: drawH });
      y += drawH + 8;
    } catch {
      y += 8;
    }
  } else {
    doc
      .font('Helvetica-Bold')
      .fontSize(15)
      .fillColor('#1E3A8A')
      .text('SHARNBASVA RESIDENTIAL PUBLIC SCHOOL, SHORAPUR', marginX, y, {
        width: contentWidth,
        align: 'center',
      });
    y += 22;
  }

  // 2. Royal Blue Banner with Circular School Logo + Statement of Marks Heading
  const bannerH = 48;
  doc.rect(marginX, y, contentWidth, bannerH).fill('#1E3A8A');

  if (logoBuf) {
    const r = 19;
    const cx = marginX + 28;
    const cy = y + bannerH / 2;
    try {
      doc.save();
      doc.circle(cx, cy, r).clip();
      doc.image(logoBuf, cx - r, cy - r, { width: r * 2, height: r * 2 });
      doc.restore();
      doc.circle(cx, cy, r).lineWidth(1.4).strokeColor('#FFFFFF').stroke();
    } catch {
      // ignore logo error
    }
  }

  doc
    .font('Helvetica-Bold')
    .fontSize(13)
    .fillColor('#FFFFFF')
    .text('OFFICIAL STATEMENT OF MARKS', marginX + 56, y + 9, {
      width: contentWidth - 112,
      align: 'center',
    });
  doc
    .font('Helvetica')
    .fontSize(9.5)
    .fillColor('#DBEAFE')
    .text(`${options.examName}  |  Academic Year: ${options.academicYear}`, marginX + 56, y + 27, {
      width: contentWidth - 112,
      align: 'center',
    });

  y += bannerH + 12;

  // 3. Candidate Information Box (with Student Photograph if available)
  const photoPath = resolveUploadedPhotoPath(options.photoUrl);
  const hasPhoto = Boolean(photoPath);
  const photoW = 72;
  const photoH = 84;
  const infoBoxH = 92;

  doc
    .rect(marginX, y, contentWidth, infoBoxH)
    .fill('#F8FAFC');
  doc
    .rect(marginX, y, contentWidth, infoBoxH)
    .lineWidth(0.75)
    .strokeColor('#CBD5E1')
    .stroke();

  const textAreaW = hasPhoto ? contentWidth - photoW - 24 : contentWidth - 16;
  const colW = textAreaW / 2;

  const fields: Array<[string, string]> = [
    ['Student Name', options.studentName || '—'],
    ['Admission Number', options.admissionNumber || options.studentCode || '—'],
    ["Father's Name", options.fatherName || '—'],
    ['Class & Section', `${options.className} - Section ${options.section}`],
    ['Roll Number', options.rollNumber ? `#${options.rollNumber}` : '—'],
    ['Date of Birth / ID', `${options.dob || '—'}  (${options.studentCode})`],
  ];

  let fy = y + 8;
  for (let i = 0; i < fields.length; i += 2) {
    const [lLabel, lVal] = fields[i];
    const [rLabel, rVal] = fields[i + 1] || ['', ''];

    doc
      .font('Helvetica-Bold')
      .fontSize(7.2)
      .fillColor('#64748B')
      .text(lLabel.toUpperCase(), marginX + 10, fy, { width: colW - 10, lineBreak: false });
    doc
      .font('Helvetica-Bold')
      .fontSize(9.2)
      .fillColor('#0F172A')
      .text(lVal, marginX + 10, fy + 9, { width: colW - 10, lineBreak: false, ellipsis: true });

    if (rLabel) {
      doc
        .font('Helvetica-Bold')
        .fontSize(7.2)
        .fillColor('#64748B')
        .text(rLabel.toUpperCase(), marginX + 10 + colW, fy, { width: colW - 10, lineBreak: false });
      doc
        .font('Helvetica-Bold')
        .fontSize(9.2)
        .fillColor('#0F172A')
        .text(rVal, marginX + 10 + colW, fy + 9, { width: colW - 10, lineBreak: false, ellipsis: true });
    }
    fy += 27;
  }

  if (hasPhoto && photoPath) {
    const px = marginX + contentWidth - photoW - 8;
    const py = y + 4;
    try {
      doc.rect(px - 1, py - 1, photoW + 2, photoH + 2).lineWidth(0.7).strokeColor('#94A3B8').stroke();
      doc.image(photoPath, px, py, { fit: [photoW, photoH], align: 'center', valign: 'center' });
    } catch {
      // ignore unreadable photo
    }
  }

  y += infoBoxH + 14;

  // 4. Subject-Wise Marks Table
  const columns: TableColumn[] = [
    { header: 'Sr.', key: 'sr', width: 34, align: 'center' },
    { header: 'Subject Name', key: 'subject', width: 225, align: 'left' },
    { header: 'Max Marks', key: 'max', width: 78, align: 'center' },
    { header: 'Marks Obtained', key: 'obt', width: 92, align: 'center' },
    { header: 'Percentage', key: 'pct', width: 74, align: 'center' },
    { header: 'Result', key: 'st', width: 65, align: 'center' },
  ];
  const colWidths = computeColumnWidths(columns, contentWidth);
  y = drawTableHeader(doc, columns, colWidths, marginX, y);

  const subjectRows = options.subjects.map((s, idx) => {
    const pct = s.maxMarks > 0 ? (s.obtainedMarks / s.maxMarks) * 100 : 0;
    return {
      sr: String(idx + 1),
      subject: s.subject,
      max: String(s.maxMarks),
      obt: String(s.obtainedMarks),
      pct: `${pct.toFixed(1)}%`,
      st: pct >= 35 ? 'PASS' : 'FAIL',
    };
  });

  for (let i = 0; i < subjectRows.length; i++) {
    const row = subjectRows[i];
    const rowH = 22;
    if (y + rowH > bottomLimit - 140) {
      doc.addPage();
      y = drawOfficialHeaderOnCurrentPage(doc, headerBuf, meta);
      y = drawTableHeader(doc, columns, colWidths, marginX, y);
    }

    if (i % 2 === 1) {
      doc.rect(marginX, y, contentWidth, rowH).fill('#F8FAFC');
    }
    doc.rect(marginX, y, contentWidth, rowH).lineWidth(0.45).strokeColor('#CBD5E1').stroke();

    let x = marginX;
    for (let c = 0; c < columns.length; c++) {
      const col = columns[c];
      const w = colWidths[c];
      if (c > 0) {
        doc.moveTo(x, y).lineTo(x, y + rowH).lineWidth(0.3).strokeColor('#CBD5E1').stroke();
      }
      const val = String(row[col.key as keyof typeof row] ?? '');
      const isStatus = col.key === 'st';
      doc
        .font(col.key === 'subject' || col.key === 'obt' || isStatus ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(9)
        .fillColor(isStatus ? (val === 'PASS' ? '#047857' : '#BE123C') : '#0F172A')
        .text(val, x + 5, y + 6, {
          width: w - 10,
          align: col.align || 'left',
          lineBreak: false,
          ellipsis: true,
        });
      x += w;
    }
    y += rowH;
  }

  // Grand Total Row
  const totalRowH = 25;
  doc.rect(marginX, y, contentWidth, totalRowH).fill('#EFF6FF');
  doc.rect(marginX, y, contentWidth, totalRowH).lineWidth(0.9).strokeColor('#1E3A8A').stroke();
  const totalValues: Record<string, string> = {
    sr: '',
    subject: 'GRAND TOTAL',
    max: String(options.totalMax),
    obt: String(options.totalObtained),
    pct: `${options.percentage}%`,
    st: options.status.toUpperCase(),
  };
  let tx = marginX;
  for (let c = 0; c < columns.length; c++) {
    const col = columns[c];
    const w = colWidths[c];
    if (c > 0) {
      doc.moveTo(tx, y).lineTo(tx, y + totalRowH).lineWidth(0.4).strokeColor('#93C5FD').stroke();
    }
    doc
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .fillColor(col.key === 'st' ? (options.status === 'Pass' ? '#047857' : '#BE123C') : '#1E3A8A')
      .text(totalValues[col.key] || '', tx + 5, y + 7, {
        width: w - 10,
        align: col.align || 'left',
        lineBreak: false,
      });
    tx += w;
  }
  y += totalRowH + 14;

  // 5. Consolidated Result Summary Strip (4 KPI cells)
  const summaryH = 44;
  doc.rect(marginX, y, contentWidth, summaryH).fill('#FFFFFF');
  doc.rect(marginX, y, contentWidth, summaryH).lineWidth(0.8).strokeColor('#94A3B8').stroke();

  const summaryCells = [
    { label: 'TOTAL MARKS', value: `${options.totalObtained} / ${options.totalMax}`, color: '#0F172A' },
    { label: 'PERCENTAGE', value: `${options.percentage}%`, color: '#1E3A8A' },
    { label: 'OVERALL GRADE', value: `Grade ${options.grade}`, color: '#1E3A8A' },
    {
      label: 'FINAL RESULT',
      value: options.status.toUpperCase(),
      color: options.status === 'Pass' ? '#047857' : '#BE123C',
    },
  ];
  const cellW = contentWidth / summaryCells.length;
  for (let i = 0; i < summaryCells.length; i++) {
    const cx = marginX + i * cellW;
    if (i > 0) {
      doc.moveTo(cx, y).lineTo(cx, y + summaryH).lineWidth(0.5).strokeColor('#CBD5E1').stroke();
    }
    doc
      .font('Helvetica-Bold')
      .fontSize(7.2)
      .fillColor('#64748B')
      .text(summaryCells[i].label, cx + 4, y + 8, { width: cellW - 8, align: 'center' });
    doc
      .font('Helvetica-Bold')
      .fontSize(11.5)
      .fillColor(summaryCells[i].color)
      .text(summaryCells[i].value, cx + 4, y + 21, { width: cellW - 8, align: 'center' });
  }
  y += summaryH + 12;

  // 6. Remarks & Verification Note
  doc
    .font('Helvetica-Bold')
    .fontSize(8.5)
    .fillColor('#334155')
    .text('Remarks: ', marginX, y, { continued: true })
    .font('Helvetica')
    .fillColor('#0F172A')
    .text(options.remarks || 'Satisfactory academic performance.');
  y += 16;

  doc
    .font('Helvetica')
    .fontSize(8)
    .fillColor('#64748B')
    .text(
      `Published By: ${options.publishedBy || 'Examination Cell'}  ·  Date of Issue: ${formatGeneratedDate()}  ·  Grading Scale: A+ (90%+), A (80%+), B+ (70%+), B (60%+), C (50%+), D (35%+), F (<35%)`,
      marginX,
      y,
      { width: contentWidth }
    );
  y += 28;

  // 7. Signature Blocks (strictly Class Teacher, Coordinator, Headmaster)
  const sigLabels = ['Class Teacher', 'Coordinator', 'Headmaster'];
  const slotW = contentWidth / sigLabels.length;
  const sigY = Math.max(y + 34, Math.min(doc.page.height - 96, y + 40));
  for (let i = 0; i < sigLabels.length; i++) {
    const sx = marginX + i * slotW + 14;
    const sw = slotW - 28;
    const sigBuf = resolveSignatureBufferForLabel(sigLabels[i], options.signatureContext);
    drawSignatureAboveLine(doc, sigBuf, sx, sigY, sw, 28);
    doc.moveTo(sx, sigY).lineTo(sx + sw, sigY).lineWidth(0.75).strokeColor('#475569').stroke();
    doc
      .font('Helvetica-Bold')
      .fontSize(8.5)
      .fillColor('#1E293B')
      .text(sigLabels[i], sx, sigY + 5, { width: sw, align: 'center' });
  }

  stampFootersOnAllPages(doc, meta);
  doc.end();
  return bufferPromise;
}
