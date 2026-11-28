'use client'

import { useMemo, useState } from 'react'
import { MaterialIcon } from '@/components/app-ui'
import type { RadarMetric } from '@/lib/learning-analytics'
import { formatBandNumber } from '@/lib/ielts-scoring'

function pointFor(index: number, value: number, radius: number, centerX: number, centerY: number) {
  const angle = (-90 + index * 90) * (Math.PI / 180)
  const normalized = Math.min(9, Math.max(0, value)) / 9
  return {
    x: centerX + Math.cos(angle) * radius * normalized,
    y: centerY + Math.sin(angle) * radius * normalized
  }
}

function pointsToString(points: Array<{ x: number; y: number }>) {
  return points.map((point) => `${point.x.toFixed(2)},${point.y.toFixed(2)}`).join(' ')
}

export function IeltsRadarChart({ metrics }: { metrics: RadarMetric[] }) {
  const [hovered, setHovered] = useState<RadarMetric | null>(null)
  const hasData = metrics.some((metric) => metric.current !== null)
  const centerX = 180
  const centerY = 148
  const radius = 86
  const labelRadius = 126

  const geometry = useMemo(() => {
    const current = metrics.map((metric, index) => metric.current === null
      ? null
      : pointFor(index, metric.current, radius, centerX, centerY))
    const complete = current.every((point) => point !== null)
    const segments = current.flatMap((point, index) => {
      const next = current[(index + 1) % current.length]
      return point && next ? [[point, next]] : []
    })
    const target = metrics.map((metric, index) => pointFor(index, metric.target, radius, centerX, centerY))
    const rings = [3, 6, 9].map((value) =>
      metrics.map((_, index) => pointFor(index, value, radius, centerX, centerY))
    )
    const labels = metrics.map((metric, index) => ({
      metric,
      ...pointFor(index, 9, labelRadius, centerX, centerY)
    }))
    return { current, complete, segments, target, rings, labels }
  }, [metrics])

  if (!hasData) {
    return (
      <div className="radar-empty-state">
        <MaterialIcon name="radar" size={28} />
        <p>完成更多作文批改后，系统会用真实四项评分生成标准表现雷达图。</p>
      </div>
    )
  }

  return (
    <div className="radar-chart" onMouseLeave={() => setHovered(null)}>
      <svg viewBox="0 0 360 300" role="img" aria-label="IELTS 四项能力雷达图">
        {geometry.rings.map((ring, index) => (
          <polygon
            key={index}
            points={pointsToString(ring)}
            fill="none"
            stroke="var(--studio-line-strong)"
            strokeWidth="1"
          />
        ))}
        {metrics.map((metric, index) => {
          const end = pointFor(index, 9, radius, centerX, centerY)
          return (
            <line
              key={metric.key}
              x1={centerX}
              x2={end.x}
              y1={centerY}
              y2={end.y}
              stroke="var(--studio-line)"
              strokeWidth="1"
            />
          )
        })}

        <polygon
          points={pointsToString(geometry.target)}
          fill="none"
          stroke="var(--studio-muted)"
          strokeDasharray="5 5"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="2"
        />
        {geometry.complete ? (
          <polygon
            points={pointsToString(geometry.current.filter((point) => point !== null))}
            fill="var(--studio-tint)"
            fillOpacity=".7"
            stroke="var(--studio-action)"
            strokeLinejoin="round"
            strokeWidth="2"
          />
        ) : geometry.segments.map((segment) => (
          <polyline
            key={pointsToString(segment)}
            points={pointsToString(segment)}
            fill="none"
            stroke="var(--studio-action)"
            strokeWidth="2"
          />
        ))}

        {geometry.current.map((point, index) => {
          const metric = metrics[index]
          if (!point) return null
          return (
            <circle
              key={metric.key}
              cx={point.x}
              cy={point.y}
              r="5"
              fill="var(--studio-paper)"
              stroke="var(--studio-action)"
              strokeWidth="2"
              tabIndex={0}
              onFocus={() => setHovered(metric)}
              onBlur={() => setHovered(null)}
              onMouseEnter={() => setHovered(metric)}
            >
              <title>{`${metric.label}: 当前 ${formatBandNumber(metric.current)}，目标 ${formatBandNumber(metric.target)}`}</title>
            </circle>
          )
        })}

        {geometry.labels.map(({ metric, x, y }, index) => (
          <text
            key={metric.key}
            fill="var(--studio-muted)"
            fontSize="12"
            fontWeight="700"
            textAnchor={index === 1 ? 'start' : index === 3 ? 'end' : 'middle'}
            x={x}
            y={index === 0 ? y + 4 : index === 2 ? y + 10 : y + 4}
          >
            <title>{metric.label}</title>
            {metric.shortLabel}
          </text>
        ))}
      </svg>

      <div className="radar-legend" aria-label="雷达图图例">
        <span><i className="legend-current" /> 当前表现</span>
        <span><i className="legend-target" /> 目标分</span>
      </div>

      <dl className="radar-values" aria-label="四项当前分与目标分">
        {metrics.map((metric) => (
          <div key={metric.key} className={hovered?.key === metric.key ? 'is-highlighted' : undefined}>
            <dt>{metric.shortLabel}</dt>
            <dd>
              <strong aria-label={metric.current === null ? '暂无当前分' : `当前 ${formatBandNumber(metric.current)}`}>{formatBandNumber(metric.current)}</strong>
              <span> 目标 {formatBandNumber(metric.target)}</span>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
