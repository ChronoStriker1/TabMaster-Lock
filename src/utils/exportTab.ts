import { PythonInterop } from '@lib'
import type { CustomTabContainer } from '@state'

export async function exportCustomTab(customTab: CustomTabContainer) {
    const folder = await PythonInterop.openFolder()
    if (folder instanceof Error) return
    const exported = await PythonInterop.exportTab(folder, {
        id: customTab.id,
        title: customTab.title,
        position: customTab.position,
        filters: customTab.filters,
        filtersMode: customTab.filtersMode,
        categoriesToInclude: customTab.categoriesToInclude,
        autoHide: customTab.autoHide,
        visibleToOthers: customTab.visibleToOthers,
        displayAsCollection: customTab.displayAsCollection,
        sortByOverride: customTab.sortByOverride,
        flattenGroups: customTab.flattenGroups,
    })
    if (exported === true) {
        PythonInterop.toast('Tab Exported', `Exported "${customTab.title}".`)
    } else {
        PythonInterop.toast('Export Failed', `Could not export "${customTab.title}".`)
    }
}
