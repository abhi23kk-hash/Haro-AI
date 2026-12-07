import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Maximize2,
  Minimize2,
  Monitor,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import type { ActiveVisionSession } from '../../utils/liveVisionCapture';

interface LiveVisionPreviewBarProps {
  visionSession: ActiveVisionSession | null;
  visionError: string | null;
  isLiveVoiceConnected: boolean;
  videoElementRef: React.RefObject<HTMLVideoElement | null>;
  onAskAboutView: (prompt: string) => void;
  onStopVision: () => void;
  onDismissError: () => void;
}

export const LiveVisionPreviewBar: React.FC<LiveVisionPreviewBarProps> = ({
  visionSession,
  visionError,
  isLiveVoiceConnected,
  videoElementRef,
  onAskAboutView,
  onStopVision,
  onDismissError,
}) => {
  const [expanded, setExpanded] = useState(false);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = localVideoRef.current;
    if (!el) return;
    if (visionSession?.stream) {
      el.srcObject = visionSession.stream;
      void el.play().catch(() => {});
    } else {
      el.srcObject = null;
    }
  }, [visionSession]);

  const setMergedRef = (el: HTMLVideoElement | null) => {
    localVideoRef.current = el;
    if (videoElementRef && 'current' in videoElementRef) {
      (videoElementRef as React.MutableRefObject<HTMLVideoElement | null>).current = el;
    }
  };

  if (!visionSession && !visionError) return null;

  return (
    <div className="w-full mb-2.5 space-y-2">
      {visionError && (
        <div className="px-3 py-2 rounded-xl bg-rose-950/70 border border-rose-500/40 text-rose-200 text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
            <span className="truncate">{visionError}</span>
          </div>
          <button
            type="button"
            onClick={onDismissError}
            className="text-rose-300 hover:text-white cursor-pointer shrink-0 p-1"
            aria-label="Dismiss camera or screen error"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {visionSession && (
        <div className="rounded-xl bg-[#0C1930] border border-cyan-500/40 p-2.5 shadow-lg">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div
              className={`relative rounded-lg overflow-hidden border border-slate-700/80 bg-slate-950 shrink-0 transition-all ${
                expanded ? 'w-full sm:w-64 h-40' : 'w-full sm:w-36 h-24'
              }`}
            >
              <video
                ref={setMergedRef}
                autoPlay
                playsInline
                muted
                className={`w-full h-full ${
                  visionSession.kind === 'screen' ? 'object-contain' : 'object-cover'
                }`}
              />
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                className="absolute top-1.5 right-1.5 p-1 rounded-md bg-slate-950/80 hover:bg-slate-900 text-slate-200 border border-slate-700/70 cursor-pointer"
                title={expanded ? 'Compact preview' : 'Larger preview'}
                aria-label={expanded ? 'Compact preview' : 'Larger preview'}
              >
                {expanded ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
              </button>
            </div>

            <div className="flex-1 min-w-0 space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 text-xs text-slate-200 font-medium">
                  {visionSession.kind === 'screen' ? (
                    <Monitor className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  ) : (
                    <Camera className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  )}
                  <span>
                    {visionSession.kind === 'screen' ? 'Live Screen Share' : 'Live Camera Vision'}
                  </span>
                  <span className="text-[11px] font-mono text-emerald-300">
                    &middot; {isLiveVoiceConnected ? 'Streaming 1 FPS to Modi' : 'Ready for snapshot questions'}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={onStopVision}
                  className="px-2.5 py-1 rounded-lg bg-rose-950/80 hover:bg-rose-900/80 border border-rose-500/40 text-rose-200 text-[11px] font-medium flex items-center gap-1 cursor-pointer transition"
                >
                  <Square className="w-2.5 h-2.5 fill-current" />
                  <span>Stop Share</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    onAskAboutView(
                      visionSession.kind === 'screen'
                        ? 'Look at my shared screen and explain what is happening or why it might be failing.'
                        : 'Look at what I am showing on my camera and explain or check it.'
                    )
                  }
                  className="px-2.5 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-200 text-[11px] font-medium flex items-center gap-1 cursor-pointer transition"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Ask Modi about this view</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onAskAboutView('Why is this code failing? Check any errors or bugs visible here.')
                  }
                  className="px-2.5 py-1 rounded-lg bg-slate-800/90 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] cursor-pointer transition"
                >
                  Why is this code failing?
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onAskAboutView('Check my handwritten steps or diagram shown here and point out any mistakes.')
                  }
                  className="px-2.5 py-1 rounded-lg bg-slate-800/90 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] cursor-pointer transition"
                >
                  Check handwritten work
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
