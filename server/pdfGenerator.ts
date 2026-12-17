import fs from 'fs';

function escapePdfText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .replace(/[^\x20-\x7E]/g, ' ');
}

function wrapText(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    if (!current) {
      current = w;
    } else if (current.length + 1 + w.length <= maxChars) {
      current += ' ' + w;
    } else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Generates a valid, standards-compliant PDF 1.4 document with clean institutional
 * formatting for SBR Public School study materials and homework sheets.
 */
export function writeAcademicPdf(
  filePath: string,
  options: {
    documentType: string;
    title: string;
    subject: string;
    className: string;
    author: string;
    date: string;
    sections: Array<{ heading: string; body: string[] }>;
  }
): number {
  const commands: string[] = [];

  // Unified Institutional Double-Line Page Border (A4: 595 x 842 pt)
  commands.push('0.118 0.227 0.541 RG 1.5 w 18 18 559 806 re S');
  commands.push('0.576 0.773 0.992 RG 0.6 w 22 22 551 798 re S');
  // Solid corner accents strictly inside the 4pt gap
  commands.push('0.118 0.227 0.541 rg');
  commands.push('18 18 4 4 re f 573 18 4 4 re f 18 820 4 4 re f 573 820 4 4 re f');

  // Royal Blue Institutional Header Banner (safely inside border)
  commands.push('0.118 0.227 0.541 rg');
  commands.push('36 738 523 62 re f');

  // Header Text (White)
  commands.push('1 1 1 rg');
  commands.push('BT /F2 15 Tf 52 776 Td (SBR PUBLIC SCHOOL) Tj ET');
  commands.push(
    'BT /F1 9.5 Tf 52 759 Td (SHARNBASVA RESIDENTIAL PUBLIC SCHOOL, SHORAPUR - KARNATAKA, INDIA) Tj ET'
  );
  commands.push(
    `BT /F2 9 Tf 52 745 Td (${escapePdfText(options.documentType.toUpperCase())}) Tj ET`
  );

  // Document Title & Metadata
  commands.push('0.06 0.09 0.16 rg');
  commands.push(`BT /F2 16 Tf 38 708 Td (${escapePdfText(options.title)}) Tj ET`);

  commands.push('0.32 0.39 0.49 rg');
  const metaLine = `Subject: ${options.subject}   |   Class: ${options.className}   |   Date: ${options.date}`;
  commands.push(`BT /F1 10 Tf 38 690 Td (${escapePdfText(metaLine)}) Tj ET`);
  commands.push(
    `BT /F1 10 Tf 38 675 Td (${escapePdfText(`Prepared by: ${options.author}`)}) Tj ET`
  );

  // Divider line
  commands.push('0.85 0.89 0.94 RG 1 w 38 664 m 557 664 l S');

  let y = 642;
  for (const sec of options.sections) {
    if (y < 96) break;
    commands.push('0.118 0.227 0.541 rg');
    commands.push(`BT /F2 12 Tf 38 ${y} Td (${escapePdfText(sec.heading)}) Tj ET`);
    y -= 18;

    commands.push('0.12 0.16 0.23 rg');
    for (const para of sec.body) {
      const wrapped = wrapText(para, 82);
      for (const line of wrapped) {
        if (y < 80) break;
        commands.push(`BT /F1 10.5 Tf 38 ${y} Td (${escapePdfText(line)}) Tj ET`);
        y -= 15;
      }
      y -= 5;
    }
    y -= 10;
  }

  // Footer safely inside bottom border
  commands.push('0.85 0.89 0.94 RG 0.8 w 38 58 m 557 58 l S');
  commands.push('0.4 0.45 0.53 rg');
  commands.push(
    'BT /F1 8.5 Tf 38 40 Td (SBR Public School, Shorapur - Official Academic Resource. For Registered Students & Faculty Only.) Tj ET'
  );

  const streamContent = commands.join('\n') + '\n';
  const streamLen = Buffer.byteLength(streamContent, 'utf8');

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
    `6 0 obj\n<< /Length ${streamLen} >>\nstream\n${streamContent}endstream\nendobj\n`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }

  const xrefStart = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

  fs.writeFileSync(filePath, pdf, 'utf8');
  return Buffer.byteLength(pdf, 'utf8');
}
