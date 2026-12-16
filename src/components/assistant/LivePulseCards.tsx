import React from 'react';
import {
  Cloud,
  CloudLightning,
  CloudRain,
  CloudSnow,
  Droplets,
  ExternalLink,
  RefreshCw,
  Sun,
  TrendingDown,
  TrendingUp,
  Trophy,
  Wind,
} from 'lucide-react';
import type {
  CricketWidgetData,
  MarketQuoteItem,
  MarketWidgetData,
  WeatherWidgetData,
} from '../../types';

function renderWeatherIcon(code: number, className = 'w-6 h-6') {
  if (code >= 95) return <CloudLightning className={`${className} text-amber-400`} />;
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    return <CloudSnow className={`${className} text-sky-300`} />;
  }
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return <CloudRain className={`${className} text-cyan-400`} />;
  }
  if (code <= 1) return <Sun className={`${className} text-amber-300`} />;
  return <Cloud className={`${className} text-slate-300`} />;
}

export const WeatherCard: React.FC<{
  data: WeatherWidgetData;
  onFollowUp?: (prompt: string) => void;
}> = ({ data, onFollowUp }) => {
  const fullLocation = [data.locationName, data.region, data.country].filter(Boolean).join(', ');
  const observedTime = (() => {
    try {
      return new Date(data.observedAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  })();

  return (
    <div className="w-full my-2.5 rounded-xl overflow-hidden border border-slate-800 bg-slate-950/90 shadow-lg">
      <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-slate-900/90 border-b border-slate-800 text-xs">
        <div className="min-w-0 flex items-center gap-2">
          {renderWeatherIcon(data.weatherCode, 'w-4 h-4 shrink-0')}
          <span className="font-semibold text-slate-100 truncate">{fullLocation}</span>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          {observedTime && (
            <span className="text-[11px] font-mono text-slate-400 tabular-nums">
              {observedTime}
            </span>
          )}
          {onFollowUp && (
            <button
              type="button"
              onClick={() => onFollowUp(`What is the weather in ${data.locationName} right now?`)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Refresh</span>
            </button>
          )}
        </div>
      </div>

      <div className="p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
              {renderWeatherIcon(data.weatherCode, 'w-8 h-8')}
            </div>
            <div>
              <div className="text-3xl font-bold tracking-tight text-white font-mono tabular-nums">
                {data.tempC}°C
              </div>
              <p className="text-xs text-slate-300 mt-0.5">{data.condition}</p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4 text-xs">
            <div>
              <p className="text-[11px] text-slate-400">Feels like</p>
              <p className="font-mono font-semibold text-slate-100 tabular-nums mt-0.5">
                {data.feelsLikeC}°C
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-400 flex items-center gap-1">
                <Droplets className="w-3 h-3 text-cyan-400" />
                <span>Humidity</span>
              </p>
              <p className="font-mono font-semibold text-slate-100 tabular-nums mt-0.5">
                {data.humidity}%
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-400 flex items-center gap-1">
                <Wind className="w-3 h-3 text-sky-400" />
                <span>Wind</span>
              </p>
              <p className="font-mono font-semibold text-slate-100 tabular-nums mt-0.5">
                {data.windKmh} km/h
              </p>
            </div>
          </div>
        </div>

        {data.daily && data.daily.length > 0 && (
          <div className="grid grid-cols-5 gap-2 pt-3 border-t border-slate-800/80">
            {data.daily.slice(0, 5).map((day) => (
              <div
                key={day.date}
                className="rounded-lg bg-slate-900/70 border border-slate-800/70 px-2 py-2 flex flex-col items-center text-center gap-1"
              >
                <span className="text-[11px] font-medium text-slate-300">{day.dayLabel}</span>
                {renderWeatherIcon(day.weatherCode, 'w-4 h-4')}
                <div className="text-[11px] font-mono tabular-nums text-slate-100">
                  {day.tempMaxC}°{' '}
                  <span className="text-slate-400">/ {day.tempMinC}°</span>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1">
          <span>Source: {data.sourceName}</span>
          <a
            href={data.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-cyan-300 hover:underline"
          >
            <span>Forecast</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>
    </div>
  );
};

export const CricketScoreCard: React.FC<{
  data: CricketWidgetData;
  onFollowUp?: (prompt: string) => void;
}> = ({ data, onFollowUp }) => {
  return (
    <div className="w-full my-2.5 rounded-xl overflow-hidden border border-slate-800 bg-slate-950/90 shadow-lg">
      <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-slate-900/90 border-b border-slate-800 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <Trophy className="w-4 h-4 text-amber-400 shrink-0" />
          <span className="font-semibold text-slate-100 truncate">{data.title}</span>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <span className="text-[11px] font-mono text-slate-400 tabular-nums">
            {data.matches.length} {data.matches.length === 1 ? 'match' : 'matches'}
          </span>
          {onFollowUp && (
            <button
              type="button"
              onClick={() =>
                onFollowUp(
                  data.focusQuery
                    ? `Refresh live cricket score for ${data.focusQuery}`
                    : 'Refresh live cricket scores'
                )
              }
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Refresh</span>
            </button>
          )}
        </div>
      </div>

      <div className="divide-y divide-slate-800/70">
        {data.matches.map((match) => (
          <div key={match.id} className="px-4 py-3 space-y-2 hover:bg-slate-900/40 transition">
            <div className="flex items-center justify-between gap-3">
              <span
                className={`text-[11px] font-mono font-semibold uppercase tracking-wide ${
                  match.status === 'live'
                    ? 'text-emerald-400'
                    : match.status === 'result'
                      ? 'text-cyan-300'
                      : 'text-slate-400'
                }`}
              >
                {match.status === 'live'
                  ? 'LIVE'
                  : match.status === 'result'
                    ? 'SCORE / RESULT'
                    : 'FIXTURE'}
                {' · '}
                {match.statusText}
              </span>
              {match.link && /^https?:\/\//i.test(match.link) && (
                <a
                  href={match.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] text-cyan-300 hover:underline whitespace-nowrap shrink-0"
                >
                  <span>Match Center</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>

            <div className="space-y-1">
              {match.teams.map((team, idx) => (
                <div key={idx} className="flex items-center justify-between gap-3 text-xs sm:text-sm">
                  <span className="font-medium text-slate-100 truncate">{team.name}</span>
                  {team.score ? (
                    <span className="font-mono font-semibold text-amber-300 tabular-nums shrink-0">
                      {team.score}
                    </span>
                  ) : (
                    <span className="text-[11px] font-mono text-slate-500 shrink-0">—</span>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="px-4 py-2 bg-slate-900/50 border-t border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
        <span>Source: {data.sourceName}</span>
        <a
          href={data.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-cyan-300 hover:underline"
        >
          <span>All Matches</span>
          <ExternalLink className="w-3 h-3" />
        </a>
      </div>
    </div>
  );
};

function MiniSparkline({ series, positive }: { series: number[]; positive: boolean }) {
  if (!series || series.length < 2) return null;
  const min = Math.min(...series);
  const max = Math.max(...series);
  const span = max - min || 1;
  const width = 96;
  const height = 28;
  const points = series
    .map((v, i) => {
      const x = (i / (series.length - 1)) * width;
      const y = height - ((v - min) / span) * (height - 6) - 3;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="overflow-visible shrink-0"
      aria-hidden="true"
    >
      <polyline
        fill="none"
        stroke={positive ? '#34d399' : '#fb7185'}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}

function formatQuotePrice(q: MarketQuoteItem): string {
  const formatted = q.price.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (q.currency === 'INR') return `₹${formatted}`;
  if (q.currency === 'USD') return `$${formatted}`;
  return `${formatted} ${q.currency}`;
}

export const MarketTickerCard: React.FC<{
  data: MarketWidgetData;
  onFollowUp?: (prompt: string) => void;
}> = ({ data, onFollowUp }) => {
  return (
    <div className="w-full my-2.5 rounded-xl overflow-hidden border border-slate-800 bg-slate-950/90 shadow-lg">
      <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-slate-900/90 border-b border-slate-800 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <TrendingUp className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="font-semibold text-slate-100 truncate">{data.title}</span>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          {typeof data.usdToInr === 'number' && (
            <span className="text-[11px] font-mono text-slate-300 tabular-nums">
              1 USD = ₹{data.usdToInr.toFixed(2)}
            </span>
          )}
          {onFollowUp && (
            <button
              type="button"
              onClick={() =>
                onFollowUp(
                  `Refresh market quotes for ${data.quotes.map((q) => q.displayName).join(', ')}`
                )
              }
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Refresh</span>
            </button>
          )}
        </div>
      </div>

      <div className="divide-y divide-slate-800/70">
        {data.quotes.map((q) => {
          const isPositive = q.change >= 0;
          const sign = isPositive ? '+' : '';
          return (
            <div
              key={q.symbol}
              className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-900/40 transition"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2">
                  <span className="text-xs sm:text-sm font-semibold text-slate-100 truncate">
                    {q.displayName}
                  </span>
                  <span className="text-[11px] font-mono text-slate-400">{q.symbol}</span>
                </div>
                {(typeof q.dayLow === 'number' || typeof q.dayHigh === 'number') && (
                  <p className="text-[11px] font-mono text-slate-400 tabular-nums">
                    Range: {q.dayLow?.toLocaleString('en-IN') ?? '—'} –{' '}
                    {q.dayHigh?.toLocaleString('en-IN') ?? '—'}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-4 shrink-0">
                <div className="hidden sm:block">
                  <MiniSparkline series={q.series} positive={isPositive} />
                </div>
                <div className="text-right">
                  <div className="text-sm sm:text-base font-bold font-mono text-white tabular-nums">
                    {formatQuotePrice(q)}
                  </div>
                  <div
                    className={`inline-flex items-center justify-end gap-1 text-[11px] font-mono font-medium tabular-nums ${
                      isPositive ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {isPositive ? (
                      <TrendingUp className="w-3 h-3 shrink-0" />
                    ) : (
                      <TrendingDown className="w-3 h-3 shrink-0" />
                    )}
                    <span>
                      {sign}
                      {q.change.toFixed(2)} ({sign}
                      {q.changePercent.toFixed(2)}%)
                    </span>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="px-4 py-2 bg-slate-900/50 border-t border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
        <span>Source: {data.sourceName}</span>
        <a
          href={data.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-cyan-300 hover:underline"
        >
          <span>Full Chart</span>
          <ExternalLink className="w-3 h-3" />
        </a>
      </div>
    </div>
  );
};
