import { BiSolidHide } from 'react-icons/bi'
import { CSSProperties, Fragment } from 'react'
import { FaSteam } from 'react-icons/fa6'
import { FaLock, FaLockOpen, FaSdCard } from 'react-icons/fa'
import { CustomTabContainer } from '@state'
import { TabContainer } from '@types'

interface TabListLabelProps {
    tabContainer: TabContainer
    microSDeckDisabled: boolean
    lockState?: 'locked' | 'unlocked'
    style?: CSSProperties
}

/**
 * Tab name and associated icons, used where tabs are listed in QAM and Library menu.
 */
export const TabListLabel = ({ tabContainer, microSDeckDisabled, lockState, style }: TabListLabelProps) => {
    return (
        <div style={{ display: 'flex', alignItems: 'center', width: '100%', gap: '5px', ...style }}>
            <div>{tabContainer.title}</div>
            {tabContainer.filters ? (
                (tabContainer as CustomTabContainer).dependsOnMicroSDeck ? (
                    <FaSdCard fill={microSDeckDisabled ? '#92939b61' : 'currentColor'} />
                ) : (
                    <Fragment />
                )
            ) : (
                <FaSteam />
            )}
            {lockState === 'locked' && <FaLock size='0.8em' style={{ opacity: 0.85 }} />}
            {lockState === 'unlocked' && <FaLockOpen size='0.8em' style={{ color: '#a4d7ff' }} />}
            {tabContainer.position !== -1 &&
                tabContainer.autoHide &&
                (tabContainer as CustomTabContainer).collection.visibleApps.length === 0 && (
                    <BiSolidHide style={{ marginLeft: 'auto' }} />
                )}
        </div>
    )
}
