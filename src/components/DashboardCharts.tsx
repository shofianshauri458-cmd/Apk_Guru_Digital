import React, { useEffect, useState } from 'react';
import type { AttendanceChartPoint } from '../utils/calculations';

export interface DonutSegment {
  key: string;
  label: string;
  value: number;
  color: string;
  glow: string;
  pillTextClass: string;
  dotBgClass: string;
}

interface AnimatedDonutChartProps {
  segments: DonutSegment[];
  centerValue: string;
  centerLabel: string;
  emptyText: string;
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
  animationKey: string;
  ariaLabel: string;
}

export const AnimatedDonutChart: React.FC<AnimatedDonutChartProps> = ({
  segments,
  centerValue,
  centerLabel,
  emptyText,
  emptyActionLabel,
  onEmptyAction,
  animationKey,
  ariaLabel,
}) => {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setReady(false);
    const raf = window.requestAnimationFrame(() => {
      setReady(true);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [animationKey]);

  const total = segments.reduce((sum, seg) => sum + seg.value, 0);
  const radius = 56;
  const circumference = 2 * Math.PI * radius;

  const activeSegment = selectedKey
    ? segments.find((s) => s.key === selectedKey) ?? null
    : null;
  const activePct =
    activeSegment && total > 0
      ? Math.round((activeSegment.value / total) * 1000) / 10
      : null;

  if (total === 0) {
    return (
      <div className="py-8 text-center space-y-3">
        <p className="text-xs sm:text-sm text-slate-300/80">{emptyText}</p>
        {emptyActionLabel && onEmptyAction && (
          <button
            type="button"
            onClick={onEmptyAction}
            className="navy-glass-well px-4 py-2.5 min-h-[44px] rounded-xl text-xs font-semibold text-cyan-300 hover:text-cyan-200 transition-colors cursor-pointer"
          >
            {emptyActionLabel}
          </button>
        )}
      </div>
    );
  }

  let offsetAcc = 0;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 sm:gap-5 items-center">
      {/* Donut Ring */}
      <div className="sm:col-span-5 flex items-center justify-center">
        <div className="relative w-44 h-44 sm:w-48 sm:h-48 flex items-center justify-center">
          <svg
            viewBox="0 0 160 160"
            className="w-full h-full -rotate-90 overflow-visible"
            role="img"
            aria-label={ariaLabel}
          >
            <circle
              cx="80"
              cy="80"
              r={radius}
              fill="none"
              stroke="rgba(148, 163, 184, 0.14)"
              strokeWidth="16"
            />
            {segments.map((seg) => {
              const targetDash = total > 0 ? (seg.value / total) * circumference : 0;
              const dash = ready ? targetDash : 0;
              const currentOffset = offsetAcc;
              offsetAcc += targetDash;
              const isActive = selectedKey === seg.key;

              if (seg.value <= 0) return null;

              return (
                <circle
                  key={seg.key}
                  cx="80"
                  cy="80"
                  r={radius}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth={isActive ? '20' : '16'}
                  strokeDasharray={`${dash} ${circumference}`}
                  strokeDashoffset={ready ? -currentOffset : 0}
                  strokeLinecap="butt"
                  className="donut-segment-animate cursor-pointer"
                  style={{
                    filter: isActive
                      ? `drop-shadow(0 0 10px ${seg.glow})`
                      : `drop-shadow(0 0 4px ${seg.glow})`,
                  }}
                  onMouseEnter={() => setSelectedKey(seg.key)}
                  onMouseLeave={() => setSelectedKey(null)}
                  onClick={() =>
                    setSelectedKey((prev) => (prev === seg.key ? null : seg.key))
                  }
                />
              );
            })}
          </svg>

          <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-4">
            <span className="font-mono text-2xl sm:text-3xl font-bold text-white tabular-nums tracking-tight">
              {activePct !== null ? `${activePct}%` : centerValue}
            </span>
            <span className="text-[11px] font-medium text-slate-300 mt-0.5 truncate max-w-[108px]">
              {activeSegment ? activeSegment.label : centerLabel}
            </span>
          </div>
        </div>
      </div>

      {/* Interactive Legend Breakdown */}
      <div className="sm:col-span-7 space-y-2">
        {segments.map((seg) => {
          const pct = total > 0 ? Math.round((seg.value / total) * 1000) / 10 : 0;
          const isActive = selectedKey === seg.key;
          return (
            <button
              key={seg.key}
              type="button"
              onMouseEnter={() => setSelectedKey(seg.key)}
              onMouseLeave={() => setSelectedKey(null)}
              onClick={() =>
                setSelectedKey((prev) => (prev === seg.key ? null : seg.key))
              }
              className={`w-full navy-glass-well rounded-2xl px-3.5 py-2.5 min-h-[44px] flex items-center justify-between gap-3 text-left transition-all cursor-pointer ${
                isActive ? 'ring-1 ring-cyan-400/60 bg-white/10' : 'hover:bg-white/10'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`w-3 h-3 rounded-full shrink-0 ${seg.dotBgClass}`}
                  style={{ boxShadow: `0 0 8px ${seg.glow}` }}
                />
                <span className="text-xs font-semibold text-slate-100 truncate">
                  {seg.label}
                </span>
              </div>
              <div className="flex items-center gap-2.5 font-mono text-xs tabular-nums shrink-0">
                <span className="text-white font-bold">{seg.value}</span>
                <span className={`font-semibold ${seg.pillTextClass}`}>
                  {pct}%
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};

interface AnimatedAttendanceBarsProps {
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  series: AttendanceChartPoint[];
  accentVariant: 'cyan-blue' | 'purple-orange';
  emptyText: string;
  onNavigateAttendance: () => void;
  animationKey: string;
}

export const AnimatedAttendanceBars: React.FC<AnimatedAttendanceBarsProps> = ({
  title,
  subtitle,
  icon,
  series,
  accentVariant,
  emptyText,
  onNavigateAttendance,
  animationKey,
}) => {
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setReady(false);
    const raf = window.requestAnimationFrame(() => {
      setReady(true);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [animationKey]);

  const selectedPoint =
    (activeKey ? series.find((p) => p.key === activeKey) : null) ??
    series[series.length - 1] ??
    null;

  const barGradientClass =
    accentVariant === 'cyan-blue'
      ? 'bg-gradient-to-t from-blue-600 via-cyan-400 to-emerald-400 shadow-[0_0_14px_rgba(6,182,212,0.38)]'
      : 'bg-gradient-to-t from-purple-600 via-violet-500 to-orange-400 shadow-[0_0_14px_rgba(168,85,247,0.38)]';

  const ringActiveClass =
    accentVariant === 'cyan-blue'
      ? 'ring-2 ring-cyan-400/75'
      : 'ring-2 ring-purple-400/75';

  return (
    <div className="navy-glass-card rounded-3xl p-4 sm:p-5 space-y-4 flex flex-col justify-between">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-sm sm:text-base font-bold text-white flex items-center gap-2">
            {icon}
            <span className="truncate">{title}</span>
          </h3>
          <p className="text-xs text-slate-300/80 mt-0.5 tabular-nums truncate">
            {subtitle}
          </p>
        </div>
        {selectedPoint && (
          <span className="font-mono text-xs sm:text-sm font-bold text-cyan-300 tabular-nums shrink-0">
            {selectedPoint.presentRate}% Hadir
          </span>
        )}
      </div>

      {series.length === 0 ? (
        <div className="py-8 text-center space-y-3">
          <p className="text-xs sm:text-sm text-slate-300/80">{emptyText}</p>
          <button
            type="button"
            onClick={onNavigateAttendance}
            className="navy-glass-well px-4 py-2.5 min-h-[44px] rounded-xl text-xs font-semibold text-cyan-300 cursor-pointer"
          >
            Input Absensi Sekarang
          </button>
        </div>
      ) : (
        <div className="space-y-3.5">
          {selectedPoint && (
            <div className="navy-glass-well rounded-2xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-white truncate">
                {selectedPoint.fullLabel} · {selectedPoint.total} data
              </span>
              <div className="flex flex-wrap items-center gap-2.5 font-mono tabular-nums text-[11px]">
                <span className="text-emerald-300 font-semibold">H:{selectedPoint.H}</span>
                <span className="text-cyan-300 font-semibold">T:{selectedPoint.T}</span>
                <span className="text-blue-300 font-semibold">I:{selectedPoint.I}</span>
                <span className="text-purple-300 font-semibold">S:{selectedPoint.S}</span>
                <span className="text-orange-300 font-semibold">A:{selectedPoint.A}</span>
              </div>
            </div>
          )}

          <div className="overflow-x-auto pb-1">
            <div className="min-w-[280px] h-44 flex items-end gap-2 sm:gap-2.5 pt-3 px-0.5">
              {series.map((item) => {
                const isSelected = selectedPoint?.key === item.key;
                const targetHeight = ready ? Math.max(10, item.presentRate) : 4;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setActiveKey(item.key)}
                    onMouseEnter={() => setActiveKey(item.key)}
                    className="flex-1 min-w-[40px] flex flex-col items-center gap-1.5 h-full justify-end group cursor-pointer focus-visible:outline-none"
                  >
                    <span className="text-[10px] sm:text-[11px] font-mono font-semibold text-slate-200 tabular-nums">
                      {item.presentRate}%
                    </span>
                    <div
                      className={`w-full max-w-[42px] navy-glass-well rounded-xl h-28 p-1 flex items-end overflow-hidden transition-all ${
                        isSelected ? ringActiveClass : 'opacity-90 group-hover:opacity-100'
                      }`}
                    >
                      <div
                        className={`w-full rounded-lg transition-all duration-500 ease-out ${barGradientClass}`}
                        style={{ height: `${targetHeight}%` }}
                      />
                    </div>
                    <span className="text-[10px] sm:text-[11px] font-mono text-slate-300/90 tabular-nums truncate max-w-full">
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
