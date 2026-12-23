import type {
  BarPathMetrics,
  Detection,
  FrameDetectionRecord,
  TrackPoint,
} from '../types'

function distance(x1: number, y1: number, x2: number, y2: number): number {
  return Math.hypot(x2 - x1, y2 - y1)
}

function pickBestDetection(
  candidates: Detection[],
  previousPoint: { x: number; y: number } | null,
  maxJumpPx: number,
): Detection | null {
  if (candidates.length === 0) return null
  if (!previousPoint || candidates.length === 1) {
    return candidates[0]
  }

  // Prefer detections close to the previous bar center so background plates do not hijack the path
  let best = candidates[0]
  let bestScore = -Infinity

  for (const det of candidates) {
    const dist = distance(previousPoint.x, previousPoint.y, det.cx, det.cy)
    const proximityBonus = dist <= maxJumpPx ? 1 - dist / maxJumpPx : -1
    const score = det.confidence + proximityBonus * 0.65
    if (score > bestScore) {
      bestScore = score
      best = det
    }
  }

  return best
}

export function buildBarPath(
  scannedFrames: FrameDetectionRecord[],
  confidenceThreshold: number,
  enabledClasses: number[],
  smoothingWindow: number,
  frameWidth: number,
  frameHeight: number,
): TrackPoint[] {
  if (scannedFrames.length === 0) return []

  const sortedFrames = [...scannedFrames].sort((a, b) => a.time - b.time)
  const frameDiagonal = Math.hypot(frameWidth || 640, frameHeight || 360)
  const maxJumpPx = frameDiagonal * 0.25

  const rawPoints: TrackPoint[] = []
  let previous: { x: number; y: number } | null = null

  for (const frame of sortedFrames) {
    const filtered = frame.detections
      .filter(
        (det) =>
          det.confidence >= confidenceThreshold &&
          enabledClasses.includes(det.classId),
      )
      .sort((a, b) => b.confidence - a.confidence)

    const picked = pickBestDetection(filtered, previous, maxJumpPx)
    if (!picked) continue

    rawPoints.push({
      time: frame.time,
      rawX: picked.cx,
      rawY: picked.cy,
      x: picked.cx,
      y: picked.cy,
      boxWidth: picked.width,
      boxHeight: picked.height,
      confidence: picked.confidence,
      classId: picked.classId,
      className: picked.className,
    })

    previous = { x: picked.cx, y: picked.cy }
  }

  return smoothBarTrack(rawPoints, smoothingWindow)
}

export function smoothBarTrack(
  points: TrackPoint[],
  windowSize: number,
): TrackPoint[] {
  const clampedWindow = Math.max(1, Math.floor(windowSize))
  if (points.length <= 2 || clampedWindow <= 1) {
    return points
  }

  const half = Math.floor(clampedWindow / 2)

  return points.map((point, index) => {
    const start = Math.max(0, index - half)
    const end = Math.min(points.length - 1, index + half)
    let sumX = 0
    let sumY = 0
    let count = 0

    for (let i = start; i <= end; i += 1) {
      sumX += points[i].rawX
      sumY += points[i].rawY
      count += 1
    }

    return {
      ...point,
      x: sumX / count,
      y: sumY / count,
    }
  })
}

export function computeBarPathMetrics(
  points: TrackPoint[],
  totalScannedFrames: number,
): BarPathMetrics {
  if (points.length === 0) {
    return {
      trackedFrames: 0,
      totalScannedFrames,
      verticalTravelPx: 0,
      horizontalDriftPx: 0,
    }
  }

  let minX = points[0].x
  let maxX = points[0].x
  let minY = points[0].y
  let maxY = points[0].y

  for (let i = 1; i < points.length; i += 1) {
    const p = points[i]
    if (p.x < minX) minX = p.x
    if (p.x > maxX) maxX = p.x
    if (p.y < minY) minY = p.y
    if (p.y > maxY) maxY = p.y
  }

  return {
    trackedFrames: points.length,
    totalScannedFrames,
    verticalTravelPx: Math.round(maxY - minY),
    horizontalDriftPx: Math.round(maxX - minX),
  }
}
