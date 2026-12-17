import { steamStores } from '../steamStores'
import { SteamAppOverview } from '../types/steam-client'

/**
 * Gets all Steam App Overviews for the provided types.
 * @param types The app types to get.
 * @returns The Steam App Overviews.
 */
export const getAllOverviewsFromTypes = (types: ('games' | 'music' | 'software')[]) => {
    const appsList: SteamAppOverview[] = []
    const appTypeMap = steamStores.collectionStore.appTypeCollectionMap

    for (let i = 0; i < types.length; i++) {
        const apps = appTypeMap.get(`type-${types[i]}`)?.allApps
        if (apps?.length) {
            for (let j = 0; j < apps.length; j++) {
                appsList.push(apps[j])
            }
        }
    }

    return appsList
}
