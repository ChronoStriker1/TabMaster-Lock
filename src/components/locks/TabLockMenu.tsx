import { MenuItem, Navigation } from '@decky/ui'
import { Fragment } from 'react'
import { TabLockController } from '../../lib/controllers/TabLockController'
import { showTabPin, useTabLocks } from './PinScreen'

export function TabLockMenu({
    locks,
    id,
    title,
    closeSideMenusOnUnlock,
}: {
    locks: TabLockController
    id: string
    title: string
    closeSideMenusOnUnlock?: boolean
}) {
    useTabLocks(locks)
    if (!locks.ready) return <MenuItem disabled>Tab locks unavailable — reload plugin</MenuItem>
    if (!locks.isProtected(id)) {
        return (
            <MenuItem onClick={() => showTabPin(locks, 'protect', id, `Protect ${title}`)}>Protect with PIN</MenuItem>
        )
    }
    const unlockOptions =
        closeSideMenusOnUnlock && locks.settings.hideLockedTabs
            ? { onSuccess: () => Navigation.CloseSideMenus() }
            : undefined
    return (
        <Fragment>
            {locks.isLocked(id) ? (
                <MenuItem onClick={() => showTabPin(locks, 'unlock', id, `Unlock ${title}`, unlockOptions)}>
                    {locks.settings.hideLockedTabs ? 'Unlock & Show Tab' : 'Unlock with PIN'}
                </MenuItem>
            ) : (
                <MenuItem onClick={() => void locks.lock(id)}>
                    {locks.settings.hideLockedTabs ? 'Lock & Hide Tab' : 'Lock tab now'}
                </MenuItem>
            )}
            <MenuItem onClick={() => showTabPin(locks, 'unprotect', id, `Remove protection: ${title}`)}>
                Remove PIN protection
            </MenuItem>
        </Fragment>
    )
}
