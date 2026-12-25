import { findModuleExport, findVar } from '@decky/ui'

export function findSteamExport<T>(matches: (value: unknown) => boolean): T | undefined {
    const variable = typeof findVar === 'function' ? findVar(matches) : undefined
    return variable ?? findModuleExport(matches)
}

export function lazySteamExport<T>(resolve: () => T | undefined): () => T | undefined {
    let resolved: T | null | undefined
    return () => {
        if (resolved === undefined) {
            resolved = resolve() ?? null
        }
        return resolved ?? undefined
    }
}
