import { findSteamExport } from './findSteamExport'
import type { Unregisterer } from '@types'

interface SleepManager {
    RegisterForNotifyResumeFromSuspend: (cb: () => void) => Unregisterer
}

export const sleepManager = findSteamExport<SleepManager>(value =>
    typeof value === 'object' && value !== null && 'RegisterForNotifyResumeFromSuspend' in value &&
    typeof value.RegisterForNotifyResumeFromSuspend === 'function'
)
