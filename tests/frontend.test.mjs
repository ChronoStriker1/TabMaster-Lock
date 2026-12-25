import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

function loadTs(path, dependencies, globals = {}) {
    const source = readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
    const { outputText } = ts.transpileModule(source, { compilerOptions: {
        target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.React, jsxFactory: 'window.SP_REACT.createElement', jsxFragmentFactory: 'Fragment',
    } })
    const exports = {}
    vm.runInNewContext(outputText, {
        exports, Event, EventTarget,
        require: name => {
            assert.ok(name in dependencies, `Unexpected import: ${name}`)
            return dependencies[name]
        },
        ...globals,
    }, { filename: path })
    return exports
}

function controller(call) {
    const { TabLockController } = loadTs('src/lib/controllers/TabLockController.ts', {
        '@decky/api': { call }, './SensitiveCall': { sensitiveCall: call },
    })
    return new TabLockController(() => {})
}

const locked = { configured: true, protected: ['private'], unlocked: [] }
const unlocked = { ...locked, unlocked: ['private'] }

test('locks remain closed until loading succeeds; only protected tabs require a PIN', async () => {
    const locks = controller(async () => locked)
    assert.equal(locks.isLocked('private'), true)
    await locks.load('account-a')
    assert.equal(locks.isLocked('private'), true)
    assert.equal(locks.isLocked('AllGames'), false)
})

test('backend failure cannot reveal content', async () => {
    const locks = controller(async () => { throw new Error('offline') })
    await locks.load('account-a')
    assert.equal(locks.ready, false)
    assert.equal(locks.isLocked('private'), true)
    assert.match(locks.error, /could not load/)
})

test('late verification cannot unlock after relocking', async () => {
    let finish
    const locks = controller(async route => route === 'authenticate_tab'
        ? new Promise(resolve => { finish = resolve }) : locked)
    await locks.load('account-a')
    const auth = locks.authenticate('unlock', 'private', '')
    await locks.lock()
    finish({ ok: true, status: unlocked })
    assert.match(await auth, /Session changed/)
    assert.equal(locks.isLocked('private'), true)
})

test('late status cannot overwrite a new account', async () => {
    let finish
    const locks = controller(async (_route, user) => user === 'account-a'
        ? new Promise(resolve => { finish = resolve }) : { configured: false, protected: [], unlocked: [] })
    const old = locks.load('account-a')
    await locks.load('account-b')
    finish(unlocked)
    await old
    assert.equal(locks.status.configured, false)
})

test('relock hides immediately even while backend request is pending', async () => {
    let finish
    let calls = 0
    const locks = controller(async route => route === 'authenticate_tab'
        ? { ok: true, status: unlocked } : ++calls === 1 ? locked : new Promise(resolve => { finish = resolve }))
    await locks.load('account-a')
    await locks.authenticate('unlock', 'private', '')
    assert.equal(locks.isLocked('private'), false)
    const task = locks.lock()
    assert.equal(locks.isLocked('private'), true)
    finish(locked)
    await task
})

test('opening a game preserves the unlock until a different tab becomes active', async () => {
    const calls = []
    const locks = controller(async (route, _user, tabId) => {
        calls.push([route, tabId])
        if (route === 'authenticate_tab') return { ok: true, status: unlocked }
        return locked
    })
    await locks.load('account-a')
    await locks.authenticate('unlock', 'private', '')
    calls.length = 0

    locks.activateTab('private')
    // The same tab mounts again after its game page closes.
    locks.activateTab('private')
    assert.equal(locks.isLocked('private'), false)
    assert.equal(calls.length, 0)

    locks.activateTab('AllGames')
    assert.equal(locks.isLocked('private'), true)
    assert.deepEqual(calls.at(-1), ['lock_tabs', 'private'])
})

test('a locked TabGuard does not invoke or mount game content', () => {
    const createElement = (type, props, ...children) => ({ type, props, children })
    const { TabGuard, LockedTab } = loadTs('src/components/locks/PinScreen.tsx', {
        '@decky/ui': { GamepadButton: {} },
        react: { useState: () => [0, () => {}], useEffect: () => {}, Fragment: 'fragment' },
        'react-icons/fa': {},
    }, { window: { SP_REACT: { createElement } } })
    let calls = 0
    const locks = { revision: 0, isLocked: () => true }
    const renderContent = () => { calls++; return 'game grid' }
    const element = TabGuard({ locks, id: 'private', title: 'Private', renderContent })
    assert.equal(element.type, LockedTab)
    assert.equal(calls, 0)
    locks.isLocked = () => false
    TabGuard({ locks, id: 'private', title: 'Private', renderContent })
    assert.equal(calls, 1)
})

test('sensitive calls share request IDs without logging PIN arguments or mutating the logger', async () => {
    const logs = []
    const messages = []
    const backend = {
        reqId: 7,
        debug(...args) { logs.push(args) },
        createPromiseResolver() {},
        write(message) { messages.push(message) },
        async call(route, ...args) {
            const id = ++this.reqId
            this.debug('Calling', route, args)
            this.write({ id, route, args })
            return { ok: true }
        },
    }
    const logger = backend.debug
    const { sensitiveCall } = loadTs('src/lib/controllers/SensitiveCall.ts', {}, { window: { DeckyBackend: backend } })
    await sensitiveCall('authenticate_tab', 'account-a', 'unlock', 'private', 'ephemeral-test-input')
    assert.equal(logs.length, 0)
    assert.equal(backend.reqId, 8)
    assert.equal(messages[0].route, 'loader/call_plugin_method')
    assert.equal(backend.debug, logger)
    await backend.call('normal')
    assert.equal(logs.length, 1)
})

test('tab screens report the active tab without relocking during unmount', () => {
    const activeIds = []
    const { TabGuard, LockedTab } = loadTs('src/components/locks/PinScreen.tsx', {
        '@decky/ui': { GamepadButton: {} },
        react: {
            useState: () => [0, () => {}],
            useEffect: setup => { setup() },
            Fragment: 'fragment',
        },
        'react-icons/fa': {},
    }, { window: { SP_REACT: { createElement: () => null } } })
    const locks = {
        revision: 0, events: new EventTarget(), activateTab: id => { activeIds.push(id) },
        ready: true, error: '', isLocked: () => false,
    }

    TabGuard({ locks, id: 'private', title: 'Private', renderContent: () => null })
    LockedTab({ locks, id: 'other', title: 'Other' })
    assert.deepEqual(activeIds, ['private', 'other'])
})

test('Steam resume registration resolves through Decky 4 or legacy exports', () => {
    const manager = { RegisterForNotifyResumeFromSuspend() {} }
    const lookup = matches => [{ RegisterForNotifyResumeFromSuspend: true }, manager].find(matches)
    for (const ui of [
        { findVar: lookup, findModuleExport: () => assert.fail('unexpected fallback') },
        { findVar: () => undefined, findModuleExport: lookup },
        { findModuleExport: lookup },
    ]) {
        const finder = loadTs('src/lib/findSteamExport.ts', { '@decky/ui': ui })
        const { sleepManager } = loadTs('src/lib/SleepManager.ts', { './findSteamExport': finder })
        assert.equal(sleepManager, manager)
    }
})

test('Steam collection dialog and sorting hook match both bundle quote styles', () => {
    for (const quote of ['"', '`']) {
        let called = false
        const dialog = () => { called = true }
        dialog.toString = () => `function dialog(){translate(${quote}#GameAction_NewCollectionDialogTitle${quote})}`
        const sorting = () => {}
        sorting.toString = () => `function sort(){setItem(${quote}AppGridDisplaySettings${quote},v);return {showSortingContextMenu}}`
        const finder = { findSteamExport: matches => [null, {}, sorting, dialog].find(matches) }
        const { useSortingHook } = loadTs('src/hooks/useSortingHook.tsx', { '../lib/findSteamExport': finder })
        assert.equal(useSortingHook, sorting)
        const { showAddCollectionModal } = loadTs('src/components/modals/AddCollectionModal.tsx',
            { '../../lib/findSteamExport': finder }, { window: {} })
        showAddCollectionModal([])
        assert.equal(called, true)
    }
})

test('compiled filters evaluate O(1) lookups accurately and handle invalid regex and missing app fields safely', () => {
    const friendSets = new Map([
        [100, new Set([1, 2])],
        [200, new Set([2, 3])],
    ])
    const favoriteCollection = { apps: new Map([[1, { appid: 1 }], [3, { appid: 3 }]]), allApps: [] }
    const sharedCollection = { apps: new Map([[2, { appid: 2 }]]), allApps: [] }
    const stubIcon = () => null
    const iconsProxy = new Proxy({}, { get: () => stubIcon })

    const { Filter, isValidParams } = loadTs('src/components/filters/Filters.tsx', {
        '../../steamStores': {
            steamStores: {
                collectionStore: {
                    GetCollection: id => (id === 'favorite' ? favoriteCollection : undefined),
                    sharedLibrariesCollections: [sharedCollection],
                },
            },
        },
        'react-icons/lib': {},
        'react-icons/fa': iconsProxy,
        'react-icons/io5': iconsProxy,
        'react-icons/si': iconsProxy,
        'react-icons/fa6': iconsProxy,
        'react-icons/bs': iconsProxy,
        'react-icons/lu': iconsProxy,
        'react-icons/md': iconsProxy,
        '@cebbinghaus/microsdeck': {},
        '@lib': {
            MicroSDeckInterop: { isInstallOk: () => false },
            PluginController: { getFriendOwnedGamesSet: id => friendSets.get(id) },
        },
        './SteamFeatures': { getSteamFeatureLabel: () => 'Feature' },
        '@utils': { trans_string: (_k, v) => v },
        '../../state/settings/SettingsManager': {
            SettingsManager: {
                getLocalCollections: () => ({ lc1: { name: 'Cozy', apps: [1, 3] } }),
            },
        },
        '@types': { SdCardParamType: { ANY: 0, INSTALLED: 1 } },
    }, {
        window: {},
        appAchievementProgressCache: {
            GetAchievementProgress: id => (id === 1 ? 80 : 10),
            m_achievementProgress: { mapCache: new Map([[1, { unlocked: 12 }]]) },
        },
        installFolderStore: {
            AllInstallFolders: [{ strDriveName: '/deck', bIsMounted: true, vecApps: [{ nAppID: 2 }] }],
        },
    })

    const app1 = { appid: 1, display_name: 'Hades', installed: true, store_tag: [10], rt_last_time_played: 1700000000, size_on_disk: String(20 * 1024 ** 3) }
    const app2 = { appid: 2, display_name: 'Portal 2', installed: false, store_tag: undefined, rt_last_time_played: 0, size_on_disk: String(5 * 1024 ** 3) }
    const app3 = { appid: 3, display_name: 'Celeste', installed: true, store_tag: [10, 20], rt_last_time_played: 0 }

    // Invalid regex does not throw and is rejected by isValidParams
    assert.equal(isValidParams({ type: 'regex', inverted: false, params: { regex: '[unclosed' } }), false)
    assert.equal(isValidParams({ type: 'regex', inverted: false, params: { regex: '^Portal' } }), true)
    assert.equal(Filter.compile({ type: 'regex', inverted: false, params: { regex: '[unclosed' } }, {})(app1), false)
    assert.equal(Filter.compile({ type: 'regex', inverted: true, params: { regex: '[unclosed' } }, {})(app1), true)

    // Valid regex matches cleanly
    const portalPred = Filter.compile({ type: 'regex', inverted: false, params: { regex: '^Portal' } }, {})
    assert.equal(portalPred(app1), false)
    assert.equal(portalPred(app2), true)

    // Collection & missing collection
    assert.equal(Filter.compile({ type: 'collection', inverted: false, params: { id: 'favorite', name: 'Fav' } }, {})(app1), true)
    assert.equal(Filter.compile({ type: 'collection', inverted: false, params: { id: 'favorite', name: 'Fav' } }, {})(app2), false)
    assert.equal(Filter.compile({ type: 'collection', inverted: false, params: { id: 'missing', name: 'X' } }, {})(app1), false)

    // Friends AND / OR via Set index
    const bothFriends = Filter.compile({ type: 'friends', inverted: false, params: { friends: [100, 200], mode: 'and' } }, {})
    assert.equal(bothFriends(app1), false)
    assert.equal(bothFriends(app2), true)
    const eitherFriend = Filter.compile({ type: 'friends', inverted: false, params: { friends: [100, 200], mode: 'or' } }, {})
    assert.equal(eitherFriend(app1), true)
    assert.equal(eitherFriend(app3), true)

    // Tags with overrides and undefined store_tag
    const tagPred = Filter.compile({ type: 'tags', inverted: false, params: { tags: [10], mode: 'and' } }, { 1: { 10: false }, 2: { 10: true } })
    assert.equal(tagPred(app1), false)
    assert.equal(tagPred(app2), true)
    assert.equal(tagPred(app3), true)

    // Last played unknown date works (rt_last_time_played === 0)
    const unknownPlayed = Filter.compile({ type: 'last played', inverted: false, params: { isUnknown: true, condition: 'above' } }, {})
    assert.equal(unknownPlayed(app1), false)
    assert.equal(unknownPlayed(app2), true)

    // Achievements count mode does not crash when app has no cache entry
    const achCount = Filter.compile({ type: 'achievements', inverted: false, params: { threshold: 5, thresholdType: 'count', condition: 'above' } }, {})
    assert.equal(achCount(app1), true)
    assert.equal(achCount(app2), false)

    // Family sharing, install folder, local collection, and merge group
    assert.equal(Filter.compile({ type: 'family sharing', inverted: false, params: { isFamilyShared: true } }, {})(app2), true)
    assert.equal(Filter.compile({ type: 'install folder', inverted: false, params: { driveName: '/deck' } }, {})(app2), true)
    assert.equal(Filter.compile({ type: 'local collection', inverted: false, params: { id: 'lc1', name: 'Cozy' } }, {})(app3), true)
    const merged = Filter.compileGroup([
        { type: 'installed', inverted: false, params: { installed: true } },
        { type: 'local collection', inverted: false, params: { id: 'lc1', name: 'Cozy' } },
    ], 'and', {})
    assert.equal(merged(app1), true)
    assert.equal(merged(app2), false)
    assert.equal(merged(app3), true)
})

test('AppContextMenuPatch patches inner prototype once instead of stacking patches on every open', () => {
    const patchEvents = []
    function afterPatch(obj, prop, handler) {
        const orig = obj[prop]
        const patch = {
            hasUnpatched: false,
            unpatch() {
                assert.equal(patch.hasUnpatched, false, 'double unpatch must not happen')
                patch.hasUnpatched = true
                obj[prop] = orig
            },
        }
        obj[prop] = function (...args) {
            const ret = orig.apply(this, args)
            return handler.call(this, args, ret)
        }
        patchEvents.push(prop)
        return patch
    }

    class InnerMenu {
        render() { return { props: { children: [[]] } } }
        shouldComponentUpdate() { return false }
    }
    const InnerComponent = () => ({ type: InnerMenu })
    class FakeLibraryContextMenu {
        render() { return { type: InnerComponent, props: { children: [] }, _owner: { pendingProps: { overview: { appid: 42 } } } } }
    }
    FakeLibraryContextMenu.toString = () => 'class X { GetCollectionManagementActions() {} }'

    const { patchAppContextMenu } = loadTs('src/patches/AppContextMenuPatch.tsx', {
        '@decky/ui': { afterPatch, findInReactTree: () => null, findInTree: () => null, MenuGroup: 'mg', MenuItem: 'mi' },
        'react-icons/fa6': { FaCheck: 'check' },
        '@state': { SettingsManager: { getLocalCollections: () => ({}) } },
        '@lib': { LogController: { raiseError: msg => assert.fail(msg) } },
        '../lib/findSteamExport': { findSteamExport: matches => (matches(FakeLibraryContextMenu) ? FakeLibraryContextMenu : undefined) },
        '@utils': { trans_string: (_k, v) => v },
        '../components/modals/LocalCollectionModals': { showCreateLocalCollectionModal: () => {} },
    }, { window: { SP_REACT: { createElement: () => null } } })

    const patches = patchAppContextMenu()
    const instance = new FakeLibraryContextMenu()
    const outer1 = instance.render()
    // Render inner component multiple times (simulating opening many game context menus)
    outer1.type()
    outer1.type()
    outer1.type()

    assert.equal(patches.extras.length, 2)
    patches.unpatch()
    // Calling unpatch again is safe and idempotent
    patches.unpatch()
})

test('MicroSDeckInterop fast-paths when MicroSDeck is not installed and unsubscribes on dismount', async () => {
    const added = []
    const removed = []
    let sleepCalls = 0
    const { MicroSDeckInterop } = loadTs('src/lib/controllers/MicroSDeckInterop.ts', {
        '@decky/ui': { sleep: async () => { sleepCalls++ } },
        './LogController': { LogController: { log: () => {} } },
        '@cebbinghaus/microsdeck/package.json': { version: '0.11.0' },
    }, {
        window: {},
        DeckyPluginLoader: { plugins: [{ name: 'TabMaster Lock' }], pluginReloadQueue: [] },
    })

    const found = await MicroSDeckInterop.waitForLoad()
    assert.equal(found, false)
    assert.equal(sleepCalls, 0)

    const bus = {
        addEventListener: (ev, fn) => added.push([ev, fn]),
        removeEventListener: (ev, fn) => removed.push([ev, fn]),
    }
    const { MicroSDeckInterop: Interop2 } = loadTs('src/lib/controllers/MicroSDeckInterop.ts', {
        '@decky/ui': { sleep: async () => {} },
        './LogController': { LogController: { log: () => {} } },
        '@cebbinghaus/microsdeck/package.json': { version: '0.11.0' },
    }, {
        window: { MicroSDeck: { Version: '0.11.0', eventBus: bus } },
    })
    const handler = () => {}
    Interop2.initEventHandlers({ change: handler })
    assert.equal(added.length, 1)
    Interop2.unsubscribeFromEvents()
    assert.equal(removed.length, 1)
    assert.equal(removed[0][1], handler)
})

test('GamepadUIAudio and mobx reaction fail safely without crashing when exports are absent', () => {
    const { getGamepadUIAudio } = loadTs('src/lib/GamepadUIAudio.ts', {
        './findSteamExport': { findSteamExport: () => undefined },
    })
    assert.equal(getGamepadUIAudio(), undefined)

    let raised = 0
    const { reaction } = loadTs('src/lib/mobx.ts', {
        './findSteamExport': { findSteamExport: () => undefined },
        './controllers/LogController': { LogController: { raiseError: () => { raised++ } } },
    })
    const disposer = reaction(() => 1, () => {})
    assert.equal(typeof disposer, 'function')
    disposer()
    assert.equal(raised, 1)
})

test('updateTabCollection skips Steam Save when collection apps are unchanged', async () => {
    let saves = 0
    const existing = {
        displayName: 'Favorites (TabMaster)',
        apps: new Map([[1, { appid: 1 }], [2, { appid: 2 }]]),
        AddApps: () => assert.fail('unexpected AddApps'),
        RemoveApps: () => assert.fail('unexpected RemoveApps'),
        Save: async () => { saves++ },
    }
    const { updateTabCollection } = loadTs('src/utils/collectionStoreHelpers.ts', {
        '../steamStores': {
            steamStores: {
                collectionStore: { GetUserCollectionsByName: () => [existing] },
            },
        },
    })

    await updateTabCollection('Favorites', 'Favorites', [{ appid: 1 }, { appid: 2 }])
    assert.equal(saves, 0)
})

test('stealth mode hides locked tabs, unlocks from plugin without re-prompting, and relocks on leaving the tab', async () => {
    const stealthLocked = {
        configured: true,
        protected: ['secret'],
        unlocked: [],
        settings: { hideLockedTabs: true, hideProtectedGames: true, lockOnGameLaunch: false, lockOnGameExit: false, autoLockMinutes: 0, parentalMode: false },
        parentalUnlocked: false,
    }
    const stealthUnlocked = { ...stealthLocked, unlocked: ['secret'] }
    const calls = []
    const locks = controller(async (route, _user, tabId) => {
        calls.push([route, tabId])
        if (route === 'authenticate_tab') return { ok: true, status: stealthUnlocked }
        return stealthLocked
    })

    await locks.load('account-a')
    assert.equal(locks.isHiddenFromLibrary('secret'), true)
    assert.equal(locks.isHiddenFromLibrary('AllGames'), false)

    // Unlock from plugin QAM
    await locks.authenticate('unlock', 'secret', '')
    assert.equal(locks.isLocked('secret'), false)
    assert.equal(locks.isHiddenFromLibrary('secret'), false)

    // Tabbing across non-locked tabs on the way to 'secret' keeps it unlocked until visited
    locks.activateTab('AllGames')
    locks.activateTab('Installed')
    assert.equal(locks.isLocked('secret'), false)

    // Reaching 'secret' and viewing a game page inside it keeps it unlocked
    locks.activateTab('secret')
    locks.activateTab('secret')
    assert.equal(locks.isLocked('secret'), false)

    // Switching away to a non-locked tab immediately locks & re-hides 'secret'
    locks.activateTab('AllGames')
    assert.equal(locks.isLocked('secret'), true)
    assert.equal(locks.isHiddenFromLibrary('secret'), true)
})

for (const hideLockedTabs of [false, true]) {
    test(`switching tabs can leave a protected tab unlocked with hideLockedTabs=${hideLockedTabs}`, async () => {
        const settings = { hideLockedTabs, lockOnTabSwitch: false, lockOnGameExit: true }
        const locks = controller(async route => route === 'authenticate_tab'
            ? { ok: true, status: { ...unlocked, settings } }
            : { ...locked, settings })
        await locks.load('account-a')
        await locks.authenticate('unlock', 'private', '')
        locks.activateTab('private')
        locks.activateTab('AllGames')
        locks.activateTab('Installed')
        locks.activateTab('private')
        assert.equal(locks.isLocked('private'), false)
        assert.equal(locks.isHiddenFromLibrary('private'), false)
        locks.onGameExited()
        assert.equal(locks.isLocked('private'), true)
    })
}

for (const [lockOnGameLaunch, lockOnGameExit] of [[false, false], [true, false], [false, true], [true, true]]) {
    test(`hidden tabs respect launch=${lockOnGameLaunch} and exit=${lockOnGameExit} independently`, async () => {
        const settings = { hideLockedTabs: true, lockOnGameLaunch, lockOnGameExit }
        const locks = controller(async route => {
            if (route === 'authenticate_tab') return { ok: true, status: { ...unlocked, settings } }
            return { ...locked, settings }
        })
        await locks.load('account-a')
        await locks.authenticate('unlock', 'private', '')
        assert.equal(locks.isHiddenFromLibrary('private'), false)
        locks.onGameLaunched()
        assert.equal(locks.isHiddenFromLibrary('private'), lockOnGameLaunch)

        if (lockOnGameLaunch) await locks.authenticate('unlock', 'private', '')
        assert.equal(locks.isHiddenFromLibrary('private'), false)
        locks.onGameExited()
        assert.equal(locks.isHiddenFromLibrary('private'), lockOnGameExit)
    })
}

test('parental mode, game exit relock, and createFilteredCollectionView work cleanly', async () => {
    const status = {
        configured: true,
        protected: ['secret'],
        unlocked: ['secret'],
        settings: { hideLockedTabs: false, hideProtectedGames: true, lockOnGameLaunch: false, lockOnGameExit: true, autoLockMinutes: 0, parentalMode: true },
        parentalUnlocked: false,
    }
    const locks = controller(async route => (route === 'authenticate_tab' ? { ok: true, status: { ...status, parentalUnlocked: true } } : status))
    await locks.load('account-a')

    assert.equal(locks.isParentalLocked(), true)
    await locks.authenticate('parental', '', '')
    assert.equal(locks.isParentalLocked(), false)

    // Game exit relocks unlocked tabs and resets parental session when lockOnGameExit is enabled
    locks.onGameExited()
    assert.equal(locks.isLocked('secret'), true)
    assert.equal(locks.isParentalLocked(), true)

    // Filtered collection view hides locked app IDs without mutating original collection
    const { createFilteredCollectionView } = loadTs('src/utils/collectionStoreHelpers.ts', {
        '../steamStores': { steamStores: {} },
    })
    const origApps = [{ appid: 1 }, { appid: 2 }, { appid: 3 }]
    const origCol = { allApps: origApps, visibleApps: origApps, apps: new Map(origApps.map(a => [a.appid, a])) }
    const filtered = createFilteredCollectionView(origCol, new Set([2]))
    assert.deepEqual(filtered.allApps.map(a => a.appid), [1, 3])
    assert.equal(filtered.GetAppCountWithToolsFilter(null), 2)
    assert.equal(origCol.allApps.length, 3)
})

test('case-insensitive regex and recent playtime filters compile and evaluate accurately', () => {
    const stubIcon = () => null
    const iconsProxy = new Proxy({}, { get: () => stubIcon })
    const { Filter } = loadTs('src/components/filters/Filters.tsx', {
        '../../steamStores': { steamStores: { collectionStore: {} } },
        'react-icons/lib': {},
        'react-icons/fa': iconsProxy,
        'react-icons/io5': iconsProxy,
        'react-icons/si': iconsProxy,
        'react-icons/fa6': iconsProxy,
        'react-icons/bs': iconsProxy,
        'react-icons/lu': iconsProxy,
        'react-icons/md': iconsProxy,
        '@cebbinghaus/microsdeck': {},
        '@lib': { MicroSDeckInterop: { isInstallOk: () => false }, PluginController: {} },
        './SteamFeatures': { getSteamFeatureLabel: () => 'Feature' },
        '@utils': { trans_string: (_k, v) => v },
        '../../state/settings/SettingsManager': { SettingsManager: { getLocalCollections: () => ({}) } },
        '@types': { SdCardParamType: { ANY: 0, INSTALLED: 1 } },
    }, { window: {} })

    const app = { appid: 10, display_name: 'Hades II', minutes_playtime_last_two_weeks: 150 }
    const unplayed = { appid: 11, display_name: 'hades', minutes_playtime_last_two_weeks: 0 }

    const caseSensitive = Filter.compile({ type: 'regex', inverted: false, params: { regex: 'HADES', caseInsensitive: false } }, {})
    const caseInsensitive = Filter.compile({ type: 'regex', inverted: false, params: { regex: 'HADES', caseInsensitive: true } }, {})
    assert.equal(caseSensitive(app), false)
    assert.equal(caseInsensitive(app), true)
    assert.equal(caseInsensitive(unplayed), true)

    const recent2h = Filter.compile({ type: 'recent playtime', inverted: false, params: { timeThreshold: 2, condition: 'above', units: 'hours' } }, {})
    assert.equal(recent2h(app), true)
    assert.equal(recent2h(unplayed), false)
})

test('Back offers to save lock settings and reopening shows the PIN-confirmed choices', async () => {
    let saved
    const locks = controller(async (route, user, action, tab, pin, newPin, settings) => {
        if (route === 'lock_tabs') return { ...locked, settings: saved }
        assert.equal(action, 'settings')
        saved = settings
        return { ok: true, status: { ...locked, settings } }
    })
    await locks.load('account-a')
    let modal, request, index
    const state = []
    const { showTabLockSettings } = loadTs('src/components/locks/TabLockSettingsModal.tsx', {
        '@decky/ui': { showModal: element => { modal = element } },
        react: { useState(initial) {
            const i = index++
            if (!(i in state)) state[i] = typeof initial === 'function' ? initial() : initial
            return [state[i], value => { state[i] = typeof value === 'function' ? value(state[i]) : value }]
        } },
        '../generic/DestructiveModal': {},
        './PinScreen': { useTabLocks() {}, showTabPin: (...args) => { request = args } },
    }, { window: { SP_REACT: { createElement: (type, props, ...children) => ({ type, props, children }) } } })
    const render = () => {
        index = 0
        return modal.type({ ...modal.props, closeModal: () => { state.length = 0 } })
    }
    const field = label => render().children[0].children.find(item => item.props.label === label).props
    showTabLockSettings(locks)
    field('Hide locked tabs from Library').onChange(true)
    assert.equal(field('Lock when switching tabs').checked, true)
    field('Lock when switching tabs').onChange(false)
    field('Lock when exiting a game').onChange(true)
    field('Auto-lock after inactivity').onChange({ data: 15 })
    render().props.onCancel()
    assert.equal(render().props.strTitle, 'Save changes to tab locks?')
    assert.equal(saved, undefined)
    render().props.onOK()
    const [, action, tab, , options] = request
    assert.equal(await locks.authenticate(action, tab, '', undefined, options.lockSettings), null)
    options.onSuccess()
    await locks.load('account-a')
    showTabLockSettings(locks)
    assert.equal(field('Hide locked tabs from Library').checked, true)
    assert.equal(field('Lock when launching a game').checked, false)
    assert.ok(!field('Lock when launching a game').disabled)
    assert.equal(field('Lock when switching tabs').checked, false)
    assert.equal(field('Lock when exiting a game').checked, true)
    assert.equal(field('Auto-lock after inactivity').selectedOption, 15)
    assert.equal(render().props.bOKDisabled, true)
})

test('Library tab bar omits hidden titles until plugin unlock, including when every tab is locked', async () => {
    const settings = { hideLockedTabs: true }
    const locks = controller(async route => route === 'authenticate_tab'
        ? { ok: true, status: { ...unlocked, settings } }
        : { ...locked, settings })
    await locks.load('account-a')
    const visibleTabsList = [{ id: 'AllGames', title: 'All Games' }, { id: 'private', title: 'Private' }]
    const manager = {
        locks, hasSettingsLoaded: true, getTabs: () => ({ visibleTabsList }), getLockedHiddenAppIds: () => null,
    }
    const hooks = { useMemo: fn => fn() }
    const react = {
        createElement: (type, props) => ({ type, props }),
        __SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED: { ReactCurrentDispatcher: { current: hooks } },
    }
    const { patchLibrary } = loadTs('src/patches/LibraryPatch.tsx', {
        '@decky/ui': {
            afterPatch(target, key, fn) {
                const original = target[key]
                target[key] = (...args) => fn(args, original(...args))
            },
            replacePatch(target, key, fn) { target[key] = (...args) => fn(args) },
            wrapReactType() {},
            findInReactTree: () => ({ type: 'grid' }),
        },
        react: { useRef: current => ({ current }), useState: () => [0], useEffect() {} },
        '@lib': { MicroSDeckInterop: { isInstallOk: () => false } },
        '@utils': { addPatch: (path, patch) => patch },
        '../components/context-menus/LibraryMenu': {},
        '../components/locks/PinScreen': { useTabLocks: value => value },
    }, { window: { SP_REACT: react } })
    const original = visibleTabsList.map(tab => ({ ...tab, content: { type: {} } }))
    const memo = { type: () => hooks.useMemo(() => original, [{ Matches() {} }]) }
    const route = patchLibrary(manager)({ children: { type: () => ({ type: () => ({ type: memo }) }) } })
    const inner = route.children.type().type()
    const titles = () => Array.from(inner.type.type(), tab => tab.title)
    assert.deepEqual(titles(), ['All Games'])
    assert.equal(visibleTabsList.length, 2)
    await locks.authenticate('unlock', 'private', '')
    assert.deepEqual(titles(), ['All Games', 'Private'])
    await locks.lock()
    assert.deepEqual(titles(), ['All Games'])
    visibleTabsList.shift()
    assert.deepEqual(titles(), ['Library'])
})

test('days-ago date filters use local calendar midnight across time zones and DST changes', () => {
    const script = `
        import assert from 'node:assert/strict'
        import { readFileSync } from 'node:fs'
        import vm from 'node:vm'
        import ts from 'typescript'

        const cases = JSON.parse(process.env.CASES)
        const source = readFileSync('src/components/filters/Filters.tsx', 'utf8')
        const { outputText } = ts.transpileModule(source, { compilerOptions: {
            target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS,
            jsx: ts.JsxEmit.React, jsxFactory: 'window.SP_REACT.createElement', jsxFragmentFactory: 'Fragment',
        } })
        const RealDate = Date
        let nowMs = 0
        class FakeDate extends RealDate {
            constructor(...args) {
                if (args.length === 0) super(nowMs)
                else super(...args)
            }
            static now() { return nowMs }
        }
        const stubIcon = () => null
        const iconsProxy = new Proxy({}, { get: () => stubIcon })
        const exports = {}
        vm.runInNewContext(outputText, {
            exports,
            Date: FakeDate,
            window: {},
            require: name => {
                const deps = {
                    '../../steamStores': { steamStores: { collectionStore: {} } },
                    'react-icons/lib': {},
                    'react-icons/fa': iconsProxy,
                    'react-icons/io5': iconsProxy,
                    'react-icons/si': iconsProxy,
                    'react-icons/fa6': iconsProxy,
                    'react-icons/bs': iconsProxy,
                    'react-icons/lu': iconsProxy,
                    'react-icons/md': iconsProxy,
                    '@cebbinghaus/microsdeck': {},
                    '@lib': { MicroSDeckInterop: { isInstallOk: () => false }, PluginController: {} },
                    './SteamFeatures': { getSteamFeatureLabel: () => 'Feature' },
                    '@utils': { trans_string: (_k, v) => v },
                    '../../state/settings/SettingsManager': { SettingsManager: { getLocalCollections: () => ({}) } },
                    '@types': { SdCardParamType: { ANY: 0, INSTALLED: 1 } },
                }
                return deps[name]
            },
        }, { filename: 'src/components/filters/Filters.tsx' })

        for (const item of cases) {
            nowMs = RealDate.parse(item.nowIso)
            const pred = exports.Filter.compile(
                { type: 'last played', inverted: false, params: { condition: item.condition, daysAgo: item.daysAgo } },
                {}
            )
            for (const check of item.checks) {
                const rt = Math.floor(RealDate.parse(check.playedIso) / 1000)
                assert.equal(
                    pred({ appid: 1, rt_last_time_played: rt }),
                    check.expected,
                    item.name + ' / ' + check.playedIso
                )
            }
        }
    `

    const runTz = (tz, cases) => {
        execFileSync(process.execPath, ['--input-type=module', '-e', script], {
            env: { ...process.env, TZ: tz, CASES: JSON.stringify(cases) },
            stdio: 'pipe',
        })
    }

    runTz('America/New_York', [
        {
            name: 'UTC-5 evening Dec 24 above daysAgo=0',
            nowIso: '2026-12-25T01:00:00Z',
            condition: 'above',
            daysAgo: 0,
            checks: [
                { playedIso: '2026-12-24T04:59:59Z', expected: false },
                { playedIso: '2026-12-24T05:00:00Z', expected: true },
                { playedIso: '2026-12-25T00:00:00Z', expected: true },
            ],
        },
        {
            name: 'UTC-5 evening Dec 24 below daysAgo=0',
            nowIso: '2026-12-25T01:00:00Z',
            condition: 'below',
            daysAgo: 0,
            checks: [
                { playedIso: '2026-12-25T04:59:59Z', expected: true },
                { playedIso: '2026-12-25T05:00:00Z', expected: false },
            ],
        },
        {
            name: 'DST spring forward Mar 8 evening above daysAgo=0',
            nowIso: '2026-03-09T02:00:00Z',
            condition: 'above',
            daysAgo: 0,
            checks: [
                { playedIso: '2026-03-08T04:59:59Z', expected: false },
                { playedIso: '2026-03-08T05:00:00Z', expected: true },
            ],
        },
        {
            name: 'DST spring forward Mar 8 evening below daysAgo=0',
            nowIso: '2026-03-09T02:00:00Z',
            condition: 'below',
            daysAgo: 0,
            checks: [
                { playedIso: '2026-03-09T03:59:59Z', expected: true },
                { playedIso: '2026-03-09T04:00:00Z', expected: false },
            ],
        },
        {
            name: 'DST spring forward Mar 8 evening above daysAgo=1',
            nowIso: '2026-03-09T02:00:00Z',
            condition: 'above',
            daysAgo: 1,
            checks: [
                { playedIso: '2026-03-07T04:59:59Z', expected: false },
                { playedIso: '2026-03-07T05:00:00Z', expected: true },
            ],
        },
        {
            name: 'DST fall back Nov 1 evening above daysAgo=0',
            nowIso: '2026-11-02T03:00:00Z',
            condition: 'above',
            daysAgo: 0,
            checks: [
                { playedIso: '2026-11-01T03:59:59Z', expected: false },
                { playedIso: '2026-11-01T04:00:00Z', expected: true },
            ],
        },
        {
            name: 'DST fall back Nov 1 evening below daysAgo=0',
            nowIso: '2026-11-02T03:00:00Z',
            condition: 'below',
            daysAgo: 0,
            checks: [
                { playedIso: '2026-11-02T04:59:59Z', expected: true },
                { playedIso: '2026-11-02T05:00:00Z', expected: false },
            ],
        },
    ])

    runTz('Asia/Tokyo', [
        {
            name: 'UTC+9 early morning Dec 25 above daysAgo=0',
            nowIso: '2026-12-24T17:00:00Z',
            condition: 'above',
            daysAgo: 0,
            checks: [
                { playedIso: '2026-12-24T14:59:59Z', expected: false },
                { playedIso: '2026-12-24T15:00:00Z', expected: true },
            ],
        },
        {
            name: 'UTC+9 early morning Dec 25 below daysAgo=0',
            nowIso: '2026-12-24T17:00:00Z',
            condition: 'below',
            daysAgo: 0,
            checks: [
                { playedIso: '2026-12-25T14:59:59Z', expected: true },
                { playedIso: '2026-12-25T15:00:00Z', expected: false },
            ],
        },
    ])
})

test('install folder filter options preserve bIsDefaultFolder so the default folder shows a star icon', () => {
    const FaStar = () => 'star'
    const FaFolder = () => 'folder'
    const stub = () => null
    const iconsProxy = new Proxy({ FaStar, FaFolder }, { get: (t, p) => (p in t ? t[p] : stub) })
    const createElement = (type, props, ...children) => ({ type, props, children })

    const { FilterOptions } = loadTs('src/components/filters/FilterOptions.tsx', {
        '../../steamStores': { steamStores: { collectionStore: {} } },
        '@decky/ui': {
            ButtonItem: stub, Dropdown: stub, Field: stub, Focusable: stub,
            TextField: stub, ToggleField: stub, showModal: stub,
        },
        react: { Fragment: 'fragment', useState: v => [v, stub], useMemo: fn => fn() },
        'react-icons/fa6': iconsProxy,
        'react-icons/fa': iconsProxy,
        'react-icons/md': iconsProxy,
        'react-icons/io5': iconsProxy,
        'react-icons/lib': {},
        './Filters': {
            compatCategoryToLabel: stub,
            steamFrameCompatCategoryToLabel: stub,
            steamMachineCompatCategoryToLabel: stub,
            steamOSCompatCategoryToLabel: stub,
        },
        '@state': { SettingsManager: {}, TabMasterContextProvider: stub, useTabMasterContext: stub },
        '../multi-selects/ModeMultiSelect': { ModeMultiSelect: stub },
        '../modals/EditMergeFilterModal': { EditMergeFilterModal: stub },
        '../multi-selects/MultiSelect': { MultiSelect: stub },
        './FilterPreview': { FilterPreview: stub },
        '../generic/Slider': { Slider: stub },
        './SteamFeatures': { getSteamFeatureLabel: stub, STEAM_FEATURES_TO_RENDER: [] },
        '@lib': { MicroSDeckInterop: { isInstallOk: () => false } },
        '../modals/ListSearchModal': { ListSearchDropdown: stub },
        '@utils': {
            trans_string: (_k, v) => v,
            getLogicalMode: stub,
            getReviewScoreFilterLabel: stub,
            getLeastMostThresholdOptions: stub,
            getTimeOptions: stub,
            getTimePlayed: stub,
            getAchievementDisplayData: stub,
            getAchievementOptions: stub,
            getSizeOnDiskDisplayData: stub,
            getAppIconType: stub,
            getAllOverviewsFromTypes: stub,
        },
        '@types': { SdCardParamType: { ANY: 0, INSTALLED: 1 } },
        './utils/DateFilterOptions': { DateFilterOptions: stub },
    }, {
        window: { SP_REACT: { createElement } },
        installFolderStore: {
            AllInstallFolders: [
                { strDriveName: '/home/deck/.local/share/Steam', strUserLabel: 'Internal Drive', bIsDefaultFolder: true },
                { strDriveName: '/run/media/mmcblk0p1', strUserLabel: 'SD Card', bIsDefaultFolder: false },
            ],
        },
    })

    const filter = { type: 'install folder', inverted: false, params: { driveName: '/home/deck/.local/share/Steam' } }
    const outer = FilterOptions({
        index: 0,
        filter,
        containingGroupFilters: [filter],
        setContainingGroupFilters: () => {},
    })
    const field = outer.type(outer.props)
    const dropdown = field.props.description
    const { rgOptions, determineEntryIcon } = dropdown.props

    assert.equal(rgOptions.length, 2)
    assert.equal(determineEntryIcon(rgOptions[0]), FaStar)
    assert.equal(determineEntryIcon(rgOptions[1]), FaFolder)
})

test('parental-only unlocked session relocks on game exit and game launch when enabled', async () => {
    const settings = {
        hideLockedTabs: false,
        hideProtectedGames: false,
        lockOnTabSwitch: true,
        lockOnGameLaunch: true,
        lockOnGameExit: true,
        autoLockMinutes: 0,
        parentalMode: true,
    }
    const baseLocked = {
        configured: true,
        protected: ['secret'],
        unlocked: [],
        settings,
        parentalUnlocked: false,
    }
    const locks = controller(async route =>
        route === 'authenticate_tab'
            ? { ok: true, status: { ...baseLocked, parentalUnlocked: true } }
            : baseLocked
    )
    await locks.load('account-a')
    assert.equal(locks.isParentalLocked(), true)

    await locks.authenticate('parental', '', '')
    assert.equal(locks.isParentalLocked(), false)
    assert.equal(locks.status.unlocked.length, 0)

    locks.onGameExited()
    assert.equal(locks.isParentalLocked(), true)

    await locks.authenticate('parental', '', '')
    assert.equal(locks.isParentalLocked(), false)

    locks.onGameLaunched()
    assert.equal(locks.isParentalLocked(), true)
})

test('hiding locked tabs games also hides games from GreatOnMachine, GreatOnFrame, and SteamOSCompatible', async () => {
    const settings = { hideProtectedGames: true }
    const protectedTabs = ['SteamOSCompatible', 'GreatOnMachine', 'GreatOnFrame']
    const locks = controller(async (_route, _user, action, tabId) => {
        if (action === 'unlock') {
            return { ok: true, status: { configured: true, protected: protectedTabs, unlocked: [tabId], settings } }
        }
        return { configured: true, protected: protectedTabs, unlocked: [], settings }
    })
    await locks.load('account-a')

    const stub = () => null
    const { TabMasterManager } = loadTs('src/state/tab-master/TabMasterManager.tsx', {
        '../../steamStores': { steamStores: { collectionStore: { GetCollection: () => undefined } } },
        '../../components/modals/EditTabModal': {},
        '../../components/filters/Filters': { Filter: {} },
        '../CustomTabContainer': { CustomTabContainer: class {} },
        '../../lib/controllers/TabLockController': { TabLockController: class {} },
        '@utils': {
            generateId: stub,
            getDefaultTabsSettings: () => ({}),
            getNonBigIntUserId: stub,
            isCustomTabContainer: () => false,
        },
        '../../presets/presets': { getPreset: stub },
        '../TabProfileManager': { TabProfileManager: class {} },
        '../../constants': { AUTO_BACKUP_NAME: 'auto' },
        '@lib': {
            reaction: () => stub,
            TabErrorController: {},
            MicroSDeckInterop: { initEventHandlers: stub },
            LogController: { raiseError: stub },
            PythonInterop: {},
        },
        '@types': {},
        '@state': { SettingsManager: {} },
    })

    const visibleTabsList = [
        { id: 'AllGames', title: 'All Games' },
        { id: 'SteamOSCompatible', title: 'SteamOS Compatible' },
        { id: 'GreatOnMachine', title: 'Great On Machine' },
        { id: 'GreatOnFrame', title: 'Great On Frame' },
    ]
    const manager = Object.create(TabMasterManager.prototype)
    manager.locks = locks
    manager.hasLoaded = true
    manager.revision = 1
    manager.tabsMap = new Map(visibleTabsList.map(tab => [tab.id, tab]))
    manager.getTabs = () => ({ visibleTabsList })

    const { createFilteredCollectionView } = loadTs('src/utils/collectionStoreHelpers.ts', {
        '../steamStores': { steamStores: {} },
    })
    const TabAppGrid = () => null
    TabAppGrid.toString = () => 'function TabAppGrid(){ return "Library_FilteredByHeader" }'
    const makeCollection = appIds => {
        const apps = appIds.map(appid => ({ appid }))
        return { allApps: apps, visibleApps: apps, apps: new Map(apps.map(a => [a.appid, a])) }
    }
    const makeTab = (id, title, appIds) => ({
        id,
        title,
        content: { type: TabAppGrid, props: { collection: makeCollection(appIds) } },
    })

    const hooks = { useMemo: fn => fn() }
    const react = {
        createElement: (type, props) => ({ type, props }),
        __SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED: { ReactCurrentDispatcher: { current: hooks } },
    }
    const { patchLibrary } = loadTs('src/patches/LibraryPatch.tsx', {
        '@decky/ui': {
            afterPatch(target, key, fn) {
                const original = target[key]
                target[key] = (...args) => fn(args, original(...args))
            },
            replacePatch(target, key, fn) { target[key] = (...args) => fn(args) },
            wrapReactType() {},
            findInReactTree: (node, pred) => (node && pred(node) ? node : null),
            gamepadTabbedPageClasses: { TabCount: 'count' },
        },
        react: { useRef: current => ({ current }), useState: () => [0], useEffect() {} },
        '@lib': { MicroSDeckInterop: { isInstallOk: () => false }, LogController: { raiseError: msg => assert.fail(msg) } },
        '@utils': { addPatch: (_path, patch) => patch, createFilteredCollectionView, flattenDefaultTab: stub },
        '../components/context-menus/LibraryMenu': {},
        '../components/locks/PinScreen': { useTabLocks: value => value, LockedTab: () => 'locked', TabGuard: props => props },
    }, { window: { SP_REACT: react } })

    const makeOriginalTabs = () => [
        makeTab('AllGames', 'All Games', [1, 2, 3, 4]),
        makeTab('SteamOSCompatible', 'SteamOS Compatible', [2]),
        makeTab('GreatOnMachine', 'Great On Machine', [3]),
        makeTab('GreatOnFrame', 'Great On Frame', [4]),
    ]
    const memo = { type: () => hooks.useMemo(() => makeOriginalTabs(), [{ Matches() {} }]) }
    const route = patchLibrary(manager)({ children: { type: () => ({ type: () => ({ type: memo }) }) } })
    const inner = route.children.type().type()
    const getAllGamesIds = () => {
        const allGamesTab = inner.type.type().find(tab => tab.id === 'AllGames')
        const rendered = allGamesTab.content.props.renderContent()
        return rendered.props.collection.allApps.map(a => a.appid)
    }

    assert.deepEqual(getAllGamesIds(), [1])

    await locks.authenticate('unlock', 'SteamOSCompatible', '')
    assert.deepEqual(getAllGamesIds(), [1, 2])
})
