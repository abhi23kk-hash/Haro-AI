import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import mermaid from 'mermaid';
import {
  Check,
  Code2,
  Copy,
  Download,
  GitBranch,
  Maximize2,
  ShieldCheck,
  Wand2,
  X,
} from 'lucide-react';
import { VisualContentData } from '../../types';
import {
  parseMermaidAutomaton,
  SimulationSnapshot,
} from '../../utils/automatonSimulator';
import { AutomatonSimulatorPanel } from './AutomatonSimulatorPanel';

let mermaidInitialized = false;

function ensureMermaidInit() {
  if (mermaidInitialized) return;
  mermaidInitialized = true;
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: 'dark',
    fontFamily: 'ui-sans-serif, system-ui, -apple-system, sans-serif',
    themeVariables: {
      darkMode: true,
      background: '#020617',
      primaryColor: '#0f172a',
      primaryTextColor: '#e2e8f0',
      primaryBorderColor: '#22d3ee',
      lineColor: '#38bdf8',
      secondaryColor: '#1e293b',
      tertiaryColor: '#0f172a',
      edgeLabelBackground: '#0f172a',
    },
    flowchart: {
      curve: 'basis',
      htmlLabels: false,
      padding: 16,
    },
  });
}

function cleanMermaidSource(raw: string): string {
  return (raw || '')
    .trim()
    .replace(/^```(?:mermaid)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
}

function autoQuoteEdgeLabels(code: string): string {
  // Quote unquoted pipe labels like -->|0 -> X, R| so arrows/commas never break Mermaid parser
  return code
    .replace(/(-->|-.->|==>)\|([^"|\n][^|\n]*)\|/g, (_m, arrow, label) => {
      const safeLabel = String(label).replace(/"/g, "'").trim();
      return `${arrow}|"${safeLabel}"|`;
    })
    .replace(/--\s+([^"\n-]+?)\s+-->/g, (_m, label) => {
      const safeLabel = String(label).replace(/"/g, "'").trim();
      return `-->|"${safeLabel}"|`;
    });
}

interface DiagramArtifactCardProps {
  content: VisualContentData;
  onRefineDiagram?: (
    instruction: string,
    diagram: { diagramCode: string; title?: string }
  ) => void;
}

export const DiagramArtifactCard: React.FC<DiagramArtifactCardProps> = ({ content, onRefineDiagram }) => {
  const uniqueId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const diagramSource = cleanMermaidSource(content.diagramCode || content.code || '');
  const title = content.title || 'State & Process Diagram';

  const [renderedSvg, setRenderedSvg] = useState<string>('');
  const [renderError, setRenderError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'diagram' | 'source'>('diagram');
  const [showLightbox, setShowLightbox] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showRefineBar, setShowRefineBar] = useState(false);
  const [refineInput, setRefineInput] = useState('');
  const [activeSnapshot, setActiveSnapshot] = useState<SimulationSnapshot | null>(null);
  const inlineSvgHostRef = useRef<HTMLDivElement | null>(null);
  const lightboxSvgHostRef = useRef<HTMLDivElement | null>(null);

  const parsedMachine = useMemo(
    () => parseMermaidAutomaton(diagramSource, title),
    [diagramSource, title]
  );

  useEffect(() => {
    let cancelled = false;
    if (!diagramSource) {
      setRenderedSvg('');
      setRenderError('No diagram specification provided.');
      return;
    }

    ensureMermaidInit();

    const renderDiagram = async () => {
      try {
        setRenderError(null);
        const renderId = `aura_diagram_${uniqueId}_${Date.now()}`;
        let svgResult = '';
        try {
          const out = await mermaid.render(renderId, diagramSource);
          svgResult = out.svg;
        } catch {
          const normalized = autoQuoteEdgeLabels(diagramSource);
          const out = await mermaid.render(`${renderId}_norm`, normalized);
          svgResult = out.svg;
        }
        if (!cancelled) {
          setRenderedSvg(svgResult);
        }
      } catch (err: any) {
        if (!cancelled) {
          setRenderedSvg('');
          setRenderError(err?.message || 'Unable to render diagram preview.');
        }
      }
    };

    void renderDiagram();
    return () => {
      cancelled = true;
    };
  }, [diagramSource, uniqueId]);

  useEffect(() => {
    if (!renderedSvg || !parsedMachine) return;
    const activeIds = new Set(activeSnapshot?.activeStates || []);
    const status = activeSnapshot?.status || 'ready';

    const highlightContainer = (container: HTMLDivElement | null) => {
      if (!container) return;
      const nodeEls = container.querySelectorAll<SVGGElement>('g.node');
      nodeEls.forEach((nodeEl) => {
        const rawId = nodeEl.getAttribute('id') || '';
        const textContent = (nodeEl.textContent || '').trim();
        let matchedStateId: string | null = null;

        for (const stateId of Object.keys(parsedMachine.states)) {
          const escaped = stateId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const idPattern = new RegExp(`(?:^|-)${escaped}(?:-\\d+)?$`);
          if (idPattern.test(rawId)) {
            matchedStateId = stateId;
            break;
          }
          const stateLabel = parsedMachine.states[stateId].label;
          if (
            textContent &&
            (textContent === stateId || textContent === stateLabel)
          ) {
            matchedStateId = stateId;
            break;
          }
        }

        const isActive = matchedStateId !== null && activeIds.has(matchedStateId);
        const shapes = nodeEl.querySelectorAll<SVGElement>(
          'circle, rect, polygon, path, ellipse'
        );

        shapes.forEach((shape) => {
          if (!shape.dataset.origStroke) {
            shape.dataset.origStroke = shape.getAttribute('stroke') || '';
            shape.dataset.origStrokeWidth = shape.getAttribute('stroke-width') || '';
            shape.dataset.origFill = shape.getAttribute('fill') || '';
          }

          if (isActive) {
            const accentStroke =
              status === 'accepted'
                ? '#10b981'
                : status === 'rejected'
                  ? '#f43f5e'
                  : '#22d3ee';
            const accentFill =
              status === 'accepted'
                ? '#064e3b'
                : status === 'rejected'
                  ? '#4c0519'
                  : '#083344';
            shape.setAttribute('stroke', accentStroke);
            shape.setAttribute('stroke-width', '3.2');
            shape.setAttribute('fill', accentFill);
          } else {
            if (shape.dataset.origStroke) {
              shape.setAttribute('stroke', shape.dataset.origStroke);
            } else {
              shape.removeAttribute('stroke');
            }
            if (shape.dataset.origStrokeWidth) {
              shape.setAttribute('stroke-width', shape.dataset.origStrokeWidth);
            } else {
              shape.removeAttribute('stroke-width');
            }
            if (shape.dataset.origFill) {
              shape.setAttribute('fill', shape.dataset.origFill);
            } else {
              shape.removeAttribute('fill');
            }
          }
        });

        nodeEl.style.filter = isActive
          ? status === 'accepted'
            ? 'drop-shadow(0 0 10px rgba(16, 185, 129, 0.7))'
            : status === 'rejected'
              ? 'drop-shadow(0 0 10px rgba(244, 63, 94, 0.7))'
              : 'drop-shadow(0 0 10px rgba(34, 211, 238, 0.75))'
          : '';
      });
    };

    highlightContainer(inlineSvgHostRef.current);
    if (showLightbox) {
      highlightContainer(lightboxSvgHostRef.current);
    }
  }, [renderedSvg, parsedMachine, activeSnapshot, showLightbox, viewMode]);

  const handleCopySource = () => {
    if (!diagramSource) return;
    navigator.clipboard.writeText(diagramSource);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadSvg = () => {
    if (!renderedSvg) return;
    const blob = new Blob([renderedSvg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'diagram'}.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="w-full my-2.5 rounded-xl overflow-hidden border border-cyan-500/35 bg-slate-950/95 shadow-xl transition-all">
      {/* Header Bar */}
      <div className="flex items-center justify-between gap-2 flex-wrap px-3.5 py-2.5 bg-slate-900/90 border-b border-slate-800/80 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <GitBranch className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span className="text-slate-200 font-medium truncate max-w-[200px] sm:max-w-xs">
            {title}
          </span>
          <span className="px-1.5 py-0.5 rounded text-[10px] bg-cyan-950/70 text-cyan-300 border border-cyan-500/25 shrink-0">
            Vector Diagram
          </span>
          {content.automatonVerification && (
            <span
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] border shrink-0 ${
                content.automatonVerification.status === 'verified'
                  ? 'bg-emerald-950/70 text-emerald-300 border-emerald-500/25'
                  : 'bg-amber-950/70 text-amber-300 border-amber-500/25'
              }`}
              title={content.automatonVerification.summary}
            >
              <ShieldCheck className="w-3 h-3" />
              {content.automatonVerification.status === 'verified' ? 'Transitions Verified' : 'Checked'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center rounded-lg bg-slate-800/90 p-0.5 border border-slate-700/60">
            <button
              type="button"
              onClick={() => setViewMode('diagram')}
              className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition cursor-pointer ${
                viewMode === 'diagram'
                  ? 'bg-cyan-600 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Diagram
            </button>
            <button
              type="button"
              onClick={() => setViewMode('source')}
              className={`px-2 py-0.5 rounded-md text-[11px] font-medium flex items-center gap-1 transition cursor-pointer ${
                viewMode === 'source'
                  ? 'bg-cyan-600 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Code2 className="w-3 h-3" />
              <span>Spec</span>
            </button>
          </div>

          {renderedSvg && (
            <>
              <button
                type="button"
                onClick={() => setShowLightbox(true)}
                className="px-2 py-1 rounded-md text-xs font-medium text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 transition flex items-center gap-1 cursor-pointer"
                title="Expand diagram"
              >
                <Maximize2 className="w-3 h-3" />
                <span className="hidden sm:inline">Enlarge</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadSvg}
                className="px-2 py-1 rounded-md text-xs font-medium text-cyan-300 bg-cyan-950/80 hover:bg-cyan-900/80 border border-cyan-500/30 transition flex items-center gap-1 cursor-pointer"
                title="Download crisp SVG diagram"
              >
                <Download className="w-3 h-3" />
                <span>SVG</span>
              </button>
            </>
          )}

          {onRefineDiagram && diagramSource && (
            <button
              type="button"
              onClick={() => setShowRefineBar((v) => !v)}
              className={`px-2 py-1 rounded-md text-xs font-medium transition flex items-center gap-1 cursor-pointer ${
                showRefineBar
                  ? 'bg-cyan-600 text-white'
                  : 'text-cyan-200 hover:text-white bg-slate-800 hover:bg-slate-700'
              }`}
              title="Refine or add states to this diagram"
            >
              <Wand2 className="w-3 h-3" />
              <span className="hidden sm:inline">Refine</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleCopySource}
            className="px-2 py-1 rounded-md text-xs font-medium text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 transition flex items-center gap-1 cursor-pointer"
            title="Copy diagram code"
          >
            {copied ? (
              <Check className="w-3 h-3 text-emerald-400" />
            ) : (
              <Copy className="w-3 h-3 text-slate-400" />
            )}
          </button>
        </div>
      </div>

      {/* Body */}
      {viewMode === 'diagram' && renderedSvg ? (
        <div
          ref={inlineSvgHostRef}
          onClick={() => setShowLightbox(true)}
          className="p-4 bg-[#020617] overflow-x-auto flex items-center justify-center cursor-pointer [&_svg]:max-w-full [&_svg]:h-auto"
          dangerouslySetInnerHTML={{ __html: renderedSvg }}
        />
      ) : (
        <div className="p-3.5 overflow-x-auto max-h-80 overflow-y-auto font-mono text-xs text-cyan-100/90 leading-relaxed bg-slate-950">
          {renderError && viewMode === 'diagram' && (
            <div className="mb-2 text-[11px] text-amber-300">
              Diagram specification preview:
            </div>
          )}
          <pre className="whitespace-pre">{diagramSource}</pre>
        </div>
      )}

      {showRefineBar && onRefineDiagram && diagramSource && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const clean = refineInput.trim();
            if (!clean) return;
            onRefineDiagram(clean, { diagramCode: diagramSource, title });
            setRefineInput('');
            setShowRefineBar(false);
          }}
          className="px-3.5 py-2.5 border-t border-slate-800 bg-slate-900/80 space-y-2"
        >
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={refineInput}
              onChange={(e) => setRefineInput(e.target.value)}
              placeholder="e.g. Add a reject state q_rej for mismatched symbols..."
              className="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-cyan-500"
            />
            <button
              type="submit"
              disabled={!refineInput.trim()}
              className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white text-xs font-medium cursor-pointer transition shrink-0"
            >
              Update Diagram
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {['Add an explicit reject state q_rej', 'Highlight empty-string acceptance path', 'Simplify transition labels'].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  onRefineDiagram(preset, { diagramCode: diagramSource, title });
                  setShowRefineBar(false);
                }}
                className="px-2 py-0.5 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-300 cursor-pointer transition"
              >
                {preset}
              </button>
            ))}
          </div>
        </form>
      )}

      {viewMode === 'diagram' && parsedMachine && (
        <AutomatonSimulatorPanel
          machine={parsedMachine}
          onSnapshotChange={setActiveSnapshot}
        />
      )}

      {(content.summary || content.automatonVerification?.summary) && (
        <div className="px-3.5 py-2 border-t border-slate-800/60 bg-slate-900/40 text-[11px] text-slate-400">
          {content.summary || content.automatonVerification?.summary}
        </div>
      )}

      {/* Fullscreen Lightbox */}
      {showLightbox && renderedSvg && (
        <div className="fixed inset-0 z-50 bg-black/95 backdrop-blur-md flex flex-col p-4 sm:p-6">
          <div className="flex items-center justify-between pb-3 text-white border-b border-slate-800/80 mb-3">
            <div className="flex items-center gap-2">
              <GitBranch className="w-4 h-4 text-cyan-400" />
              <h3 className="font-semibold text-sm">{title}</h3>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadSvg}
                className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-medium transition flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download SVG</span>
              </button>
              <button
                type="button"
                onClick={() => setShowLightbox(false)}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition cursor-pointer"
                aria-label="Close diagram view"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-auto rounded-2xl border border-slate-800 bg-[#020617] flex flex-col">
            <div
              ref={lightboxSvgHostRef}
              className="flex-1 p-6 flex items-center justify-center [&_svg]:max-w-full [&_svg]:max-h-full [&_svg]:h-auto"
              dangerouslySetInnerHTML={{ __html: renderedSvg }}
            />
            {parsedMachine && (
              <AutomatonSimulatorPanel
                machine={parsedMachine}
                onSnapshotChange={setActiveSnapshot}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
};
