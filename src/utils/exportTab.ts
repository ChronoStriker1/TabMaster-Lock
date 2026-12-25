import { PythonInterop } from '@lib'
import type { CustomTabContainer } from '@state'

export async function exportCustomTab(customTab: CustomTabContainer) {
    const folder = await PythonInterop.openFolder()
    if (folder instanceof Error) return
    const exported = await PythonInterop.exportTab(folder, customTab.toSettings())
    if (exported === true) {
        PythonInterop.toast('Tab Exported', `Exported "${customTab.title}".`)
    } else {
        PythonInterop.toast('Export Failed', `Could not export "${customTab.title}".`)
    }
}
