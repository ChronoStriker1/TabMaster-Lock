import { findSteamExport } from '../../lib/findSteamExport'
import type { SteamAppOverview } from '@types'

const AddCollectionModal = findSteamExport<(window: Window, apps: SteamAppOverview[], tag: string) => void>(
    value => typeof value === 'function' && value.toString().includes('#GameAction_NewCollectionDialogTitle')
)

export const showAddCollectionModal = (apps: SteamAppOverview[]) => AddCollectionModal?.(window, apps, 'context-menu')
