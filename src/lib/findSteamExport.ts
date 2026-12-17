import { findModuleExport, findVar } from '@decky/ui'

export function findSteamExport<T>(matches: (value: unknown) => boolean): T | undefined {
    const variable = typeof findVar === 'function' ? findVar(matches) : undefined
    return variable ?? findModuleExport(matches)
}
