import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  XCircle,
} from 'lucide-react';
import {
  createInitialSimulation,
  ParsedAutomaton,
  SimulationSnapshot,
  stepSimulation,
} from '../../utils/automatonSimulator';

interface AutomatonSimulatorPanelProps {
  machine: ParsedAutomaton;
  onSnapshotChange?: (snapshot: SimulationSnapshot) => void;
}

export const AutomatonSimulatorPanel: React.FC<AutomatonSimulatorPanelProps> = ({
  machine,
  onSnapshotChange,
}) => {
  const defaultInput = machine.sampleInputs[0] ?? '0011';
  const [inputText, setInputText] = useState<string>(defaultInput);
  const [snapshot, setSnapshot] = useState<SimulationSnapshot>(() =>
    createInitialSimulation(machine, defaultInput)
  );
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [speedMs, setSpeedMs] = useState<number>(650);

  // Reset simulator whenever the underlying diagram changes
  useEffect(() => {
    const initialStr = machine.sampleInputs[0] ?? '0011';
    setInputText(initialStr);
    setIsPlaying(false);
    const next = createInitialSimulation(machine, initialStr);
    setSnapshot(next);
    onSnapshotChange?.(next);
  }, [machine]);

  // Notify parent SVG highlighter on every snapshot change
  useEffect(() => {
    onSnapshotChange?.(snapshot);
  }, [snapshot, onSnapshotChange]);

  // Auto-play timer loop
  useEffect(() => {
    if (!isPlaying) return;
    if (
      snapshot.status === 'accepted' ||
      snapshot.status === 'rejected' ||
      snapshot.status === 'step_limit'
    ) {
      setIsPlaying(false);
      return;
    }

    const timer = setTimeout(() => {
      setSnapshot((prev) => {
        const next = stepSimulation(machine, prev);
        if (
          next.status === 'accepted' ||
          next.status === 'rejected' ||
          next.status === 'step_limit'
        ) {
          setIsPlaying(false);
        }
        return next;
      });
    }, speedMs);

    return () => clearTimeout(timer);
  }, [isPlaying, snapshot, machine, speedMs]);

  const handleReset = (customInput?: string) => {
    const targetInput = customInput !== undefined ? customInput : inputText;
    setIsPlaying(false);
    setSnapshot(createInitialSimulation(machine, targetInput));
  };

  const handleInputChange = (val: string) => {
    setInputText(val);
    setIsPlaying(false);
    setSnapshot(createInitialSimulation(machine, val));
  };

  const handleStep = () => {
    setIsPlaying(false);
    setSnapshot((prev) => stepSimulation(machine, prev));
  };

  const handleTogglePlay = () => {
    if (
      snapshot.status === 'accepted' ||
      snapshot.status === 'rejected' ||
      snapshot.status === 'step_limit'
    ) {
      const fresh = createInitialSimulation(machine, inputText);
      setSnapshot(fresh);
      setIsPlaying(true);
      return;
    }
    setIsPlaying((p) => !p);
  };

  // Build visible 15-cell sliding tape window centered around the head
  const WINDOW_SIZE = 15;
  const halfWin = Math.floor(WINDOW_SIZE / 2);
  const windowStart = snapshot.head - halfWin;
  const visibleCells: Array<{ index: number; symbol: string; isHead: boolean; isPast: boolean }> = [];

  for (let i = 0; i < WINDOW_SIZE; i++) {
    const tapeIdx = windowStart + i;
    const rawSym =
      tapeIdx >= 0 && tapeIdx < snapshot.tape.length
        ? snapshot.tape[tapeIdx]
        : machine.blankSymbol;
    visibleCells.push({
      index: tapeIdx,
      symbol: rawSym || machine.blankSymbol,
      isHead: tapeIdx === snapshot.head,
      isPast: machine.mode === 'automaton' && tapeIdx >= 0 && tapeIdx < snapshot.head,
    });
  }

  const isTerminal =
    snapshot.status === 'accepted' ||
    snapshot.status === 'rejected' ||
    snapshot.status === 'step_limit';

  const statusColors =
    snapshot.status === 'accepted'
      ? 'bg-emerald-950/70 text-emerald-300 border-emerald-500/40'
      : snapshot.status === 'rejected'
        ? 'bg-rose-950/70 text-rose-300 border-rose-500/40'
        : snapshot.status === 'step_limit'
          ? 'bg-amber-950/70 text-amber-300 border-amber-500/40'
          : snapshot.status === 'running'
            ? 'bg-cyan-950/70 text-cyan-300 border-cyan-500/40'
            : 'bg-slate-800/80 text-slate-300 border-slate-700';

  const activeStateLabels =
    snapshot.activeStates.length > 0
      ? snapshot.activeStates.map((id) => machine.states[id]?.label || id).join(', ')
      : 'None';

  return (
    <div className="border-t border-slate-800/90 bg-[#070E1D]/95 px-3.5 py-3 space-y-3">
      {/* Simulator Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Cpu className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span className="text-xs font-semibold text-slate-200">
            {machine.mode === 'turing' ? 'Interactive Turing Tape Runner' : 'Interactive Automaton Runner'}
          </span>
          <span className="text-[11px] font-mono text-slate-400">
            Step {snapshot.stepCount}
          </span>
        </div>

        <div className={`px-2 py-0.5 rounded-md border text-[11px] font-medium flex items-center gap-1 ${statusColors}`}>
          {snapshot.status === 'accepted' && <CheckCircle2 className="w-3 h-3" />}
          {snapshot.status === 'rejected' && <XCircle className="w-3 h-3" />}
          <span>
            {snapshot.status === 'accepted'
              ? 'Accepted'
              : snapshot.status === 'rejected'
                ? 'Rejected'
                : snapshot.status === 'step_limit'
                  ? 'Step Limit'
                  : snapshot.status === 'running'
                    ? 'Running'
                    : 'Ready'}
          </span>
        </div>
      </div>

      {/* Input String & Sample Quick Tests + Transport Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-2 justify-between">
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <label className="text-[11px] text-slate-400 shrink-0 font-medium">Input:</label>
          <input
            type="text"
            value={inputText}
            onChange={(e) => handleInputChange(e.target.value)}
            placeholder="e.g. 0011"
            aria-label="Tape input string"
            className="w-full max-w-[180px] bg-slate-900 border border-slate-700 focus:border-cyan-400 rounded-lg px-2.5 py-1 text-xs font-mono text-cyan-100 outline-none"
          />
          {machine.sampleInputs.length > 0 && (
            <div className="hidden md:flex items-center gap-1 overflow-x-auto">
              {machine.sampleInputs.slice(0, 3).map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => handleInputChange(sample)}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono border transition cursor-pointer ${
                    inputText === sample
                      ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                  title={`Test "${sample}"`}
                >
                  {sample}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleStep}
            disabled={isTerminal}
            className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed border border-slate-700 text-slate-100 text-xs font-medium flex items-center gap-1 transition cursor-pointer"
          >
            <SkipForward className="w-3.5 h-3.5 text-cyan-400" />
            <span>Step</span>
          </button>

          <button
            type="button"
            onClick={handleTogglePlay}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1 transition cursor-pointer ${
              isPlaying
                ? 'bg-amber-500/20 border border-amber-500/50 text-amber-200 hover:bg-amber-500/30'
                : 'bg-cyan-500 hover:bg-cyan-400 text-slate-950'
            }`}
          >
            {isPlaying ? (
              <>
                <Pause className="w-3.5 h-3.5" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>{isTerminal ? 'Replay' : 'Play'}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => handleReset()}
            className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 text-xs flex items-center gap-1 transition cursor-pointer"
            title="Reset tape"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <select
            value={speedMs}
            onChange={(e) => setSpeedMs(Number(e.target.value))}
            aria-label="Simulation speed"
            className="bg-slate-900 border border-slate-700 rounded-lg px-1.5 py-1 text-[11px] font-mono text-slate-300 outline-none cursor-pointer"
          >
            <option value={1000}>0.5x</option>
            <option value={650}>1x</option>
            <option value={320}>2x</option>
            <option value={140}>4x</option>
          </select>
        </div>
      </div>

      {/* Live Tape Strip */}
      <div className="rounded-xl bg-[#030712] border border-slate-800/90 px-2.5 py-2.5 overflow-x-auto">
        <div className="flex items-start justify-center gap-1 min-w-max">
          {visibleCells.map((cell) => {
            const headRing =
              snapshot.status === 'accepted'
                ? 'border-emerald-400 bg-emerald-500/20 text-emerald-100 shadow-[0_0_12px_rgba(16,185,129,0.35)]'
                : snapshot.status === 'rejected'
                  ? 'border-rose-400 bg-rose-500/20 text-rose-100 shadow-[0_0_12px_rgba(244,63,94,0.35)]'
                  : 'border-cyan-400 bg-cyan-500/20 text-white shadow-[0_0_12px_rgba(34,211,238,0.35)]';

            const isBlankChar = cell.symbol === machine.blankSymbol;

            return (
              <div key={cell.index} className="flex flex-col items-center gap-1">
                <div
                  className={`w-8 h-8 rounded-lg border flex items-center justify-center font-mono text-xs font-semibold transition-all ${
                    cell.isHead
                      ? headRing
                      : cell.isPast
                        ? 'border-slate-800 bg-slate-900/40 text-slate-500'
                        : isBlankChar
                          ? 'border-slate-800/80 bg-slate-950 text-slate-600'
                          : 'border-slate-700/80 bg-slate-900 text-slate-200'
                  }`}
                >
                  {cell.symbol}
                </div>
                {cell.isHead ? (
                  <span
                    className={`text-[10px] font-mono font-bold leading-none ${
                      snapshot.status === 'accepted'
                        ? 'text-emerald-400'
                        : snapshot.status === 'rejected'
                          ? 'text-rose-400'
                          : 'text-cyan-400'
                    }`}
                  >
                    ▲
                  </span>
                ) : (
                  <span className="text-[10px] leading-none text-transparent">▲</span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Active State & Status Readout */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-2 text-slate-300">
          <span className="text-slate-500">Active State:</span>
          <span className="px-2 py-0.5 rounded bg-cyan-950/60 border border-cyan-500/30 font-mono text-cyan-200 font-semibold">
            {activeStateLabels}
          </span>
        </div>
        <span className="text-slate-400 truncate max-w-full sm:max-w-xs" title={snapshot.statusNote}>
          {snapshot.statusNote}
        </span>
      </div>
    </div>
  );
};
