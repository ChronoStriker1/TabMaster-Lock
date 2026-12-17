import { steamStores } from '../steamStores'
import { SteamAppOverview, SteamCollection } from '@types'

/**
 * Creates a non-mutating SteamCollection view that excludes a set of app IDs (e.g. games in locked tabs).
 */
export function createFilteredCollectionView(
    collection: SteamCollection,
    excludedAppIds: ReadonlySet<number>
): SteamCollection {
    const allApps = (collection.allApps ?? []).filter(app => !excludedAppIds.has(app.appid))
    const visibleApps = (collection.visibleApps ?? allApps).filter(app => !excludedAppIds.has(app.appid))
    const apps = new Map<number, SteamAppOverview>()
    for (let i = 0; i < allApps.length; i++) {
        apps.set(allApps[i].appid, allApps[i])
    }
    return {
        ...collection,
        allApps,
        visibleApps,
        apps,
        GetAppCountWithToolsFilter: appFilter => {
            if (appFilter && appFilter.Matches) {
                let count = 0
                for (let i = 0; i < visibleApps.length; i++) {
                    if (appFilter.Matches(visibleApps[i])) count++
                }
                return count
            }
            return visibleApps.length
        },
    }
}

/**
 * Updates the collection tied to the provided tab.
 * @param oldTabName The old tab name.
 * @param tabName The name of the tab this collection is tied to.
 * @param appOverviews The apps the collection should have, or null to delete it.
 */
export const updateTabCollection = async (
    oldTabName: string,
    tabName: string,
    appOverviews: SteamAppOverview[] | null
) => {
    const oldCollectionName = `${oldTabName} (TabMaster)`
    const collectionName = `${tabName} (TabMaster)`
    let tabCollection = steamStores.collectionStore.GetUserCollectionsByName(oldCollectionName)?.[0]

    if (!appOverviews) {
        if (tabCollection) {
            await tabCollection.Delete()
        }
        return
    }

    let dirty = false

    if (tabCollection && oldTabName !== tabName) {
        tabCollection.displayName = collectionName
        dirty = true
    }

    if (!tabCollection) {
        tabCollection = steamStores.collectionStore.NewUnsavedCollection(collectionName, undefined, appOverviews)
        await tabCollection.Save()
        return
    }

    const collectionApps = tabCollection.apps
    const targetAppIds = new Set<number>()
    const appsToAdd: SteamAppOverview[] = []

    for (let i = 0; i < appOverviews.length; i++) {
        const overview = appOverviews[i]
        targetAppIds.add(overview.appid)
        if (!collectionApps.has(overview.appid)) {
            appsToAdd.push(overview)
        }
    }

    const appsToRemove: SteamAppOverview[] = []
    collectionApps.forEach(app => {
        if (!targetAppIds.has(app.appid)) {
            appsToRemove.push(app)
        }
    })

    if (appsToRemove.length > 0) {
        tabCollection.RemoveApps(appsToRemove)
        dirty = true
    }

    if (appsToAdd.length > 0) {
        tabCollection.AddApps(appsToAdd)
        dirty = true
    }

    if (dirty) {
        await tabCollection.Save()
    }
}
