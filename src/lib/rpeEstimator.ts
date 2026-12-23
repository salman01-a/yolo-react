import type { LiftType, RpeEstimate, RpeTableRow } from '../types'

export const MIN_CUSTOM_1RM_MS = 0.08
export const MAX_CUSTOM_1RM_MS = 0.6

const BASE_RPE_TABLES: Record<LiftType, RpeTableRow[]> = {
  squat: [
    { rpe: 10, rirLabel: '0', velocityMs: 0.3 },
    { rpe: 9.5, rirLabel: '0.5', velocityMs: 0.34 },
    { rpe: 9, rirLabel: '1', velocityMs: 0.38 },
    { rpe: 8.5, rirLabel: '1.5', velocityMs: 0.43 },
    { rpe: 8, rirLabel: '2', velocityMs: 0.47 },
    { rpe: 7.5, rirLabel: '2.5', velocityMs: 0.52 },
    { rpe: 7, rirLabel: '3', velocityMs: 0.56 },
    { rpe: 6.5, rirLabel: '3.5+', velocityMs: 0.61 },
  ],
  bench: [
    { rpe: 10, rirLabel: '0', velocityMs: 0.17 },
    { rpe: 9.5, rirLabel: '0.5', velocityMs: 0.21 },
    { rpe: 9, rirLabel: '1', velocityMs: 0.25 },
    { rpe: 8.5, rirLabel: '1.5', velocityMs: 0.29 },
    { rpe: 8, rirLabel: '2', velocityMs: 0.33 },
    { rpe: 7.5, rirLabel: '2.5', velocityMs: 0.37 },
    { rpe: 7, rirLabel: '3', velocityMs: 0.42 },
    { rpe: 6.5, rirLabel: '3.5+', velocityMs: 0.47 },
  ],
  deadlift: [
    { rpe: 10, rirLabel: '0', velocityMs: 0.18 },
    { rpe: 9.5, rirLabel: '0.5', velocityMs: 0.22 },
    { rpe: 9, rirLabel: '1', velocityMs: 0.26 },
    { rpe: 8.5, rirLabel: '1.5', velocityMs: 0.31 },
    { rpe: 8, rirLabel: '2', velocityMs: 0.35 },
    { rpe: 7.5, rirLabel: '2.5', velocityMs: 0.4 },
    { rpe: 7, rirLabel: '3', velocityMs: 0.45 },
    { rpe: 6.5, rirLabel: '3.5+', velocityMs: 0.5 },
  ],
}

export const DEFAULT_1RM_VELOCITY: Record<LiftType, number> = {
  squat: BASE_RPE_TABLES.squat[0].velocityMs,
  bench: BASE_RPE_TABLES.bench[0].velocityMs,
  deadlift: BASE_RPE_TABLES.deadlift[0].velocityMs,
}

export function isValidCustomOneRm(
  value: number | null | undefined,
): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= MIN_CUSTOM_1RM_MS &&
    value <= MAX_CUSTOM_1RM_MS
  )
}

export function getLiftRpeTable(
  lift: LiftType,
  customOneRmMs?: number | null,
): RpeTableRow[] {
  const base = BASE_RPE_TABLES[lift]
  if (!isValidCustomOneRm(customOneRmMs)) {
    return base
  }

  const delta = customOneRmMs - base[0].velocityMs
  let prev = 0
  return base.map((row, idx) => {
    const shifted = Number(Math.max(0.04, row.velocityMs + delta).toFixed(2))
    const safeSpeed =
      idx === 0 ? shifted : Math.max(Number((prev + 0.02).toFixed(2)), shifted)
    prev = safeSpeed
    return {
      ...row,
      velocityMs: safeSpeed,
    }
  })
}

function getEffortLabel(rpe: number, isBelowTable: boolean): string {
  if (isBelowTable) return 'Terasa ringan, gerakan bar masih sangat cepat'
  if (rpe >= 9.5) return 'Beban maksimal, hampir tidak ada sisa tenaga'
  if (rpe >= 8.5) return 'Set berat, dorongan bar mulai melambat jelas'
  if (rpe >= 7.5) return 'Set kerja ideal, menantang tapi masih terkontrol'
  return 'Set sedang, kecepatan bar masih terjaga'
}

export function getRepPaceWord(rpe: number, isBelowTable: boolean): string {
  if (isBelowTable) return 'Cepat'
  if (rpe >= 9.5) return 'Maksimal'
  if (rpe >= 8.5) return 'Berat'
  if (rpe >= 7.5) return 'Mulai berat'
  return 'Stabil'
}

function formatPlainRir(rir: number): string {
  if (rir <= 0.2) return 'Tidak ada sisa repetisi (mentok)'
  if (rir <= 0.7) return 'Sisa sekitar setengah sampai 1 repetisi'
  if (rir <= 1.3) return 'Masih kuat sekitar 1 repetisi lagi'
  if (rir <= 1.8) return 'Masih kuat sekitar 1 sampai 2 repetisi lagi'
  if (rir <= 2.3) return 'Masih kuat sekitar 2 repetisi lagi'
  if (rir <= 2.8) return 'Masih kuat sekitar 2 sampai 3 repetisi lagi'
  return 'Masih kuat sekitar 3 repetisi lagi'
}

function findClosestRowIndex(table: RpeTableRow[], velocityMs: number): number {
  let bestIndex = 0
  let bestDiff = Math.abs(table[0].velocityMs - velocityMs)
  for (let i = 1; i < table.length; i += 1) {
    const diff = Math.abs(table[i].velocityMs - velocityMs)
    if (diff < bestDiff) {
      bestDiff = diff
      bestIndex = i
    }
  }
  return bestIndex
}

export function estimateRpeFromVelocity(
  lift: LiftType,
  velocityMs: number,
  customOneRmMs?: number | null,
): RpeEstimate {
  const usingCustomProfile = isValidCustomOneRm(customOneRmMs)
  const table = getLiftRpeTable(lift, customOneRmMs)
  const slowest = table[0]
  const fastest = table[table.length - 1]

  if (velocityMs <= slowest.velocityMs) {
    return {
      lift,
      velocityMs,
      estimatedRpe: 10,
      displayRpe: 'RPE 10',
      rirText: 'Tidak ada sisa repetisi (mentok)',
      effortLabel: getEffortLabel(10, false),
      isAtMax: true,
      isBelowTable: false,
      usingCustomProfile,
      oneRmVelocityMs: slowest.velocityMs,
      table,
      closestRowIndex: 0,
    }
  }

  if (velocityMs >= fastest.velocityMs) {
    return {
      lift,
      velocityMs,
      estimatedRpe: 6,
      displayRpe: 'RPE < 6.5',
      rirText: 'Masih kuat 4 repetisi atau lebih',
      effortLabel: getEffortLabel(6, true),
      isAtMax: false,
      isBelowTable: true,
      usingCustomProfile,
      oneRmVelocityMs: slowest.velocityMs,
      table,
      closestRowIndex: table.length - 1,
    }
  }

  let interpolatedRpe = 8
  for (let i = 0; i < table.length - 1; i += 1) {
    const rowA = table[i]
    const rowB = table[i + 1]
    if (velocityMs >= rowA.velocityMs && velocityMs <= rowB.velocityMs) {
      const ratio =
        (velocityMs - rowA.velocityMs) / (rowB.velocityMs - rowA.velocityMs)
      interpolatedRpe = rowA.rpe + ratio * (rowB.rpe - rowA.rpe)
      break
    }
  }

  // Round to nearest 0.5 RPE (standard gym RPE increments: 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10)
  const halfStepRpe = Math.round(interpolatedRpe * 2) / 2
  const displayNum = Number.isInteger(halfStepRpe)
    ? String(halfStepRpe)
    : halfStepRpe.toFixed(1)
  const rir = Math.max(0, Number((10 - interpolatedRpe).toFixed(1)))

  return {
    lift,
    velocityMs,
    estimatedRpe: halfStepRpe,
    displayRpe: `RPE ${displayNum}`,
    rirText: formatPlainRir(rir),
    effortLabel: getEffortLabel(halfStepRpe, false),
    isAtMax: false,
    isBelowTable: false,
    usingCustomProfile,
    oneRmVelocityMs: slowest.velocityMs,
    table,
    closestRowIndex: findClosestRowIndex(table, velocityMs),
  }
}
