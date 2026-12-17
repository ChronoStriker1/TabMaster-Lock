import { call } from '@decky/api'
import { sensitiveCall } from './SensitiveCall'

export interface LockSettings {
    hideLockedTabs: boolean
    hideProtectedGames: boolean
    lockOnTabSwitch: boolean
    lockOnGameLaunch: boolean
    lockOnGameExit: boolean
    autoLockMinutes: number
    parentalMode: boolean
}

export const DEFAULT_LOCK_SETTINGS: LockSettings = {
    hideLockedTabs: false,
    hideProtectedGames: false,
    lockOnTabSwitch: true,
    lockOnGameLaunch: false,
    lockOnGameExit: false,
    autoLockMinutes: 0,
    parentalMode: false,
}

export interface LockStatus {
    configured: boolean
    protected: string[]
    unlocked: string[]
    settings?: Partial<LockSettings>
    parentalUnlocked?: boolean
}

export interface NormalizedLockStatus {
    configured: boolean
    protected: string[]
    unlocked: string[]
    settings: LockSettings
    parentalUnlocked: boolean
}

export type LockAction = 'protect' | 'unlock' | 'unprotect' | 'change' | 'settings' | 'clear' | 'parental'

interface LockResult {
    ok: boolean
    message?: string
    status?: LockStatus
}

const ACTIVITY_EVENTS = ['pointerdown', 'keydown'] as const

/** Session state only; PINs and persistent verifiers never live here. */
export class TabLockController {
    status: NormalizedLockStatus = {
        configured: false,
        protected: [],
        unlocked: [],
        settings: { ...DEFAULT_LOCK_SETTINGS },
        parentalUnlocked: false,
    }
    ready = false
    error = ''
    revision = 0
    private generation = 0
    private userId = ''
    private activeTabId = ''
    private protectedSet = new Set<string>()
    private unlockedSet = new Set<string>()
    private visitedUnlocked = new Set<string>()
    private idleTimer: ReturnType<typeof setTimeout> | null = null
    private lastActivityReset = 0
    private activityBound = false
    private readonly handleActivity = () => {
        const now = Date.now()
        if (now - this.lastActivityReset < 15_000) return
        this.lastActivityReset = now
        this.scheduleIdleTimer()
    }
    readonly events = new EventTarget()

    constructor(private onChange: () => void) {}

    get settings(): LockSettings {
        return this.status.settings
    }

    private setStatus(raw: LockStatus) {
        this.status = {
            configured: !!raw.configured,
            protected: raw.protected ? [...raw.protected] : [],
            unlocked: raw.unlocked ? [...raw.unlocked] : [],
            settings: { ...DEFAULT_LOCK_SETTINGS, ...(raw.settings ?? {}) },
            parentalUnlocked: !!raw.parentalUnlocked,
        }
        this.protectedSet = new Set(this.status.protected)
        this.unlockedSet = new Set(this.status.unlocked)
        for (const id of Array.from(this.visitedUnlocked)) {
            if (!this.unlockedSet.has(id)) this.visitedUnlocked.delete(id)
        }
        this.syncIdleTracking()
    }

    private hasUnlockedSession(): boolean {
        return this.unlockedSet.size > 0 || this.status.parentalUnlocked
    }

    private clearIdleTimer() {
        if (this.idleTimer !== null) {
            clearTimeout(this.idleTimer)
            this.idleTimer = null
        }
    }

    private scheduleIdleTimer() {
        this.clearIdleTimer()
        const minutes = this.status.settings.autoLockMinutes
        if (!this.hasUnlockedSession() || minutes <= 0) return
        this.idleTimer = setTimeout(() => {
            this.idleTimer = null
            if (this.hasUnlockedSession()) {
                void this.lock()
            }
        }, minutes * 60_000)
    }

    private syncIdleTracking() {
        const shouldTrack = this.hasUnlockedSession() && this.status.settings.autoLockMinutes > 0
        if (shouldTrack) {
            this.lastActivityReset = Date.now()
            this.scheduleIdleTimer()
            if (!this.activityBound && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
                for (const eventName of ACTIVITY_EVENTS) {
                    window.addEventListener(eventName, this.handleActivity, { passive: true })
                }
                this.activityBound = true
            }
        } else {
            this.clearIdleTimer()
            if (this.activityBound && typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
                for (const eventName of ACTIVITY_EVENTS) {
                    window.removeEventListener(eventName, this.handleActivity)
                }
                this.activityBound = false
            }
        }
    }

    touchActivity() {
        if (this.hasUnlockedSession() && this.status.settings.autoLockMinutes > 0) {
            this.lastActivityReset = Date.now()
            this.scheduleIdleTimer()
        }
    }

    private changed() {
        this.revision++
        this.events.dispatchEvent(new Event('change'))
        this.onChange()
    }

    reset() {
        this.generation++
        this.ready = false
        this.userId = ''
        this.activeTabId = ''
        this.visitedUnlocked.clear()
        this.setStatus({
            configured: false,
            protected: [],
            unlocked: [],
            settings: { ...DEFAULT_LOCK_SETTINGS },
            parentalUnlocked: false,
        })
        this.changed()
    }

    async load(userId: string) {
        this.reset()
        this.userId = userId
        const generation = this.generation
        try {
            // A frontend reload must never inherit an old backend unlock session.
            const status = await call<[string], LockStatus>('lock_tabs', userId)
            if (generation !== this.generation) return
            this.setStatus(status)
            this.ready = true
            this.error = ''
        } catch {
            if (generation !== this.generation) return
            this.error = 'Tab locks could not load. Reload TabMaster Lock to try again.'
        }
        this.changed()
    }

    isProtected(id: string) {
        return this.protectedSet.has(id)
    }

    isLocked(id: string) {
        return !this.ready || (this.protectedSet.has(id) && !this.unlockedSet.has(id))
    }

    /** Whether a protected tab should be completely hidden from Steam's Library tab bar while locked. */
    isHiddenFromLibrary(id: string) {
        return this.ready && this.status.settings.hideLockedTabs && this.protectedSet.has(id) && !this.unlockedSet.has(id)
    }

    /** Whether QAM/tab management actions currently require a PIN under Parental Mode. */
    isParentalLocked() {
        return this.ready && this.status.configured && this.status.settings.parentalMode && !this.status.parentalUnlocked
    }

    /** Relock an unlocked protected tab after a different library tab becomes active. */
    activateTab(tabId: string) {
        const previousTabId = this.activeTabId
        this.activeTabId = tabId
        this.touchActivity()
        if (!this.settings.lockOnTabSwitch) return

        if (this.isProtected(tabId) && !this.isLocked(tabId)) {
            this.visitedUnlocked.add(tabId)
        }

        if (!previousTabId || previousTabId === tabId) return

        if (this.isProtected(previousTabId) && !this.isLocked(previousTabId)) {
            void this.lock(previousTabId)
            return
        }

        // In stealth mode, switching to any non-locked tab also locks any previously visited stealth tabs.
        if (this.status.settings.hideLockedTabs && !this.isProtected(tabId) && this.visitedUnlocked.size > 0) {
            for (const id of Array.from(this.visitedUnlocked)) {
                if (!this.isLocked(id)) void this.lock(id)
            }
        }
    }

    /** Called when a Steam game starts running. */
    onGameLaunched() {
        if (this.unlockedSet.size === 0) return
        if (this.status.settings.lockOnGameLaunch) {
            void this.lock()
        }
    }

    /** Called when a Steam game stops running. */
    onGameExited() {
        if (this.unlockedSet.size === 0) return
        if (this.status.settings.lockOnGameExit) {
            void this.lock()
        }
    }

    async authenticate(
        action: LockAction,
        tabId: string,
        pin: string,
        newPin?: string,
        lockSettings?: LockSettings
    ): Promise<string | null> {
        const generation = this.generation
        if (!this.ready) return 'Tab locks are unavailable. Reload the plugin.'
        try {
            const args: unknown[] =
                lockSettings !== undefined
                    ? [this.userId, action, tabId, pin, newPin, lockSettings]
                    : [this.userId, action, tabId, pin, newPin]
            const result = await sensitiveCall<LockResult>('authenticate_tab', ...args)
            if (generation !== this.generation) return 'Session changed. Please try again.'
            if (!result.ok || !result.status) return result.message ?? 'PIN verification failed.'
            this.setStatus(result.status)
            this.changed()
            return null
        } catch {
            return 'Unable to verify the PIN. Please try again.'
        }
    }

    async lock(tabId?: string) {
        const generation = ++this.generation
        if (tabId) {
            this.visitedUnlocked.delete(tabId)
        } else {
            this.visitedUnlocked.clear()
        }
        // Hide immediately, before the backend round trip.
        this.setStatus({
            ...this.status,
            unlocked: tabId ? this.status.unlocked.filter(id => id !== tabId) : [],
            parentalUnlocked: tabId ? this.status.parentalUnlocked : false,
        })
        this.changed()
        if (!this.userId) return
        try {
            await call<[string, string | undefined], LockStatus>('lock_tabs', this.userId, tabId)
        } catch {
            if (generation !== this.generation) return
            this.ready = false
            this.error = 'Tab locks lost their backend connection. Reload the plugin.'
            this.changed()
        }
    }
}
