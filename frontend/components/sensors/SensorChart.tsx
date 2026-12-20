'use client'

import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts'
import { format } from 'date-fns'
import { id as idLocale } from 'date-fns/locale'
import { toUtcDate } from '@/lib/utils'
import type { HourlySensorReading, SensorReading } from '@/types'

type SensorNumericKey = keyof Pick<
  SensorReading,
  'ph' | 'turbidity' | 'tds' | 'temperature' | 'water_level' | 'score_overall'
>

interface Props {
  data: Array<SensorReading | HourlySensorReading>
  dataKey: SensorNumericKey
  label: string
  color?: string
  unit?: string
  connectNulls?: boolean
}

export default function SensorChart({
  data,
  dataKey,
  label,
  color = '#0891b2',
  unit = '',
  connectNulls = true,
}: Props) {
  const firstDate = data.length > 0 ? toUtcDate(data[0].timestamp) : null
  const lastDate = data.length > 1 ? toUtcDate(data[data.length - 1].timestamp) : null
  const spanHours =
    firstDate && lastDate
      ? (lastDate.getTime() - firstDate.getTime()) / 3_600_000
      : 0
  const xTickFormat = spanHours > 24 ? 'dd MMM' : 'HH:mm'

  return (
    <div
      className="rounded-xl border border-border bg-card p-4"
      style={{ boxShadow: '0 2px 12px -4px oklch(0.4 0.1 220 / 0.08)' }}
    >
      <h3 className="text-sm font-medium text-foreground mb-3">{label}</h3>
      <div className="h-44 sm:h-52">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="oklch(0.91 0.008 220)" opacity={0.6} />
          <XAxis
            dataKey="timestamp"
            tickFormatter={(v: string) => {
              const d = toUtcDate(v)
              return d ? format(d, xTickFormat, { locale: idLocale }) : v
            }}
            tick={{ fontSize: 10, fontFamily: 'var(--font-mono)' }}
            interval="preserveStartEnd"
            minTickGap={40}
            stroke="oklch(0.62 0.012 220)"
          />
          <YAxis
            tick={{ fontSize: 10, fontFamily: 'var(--font-mono)' }}
            width={42}
            unit={unit}
            stroke="oklch(0.62 0.012 220)"
          />
          <Tooltip
            labelFormatter={(v: unknown) => {
              const d = toUtcDate(v as string)
              return d ? format(d, 'dd MMM yyyy HH:mm', { locale: idLocale }) : String(v)
            }}
            formatter={(value: unknown) => [`${value as number}${unit}`, label]}
            contentStyle={{
              fontSize: 12,
              fontFamily: 'var(--font-mono)',
              background: 'var(--card)',
              border: '1px solid var(--border)',
              borderRadius: '8px',
              color: 'var(--foreground)',
            }}
          />
          <Line
            type="monotone"
            dataKey={dataKey as string}
            stroke={color}
            dot={false}
            strokeWidth={2}
            connectNulls={connectNulls}
          />
        </LineChart>
      </ResponsiveContainer>
      </div>
    </div>
  )
}
