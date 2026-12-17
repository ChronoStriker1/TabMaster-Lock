import { steamStores } from '../steamStores'
import { RoutePatch, routerHook } from '@decky/api'
import { sleep } from '@decky/ui'
import { FilterType, TabFilterSettings, TabSettings, TabSettingsDictionary } from '@types'
import { getGamepadUIAudio, SFXPath } from '@lib'
import { trans_string as t } from './i18n'
import { IconType } from 'react-icons'
import { IoGameController } from 'react-icons/io5'
import { FaCompactDisc } from 'react-icons/fa6'
import { BsWindow } from 'react-icons/bs'
import { FaQuestionCircle } from 'react-icons/fa'

/**
 * Waits for a condition to be true.
 * @param retries The number of times to retry the condition.
 * @param delay The time (in ms) between retries.
 * @param check The condition to check.
 * @returns A promise resolving to true if the check was true on any attempt, or false if it failed each time.
 */
export async function waitForCondition(
    retries: number,
    delay: number,
    check: () => boolean | Promise<boolean>
): Promise<boolean> {
    try {
        let tries = retries + 1
        while (tries-- !== 0) {
            if (await check()) {
                return true
            }

            if (tries > 0) {
                await sleep(delay)
            }
        }
    } catch (error) {
        console.error(error)
    }

    return false
}

/**
 * Gets a steam user id from two parts.
 * @param low The low part of the bigint.
 * @param high The high part of the bigint.
 * @returns The user's id as a bigint.
 */
export function getSteamIdFromParts(low: number, high: number): bigint {
    return (BigInt(high) << 32n) | BigInt(low)
}

/**
 * Gets a steam user id from two parts.
 * @param low The low part of the bigint.
 * @param high The high part of the bigint.
 * @returns The user's id as a number.
 */
export function getNonBigIntUserId(low: number, high: number): number {
    return Number(getSteamIdFromParts(low, high) - 76561197960265728n)
}

const DEFAULT_TAB_IDS = new Set([
    'DeckGames',
    'GreatOnDeck',
    'GreatOnMachine',
    'GreatOnFrame',
    'SteamOSCompatible',
    'AllGames',
    'Installed',
    'ReadyToPlay',
    'Favorites',
    'Collections',
    'DesktopApps',
    'Soundtracks',
])

/**
 * Returns a fresh localized default tab settings dictionary so callers never mutate shared state.
 */
export function getDefaultTabsSettings(): TabSettingsDictionary {
    return {
        GreatOnDeck: {
            id: 'GreatOnDeck',
            title: t('LibraryTab_DeckGames', 'Great On Deck', true),
            position: 0,
        },
        GreatOnMachine: {
            id: 'GreatOnMachine',
            title: t('LibraryTab_GreatOnMachine', 'Great On Machine', true),
            position: 0,
        },
        GreatOnFrame: {
            id: 'GreatOnFrame',
            title: t('LibraryTab_GreatOnFrame', 'Great On Frame', true),
            position: 0,
        },
        SteamOSCompatible: {
            id: 'SteamOSCompatible',
            title: t('LibraryTab_SteamOSCompatibleGames', 'SteamOS Compatible', true),
            position: 0,
        },
        AllGames: {
            id: 'AllGames',
            title: t('LibraryTab_AllGames', 'All Games', true),
            position: 1,
        },
        Installed: {
            id: 'Installed',
            title: t('LibraryTab_Installed', 'Installed', true),
            position: 2,
        },
        ReadyToPlay: {
            id: 'ReadyToPlay',
            title: t('LibraryTab_ReadyToPlay', 'Ready to Play', true),
            position: 2,
        },
        Favorites: {
            id: 'Favorites',
            title: t('LibraryTab_Favorites', 'Favorites', true),
            position: 3,
        },
        Collections: {
            id: 'Collections',
            title: t('LibraryTab_Collections', 'Collections', true),
            position: 4,
        },
        DesktopApps: {
            id: 'DesktopApps',
            title: t('LibraryTab_NonSteam', 'Non-steam', true),
            position: 5,
        },
        Soundtracks: {
            id: 'Soundtracks',
            title: t('LibraryTab_Soundtracks', 'Soundtracks', true),
            position: 6,
        },
    }
}

/**
 * Validates that the tabs adhere to the expected structure.
 * @param tabs The tabs to check.
 * @returns True if there were no issues.
 */
export function validateTabStructure(tabs: TabSettingsDictionary): boolean {
    if (!tabs || typeof tabs !== 'object' || Array.isArray(tabs)) return false
    return Object.values(tabs).every((tab: TabSettings) => {
        if (!tab || typeof tab !== 'object') return false
        if (tab.filters !== undefined) {
            if (!Array.isArray(tab.filters)) return false
            if (!('filtersMode' in tab)) tab.filtersMode = 'and'
            return tab.filters.every((filter: TabFilterSettings<FilterType>) => {
                return !!filter && typeof filter === 'object' && filter.type !== undefined
            })
        } else {
            return DEFAULT_TAB_IDS.has(tab.id)
        }
    })
}

/**
 * Gets the current user's steam id.
 * @param useU64 Whether or not the id should be a u64.
 * @returns The user's steam id.
 */
export function getCurrentUserId(useU64 = false): string {
    if (useU64) return window.App.m_CurrentUser.strSteamID
    return BigInt.asUintN(32, BigInt(window.App.m_CurrentUser.strSteamID)).toString()
}

/**
 * Gets an entry icon for an app based on its type.
 * @param entry The app entry.
 * @returns The icon for the app.
 */
export function getAppIconType(entry: any): IconType {
    switch (entry.data.appType) {
        case IncludeCategories.games:
            return IoGameController
        case IncludeCategories.music:
            return FaCompactDisc
        case IncludeCategories.software:
            return BsWindow
        default:
            return FaQuestionCircle
    }
}

/**
 * Bit defines for includeable categories
 */
export enum IncludeCategories {
    games = 1,
    software = 2,
    // tools = 4,
    // videos = 2048,
    music = 8192,
    hidden = 16,
}

/**
 * Gets an updated bit field of categories to include
 * @param bitField The current bit field of categories to include
 * @param categoriesToInclude Object of categories whose bits are to be set
 * @returns A bit field of categories to include with desired bits updated
 */
export function updateCategoriesToIncludeBitField(
    bitField: number,
    categoriesToInclude: { games?: boolean; software?: boolean; music?: boolean; hidden?: boolean }
) {
    let onMask = 0
    let offMask = 0

    for (const key in categoriesToInclude) {
        const category = key as keyof typeof categoriesToInclude

        if (categoriesToInclude[category]) {
            onMask |= IncludeCategories[category]
        } else {
            offMask |= IncludeCategories[category]
        }
    }

    return (bitField | onMask) & ~offMask
}

/**
 * Gets an object containing flags of which categories are set based on bit field of categories
 * @param bitField The bit field of categories to include
 * @returns An object of categories to include
 */
export function getIncludedCategoriesFromBitField(bitField: number) {
    return {
        games: (bitField & IncludeCategories.games) !== 0,
        music: (bitField & IncludeCategories.music) !== 0,
        software: (bitField & IncludeCategories.software) !== 0,
        hidden: (bitField & IncludeCategories.hidden) !== 0,
    }
}

export function debounce(func: Function, wait: number, immediate?: boolean) {
    let timeout: ReturnType<typeof setTimeout> | null = null
    return function (this: any, ...args: any[]) {
        const later = () => {
            timeout = null
            if (!immediate) func.apply(this, args)
        }
        const callNow = immediate && !timeout
        if (timeout !== null) clearTimeout(timeout)
        timeout = setTimeout(later, wait)
        if (callNow) func.apply(this, args)
    }
}

/**
 * Recursive function that checks whether an array of TabFilterSettings contains any filters of a specified type.
 * @param filters The array of TabFilterSettings to check in.
 * @param filterTypes The filter types to check are included.
 * @returns Boolean
 */
export function filtersHaveType(filters: TabFilterSettings<FilterType>[], ...filterTypes: FilterType[]): boolean {
    for (let i = 0; i < filters.length; i++) {
        const filter = filters[i]
        if (filterTypes.includes(filter.type)) return true
        if (filter.type === 'merge') {
            if (filtersHaveType((filter as TabFilterSettings<'merge'>).params.filters, ...filterTypes)) return true
        }
    }
    return false
}

/**
 * Plays audio url while respecting whether user has ui sounds enabled/ disabled
 * @param path Audio url
 */
export function playUISound(path: SFXPath) {
    if (steamStores.settingsStore?.m_ClientSettings?.enable_ui_sounds) {
        getGamepadUIAudio()?.AudioPlaybackManager?.PlayAudioURL?.(path)
    }
}

/**
 * Gets current timestamp in compact form
 * @returns String "YYMMDD-HHMM"
 */
export function getCompactTimestamp() {
    const now = new Date()
    const year = String(now.getFullYear()).slice(-2)
    const month = String(now.getMonth() + 1).padStart(2, '0')
    const day = String(now.getDate()).padStart(2, '0')
    const hours = String(now.getHours()).padStart(2, '0')
    const minutes = String(now.getMinutes()).padStart(2, '0')

    return `${year}${month}${day}-${hours}${minutes}`
}

/**
 * Generates an RFC 4122 v4 UUID using Web Crypto when available.
 */
export function generateId(): string {
    if (typeof crypto !== 'undefined') {
        if (typeof crypto.randomUUID === 'function') {
            return crypto.randomUUID()
        }
        if (typeof crypto.getRandomValues === 'function') {
            const bytes = new Uint8Array(16)
            crypto.getRandomValues(bytes)
            bytes[6] = (bytes[6] & 0x0f) | 0x40
            bytes[8] = (bytes[8] & 0x3f) | 0x80
            const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
            return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
        }
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
        const r = (Math.random() * 16) | 0
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
    })
}

/**
 * Ensures to remove leftover patch instances before continuing to add patch
 */
export function addPatch(route: string, patch: RoutePatch) {
    // Necessary for leftover unremoved patches caused by decky spam loading the plugin when installing from store
    const routePatches = (typeof DeckyPluginLoader !== 'undefined'
        ? DeckyPluginLoader?.routerHook?.routerState?._routePatches?.get(route)
        : undefined)
    if (routePatches) {
        const patchSource = patch.toString()
        const existingPatches = [...routePatches].filter(existingPatch => patchSource === existingPatch.toString())
        existingPatches.forEach(existing => routerHook.removePatch(route, existing as RoutePatch))
    }
    return routerHook.addPatch(route, patch)
}
