import type {
  DetectedRep,
  LiftType,
  RepAnalysisResult,
  TrackPoint,
} from '../types'

const MIN_CONCENTRIC_DURATION_SEC = 0.2
const PLATEAU_TRIM_RATIO = 0.04

export function getMinRomMeters(lift: LiftType): number {
  if (lift === 'bench') return 0.15
  return 0.25
}

interface RawSegment {
  bottomIndex: number
  topIndex: number
}

function findConcentricSegments(
  points: TrackPoint[],
  prominencePx: number,
): RawSegment[] {
  if (points.length < 3) return []

  const segments: RawSegment[] = []
  let state: 'seeking_bottom' | 'seeking_top' = 'seeking_bottom'
  let bottomIndex = 0
  let topIndex = 0

  for (let i = 1; i < points.length; i += 1) {
    const y = points[i].y

    if (state === 'seeking_bottom') {
      // Larger Y means lower physically on the screen
      if (y >= points[bottomIndex].y) {
        bottomIndex = i
      } else if (points[bottomIndex].y - y >= prominencePx) {
        // Bar has risen clearly above the bottom reversal
        topIndex = i
        state = 'seeking_top'
      }
    } else {
      // Smaller Y means higher physically (moving toward lockout)
      if (y <= points[topIndex].y) {
        topIndex = i
      } else if (y - points[topIndex].y >= prominencePx) {
        // Bar started descending again, locking in the completed upward rep
        segments.push({ bottomIndex, topIndex })
        bottomIndex = i
        state = 'seeking_bottom'
      }
    }
  }

  // Capture final concentric phase if the clip ends near top lockout
  if (state === 'seeking_top' && topIndex > bottomIndex) {
    segments.push({ bottomIndex, topIndex })
  }

  return segments
}

function trimPausePlateau(
  points: TrackPoint[],
  bottomIndex: number,
  topIndex: number,
): { startIndex: number; endIndex: number } {
  const bottomY = points[bottomIndex].y
  const topY = points[topIndex].y
  const totalRisePx = bottomY - topY

  if (totalRisePx <= 0 || topIndex - bottomIndex <= 2) {
    return { startIndex: bottomIndex, endIndex: topIndex }
  }

  const trimPx = totalRisePx * PLATEAU_TRIM_RATIO

  // Move start forward to the last frame before the bar leaves the bottom pause
  let startIndex = bottomIndex
  for (let i = bottomIndex; i < topIndex; i += 1) {
    if (bottomY - points[i].y <= trimPx) {
      startIndex = i
    } else {
      break
    }
  }

  // Move end backward to the first frame reaching the lockout plateau
  let endIndex = topIndex
  for (let i = topIndex; i > startIndex; i -= 1) {
    if (points[i].y - topY <= trimPx) {
      endIndex = i
    } else {
      break
    }
  }

  if (endIndex <= startIndex) {
    return { startIndex: bottomIndex, endIndex: topIndex }
  }

  return { startIndex, endIndex }
}

function computePeakConcentricVelocity(
  points: TrackPoint[],
  startIndex: number,
  endIndex: number,
  metersPerPixel: number,
): number {
  let peak = 0
  for (let i = startIndex + 1; i <= endIndex; i += 1) {
    const dt = points[i].time - points[i - 1].time
    if (dt <= 0.005) continue
    const dyPx = points[i - 1].y - points[i].y
    if (dyPx <= 0) continue
    const velocity = (dyPx * metersPerPixel) / dt
    if (velocity > peak) {
      peak = velocity
    }
  }
  return peak
}

export function analyzeReps(
  barPath: TrackPoint[],
  metersPerPixel: number | null,
  lift: LiftType,
): RepAnalysisResult {
  const minRomMeters = getMinRomMeters(lift)

  if (
    barPath.length < 3 ||
    metersPerPixel === null ||
    !Number.isFinite(metersPerPixel) ||
    metersPerPixel <= 0
  ) {
    return {
      reps: [],
      minRomMeters,
      fastestMeanVelocityMs: null,
      lastRepMeanVelocityMs: null,
      velocityDropPct: null,
    }
  }

  const minRomPx = Math.max(16, minRomMeters / metersPerPixel)
  const prominencePx = Math.max(14, minRomPx * 0.55)
  const rawSegments = findConcentricSegments(barPath, prominencePx)

  const preliminaryReps: Omit<DetectedRep, 'repNumber' | 'velocityLossPct'>[] =
    []

  for (const segment of rawSegments) {
    const { startIndex, endIndex } = trimPausePlateau(
      barPath,
      segment.bottomIndex,
      segment.topIndex,
    )

    const bottomPoint = barPath[segment.bottomIndex]
    const startPoint = barPath[startIndex]
    const endPoint = barPath[endIndex]

    const risePx = startPoint.y - endPoint.y
    const romMeters = risePx * metersPerPixel
    const durationSec = endPoint.time - startPoint.time

    if (romMeters < minRomMeters || durationSec < MIN_CONCENTRIC_DURATION_SEC) {
      continue
    }

    const meanVelocityMs = romMeters / durationSec
    const peakVelocityMs = Math.max(
      meanVelocityMs,
      computePeakConcentricVelocity(
        barPath,
        startIndex,
        endIndex,
        metersPerPixel,
      ),
    )

    preliminaryReps.push({
      bottomTime: bottomPoint.time,
      startTime: startPoint.time,
      endTime: endPoint.time,
      bottomX: startPoint.x,
      bottomY: startPoint.y,
      topX: endPoint.x,
      topY: endPoint.y,
      romMeters,
      durationSec,
      meanVelocityMs,
      peakVelocityMs,
    })
  }

  if (preliminaryReps.length === 0) {
    return {
      reps: [],
      minRomMeters,
      fastestMeanVelocityMs: null,
      lastRepMeanVelocityMs: null,
      velocityDropPct: null,
    }
  }

  const fastestMeanVelocityMs = Math.max(
    ...preliminaryReps.map((rep) => rep.meanVelocityMs),
  )

  const reps: DetectedRep[] = preliminaryReps.map((rep, index) => {
    const loss =
      fastestMeanVelocityMs > 0
        ? Math.max(
            0,
            ((fastestMeanVelocityMs - rep.meanVelocityMs) /
              fastestMeanVelocityMs) *
              100,
          )
        : 0

    return {
      ...rep,
      repNumber: index + 1,
      velocityLossPct: loss,
    }
  })

  const lastRep = reps[reps.length - 1]
  const velocityDropPct = reps.length >= 2 ? lastRep.velocityLossPct : 0

  return {
    reps,
    minRomMeters,
    fastestMeanVelocityMs,
    lastRepMeanVelocityMs: lastRep.meanVelocityMs,
    velocityDropPct,
  }
}
