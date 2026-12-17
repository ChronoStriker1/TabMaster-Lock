import { ConfirmModal, DialogButton, DropdownItem, Focusable, showModal, ToggleField } from '@decky/ui'
import { useState } from 'react'
import { LockSettings, TabLockController } from '../../lib/controllers/TabLockController'
import { DestructiveModal } from '../generic/DestructiveModal'
import { showTabPin, useTabLocks } from './PinScreen'

const AUTO_LOCK_OPTIONS = [
    { label: 'Off', data: 0 },
    { label: '5 minutes', data: 5 },
    { label: '15 minutes', data: 15 },
    { label: '30 minutes', data: 30 },
    { label: '60 minutes', data: 60 },
]

function TabLockSettingsModal({ locks, closeModal }: { locks: TabLockController; closeModal?: () => void }) {
    useTabLocks(locks)
    const [draft, setDraft] = useState<LockSettings>(() => ({ ...locks.settings }))
    const [confirmExit, setConfirmExit] = useState(false)
    const hasChanges = Object.entries(draft).some(([key, value]) => value !== locks.settings[key as keyof LockSettings])

    const onBack = () => {
        if (hasChanges) setConfirmExit(true)
        else closeModal?.()
    }

    const update = <K extends keyof LockSettings>(key: K, value: LockSettings[K]) => {
        setDraft(prev => ({ ...prev, [key]: value }))
    }

    const onSave = () => {
        setConfirmExit(false)
        showTabPin(locks, 'settings', '', 'Save Lock Settings', {
            lockSettings: draft,
            onSuccess: () => closeModal?.(),
        })
    }

    const onRemovePin = () => {
        showModal(
            <DestructiveModal
                strTitle='Remove PIN & All Locks?'
                strOKButtonText='Continue'
                onOK={() => {
                    showTabPin(locks, 'clear', '', 'Remove TabMaster PIN', {
                        onSuccess: () => closeModal?.(),
                    })
                }}
            >
                This will remove your PIN, unprotect all tabs, and reset lock settings for this account. You will need
                to enter your current PIN to confirm.
            </DestructiveModal>
        )
    }

    if (confirmExit) {
        return (
            <ConfirmModal
                strTitle='Save changes to tab locks?'
                strOKButtonText='Save with PIN'
                strCancelButtonText='Keep editing'
                strMiddleButtonText='Discard changes'
                onOK={onSave}
                onCancel={() => setConfirmExit(false)}
                onEscKeypress={() => setConfirmExit(false)}
                onMiddleButton={closeModal}
            >
                Enter your PIN to save these settings for your Steam account.
            </ConfirmModal>
        )
    }

    return (
        <ConfirmModal
            strTitle='Tab Lock Settings'
            strOKButtonText='Save with PIN'
            strCancelButtonText='Back'
            bDisableBackgroundDismiss
            bOKDisabled={!hasChanges}
            onOK={onSave}
            onCancel={onBack}
            onEscKeypress={onBack}
        >
            <Focusable>
                <ToggleField
                    label='Hide locked tabs from Library'
                    description='Unlock a hidden tab in TabMaster Lock with your PIN to show it in the Library. It stays visible until it locks again.'
                    checked={draft.hideLockedTabs}
                    onChange={checked => update('hideLockedTabs', checked)}
                />
                <ToggleField
                    label="Hide locked tabs' games from other tabs"
                    description='Excludes games inside locked tabs from All Games, Installed, Favorites, and other custom tabs while locked. (Steam Home and search are still controlled by Steam.)'
                    checked={draft.hideProtectedGames}
                    onChange={checked => update('hideProtectedGames', checked)}
                />
                <ToggleField
                    label='Lock when switching tabs'
                    description='Relock a protected tab when you switch to another Library tab.'
                    checked={draft.lockOnTabSwitch}
                    onChange={checked => update('lockOnTabSwitch', checked)}
                />
                <ToggleField
                    label='Lock when launching a game'
                    description='Automatically relocks unlocked tabs when you start a game.'
                    checked={draft.lockOnGameLaunch}
                    onChange={checked => update('lockOnGameLaunch', checked)}
                />
                <ToggleField
                    label='Lock when exiting a game'
                    description='Automatically relocks unlocked tabs when you close a game.'
                    checked={draft.lockOnGameExit}
                    onChange={checked => update('lockOnGameExit', checked)}
                />
                <ToggleField
                    label='Parental mode'
                    description='Require your PIN to add, edit, reorder, unhide, delete, import, or restore tabs.'
                    checked={draft.parentalMode}
                    onChange={checked => update('parentalMode', checked)}
                />
                <DropdownItem
                    label='Auto-lock after inactivity'
                    description='Relocks all unlocked tabs and parental editing after being idle.'
                    rgOptions={AUTO_LOCK_OPTIONS}
                    selectedOption={draft.autoLockMinutes}
                    onChange={option => update('autoLockMinutes', option.data)}
                />
                <Focusable style={{ display: 'flex', gap: '10px', marginTop: '12px' }}>
                    <DialogButton
                        style={{ flex: 1 }}
                        onClick={() => showTabPin(locks, 'change', '', 'Change TabMaster PIN')}
                    >
                        Change PIN
                    </DialogButton>
                    <DialogButton style={{ flex: 1 }} onClick={onRemovePin}>
                        Remove PIN
                    </DialogButton>
                </Focusable>
                <div style={{ marginTop: '10px', fontSize: '12px', color: '#b8bcbf' }}>
                    Forgot your PIN? In Desktop Mode, delete <code>tab-locks.json</code> inside Decky&apos;s{' '}
                    <code>settings/TabMaster Lock</code> folder and reload the plugin.
                </div>
            </Focusable>
        </ConfirmModal>
    )
}

export function showTabLockSettings(locks: TabLockController) {
    showModal(<TabLockSettingsModal locks={locks} />)
}
