import { afterPatch, findInReactTree, findInTree, MenuGroup, MenuItem, Patch } from '@decky/ui'
import { FaCheck } from 'react-icons/fa6'
import { SettingsManager } from '@state'
import { LogController } from '@lib'
import { findSteamExport } from '../lib/findSteamExport'
import { trans_string as t } from '@utils'
import { showCreateLocalCollectionModal } from '../components/modals/LocalCollectionModals'

const MENU_ITEM_KEY = 'tab-master-local-collections'

const LocalCollectionLabel = ({ name, containsApp }: { name: string; containsApp: boolean }) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <div style={{ width: '1em', display: 'flex' }}>{containsApp && <FaCheck size='0.9em' />}</div>
        {name}
    </div>
)

function createLocalCollectionsMenuGroup(appid: number) {
    const localCollections = Object.entries(SettingsManager.getLocalCollections())

    return (
        <MenuGroup key={MENU_ITEM_KEY} label={t('LABEL_LOCAL_COLLECTIONS', 'Local Collections')}>
            {localCollections.map(([id, { name, apps }]) => (
                <MenuItem key={id} onSelected={() => SettingsManager.toggleAppInLocalCollection(id, appid)}>
                    <LocalCollectionLabel name={name} containsApp={apps.includes(appid)} />
                </MenuItem>
            ))}
            <MenuItem onSelected={() => showCreateLocalCollectionModal(appid)}>
                {t('LABEL_NEW_LOCAL_COLLECTION', 'New Local Collection...')}
            </MenuItem>
        </MenuGroup>
    )
}

// Steam keys the entries of its "Add to" and "Remove from" submenus as "add-all-to-new" and "remove-from-<id>".
function isCollectionMenuGroup(item: any) {
    const groupChildren = item?.props?.children
    return (
        Array.isArray(groupChildren) &&
        groupChildren.some(
            (child: any) =>
                typeof child?.key === 'string' &&
                (child.key === 'add-all-to-new' || child.key.startsWith('remove-from-'))
        )
    )
}

function spliceLocalCollectionsMenuGroup(children: any[], appid: number) {
    const propertiesMenuItemIdx = children.findIndex(item =>
        findInReactTree(item, x => x?.onSelected && x.onSelected.toString().includes('AppProperties'))
    )

    if (propertiesMenuItemIdx === -1) return

    const lastCollectionMenuGroupIdx = children.findLastIndex(isCollectionMenuGroup)
    const insertIdx = lastCollectionMenuGroupIdx !== -1 ? lastCollectionMenuGroupIdx + 1 : propertiesMenuItemIdx

    children.splice(insertIdx, 0, createLocalCollectionsMenuGroup(appid))
}

function isOpeningAppContextMenu(items: any[]) {
    if (!Array.isArray(items) || !items.length) return false

    return !!findInReactTree(
        items,
        x => x?.props?.onSelected && x.props.onSelected.toString().includes('launchSource')
    )
}

function removeExistingMenuGroup(items: any[]) {
    if (!Array.isArray(items)) return
    const existingIdx = items.findIndex((x: any) => x?.key === MENU_ITEM_KEY)
    if (existingIdx !== -1) {
        items.splice(existingIdx, 1)
    }
}

function findAppIdInTree(tree: any): number | undefined {
    return findInTree(tree, x => x?.app?.appid, { walkable: ['props', 'children'] })?.app?.appid
}

// The appid passed to the outer render can be cached from a previously opened context menu.
function resolveAppId(menuItems: any[], fallbackAppId: number | undefined): number | undefined {
    const parentOverview = menuItems.find(
        (x: any) => x?._owner?.pendingProps?.overview?.appid && x._owner.pendingProps.overview.appid !== fallbackAppId
    )
    if (parentOverview) {
        return parentOverview._owner.pendingProps.overview.appid as number
    }

    return findAppIdInTree(menuItems) ?? fallbackAppId
}

function patchMenuItems(menuItems: any[], fallbackAppId: number | undefined) {
    const appid = resolveAppId(menuItems, fallbackAppId)
    if (appid !== undefined) {
        spliceLocalCollectionsMenuGroup(menuItems, appid)
    }
}

function findLibraryContextMenu(value: unknown): boolean {
    return (
        typeof value === 'function' &&
        typeof (value as any).prototype?.render === 'function' &&
        value.toString().includes('GetCollectionManagementActions')
    )
}

function safeUnpatch(patch: Patch | undefined) {
    if (patch && !(patch as any).hasUnpatched) {
        patch.unpatch()
    }
}

/**
 * Patches the game context menu to add the local collections submenu.
 * Adapted from the SteamGridDB Decky plugin.
 * @returns A patch to remove when the plugin dismounts.
 */
export function patchAppContextMenu() {
    const patches: { outer?: Patch; inner?: Patch; extras: Patch[]; unpatch: () => void } = {
        extras: [],
        unpatch: () => {},
    }

    const LibraryContextMenu = findSteamExport<{ prototype: { render: (...args: any[]) => any } }>(
        findLibraryContextMenu
    )

    if (!LibraryContextMenu?.prototype?.render) {
        LogController.raiseError(`Failed to find the game context menu to patch`)
        return patches
    }

    const patchedPrototypes = new WeakSet<object>()
    let currentAppId: number | undefined

    patches.outer = afterPatch(
        LibraryContextMenu.prototype,
        'render',
        (_: Record<string, unknown>[], component: any) => {
            if (!component) return component

            const appid: number | undefined =
                component._owner?.pendingProps?.overview?.appid ?? findAppIdInTree(component.props?.children)
            if (appid !== undefined) currentAppId = appid

            if (!patches.inner && typeof component.type === 'function') {
                patches.inner = afterPatch(component, 'type', (_: any, ret: any) => {
                    const proto = ret?.type?.prototype
                    if (!proto || patchedPrototypes.has(proto)) {
                        return ret
                    }
                    patchedPrototypes.add(proto)

                    if (typeof proto.render === 'function') {
                        const prototypePatch = afterPatch(proto, 'render', (_: any, ret2: any) => {
                            const menuItems = ret2?.props?.children?.[0]
                            if (!isOpeningAppContextMenu(menuItems)) {
                                return ret2
                            }

                            try {
                                removeExistingMenuGroup(menuItems)
                            } catch {
                                return ret2
                            }

                            patchMenuItems(menuItems, currentAppId)
                            return ret2
                        })
                        patches.extras.push(prototypePatch)
                    }

                    // Steam re-renders the menu when it refreshes the app overview.
                    if (typeof proto.shouldComponentUpdate === 'function') {
                        const refreshPatch = afterPatch(
                            proto,
                            'shouldComponentUpdate',
                            ([nextProps]: any, shouldUpdate: any) => {
                                const children = nextProps?.children
                                if (!Array.isArray(children)) return shouldUpdate

                                try {
                                    removeExistingMenuGroup(children)
                                } catch {
                                    return shouldUpdate
                                }

                                if (shouldUpdate === true) {
                                    patchMenuItems(children, currentAppId)
                                }

                                return shouldUpdate
                            }
                        )
                        patches.extras.push(refreshPatch)
                    }

                    return ret
                })
            } else if (Array.isArray(component.props?.children) && appid !== undefined) {
                removeExistingMenuGroup(component.props.children)
                spliceLocalCollectionsMenuGroup(component.props.children, appid)
            }

            return component
        }
    )

    patches.unpatch = () => {
        safeUnpatch(patches.outer)
        safeUnpatch(patches.inner)
        patches.extras.forEach(safeUnpatch)
        patches.extras = []
    }

    return patches
}
