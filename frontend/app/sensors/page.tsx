'use client'

import { useMemo, useState } from 'react'
import { format } from 'date-fns'
import { id as idLocale } from 'date-fns/locale'
import { Download } from 'lucide-react'
import { useSensorHistory, useSensorHourly, useSensorAnomalies } from '@/hooks/useSensorData'
import { useWSStore } from '@/hooks/useSensorWebSocket'
import { sensorsApi } from '@/lib/api'
import { mockSensorReadings } from '@/lib/mockData'
import { toUtcDate } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import SensorChart from '@/components/sensors/SensorChart'
import SensorTable from '@/components/sensors/SensorTable'
import type { HourlySensorReading, SensorReading } from '@/types'

type SensorNumericKey = keyof Pick<
  SensorReading,
  'ph' | 'turbidity' | 'tds' | 'temperature'
>

const SENSOR_PARAMS: Array<{
  dataKey: SensorNumericKey
  label: string
  color: string
  unit: string
}> = [
  { dataKey: 'ph', label: 'pH', color: '#0891b2', unit: '' },              // cyan-600
  { dataKey: 'turbidity', label: 'Turbiditas (NTU)', color: '#d97706', unit: ' NTU' }, // amber-600
  { dataKey: 'tds', label: 'TDS (ppm)', color: '#059669', unit: ' ppm' },  // emerald-600
  { dataKey: 'temperature', label: 'Suhu (°C)', color: '#f43f5e', unit: ' °C' },       // rose-500
]

type ViewMode = '6h' | '24h' | '48h' | '72h' | 'hourly' | 'all'

const VIEW_OPTIONS: Array<{ value: ViewMode; label: string }> = [
  { value: '6h', label: '6 jam terakhir' },
  { value: '24h', label: '24 jam terakhir' },
  { value: '48h', label: '48 jam terakhir' },
  { value: '72h', label: '72 jam terakhir' },
  { value: 'hourly', label: '7 hari (rata-rata per jam)' },
  { value: 'all', label: 'Semua data (rata-rata per jam)' },
]

const HOURLY_HOURS = 168
const IS_DEMO = process.env.NEXT_PUBLIC_DEMO_MODE === 'true'

const CSV_FIELDS: Array<keyof SensorReading> = [
  'timestamp',
  'ph',
  'tds',
  'turbidity',
  'temperature',
  'water_level',
  'score_overall',
  'score_bathroom',
  'score_kitchen',
  'score_laundry',
  'score_garden',
  'is_sudden_change',
  'anomaly_parameter',
]

function buildDemoCsvBlob(): Blob {
  const escapeCsv = (value: unknown) => {
    if (value === null || value === undefined) return ''
    const str = String(value)
    return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str
  }
  const rows = [...mockSensorReadings].reverse()
  const lines = [
    CSV_FIELDS.join(','),
    ...rows.map((row) => CSV_FIELDS.map((field) => escapeCsv(row[field])).join(',')),
  ]
  return new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' })
}

export default function SensorsPage() {
  const [view, setView] = useState<ViewMode>('24h')
  const [isExporting, setIsExporting] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)
  const isAll = view === 'all'
  const isHourly = view === 'hourly' || isAll
  const hours = isHourly ? HOURLY_HOURS : Number.parseInt(view, 10)

  const handleExport = async () => {
    setIsExporting(true)
    setExportError(null)
    try {
      const blob = IS_DEMO ? buildDemoCsvBlob() : await sensorsApi.exportCsv(hours, isAll)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = isAll ? 'sensor-readings-all.csv' : `sensor-readings-${hours}h.csv`
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
    } catch {
      setExportError('Gagal mengekspor data CSV. Periksa koneksi ke server dan coba lagi.')
    } finally {
      setIsExporting(false)
    }
  }

  const { data: history, isLoading: historyLoading } = useSensorHistory(hours, !isHourly)
  const { data: hourly, isLoading: hourlyLoading } = useSensorHourly(HOURLY_HOURS, isHourly, isAll)
  const { data: anomalies } = useSensorAnomalies(72)
  const { latestReading } = useWSStore()

  const isLoading = isHourly ? hourlyLoading : historyLoading

  // Chart: raw readings for the 6/24/48/72h views, hourly averages otherwise.
  const chartData: Array<SensorReading | HourlySensorReading> = isHourly
    ? hourly ?? []
    : history ?? []

  const historicalRange = useMemo(() => {
    if (isAll || chartData.length === 0) return null
    const first = toUtcDate(chartData[0].timestamp)
    const last = toUtcDate(chartData[chartData.length - 1].timestamp)
    if (!first || !last) return null
    const ageHours = (Date.now() - last.getTime()) / 3_600_000
    if (ageHours <= hours) return null
    return {
      start: format(first, 'dd MMM yyyy HH:mm', { locale: idLocale }),
      end: format(last, 'dd MMM yyyy HH:mm', { locale: idLocale }),
    }
  }, [chartData, hours, isAll])

  // History dari API urut lama → baru (ascending). Tabel "Pembacaan Terbaru"
  // harus menampilkan data TERAKHIR dengan yang terbaru di atas. Reading live
  // dari WebSocket hanya digabung pada mode mentah (bukan mode per jam).
  const latestRows = useMemo(() => {
    if (isHourly) return (hourly ?? []).slice().reverse()

    const rows: SensorReading[] = history ?? []
    const merged =
      latestReading && !rows.some((r) => r.id === latestReading.id)
        ? [...rows, latestReading]
        : rows
    return merged.slice(-50).reverse()
  }, [history, hourly, isHourly, latestReading])

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Data Sensor</h1>
          <p className="text-sm text-muted-foreground mt-0.5">Riwayat pembacaan sensor</p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <select
            value={view}
            onChange={(e) => setView(e.target.value as ViewMode)}
            className="h-9 rounded-md border border-input bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring text-foreground w-full sm:w-auto"
          >
            {VIEW_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
          <Button
            variant="outline"
            size="lg"
            onClick={handleExport}
            disabled={isExporting}
            className="w-full sm:w-auto px-3"
          >
            <Download className="size-4" />
            {isExporting ? 'Mengekspor...' : 'Ekspor CSV'}
          </Button>
        </div>
      </div>

      {exportError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50/60 px-4 py-3 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200"
        >
          {exportError}
        </div>
      )}

      {historicalRange && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/60 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
          Belum ada pembacaan baru dalam {view === 'hourly' ? '7 hari' : `${hours} jam`} terakhir.
          Menampilkan data historis terakhir ({historicalRange.start} – {historicalRange.end}).
        </div>
      )}

      {isLoading ? (
        <div className="grid sm:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-52 rounded-xl border border-border bg-card animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 gap-4">
          {SENSOR_PARAMS.map(({ dataKey, label, color, unit }) => (
            <SensorChart
              key={dataKey}
              data={chartData}
              dataKey={dataKey}
              label={label}
              color={color}
              unit={unit}
              connectNulls={!isHourly}
            />
          ))}
        </div>
      )}

      <section>
        <h2 className="text-xs font-medium text-muted-foreground uppercase tracking-widest mb-3">
          {isAll
            ? 'Rata-rata per Jam (Semua data)'
            : isHourly
              ? 'Rata-rata per Jam (7 hari terakhir)'
              : `Pembacaan Terbaru (${hours} jam terakhir)`}
        </h2>
        <SensorTable data={latestRows} showSampleCount={isHourly} />
      </section>

      {(anomalies?.length ?? 0) > 0 && (
        <section>
          <h2 className="text-xs font-medium text-muted-foreground uppercase tracking-widest mb-3">
            <span className="text-rose-500">Anomali Terdeteksi</span> — 72 jam terakhir ({anomalies!.length} kejadian)
          </h2>
          <SensorTable data={anomalies!} />
        </section>
      )}
    </div>
  )
}
