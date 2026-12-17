import {
    afterPatch,
    findInReactTree,
    gamepadTabbedPageClasses,
    Patch,
    replacePatch,
    showContextMenu,
    wrapReactType,
} from '@decky/ui'
import { RoutePatch } from '@decky/api'
import { ReactElement, useEffect, useRef, useState } from 'react'
import { TabMasterManager, CustomTabContainer } from '@state'
import { LogController, MicroSDeckInterop } from '@lib'
import { LibraryMenu } from '../components/context-menus/LibraryMenu'
import { addPatch, createFilteredCollectionView, flattenDefaultTab } from '@utils'
import type { SteamTab, TabAppGridComponent, TabContext as TabContextType } from '@types'

import { LockedTab, TabGuard } from '../components/locks/PinScreen'

let TabAppGridComponentDef: TabAppGridComponent | undefined

function shallowEqualProps(prev: Record<string, unknown>, next: Record<string, unknown>): boolean {
    if (Object.is(prev, next)) return true
    if (!prev || !next) return false
    const prevKeys = Object.keys(prev)
    const nextKeys = Object.keys(next)
    if (prevKeys.length !== nextKeys.length) return false
    for (let i = 0; i < prevKeys.length; i++) {
        const key = prevKeys[i]
        if (!Object.prototype.hasOwnProperty.call(next, key) || !Object.is(prev[key], next[key])) {
            return false
        }
    }
    return true
}

function getReactHooksDispatcher(): { useMemo: <T>(fn: () => T, deps: unknown[]) => T } | undefined {
    const spReact = window.SP_REACT as any
    const legacy = spReact?.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED?.ReactCurrentDispatcher?.current
    if (legacy?.useMemo) return legacy
    const clientInternals = spReact?.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE
    if (!clientInternals || typeof clientInternals !== 'object') return undefined
    return Object.values(clientInternals).find((p: any) => p?.useEffect && p?.useMemo) as
        | { useMemo: <T>(fn: () => T, deps: unknown[]) => T }
        | undefined
}

/**
 * Patches the Steam library to allow the plugin to change the tabs.
 * @param tabMasterManager The plugin's core state manager.
 * @returns A routepatch for the library.
 */
export const patchLibrary = (tabMasterManager: TabMasterManager): RoutePatch => {
    return addPatch('/library', (props: { path: string; children: ReactElement }) => {
        afterPatch(props.children, 'type', (_: Record<string, unknown>[], ret1: ReactElement) => {
            if (!ret1?.type) {
                LogController.raiseError('Failed to find outer library element to patch')
                return ret1
            }
            const [, setRefresh] = useState(0)
            const ret1Cache = useRef<{ orig: any; patched: any } | null>(null)
            const memoCache = useRef<{ orig: any; wrapped: any } | null>(null)
            const innerPatch = useRef<Patch | null>(null)
            const lastRenderedRev = useRef(-1)

            useEffect(() => {
                tabMasterManager.registerRerenderLibraryHandler(() => setRefresh(value => value + 1))
                return () => {
                    if (innerPatch.current && !innerPatch.current.hasUnpatched) {
                        innerPatch.current.unpatch()
                    }
                    innerPatch.current = null
                    memoCache.current = null
                    ret1Cache.current = null
                    tabMasterManager.registerRerenderLibraryHandler(() => {})
                }
            }, [])

            if (ret1Cache.current && ret1Cache.current.orig === ret1.type) {
                ret1.type = ret1Cache.current.patched
                return ret1
            }

            if (typeof ret1.type !== 'function') {
                LogController.raiseError('Outer library element type is not a function')
                return ret1
            }

            const origRet1Type = ret1.type

            //* This patch runs on each outer library render without remounting the subtree
            afterPatch(ret1, 'type', (_: Record<string, unknown>[], ret2: ReactElement) => {
                if (!ret2?.type) {
                    LogController.raiseError('Failed to find inner library element to patch')
                    return ret2
                }
                if (memoCache.current && memoCache.current.orig === ret2.type) {
                    ret2.type = memoCache.current.wrapped
                    return ret2
                }

                // @ts-ignore
                const origMemoComponent = ret2.type.type
                if (typeof origMemoComponent !== 'function') {
                    LogController.raiseError('Inner library memo component is not a function')
                    return ret2
                }

                if (innerPatch.current && !innerPatch.current.hasUnpatched) {
                    innerPatch.current.unpatch()
                }

                const origRet2Type = ret2.type
                // @ts-ignore
                const origCompare = ret2.type.compare
                // @ts-ignore
                wrapReactType(ret2)

                // Bypass React.memo skip whenever TabMaster state or lock state changed, while preserving component identity.
                // @ts-ignore
                ret2.type.compare = (prevProps: Record<string, unknown>, nextProps: Record<string, unknown>) => {
                    if (lastRenderedRev.current !== tabMasterManager.revision) return false
                    return origCompare ? origCompare(prevProps, nextProps) : shallowEqualProps(prevProps, nextProps)
                }

                innerPatch.current = replacePatch(ret2.type, 'type', args => {
                    lastRenderedRev.current = tabMasterManager.revision
                    const hooks = getReactHooksDispatcher()
                    if (!hooks) return origMemoComponent(...args)
                    const realUseMemo = hooks.useMemo

                    //* deps contains useful variables from within the original component that we otherwise wouldn't be able to get
                    const fakeUseMemo = (fn: () => any, deps: any[]) => {
                        return realUseMemo(() => {
                            const original = fn()

                            const isNested = Array.isArray(original) && Array.isArray(original[0])
                            const tabs: SteamTab[] = isNested ? original[0] : original

                            if (!Array.isArray(tabs)) {
                                LogController.raiseError('No array returned when trying to retrieve default tabs')
                                return original
                            }

                            const [eSortBy, setSortBy, showSortingContextMenu] = deps
                            const sortingProps = { eSortBy, setSortBy, showSortingContextMenu }
                            const collectionsAppFilterGamepad = deps.find(
                                (dep: any) => typeof dep?.Matches === 'function'
                            )

                            if (collectionsAppFilterGamepad === undefined) {
                                LogController.raiseError(`Couldn't find collection filter function to copy from`)
                                return original
                            }

                            const defaultTabsById = new Map<string, SteamTab>()
                            for (let i = 0; i < tabs.length; i++) {
                                const tab = tabs[i]
                                if (tab?.id) defaultTabsById.set(tab.id, tab)
                            }

                            const tabTemplate = defaultTabsById.get('AllGames')
                            if (tabTemplate === undefined) {
                                LogController.raiseError(`Couldn't find default tab "AllGames" to copy from`)
                                return original
                            }

                            const TabAppGrid =
                                TabAppGridComponentDef ??
                                findInReactTree(
                                    tabTemplate.content,
                                    elt => elt.type && elt.type.toString?.().includes('Library_FilteredByHeader')
                                )?.type
                            if (TabAppGrid === undefined) {
                                LogController.raiseError(`Couldn't find Tab component`)
                                return original
                            } else if (!TabAppGridComponentDef) {
                                TabAppGridComponentDef = TabAppGrid
                            }

                            const TabContext: TabContextType | undefined = (tabTemplate.content.type as any)._context
                            const isMicroSDeckInstalled = MicroSDeckInterop.isInstallOk(true)
                            const locks = tabMasterManager.locks
                            const excludedAppIds = tabMasterManager.getLockedHiddenAppIds()

                            let patchedTabs: SteamTab[]

                            if (tabMasterManager.hasSettingsLoaded) {
                                const tablist = tabMasterManager.getTabs().visibleTabsList
                                patchedTabs = tablist.flatMap(tabContainer => {
                                    // Stealth mode: completely hide locked protected tabs from Steam's Library tab bar.
                                    if (locks.isHiddenFromLibrary(tabContainer.id)) {
                                        return []
                                    }
                                    if (locks.isLocked(tabContainer.id)) {
                                        return {
                                            id: tabContainer.id,
                                            title: tabContainer.title,
                                            content: (
                                                <LockedTab
                                                    locks={locks}
                                                    id={tabContainer.id}
                                                    title={tabContainer.title}
                                                />
                                            ),
                                            renderTabAddon: () => '🔒',
                                            footer: {
                                                onMenuActionDescription: 'Tab Master',
                                                onMenuButton: getShowMenu(tabContainer.id, tabMasterManager),
                                            },
                                        }
                                    }
                                    const guard = (tab: SteamTab | null): SteamTab[] =>
                                        tab
                                            ? [
                                                  {
                                                      ...tab,
                                                      content: (
                                                          <TabGuard
                                                              locks={locks}
                                                              id={tab.id}
                                                              title={tabContainer.title}
                                                              renderContent={() => tab.content}
                                                          />
                                                      ),
                                                      renderTabAddon: () =>
                                                          locks.isLocked(tab.id) ? '🔒' : tab.renderTabAddon?.(),
                                                  },
                                              ]
                                            : []
                                    if (tabContainer.filters) {
                                        const footer = {
                                            ...(tabTemplate.footer ?? {}),
                                            onMenuButton: getShowMenu(tabContainer.id, tabMasterManager),
                                            onMenuActionDescription: 'Tab Master',
                                        }
                                        return guard(
                                            (tabContainer as CustomTabContainer).getActualTab(
                                                TabAppGrid,
                                                TabContext,
                                                sortingProps,
                                                footer,
                                                collectionsAppFilterGamepad,
                                                isMicroSDeckInstalled,
                                                excludedAppIds
                                            )
                                        )
                                    } else {
                                        const defaultTab = defaultTabsById.get(tabContainer.id)
                                        if (defaultTab) {
                                            if (!defaultTab.footer) defaultTab.footer = {}
                                            defaultTab.footer.onMenuActionDescription = 'Tab Master'
                                            defaultTab.footer.onMenuButton = getShowMenu(
                                                tabContainer.id,
                                                tabMasterManager
                                            )
                                            if (excludedAppIds) {
                                                const grid = findInReactTree(
                                                    defaultTab.content,
                                                    elt => elt?.type === TabAppGrid
                                                )
                                                if (grid?.props?.collection) {
                                                    const filteredCollection = createFilteredCollectionView(
                                                        grid.props.collection,
                                                        excludedAppIds
                                                    )
                                                    grid.props = { ...grid.props, collection: filteredCollection }
                                                    if (defaultTab.renderTabAddon) {
                                                        defaultTab.renderTabAddon = () => (
                                                            <span className={gamepadTabbedPageClasses.TabCount}>
                                                                {filteredCollection.GetAppCountWithToolsFilter(
                                                                    collectionsAppFilterGamepad
                                                                )}
                                                            </span>
                                                        )
                                                    }
                                                }
                                            }
                                            if (tabContainer.flattenGroups) {
                                                flattenDefaultTab(defaultTab, TabAppGrid)
                                            }
                                        }
                                        return guard(defaultTab ?? null)
                                    }
                                })
                                // Safety fallback if every visible tab was hidden in stealth mode so Steam always has >=1 tab.
                                if (patchedTabs.length === 0 && tablist.length > 0) {
                                    const fallback = tablist[0]
                                    patchedTabs = [
                                        {
                                            id: fallback.id,
                                            title: fallback.title,
                                            content: <LockedTab locks={locks} id={fallback.id} title={fallback.title} />,
                                            renderTabAddon: () => '🔒',
                                            footer: {
                                                onMenuActionDescription: 'Tab Master',
                                                onMenuButton: getShowMenu(fallback.id, tabMasterManager),
                                            },
                                        },
                                    ]
                                }
                            } else {
                                patchedTabs = tabs.map(tab => ({
                                    ...tab,
                                    content: (
                                        <TabGuard
                                            locks={locks}
                                            id={tab.id}
                                            title={tab.title}
                                            renderContent={() => tab.content}
                                        />
                                    ),
                                    renderTabAddon: () =>
                                        locks.isLocked(tab.id) ? '🔒' : tab.renderTabAddon?.(),
                                }))
                            }

                            return isNested ? [patchedTabs, original[1]] : patchedTabs
                        }, [...deps, tabMasterManager.revision, tabMasterManager.locks.revision])
                    }

                    hooks.useMemo = fakeUseMemo
                    try {
                        return origMemoComponent(...args)
                    } finally {
                        hooks.useMemo = realUseMemo
                    }
                })

                memoCache.current = { orig: origRet2Type, wrapped: ret2.type }
                return ret2
            })

            ret1Cache.current = { orig: origRet1Type, patched: ret1.type }
            return ret1
        })

        return props
    })
}

/**
 * Gets the fn to show library menu for each tab.
 * @param id Tab container id.
 * @param tabMasterManager TabMasterManager instance.
 */
function getShowMenu(id: string, tabMasterManager: TabMasterManager) {
    return () => {
        let menu: { Hide: () => void }
        const menuElement = (
            <LibraryMenu selectedTabId={id} tabMasterManager={tabMasterManager} closeMenu={() => menu.Hide()} />
        )
        //@ts-ignore
        menu = showContextMenu(menuElement)
    }
}
