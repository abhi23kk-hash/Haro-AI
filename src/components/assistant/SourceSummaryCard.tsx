import React from 'react';
import { ExternalLink, Globe, PlaySquare, Newspaper } from 'lucide-react';
import type { SourceSummaryItem } from '../../types';

interface SourceSummaryCardProps {
  sources: SourceSummaryItem[];
  title?: string;
  onFollowUp?: (prompt: string) => void;
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export const SourceSummaryCard: React.FC<SourceSummaryCardProps> = ({
  sources,
  title,
  onFollowUp,
}) => {
  const safeSources = (sources || []).filter((s) => s?.url && isSafeHttpUrl(s.url));
  if (safeSources.length === 0) return null;

  return (
    <div className="w-full my-2.5 rounded-xl overflow-hidden border border-slate-800 bg-slate-950/90 shadow-lg">
      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 bg-slate-900/90 border-b border-slate-800 text-xs">
        <div className="flex items-center gap-2 font-semibold text-slate-200">
          <Globe className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span>{title || 'Web & Media Sources'}</span>
        </div>
        <span className="text-[11px] font-mono text-slate-400 tabular-nums">
          {safeSources.length} {safeSources.length === 1 ? 'source' : 'sources'}
        </span>
      </div>

      <div className="divide-y divide-slate-800/70">
        {safeSources.map((src, idx) => (
          <div key={`${src.url}_${idx}`} className="p-3.5 space-y-2 hover:bg-slate-900/40 transition">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <a
                  href={src.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs sm:text-sm font-semibold text-cyan-300 hover:text-cyan-200 hover:underline inline-flex items-center gap-1.5 leading-snug"
                >
                  <span className="text-[11px] font-mono text-slate-400 tabular-nums shrink-0">
                    #{idx + 1}
                  </span>
                  {src.kind === 'youtube' ? (
                    <PlaySquare className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                  ) : src.kind === 'article' ? (
                    <Newspaper className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  ) : (
                    <Globe className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  )}
                  <span className="break-words">{src.title || src.domain}</span>
                  <ExternalLink className="w-3 h-3 shrink-0" />
                </a>
                <p className="text-[11px] font-mono text-slate-400 truncate">
                  {src.kind === 'youtube' ? 'YouTube' : src.domain}
                  {src.authorOrChannel ? ` · ${src.authorOrChannel}` : ''}
                </p>
              </div>

              {onFollowUp && (
                <button
                  type="button"
                  onClick={() =>
                    onFollowUp(`Give me a deeper breakdown of key takeaways from ${src.title || src.url}`)
                  }
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition"
                >
                  Deep Dive
                </button>
              )}
            </div>

            {src.takeaways && src.takeaways.length > 0 ? (
              <ul className="space-y-1 pl-1">
                {src.takeaways.slice(0, 3).map((point, pIdx) => (
                  <li key={pIdx} className="text-xs text-slate-300 leading-relaxed flex items-start gap-2">
                    <span className="text-cyan-400 font-mono mt-0.5">&bull;</span>
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            ) : src.snippet ? (
              <p className="text-xs text-slate-400 leading-relaxed line-clamp-2">{src.snippet}</p>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
};
