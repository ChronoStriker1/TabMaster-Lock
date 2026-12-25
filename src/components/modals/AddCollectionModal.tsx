import { findSteamExport, lazySteamExport } from '../../lib/findSteamExport'
import type { SteamAppOverview } from '@types'

type AddCollectionModalFn = (window: Window, apps: SteamAppOverview[], tag: string) => void

const getAddCollectionModal = lazySteamExport(() =>
    findSteamExport<AddCollectionModalFn>(
        value => typeof value === 'function' && value.toString().includes('#GameAction_NewCollectionDialogTitle')
    )
)

export const showAddCollectionModal = (apps: SteamAppOverview[]) =>
    getAddCollectionModal()?.(window, apps, 'context-menu')
