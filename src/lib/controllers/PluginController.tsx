import { ConfirmModal, showModal } from '@decky/ui'
import { PythonInterop } from './PythonInterop'
import { SteamController } from './SteamController'
import { LogController } from './LogController'
import { MicroSDeckInterop } from './MicroSDeckInterop'
import { TabErrorController } from './TabErrorController'
import { TabMasterManager } from '@state'
import { getCurrentUserId } from '@utils'
import { DestructiveModal } from '../../components/generic/DestructiveModal'
import { reaction } from '../mobx'
import { Unregisterer } from '@types'

function showMigrationModal(okCallback: () => Promise<void>, cancelCallback: () => Promise<void>) {
    showModal(
        <ConfirmModal
            strOKButtonText={'Transfer'}
            onOK={okCallback}
            strCancelButtonText={'Discard'}
            onCancel={async () => {
                showDiscardConfirm(cancelCallback, async () => showMigrationModal(okCallback, cancelCallback))
            }}
            strTitle='TabMaster: Legacy Settings Found'
        >
            TabMaster now saves settings and tabs for each user of the device. Would you like to transfer this device's
            previous settings to your account?
        </ConfirmModal>
    )
}

function showDiscardConfirm(okCallback: () => Promise<void>, onCancel: () => Promise<void>) {
    showModal(
        <DestructiveModal
            strOKButtonText={'Confirm'}
            onOK={okCallback}
            strCancelButtonText={'Back'}
            onCancel={onCancel}
            strTitle='Are You Sure?'
        >
            Are you sure you want to discard the previous settings? This can't be undone.
        </DestructiveModal>
    )
}

/**
 * Main controller class for the plugin.
 */
export class PluginController {
    private static tabMasterManager: TabMasterManager

    private static steamController: SteamController

    private static onWakeSub: Unregisterer | undefined
    private static onSuspendSub: Unregisterer | undefined
    private static onDeviceLock: (() => void) | undefined
    static isDismounted: boolean

    /**
     * Sets the plugin's serverAPI.
     */
    static setup(tabMasterManager: TabMasterManager): void {
        this.isDismounted = false
        PythonInterop.isDismounted = false
        this.tabMasterManager = tabMasterManager
        this.steamController = new SteamController()
    }

    /**
     * Sets the plugin to initialize once the user logs in.
     * @returns The unregister function for the login hook.
     */
    static initOnLogin(onMount: () => Promise<void>): Unregisterer {
        return this.steamController.registerForAuthStateChange(
            async username => {
                LogController.log(`User logged in. [DEBUG] username: ${username}.`)
                if (await this.steamController.waitForServicesToInitialize()) {
                    if (this.isDismounted) return
                    await PluginController.init()
                    if (!this.isDismounted) await onMount()
                } else {
                    PythonInterop.toast('Error', 'Failed to initialize, try restarting.')
                }
            },
            async username => {
                LogController.log(`User logged out. [DEBUG] username: ${username}.`)
                void this.tabMasterManager.locks.lock()
                this.tabMasterManager.locks.reset()
            },
            true,
            true
        )
    }

    /**
     * Initializes the Plugin.
     */
    static async init(): Promise<void> {
        LogController.log('PluginController initialized.')
        this.tabMasterManager.locks.reset()

        this.onWakeSub?.unregister()
        this.onSuspendSub?.unregister()
        this.onDeviceLock?.()
        this.onWakeSub = this.steamController.registerForOnResumeFromSuspend(this.onWakeFromSleep.bind(this))
        this.onSuspendSub = SteamClient.System.RegisterForOnSuspendRequest?.(() => {
            void this.tabMasterManager.locks.lock()
        })
        this.onDeviceLock = reaction(
            () => typeof securitystore !== 'undefined' && securitystore.IsLockScreenActive(),
            active => {
                if (active) void this.tabMasterManager.locks.lock()
            }
        )

        const userId = getCurrentUserId()
        const hadLegacySettings = await PythonInterop.setActiveSteamId(userId)
        if (this.isDismounted) return
        await this.tabMasterManager.locks.load(userId)
        if (this.isDismounted) return

        if (hadLegacySettings instanceof Error) {
            LogController.raiseError(
                'TabMaster encountered a problem during initialization process.',
                `PythonInterop.setActiveSteamId returned error: "${hadLegacySettings.message}"`
            )
            return
        }
        LogController.log(hadLegacySettings ? 'Detected Legacy Settings.' : 'No Legacy Settings found.')

        if (hadLegacySettings) {
            await new Promise<void>(resolve => {
                showMigrationModal(
                    async () => {
                        LogController.log('Transfering Legacy Settings...')
                        await PythonInterop.migrateLegacySettings()
                        resolve()
                    },
                    async () => {
                        LogController.log('Removing Legacy Settings...')
                        await PythonInterop.removeLegacySettings()
                        resolve()
                    }
                )
            })
        }
    }

    /**
     * Get the ids of all the users friends who own a game.
     * @param appid The id of the game.
     * @return The list of friends.
     */
    static getFriendsWhoOwn(appid: number): number[] {
        return this.tabMasterManager.getFriendsWhoOwn(appid)
    }

    /**
     * Gets the set of app IDs owned by a given friend for O(1) filter lookups.
     */
    static getFriendOwnedGamesSet(friendId: number): ReadonlySet<number> | undefined {
        return this.tabMasterManager.getFriendOwnedGamesSet(friendId)
    }

    /**
     * Function to run when resuming from sleep.
     */
    static onWakeFromSleep() {
        void this.tabMasterManager.locks.lock()
        this.tabMasterManager.buildTimeBasedFilterTabs()
    }

    /**
     * Function to run when the plugin dismounts.
     */
    static dismount(): void {
        this.isDismounted = true
        void this.tabMasterManager.locks.lock()
        this.tabMasterManager.locks.reset()
        this.tabMasterManager.registerRerenderLibraryHandler(() => {})
        PythonInterop.dismount()
        this.onWakeSub?.unregister()
        this.onWakeSub = undefined
        this.onSuspendSub?.unregister()
        this.onSuspendSub = undefined
        this.onDeviceLock?.()
        this.onDeviceLock = undefined

        MicroSDeckInterop.unsubscribeFromEvents()
        TabErrorController.reset()
        this.tabMasterManager.disposeReactions()

        LogController.log('PluginController dismounted.')
    }
}
