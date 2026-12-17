import { MenuItem, showModal, Menu, showContextMenu, DialogButton } from '@decky/ui'
import { FaEllipsisH } from 'react-icons/fa'
import { TabMasterManager, CustomTabContainer } from '@state'
import { showModalDuplicateTab, showModalEditTab } from '../modals/EditTabModal'
import { canEditDefaultTab, showModalEditDefaultTab } from '../modals/EditDefaultTabModal'
import { DestructiveModal } from '../generic/DestructiveModal'
import { showAddCollectionModal } from '../modals/AddCollectionModal'
import { TabLockMenu } from '../locks/TabLockMenu'
import { requireParentalUnlock, showTabPin, useTabLocks } from '../locks/PinScreen'
import { PythonInterop } from '@lib'
import { trans_string as t } from '@utils'
import { TabContainer } from '@types'

interface TabActionsContextMenuProps {
    tabContainer: TabContainer
    tabMasterManager: TabMasterManager
}

/**
 * The context menu for Tab Actions.
 */
export const TabActionsContextMenu = ({ tabContainer, tabMasterManager }: TabActionsContextMenuProps) => {
    const locks = useTabLocks(tabMasterManager.locks)
    const lockMenu = (
        <TabLockMenu locks={locks} id={tabContainer.id} title={tabContainer.title} closeSideMenusOnUnlock />
    )
    if (locks.isLocked(tabContainer.id)) return <Menu label='Locked tab'>{lockMenu}</Menu>
    if (locks.isParentalLocked()) {
        return (
            <Menu label={t('LABEL_TAB_ACTIONS', 'Actions')}>
                {lockMenu}
                <MenuItem onSelected={() => showTabPin(locks, 'parental', '', 'Unlock TabMaster Editing')}>
                    Unlock tab editing
                </MenuItem>
            </Menu>
        )
    }
    const handleExportTab = async () => {
        if (!tabContainer.filters) return
        const customTab = tabContainer as CustomTabContainer
        const folder = await PythonInterop.openFolder()
        if (folder instanceof Error) return
        const exported = await PythonInterop.exportTab(folder, {
            id: customTab.id,
            title: customTab.title,
            position: customTab.position,
            filters: customTab.filters,
            filtersMode: customTab.filtersMode,
            categoriesToInclude: customTab.categoriesToInclude,
            autoHide: customTab.autoHide,
            visibleToOthers: customTab.visibleToOthers,
            displayAsCollection: customTab.displayAsCollection,
            sortByOverride: customTab.sortByOverride,
            flattenGroups: customTab.flattenGroups,
        })
        if (exported === true) {
            PythonInterop.toast('Tab Exported', `Exported "${customTab.title}".`)
        } else {
            PythonInterop.toast('Export Failed', `Could not export "${customTab.title}".`)
        }
    }
    const menuItems = [
        <MenuItem onSelected={() => requireParentalUnlock(locks, () => tabMasterManager.hideTab(tabContainer.id))}>
            {t('LABEL_HIDE_TAB', 'Hide')}
        </MenuItem>,
    ]

    if (canEditDefaultTab(tabContainer)) {
        menuItems.unshift(
            <MenuItem onSelected={() => showModalEditDefaultTab(tabContainer, tabMasterManager)}>
                {t('LABEL_EDIT_TAB', 'Edit')}
            </MenuItem>
        )
    }

    if (tabContainer.filters) {
        menuItems.unshift(
            <MenuItem onSelected={() => void handleExportTab()}>Export Tab</MenuItem>
        )

        menuItems.unshift(
            <MenuItem
                onClick={() => {
                    const customTab = tabContainer as CustomTabContainer
                    customTab.buildCollection()

                    showAddCollectionModal(customTab.collection.allApps)
                }}
            >
                {t('LABEL_SNAPSHOT_TAB', 'Snapshot')}
            </MenuItem>
        )

        menuItems.unshift(
            <MenuItem onSelected={() => showModalDuplicateTab(tabContainer as CustomTabContainer, tabMasterManager)}>
                {t('LABEL_DUPLICATE_TAB', 'Duplicate')}
            </MenuItem>
        )

        menuItems.unshift(
            <MenuItem onSelected={() => showModalEditTab(tabContainer as CustomTabContainer, tabMasterManager)}>
                {t('LABEL_EDIT_TAB', 'Edit')}
            </MenuItem>
        )

        menuItems.push(
            <MenuItem
                onSelected={() => {
                    if (tabContainer.filters) {
                        showModal(
                            <DestructiveModal
                                onOK={() => {
                                    tabMasterManager.deleteTab(tabContainer.id)
                                }}
                                strTitle={t('TITLE_ALL_CAPS_WARNING', 'WARNING!')}
                            >
                                {t(
                                    'MESSAGE_DELETE_CANT_BE_UNDONE',
                                    "Are you sure you want to delete this Tab? This can't be undone."
                                )}
                            </DestructiveModal>
                        )
                    }
                }}
            >
                {t('LABEL_DELETE_TAB', 'Delete')}
            </MenuItem>
        )
    }
    return <Menu label={t('LABEL_TAB_ACTIONS', 'Actions')}>{lockMenu}{menuItems}</Menu>
}

interface TabActionButtionProps {
    tabContainer: TabContainer
    tabMasterManager: TabMasterManager
}

/**
 * The Tab Action button.
 */
export const TabActionsButton = (props: TabActionButtionProps) => {
    const onClick = () => {
        showContextMenu(<TabActionsContextMenu {...props} />)
    }
    return (
        <DialogButton
            style={{
                height: '40px',
                minWidth: '40px',
                width: '40px',
                display: 'flex',
                justifyContent: 'center',
                alignItems: 'center',
                padding: '10px',
                marginRight: '8px',
            }}
            onClick={onClick}
            onOKButton={onClick}
            onOKActionDescription={t('LABEL_OPEN_TAB_OPTIONS', 'Open tab options')}
        >
            <FaEllipsisH />
        </DialogButton>
    )
}
