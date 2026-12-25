import { steamStores } from '../../steamStores'
import { EditableTabSettings } from '../../components/modals/EditTabModal'
import { Filter } from '../../components/filters/Filters'
import { CustomTabContainer } from '../CustomTabContainer'
import { TabLockController } from '../../lib/controllers/TabLockController'
import { generateId, getDefaultTabsSettings, getNonBigIntUserId, isCustomTabContainer } from '@utils'
import { PresetName, PresetOptions, getPreset } from '../../presets/presets'
import { TabProfileManager } from '../TabProfileManager'
import { AUTO_BACKUP_NAME } from '../../constants'
import { reaction, TabErrorController, MicroSDeckInterop, LogController, PythonInterop } from '@lib'
import {
    TabFilterSettings,
    FilterType,
    TabContainer,
    FriendEntry,
    TagResponse,
    StoreTagLocalizationMap,
    FriendStoreEntry,
    LogicalMode,
    TabSettingsDictionary,
    TabSettings,
    LocalCollectionDict,
    SteamCollection,
} from '@types'
import { SettingsManager } from '@state'

/**
 * Converts a list of filters into a 1D array.
 * @param filters The filters array to flatten.
 * @returns A 1D array of tab filters.
 */
function flattenFilters(filters: TabFilterSettings<FilterType>[]): TabFilterSettings<FilterType>[] {
    const res: TabFilterSettings<FilterType>[] = []

    for (const filter of filters) {
        if (filter.type === 'merge') {
            const mergeFilters = flattenFilters((filter as TabFilterSettings<'merge'>).params.filters)
            res.push(...mergeFilters)
        } else {
            res.push(filter)
        }
    }

    return res
}

/**
 * Class that handles TabMaster's core state.
 */
export class TabMasterManager {
    public readonly locks = new TabLockController(() => this.update())
    public revision = 0
    private tabsMap: Map<string, TabContainer>
    private visibleTabsList: TabContainer[] = []
    private hiddenTabsList: TabContainer[] = []

    private hasLoaded: boolean
    private loadGeneration = 0

    private currentUsersFriends: FriendEntry[] = []
    private friendsGameMap: Map<number, number[]> = new Map()
    private friendsGameSetMap: Map<number, Set<number>> = new Map()
    private allStoreTags: TagResponse[] = []
    private userHasVisibleFavorites: boolean = false
    private userHasVisibleSoundtracks: boolean = false

    private userCollectionIds: Set<string> = new Set()

    public eventBus = new EventTarget()

    public microSDeckInstalled: boolean = false

    private disposers: (() => void)[] = []
    private collectionDisposers: { [collectionId: string]: () => void } = {}
    private playtimeTimer: ReturnType<typeof setTimeout> | null = null
    private rebuildTimer: ReturnType<typeof setTimeout> | null = null

    public tabProfileManager: TabProfileManager | undefined
    public invalidSettingsLoaded: {
        isTrue: boolean
        confirmReset: () => Promise<void>
        waitForResetConfirmation: Promise<any>
    }

    /**
     * Creates a new TabMasterManager.
     */
    constructor() {
        this.hasLoaded = false
        this.tabsMap = new Map<string, TabContainer>()

        this.invalidSettingsLoaded = {
            isTrue: false,
            waitForResetConfirmation: null as unknown as Promise<any>,
            confirmReset: async () => {},
        }
        this.invalidSettingsLoaded.waitForResetConfirmation = new Promise(
            resolve =>
                (this.invalidSettingsLoaded.confirmReset = async () => {
                    this.invalidSettingsLoaded.isTrue = false
                    resolve(0)
                })
        )
    }

    private handleMicroSDeckChange() {
        if (!this.hasLoaded) return

        const microSDeckTabs: string[] = []
        for (const tab of this.tabsMap.values()) {
            if ((tab as CustomTabContainer).dependsOnMicroSDeck) microSDeckTabs.push(tab.id)
        }

        if (microSDeckTabs.length > 0) {
            TabErrorController.validateTabs(microSDeckTabs, this, true)
        }
    }

    private initReactions(): void {
        // * subscribe to changes to all games
        this.addDisposer(
            reaction(
                () => steamStores.collectionStore.GetCollection('type-games')?.allApps,
                this.rebuildCustomTabsOnCollectionChange.bind(this),
                { delay: 600 }
            )
        )

        // * subscribe to when visible favorites change
        this.addDisposer(
            reaction(
                () => steamStores.collectionStore.GetCollection('favorite')?.allApps?.length ?? 0,
                this.handleNumOfVisibleFavoritesChanged.bind(this)
            )
        )

        // * subscribe to when visible soundtracks change
        this.addDisposer(
            reaction(
                () => steamStores.collectionStore.GetCollection('type-music')?.visibleApps?.length ?? 0,
                this.handleNumOfVisibleSoundtracksChanged.bind(this)
            )
        )

        // * subscribe to when installed games change
        this.addDisposer(
            reaction(
                () => steamStores.collectionStore.GetCollection('local-install')?.allApps?.length ?? 0,
                this.rebuildCustomTabsOnCollectionChange.bind(this)
            )
        )

        // * subscribe to game hide or show
        this.addDisposer(
            reaction(
                () => steamStores.collectionStore.GetCollection('hidden')?.allApps?.length ?? 0,
                this.rebuildCustomTabsOnCollectionChange.bind(this),
                { delay: 50 }
            )
        )

        // * subscribe to non-steam games if they exist
        if (steamStores.collectionStore.GetCollection('desk-desktop-apps')) {
            this.addDisposer(
                reaction(
                    () => steamStores.collectionStore.GetCollection('desk-desktop-apps')?.allApps?.length ?? 0,
                    this.rebuildCustomTabsOnCollectionChange.bind(this)
                )
            )
        }

        // * subscribe for when collections are deleted
        this.addDisposer(
            reaction(
                () => steamStores.collectionStore.userCollections.length,
                this.handleUserCollectionRemove.bind(this)
            )
        )

        this.handleUserCollectionRemove(steamStores.collectionStore.userCollections.length)

        // * subscribe to user's friendlist updates
        this.addDisposer(
            reaction(() => steamStores.friendStore.allFriends, this.handleFriendsReaction.bind(this), { delay: 50 })
        )

        // * subscribe to store tag list changes
        this.addDisposer(
            reaction(() => steamStores.appStore.m_mapStoreTagLocalization, this.storeTagReaction.bind(this), {
                delay: 50,
            })
        )

        // * subscribe to tag override changes
        SettingsManager.setTagOverrideReaction(this.tagOverridesReaction.bind(this))

        // * subscribe to local collection changes
        SettingsManager.setLocalCollectionReaction(this.localCollectionsReaction.bind(this))

        // * subscribe to achievement cache changes
        if (typeof appAchievementProgressCache !== 'undefined') {
            this.addDisposer(
                reaction(
                    () => appAchievementProgressCache.m_achievementProgress?.mapCache?.size ?? 0,
                    this.handleAchievementsReaction.bind(this)
                )
            )
        }

        // * subscribe to app lifetime notifications for stealth/auto-lock and playtime updates
        const appLifetimeSub = SteamClient.GameSessions?.RegisterForAppLifetimeNotifications?.(e => {
            if (e.bRunning) {
                this.locks.onGameLaunched()
                return
            }
            this.locks.onGameExited()
            let hasTimePlayedFilter = false
            for (const tabContainer of this.tabsMap.values()) {
                if (
                    tabContainer.filters &&
                    (tabContainer as CustomTabContainer).containsFilterType('time played', 'recent playtime')
                ) {
                    hasTimePlayedFilter = true
                    break
                }
            }
            if (!hasTimePlayedFilter) return

            if (this.playtimeTimer !== null) clearTimeout(this.playtimeTimer)
            // add slight delay because sometimes app playtime runs 1 min behind
            this.playtimeTimer = setTimeout(() => {
                this.playtimeTimer = null
                if (!this.hasLoaded) return
                this.rebuildCustomTabs()
                this.update()
            }, 3500)
        })
        if (appLifetimeSub?.unregister) {
            this.addDisposer(() => appLifetimeSub.unregister())
        }

        this.handleFriendsReaction(steamStores.friendStore.allFriends)
        this.storeTagReaction(steamStores.appStore.m_mapStoreTagLocalization)
        MicroSDeckInterop.initEventHandlers({ change: this.handleMicroSDeckChange.bind(this) })

        // Register for install folder changes
        const installFolderSub = SteamClient.InstallFolder?.RegisterForInstallFolderChanges?.(() => {
            this.handleInstallFolderChanges()
        })
        if (installFolderSub?.unregister) {
            this.addDisposer(() => installFolderSub.unregister())
        }
    }

    /**
     * Handles the favorites reaction.
     * @param numOfVisibleFavorites The number of visible favorites.
     */
    private handleNumOfVisibleFavoritesChanged(numOfVisibleFavorites: number) {
        if (!this.hasLoaded) return

        const userHadVisibleFavorites = this.userHasVisibleFavorites

        if (!userHadVisibleFavorites && numOfVisibleFavorites !== 0) {
            this.userHasVisibleFavorites = true
            const favoriteTabContainer = {
                ...getDefaultTabsSettings().Favorites,
                position: this.visibleTabsList.length,
            }
            this.visibleTabsList.push(this.addDefaultTabContainer(favoriteTabContainer))
            this.updateAndSave()
        }

        if (userHadVisibleFavorites && numOfVisibleFavorites === 0) {
            this.userHasVisibleFavorites = false
            this.deleteTab('Favorites')
        }
    }

    /**
     * Handles the soundtrack reaction.
     * @param numOfVisibleSoundtracks The number of visible soundtracks.
     */
    private handleNumOfVisibleSoundtracksChanged(numOfVisibleSoundtracks: number) {
        if (!this.hasLoaded) return

        const userHadVisibleSoundtracks = this.userHasVisibleSoundtracks

        if (!userHadVisibleSoundtracks && numOfVisibleSoundtracks !== 0) {
            this.userHasVisibleSoundtracks = true
            const soundtrackTabContainer = {
                ...getDefaultTabsSettings().Soundtracks,
                position: this.visibleTabsList.length,
            }
            this.visibleTabsList.push(this.addDefaultTabContainer(soundtrackTabContainer))
            this.updateAndSave()
        }

        if (userHadVisibleSoundtracks && numOfVisibleSoundtracks === 0) {
            this.userHasVisibleSoundtracks = false
            this.deleteTab('Soundtracks')
        }
    }

    /**
     * Coalesces back-to-back collection reactions into a single custom tab rebuild pass.
     */
    private rebuildCustomTabsOnCollectionChange() {
        if (!this.hasLoaded) return
        if (this.rebuildTimer !== null) return
        this.rebuildTimer = setTimeout(() => {
            this.rebuildTimer = null
            if (!this.hasLoaded) return
            this.rebuildCustomTabs()
        }, 50)
    }

    /**
     * Rebuilds all visible custom tabs.
     */
    private rebuildCustomTabs() {
        if (!this.hasLoaded) return

        this.visibleTabsList.forEach(tabContainer => {
            if (tabContainer.filters && tabContainer.filters.length !== 0) {
                ;(tabContainer as CustomTabContainer).buildCollection()
            }
        })
    }

    /**
     * Handles when the user deletes one of their collections.
     * @param newLength The new length of the userCollections.
     */
    private handleUserCollectionRemove(newLength: number) {
        const userCollections = steamStores.collectionStore.userCollections

        if (newLength < this.userCollectionIds.size && this.hasLoaded) {
            let validateTabs = false
            const currentIds = new Set(userCollections.map(collection => collection.id))

            for (const id of Array.from(this.userCollectionIds)) {
                if (!currentIds.has(id)) {
                    this.userCollectionIds.delete(id)
                    if (this.collectionDisposers[id]) {
                        validateTabs = true
                        this.collectionDisposers[id]()
                        delete this.collectionDisposers[id]
                    }
                }
            }

            if (validateTabs) TabErrorController.validateTabs(Array.from(this.tabsMap.keys()), this)
        } else {
            for (const userCollection of userCollections) {
                this.userCollectionIds.add(userCollection.id)
            }
        }
    }

    /**
     * Handles updating state when the store tag localization map changes.
     * @param storeTagLocalizationMap The store tag localization map.
     */
    private storeTagReaction(storeTagLocalizationMap: StoreTagLocalizationMap) {
        if (storeTagLocalizationMap) {
            const tagEntriesArray = Object.entries(storeTagLocalizationMap)

            this.allStoreTags = tagEntriesArray.map(([tag, string]) => ({
                tag: parseInt(tag),
                string,
            }))

            void PythonInterop.setTags(this.allStoreTags)
        } else {
            LogController.error('Failed to get store tags. Both _data and data_ were undefined')
        }
    }

    /**
     * Handles updating tabs when the user's tagOverrides change.
     */
    private tagOverridesReaction() {
        this.visibleTabsList.forEach(tabContainer => {
            if (tabContainer.filters && tabContainer.filters.length !== 0) {
                const tab = tabContainer as CustomTabContainer
                if (tab.containsFilterType('tags')) {
                    tab.buildCollection()
                }
            }
        })
    }

    /**
     * Handles updating tabs when the user's local collections change.
     * @param localCollections The user's local collections.
     */
    private localCollectionsReaction(localCollections: LocalCollectionDict) {
        let renamedAny = false

        this.tabsMap.forEach(tabContainer => {
            if (!tabContainer.filters) return

            const localCollectionFilters = flattenFilters(tabContainer.filters).filter(
                filter => filter.type === 'local collection'
            ) as TabFilterSettings<'local collection'>[]

            localCollectionFilters.forEach(filter => {
                const localCollection = localCollections[filter.params.id]
                if (localCollection && localCollection.name !== filter.params.name) {
                    filter.params.name = localCollection.name
                    renamedAny = true
                }
            })

            if (localCollectionFilters.length > 0 && tabContainer.position > -1) {
                ;(tabContainer as CustomTabContainer).buildCollection()
            }
        })

        if (renamedAny) {
            this.updateAndSave()
        } else {
            this.update()
        }
    }

    private setFriendOwnedGames(friendId: number, ownedGames: number[]) {
        this.friendsGameMap.set(friendId, ownedGames)
        this.friendsGameSetMap.set(friendId, new Set(ownedGames))
    }

    /**
     * Handles updating state when the user's friends list changes.
     * @param friends An array of the user's friends.
     */
    private handleFriendsReaction(friends: FriendStoreEntry[]) {
        const generation = this.loadGeneration
        this.currentUsersFriends = (friends ?? []).map((entry: FriendStoreEntry) => {
            const userid = getNonBigIntUserId(
                entry.m_persona.m_steamid.m_ulSteamID.low,
                entry.m_persona.m_steamid.m_ulSteamID.high
            )
            return {
                steamid: userid,
                name:
                    entry.m_strNickname && entry.m_strNickname !== ''
                        ? entry.m_strNickname
                        : entry.m_persona.m_strPlayerName,
            }
        })

        void PythonInterop.setFriends(this.currentUsersFriends)

        const currentFriendIds = new Set(this.currentUsersFriends.map(friend => friend.steamid))

        Promise.allSettled(
            this.currentUsersFriends.map((friend: FriendEntry) =>
                steamStores.friendStore.FetchOwnedGames(friend.steamid).then(res => {
                    if (generation !== this.loadGeneration) return
                    this.setFriendOwnedGames(friend.steamid, res ? Array.from(res.setApps) : [])
                })
            )
        ).then(() => {
            if (generation !== this.loadGeneration) return

            // Prune games for removed friends
            for (const friendId of Array.from(this.friendsGameMap.keys())) {
                if (!currentFriendIds.has(friendId)) {
                    this.friendsGameMap.delete(friendId)
                    this.friendsGameSetMap.delete(friendId)
                }
            }

            void PythonInterop.setFriendGames(this.friendsGameMap)

            if (!this.hasLoaded) return

            let modifiedAnyFilter = false

            this.tabsMap.forEach(tabContainer => {
                if (!tabContainer.filters || tabContainer.filters.length === 0) return
                const friendsFilters = flattenFilters(tabContainer.filters).filter(
                    filter => filter.type === 'friends'
                ) as TabFilterSettings<'friends'>[]
                if (friendsFilters.length === 0) return

                let modifiedThisTab = false
                for (const friendFilter of friendsFilters) {
                    const before = friendFilter.params.friends.length
                    friendFilter.params.friends = friendFilter.params.friends.filter(id => currentFriendIds.has(id))
                    if (friendFilter.params.friends.length !== before) {
                        modifiedThisTab = true
                        modifiedAnyFilter = true
                    }
                }

                if (tabContainer.position > -1) {
                    ;(tabContainer as CustomTabContainer).buildCollection()
                }
                if (modifiedThisTab) {
                    modifiedAnyFilter = true
                }
            })

            if (modifiedAnyFilter) {
                this.updateAndSave()
            }
        })
    }

    /**
     * Handles rebuilding tabs when install folders change.
     */
    private handleInstallFolderChanges() {
        this.visibleTabsList.forEach(tabContainer => {
            if (tabContainer.filters) {
                const tab = tabContainer as CustomTabContainer
                if (tab.containsFilterType('install folder')) {
                    tab.buildCollection()
                }
            }
        })
    }

    /**
     * Handles updating state when the achievement cache changes.
     * @param _size The size of the achievements map.
     */
    private handleAchievementsReaction(_size: number) {
        this.visibleTabsList.forEach(tabContainer => {
            if (tabContainer.filters) {
                const tab = tabContainer as CustomTabContainer
                if (tab.containsFilterType('achievements')) {
                    tab.buildCollection()
                }
            }
        })
    }

    /**
     * Checks for tabs with filters that are based on time ago and rebuilds their collections.
     */
    buildTimeBasedFilterTabs() {
        this.visibleTabsList.forEach(tabContainer => {
            if (tabContainer.filters) {
                const tab = tabContainer as CustomTabContainer
                if (tab.containsFilterType('last played', 'release date', 'purchase date')) {
                    const flat = flattenFilters(tab.filters)
                    if (flat.some(filter => (filter.params as any)?.daysAgo !== undefined)) {
                        tab.buildCollection()
                    }
                }
            }
        })
    }

    /**
     * Push a callback function to be called on cleanup
     */
    addDisposer(disposer: () => void) {
        this.disposers.push(disposer)
    }

    /**
     * Handles cleaning up all reactions and pending timers.
     */
    disposeReactions(): void {
        this.loadGeneration++
        if (this.playtimeTimer !== null) {
            clearTimeout(this.playtimeTimer)
            this.playtimeTimer = null
        }
        if (this.rebuildTimer !== null) {
            clearTimeout(this.rebuildTimer)
            this.rebuildTimer = null
        }
        this.disposers.forEach(disposer => {
            try {
                disposer()
            } catch (e) {
                LogController.warn('Error disposing TabMaster reaction:', e)
            }
        })
        for (const disposer of Object.values(this.collectionDisposers)) {
            try {
                disposer()
            } catch (e) {
                LogController.warn('Error disposing collection reaction:', e)
            }
        }
        this.disposers = []
        this.collectionDisposers = {}
        SettingsManager.setTagOverrideReaction(() => {})
        SettingsManager.setLocalCollectionReaction(() => {})
    }

    /**
     * Updates the settings for a custom tab.
     * @param customTabId The id of the custom tab.
     * @param updatedTabSettings The new settings for the tab.
     */
    updateCustomTab(customTabId: string, updatedTabSettings: EditableTabSettings) {
        const tabContainer = this.tabsMap.get(customTabId) as CustomTabContainer | undefined
        if (!tabContainer) return
        tabContainer.update(updatedTabSettings)

        const filters = updatedTabSettings.filters
        if (filters) this.addCollectionReactionsForFilters(flattenFilters(filters))

        this.updateAndSave()
    }

    /**
     * Updates the settings of one of Steam's default tabs.
     * @param tabId The id of the default tab.
     * @param flattenGroups Whether to show the sorted apps in one grid instead of one per group.
     */
    updateDefaultTab(tabId: string, flattenGroups: boolean) {
        const tabContainer = this.tabsMap.get(tabId)
        if (!tabContainer) return
        tabContainer.flattenGroups = flattenGroups
        this.updateAndSave()
    }

    /**
     * Reorders the tabs.
     * @param orderedTabIds The updated order of tabs.
     */
    reorderTabs(orderedTabIds: string[]) {
        let pos = 0
        for (let i = 0; i < orderedTabIds.length; i++) {
            const tab = this.tabsMap.get(orderedTabIds[i])
            if (tab) {
                tab.position = pos++
            }
        }

        this.rebuildTabLists()
        this.updateAndSave()
    }

    /**
     * Hides a tab from the library.
     * @param tabId The id of the tab to hide.
     */
    hideTab(tabId: string) {
        const tabContainer = this.tabsMap.get(tabId)
        if (!tabContainer || tabContainer.position < 0) return

        const removedIndex = this.visibleTabsList.indexOf(tabContainer)
        if (removedIndex !== -1) {
            this.visibleTabsList.splice(removedIndex, 1)
            for (let i = removedIndex; i < this.visibleTabsList.length; i++) {
                this.visibleTabsList[i].position = i
            }
        }

        tabContainer.position = -1
        if (!this.hiddenTabsList.includes(tabContainer)) {
            this.hiddenTabsList.push(tabContainer)
        }

        this.updateAndSave()
    }

    /**
     * Unhides a hidden tab in the library.
     * @param tabId The id of the tab to show.
     */
    showTab(tabId: string) {
        const tabContainer = this.tabsMap.get(tabId)
        if (!tabContainer || tabContainer.position > -1) return
        const hiddenIndex = this.hiddenTabsList.indexOf(tabContainer)

        tabContainer.position = this.visibleTabsList.length
        if (hiddenIndex > -1) {
            this.hiddenTabsList.splice(hiddenIndex, 1)
        }
        this.visibleTabsList.push(tabContainer)

        if (tabContainer.filters && (tabContainer as CustomTabContainer).collection.allApps === undefined) {
            ;(tabContainer as CustomTabContainer).buildCollection()
        }

        this.updateAndSave()
    }

    /**
     * Deletes a tab.
     * @param tabId The id of the tab to delete.
     */
    deleteTab(tabId: string) {
        const tabContainer = this.tabsMap.get(tabId)
        if (!tabContainer) return

        if (isCustomTabContainer(tabContainer)) {
            tabContainer.cleanupTab()
        }

        if (tabContainer.position > -1) {
            const index = this.visibleTabsList.indexOf(tabContainer)
            if (index > -1) {
                this.visibleTabsList.splice(index, 1)
                for (let i = index; i < this.visibleTabsList.length; i++) {
                    this.visibleTabsList[i].position = i
                }
            }
        } else {
            const index = this.hiddenTabsList.indexOf(tabContainer)
            if (index > -1) {
                this.hiddenTabsList.splice(index, 1)
            }
        }

        this.tabsMap.delete(tabId)
        this.tabProfileManager?.onDeleteTab(tabId)
        if (!this.tabProfileManager)
            LogController.error(
                'Attempted to delete a tab before TabProfileManager has been initialized.',
                'This should not be possible.'
            )
        this.updateAndSave()
    }

    /**
     * Creates a new custom tab.
     */
    createCustomTab(
        title: string,
        position: number,
        filterSettingsList: TabFilterSettings<FilterType>[],
        filtersMode: LogicalMode,
        categoriesToInclude: number,
        autoHide: boolean,
        visibleToOthers: boolean,
        displayAsCollection: boolean,
        sortByOverride: number,
        flattenGroups: boolean
    ) {
        const id = generateId()
        this.addCollectionReactionsForFilters(flattenFilters(filterSettingsList))
        this.visibleTabsList.push(
            this.addCustomTabContainer(
                id,
                title,
                position,
                filterSettingsList,
                filtersMode,
                categoriesToInclude,
                autoHide,
                visibleToOthers,
                displayAsCollection,
                sortByOverride,
                flattenGroups
            )
        )
        this.updateAndSave()
    }

    createPresetTab<Name extends PresetName>(presetName: Name, tabTitle: string, ...options: PresetOptions<Name>) {
        const { filters, filtersMode, categoriesToInclude } = getPreset(presetName, ...options)
        this.createCustomTab(
            tabTitle,
            this.visibleTabsList.length,
            filters,
            filtersMode,
            categoriesToInclude,
            false,
            false,
            false,
            -1,
            false
        )
    }

    /**
     * Adds a reaction to collection lengths if they are not already registered.
     * @param filters The array of filters to check.
     */
    private addCollectionReactionsForFilters(filters: TabFilterSettings<FilterType>[]): void {
        for (const filter of filters) {
            if (filter.type !== 'collection') continue
            const collectionId: string = (filter as TabFilterSettings<'collection'>).params.id

            if (!this.collectionDisposers[collectionId]) {
                //* subscribe to user collection updates
                this.collectionDisposers[collectionId] = reaction(
                    () => steamStores.collectionStore.GetCollection(collectionId)?.allApps?.length ?? 0,
                    () => {
                        this.rebuildCustomTabsOnCollectionChange()
                    }
                )
            }
        }
    }

    /**
     * Loads data that doesn't need to be waited for when starting the plugin
     */
    loadUserDataAsync(generation: number) {
        PythonInterop.getTags().then((res: TagResponse[] | Error) => {
            if (generation !== this.loadGeneration) return
            if (res instanceof Error) {
                LogController.raiseError(`Error loading tags \n ${res.message}`)
            } else if (this.allStoreTags.length === 0) {
                this.allStoreTags = res
            }
        })
        PythonInterop.getFriends().then(res => {
            if (generation !== this.loadGeneration) return
            if (res instanceof Error) {
                LogController.raiseError(`Error loading friends \n ${res.message}`)
            } else if (this.currentUsersFriends.length === 0) {
                this.currentUsersFriends = res
            }
        })
        PythonInterop.getFriendsGames().then(res => {
            if (generation !== this.loadGeneration) return
            if (res instanceof Error) {
                LogController.raiseError(`Error loading friends games \n ${res.message}`)
            } else if (this.friendsGameMap.size === 0) {
                this.friendsGameMap = res
                this.friendsGameSetMap.clear()
                res.forEach((ownedGames, friendId) => {
                    this.friendsGameSetMap.set(friendId, new Set(ownedGames))
                })
                if (this.hasLoaded) {
                    this.visibleTabsList.forEach(tabContainer => {
                        if (
                            tabContainer.filters &&
                            (tabContainer as CustomTabContainer).containsFilterType('friends')
                        ) {
                            ;(tabContainer as CustomTabContainer).buildCollection()
                        }
                    })
                }
            }
        })
    }

    /**
     * Loads the user's tabs from the backend.
     */
    loadTabs = async () => {
        this.disposeReactions()
        const generation = this.loadGeneration
        this.hasLoaded = false
        this.tabsMap.clear()
        this.visibleTabsList = []
        this.hiddenTabsList = []
        this.currentUsersFriends = []
        this.friendsGameMap.clear()
        this.friendsGameSetMap.clear()
        this.userCollectionIds.clear()
        this.initReactions()

        this.loadUserDataAsync(generation)
        const [initialSettings, profiles] = await Promise.all([
            PythonInterop.getTabs(),
            PythonInterop.getTabProfiles(),
        ])
        if (generation !== this.loadGeneration) return

        let settings = initialSettings
        try {
            if (settings instanceof Error) {
                throw new Error(`Error loading tab settings \n ${settings.message}`)
            }
            if (profiles instanceof Error) {
                throw new Error(`Error loading tab profiles \n ${profiles.message}`)
            }

            if (!settings) {
                void PythonInterop.error(`Tabs were corrupted.`)
                PythonInterop.toast(
                    "TabMaster Settings Couldn't Load",
                    'Tab settings did not follow the expected format and could not load'
                )
                this.invalidSettingsLoaded.isTrue = true
                await this.invalidSettingsLoaded.waitForResetConfirmation
                if (generation !== this.loadGeneration) return
                const res = await PythonInterop.backupDefaultDir(AUTO_BACKUP_NAME)
                if (res !== true) return LogController.raiseError("Couldn't backup settings")
                settings = {}
            }

            this.tabProfileManager = new TabProfileManager(profiles)
            TabErrorController.validateSettingsOnLoad(
                Object.keys(settings).length > 0 ? settings : getDefaultTabsSettings(),
                this,
                this.finishLoadingTabs.bind(this)
            )
        } catch (e) {
            if (e instanceof Error) {
                LogController.raiseError(`Encountered an error while loading \n ${e.message}`)
            }
        }
    }

    /**
     * Finishes the tab loading process.
     * @param tabsSettings The tabsSettings to finish loading.
     */
    private finishLoadingTabs(tabsSettings: TabSettingsDictionary): void {
        const visibleTabContainers: TabContainer[] = []
        const hiddenTabContainers: TabContainer[] = []
        const existingPositions: TabContainer[] = []
        const favoritesCollection = steamStores.collectionStore.GetCollection('favorite')
        const soundtracksCollection = steamStores.collectionStore.GetCollection('type-music')
        this.userHasVisibleFavorites = !!(favoritesCollection && favoritesCollection.visibleApps.length > 0)
        this.userHasVisibleSoundtracks = !!(soundtracksCollection && soundtracksCollection.visibleApps.length > 0)
        let favoritesOriginalIndex: number | null = null
        let soundtracksOriginalIndex: number | null = null

        if (tabsSettings.Favorites && !this.userHasVisibleFavorites) {
            favoritesOriginalIndex = tabsSettings.Favorites.position
            delete tabsSettings['Favorites']
        }
        if (tabsSettings.Soundtracks && !this.userHasVisibleSoundtracks) {
            soundtracksOriginalIndex = tabsSettings.Soundtracks.position
            delete tabsSettings['Soundtracks']
        }

        for (const keyId in tabsSettings) {
            const {
                id,
                title,
                filters: _filters,
                position,
                filtersMode,
                categoriesToInclude,
                autoHide,
                visibleToOthers,
                sortByOverride,
                displayAsCollection = false,
                flattenGroups = false,
            } = tabsSettings[keyId]
            const filters = Filter.removeUnknownTypes(_filters)
            const tabContainer = filters
                ? this.addCustomTabContainer(
                      id,
                      title,
                      position,
                      filters,
                      filtersMode!,
                      categoriesToInclude!,
                      autoHide!,
                      visibleToOthers!,
                      displayAsCollection,
                      sortByOverride,
                      flattenGroups
                  )
                : this.addDefaultTabContainer(tabsSettings[keyId])

            if (
                favoritesOriginalIndex !== null &&
                favoritesOriginalIndex > -1 &&
                tabContainer.position > favoritesOriginalIndex
            ) {
                tabContainer.position--
            }
            if (
                soundtracksOriginalIndex !== null &&
                soundtracksOriginalIndex > -1 &&
                tabContainer.position > soundtracksOriginalIndex
            ) {
                tabContainer.position--
            }
            tabContainer.position > -1
                ? visibleTabContainers[tabContainer.position]
                    ? existingPositions.push(tabContainer)
                    : (visibleTabContainers[tabContainer.position] = tabContainer)
                : hiddenTabContainers.push(tabContainer)

            if (filters) {
                const flatFilters = flattenFilters(filters)
                this.addCollectionReactionsForFilters(flatFilters)
            }
        }

        existingPositions.forEach(tabContainer => visibleTabContainers.splice(tabContainer.position, 0, tabContainer))
        this.visibleTabsList = visibleTabContainers.filter(Boolean)
        this.visibleTabsList.forEach((tabContainer, i) => (tabContainer.position = i))
        this.hiddenTabsList = hiddenTabContainers
        this.hasLoaded = true

        this.updateAndSave()
    }

    /**
     * Gets the user's tabs
     * @returns The visibleTabs, hiddenTabs and tabsMap.
     */
    getTabs() {
        return {
            visibleTabsList: this.visibleTabsList,
            hiddenTabsList: this.hiddenTabsList,
            tabsMap: this.tabsMap,
        }
    }

    /**
     * Gets the userFriends and store tags.
     * @returns The tags and userFriends currently in state.
     */
    getFriendsAndTags() {
        return {
            currentUsersFriends: this.currentUsersFriends,
            allStoreTags: this.allStoreTags,
        }
    }

    get hasSettingsLoaded() {
        return this.hasLoaded
    }

    /**
     * Collects app IDs belonging to currently locked protected tabs when `hideProtectedGames` is enabled.
     */
    getLockedHiddenAppIds(
        getDefaultTabCollection?: (tabId: string) => SteamCollection | undefined
    ): ReadonlySet<number> | null {
        if (!this.locks.ready || !this.locks.settings.hideProtectedGames) return null
        const hiddenIds = new Set<number>()
        const defaultTabCollectionIds: Record<string, string> = {
            Favorites: 'favorite',
            Installed: 'local-install',
            DesktopApps: 'desk-desktop-apps',
            Soundtracks: 'type-music',
            AllGames: 'type-games',
            GreatOnDeck: 'deck-verified',
            ReadyToPlay: 'ready-to-play',
        }

        for (const tabId of this.locks.status.protected) {
            if (!this.locks.isLocked(tabId)) continue
            const tab = this.tabsMap.get(tabId)
            if (!tab) continue
            if (tab.filters) {
                const customTab = tab as CustomTabContainer
                if (customTab.collection.allApps === undefined) {
                    customTab.buildCollection()
                }
                const apps = customTab.collection.allApps ?? []
                for (let i = 0; i < apps.length; i++) {
                    hiddenIds.add(apps[i].appid)
                }
            } else {
                const colId = defaultTabCollectionIds[tab.id]
                const col =
                    (colId ? steamStores.collectionStore.GetCollection(colId) : undefined) ??
                    getDefaultTabCollection?.(tab.id)
                const apps = col?.allApps ?? []
                for (let i = 0; i < apps.length; i++) {
                    hiddenIds.add(apps[i].appid)
                }
            }
        }

        return hiddenIds.size > 0 ? hiddenIds : null
    }

    /**
     * Gets the list of the user's friends who own an app.
     * @param appid The id of the app.
     * @returns A list of ids of friends who own this app.
     */
    getFriendsWhoOwn(appid: number): number[] {
        const owners: number[] = []
        this.friendsGameSetMap.forEach((ownedGames, friendId) => {
            if (ownedGames.has(appid)) owners.push(friendId)
        })
        return owners
    }

    /**
     * Gets the Set of app IDs owned by a specific friend for O(1) lookups.
     */
    getFriendOwnedGamesSet(friendId: number): ReadonlySet<number> | undefined {
        return this.friendsGameSetMap.get(friendId)
    }

    /**
     * Saves the tabs to the backend.
     */
    private saveTabs() {
        LogController.log('Saving Tabs...')

        const allTabsSettings: TabSettingsDictionary = {}

        this.tabsMap.forEach(tabContainer => {
            const tabSettings: TabSettings = tabContainer.filters
                ? {
                      id: tabContainer.id,
                      title: tabContainer.title,
                      position: tabContainer.position,
                      filters: tabContainer.filters,
                      filtersMode: (tabContainer as CustomTabContainer).filtersMode,
                      categoriesToInclude: (tabContainer as CustomTabContainer).categoriesToInclude,
                      autoHide: (tabContainer as CustomTabContainer).autoHide,
                      visibleToOthers: (tabContainer as CustomTabContainer).visibleToOthers,
                      displayAsCollection: (tabContainer as CustomTabContainer).displayAsCollection,
                      sortByOverride: (tabContainer as CustomTabContainer).sortByOverride,
                      flattenGroups: (tabContainer as CustomTabContainer).flattenGroups,
                  }
                : tabContainer

            allTabsSettings[tabContainer.id] = tabSettings
        })
        void PythonInterop.setTabs(allTabsSettings)
    }

    private addCustomTabContainer(
        tabId: string,
        title: string,
        position: number,
        filterSettingsList: TabFilterSettings<FilterType>[],
        filtersMode: LogicalMode,
        categoriesToInclude: number,
        autoHide: boolean,
        visibleToOthers: boolean,
        displayAsCollection: boolean,
        sortByOverride: number = -1,
        flattenGroups: boolean = false
    ) {
        const tabContainer = new CustomTabContainer(
            tabId,
            title,
            position,
            filterSettingsList,
            filtersMode,
            categoriesToInclude,
            autoHide,
            visibleToOthers,
            displayAsCollection,
            sortByOverride,
            flattenGroups
        )
        this.tabsMap.set(tabId, tabContainer)
        return tabContainer
    }

    private addDefaultTabContainer(defaultTabSettings: TabContainer) {
        this.tabsMap.set(defaultTabSettings.id, defaultTabSettings)
        return defaultTabSettings
    }

    /**
     * Rebuilds the library tab list, compacting any sparse positions.
     */
    private rebuildTabLists() {
        const visibleTabContainers: TabContainer[] = []
        const hiddenTabContainers: TabContainer[] = []
        this.tabsMap.forEach(tabContainer => {
            tabContainer.position > -1
                ? (visibleTabContainers[tabContainer.position] = tabContainer)
                : hiddenTabContainers.push(tabContainer)
        })
        this.visibleTabsList = visibleTabContainers.filter(Boolean)
        this.visibleTabsList.forEach((tabContainer, i) => (tabContainer.position = i))
        this.hiddenTabsList = hiddenTabContainers
    }

    /**
     * Saves tab settings and dispatches event to update context provider
     */
    private updateAndSave() {
        this.saveTabs()
        this.update()
    }

    /**
     * Dispatches event to update context provider and rerenders library component.
     */
    private update() {
        this.revision++
        this.eventBus.dispatchEvent(new Event('stateUpdate'))
        this.rerenderLibrary()
    }

    /**
     * Method that will be used to force library to rerender. Assigned later in the library patch.
     */
    private rerenderLibrary() {}

    /**
     * Assigns the callback that will be used to rerender the library.
     * @param handler The callback that will cause the library to rerender.
     */
    registerRerenderLibraryHandler(handler: () => void) {
        this.rerenderLibrary = handler
    }
}
