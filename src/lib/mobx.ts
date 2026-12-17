import { findSteamExport } from './findSteamExport'
import { LogController } from './controllers/LogController'

const mobxReactionFilter = (modExport: unknown): boolean => {
    if (typeof modExport !== 'function' || modExport.length !== 3) return false
    const src = modExport.toString()
    return src.includes('fireImmediately') && src.includes('requiresObservable')
}

let resolvedReaction: typeof import('mobx').reaction | null | undefined

function getReaction(): typeof import('mobx').reaction {
    if (resolvedReaction === undefined) {
        const res = findSteamExport<typeof import('mobx').reaction>(mobxReactionFilter)
        if (!res) {
            LogController.raiseError('Could not find mobx.reaction')
            resolvedReaction = null
        } else {
            resolvedReaction = res
        }
    }
    return resolvedReaction ?? ((() => () => {}) as unknown as typeof import('mobx').reaction)
}

export const reaction = ((...args: Parameters<typeof import('mobx').reaction>) =>
    getReaction()(...args)) as typeof import('mobx').reaction
