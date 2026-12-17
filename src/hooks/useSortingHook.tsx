import { findSteamExport } from '../lib/findSteamExport'

export const useSortingHook = findSteamExport<() => {
    eSortBy: number
    setSortBy: (sort: number) => void
    showSortingContextMenu: (event: Event) => void
}>(value => typeof value === 'function' && value.toString().includes('AppGridDisplaySettings') &&
    value.toString().includes('showSortingContextMenu'))
