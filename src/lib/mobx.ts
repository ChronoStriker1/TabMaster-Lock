import { findSteamExport, lazySteamExport } from './findSteamExport'
import { LogController } from './controllers/LogController'

const mobxReactionFilter = (modExport: unknown): boolean => {
    if (typeof modExport !== 'function' || modExport.length !== 3) return false
    const src = modExport.toString()
    return src.includes('fireImmediately') && src.includes('requiresObservable')
}

const getReaction = lazySteamExport(() => {
    const res = findSteamExport<typeof import('mobx').reaction>(mobxReactionFilter)
    if (!res) {
        LogController.raiseError('Could not find mobx.reaction')
    }
    return res
})

export const reaction = ((...args: Parameters<typeof import('mobx').reaction>) =>
    (getReaction() ?? ((() => () => {}) as unknown as typeof import('mobx').reaction))(...args)) as typeof import('mobx').reaction
