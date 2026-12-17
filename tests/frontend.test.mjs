import assert from 'node:assert/strict'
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
