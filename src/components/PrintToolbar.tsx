import React, { useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { buildPdfUrl, downloadAuthenticatedFile, triggerNativePrint } from '../lib/api';
import { OfficialSchoolHeader } from './SchoolArtwork';

interface PrintPdfButtonsProps {
  reportType: string;
  params?: Record<string, string | number | boolean | null | undefined>;
  filename: string;
  pdfLabel?: string;
  printLabel?: string;
  compact?: boolean;
  onError?: (msg: string) => void;
}

export function PrintPdfButtons({
  reportType,
  params = {},
  filename,
  pdfLabel = 'Download PDF',
  printLabel = 'Print',
  compact = false,
  onError,
}: PrintPdfButtonsProps) {
  const [downloading, setDownloading] = useState(false);

  const handleDownloadPdf = async () => {
    setDownloading(true);
    try {
      const url = buildPdfUrl(reportType, params);
      await downloadAuthenticatedFile(url, filename);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to generate PDF.';
      onError?.(msg);
    } finally {
      setDownloading(false);
    }
  };

  const baseClass = compact
    ? 'inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer'
    : 'inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer';

  return (
    <div className="inline-flex flex-wrap items-center gap-2 no-print">
      <button
        type="button"
        onClick={handleDownloadPdf}
        disabled={downloading}
        className={`${baseClass} bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-60`}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>{downloading ? 'Generating PDF...' : pdfLabel}</span>
      </button>
      <button
        type="button"
        onClick={() => triggerNativePrint(filename.replace(/\.[^.]+$/, ''))}
        className={`${baseClass} bg-white hover:bg-slate-50 text-slate-800 border border-slate-300`}
      >
        <Printer className="w-3.5 h-3.5 shrink-0" />
        <span>{printLabel}</span>
      </button>
    </div>
  );
}

export function PrintOfficialLetterhead({
  title,
  subtitle,
}: {
  title: string;
  subtitle?: string;
}) {
  const todayStr = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  return (
    <div className="print-only mb-4 pb-3 border-b-2 border-blue-900">
      <OfficialSchoolHeader className="mb-2" />
      <div className="flex items-baseline justify-between gap-4 pt-2 border-t border-blue-900">
        <div>
          <h1 className="text-base font-extrabold text-slate-950 uppercase tracking-tight">
            {title}
          </h1>
          {subtitle && <p className="text-xs text-slate-700 mt-0.5">{subtitle}</p>}
        </div>
        <p className="text-xs font-medium text-slate-600 tabular-nums whitespace-nowrap">
          Date: {todayStr}
        </p>
      </div>
    </div>
  );
}
