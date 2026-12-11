import { useSyncExternalStore } from 'react'
import { getTheme, subscribeTheme } from '@/theme/theme'

/** The UI theme in effect ('light' or 'dark'). */
export function useTheme() {
  return useSyncExternalStore(subscribeTheme, getTheme)
}
