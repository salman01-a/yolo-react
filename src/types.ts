export type LiftType = 'squat' | 'bench' | 'deadlift'

export interface LiftOption {
  id: LiftType
  label: string
  concentricNote: string
}

export const LIFT_OPTIONS: LiftOption[] = [
  {
    id: 'squat',
    label: 'Squat',
    concentricNote: 'Mengukur dorongan naik dari posisi jongkok terbawah sampai berdiri tegak.',
  },
  {
    id: 'bench',
    label: 'Bench Press',
    concentricNote: 'Mengukur dorongan dari dada sampai tangan lurus penuh.',
  },
  {
    id: 'deadlift',
    label: 'Deadlift',
    concentricNote: 'Mengukur tarikan dari lantai sampai berdiri tegak.',
  },
]

export const YOLO_CLASSES = [
  { id: 0, name: '0' },
  { id: 1, name: 'Barbell' },
  { id: 2, name: 'barbell' },
  { id: 3, name: 'barbell_side' },
] as const

export type YoloClassId = (typeof YOLO_CLASSES)[number]['id']

export interface Detection {
  x1: number
  y1: number
  x2: number
  y2: number
  cx: number
  cy: number
  width: number
  height: number
  confidence: number
  classId: number
  className: string
}

export interface FrameDetectionRecord {
  time: number
  detections: Detection[]
  inferenceMs: number
}

export interface TrackPoint {
  time: number
  rawX: number
  rawY: number
  x: number
  y: number
  boxWidth: number
  boxHeight: number
  confidence: number
  classId: number
  className: string
}

export interface BarPathMetrics {
  trackedFrames: number
  totalScannedFrames: number
  verticalTravelPx: number
  horizontalDriftPx: number
}

export type CalibrationMode = 'auto' | 'manual'

export interface CalibrationPoint {
  x: number
  y: number
}

export interface CalibrationReferenceOption {
  label: string
  meters: number
}

export const CALIBRATION_REFERENCE_OPTIONS: CalibrationReferenceOption[] = [
  { label: 'Plate besar standar 20/25 kg (45 cm)', meters: 0.45 },
  { label: 'Plate sedang (40 cm)', meters: 0.4 },
  { label: 'Plate kecil (35 cm)', meters: 0.35 },
  { label: 'Ujung besi barbel / sleeve (5 cm)', meters: 0.05 },
]

export interface CalibrationResult {
  mode: CalibrationMode
  referenceMeters: number
  referencePixels: number | null
  metersPerPixel: number | null
  sourceLabel: string
  warning: string | null
}

export interface DetectedRep {
  repNumber: number
  bottomTime: number
  startTime: number
  endTime: number
  bottomX: number
  bottomY: number
  topX: number
  topY: number
  romMeters: number
  durationSec: number
  meanVelocityMs: number
  peakVelocityMs: number
  velocityLossPct: number
}

export interface RepAnalysisResult {
  reps: DetectedRep[]
  minRomMeters: number
  fastestMeanVelocityMs: number | null
  lastRepMeanVelocityMs: number | null
  velocityDropPct: number | null
}

export interface RpeTableRow {
  rpe: number
  rirLabel: string
  velocityMs: number
}

export interface RpeEstimate {
  lift: LiftType
  velocityMs: number
  estimatedRpe: number
  displayRpe: string
  rirText: string
  effortLabel: string
  isAtMax: boolean
  isBelowTable: boolean
  usingCustomProfile: boolean
  oneRmVelocityMs: number
  table: RpeTableRow[]
  closestRowIndex: number
}

export type PersonalSpeedProfile = Record<LiftType, number | null>

export interface SavedSetRecord {
  id: string
  savedAtIso: string
  lift: LiftType
  clipName: string
  weightKg: number | null
  feltRpe: number | null
  repCount: number
  lastRepVelocityMs: number
  fastestVelocityMs: number
  velocityDropPct: number
  estimatedRpe: number
  displayRpe: string
  rirText: string
  oneRmVelocityMs: number
  usingCustomProfile: boolean
}

export interface VideoMetadata {
  fileName: string
  fileSizeBytes: number
  width: number
  height: number
  duration: number
}

export type ModelLoadState =
  | { status: 'loading' }
  | {
      status: 'ready'
      inputName: string
      outputName: string
      loadMs: number
      runtime: 'worker-wasm' | 'main-wasm'
    }
  | { status: 'error'; message: string }
