import React, { useEffect, useState } from 'react';
import { 
  Copy, 
  Check, 
  ExternalLink, 
  Terminal, 
  Code2, 
  Link2, 
  Table as TableIcon, 
  ListOrdered,
  Sparkles,
  Play,
  RotateCw,
  Maximize2,
  Minimize2,
  Download,
  AlertTriangle,
  Eye,
  Loader2,
  ShieldCheck,
  X,
  ClipboardList,
  ArrowRight,
} from 'lucide-react';
import { VisualContentData } from '../../types';
import { ImageArtifactCard } from './ImageArtifactCard';
import { MathResponseCard } from './MathResponseCard';
import { DiagramArtifactCard } from './DiagramArtifactCard';
import { UniversalVisualizerCard } from './UniversalVisualizerCard';
import { QuizFlashcardCard } from './QuizFlashcardCard';
import { SourceSummaryCard } from './SourceSummaryCard';
import { ClarificationCard } from './ClarificationCard';
import { CricketScoreCard, MarketTickerCard, WeatherCard } from './LivePulseCards';
import { ExamSetupCard } from './ExamSetupCard';
import { ExamTestCard } from './ExamTestCard';
import type { ExamSetupConfig, SavedExamTest } from '../../types';

interface VisualResponseCardProps {
  content: VisualContentData;
  onOpenWebsite?: (url: string, title?: string) => void;
  onRetryImage?: (prompt: string) => void;
  onEditImage?: (
    instruction: string,
    source: { imageUrl: string; prompt?: string; title?: string }
  ) => void;
  onRefineDiagram?: (
    instruction: string,
    diagram: { diagramCode: string; title?: string }
  ) => void;
  onSpeakText?: (text: string) => void;
  onRequestCustomSimulation?: (promptText: string) => void;
  onSubmitClarification?: (resolvedQuery: string, isCustomInput?: boolean) => void;
  onExamTestGenerated?: (test: SavedExamTest, introText: string) => void;
  onSavedTestsChanged?: () => void;
  onOpenSavedTest?: (test: SavedExamTest) => void;
  onOpenExamStudio?: (
    view: 'setup' | 'test',
    payload: { setup?: ExamSetupConfig; test?: SavedExamTest; title?: string }
  ) => void;
}

export const VisualResponseCard: React.FC<VisualResponseCardProps> = ({
  content,
  onOpenWebsite,
  onRetryImage,
  onEditImage,
  onRefineDiagram,
  onSpeakText,
  onRequestCustomSimulation,
  onSubmitClarification,
  onExamTestGenerated,
  onSavedTestsChanged,
  onOpenSavedTest,
  onOpenExamStudio,
}) => {
  const [copied, setCopied] = useState(false);
  
  // Code runner state
  const [isExecuting, setIsExecuting] = useState(false);
  const [executionOutput, setExecutionOutput] = useState<{ stdout: string; stderr: string; exitCode: number | null; timeMs: number } | null>(() =>
    content.executionOutput || content.executionError
      ? {
          stdout: content.executionOutput || '',
          stderr: content.executionError || '',
          exitCode: content.executionError ? 1 : 0,
          timeMs: content.executionTimeMs || 0,
        }
      : null
  );

  useEffect(() => {
    if (content.executionOutput || content.executionError) {
      setExecutionOutput({
        stdout: content.executionOutput || '',
        stderr: content.executionError || '',
        exitCode: content.executionError ? 1 : 0,
        timeMs: content.executionTimeMs || 0,
      });
    } else {
      setExecutionOutput(null);
    }
  }, [content.code, content.executionOutput, content.executionError, content.executionTimeMs]);
  
  // Code vs Live Preview toggle
  const [activeTab, setActiveTab] = useState<'code' | 'preview'>('code');
  const [previewKey, setPreviewKey] = useState(0);
  const [isFullscreenPreview, setIsFullscreenPreview] = useState(false);

  // External Website Confirmation Modal
  const [showWebsiteConfirmModal, setShowWebsiteConfirmModal] = useState(false);

  // Image Lightbox Modal
  const [showImageLightbox, setShowImageLightbox] = useState(false);

  const handleCopy = (textToCopy: string) => {
    if (!textToCopy) return;
    navigator.clipboard.writeText(textToCopy);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleRunCode = async () => {
    if (!content.code || isExecuting) return;
    setIsExecuting(true);
    setExecutionOutput(null);

    try {
      const res = await fetch('/api/execute-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: content.code,
          language: content.language || 'python',
        }),
      });
      const data = await res.json();
      setExecutionOutput({
        stdout: data.stdout || '',
        stderr: data.stderr || '',
        exitCode: data.exitCode,
        timeMs: data.executionTimeMs || 0,
      });
    } catch (err: any) {
      setExecutionOutput({
        stdout: '',
        stderr: `Execution request error: ${err.message}`,
        exitCode: 1,
        timeMs: 0,
      });
    } finally {
      setIsExecuting(false);
    }
  };

  const safeUrl = (() => {
    if (!content.url) return null;
    try {
      const parsed = new URL(content.url);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : null;
    } catch {
      return null;
    }
  })();

  const handleConfirmOpenWebsite = () => {
    if (safeUrl && onOpenWebsite) {
      onOpenWebsite(safeUrl, content.title);
    }
    setShowWebsiteConfirmModal(false);
  };

  const isWebCode = 
    content.language === 'html' || 
    content.language === 'javascript' || 
    content.language === 'js' || 
    content.language === 'jsx' || 
    content.language === 'react' ||
    content.language === 'tsx';

  // Build sandboxed HTML iframe document
  const generatePreviewSrcDoc = () => {
    if (!content.code) return '';
    const raw = content.code.trim();

    if (raw.startsWith('<!DOCTYPE') || raw.startsWith('<html') || raw.includes('<html>')) {
      return raw;
    }

    // Wrap React or standard JS / HTML
    const isReact = raw.includes('export default') || raw.includes('function ') || raw.includes('const ') && raw.includes('return');
    if (isReact) {
      const escapedCode = raw
        .replace(/<\/script>/gi, '<\\/script>')
        .replace(/export\s+default\s+/g, 'const __Component = ');
      return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <script src="https://cdn.tailwindcss.com"></script>
    <script src="https://unpkg.com/react@18/umd/react.production.min.js"></script>
    <script src="https://unpkg.com/react-dom@18/umd/react-dom.production.min.js"></script>
    <script src="https://unpkg.com/@babel/standalone/babel.min.js"></script>
    <style>body { background: #0f172a; color: #f8fafc; font-family: ui-sans-serif, system-ui, sans-serif; padding: 1.5rem; }</style>
  </head>
  <body>
    <div id="root"></div>
    <script type="text/babel">
      ${escapedCode}
      const ComponentToRender = typeof __Component !== 'undefined' ? __Component : () => <div>Component Loaded</div>;
      ReactDOM.createRoot(document.getElementById('root')).render(<ComponentToRender />);
    </script>
  </body>
</html>`;
    }

    return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <script src="https://cdn.tailwindcss.com"></script>
    <style>body { background: #0f172a; color: #f8fafc; font-family: ui-sans-serif, system-ui, sans-serif; padding: 1rem; }</style>
  </head>
  <body>
    ${raw}
  </body>
</html>`;
  };

  // 1. Code Block Visual Display with Execution & Live Preview
  if (content.type === 'code' && content.code) {
    const language = (content.language || 'code').toLowerCase();
    const canRun = language === 'python' || language === 'py' || language === 'javascript' || language === 'js';

    return (
      <div className="w-full my-2.5 rounded-xl overflow-hidden border border-slate-800 bg-slate-950/95 shadow-xl transition-all">
        {/* Header Bar */}
        <div className="flex items-center justify-between px-3.5 py-2.5 bg-slate-900/90 border-b border-slate-800/80 text-xs font-mono">
          <div className="flex items-center gap-2">
            <Code2 className="w-3.5 h-3.5 text-cyan-400" />
            <span className="text-slate-300 font-medium truncate max-w-[200px] sm:max-w-xs">
              {content.title || `${language.toUpperCase()} Snippet`}
            </span>
            <span className="px-1.5 py-0.5 rounded text-[10px] bg-cyan-950/60 text-cyan-300 border border-cyan-500/20 uppercase">
              {language}
            </span>
            {content.executionVerified && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-emerald-950/70 text-emerald-300 border border-emerald-500/25">
                <ShieldCheck className="w-3 h-3 text-emerald-400" />
                Self-Tested
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {/* Live Preview Toggle for Web/React Code */}
            {isWebCode && (
              <div className="flex items-center rounded-lg bg-slate-800/90 p-0.5 border border-slate-700/60">
                <button
                  onClick={() => setActiveTab('code')}
                  className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition ${
                    activeTab === 'code' ? 'bg-cyan-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Code
                </button>
                <button
                  onClick={() => setActiveTab('preview')}
                  className={`px-2 py-0.5 rounded-md text-[11px] font-medium flex items-center gap-1 transition ${
                    activeTab === 'preview' ? 'bg-cyan-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Eye className="w-3 h-3" />
                  Preview
                </button>
              </div>
            )}

            {/* Run Code Button */}
            {canRun && (
              <button
                onClick={handleRunCode}
                disabled={isExecuting}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium text-emerald-300 bg-emerald-950/80 hover:bg-emerald-900/80 border border-emerald-500/30 transition disabled:opacity-50"
                title="Execute code in safe isolated sandbox"
              >
                {isExecuting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
                    <span>Running...</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3 h-3 text-emerald-400 fill-emerald-400" />
                    <span>Run Code</span>
                  </>
                )}
              </button>
            )}

            {/* Copy Button */}
            <button
              onClick={() => handleCopy(content.code || '')}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium text-slate-300 hover:text-white bg-slate-800/80 hover:bg-slate-700/80 transition"
              title="Copy code to clipboard"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-emerald-400">Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-slate-400" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Tab 1: Code View */}
        {activeTab === 'code' && (
          <div className="p-3.5 overflow-x-auto max-h-80 overflow-y-auto font-mono text-xs sm:text-sm text-cyan-100/90 leading-relaxed scrollbar-thin scrollbar-thumb-slate-700 scrollbar-track-transparent">
            <pre className="whitespace-pre">{content.code}</pre>
          </div>
        )}

        {/* Tab 2: Live Sandboxed Preview */}
        {activeTab === 'preview' && (
          <div className="relative bg-slate-900/95 border-b border-slate-800/80">
            <div className="flex items-center justify-between px-3 py-1.5 bg-slate-950/70 border-b border-slate-800/50 text-[11px] text-slate-400">
              <span className="text-emerald-400 font-medium">
                Isolated Live Sandbox
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setPreviewKey((k) => k + 1)}
                  className="p-1 hover:text-slate-200 transition"
                  title="Reload preview"
                >
                  <RotateCw className="w-3 h-3" />
                </button>
                <button
                  onClick={() => setIsFullscreenPreview(true)}
                  className="p-1 hover:text-slate-200 transition"
                  title="Fullscreen preview"
                >
                  <Maximize2 className="w-3 h-3" />
                </button>
              </div>
            </div>
            <iframe
              key={previewKey}
              sandbox="allow-scripts"
              srcDoc={generatePreviewSrcDoc()}
              title="Live Component Preview"
              className="w-full h-64 border-none bg-slate-950"
            />
          </div>
        )}

        {/* Output Panel for Code Execution */}
        {executionOutput && (
          <div className="border-t border-slate-800/90 bg-slate-950/90 p-3 font-mono text-xs">
            <div className="flex items-center justify-between pb-1.5 mb-1.5 border-b border-slate-800/60">
              <div className="flex items-center gap-2">
                <Terminal className="w-3.5 h-3.5 text-cyan-400" />
                <span className="font-semibold text-slate-200">Execution Output</span>
                <span className={`px-1.5 py-0.2 rounded text-[10px] ${
                  executionOutput.exitCode === 0 ? 'bg-emerald-950 text-emerald-400 border border-emerald-500/20' : 'bg-rose-950 text-rose-400 border border-rose-500/20'
                }`}>
                  {executionOutput.exitCode === 0 ? 'Exit 0 (Success)' : `Exit ${executionOutput.exitCode ?? 'Err'}`}
                </span>
                <span className="text-slate-500 text-[10px]">{executionOutput.timeMs}ms</span>
              </div>
              <button
                onClick={() => setExecutionOutput(null)}
                className="text-slate-500 hover:text-slate-300 text-[10px]"
              >
                Clear
              </button>
            </div>

            {executionOutput.stdout && (
              <div className="text-emerald-300/90 whitespace-pre-wrap leading-relaxed max-h-48 overflow-y-auto">
                {executionOutput.stdout}
              </div>
            )}
            {executionOutput.stderr && (
              <div className="text-rose-400/90 whitespace-pre-wrap leading-relaxed max-h-48 overflow-y-auto mt-1">
                {executionOutput.stderr}
              </div>
            )}
            {!executionOutput.stdout && !executionOutput.stderr && (
              <div className="text-slate-500 italic">Code finished with no output.</div>
            )}
          </div>
        )}

        {content.summary && (
          <div className="px-3.5 py-2 border-t border-slate-800/60 bg-slate-900/40 text-[11px] text-slate-400">
            {content.summary}
          </div>
        )}

        {/* Fullscreen Preview Modal */}
        {isFullscreenPreview && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex flex-col p-4 sm:p-6 animate-fadeIn">
            <div className="flex items-center justify-between pb-3 text-white">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-cyan-400" />
                <h3 className="font-semibold text-sm">{content.title || 'Live Preview'}</h3>
              </div>
              <button
                onClick={() => setIsFullscreenPreview(false)}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
              >
                <Minimize2 className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 rounded-xl overflow-hidden border border-slate-700 bg-slate-950">
              <iframe
                sandbox="allow-scripts"
                srcDoc={generatePreviewSrcDoc()}
                title="Fullscreen Preview"
                className="w-full h-full border-none"
              />
            </div>
          </div>
        )}
      </div>
    );
  }

  // 2. Link / Official Portal Visual Card with Explicit Confirmation Modal
  if (content.type === 'link' && safeUrl) {
    return (
      <div className="w-full my-2.5 p-3.5 rounded-xl border border-cyan-500/30 bg-gradient-to-r from-slate-900/90 via-slate-900/70 to-cyan-950/30 shadow-lg backdrop-blur-sm transition-all hover:border-cyan-500/50">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="p-2 rounded-lg bg-cyan-500/10 border border-cyan-500/20 text-cyan-400 shrink-0 mt-0.5 sm:mt-0">
              <Link2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="text-sm font-semibold text-slate-100 truncate">
                  {content.title || 'Official Portal'}
                </h4>
                <span className="text-[11px] text-emerald-400 font-medium">
                  · Verified URL
                </span>
              </div>
              <p className="text-xs font-mono text-cyan-300/80 truncate mt-0.5">
                {safeUrl}
              </p>
              {content.summary && (
                <p className="text-xs text-slate-400 mt-1">
                  {content.summary}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleCopy(safeUrl)}
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 transition flex items-center gap-1.5 cursor-pointer"
              title="Copy link"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-emerald-400">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-slate-400" />
                  <span>Copy</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowWebsiteConfirmModal(true)}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-white bg-cyan-600 hover:bg-cyan-500 transition shadow-md shadow-cyan-950 flex items-center gap-1.5 cursor-pointer"
            >
              <span>{content.urlLabel || 'Open Link'}</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {showWebsiteConfirmModal && (
          <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn">
            <div className="max-w-md w-full bg-slate-900 border border-cyan-500/30 rounded-2xl p-5 shadow-2xl space-y-4">
              <div className="flex items-start gap-3">
                <div className="p-2.5 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-cyan-400 shrink-0">
                  <ExternalLink className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-base font-semibold text-white">
                    Open External Website?
                  </h3>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    You are about to navigate outside the application to:
                  </p>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 space-y-1">
                <div className="text-xs font-semibold text-slate-200">
                  {content.title || 'Official Website'}
                </div>
                <div className="text-xs font-mono text-cyan-400 break-all">
                  {safeUrl}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowWebsiteConfirmModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-medium text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 transition cursor-pointer"
                >
                  Cancel
                </button>
                <a
                  href={safeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={handleConfirmOpenWebsite}
                  className="px-4 py-2 rounded-xl text-xs font-medium text-white bg-cyan-600 hover:bg-cyan-500 transition shadow-lg shadow-cyan-950 flex items-center gap-1.5"
                >
                  <span>OK, Open Website</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // 3. Image Generation Result Card
  if (content.type === 'image') {
    return <ImageArtifactCard content={content} onRetry={onRetryImage} onEditImage={onEditImage} />;
  }

  // 4. Command Visual Block
  if (content.type === 'command' && content.command) {
    return (
      <div className="w-full my-2.5 rounded-xl overflow-hidden border border-slate-800 bg-slate-950 shadow-lg">
        <div className="flex items-center justify-between px-3.5 py-2 bg-slate-900 border-b border-slate-800/80 text-xs font-mono">
          <div className="flex items-center gap-2">
            <Terminal className="w-3.5 h-3.5 text-amber-400" />
            <span className="text-slate-300 font-medium">
              {content.title || 'Terminal Command'}
            </span>
          </div>
          <button
            onClick={() => handleCopy(content.command || '')}
            className="flex items-center gap-1 px-2.5 py-0.5 rounded text-xs text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 transition"
          >
            {copied ? (
              <>
                <Check className="w-3 h-3 text-emerald-400" />
                <span className="text-emerald-400">Copied!</span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3 text-slate-400" />
                <span>Copy Command</span>
              </>
            )}
          </button>
        </div>
        <div className="p-3 font-mono text-xs sm:text-sm text-emerald-400 bg-slate-950/80 flex items-center gap-2 overflow-x-auto">
          <span className="text-slate-500 select-none">$</span>
          <span className="whitespace-pre">{content.command}</span>
        </div>
        {content.summary && (
          <div className="px-3.5 py-1.5 border-t border-slate-800/60 bg-slate-900/30 text-[11px] text-slate-400">
            {content.summary}
          </div>
        )}
      </div>
    );
  }

  // 5. Comparison Table Visual Display
  if (content.type === 'table' && content.tableHeaders && content.tableRows) {
    return (
      <div className="w-full my-2.5 rounded-xl overflow-hidden border border-slate-800 bg-slate-950/90 shadow-xl">
        {content.title && (
          <div className="flex items-center gap-2 px-3.5 py-2 bg-slate-900/90 border-b border-slate-800 text-xs font-semibold text-slate-200">
            <TableIcon className="w-3.5 h-3.5 text-cyan-400" />
            <span>{content.title}</span>
          </div>
        )}
        <div className="overflow-x-auto max-h-72 overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-900 text-slate-300 border-b border-slate-800 font-mono text-[11px]">
              <tr>
                {content.tableHeaders.map((header, idx) => (
                  <th key={idx} className="px-3 py-2 font-semibold">
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {content.tableRows.map((row, rowIdx) => (
                <tr key={rowIdx} className="hover:bg-slate-900/40 transition">
                  {row.map((cell, cellIdx) => (
                    <td key={cellIdx} className="px-3 py-2 text-slate-300">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // 6. Steps / Structured List Visual Display
  if ((content.type === 'steps' || content.type === 'list') && content.items && content.items.length > 0) {
    return (
      <div className="w-full my-2.5 rounded-xl p-3.5 border border-slate-800 bg-slate-950/80 shadow-lg space-y-2">
        <div className="flex items-center gap-2 pb-1.5 border-b border-slate-800 text-xs font-semibold text-slate-200">
          {content.type === 'steps' ? (
            <ListOrdered className="w-3.5 h-3.5 text-cyan-400" />
          ) : (
            <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
          )}
          <span>{content.title || (content.type === 'steps' ? 'Step-by-Step Guide' : 'Key Items')}</span>
        </div>
        <div className="space-y-1.5 pt-1">
          {content.items.map((item, idx) => (
            <div key={idx} className="flex items-start gap-2.5 text-xs text-slate-300 leading-relaxed">
              <span className="flex items-center justify-center w-5 h-5 rounded-md bg-cyan-950 border border-cyan-500/20 text-cyan-300 font-mono text-[11px] shrink-0 font-semibold mt-0.5">
                {idx + 1}
              </span>
              <span>{item}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // 7. Mathematical Step-by-Step Visual Card
  if (content.type === 'math') {
    return <MathResponseCard content={content} />;
  }

  // 8. Vector Diagram Visual Card (Turing Machines, State Diagrams, Flowcharts)
  if (content.type === 'diagram') {
    return <DiagramArtifactCard content={content} onRefineDiagram={onRefineDiagram} />;
  }

  // 9. Universal Step-by-Step Algorithm & Simulation Visualizer
  if (content.type === 'visualizer') {
    return (
      <UniversalVisualizerCard
        content={content}
        onRequestCustomSimulation={onRequestCustomSimulation}
      />
    );
  }

  // 10. Interactive Quiz & Flashcard Tutor Mode
  if (content.type === 'quiz' && content.quiz) {
    return (
      <QuizFlashcardCard
        quiz={content.quiz}
        onSpeakText={onSpeakText}
        onAskFollowUp={onRequestCustomSimulation}
      />
    );
  }

  // 11. Clickable Web Search, News & YouTube Source Cards
  if (content.type === 'sources' && content.sourcesSummary) {
    return (
      <SourceSummaryCard
        sources={content.sourcesSummary}
        title={content.title}
        onFollowUp={onRequestCustomSimulation}
      />
    );
  }

  // 12. Interactive Clarification Prompt Card (Yes / No / Options / Custom Input)
  if (content.type === 'clarification' && content.clarification) {
    return (
      <ClarificationCard
        clarification={content.clarification}
        title={content.title}
        onSubmitClarification={onSubmitClarification}
      />
    );
  }

  // 13. Live Weather Forecast Card
  if (content.type === 'weather' && content.weatherData) {
    return (
      <WeatherCard
        data={content.weatherData}
        onFollowUp={onRequestCustomSimulation}
      />
    );
  }

  // 14. Live Cricket Scoreboard Card
  if (content.type === 'cricket' && content.cricketData) {
    return (
      <CricketScoreCard
        data={content.cricketData}
        onFollowUp={onRequestCustomSimulation}
      />
    );
  }

  // 15. Live Market & Stock Ticker Card
  if (content.type === 'market' && content.marketData) {
    return (
      <MarketTickerCard
        data={content.marketData}
        onFollowUp={onRequestCustomSimulation}
      />
    );
  }

  // 16. Interactive Exam Test Configuration Launcher / Card
  if (content.type === 'exam_setup' && content.examSetup) {
    if (onOpenExamStudio) {
      return (
        <div className="w-full my-2.5 rounded-xl border border-cyan-500/35 bg-[#0D182E] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-cyan-300">
              <ClipboardList className="w-4 h-4 shrink-0" />
              <span>Test Setup Ready</span>
            </div>
            <div className="text-sm font-semibold text-slate-100 truncate">
              {content.title || content.examSetup.topic}
            </div>
            <div className="text-xs text-slate-400">
              {content.examSetup.examFocus} · Choose 0–10 questions across MCQ, Answer the Following, Algorithm, Pseudocode &amp; Code
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              onOpenExamStudio('setup', { setup: content.examSetup, title: content.title })
            }
            className="min-h-[40px] px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>Configure &amp; Start Test</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      );
    }
    return (
      <ExamSetupCard
        setup={content.examSetup}
        title={content.title}
        onTestGenerated={onExamTestGenerated}
        onSavedTestsChanged={onSavedTestsChanged}
        onOpenFollowUpTest={onOpenSavedTest}
      />
    );
  }

  // 17. Interactive Universal Exam & Interview Test Launcher / Card
  if (content.type === 'exam_test' && content.examTest) {
    if (onOpenExamStudio) {
      const t = content.examTest;
      const maxMarks = (t.questions || []).reduce((s, q) => s + (q.metadata?.marks || 5), 0);
      return (
        <div className="w-full my-2.5 rounded-xl border border-cyan-500/35 bg-[#0D182E] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-cyan-300">
              <ClipboardList className="w-4 h-4 shrink-0" />
              <span>Exam &amp; Interview Test</span>
            </div>
            <div className="text-sm font-semibold text-slate-100 truncate">{t.title}</div>
            <div className="text-xs text-slate-400 font-mono tabular-nums">
              {t.examFocus} · {t.questions.length} Qs · {maxMarks} Marks
              {t.attempts?.length > 0 ? ` · ${t.attempts.length} saved attempt${t.attempts.length === 1 ? '' : 's'}` : ''}
            </div>
          </div>
          <button
            type="button"
            onClick={() => onOpenExamStudio('test', { test: t, title: t.title })}
            className="min-h-[40px] px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>Open Full-Page Test &amp; Answer</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      );
    }
    return (
      <ExamTestCard
        test={content.examTest}
        onSavedTestsChanged={onSavedTestsChanged}
        onOpenFollowUpTest={onOpenSavedTest}
      />
    );
  }

  return null;
};
