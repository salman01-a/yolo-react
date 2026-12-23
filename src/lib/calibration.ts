import type {
  CalibrationMode,
  CalibrationPoint,
  CalibrationResult,
  Detection,
  TrackPoint,
} from '../types'

const MIN_MANUAL_PIXELS = 5

function median(values: number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1] + sorted[mid]) / 2
  }
  return sorted[mid]
}

export function computeCalibration(params: {
  mode: CalibrationMode
  referenceMeters: number
  barPath: TrackPoint[]
  currentDetections: Detection[]
  manualPoints: CalibrationPoint[]
  videoHeight: number
}): CalibrationResult {
  const {
    mode,
    referenceMeters,
    barPath,
    currentDetections,
    manualPoints,
    videoHeight,
  } = params

  if (mode === 'manual') {
    if (manualPoints.length < 2) {
      return {
        mode,
        referenceMeters,
        referencePixels: null,
        metersPerPixel: null,
        sourceLabel:
          manualPoints.length === 1
            ? 'Klik 1 titik lagi di tepi bawah plate'
            : 'Klik tepi atas dan bawah plate di video',
        warning: null,
      }
    }

    const [p1, p2] = manualPoints
    const distPx = Math.hypot(p2.x - p1.x, p2.y - p1.y)
    if (distPx < MIN_MANUAL_PIXELS) {
      return {
        mode,
        referenceMeters,
        referencePixels: null,
        metersPerPixel: null,
        sourceLabel: 'Pengukuran manual',
        warning:
          'Titik terlalu berdekatan. Klik tepi paling atas lalu tepi paling bawah plate.',
      }
    }

    return {
      mode,
      referenceMeters,
      referencePixels: distPx,
      metersPerPixel: referenceMeters / distPx,
      sourceLabel: 'Diukur manual dari plate',
      warning: null,
    }
  }

  const pathHeights = barPath.map((point) => point.boxHeight).filter((h) => h > 0)
  const fallbackHeights = currentDetections
    .map((det) => det.height)
    .filter((h) => h > 0)

  const allHeights = pathHeights.length > 0 ? pathHeights : fallbackHeights
  const plateMinPx = Math.max(36, (videoHeight || 360) * 0.1)

  // Prefer plate-sized detections when calibrating against a 35-45 cm plate
  const plateSizedHeights =
    referenceMeters >= 0.35
      ? allHeights.filter((h) => h >= plateMinPx)
      : allHeights
  const chosenHeights =
    plateSizedHeights.length >= Math.max(1, Math.floor(allHeights.length * 0.25))
      ? plateSizedHeights
      : allHeights

  const medianHeight = median(chosenHeights)

  if (!medianHeight) {
    return {
      mode,
      referenceMeters,
      referencePixels: null,
      metersPerPixel: null,
      sourceLabel: 'Menunggu deteksi plate',
      warning: null,
    }
  }

  let warning: string | null = null
  if (referenceMeters >= 0.35 && medianHeight < plateMinPx) {
    warning =
      'Kamera hanya menangkap ujung kecil barbel, bukan lingkaran plate penuh. Jika hasil RPE terasa meleset, klik tombol Ukur Plate Manual di Pengaturan Akurasi.'
  }

  return {
    mode,
    referenceMeters,
    referencePixels: medianHeight,
    metersPerPixel: referenceMeters / medianHeight,
    sourceLabel: 'Otomatis dari ukuran plate',
    warning,
  }
}

export function pixelsToMeters(
  pixels: number,
  metersPerPixel: number | null,
): number | null {
  if (metersPerPixel === null || !Number.isFinite(metersPerPixel)) {
    return null
  }
  return pixels * metersPerPixel
}
