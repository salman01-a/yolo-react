import type {
  LiftType,
  PersonalSpeedProfile,
  SavedSetRecord,
} from '../types'

const SPEED_PROFILE_KEY = 'rpe_tracker_speed_profile_v1'
const SET_HISTORY_KEY = 'rpe_tracker_set_history_v1'
const THEME_KEY = 'rpe_tracker_theme_v1'

export const EMPTY_SPEED_PROFILE: PersonalSpeedProfile = {
  squat: null,
  bench: null,
  deadlift: null,
}

function isValidFiniteNumber(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val)
}

export function loadSpeedProfile(): PersonalSpeedProfile {
  try {
    const raw = window.localStorage.getItem(SPEED_PROFILE_KEY)
    if (!raw) return { ...EMPTY_SPEED_PROFILE }
    const parsed = JSON.parse(raw) as Record<string, unknown>
    if (!parsed || typeof parsed !== 'object') {
      return { ...EMPTY_SPEED_PROFILE }
    }
    const readLift = (lift: LiftType): number | null => {
      const val = parsed[lift]
      if (isValidFiniteNumber(val) && val >= 0.08 && val <= 0.6) {
        return Number(val.toFixed(2))
      }
      return null
    }
    return {
      squat: readLift('squat'),
      bench: readLift('bench'),
      deadlift: readLift('deadlift'),
    }
  } catch {
    return { ...EMPTY_SPEED_PROFILE }
  }
}

export function saveSpeedProfile(profile: PersonalSpeedProfile): void {
  try {
    window.localStorage.setItem(SPEED_PROFILE_KEY, JSON.stringify(profile))
  } catch {
    // Ignore quota or private-browsing storage errors
  }
}

export function loadSavedSets(): SavedSetRecord[] {
  try {
    const raw = window.localStorage.getItem(SET_HISTORY_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is SavedSetRecord =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof item.id === 'string' &&
        typeof item.lift === 'string' &&
        typeof item.displayRpe === 'string' &&
        isValidFiniteNumber(item.lastRepVelocityMs),
    )
  } catch {
    return []
  }
}

export function saveSavedSets(records: SavedSetRecord[]): void {
  try {
    window.localStorage.setItem(SET_HISTORY_KEY, JSON.stringify(records))
  } catch {
    // Ignore quota or private-browsing storage errors
  }
}

export function loadSavedTheme(): 'light' | 'dark' {
  try {
    const raw = window.localStorage.getItem(THEME_KEY)
    return raw === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

export function saveTheme(theme: 'light' | 'dark'): void {
  try {
    window.localStorage.setItem(THEME_KEY, theme)
  } catch {
    // Ignore storage errors
  }
}
