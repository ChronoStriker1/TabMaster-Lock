import { findSteamExport } from '../../lib/findSteamExport'
import type { SteamAppOverview } from '@types'

type AddCollectionModalFn = (window: Window, apps: SteamAppOverview[], tag: string) => void

let resolvedModal: AddCollectionModalFn | null | undefined

export const showAddCollectionModal = (apps: SteamAppOverview[]) => {
    if (resolvedModal === undefined) {
        resolvedModal =
            findSteamExport<AddCollectionModalFn>(
                value => typeof value === 'function' && value.toString().includes('#GameAction_NewCollectionDialogTitle')
            ) ?? null
    }
    return resolvedModal?.(window, apps, 'context-menu')
}
