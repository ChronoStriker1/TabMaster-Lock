import { PanelSection, ReorderableList, ReorderableEntry, ButtonItem, Navigation } from '@decky/ui'
import { Fragment } from 'react'
import { TabIdEntryType } from './QuickAccessContent'
import { TabActionsButton } from '../other/TabActions'
import { useTabMasterContext } from '@state'
import { TabListLabel } from '../other/TabListLabel'
import { requireParentalUnlock, showTabPin, useTabLocks } from '../locks/PinScreen'
import { showTabLockSettings } from '../locks/TabLockSettingsModal'
import { trans_string as t } from '@utils'

interface TabEntryInteractablesProps {
    entry: ReorderableEntry<TabIdEntryType>
}

interface TabsPanelSectionProps {
    isMicroSDeckInstalled: boolean
}

export const TabsPanelSection = ({ isMicroSDeckInstalled }: TabsPanelSectionProps) => {
    const { visibleTabsList, hiddenTabsList, tabsMap, tabMasterManager } = useTabMasterContext()
    const locks = useTabLocks(tabMasterManager.locks)
    const parentalLocked = locks.isParentalLocked()

    const getLockState = (id: string): 'locked' | 'unlocked' | undefined => {
        if (!locks.ready || !locks.isProtected(id)) return undefined
        return locks.isLocked(id) ? 'locked' : 'unlocked'
    }

    function TabEntryInteractables({ entry }: TabEntryInteractablesProps) {
        const tabContainer = tabsMap.get(entry.data!.id)!
        return <TabActionsButton {...{ tabContainer, tabMasterManager }} />
    }

    const protectedVisibleTabs = locks.ready
        ? visibleTabsList.filter(tabContainer => locks.isProtected(tabContainer.id))
        : []

    const entries = visibleTabsList.map(tabContainer => {
        return {
            label: (
                <TabListLabel
                    tabContainer={tabContainer}
                    microSDeckDisabled={!isMicroSDeckInstalled}
                    lockState={getLockState(tabContainer.id)}
                />
            ),
            position: tabContainer.position,
            data: { id: tabContainer.id },
        }
    })

    const lockDescription = locks.error
        ? locks.error
        : locks.settings.hideLockedTabs
          ? 'Stealth mode active: locked tabs are hidden from Library. Click a locked tab above to unlock and reveal it.'
          : locks.settings.hideProtectedGames
            ? 'Locked tabs and their games are hidden from other tabs. Steam Home and search remain controlled by Steam.'
            : 'Protect a tab from its options menu. Configure stealth mode, game hiding, and auto-lock in Lock Settings.'

    return tabMasterManager.hasSettingsLoaded ? (
        <>
            <PanelSection title='Tab locks'>
                {protectedVisibleTabs.map(tabContainer => {
                    const isLocked = locks.isLocked(tabContainer.id)
                    return (
                        <ButtonItem
                            key={`lock-quick-${tabContainer.id}`}
                            layout='below'
                            onClick={() => {
                                if (isLocked) {
                                    showTabPin(locks, 'unlock', tabContainer.id, `Unlock ${tabContainer.title}`, {
                                        onSuccess: locks.settings.hideLockedTabs
                                            ? () => Navigation.CloseSideMenus()
                                            : undefined,
                                    })
                                } else {
                                    void locks.lock(tabContainer.id)
                                }
                            }}
                        >
                            {isLocked
                                ? `🔒 ${tabContainer.title} — ${locks.settings.hideLockedTabs ? 'Unlock & Show' : 'Unlock'}`
                                : `🔓 ${tabContainer.title} — ${locks.settings.hideLockedTabs ? 'Lock & Hide' : 'Lock'}`}
                        </ButtonItem>
                    )
                })}
                {parentalLocked && (
                    <ButtonItem
                        layout='below'
                        onClick={() => showTabPin(locks, 'parental', '', 'Unlock TabMaster Editing')}
                    >
                        Unlock tab editing (Parental Mode)
                    </ButtonItem>
                )}
                <ButtonItem
                    layout='below'
                    disabled={!locks.ready || !locks.status.configured}
                    onClick={() => void locks.lock()}
                >
                    Lock all protected tabs
                </ButtonItem>
                <ButtonItem
                    layout='below'
                    disabled={!locks.ready || !locks.status.configured}
                    onClick={() => showTabLockSettings(locks)}
                >
                    Lock Settings & PIN
                </ButtonItem>
                <div style={{ padding: '8px 16px', fontSize: '12px', color: '#b8bcbf' }}>{lockDescription}</div>
            </PanelSection>
            <PanelSection title={t('TITLE_TABS', 'Tabs')}>
                <div className='seperator' />
                <ReorderableList<TabIdEntryType>
                    entries={entries}
                    interactables={TabEntryInteractables}
                    onSave={(reordered: ReorderableEntry<TabIdEntryType>[]) => {
                        const newOrder = reordered.map(entry => entry.data!.id)
                        requireParentalUnlock(locks, () => tabMasterManager.reorderTabs(newOrder))
                    }}
                />
            </PanelSection>
            <PanelSection title={t('TITLE_HIDDEN_TABS', 'Hidden Tabs')}>
                <div className='seperator'></div>
                {hiddenTabsList.map(tabContainer => (
                    <div key={tabContainer.id} className='hidden-tab-btn'>
                        <ButtonItem
                            label={
                                <TabListLabel
                                    tabContainer={tabContainer}
                                    microSDeckDisabled={!isMicroSDeckInstalled}
                                    lockState={getLockState(tabContainer.id)}
                                />
                            }
                            onClick={() =>
                                requireParentalUnlock(locks, () => tabMasterManager.showTab(tabContainer.id))
                            }
                            // @ts-ignore
                            onOKActionDescription={t('LABEL_UNHIDE_TAB', 'Unhide Tab')}
                        >
                            {t('MESSAGE_SHOW_TAB', 'Show')}
                        </ButtonItem>
                    </div>
                ))}
            </PanelSection>
        </>
    ) : (
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100%' }}>
            <img alt='Loading...' src='/images/steam_spinner.png' style={{ width: '150px' }} />
        </div>
    )
}
