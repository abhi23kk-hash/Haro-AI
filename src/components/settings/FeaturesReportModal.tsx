import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileDown,
  FileText,
  Loader2,
  Printer,
  Share2,
  X,
} from 'lucide-react';
import {
  REPORT_SECTIONS,
  SUMMARY_MATRIX,
  featuresReportToMarkdown,
} from '../../data/featuresReportData';

interface FeaturesReportModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export async function downloadOrShareFeaturesPdf(): Promise<{
  ok: boolean;
  method: 'download' | 'share' | 'error';
  message?: string;
}> {
  try {
    const res = await fetch('/api/features-report.pdf', { cache: 'no-store' });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const blob = await res.blob();
    const pdfBlob =
      blob.type === 'application/pdf'
        ? blob
        : new Blob([blob], { type: 'application/pdf' });

    // On Android Chrome inside an iframe, <a download> is frequently blocked by sandbox/mobile rules,
    // whereas Web Share with a PDF File opens Android's native PDF Viewer / Save to Files sheet!
    const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
    const pdfFile = new File([pdfBlob], 'Haro_App_Features_Report.pdf', {
      type: 'application/pdf',
    });

    if (
      isMobile &&
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function' &&
      navigator.canShare({ files: [pdfFile] })
    ) {
      try {
        await navigator.share({
          title: 'Haro — Complete Application & Feature Report',
          text: 'Complete guide to all features built into Haro.',
          files: [pdfFile],
        });
        return {
          ok: true,
          method: 'share',
          message: 'Opened Android share / PDF viewer sheet.',
        };
      } catch (shareErr: any) {
        if (shareErr?.name === 'AbortError') {
          return { ok: true, method: 'share' };
        }
      }
    }

    const blobUrl = URL.createObjectURL(pdfBlob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = 'Haro_App_Features_Report.pdf';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);

    return {
      ok: true,
      method: 'download',
      message:
        'Download triggered. If your mobile browser blocks downloads inside the preview frame, tap "Share / Open PDF" or "Print / Save PDF".',
    };
  } catch (err: any) {
    return {
      ok: false,
      method: 'error',
      message: err?.message || 'Could not fetch PDF file.',
    };
  }
}

export const FeaturesReportModal: React.FC<FeaturesReportModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [busyAction, setBusyAction] = useState<'pdf' | 'share' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setNotice(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleDownloadPdf = async () => {
    setBusyAction('pdf');
    setNotice(null);
    const result = await downloadOrShareFeaturesPdf();
    setBusyAction(null);
    if (result.message) {
      setNotice(result.message);
    }
  };

  const handleSharePdf = async () => {
    setBusyAction('share');
    setNotice(null);
    try {
      const res = await fetch('/api/features-report.pdf', { cache: 'no-store' });
      const blob = await res.blob();
      const pdfFile = new File([blob], 'Haro_App_Features_Report.pdf', {
        type: 'application/pdf',
      });
      if (
        typeof navigator.share === 'function' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [pdfFile] })
      ) {
        await navigator.share({
          title: 'Haro — Complete Application & Feature Report',
          files: [pdfFile],
        });
        setNotice('Opened system Share / PDF Viewer sheet.');
      } else {
        const result = await downloadOrShareFeaturesPdf();
        if (result.message) setNotice(result.message);
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setNotice('System share sheet is unavailable here. Use Print / Save PDF or read the full report below.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handlePrintPdf = () => {
    setNotice('Opening browser Print / Save as PDF dialog...');
    requestAnimationFrame(() => {
      window.print();
    });
  };

  const handleDownloadMarkdown = () => {
    const md = featuresReportToMarkdown();
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'Haro_App_Features_Report.md';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setNotice('Markdown report (.md) downloaded.');
  };

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(featuresReportToMarkdown());
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setNotice('Could not copy automatically. You can read the full report right below.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#070E1E] text-slate-100 flex flex-col overflow-hidden print:static print:bg-white print:text-slate-900 print:overflow-visible"
      role="dialog"
      aria-modal="true"
      aria-label="Haro Application Features Report"
    >
      {/* Top Bar (Hidden when printing) */}
      <header className="px-4 sm:px-6 py-3.5 border-b border-slate-800 bg-[#0D182E] flex flex-wrap items-center justify-between gap-3 shrink-0 print:hidden">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 flex items-center justify-center shrink-0">
            <FileText className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-semibold text-white truncate">
              Haro — Complete Feature Report
            </h2>
            <p className="text-[11px] text-slate-400 truncate">
              Every module, studio, visualizer, and tool inside the app
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={busyAction !== null}
            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-60"
          >
            {busyAction === 'pdf' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileDown className="w-3.5 h-3.5" />
            )}
            <span>Download PDF</span>
          </button>

          <button
            type="button"
            onClick={handleSharePdf}
            disabled={busyAction !== null}
            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-cyan-500/35 text-cyan-200 text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-60"
            title="Open in mobile PDF viewer or system share sheet"
          >
            {busyAction === 'share' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Share2 className="w-3.5 h-3.5 text-cyan-400" />
            )}
            <span>Share / Open PDF</span>
          </button>

          <button
            type="button"
            onClick={handlePrintPdf}
            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5 text-cyan-400" />
            <span>Save via Print</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadMarkdown}
            className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-cyan-400" />
            <span>.md</span>
          </button>

          <button
            type="button"
            onClick={handleCopyText}
            className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-slate-400" />
            )}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close report"
            className="min-h-[36px] p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {notice && (
        <div className="px-4 sm:px-6 py-2 bg-cyan-950/60 border-b border-cyan-500/30 text-xs text-cyan-200 flex items-center justify-between gap-2 shrink-0 print:hidden">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-cyan-300 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Readable In-App + Print-Ready Document Body */}
      <main className="flex-1 overflow-y-auto px-4 sm:px-8 py-6 print:overflow-visible print:p-0">
        <div className="max-w-4xl mx-auto space-y-6">
          {/* Executive Banner */}
          <div className="rounded-2xl bg-[#0D182E] border border-[#1E3356] p-5 sm:p-7 space-y-3 print:bg-white print:border-slate-300">
            <div className="text-[11px] font-mono uppercase tracking-widest text-cyan-400 print:text-cyan-700">
              Application Capability &amp; Architecture Report
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-white print:text-slate-950">
              Haro — Interactive AI Voice, Exam &amp; STEM Studio
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed print:text-slate-700">
              Complete feature-by-feature guide covering live talking avatars, Universal Exam &amp; Interview Test Studio, interactive STEM visualizers, formal automata, isolated code execution, multimodal vision, real-time widgets, and persistent study exports.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2">
              {[
                { val: '10 Modules', sub: 'Core Feature Pillars' },
                { val: '11 Languages', sub: 'Voice & Auto-Detect' },
                { val: '5 Test Formats', sub: '0–10 Question Studio' },
                { val: '6 Sim Modes', sub: 'Algorithms & Automata' },
              ].map((stat) => (
                <div
                  key={stat.val}
                  className="rounded-xl bg-[#0A1324] border border-slate-800 px-3 py-2.5 print:bg-slate-50 print:border-slate-300"
                >
                  <div className="text-sm font-bold text-cyan-300 tabular-nums print:text-slate-950">
                    {stat.val}
                  </div>
                  <div className="text-[11px] text-slate-400 print:text-slate-600">{stat.sub}</div>
                </div>
              ))}
            </div>
          </div>

          {/* 10 Feature Sections */}
          {REPORT_SECTIONS.map((sec) => (
            <section
              key={sec.number}
              className="rounded-2xl bg-[#0D182E] border border-slate-800 p-5 sm:p-6 space-y-4 print:bg-white print:border-slate-300 print:break-inside-avoid-page"
            >
              <div className="border-l-4 border-cyan-400 pl-3.5 space-y-1">
                <div className="text-[11px] font-mono font-semibold text-cyan-400 print:text-cyan-700">
                  SECTION {sec.number}
                </div>
                <h2 className="text-lg sm:text-xl font-bold text-white print:text-slate-950">
                  {sec.title}
                </h2>
                <p className="text-xs italic text-slate-400 print:text-slate-600">{sec.tagline}</p>
              </div>

              <p className="text-sm text-slate-300 leading-relaxed print:text-slate-700">
                {sec.overview}
              </p>

              <div className="space-y-2.5">
                {sec.items.map((item) => (
                  <div
                    key={item.name}
                    className="rounded-xl bg-[#091224] border border-slate-800/90 p-3.5 space-y-1 print:bg-slate-50 print:border-slate-200"
                  >
                    <div className="text-sm font-semibold text-slate-100 print:text-slate-950">
                      {item.name}
                    </div>
                    <p className="text-xs sm:text-[13px] text-slate-300 leading-relaxed print:text-slate-700">
                      {item.description}
                    </p>
                  </div>
                ))}
              </div>

              <div className="rounded-xl bg-cyan-950/35 border border-cyan-500/30 px-3.5 py-2.5 text-xs text-cyan-100 print:bg-cyan-50 print:border-cyan-300 print:text-slate-900">
                <span className="font-semibold text-cyan-300 print:text-cyan-800">Try it: </span>
                {sec.howToUse}
              </div>
            </section>
          ))}

          {/* Quick-Reference Matrix */}
          <section className="rounded-2xl bg-[#0D182E] border border-slate-800 p-5 sm:p-6 space-y-3 print:bg-white print:border-slate-300">
            <h2 className="text-lg font-bold text-white print:text-slate-950">
              Quick-Reference Feature Matrix
            </h2>
            <div className="overflow-x-auto rounded-xl border border-slate-800 print:border-slate-300">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#091224] text-cyan-300 border-b border-slate-800 print:bg-slate-100 print:text-slate-950 print:border-slate-300">
                    <th className="px-3 py-2.5 font-semibold">Feature Area</th>
                    <th className="px-3 py-2.5 font-semibold">Where to Find It</th>
                    <th className="px-3 py-2.5 font-semibold">Key Capabilities</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 print:divide-slate-200">
                  {SUMMARY_MATRIX.map((row) => (
                    <tr key={row.area} className="hover:bg-slate-900/40">
                      <td className="px-3 py-2.5 font-semibold text-slate-100 print:text-slate-950 whitespace-nowrap">
                        {row.area}
                      </td>
                      <td className="px-3 py-2.5 text-slate-400 print:text-slate-600">
                        {row.surface}
                      </td>
                      <td className="px-3 py-2.5 text-slate-300 print:text-slate-800">
                        {row.keyCapabilities}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
};
