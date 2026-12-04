import React, { useEffect, useId, useMemo, useState } from 'react';
import {
  Activity,
  Check,
  Code2,
  Copy,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { VisualContentData, VisualizerFrame, VisualizerSpec } from '../../types';
import {
  normalizeVisualizerSpec,
  regenerateVisualizerWithCustomInput,
} from '../../utils/universalVisualizerEngine';

interface UniversalVisualizerCardProps {
  content: VisualContentData;
  onRequestCustomSimulation?: (promptText: string) => void;
}

const SPEED_OPTIONS: Array<{ label: string; ms: number }> = [
  { label: '0.5x', ms: 1200 },
  { label: '1x', ms: 680 },
  { label: '2x', ms: 340 },
  { label: '4x', ms: 160 },
];

export const UniversalVisualizerCard: React.FC<UniversalVisualizerCardProps> = ({
  content,
  onRequestCustomSimulation,
}) => {
  const uniqueId = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  const initialSpec = useMemo(() => {
    if (content.visualizer) {
      return normalizeVisualizerSpec(content.visualizer);
    }
    return normalizeVisualizerSpec({
      mode: 'array',
      title: content.title || 'Interactive Visualizer',
      frames: [{ explanation: content.summary || 'No simulation frames provided.' }],
    });
  }, [content]);

  const [activeSpec, setActiveSpec] = useState<VisualizerSpec>(initialSpec);
  const [frameIdx, setFrameIdx] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [speedMs, setSpeedMs] = useState<number>(680);
  const [customInput, setCustomInput] = useState<string>(initialSpec.defaultInput || '');
  const [inputNotice, setInputNotice] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'stage' | 'spec'>('stage');
  const [isExpanded, setIsExpanded] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);

  useEffect(() => {
    setActiveSpec(initialSpec);
    setFrameIdx(0);
    setIsPlaying(false);
    setCustomInput(initialSpec.defaultInput || '');
    setInputNotice(null);
  }, [initialSpec]);

  const totalFrames = activeSpec.frames.length;
  const clampedIdx = Math.min(Math.max(0, frameIdx), Math.max(0, totalFrames - 1));
  const currentFrame: VisualizerFrame =
    activeSpec.frames[clampedIdx] || { explanation: 'Ready.' };

  useEffect(() => {
    if (!isPlaying) return;
    if (clampedIdx >= totalFrames - 1) {
      setIsPlaying(false);
      return;
    }
    const timer = setTimeout(() => {
      setFrameIdx((prev) => {
        if (prev >= totalFrames - 1) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, speedMs);
    return () => clearTimeout(timer);
  }, [isPlaying, clampedIdx, totalFrames, speedMs]);

  const handleTogglePlay = () => {
    if (clampedIdx >= totalFrames - 1) {
      setFrameIdx(0);
      setIsPlaying(true);
      return;
    }
    setIsPlaying((p) => !p);
  };

  const handleStepBack = () => {
    setIsPlaying(false);
    setFrameIdx((i) => Math.max(0, i - 1));
  };

  const handleStepForward = () => {
    setIsPlaying(false);
    setFrameIdx((i) => Math.min(totalFrames - 1, i + 1));
  };

  const handleReset = () => {
    setIsPlaying(false);
    setFrameIdx(0);
  };

  const supportsLocalCustomInput = useMemo(
    () => regenerateVisualizerWithCustomInput(activeSpec, customInput || activeSpec.defaultInput || '') !== null,
    [activeSpec, customInput]
  );

  const handleApplyCustomInput = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customInput.trim();
    if (!trimmed) return;
    setIsPlaying(false);
    const regenerated = regenerateVisualizerWithCustomInput(activeSpec, trimmed);
    if (regenerated) {
      setActiveSpec(regenerated);
      setFrameIdx(0);
      setInputNotice(`Updated simulation for input: ${trimmed}`);
      setTimeout(() => setInputNotice(null), 2500);
      return;
    }
    if (onRequestCustomSimulation) {
      onRequestCustomSimulation(
        `Re-run the "${activeSpec.title}" visualizer with custom input: ${trimmed}`
      );
      setInputNotice('Sent custom input to Modi...');
      setTimeout(() => setInputNotice(null), 2500);
    } else {
      setInputNotice('Ask Modi in chat to simulate with new custom parameters.');
    }
  };

  const handleCopyJson = () => {
    navigator.clipboard.writeText(JSON.stringify(activeSpec, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const renderStage = (large = false) => {
    const mode = activeSpec.mode;

    // 1. Array / Sorting / Searching
    if (mode === 'array') {
      const items = currentFrame.array || [];
      const numericVals = items.map((v) => (typeof v === 'number' ? v : Number(v)));
      const allNumeric = items.length > 0 && numericVals.every((n) => Number.isFinite(n));
      const maxVal = allNumeric ? Math.max(...numericVals.map((n) => Math.abs(n)), 1) : 1;
      const activeSet = new Set(currentFrame.activeIndices || []);
      const swapSet = new Set(currentFrame.swapIndices || []);
      const sortedSet = new Set(currentFrame.sortedIndices || []);
      const pointerByIdx = new Map<number, string[]>();
      for (const ptr of currentFrame.pointers || []) {
        const arr = pointerByIdx.get(ptr.index) || [];
        arr.push(ptr.label);
        pointerByIdx.set(ptr.index, arr);
      }

      return (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <span>State Legend</span>
            <div className="flex flex-wrap items-center gap-3 font-medium">
              <span className="inline-flex items-center gap-1.5 text-cyan-300">
                <span className="w-2.5 h-2.5 rounded-xs bg-cyan-400 inline-block" />
                Inspecting
              </span>
              <span className="inline-flex items-center gap-1.5 text-amber-300">
                <span className="w-2.5 h-2.5 rounded-xs bg-amber-400 inline-block" />
                Swapping / Shifting
              </span>
              <span className="inline-flex items-center gap-1.5 text-emerald-300">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-400 inline-block" />
                Sorted / Found
              </span>
            </div>
          </div>

          <div
            className={`w-full rounded-xl bg-[#020617] border border-slate-800/90 px-3 sm:px-5 pt-6 pb-4 flex items-end justify-center gap-1.5 sm:gap-2.5 overflow-x-auto ${
              large ? 'min-h-[280px]' : 'min-h-[210px]'
            }`}
          >
            {items.length === 0 ? (
              <div className="text-xs text-slate-500 self-center">Empty array</div>
            ) : (
              items.map((val, idx) => {
                const isSwap = swapSet.has(idx);
                const isActive = activeSet.has(idx);
                const isSorted = sortedSet.has(idx);
                const barColors = isSwap
                  ? 'bg-amber-400/90 border-amber-300 text-slate-950'
                  : isActive
                    ? 'bg-cyan-400/90 border-cyan-300 text-slate-950'
                    : isSorted
                      ? 'bg-emerald-500/85 border-emerald-300 text-slate-950'
                      : 'bg-slate-700/85 border-slate-500/60 text-slate-100';

                const rawH = allNumeric
                  ? Math.max(26, Math.round((Math.abs(numericVals[idx]) / maxVal) * (large ? 190 : 132)))
                  : 52;
                const ptrLabels = pointerByIdx.get(idx);

                return (
                  <div key={idx} className="flex flex-col items-center min-w-[34px] sm:min-w-[42px] max-w-[64px] flex-1">
                    <span className="text-[11px] font-mono font-semibold text-slate-200 mb-1 tabular-nums">
                      {String(val)}
                    </span>
                    <div
                      style={{ height: `${rawH}px` }}
                      className={`w-full rounded-t-md border transition-all duration-150 flex items-end justify-center pb-1 font-mono text-[10px] font-bold tabular-nums ${barColors}`}
                    >
                      {isSwap ? '⇄' : isSorted ? '✓' : ''}
                    </div>
                    <span className="text-[10px] font-mono text-slate-500 mt-1 tabular-nums">
                      [{idx}]
                    </span>
                    <div className="min-h-[16px] mt-0.5 text-[10px] font-mono font-semibold text-cyan-300 text-center truncate max-w-full">
                      {ptrLabels ? ptrLabels.join(', ') : ''}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      );
    }

    // 2. Graph / Tree / Recursion Call Tree
    if (mode === 'graph') {
      const nodes = currentFrame.nodes || [];
      const edges = currentFrame.edges || [];
      const nodeById = new Map(nodes.map((n) => [n.id, n]));
      const arrowId = `arrow_${uniqueId}_${large ? 'lg' : 'sm'}`;

      return (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <span>Node State</span>
            <div className="flex flex-wrap items-center gap-3 font-medium">
              <span className="text-cyan-300">Active</span>
              <span className="text-amber-300">Frontier</span>
              <span className="text-emerald-300">Visited / Done</span>
            </div>
          </div>

          <div className="w-full rounded-xl bg-[#020617] border border-slate-800/90 p-2 overflow-hidden">
            <svg
              viewBox="0 0 920 460"
              className={`w-full ${large ? 'max-h-[420px]' : 'max-h-[275px]'} h-auto select-none`}
              role="img"
              aria-label={activeSpec.title}
            >
              <defs>
                <marker
                  id={arrowId}
                  viewBox="0 0 10 10"
                  refX="26"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#38bdf8" />
                </marker>
              </defs>

              {edges.map((edge, idx) => {
                const a = nodeById.get(edge.from);
                const b = nodeById.get(edge.to);
                if (!a || !b || a.x === undefined || a.y === undefined || b.x === undefined || b.y === undefined) {
                  return null;
                }
                const stroke =
                  edge.state === 'active'
                    ? '#f59e0b'
                    : edge.state === 'path' || edge.state === 'visited'
                      ? '#10b981'
                      : '#334155';
                const strokeWidth = edge.state === 'active' || edge.state === 'path' ? 3.2 : 2;
                const mx = (a.x + b.x) / 2;
                const my = (a.y + b.y) / 2;
                return (
                  <g key={`${edge.from}_${edge.to}_${idx}`}>
                    <line
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke={stroke}
                      strokeWidth={strokeWidth}
                      markerEnd={edge.directed ? `url(#${arrowId})` : undefined}
                    />
                    {edge.weight !== undefined && (
                      <g transform={`translate(${mx}, ${my})`}>
                        <rect
                          x="-13"
                          y="-10"
                          width="26"
                          height="20"
                          rx="5"
                          fill="#0f172a"
                          stroke="#334155"
                        />
                        <text
                          textAnchor="middle"
                          dominantBaseline="central"
                          fill="#e2e8f0"
                          fontSize="12"
                          fontFamily="monospace"
                        >
                          {String(edge.weight)}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}

              {nodes.map((node) => {
                const cx = node.x ?? 460;
                const cy = node.y ?? 230;
                const fill =
                  node.state === 'active'
                    ? '#083344'
                    : node.state === 'found' || node.state === 'path' || node.state === 'visited'
                      ? '#064e3b'
                      : node.state === 'frontier'
                        ? '#451a03'
                        : '#0f172a';
                const stroke =
                  node.state === 'active'
                    ? '#22d3ee'
                    : node.state === 'found' || node.state === 'path' || node.state === 'visited'
                      ? '#10b981'
                      : node.state === 'frontier'
                        ? '#f59e0b'
                        : '#475569';
                const r = node.label.length > 4 ? 30 : 25;
                return (
                  <g key={node.id} transform={`translate(${cx}, ${cy})`}>
                    <circle
                      r={r}
                      fill={fill}
                      stroke={stroke}
                      strokeWidth={node.state === 'active' ? 3.5 : 2.2}
                    />
                    <text
                      textAnchor="middle"
                      dominantBaseline="central"
                      fill="#f8fafc"
                      fontSize={node.label.length > 5 ? '11' : '14'}
                      fontWeight="700"
                      fontFamily="monospace"
                    >
                      {node.label}
                    </text>
                    {node.badge !== undefined && (
                      <g transform={`translate(${r - 2}, ${-r + 2})`}>
                        <rect
                          x="-15"
                          y="-10"
                          width="30"
                          height="20"
                          rx="6"
                          fill="#0f172a"
                          stroke={stroke}
                          strokeWidth="1.5"
                        />
                        <text
                          textAnchor="middle"
                          dominantBaseline="central"
                          fill="#a5f3fc"
                          fontSize="11"
                          fontFamily="monospace"
                        >
                          {node.badge}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>

          {currentFrame.frontier && (
            <div className="rounded-lg bg-slate-900/80 border border-slate-800 px-3 py-2 flex items-center gap-2 flex-wrap text-xs">
              <span className="text-slate-400 font-medium">
                {currentFrame.frontierLabel || 'Frontier'}:
              </span>
              {currentFrame.frontier.length === 0 ? (
                <span className="font-mono text-slate-500">[ empty ]</span>
              ) : (
                <span className="font-mono text-cyan-300">
                  [ {currentFrame.frontier.join(' , ')} ]
                </span>
              )}
            </div>
          )}
        </div>
      );
    }

    // 3. Stack / Queue / Linked List
    if (mode === 'stack_queue') {
      const containers = currentFrame.containers || [];
      return (
        <div className="rounded-xl bg-[#020617] border border-slate-800/90 p-4 space-y-4 min-h-[210px]">
          {containers.length === 0 ? (
            <div className="text-xs text-slate-500">No container state.</div>
          ) : (
            containers.map((container, cIdx) => {
              const isStack = container.kind === 'stack';
              const displayItems = isStack ? [...container.items].reverse() : container.items;
              return (
                <div key={cIdx} className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-200">{container.name}</span>
                    <span className="font-mono text-slate-400 tabular-nums">
                      Size: {container.items.length}
                    </span>
                  </div>
                  {displayItems.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-700 py-5 text-center text-xs font-mono text-slate-500">
                      Empty {container.kind}
                    </div>
                  ) : isStack ? (
                    <div className="flex flex-col items-center gap-1.5 max-w-xs mx-auto">
                      {displayItems.map((it, i) => {
                        const isTop = i === 0;
                        const style =
                          it.highlight === 'pushed'
                            ? 'bg-emerald-950/70 border-emerald-400 text-emerald-200'
                            : it.highlight === 'active' || isTop
                              ? 'bg-cyan-950/70 border-cyan-400 text-cyan-200'
                              : 'bg-slate-900 border-slate-700 text-slate-200';
                        return (
                          <div
                            key={i}
                            className={`w-full px-3 py-2 rounded-lg border font-mono text-xs font-semibold flex items-center justify-between ${style}`}
                          >
                            <span>{String(it.value)}</span>
                            {isTop && <span className="text-[10px] text-cyan-300">TOP</span>}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 overflow-x-auto py-2">
                      {displayItems.map((it, i) => {
                        const isFront = i === 0;
                        const isRear = i === displayItems.length - 1;
                        const style =
                          it.highlight === 'pushed'
                            ? 'bg-emerald-950/70 border-emerald-400 text-emerald-200'
                            : it.highlight === 'active' || isFront
                              ? 'bg-cyan-950/70 border-cyan-400 text-cyan-200'
                              : 'bg-slate-900 border-slate-700 text-slate-200';
                        return (
                          <React.Fragment key={i}>
                            <div
                              className={`min-w-[68px] px-3 py-2.5 rounded-lg border font-mono text-xs font-semibold text-center shrink-0 ${style}`}
                            >
                              <div>{String(it.value)}</div>
                              {(isFront || isRear) && (
                                <div className="text-[9px] text-slate-400 mt-0.5">
                                  {isFront && isRear ? 'FRONT/REAR' : isFront ? 'FRONT' : 'REAR'}
                                </div>
                              )}
                            </div>
                            {container.kind === 'list' && i < displayItems.length - 1 && (
                              <span className="text-slate-500 font-mono text-xs shrink-0">→</span>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      );
    }

    // 4. DP Matrix / Grid Table
    if (mode === 'matrix') {
      const grid = currentFrame.grid || [];
      const headers = currentFrame.headers || [];
      const rowLabels = currentFrame.rowLabels || [];
      const activeCell = currentFrame.activeCell;
      const deps = new Set((currentFrame.dependencyCells || []).map(([r, c]) => `${r}:${c}`));
      const completed = new Set((currentFrame.completedCells || []).map(([r, c]) => `${r}:${c}`));

      return (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <span>Cell Legend</span>
            <div className="flex items-center gap-3 font-medium">
              <span className="text-cyan-300">Active Cell</span>
              <span className="text-amber-300">Dependency</span>
              <span className="text-emerald-300">Computed</span>
            </div>
          </div>
          <div className="rounded-xl bg-[#020617] border border-slate-800/90 p-3 overflow-x-auto">
            <table className="w-full text-center border-collapse font-mono text-xs tabular-nums">
              {headers.length > 0 && (
                <thead>
                  <tr>
                    {rowLabels.length > 0 && <th className="p-2 text-left text-slate-500 border border-slate-800">#</th>}
                    {headers.map((h, i) => (
                      <th key={i} className="p-2 bg-slate-900/90 text-slate-300 border border-slate-800 font-semibold">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
              )}
              <tbody>
                {grid.map((row, rIdx) => (
                  <tr key={rIdx}>
                    {rowLabels.length > 0 && (
                      <th className="p-2 text-left bg-slate-900/70 text-slate-300 border border-slate-800 font-medium whitespace-nowrap">
                        {rowLabels[rIdx] || `r${rIdx}`}
                      </th>
                    )}
                    {row.map((val, cIdx) => {
                      const key = `${rIdx}:${cIdx}`;
                      const isCurr = activeCell && activeCell[0] === rIdx && activeCell[1] === cIdx;
                      const isDep = deps.has(key);
                      const isDone = completed.has(key);
                      const cellClass = isCurr
                        ? 'bg-cyan-500/25 border-cyan-400 text-cyan-100 font-bold ring-1 ring-cyan-400'
                        : isDep
                          ? 'bg-amber-500/20 border-amber-400 text-amber-200 font-semibold'
                          : isDone
                            ? 'bg-emerald-950/35 border-slate-800 text-emerald-200'
                            : 'bg-slate-950 border-slate-800 text-slate-400';
                      return (
                        <td key={cIdx} className={`p-2 border transition-colors ${cellClass}`}>
                          {String(val)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      );
    }

    // 5. Timeline / OS CPU Scheduling Gantt Chart
    if (mode === 'timeline') {
      const lanes = currentFrame.lanes || [];
      const maxEnd = Math.max(
        currentFrame.currentTime || 1,
        ...lanes.flatMap((l) => l.segments.map((s) => s.end)),
        10
      );
      return (
        <div className="rounded-xl bg-[#020617] border border-slate-800/90 p-4 space-y-3 overflow-x-auto">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Execution Timeline (Gantt)</span>
            <span className="font-mono text-cyan-300 tabular-nums">
              t = {currentFrame.currentTime ?? 0}
            </span>
          </div>
          <div className="space-y-2.5 min-w-[380px]">
            {lanes.map((lane, lIdx) => (
              <div key={lIdx} className="flex items-center gap-2.5">
                <div className="w-14 text-xs font-mono font-semibold text-slate-200 shrink-0">
                  {lane.name}
                </div>
                <div className="flex-1 h-8 rounded-md bg-slate-900 border border-slate-800 relative overflow-hidden">
                  {lane.segments.map((seg, sIdx) => {
                    const leftPct = (seg.start / maxEnd) * 100;
                    const widthPct = Math.max(4, ((seg.end - seg.start) / maxEnd) * 100);
                    const segColor =
                      seg.state === 'done'
                        ? 'bg-emerald-500/80 border-emerald-300 text-slate-950'
                        : seg.state === 'waiting'
                          ? 'bg-amber-500/70 border-amber-300 text-slate-950'
                          : 'bg-cyan-500/85 border-cyan-300 text-slate-950';
                    return (
                      <div
                        key={sIdx}
                        style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                        className={`absolute top-0.5 bottom-0.5 rounded-xs border text-[10px] font-mono font-bold flex items-center justify-center truncate px-1 ${segColor}`}
                        title={`${seg.label}: [${seg.start}..${seg.end}]`}
                      >
                        {seg.label}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      );
    }

    // 6. Canvas / Physics / Math 2D Plot
    const plot = currentFrame.plot;
    const xRange = plot?.xRange || [0, 10];
    const yRange = plot?.yRange || [0, 10];
    const w = 780;
    const h = 380;
    const padL = 55;
    const padR = 25;
    const padT = 24;
    const padB = 42;
    const spanX = Math.max(0.0001, xRange[1] - xRange[0]);
    const spanY = Math.max(0.0001, yRange[1] - yRange[0]);
    const toSvgX = (x: number) => padL + ((x - xRange[0]) / spanX) * (w - padL - padR);
    const toSvgY = (y: number) => h - padB - ((y - yRange[0]) / spanY) * (h - padT - padB);
    const curvePath = (plot?.curvePoints || [])
      .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${toSvgX(pt.x).toFixed(1)} ${toSvgY(pt.y).toFixed(1)}`)
      .join(' ');
    const plotArrowId = `vec_${uniqueId}_${large ? 'lg' : 'sm'}`;

    return (
      <div className="rounded-xl bg-[#020617] border border-slate-800/90 p-2">
        <svg viewBox={`0 0 ${w} ${h}`} className="w-full max-h-[300px] h-auto select-none">
          <defs>
            <marker id={plotArrowId} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#f59e0b" />
            </marker>
          </defs>
          {/* Coordinate Axes */}
          <line x1={padL} y1={padT} x2={padL} y2={h - padB} stroke="#334155" strokeWidth="1.5" />
          <line x1={padL} y1={h - padB} x2={w - padR} y2={h - padB} stroke="#334155" strokeWidth="1.5" />
          <text x={w / 2} y={h - 10} textAnchor="middle" fill="#94a3b8" fontSize="11" fontFamily="monospace">
            {plot?.xLabel || 'x'} ({xRange[0]} .. {xRange[1]})
          </text>
          <text x={14} y={h / 2} textAnchor="middle" fill="#94a3b8" fontSize="11" fontFamily="monospace" transform={`rotate(-90 14 ${h / 2})`}>
            {plot?.yLabel || 'y'} ({yRange[0]} .. {yRange[1]})
          </text>

          {curvePath && (
            <path d={curvePath} fill="none" stroke="#38bdf8" strokeWidth="2.5" />
          )}
          {(plot?.vectors || []).map((vec, i) => (
            <g key={i}>
              <line
                x1={toSvgX(vec.x1)}
                y1={toSvgY(vec.y1)}
                x2={toSvgX(vec.x2)}
                y2={toSvgY(vec.y2)}
                stroke={vec.color || '#f59e0b'}
                strokeWidth="2.5"
                markerEnd={`url(#${plotArrowId})`}
              />
              {vec.label && (
                <text x={toSvgX(vec.x2) + 6} y={toSvgY(vec.y2) - 4} fill={vec.color || '#fcd34d'} fontSize="11" fontFamily="monospace">
                  {vec.label}
                </text>
              )}
            </g>
          ))}
          {(plot?.markers || []).map((m, i) => (
            <g key={i}>
              <circle cx={toSvgX(m.x)} cy={toSvgY(m.y)} r="4" fill={m.color || '#10b981'} />
              {m.label && (
                <text x={toSvgX(m.x)} y={toSvgY(m.y) - 9} textAnchor="middle" fill={m.color || '#6ee7b7'} fontSize="11" fontFamily="monospace">
                  {m.label}
                </text>
              )}
            </g>
          ))}
          {(plot?.bodies || []).map((b, i) => (
            <g key={i}>
              <circle cx={toSvgX(b.x)} cy={toSvgY(b.y)} r={b.r || 7} fill={b.color || '#22d3ee'} stroke="#f8fafc" strokeWidth="1.5" />
              {b.label && (
                <text x={toSvgX(b.x) + 10} y={toSvgY(b.y) - 8} fill="#e0f2fe" fontSize="11" fontFamily="monospace">
                  {b.label}
                </text>
              )}
            </g>
          ))}
        </svg>
      </div>
    );
  };

  const renderDeck = () => {
    const vars =
      currentFrame.variables && typeof currentFrame.variables === 'object' && !Array.isArray(currentFrame.variables)
        ? Object.entries(currentFrame.variables)
        : [];
    const pseudocode = Array.isArray(activeSpec.pseudocode)
      ? activeSpec.pseudocode
      : typeof activeSpec.pseudocode === 'string'
        ? String(activeSpec.pseudocode).split(/\r?\n/).filter((l) => l.trim().length > 0)
        : [];

    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Step Explanation & Variables */}
        <div className={`${pseudocode.length > 0 ? 'lg:col-span-7' : 'lg:col-span-12'} rounded-xl bg-slate-900/70 border border-slate-800 p-3 space-y-2.5`}>
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-cyan-300">
              {currentFrame.title || `Step ${clampedIdx + 1}`}
            </span>
            <span className="font-mono text-slate-400 tabular-nums">
              Step {clampedIdx + 1} / {totalFrames}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
            {currentFrame.explanation}
          </p>

          {vars.length > 0 && (
            <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums">
              {vars.map(([k, v]) => (
                <span key={k} className="text-slate-300">
                  <span className="text-slate-500">{k}:</span>{' '}
                  <span className="text-cyan-200 font-semibold">{String(v)}</span>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Synchronized Pseudocode Trace */}
        {pseudocode.length > 0 && (
          <div className="lg:col-span-5 rounded-xl bg-slate-950 border border-slate-800 p-2.5 font-mono text-[11px] overflow-x-auto">
            {pseudocode.map((line, i) => {
              const lineNo = i + 1;
              const isCurr = currentFrame.codeLine === lineNo;
              return (
                <div
                  key={i}
                  className={`px-2 py-0.5 rounded-sm flex items-start gap-2 ${
                    isCurr ? 'bg-cyan-500/20 text-cyan-200 font-semibold' : 'text-slate-400'
                  }`}
                >
                  <span className="text-slate-600 select-none w-4 shrink-0 text-right tabular-nums">
                    {lineNo}
                  </span>
                  <span className="whitespace-pre">{line}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const renderControls = () => (
    <div className="border-t border-slate-800/90 bg-[#070E1D] px-3.5 py-3 space-y-3">
      {/* Frame Scrubber */}
      <div className="flex items-center gap-3">
        <input
          type="range"
          min={0}
          max={Math.max(0, totalFrames - 1)}
          value={clampedIdx}
          onChange={(e) => {
            setIsPlaying(false);
            setFrameIdx(Number(e.target.value));
          }}
          aria-label="Simulation step scrubber"
          className="flex-1 accent-cyan-400 cursor-pointer"
        />
        <span className="text-[11px] font-mono text-slate-400 whitespace-nowrap tabular-nums">
          {clampedIdx + 1} / {totalFrames}
        </span>
      </div>

      {/* Play / Pause / Step / Speed */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleTogglePlay}
            className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
            <span>{isPlaying ? 'Pause' : clampedIdx >= totalFrames - 1 ? 'Replay' : 'Play'}</span>
          </button>

          <button
            type="button"
            onClick={handleStepBack}
            disabled={clampedIdx <= 0}
            className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 text-xs font-medium inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
            title="Previous step"
          >
            <SkipBack className="w-3.5 h-3.5" />
            <span>Prev</span>
          </button>

          <button
            type="button"
            onClick={handleStepForward}
            disabled={clampedIdx >= totalFrames - 1}
            className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 text-xs font-medium inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
            title="Next step"
          >
            <span>Step</span>
            <SkipForward className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleReset}
            className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
            title="Reset to step 1"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
        </div>

        {/* Speed Selector */}
        <div className="flex items-center gap-1 rounded-lg bg-slate-900 border border-slate-800 p-0.5">
          {SPEED_OPTIONS.map((opt) => (
            <button
              key={opt.label}
              type="button"
              onClick={() => setSpeedMs(opt.ms)}
              className={`px-2 py-1 rounded-md text-[11px] font-mono transition cursor-pointer ${
                speedMs === opt.ms
                  ? 'bg-cyan-500/20 text-cyan-200 font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Custom Input Bar */}
      {(activeSpec.inputLabel || supportsLocalCustomInput || onRequestCustomSimulation) && (
        <form onSubmit={handleApplyCustomInput} className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1">
          <div className="flex items-center gap-1.5 text-xs text-slate-400 shrink-0">
            <SlidersHorizontal className="w-3.5 h-3.5 text-cyan-400" />
            <span>{activeSpec.inputLabel || 'Custom Input'}:</span>
          </div>
          <div className="flex-1 flex items-center gap-2">
            <input
              type="text"
              value={customInput}
              onChange={(e) => setCustomInput(e.target.value)}
              placeholder={activeSpec.defaultInput || 'Enter custom input...'}
              className="flex-1 bg-[#0D182E] border border-[#1E3356] rounded-lg px-3 py-1.5 text-xs font-mono text-slate-100 placeholder-slate-500 focus:outline-none focus:border-cyan-500/60"
            />
            <button
              type="submit"
              disabled={!customInput.trim()}
              className="min-h-[34px] px-3 py-1.5 rounded-lg bg-[#12213D] hover:border-cyan-400 border border-[#1E3356] disabled:opacity-40 text-cyan-200 text-xs font-medium transition cursor-pointer whitespace-nowrap"
            >
              {supportsLocalCustomInput ? 'Run Input' : 'Ask Modi'}
            </button>
          </div>
        </form>
      )}

      {inputNotice && (
        <div className="text-[11px] text-cyan-300 font-medium">{inputNotice}</div>
      )}
    </div>
  );

  return (
    <div className="w-full my-2.5 rounded-xl overflow-hidden border border-cyan-500/35 bg-slate-950/95 shadow-xl transition-all">
      {/* Header Bar */}
      <div className="flex items-center justify-between gap-2 flex-wrap px-3.5 py-2.5 bg-slate-900/90 border-b border-slate-800/80 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <Activity className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span className="text-slate-100 font-semibold truncate max-w-[230px] sm:max-w-md">
            {activeSpec.title}
          </span>
          {activeSpec.subtitle && (
            <span className="hidden md:inline text-slate-400 truncate max-w-xs">
              · {activeSpec.subtitle}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center rounded-lg bg-slate-800/90 p-0.5 border border-slate-700/60">
            <button
              type="button"
              onClick={() => setViewMode('stage')}
              className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition cursor-pointer ${
                viewMode === 'stage'
                  ? 'bg-cyan-600 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Player
            </button>
            <button
              type="button"
              onClick={() => setViewMode('spec')}
              className={`px-2 py-0.5 rounded-md text-[11px] font-medium flex items-center gap-1 transition cursor-pointer ${
                viewMode === 'spec'
                  ? 'bg-cyan-600 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Code2 className="w-3 h-3" />
              <span>Frames JSON</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setIsExpanded(true)}
            className="px-2 py-1 rounded-md text-xs font-medium text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 transition flex items-center gap-1 cursor-pointer"
            title="Enlarge visualizer"
          >
            <Maximize2 className="w-3 h-3" />
            <span className="hidden sm:inline">Enlarge</span>
          </button>

          <button
            type="button"
            onClick={handleCopyJson}
            className="px-2 py-1 rounded-md text-xs font-medium text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 transition flex items-center gap-1 cursor-pointer"
            title="Copy visualizer frames JSON"
          >
            {copied ? (
              <Check className="w-3 h-3 text-emerald-400" />
            ) : (
              <Copy className="w-3 h-3 text-slate-400" />
            )}
          </button>
        </div>
      </div>

      {viewMode === 'stage' ? (
        <>
          <div className="p-3.5 space-y-3 bg-[#091326]">
            {renderStage(false)}
            {renderDeck()}
          </div>
          {renderControls()}
        </>
      ) : (
        <div className="p-3.5 max-h-80 overflow-auto bg-slate-950 font-mono text-[11px] text-cyan-100/90">
          <pre className="whitespace-pre-wrap">{JSON.stringify(activeSpec, null, 2)}</pre>
        </div>
      )}

      {isExpanded && (
        <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex flex-col p-4 sm:p-6">
          <div className="flex items-center justify-between pb-3 mb-3 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-cyan-400" />
              <h3 className="text-sm font-semibold text-white">{activeSpec.title}</h3>
            </div>
            <button
              type="button"
              onClick={() => setIsExpanded(false)}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
              aria-label="Close fullscreen visualizer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 overflow-auto rounded-2xl border border-slate-800 bg-[#091326] flex flex-col justify-between">
            <div className="p-4 sm:p-6 space-y-4">
              {renderStage(true)}
              {renderDeck()}
            </div>
            {renderControls()}
          </div>
        </div>
      )}
    </div>
  );
};
