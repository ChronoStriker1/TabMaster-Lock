import { steamStores } from '../../steamStores'
import { IconType } from 'react-icons/lib'
import { MicroSDeckInterop, PluginController } from '@lib'
import { getSteamFeatureLabel } from './SteamFeatures'
import { FaCheckCircle, FaHdd, FaSdCard, FaShoppingCart, FaTrophy, FaUserFriends } from 'react-icons/fa'
import { IoGrid, IoGridOutline } from 'react-icons/io5'
import { SiSteam, SiSteamdeck } from 'react-icons/si'
import {
    FaAward,
    FaBan,
    FaCalendarDays,
    FaCloudArrowDown,
    FaCompactDisc,
    FaFolder,
    FaListCheck,
    FaPlay,
    FaRegClock,
    FaSteam,
    FaTags,
    FaUserPlus,
} from 'react-icons/fa6'
import { BsClockHistory, BsRegex } from 'react-icons/bs'
import { LuCombine } from 'react-icons/lu'
import { CardAndGames } from '@cebbinghaus/microsdeck'
import { MdNewReleases } from 'react-icons/md'
import { trans_string as t } from '@utils'
import { SettingsManager } from '../../state/settings/SettingsManager'
import {
    SteamAppOverview,
    FilterParams,
    FilterType,
    LogicalMode,
    SdCardParamType,
    TabFilterSettings,
    ValidationResponse,
    FilterErrorEntry,
    TagOverrideDict,
} from '@types'

function getSteamOSCompatCategory(app: SteamAppOverview) {
    return (app.steam_hw_compat_category_packed >> 4) & 3 || 0
}

export type CompiledFilterPredicate = (appOverview: SteamAppOverview) => boolean

const BYTES_PER_GB = 1024 ** 3
const ALWAYS_TRUE: CompiledFilterPredicate = () => true
const ALWAYS_FALSE: CompiledFilterPredicate = () => false

/**
 * Define the default params for a filter type here
 * Checking and settings defaults in component is unnecessary
 */
export const FilterDefaultParams: () => { [key in FilterType]: FilterParams<key> } = () => ({
    collection: { id: 'favorite', name: 'Favorites' },
    installed: { installed: true },
    regex: { regex: '', caseInsensitive: false },
    friends: { friends: [], mode: 'and' },
    tags: { tags: [], mode: 'and' },
    whitelist: { games: [] },
    blacklist: { games: [] },
    merge: { filters: [], mode: 'and' },
    platform: { platform: 'steam' },
    'deck compatibility': { category: 3 },
    'steamos compatibility': { category: 2 },
    'machine compatibility': { category: 3 },
    'frame compatibility': { category: 3 },
    'review score': { scoreThreshold: 50, condition: 'above', type: 'metacritic' },
    'time played': { timeThreshold: 60, condition: 'above', units: 'minutes' },
    'recent playtime': { timeThreshold: 60, condition: 'above', units: 'minutes' },
    'size on disk': { gbThreshold: 10, condition: 'above' },
    'release date': { date: undefined, condition: 'above' },
    'purchase date': { date: undefined, condition: 'above' },
    'last played': { date: undefined, condition: 'above' },
    'family sharing': { isFamilyShared: true },
    demo: { isDemo: true },
    'coming soon': { isComingSoon: true },
    streamable: { isStreamable: true },
    'steam features': { features: [], mode: 'and' },
    achievements: { threshold: 10, thresholdType: 'percent', condition: 'above' },
    'sd card': { card: SdCardParamType.INSTALLED },
    'install folder': {
        driveName:
            (typeof installFolderStore !== 'undefined'
                ? installFolderStore?.AllInstallFolders?.find(folder => folder.bIsDefaultFolder)?.strDriveName
                : undefined) ?? '',
    },
    'local collection': getFirstLocalCollectionParams(),
})

function getFirstLocalCollectionParams(): FilterParams<'local collection'> {
    const [id, localCollection] = Object.entries(SettingsManager.getLocalCollections())[0] ?? []
    return { id: id ?? '', name: localCollection?.name ?? '' }
}

/**
 * Dictionary of descriptions for each filter.
 */
export const FilterDescriptions: () => { [key in FilterType]: string } = () => ({
    collection: t('DESCRIPTION_COLLECTION_FILTER', 'Selects apps that are in a certain Steam Collection.'),
    installed: t('DESCRIPTION_INSTALLED_FILTER', 'Selects apps that are installed/uninstalled.'),
    regex: t('DESCRIPTION_REGEX_FILTER', 'Selects apps whose titles match a regular expression.'),
    friends: t('DESCRIPTION_FRIENDS_FILTER', 'Selects apps that are also owned by friends.'),
    tags: t('DESCRIPTION_TAGS_FILTER', 'Selects apps that have specific community tags.'),
    whitelist: t('DESCRIPTION_WHITELIST_FILTER', 'Selects apps that are added to the list.'),
    blacklist: t('DESCRIPTION_BLACKLIST_FILTER', 'Selects apps that are not added to the list.'),
    merge: t('DESCRIPTION_MERGE_FILTER', 'Selects apps that pass a subgroup of filters.'),
    platform: t('DESCRIPTION_PLATFORM_FILTER', 'Selects Steam or non-Steam apps.'),
    'deck compatibility': t(
        'DESCRIPTION_DECK_COMPAT_FILTER',
        'Selects apps that have a specific Steam Deck compatibilty status.'
    ),
    'steamos compatibility': t(
        'DESCRIPTION_STEAMOS_COMPAT_FILTER',
        'Selects apps that have a specific SteamOS compatibilty status.'
    ),
    'machine compatibility': t(
        'DESCRIPTION_MACHINE_COMPAT_FILTER',
        'Selects apps that have a specific Steam Machine compatibilty status.'
    ),
    'frame compatibility': t(
        'DESCRIPTION_FRAME_COMPAT_FILTER',
        'Selects apps that have a specific Steam Frame compatibilty status.'
    ),
    'review score': t('DESCRIPTION_REVIEW_FILTER', 'Selects apps based on their metacritic/steam review score.'),
    'time played': t('DESCRIPTION_TIME_PLAYED_FILTER', 'Selects apps based on your play time.'),
    'recent playtime': t(
        'DESCRIPTION_RECENT_PLAYTIME_FILTER',
        'Selects apps based on your play time in the last two weeks.'
    ),
    'size on disk': t('DESCRIPTION_SIZE_ON_DISK_FILTER', 'Selects apps based on their install size.'),
    'release date': t('DESCRIPTION_RELEASE_DATE_FILTER', 'Selects apps based on their release date.'),
    'purchase date': t('DESCRIPTION_PURCHASE_DATE_FILTER', 'Selects apps based on when you purchased them.'),
    'last played': t('DESCRIPTION_LAST_PLAYED_FILTER', 'Selects apps based on when they were last played.'),
    'family sharing': t(
        'DESCRIPTION_FAMILY_SHARING_FILTER',
        "Selects apps that are/aren't shared from family members."
    ),
    demo: t('DESCRIPTION_DEMO_FILTER', "Selects apps that are/aren't demos."),
    'coming soon': t('DESCRIPTION_COMING_SOON_FILTER', "Selects apps that are/aren't soon to be released."),
    streamable: t('DESCRIPTION_STREAMABLE_FILTER', "Selects apps that can/can't be streamed from another computer."),
    achievements: t('DESCRIPTION_ACHIEVEMENTS_FILTER', 'Selects apps based on their completion percentage.'),
    'steam features': t('DESCRIPTION_STEAM_FEATURES_FILTER', 'Selects apps that support specific Steam Features.'),
    'sd card': t('DESCRIPTION_SD_CARD_FILTER', 'Selects apps that are present on the inserted/specific MicroSD Card.'),
    'install folder': t(
        'DESCRIPTION_INSTALL_FOLDER_FILTER',
        'Selects apps that are installed in a specific Steam Install Folder.'
    ),
    'local collection': t(
        'DESCRIPTION_LOCAL_COLLECTION_FILTER',
        'Selects apps that are in a Local Collection stored on this device.'
    ),
})

/**
 * Dictionary of Labels for each filter.
 */
export const FilterLabels: () => { [key in FilterType]: string } = () => ({
    collection: t('LABEL_COLLECTION_FILTER', 'Collection'),
    installed: t('LABEL_INSTALLED_FILTER', 'Installed'),
    regex: t('LABEL_REGEX_FILTER', 'Regex'),
    friends: t('LABEL_FRIENDS_FILTER', 'Friends'),
    tags: t('LABEL_TAGS_FILTER', 'Tags'),
    whitelist: t('LABEL_WHITELIST_FILTER', 'Whitelist'),
    blacklist: t('LABEL_BLACKLIST_FILTER', 'Blacklist'),
    merge: t('LABEL_MERGE_FILTER', 'Merge'),
    platform: t('LABEL_PLATFORM_FILTER', 'Platform'),
    'deck compatibility': t('LABEL_DECK_COMPAT_FILTER', 'Deck Compatibility'),
    'steamos compatibility': t('LABEL_STEAMOS_COMPAT_FILTER', 'SteamOS Compatibility'),
    'machine compatibility': t('LABEL_MACHINE_COMPAT_FILTER', 'Steam Machine Compatibility'),
    'frame compatibility': t('LABEL_FRAME_COMPAT_FILTER', 'Steam Frame Compatibility'),
    'review score': t('LABEL_REVIEW_FILTER', 'Review Score'),
    'time played': t('LABEL_TIME_PLAYED_FILTER', 'Time Played'),
    'recent playtime': t('LABEL_RECENT_PLAYTIME_FILTER', 'Recent Playtime (2 Weeks)'),
    'size on disk': t('LABEL_SIZE_ON_DISK_FILTER', 'Size On Disk'),
    'release date': t('LABEL_RELEASE_DATE_FILTER', 'Release Date'),
    'purchase date': t('LABEL_PURCHASE_DATE_FILTER', 'Purchase Date'),
    'last played': t('LABEL_LAST_PLAYED_FILTER', 'Last Played'),
    'family sharing': t('LABEL_FAMILY_SHARING_FILTER', 'Family Sharing'),
    demo: t('LABEL_DEMO_FILTER', 'Demo'),
    'coming soon': t('LABEL_COMING_SOON_FILTER', 'Coming Soon'),
    streamable: t('LABEL_STREAMABLE_FILTER', 'Streamable'),
    achievements: t('LABEL_ACHIEVEMENTS_FILTER', 'Achievements'),
    'steam features': t('LABEL_STEAM_FEATURES_FILTER', 'Steam Features'),
    'sd card': t('LABEL_SD_CARD_FILTER', 'MicroSD Card'),
    'install folder': t('LABEL_INSTALL_FOLDER_FILTER', 'Install Folder'),
    'local collection': t('LABEL_LOCAL_COLLECTION_FILTER', 'Local Collection'),
})

/**
 * Dictionary of icons for each filter.
 */
export const FilterIcons: { [filterType in FilterType]: IconType } = {
    collection: IoGrid,
    installed: FaPlay,
    regex: BsRegex,
    friends: FaUserFriends,
    tags: FaTags,
    whitelist: FaCheckCircle,
    blacklist: FaBan,
    merge: LuCombine,
    platform: FaSteam,
    'deck compatibility': SiSteamdeck,
    'steamos compatibility': SiSteam,
    'machine compatibility': SiSteam,
    'frame compatibility': SiSteam,
    'review score': FaAward,
    'time played': FaRegClock,
    'recent playtime': BsClockHistory,
    'size on disk': FaHdd,
    'release date': FaCalendarDays,
    'purchase date': FaShoppingCart,
    'last played': BsClockHistory,
    'family sharing': FaUserPlus,
    demo: FaCompactDisc,
    'coming soon': MdNewReleases,
    streamable: FaCloudArrowDown,
    'steam features': FaListCheck,
    achievements: FaTrophy,
    'sd card': FaSdCard,
    'install folder': FaFolder,
    'local collection': IoGridOutline,
}

const KNOWN_FILTER_TYPES = new Set<string>(Object.keys(FilterIcons))

/**
 * Whether the filter should have an invert option.
 * @param filter The filter to check.
 * @returns True if the filter can be inverted, false if not.
 */
export function canBeInverted(filter: TabFilterSettings<FilterType>): boolean {
    switch (filter.type) {
        case 'regex':
        case 'collection':
        case 'friends':
        case 'tags':
        case 'merge':
        case 'deck compatibility':
        case 'steamos compatibility':
        case 'machine compatibility':
        case 'frame compatibility':
        case 'steam features':
        case 'achievements':
        case 'sd card':
        case 'install folder':
        case 'local collection':
            return true
        case 'platform':
        case 'installed':
        case 'whitelist':
        case 'blacklist':
        case 'review score':
        case 'time played':
        case 'recent playtime':
        case 'size on disk':
        case 'release date':
        case 'purchase date':
        case 'last played':
        case 'demo':
        case 'coming soon':
        case 'family sharing':
        case 'streamable':
            return false
    }
}

/**
 * Checks if a filter has valid params.
 * @param filter The filter to check.
 * @returns True if the filter has valid params.
 */
export function isValidParams(filter: TabFilterSettings<FilterType>): boolean {
    switch (filter.type) {
        case 'regex': {
            const params = (filter as TabFilterSettings<'regex'>).params
            if (!params.regex) return false
            try {
                new RegExp(params.regex, params.caseInsensitive ? 'i' : '')
                return true
            } catch {
                return false
            }
        }
        case 'collection':
            return (
                (filter as TabFilterSettings<'collection'>).params.id !== '' &&
                (filter as TabFilterSettings<'collection'>).params.name !== ''
            )
        case 'local collection':
            return (
                (filter as TabFilterSettings<'local collection'>).params.id !== '' &&
                (filter as TabFilterSettings<'local collection'>).params.name !== ''
            )
        case 'friends':
            return (filter as TabFilterSettings<'friends'>).params.friends.length !== 0
        case 'tags':
            return (filter as TabFilterSettings<'tags'>).params.tags.length !== 0
        case 'whitelist':
        case 'blacklist':
            return (filter as TabFilterSettings<'whitelist'>).params.games.length !== 0
        case 'merge':
            return (filter as TabFilterSettings<'merge'>).params.filters.length !== 0
        case 'release date':
        case 'purchase date':
        case 'last played':
            return (
                (filter as TabFilterSettings<'release date'>).params.date !== undefined ||
                (filter as TabFilterSettings<'release date'>).params.daysAgo !== undefined ||
                (filter as TabFilterSettings<'release date'>).params.isUnknown !== undefined
            )
        case 'steam features':
            return (filter as TabFilterSettings<'steam features'>).params.features.length !== 0
        case 'size on disk':
            return (filter as TabFilterSettings<'size on disk'>).params.gbThreshold !== 0
        case 'installed':
        case 'platform':
        case 'deck compatibility':
        case 'steamos compatibility':
        case 'machine compatibility':
        case 'frame compatibility':
        case 'review score':
        case 'time played':
        case 'recent playtime':
        case 'demo':
        case 'coming soon':
        case 'family sharing':
        case 'streamable':
        case 'achievements':
        case 'sd card':
        case 'install folder':
            return true
    }
}

/**
 * Gets the label for a provided deck verified category.
 * @param category The category to get the label for.
 * @returns The label of the provided category.
 */
export function compatCategoryToLabel(category: number): string {
    switch (category) {
        case 0:
            return t('DeckVerified_CategoryLabel_Unknown', 'Unknown', true)
        case 1:
            return t('DeckVerified_CategoryLabel_Unsupported', 'Unsupported', true)
        case 2:
            return t('DeckVerified_CategoryLabel_Playable', 'Playable', true)
        case 3:
            return t('DeckVerified_CategoryLabel_Verified', 'Verified', true)
        default:
            return ''
    }
}

/**
 * Gets the label for a provided SteamOS verified category.
 * @param category The category to get the label for.
 * @returns The label of the provided category.
 */
export function steamOSCompatCategoryToLabel(category: number): string {
    switch (category) {
        case 0:
            return t('SteamOS_CategoryLabel_Unknown', 'Unknown', true)
        case 1:
            return t('SteamOS_CategoryLabel_Unsupported', 'Unsupported', true)
        case 2:
            return t('SteamOS_CategoryLabel_Compatible', 'Compatible', true)
        default:
            return ''
    }
}

/**
 * Gets the label for a provided Steam Machine verified category.
 * @param category The category to get the label for.
 * @returns The label of the provided category.
 */
export function steamMachineCompatCategoryToLabel(category: number): string {
    switch (category) {
        case 0:
            return t('STEAM_MACHINE_UNKNOWN', 'Unknown', true)
        case 1:
            return t('STEAM_MACHINE_UNSUPPORTED', 'Unsupported', false)
        case 2:
            return t('STEAM_MACHINE_PLAYABLE', 'Playable', false)
        case 3:
            return t('STEAM_MACHINE_VERIFIED', 'Verified', false)
        default:
            return ''
    }
}

/**
 * Gets the label for a provided Steam Frame verified category.
 * @param category The category to get the label for.
 * @returns The label of the provided category.
 */
export function steamFrameCompatCategoryToLabel(category: number): string {
    switch (category) {
        case 0:
            return t('STEAM_FRAME_UNKNOWN', 'Unknown', false)
        case 1:
            return t('STEAM_FRAME_UNSUPPORTED', 'Unsupported', false)
        case 2:
            return t('STEAM_FRAME_PLAYABLE', 'Playable', false)
        case 3:
            return t('STEAM_FRAME_VERIFIED', 'Verified', false)
        default:
            return ''
    }
}

/**
 * Gets the label for a provided steam feature.
 * @param feature The feature to get the label for.
 * @returns The label of the provided feature.
 */
export function steamFeatureToLabel(feature: number): string {
    return getSteamFeatureLabel(feature)
}

/**
 * Validates a filter to ensure it will function properly.
 * @param filter The filter to validate.
 * @returns Whether or not the filter passed, and if not, any errors it produced.
 */
export function validateFilter(filter: TabFilterSettings<FilterType>): ValidationResponse {
    if (filter.inverted === undefined) filter.inverted = false

    switch (filter.type) {
        case 'collection': {
            let passed = true
            const errors: string[] = []
            const collectionFilter = filter as TabFilterSettings<'collection'>

            if (collectionFilter.params.collection) {
                collectionFilter.params.id = collectionFilter.params.collection
                delete collectionFilter.params.collection
            }

            //* Confirm the collection still exists
            const collectionFromStores = steamStores.collectionStore.GetCollection(collectionFilter.params.id)
            if (!collectionFromStores) {
                //* try to find collection by name
                if (collectionFilter.params.name) {
                    const updatedIdCollection = steamStores.collectionStore.userCollections.find(
                        collection => collection.displayName === collectionFilter.params.name
                    )
                    if (updatedIdCollection) {
                        collectionFilter.params.id = updatedIdCollection.id
                    } else {
                        errors.push(`Collection: ${collectionFilter.params.name} no longer exists`)
                        passed = false
                    }
                    //* fallback to error on id if user has old config without name
                } else {
                    errors.push(`Collection with id: ${collectionFilter.params.id} no longer exists`)
                    passed = false
                }
            } else if (!collectionFilter.params.name) {
                collectionFilter.params.name = collectionFromStores.displayName
            }

            return {
                passed: passed,
                errors: errors,
            }
        }
        case 'local collection': {
            const localCollectionFilter = filter as TabFilterSettings<'local collection'>
            const localCollections = SettingsManager.getLocalCollections()

            if (localCollections[localCollectionFilter.params.id]) {
                localCollectionFilter.params.name = localCollections[localCollectionFilter.params.id].name
                return { passed: true, errors: [] }
            }

            //* try to find local collection by name
            const updatedId = Object.keys(localCollections).find(
                id => localCollections[id].name === localCollectionFilter.params.name
            )
            if (updatedId) {
                localCollectionFilter.params.id = updatedId
                return { passed: true, errors: [] }
            }

            return {
                passed: false,
                errors: [`Local Collection: ${localCollectionFilter.params.name} no longer exists`],
            }
        }
        case 'merge': {
            let passed = true
            const errors: string[] = []
            const mergeErrorEntries: FilterErrorEntry[] = []

            if ('includesHidden' in filter.params)
                //@ts-ignore delete property from old settings version
                delete (filter as TabFilterSettings<'merge'>).params.includesHidden

            const mergeFilter = filter as TabFilterSettings<'merge'>

            for (let i = 0; i < mergeFilter.params.filters.length; i++) {
                const subFilter = mergeFilter.params.filters[i]

                const validated = validateFilter(subFilter)

                if (!validated.passed) {
                    passed = false
                    errors.push(
                        `Filter ${i + 1} - ${validated.errors.length} ${
                            validated.errors.length === 1 ? 'error' : 'errors'
                        }`
                    )

                    const entry: FilterErrorEntry = {
                        filterIdx: i,
                        errors: validated.errors,
                    }

                    if (validated.mergeErrorEntries) entry.mergeErrorEntries = validated.mergeErrorEntries

                    mergeErrorEntries.push(entry)
                }
            }

            return {
                passed: passed,
                errors: errors,
                mergeErrorEntries: mergeErrorEntries,
            }
        }
        case 'sd card': {
            const cardFilter = filter as TabFilterSettings<'sd card'>

            let passed = true
            if (
                MicroSDeckInterop.isInstallOk() &&
                window.MicroSDeck!.Enabled &&
                typeof cardFilter.params.card === 'string'
            ) {
                const cardsAndGames = window.MicroSDeck!.CardsAndGames || []

                if (!cardsAndGames.find(([card]) => cardFilter.params.card === card.uid)) {
                    passed = false
                }
            }

            return {
                passed,
                errors: passed ? [] : ["Couldn't find the selected card in the list of known cards."],
            }
        }
        case 'achievements': {
            const achievementsFilter = filter as TabFilterSettings<'achievements'>

            if (achievementsFilter.params.completionPercentage) {
                achievementsFilter.params.threshold = achievementsFilter.params.completionPercentage
                achievementsFilter.params.thresholdType = 'percent'
                delete achievementsFilter.params.completionPercentage
            }

            return {
                passed: true,
                errors: [],
            }
        }
        default:
            return {
                passed: true,
                errors: [],
            }
    }
}

function compileDatePredicate(
    params: FilterParams<'release date' | 'purchase date' | 'last played'>
): (dateInMs: number | null) => boolean {
    const matchUnknown = !!params.isUnknown
    if (matchUnknown && !params.date && params.daysAgo === undefined) {
        return dateInMs => !dateInMs
    }

    const isAbove = params.condition === 'above'
    let thresholdMs: number

    if (params.date) {
        const { day, month, year } = params.date
        if (isAbove) {
            thresholdMs = new Date(year, (month ?? 1) - 1, day ?? 1).getTime()
        } else if (day !== undefined) {
            thresholdMs = new Date(year, month! - 1, day + 1).getTime()
        } else if (month !== undefined) {
            thresholdMs = new Date(year, month, 1).getTime()
        } else {
            thresholdMs = new Date(year + 1, 0, 1).getTime()
        }
    } else {
        const today = new Date()
        const daysAgo = params.daysAgo ?? 0
        thresholdMs = isAbove
            ? new Date(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - daysAgo).getTime()
            : new Date(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + 1 - daysAgo).getTime()
    }

    return isAbove
        ? dateInMs => (dateInMs ? dateInMs >= thresholdMs : matchUnknown)
        : dateInMs => (dateInMs ? dateInMs < thresholdMs : matchUnknown)
}

function compileRawFilter(
    filterSettings: TabFilterSettings<FilterType>,
    tagOverrides: TagOverrideDict
): CompiledFilterPredicate {
    switch (filterSettings.type) {
        case 'collection': {
            const params = filterSettings.params as FilterParams<'collection'>
            const collection = steamStores.collectionStore.GetCollection(params.id)
            if (!collection) return ALWAYS_FALSE
            if (typeof collection.apps?.has === 'function') {
                const appsMap = collection.apps
                return app => appsMap.has(app.appid)
            }
            const appSet = new Set(collection.allApps ?? [])
            return app => appSet.has(app)
        }
        case 'installed': {
            const wantInstalled = !!(filterSettings.params as FilterParams<'installed'>).installed
            return wantInstalled ? app => !!app.installed : app => !app.installed
        }
        case 'regex': {
            const params = filterSettings.params as FilterParams<'regex'>
            const pattern = params.regex ?? '/^$/'
            let regex: RegExp
            try {
                regex = new RegExp(pattern, params.caseInsensitive ? 'i' : '')
            } catch {
                return ALWAYS_FALSE
            }
            return app => regex.test(app.display_name ?? '')
        }
        case 'friends': {
            const params = filterSettings.params as FilterParams<'friends'>
            const friends = params.friends
            if (friends.length === 0) return params.mode === 'and' ? ALWAYS_TRUE : ALWAYS_FALSE
            const sets = friends.map(friendId => PluginController.getFriendOwnedGamesSet(friendId))
            if (params.mode === 'and') {
                if (sets.some(set => !set || set.size === 0)) return ALWAYS_FALSE
                return app => {
                    for (let i = 0; i < sets.length; i++) {
                        if (!sets[i]!.has(app.appid)) return false
                    }
                    return true
                }
            } else {
                const nonEmpty = sets.filter((set): set is ReadonlySet<number> => !!set && set.size > 0)
                if (nonEmpty.length === 0) return ALWAYS_FALSE
                return app => {
                    for (let i = 0; i < nonEmpty.length; i++) {
                        if (nonEmpty[i].has(app.appid)) return true
                    }
                    return false
                }
            }
        }
        case 'tags': {
            const params = filterSettings.params as FilterParams<'tags'>
            const tags = params.tags
            const isAnd = params.mode === 'and'
            if (tags.length === 0) return isAnd ? ALWAYS_TRUE : ALWAYS_FALSE
            return app => {
                const storeTags = app.store_tag
                const override = tagOverrides[app.appid]
                if (!override) {
                    if (!storeTags?.length) return false
                    if (isAnd) {
                        for (let i = 0; i < tags.length; i++) {
                            if (!storeTags.includes(tags[i])) return false
                        }
                        return true
                    }
                    for (let i = 0; i < tags.length; i++) {
                        if (storeTags.includes(tags[i])) return true
                    }
                    return false
                }
                if (isAnd) {
                    for (let i = 0; i < tags.length; i++) {
                        const tag = tags[i]
                        const tagSpecific = override[tag]
                        if (tagSpecific === false) return false
                        if (tagSpecific !== true && (!storeTags || !storeTags.includes(tag))) return false
                    }
                    return true
                }
                for (let i = 0; i < tags.length; i++) {
                    const tag = tags[i]
                    const tagSpecific = override[tag]
                    if (tagSpecific === true) return true
                    if (tagSpecific !== false && storeTags && storeTags.includes(tag)) return true
                }
                return false
            }
        }
        case 'whitelist': {
            const gameSet = new Set((filterSettings.params as FilterParams<'whitelist'>).games)
            if (gameSet.size === 0) return ALWAYS_FALSE
            return app => gameSet.has(app.appid)
        }
        case 'blacklist': {
            const gameSet = new Set((filterSettings.params as FilterParams<'blacklist'>).games)
            if (gameSet.size === 0) return ALWAYS_TRUE
            return app => !gameSet.has(app.appid)
        }
        case 'merge': {
            const params = filterSettings.params as FilterParams<'merge'>
            return Filter.compileGroup(params.filters, params.mode, tagOverrides)
        }
        case 'platform': {
            const platform = (filterSettings.params as FilterParams<'platform'>).platform
            if (platform === 'steam') {
                // make sure to exclude tools: 4 and videos: 2048
                return app => app.app_type !== 1073741824 && app.app_type !== 4 && app.app_type !== 2048
            }
            if (platform === 'nonSteam') {
                return app => app.app_type === 1073741824
            }
            return ALWAYS_FALSE
        }
        case 'deck compatibility': {
            const category = (filterSettings.params as FilterParams<'deck compatibility'>).category
            return app => app.steam_deck_compat_category === category
        }
        case 'steamos compatibility': {
            const category = (filterSettings.params as FilterParams<'steamos compatibility'>).category
            return app => getSteamOSCompatCategory(app) === category
        }
        case 'machine compatibility': {
            const category = (filterSettings.params as FilterParams<'machine compatibility'>).category
            return app => app.steam_machine_compat_category === category
        }
        case 'frame compatibility': {
            const category = (filterSettings.params as FilterParams<'frame compatibility'>).category
            return app => app.steam_frame_compat_category === category
        }
        case 'review score': {
            const params = filterSettings.params as FilterParams<'review score'>
            const threshold = params.scoreThreshold
            const isAbove = params.condition === 'above'
            if (params.type === 'metacritic') {
                return isAbove ? app => app.metacritic_score >= threshold : app => app.metacritic_score <= threshold
            }
            return isAbove ? app => app.review_percentage >= threshold : app => app.review_percentage <= threshold
        }
        case 'time played': {
            const params = filterSettings.params as FilterParams<'time played'>
            const minutesThreshold =
                params.units === 'minutes'
                    ? params.timeThreshold
                    : params.units === 'hours'
                      ? params.timeThreshold * 60
                      : params.timeThreshold * 1440
            return params.condition === 'above'
                ? app => app.minutes_playtime_forever >= minutesThreshold
                : app => app.minutes_playtime_forever <= minutesThreshold
        }
        case 'recent playtime': {
            const params = filterSettings.params as FilterParams<'recent playtime'>
            const minutesThreshold =
                params.units === 'minutes'
                    ? params.timeThreshold
                    : params.units === 'hours'
                      ? params.timeThreshold * 60
                      : params.timeThreshold * 1440
            return params.condition === 'above'
                ? app => (app.minutes_playtime_last_two_weeks ?? 0) >= minutesThreshold
                : app => (app.minutes_playtime_last_two_weeks ?? 0) <= minutesThreshold
        }
        case 'size on disk': {
            const params = filterSettings.params as FilterParams<'size on disk'>
            const byteThreshold = params.gbThreshold * BYTES_PER_GB
            return params.condition === 'above'
                ? app => Number(app.size_on_disk) >= byteThreshold
                : app => Number(app.size_on_disk) <= byteThreshold
        }
        case 'release date': {
            const datePred = compileDatePredicate(filterSettings.params as FilterParams<'release date'>)
            return app => {
                let releaseTimeMs: number | null = null
                if (app.rt_original_release_date) {
                    releaseTimeMs = app.rt_original_release_date * 1000
                } else if (app.rt_steam_release_date) {
                    releaseTimeMs = app.rt_steam_release_date * 1000
                }
                return datePred(releaseTimeMs)
            }
        }
        case 'purchase date': {
            const datePred = compileDatePredicate(filterSettings.params as FilterParams<'purchase date'>)
            return app => datePred(app.rt_purchased_time ? app.rt_purchased_time * 1000 : null)
        }
        case 'last played': {
            const datePred = compileDatePredicate(filterSettings.params as FilterParams<'last played'>)
            return app => datePred(app.rt_last_time_played ? app.rt_last_time_played * 1000 : null)
        }
        case 'family sharing': {
            const wantShared = (filterSettings.params as FilterParams<'family sharing'>).isFamilyShared
            const sharedAppIds = new Set<number>()
            const sharedCollections = steamStores.collectionStore.sharedLibrariesCollections ?? []
            for (let i = 0; i < sharedCollections.length; i++) {
                const col = sharedCollections[i]
                if (typeof col.apps?.forEach === 'function') {
                    col.apps.forEach((_val, appid) => sharedAppIds.add(appid))
                } else if (col.allApps) {
                    for (let j = 0; j < col.allApps.length; j++) {
                        sharedAppIds.add(col.allApps[j].appid)
                    }
                }
            }
            return wantShared ? app => sharedAppIds.has(app.appid) : app => !sharedAppIds.has(app.appid)
        }
        case 'demo': {
            const wantDemo = (filterSettings.params as FilterParams<'demo'>).isDemo
            return wantDemo ? app => app.app_type === 8 : app => app.app_type !== 8
        }
        case 'coming soon': {
            const wantComingSoon = (filterSettings.params as FilterParams<'coming soon'>).isComingSoon
            return wantComingSoon ? app => app.display_status === 13 : app => app.display_status !== 13
        }
        case 'streamable': {
            const wantStreamable = (filterSettings.params as FilterParams<'streamable'>).isStreamable
            return app => {
                const isStreamable = !!app.per_client_data?.some(
                    clientData =>
                        clientData.client_name !== 'This machine' &&
                        clientData.client_name !== '' &&
                        clientData.installed
                )
                return wantStreamable ? isStreamable : !isStreamable
            }
        }
        case 'steam features': {
            const params = filterSettings.params as FilterParams<'steam features'>
            const features = params.features
            const isAnd = params.mode === 'and'
            if (features.length === 0) return isAnd ? ALWAYS_TRUE : ALWAYS_FALSE
            return app => {
                const cats = app.store_category
                if (!cats?.length) return false
                if (isAnd) {
                    for (let i = 0; i < features.length; i++) {
                        if (!cats.includes(features[i])) return false
                    }
                    return true
                }
                for (let i = 0; i < features.length; i++) {
                    if (cats.includes(features[i])) return true
                }
                return false
            }
        }
        case 'achievements': {
            if (typeof appAchievementProgressCache === 'undefined') return ALWAYS_FALSE
            const params = filterSettings.params as FilterParams<'achievements'>
            const threshold = params.threshold
            const isAbove = params.condition === 'above'
            if (params.thresholdType === 'percent') {
                return isAbove
                    ? app => appAchievementProgressCache.GetAchievementProgress(app.appid) >= threshold
                    : app => appAchievementProgressCache.GetAchievementProgress(app.appid) <= threshold
            }
            const mapCache = appAchievementProgressCache.m_achievementProgress?.mapCache
            if (!mapCache) return ALWAYS_FALSE
            return isAbove
                ? app => {
                      const entry = mapCache.get(app.appid)
                      return entry ? entry.unlocked >= threshold : false
                  }
                : app => {
                      const entry = mapCache.get(app.appid)
                      return entry ? entry.unlocked <= threshold : false
                  }
        }
        case 'sd card': {
            const params = filterSettings.params as FilterParams<'sd card'>
            const appIds = new Set<number>()
            const addCardGames = (card: CardAndGames | undefined) => {
                if (!card?.[1]) return
                for (let i = 0; i < card[1].length; i++) {
                    appIds.add(+card[1][i].uid)
                }
            }
            switch (params.card) {
                case SdCardParamType.ANY: {
                    const cards = window.MicroSDeck?.CardsAndGames ?? []
                    for (let i = 0; i < cards.length; i++) {
                        addCardGames(cards[i])
                    }
                    break
                }
                case SdCardParamType.INSTALLED:
                case undefined:
                    addCardGames(window.MicroSDeck?.CurrentCardAndGames)
                    break
                default:
                    addCardGames(window.MicroSDeck?.CardsAndGames?.find(([card]) => card.uid == params.card))
            }
            if (appIds.size === 0) return ALWAYS_FALSE
            return app => appIds.has(app.appid)
        }
        case 'install folder': {
            if (typeof installFolderStore === 'undefined') return ALWAYS_FALSE
            const driveName = (filterSettings.params as FilterParams<'install folder'>).driveName
            const folder = installFolderStore.AllInstallFolders?.find(f => f.strDriveName === driveName)
            if (!folder || !folder.bIsMounted || !folder.vecApps?.length) return ALWAYS_FALSE
            const appIds = new Set<number>()
            for (let i = 0; i < folder.vecApps.length; i++) {
                appIds.add(folder.vecApps[i].nAppID)
            }
            return app => appIds.has(app.appid)
        }
        case 'local collection': {
            const id = (filterSettings.params as FilterParams<'local collection'>).id
            const apps = SettingsManager.getLocalCollections()[id]?.apps
            if (!apps?.length) return ALWAYS_FALSE
            const appIds = new Set(apps)
            return app => appIds.has(app.appid)
        }
        default:
            return ALWAYS_FALSE
    }
}

/**
 * Utility class for filtering games.
 */
export class Filter {
    /**
     * Removes filters that are of unknown types.
     * @param filters Array of tabs filters.
     * @returns Filtered array with unknown filter types stripped.
     */
    static removeUnknownTypes(filters?: TabFilterSettings<FilterType>[]) {
        if (!filters) return undefined
        return filters.flatMap(filter => {
            if (filter.type === 'merge') {
                const mergeFilter = {
                    ...filter,
                    params: {
                        ...(filter as TabFilterSettings<'merge'>).params,
                        filters: this.removeUnknownTypes((filter as TabFilterSettings<'merge'>).params.filters) ?? [],
                    },
                } as TabFilterSettings<'merge'>
                return mergeFilter
            }
            return KNOWN_FILTER_TYPES.has(filter.type) ? filter : []
        })
    }

    /**
     * Compiles a single filter into a fast O(1)/zero-allocation per-app predicate.
     */
    static compile(
        filterSettings: TabFilterSettings<FilterType>,
        tagOverrides: TagOverrideDict
    ): CompiledFilterPredicate {
        const predicate = compileRawFilter(filterSettings, tagOverrides)
        return filterSettings.inverted ? app => !predicate(app) : predicate
    }

    /**
     * Compiles a group of filters combined with `and` or `or` into a single predicate.
     */
    static compileGroup(
        filters: TabFilterSettings<FilterType>[],
        mode: LogicalMode,
        tagOverrides: TagOverrideDict
    ): CompiledFilterPredicate {
        if (filters.length === 0) return mode === 'and' ? ALWAYS_TRUE : ALWAYS_FALSE
        if (filters.length === 1) return this.compile(filters[0], tagOverrides)

        const predicates = filters.map(f => this.compile(f, tagOverrides))
        if (mode === 'and') {
            return app => {
                for (let i = 0; i < predicates.length; i++) {
                    if (!predicates[i](app)) return false
                }
                return true
            }
        }
        return app => {
            for (let i = 0; i < predicates.length; i++) {
                if (predicates[i](app)) return true
            }
            return false
        }
    }

    /**
     * Checks if a game passes a given filter.
     * @param filterSettings The filter to run.
     * @param appOverview The app to check.
     * @param tagOverrides The tag overrides.
     * @returns True if the app meets the filter criteria.
     */
    static run(
        filterSettings: TabFilterSettings<FilterType>,
        appOverview: SteamAppOverview,
        tagOverrides: TagOverrideDict
    ): boolean {
        return this.compile(filterSettings, tagOverrides)(appOverview)
    }
}
