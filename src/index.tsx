import { definePlugin, RoutePatch, routerHook } from '@decky/api'
import { TbLayoutNavbarExpand } from 'react-icons/tb'
import { PluginController, MicroSDeckInterop } from '@lib'
import { SettingsContextProvider, SettingsManager, TabMasterContextProvider, TabMasterManager } from '@state'
import { patchAppContextMenu, patchLibrary, patchSettings } from '@patches'
import { MicroSDeck } from '@cebbinghaus/microsdeck'
import { QuickAccessContent, QuickAccessTitleView } from './components/qam/QuickAccessContent'
import { Fragment } from 'react'
import {
    DeckyLoader,
    LoginStore,
    InstallFolderStore,
    AppAchievementProgressCache,
} from '@types'
import { SettingsRouter } from './components/settings/SettingsRouter'
import { Patch } from '@decky/ui'

declare global {
    let DeckyPluginLoader: DeckyLoader
    var MicroSDeck: MicroSDeck | undefined
    let loginStore: LoginStore
    let installFolderStore: InstallFolderStore
    let appAchievementProgressCache: AppAchievementProgressCache
}

export default definePlugin(() => {
    let libraryPatch: RoutePatch | undefined
    let settingsPatch: RoutePatch | undefined
    let mounted = true
    let unpatchAppContextMenuPatch: {
        inner?: Patch
        outer?: Patch
        extras?: Patch[]
        unpatch: () => void
    }

    const tabMasterManager = new TabMasterManager()
    PluginController.setup(tabMasterManager)

    const loginUnregisterer = PluginController.initOnLogin(async () => {
        await MicroSDeckInterop.waitForLoad()
        if (!mounted) return
        await SettingsManager.loadSettings()
        if (!mounted) return
        await tabMasterManager.loadTabs()
        if (!mounted) return
        // The same manager survives account changes; don't stack route patches.
        if (!libraryPatch) libraryPatch = patchLibrary(tabMasterManager)
        if (!settingsPatch) settingsPatch = patchSettings(tabMasterManager)
        unpatchAppContextMenuPatch ??= patchAppContextMenu()
    })

    routerHook.addRoute('/tab-master-settings', () => (
        <SettingsContextProvider>
            <TabMasterContextProvider tabMasterManager={tabMasterManager}>
                <SettingsRouter />
            </TabMasterContextProvider>
        </SettingsContextProvider>
    ))
    return {
        name: 'TabMaster Lock',
        title: <></>,
        titleView: <QuickAccessTitleView title='TabMaster Lock' tabMasterManager={tabMasterManager} />,
        content: (
            <SettingsContextProvider>
                <TabMasterContextProvider tabMasterManager={tabMasterManager}>
                    <QuickAccessContent />
                </TabMasterContextProvider>
            </SettingsContextProvider>
        ),
        icon: <TbLayoutNavbarExpand />,
        onDismount: () => {
            mounted = false
            if (libraryPatch) routerHook.removePatch('/library', libraryPatch)
            if (settingsPatch) routerHook.removePatch('/settings', settingsPatch)
            unpatchAppContextMenuPatch?.unpatch()
            routerHook.removeRoute('/tab-master-settings')

            loginUnregisterer.unregister()
            PluginController.dismount()
        },
    }
})
