import React, { useEffect, useRef, useState } from 'react';
import mermaid from 'mermaid';
import type { ChatMessage, VisualContentData, VoiceNote } from '../../types';
import { MathRenderer } from './MathRenderer';

export type PrintExportPayload =
  | {
      kind: 'session';
      title: string;
      updatedAt?: string;
      messages: ChatMessage[];
    }
  | {
      kind: 'notes';
      title: string;
      notes: VoiceNote[];
    };

interface PrintDiagramSvgProps {
  source: string;
  renderId: string;
  onReady?: () => void;
}

const PrintDiagramSvg: React.FC<PrintDiagramSvgProps> = ({ source, renderId, onReady }) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const [fallbackCode, setFallbackCode] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const render = async () => {
      try {
        const clean = (source || '')
          .trim()
          .replace(/^```(?:mermaid)?\s*/i, '')
          .replace(/```\s*$/i, '')
          .trim();
        const quoted = clean.replace(/(-->|-.->|==>)\|([^"|\n][^|\n]*)\|/g, (_m, arrow, label) => {
          return `${arrow}|"${String(label).replace(/"/g, "'").trim()}"|`;
        });
        const withTheme = `%%{init: {"theme": "default", "flowchart": {"htmlLabels": false}}}%%\n${quoted}`;
        const { svg } = await mermaid.render(`print_${renderId}_${Date.now()}`, withTheme);
        if (cancelled) return;
        const host = hostRef.current;
        if (host) {
          host.replaceChildren();
          const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml');
          const svgNode = parsed.documentElement;
          if (svgNode && svgNode.nodeName.toLowerCase() === 'svg') {
            svgNode.setAttribute('style', 'max-width:100%;height:auto;max-height:360px;');
            host.appendChild(document.importNode(svgNode, true));
          }
        }
        setFallbackCode(null);
      } catch {
        if (!cancelled) {
          setFallbackCode(source);
        }
      } finally {
        if (!cancelled) {
          onReady?.();
        }
      }
    };
    void render();
    return () => {
      cancelled = true;
    };
  }, [source, renderId, onReady]);

  if (fallbackCode) {
    return (
      <pre className="text-xs font-mono bg-slate-100 border border-slate-300 rounded p-2 whitespace-pre-wrap text-slate-900">
        {fallbackCode}
      </pre>
    );
  }

  return <div ref={hostRef} className="my-2 flex justify-center bg-white border border-slate-200 rounded-lg p-2" />;
};

const PrintVisualBlock: React.FC<{
  vc?: VisualContentData;
  blockKey: string;
  onDiagramReady?: () => void;
}> = ({ vc, blockKey, onDiagramReady }) => {
  if (!vc) return null;

  if (vc.type === 'diagram') {
    const code = (vc.diagramCode || vc.code || '').trim();
    return (
      <div className="my-2 border border-slate-300 rounded-lg p-3 bg-white break-inside-avoid">
        {vc.title && <div className="text-xs font-bold text-slate-800 mb-1">Diagram: {vc.title}</div>}
        {code && <PrintDiagramSvg source={code} renderId={blockKey} onReady={onDiagramReady} />}
      </div>
    );
  }

  if (vc.type === 'code' && vc.code) {
    return (
      <div className="my-2 border border-slate-300 rounded-lg p-3 bg-slate-50 break-inside-avoid">
        <div className="text-xs font-bold text-slate-800 mb-1">
          {vc.title || 'Code'} ({vc.language || 'text'})
        </div>
        <pre className="text-[11px] font-mono text-slate-900 whitespace-pre-wrap break-words bg-white border border-slate-200 rounded p-2">
          {vc.code}
        </pre>
        {vc.executionOutput && (
          <pre className="mt-1.5 text-[11px] font-mono text-emerald-900 bg-emerald-50 border border-emerald-200 rounded p-2 whitespace-pre-wrap">
            Output: {vc.executionOutput}
          </pre>
        )}
      </div>
    );
  }

  if (vc.type === 'math') {
    return (
      <div className="my-2 border border-slate-300 rounded-lg p-3 bg-slate-50 space-y-1.5 break-inside-avoid">
        <div className="text-xs font-bold text-slate-900">{vc.title || 'Mathematical Solution'}</div>
        {vc.mathProblem && (
          <div className="text-xs text-slate-800">
            <strong>Problem:</strong> {vc.mathProblem}
          </div>
        )}
        {vc.mathSteps?.map((step) => (
          <div key={step.stepNumber} className="text-xs text-slate-800 pl-2 border-l-2 border-slate-400">
            <div className="font-semibold">
              Step {step.stepNumber}: {step.title}
            </div>
            {step.explanation && <div>{step.explanation}</div>}
            {step.formula && (
              <div className="mt-0.5">
                <MathRenderer content={step.formula.startsWith('$') ? step.formula : `$$${step.formula}$$`} />
              </div>
            )}
          </div>
        ))}
        {vc.finalAnswer && (
          <div className="text-xs font-semibold text-slate-950 pt-1">
            Final Answer: <span className="font-mono">{vc.finalAnswer}</span>
          </div>
        )}
      </div>
    );
  }

  if (vc.type === 'table' && vc.tableHeaders?.length) {
    return (
      <div className="my-2 overflow-hidden border border-slate-300 rounded-lg break-inside-avoid">
        {vc.title && <div className="text-xs font-bold text-slate-800 px-3 py-1.5 bg-slate-100">{vc.title}</div>}
        <table className="w-full text-xs text-left border-collapse">
          <thead>
            <tr className="bg-slate-100 border-b border-slate-300">
              {vc.tableHeaders.map((h, i) => (
                <th key={i} className="px-2.5 py-1.5 font-semibold text-slate-900 border-r border-slate-200 last:border-r-0">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(vc.tableRows || []).map((row, rIdx) => (
              <tr key={rIdx} className="border-b border-slate-200 last:border-b-0">
                {vc.tableHeaders!.map((_, cIdx) => (
                  <td key={cIdx} className="px-2.5 py-1.5 text-slate-800 border-r border-slate-200 last:border-r-0">
                    {row[cIdx] ?? ''}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if ((vc.type === 'steps' || vc.type === 'list') && vc.items?.length) {
    return (
      <div className="my-2 border border-slate-300 rounded-lg p-3 bg-white break-inside-avoid">
        {vc.title && <div className="text-xs font-bold text-slate-900 mb-1">{vc.title}</div>}
        <ul className="text-xs text-slate-800 space-y-1 pl-4 list-disc">
          {vc.items.map((item, idx) => (
            <li key={idx}>{item}</li>
          ))}
        </ul>
      </div>
    );
  }

  if (vc.type === 'command' && vc.command) {
    return (
      <pre className="my-2 text-xs font-mono bg-slate-100 border border-slate-300 rounded p-2 text-slate-900">
        $ {vc.command}
      </pre>
    );
  }

  if (vc.type === 'link' && vc.url) {
    return (
      <div className="my-1 text-xs text-blue-700 underline">
        {vc.urlLabel || vc.title || vc.url}: {vc.url}
      </div>
    );
  }

  if (vc.type === 'image' && vc.imageUrl) {
    return (
      <div className="my-2 break-inside-avoid">
        {vc.title && <div className="text-xs font-bold text-slate-800 mb-1">{vc.title}</div>}
        <img src={vc.imageUrl} alt={vc.prompt || vc.title || 'Visual'} className="max-h-72 rounded border border-slate-300" />
      </div>
    );
  }

  if (vc.type === 'visualizer' && vc.visualizer) {
    const vis = vc.visualizer;
    const pseudoLines = Array.isArray(vis.pseudocode)
      ? vis.pseudocode
      : typeof vis.pseudocode === 'string'
        ? String(vis.pseudocode).split(/\r?\n/).filter(Boolean)
        : [];
    const frames = Array.isArray(vis.frames) ? vis.frames : [];
    return (
      <div className="my-2 border border-slate-300 rounded-lg p-3 bg-slate-50 space-y-2 break-inside-avoid">
        <div className="text-xs font-bold text-slate-900">
          Visualizer: {vis.title || vc.title || 'Simulation'}
        </div>
        {vis.subtitle && <div className="text-[11px] text-slate-600">{vis.subtitle}</div>}
        {pseudoLines.length > 0 && (
          <pre className="text-[11px] font-mono bg-white border border-slate-200 rounded p-2 whitespace-pre-wrap text-slate-900">
            {pseudoLines.join('\n')}
          </pre>
        )}
        <ol className="text-xs text-slate-800 space-y-1 pl-4 list-decimal">
          {frames.slice(0, 20).map((f, i) => (
            <li key={i}>
              {f.title ? <strong>{f.title}: </strong> : null}
              {f.explanation}
            </li>
          ))}
        </ol>
      </div>
    );
  }

  return null;
};

interface PrintStudyNotesViewProps {
  payload: PrintExportPayload | null;
  onDone: () => void;
}

export const PrintStudyNotesView: React.FC<PrintStudyNotesViewProps> = ({ payload, onDone }) => {
  const printedRef = useRef(false);
  const pendingDiagramsRef = useRef(0);

  useEffect(() => {
    if (!payload) {
      printedRef.current = false;
      pendingDiagramsRef.current = 0;
      return;
    }

    const diagramCount =
      payload.kind === 'session'
        ? payload.messages.filter((m) => m.visualContent?.type === 'diagram').length
        : payload.notes.filter((n) => n.visualContent?.type === 'diagram').length;

    pendingDiagramsRef.current = diagramCount;

    const triggerPrint = () => {
      if (printedRef.current) return;
      printedRef.current = true;
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          window.print();
          onDone();
        });
      });
    };

    const handleAfterPrint = () => {
      onDone();
    };
    window.addEventListener('afterprint', handleAfterPrint);

    const fallbackDelay = diagramCount > 0 ? 750 : 120;
    const timer = setTimeout(triggerPrint, fallbackDelay);

    return () => {
      clearTimeout(timer);
      window.removeEventListener('afterprint', handleAfterPrint);
    };
  }, [payload, onDone]);

  if (!payload) return null;

  const handleDiagramReady = () => {
    pendingDiagramsRef.current = Math.max(0, pendingDiagramsRef.current - 1);
    if (pendingDiagramsRef.current === 0 && !printedRef.current) {
      printedRef.current = true;
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          window.print();
          onDone();
        });
      });
    }
  };

  return (
    <div id="modi-print-study-notes" className="hidden print:block bg-white text-slate-900 p-2 font-sans">
      <div className="border-b-2 border-slate-800 pb-3 mb-4">
        <h1 className="text-xl font-bold text-slate-950">{payload.title}</h1>
        <p className="text-xs text-slate-600 mt-0.5">
          Exported from Modi AI Study Notes &middot; {new Date().toLocaleString()}
        </p>
      </div>

      {payload.kind === 'session' ? (
        <div className="space-y-4">
          {payload.messages
            .filter((m) => m.text?.trim() || m.visualContent)
            .map((m, idx) => (
              <div
                key={m.id || idx}
                className={`rounded-lg border p-3 ${
                  m.role === 'user'
                    ? 'border-slate-300 bg-slate-50'
                    : 'border-slate-300 bg-white'
                }`}
              >
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  {m.role === 'user' ? 'You' : 'Modi'}
                  {m.timestamp
                    ? ` · ${new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                    : ''}
                </div>
                {m.text?.trim() && (
                  <div className="text-xs text-slate-900 leading-relaxed whitespace-pre-wrap">
                    <MathRenderer content={m.text} />
                  </div>
                )}
                <PrintVisualBlock
                  vc={m.visualContent}
                  blockKey={`msg_${idx}`}
                  onDiagramReady={handleDiagramReady}
                />
                {m.citations && m.citations.length > 0 && (
                  <div className="mt-2 pt-1.5 border-t border-slate-200 text-[11px] text-slate-700">
                    <strong>Sources:</strong> {m.citations.map((c) => `${c.title} (${c.url})`).join(' · ')}
                  </div>
                )}
              </div>
            ))}
        </div>
      ) : (
        <div className="space-y-4">
          {payload.notes.map((note, idx) => (
            <div key={note.id || idx} className="rounded-lg border border-slate-300 p-3 bg-white">
              <div className="flex items-baseline justify-between gap-2 mb-1">
                <h2 className="text-sm font-bold text-slate-950">{note.title}</h2>
                <span className="text-[10px] text-slate-500">
                  {new Date(note.createdAt).toLocaleString()}
                </span>
              </div>
              {note.tags?.length > 0 && (
                <div className="text-[10px] text-slate-600 mb-1.5">
                  Tags: {note.tags.map((t) => `#${t}`).join(' ')}
                </div>
              )}
              <div className="text-xs text-slate-900 leading-relaxed whitespace-pre-wrap">
                <MathRenderer content={note.content} />
              </div>
              <PrintVisualBlock
                vc={note.visualContent}
                blockKey={`note_${idx}`}
                onDiagramReady={handleDiagramReady}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
