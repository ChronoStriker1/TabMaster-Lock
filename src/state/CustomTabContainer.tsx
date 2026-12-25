import { steamStores } from '../steamStores'
import { EditableTabSettings } from '../components/modals/EditTabModal'
import { Filter } from '../components/filters/Filters'
import {
    countAppsWithToolsFilter,
    createFilteredCollectionView,
    filtersHaveType,
    getFlatTabAppGrid,
    getIncludedCategoriesFromBitField,
    updateTabCollection,
} from '@utils'
import { gamepadTabbedPageClasses, showModal } from '@decky/ui'
import { SortOverrideMessage } from '../components/modals/SortOverrideMessage'
import { ReactElement } from 'react'
import {
    TabFilterSettings,
    FilterType,
    TabContainer,
    TabSettings,
    SteamCollection,
    LogicalMode,
    TabAppGridComponent,
    TabAppGridComponentProps,
    SteamTab,
    SteamAppOverview,
    AppId,
    TabContext,
} from '@types'
import { SettingsManager } from '@state'

export function getMatchingApps(
    filters: TabFilterSettings<FilterType>[],
    filtersMode: LogicalMode,
    categoriesToInclude: number
): SteamAppOverview[] | null {
    const included = getIncludedCategoriesFromBitField(categoriesToInclude)
    const visibility = included.hidden ? 'allApps' : 'visibleApps'
    const appTypeMap = steamStores.collectionStore?.appTypeCollectionMap
    if (!appTypeMap) return null

    const matches = Filter.compileGroup(filters, filtersMode, SettingsManager.getTagOverrides())
    const appsList: SteamAppOverview[] = []

    for (const category of ['games', 'music', 'software'] as const) {
        if (!included[category]) continue
        const source = appTypeMap.get(`type-${category}`)?.[visibility]
        if (!source?.length) continue
        for (let i = 0; i < source.length; i++) {
            const appItem = source[i]
            if (matches(appItem)) {
                appsList.push(appItem)
            }
        }
    }

    return appsList
}

/**
 * Wrapper for injecting custom tabs.
 */
export class CustomTabContainer implements TabContainer {
    id: string
    title: string
    position: number
    filters: TabFilterSettings<FilterType>[]
    collection: SteamCollection
    filtersMode: LogicalMode
    categoriesToInclude: number
    autoHide: boolean
    visibleToOthers: boolean
    dependsOnMicroSDeck: boolean
    sortByOverride: number
    displayAsCollection: boolean
    flattenGroups: boolean

    /**
     * Creates a new CustomTabContainer.
     * @param id The id of the tab.
     * @param title The title of the tab.
     * @param position The position of the tab.
     * @param filterSettingsList The tab's filters.
     * @param filtersMode boolean operator for top level filters
     * @param categoriesToInclude A bit field of which categories should be included in the tab.
     * @param autoHide Whether or not the tab should automatically be hidden if it's collection is empty.
     * @param visibleToOthers Whether or not the tab can be added by other users.
     * @param displayAsCollection Whether this tab should also appear in Desktop Mode as a collection.
     * @param sortByOverride The eSortBy number to force use for sorting. -1 ignores override.
     * @param flattenGroups Whether to show the sorted apps in one grid instead of one per group.
     */
    constructor(
        id: string,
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
        this.id = id
        this.title = title
        this.position = position
        this.filters = filterSettingsList
        this.filtersMode = filtersMode
        this.categoriesToInclude = categoriesToInclude
        this.autoHide = autoHide
        this.visibleToOthers = visibleToOthers
        this.dependsOnMicroSDeck = false
        this.displayAsCollection = displayAsCollection
        this.sortByOverride = sortByOverride
        this.flattenGroups = flattenGroups

        //@ts-ignore
        this.collection = {
            AsDeletableCollection: () => null,
            AsDragDropCollection: () => null,
            AsEditableCollection: () => null,
            GetAppCountWithToolsFilter: appFilter => countAppsWithToolsFilter(this.collection.visibleApps, appFilter),
            bAllowsDragAndDrop: false,
            bIsDeletable: false,
            bIsDynamic: false,
            bIsEditable: false,
            displayName: this.title,
            id: this.id,
        }

        if (this.position > -1) {
            this.buildCollection()
        }
        this.checkMicroSDeckDependency()
    }

    getActualTab(
        TabAppGrid: TabAppGridComponent,
        TabContext: TabContext | undefined,
        sortingProps: Omit<TabAppGridComponentProps, 'collection'>,
        footer: SteamTab['footer'] = {},
        collectionAppFilter: any,
        isMicroSDeckInstalled: boolean,
        excludedAppIds?: ReadonlySet<number> | null
    ): SteamTab | null {
        if (!isMicroSDeckInstalled && this.dependsOnMicroSDeck) return null
        const displayCollection =
            excludedAppIds && excludedAppIds.size > 0
                ? createFilteredCollectionView(this.collection, excludedAppIds)
                : this.collection
        if (this.autoHide && displayCollection.visibleApps.length === 0) return null
        const showSortOverride = () => showModal(<SortOverrideMessage eSortBy={this.sortByOverride} />)
        if (this.sortByOverride !== -1) footer.onOptionsButton = showSortOverride
        const Grid = this.flattenGroups ? getFlatTabAppGrid(TabAppGrid) : TabAppGrid
        const createContent = (inner: ReactElement) =>
            !TabContext ? inner : <TabContext.Provider value={{ label: this.title }}>{inner}</TabContext.Provider>

        return {
            title: this.title,
            id: this.id,
            footer: footer,
            content: createContent(
                <Grid
                    collection={displayCollection}
                    setSortBy={sortingProps.setSortBy}
                    eSortBy={this.sortByOverride === -1 ? sortingProps.eSortBy : this.sortByOverride}
                    showSortingContextMenu={
                        this.sortByOverride === -1 ? sortingProps.showSortingContextMenu : showSortOverride
                    }
                />
            ),
            renderTabAddon: () => {
                return (
                    <span className={gamepadTabbedPageClasses.TabCount}>
                        {displayCollection.GetAppCountWithToolsFilter(collectionAppFilter)}
                    </span>
                )
            },
        }
    }

    /**
     * Builds the list of apps for this tab.
     * @param oldTabName The old tab name for handling the display collection, if it changed.
     */
    buildCollection(oldTabName?: string) {
        const appsList = getMatchingApps(this.filters, this.filtersMode, this.categoriesToInclude) ?? []
        const appMap = new Map<AppId, SteamAppOverview>()
        for (let i = 0; i < appsList.length; i++) {
            appMap.set(appsList[i].appid, appsList[i])
        }

        this.collection.allApps = appsList
        this.collection.visibleApps = [...appsList]
        this.collection.apps = appMap

        if (this.displayAsCollection) {
            updateTabCollection(oldTabName ?? this.title, this.title, appsList)
        }
    }

    /**
     * Updates the tab with new settings.
     * @param updatedTabInfo The updated tab settings.
     */
    update(updatedTabInfo: EditableTabSettings) {
        const oldTitle = this.title
        this.title = updatedTabInfo.title
        this.filtersMode = updatedTabInfo.filtersMode
        this.categoriesToInclude = updatedTabInfo.categoriesToInclude
        this.filters = updatedTabInfo.filters
        this.autoHide = updatedTabInfo.autoHide
        this.visibleToOthers = updatedTabInfo.visibleToOthers
        this.sortByOverride = updatedTabInfo.sortByOverride
        this.flattenGroups = updatedTabInfo.flattenGroups ?? false

        if (!updatedTabInfo.displayAsCollection && this.displayAsCollection) {
            updateTabCollection(oldTitle, this.title, null)
        }
        this.displayAsCollection = updatedTabInfo.displayAsCollection

        this.buildCollection(oldTitle)
        this.checkMicroSDeckDependency()
    }

    /**
     * Checks and sets whether or not the tab has filters that depend on MicroSDeck plugin.
     */
    checkMicroSDeckDependency() {
        this.dependsOnMicroSDeck = this.containsFilterType('sd card')
    }

    /**
     * Checks if the tabs filters contain any specified filter types, including those nested within a merge filter.
     * @param filterTypes The filter types to check for.
     * @returns Boolean
     */
    containsFilterType(...filterTypes: FilterType[]) {
        return filtersHaveType(this.filters, ...filterTypes)
    }

    toSettings(): TabSettings {
        return {
            id: this.id,
            title: this.title,
            position: this.position,
            filters: this.filters,
            filtersMode: this.filtersMode,
            categoriesToInclude: this.categoriesToInclude,
            autoHide: this.autoHide,
            visibleToOthers: this.visibleToOthers,
            displayAsCollection: this.displayAsCollection,
            sortByOverride: this.sortByOverride,
            flattenGroups: this.flattenGroups,
        }
    }

    /**
     * Handles cleanup such as deleting the display collection tied to this tab.
     */
    cleanupTab() {
        if (this.displayAsCollection) {
            updateTabCollection(this.title, this.title, null)
        }
    }
}
