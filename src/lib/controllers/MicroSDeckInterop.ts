import { sleep } from '@decky/ui'
import { LogController } from './LogController'
import { MicroSDeck as MicroSDeckManager } from '@cebbinghaus/microsdeck'
import { EventType } from '@cebbinghaus/microsdeck/dist/backend'
import { version } from '@cebbinghaus/microsdeck/package.json'

export const microSDeckLibVersion = version

export enum MicroSDeckInstallState {
    NOT_INSTALLED,
    VERSION_TOO_LOW,
    VERSION_TOO_HIGH,
    VERSION_UNKOWN,
    VERSION_COMPATIBLE,
}

export class MicroSDeckInterop {
    private static ref: MicroSDeckManager | undefined
    private static eventHandlers: { [eventType in EventType]?: () => void } = {}
    static noticeHidden: boolean = false

    /**
     * Initializes event handlers.
     * @param handlers Event handler callbacks.
     */
    static initEventHandlers(handlers: { [eventType in EventType]?: () => void }) {
        this.unsubscribeFromEvents()
        this.eventHandlers = { ...handlers }
        this.ref = undefined
        this.getInstallState()
    }

    /**
     * Adds event listeners to MicroSDeck event bus using the stored handler callbacks.
     */
    private static subscribeToEvents() {
        const target = this.ref?.eventBus
        if (!target) return
        for (const event in this.eventHandlers) {
            const handler = this.eventHandlers[event as EventType]
            if (event && handler) {
                target.addEventListener(event as EventType, handler)
            }
        }
    }

    /**
     * Removes any registered MicroSDeck event listeners.
     */
    static unsubscribeFromEvents() {
        const target = this.ref?.eventBus
        if (target) {
            for (const event in this.eventHandlers) {
                const handler = this.eventHandlers[event as EventType]
                if (event && handler) {
                    target.removeEventListener(event as EventType, handler)
                }
            }
        }
        this.ref = undefined
    }

    /**
     * Waits some time for MicroSDeck plugin to load if it appears to be installed or queued.
     */
    static async waitForLoad() {
        LogController.log('Checking for installation of MicroSDeck...')
        if (window.MicroSDeck) {
            LogController.log('MicroSDeck is installed')
            return true
        }

        const loader = typeof DeckyPluginLoader !== 'undefined' ? DeckyPluginLoader : undefined
        const reloadQueue = loader?.pluginReloadQueue

        // MicroSDeck is in queue to be loaded, wait until it's removed (starts loading), capped to avoid hanging forever.
        let queueWaits = 0
        while (reloadQueue?.some(plugin => plugin?.name === 'MicroSDeck') && queueWaits < 50) {
            queueWaits++
            await sleep(200)
            if (window.MicroSDeck) {
                LogController.log('MicroSDeck is installed')
                return true
            }
        }

        // Fast path: if Decky already reports installed plugins and MicroSDeck isn't among them or queued, don't block startup for 1s.
        const loadedPlugins = (loader as { plugins?: { name?: string }[] } | undefined)?.plugins
        if (
            Array.isArray(loadedPlugins) &&
            loadedPlugins.length > 0 &&
            (!Array.isArray(reloadQueue) || reloadQueue.length === 0) &&
            !loadedPlugins.some(plugin => plugin?.name === 'MicroSDeck')
        ) {
            LogController.log('Could not find MicroSDeck installation')
            return false
        }

        // MicroSDeck may still be finishing initialization; poll briefly.
        let tries = 0
        while (!window.MicroSDeck) {
            tries++
            if (tries > 10) {
                LogController.log('Could not find MicroSDeck installation')
                return false
            }
            await sleep(100)
        }

        LogController.log('MicroSDeck is installed')
        return true
    }

    /**
     * Gets install state of MicroSDeck
     * @param runChangeHandlerIfNewInstance Whether or not the change event handler should be run in the case a new instance in MicroSDeck is detected (only necessary in library patch).
     * @returns MicroSDeckInstallState
     */
    static getInstallState(runChangeHandlerIfNewInstance?: boolean) {
        if (!window.MicroSDeck) {
            return MicroSDeckInstallState.NOT_INSTALLED
        } else {
            // MicroSDeck has been reinstalled or reloaded
            if (window.MicroSDeck !== this.ref) {
                this.unsubscribeFromEvents()
                this.ref = window.MicroSDeck
                if (runChangeHandlerIfNewInstance) this.eventHandlers?.change?.()
                this.subscribeToEvents()
            }

            return this.checkVersion()
        }
    }

    /**
     * Gets whether or not MicroSDeck is installed and usable in TabMaster.
     * @param runChangeHandlerIfNewInstance Whether or not the change event handler should be run in the case a new instance in MicroSDeck is detected (only necessary in library patch).
     * @returns boolean
     */
    static isInstallOk(runChangeHandlerIfNewInstance?: boolean) {
        return this.getInstallState(runChangeHandlerIfNewInstance) === MicroSDeckInstallState.VERSION_COMPATIBLE
    }

    /**
     * Compares version of lib TabMaster is using against installed plugin version.
     * @returns MicroSDeckInstallState
     */
    private static checkVersion() {
        if (window.MicroSDeck?.Version) {
            const [pluginVerMajor, pluginVerMinor, pluginVerPatch] = window.MicroSDeck.Version.split(/[.+-]/, 3).map(
                str => +str
            )
            const [libVerMajor, libVerMinor, libVerPatch] = microSDeckLibVersion.split(/[.+-]/, 3).map(str => +str)

            if (
                isNaN(pluginVerMajor) ||
                isNaN(pluginVerMinor) ||
                isNaN(pluginVerPatch) ||
                isNaN(libVerMajor) ||
                isNaN(libVerMinor) ||
                isNaN(libVerPatch)
            )
                return MicroSDeckInstallState.VERSION_UNKOWN
            if (pluginVerMajor === 0 && libVerMajor === 0) {
                if (pluginVerMinor > libVerMinor) return MicroSDeckInstallState.VERSION_TOO_HIGH
                if (pluginVerMinor < libVerMinor) return MicroSDeckInstallState.VERSION_TOO_LOW
                return MicroSDeckInstallState.VERSION_COMPATIBLE
            }

            if (pluginVerMajor > libVerMajor) return MicroSDeckInstallState.VERSION_TOO_HIGH
            if (pluginVerMajor < libVerMajor) return MicroSDeckInstallState.VERSION_TOO_LOW
            return MicroSDeckInstallState.VERSION_COMPATIBLE
        } else {
            return MicroSDeckInstallState.VERSION_TOO_LOW //* version is so old it doesn't have the Version prop.
        }
    }
}
