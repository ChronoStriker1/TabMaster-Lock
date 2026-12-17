import { LoginState, LoginResult, Unregisterer, TagResponse } from '@types'
import { sleepManager } from '../SleepManager'
import { waitForCondition } from '@utils'
import { LogController } from './LogController'

/**
 * Wrapper class for the SteamClient interface.
 */
export class SteamController {
    /**
     * Registers a hook for when the user's login state changes.
     * @param onLogin Function to run on login.
     * @param onLogout Function to run on logout.
     * @param _once Reserved legacy flag (account switches must continue invoking callbacks).
     * @param waitForPasscode Whether the hook should only run once the passcode has been entered.
     * @returns An unregisterer for the login hook.
     */
    registerForAuthStateChange(
        onLogin:
            | ((
                  username?: string,
                  loginState?: LoginState,
                  loginResult?: LoginResult,
                  unkInt?: number,
                  loginPercent?: number
              ) => Promise<void>)
            | null,
        onLogout:
            | ((
                  username?: string,
                  loginState?: LoginState,
                  loginResult?: LoginResult,
                  unkInt?: number,
                  loginPercent?: number
              ) => Promise<void>)
            | null,
        _once: boolean,
        waitForPasscode: boolean
    ): Unregisterer {
        try {
            let isLoggedIn: boolean | null = null
            let lastUsername = typeof loginStore !== 'undefined' ? loginStore.m_strAccountName : ''
            let authGeneration = 0
            let unregistered = false

            const sub = SteamClient.User.RegisterForLoginStateChange((username: string) => {
                if (unregistered) return
                const generation = ++authGeneration
                if (username === '') {
                    if (isLoggedIn !== false && onLogout) {
                        void onLogout(lastUsername)
                    }
                    isLoggedIn = false
                } else {
                    lastUsername = username
                    if (isLoggedIn !== true && onLogin) {
                        const isLocked = typeof securitystore !== 'undefined' && securitystore.IsLockScreenActive()
                        if (waitForPasscode && isLocked) {
                            waitForCondition(
                                100,
                                250,
                                () =>
                                    unregistered ||
                                    generation !== authGeneration ||
                                    typeof securitystore === 'undefined' ||
                                    !securitystore.IsLockScreenActive()
                            ).then(() => {
                                if (!unregistered && generation === authGeneration) {
                                    void onLogin(username)
                                }
                            })
                        } else {
                            void onLogin(username)
                        }
                    }
                    isLoggedIn = true
                }
            })

            return {
                unregister: () => {
                    unregistered = true
                    authGeneration++
                    sub.unregister()
                },
            }
        } catch (error) {
            LogController.log(`error with AuthStateChange hook. [DEBUG INFO] error: ${error};`)
            return { unregister: () => {} }
        }
    }

    /**
     * Waits until the services are initialized.
     * @returns A promise resolving to true if services were initialized on any attempt, or false if all attempts failed.
     */
    async waitForServicesToInitialize(): Promise<boolean> {
        type WindowEx = Window & { App?: { WaitForServicesInitialized?: () => Promise<boolean> } }
        const servicesFound = await waitForCondition(
            20,
            250,
            () =>
                (window as WindowEx).App?.WaitForServicesInitialized != null &&
                typeof appAchievementProgressCache !== 'undefined' &&
                !!appAchievementProgressCache.m_achievementProgress
        )

        if (servicesFound) {
            LogController.log(`Services found.`)
        } else {
            LogController.log(`Couldn't find services.`)
        }

        return (
            (await (window as WindowEx).App?.WaitForServicesInitialized?.().then((success: boolean) => {
                LogController.log(`Services initialized. Success: ${success}`)
                return success
            })) ?? false
        )
    }

    /**
     * Register a function for when the Steamdeck resumes from sleep.
     * @param callback The callback to register.
     * @returns A function that unsubscribes the callback.
     */
    registerForOnResumeFromSuspend(callback: () => void): Unregisterer {
        const register =
            SteamClient.System.RegisterForOnResumeFromSuspend?.bind(SteamClient.System) ??
            sleepManager?.RegisterForNotifyResumeFromSuspend.bind(sleepManager)
        if (!register) {
            LogController.raiseError("Couldn't find resume from suspend registerer")
            return { unregister: () => {} }
        }
        return register(callback)
    }

    /**
     * Gets the localized tags from a list of ids.
     * @param tags The list of tag ids.
     * @return A promise resolving to a list of localized tags.
     */
    async getLocalizedTags(tags: number[]): Promise<TagResponse[]> {
        return await SteamClient.Apps.GetStoreTagLocalization(tags)
    }
}
