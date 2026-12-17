import { afterPatch, ConfirmModal, findInReactTree, findInTree, showModal } from '@decky/ui'
import { ReactElement } from 'react'
import { TabMasterManager } from '@state'
import { LogController } from '@lib'
import { addPatch, trans_string as t } from '@utils'

const findHome = (root: any) => {
    const filter = (node: any) => node?.type?.toString?.().includes('#HomeSettings_ShowingLess')
    return findInTree(root, filter, { walkable: ['props', 'children', 'pages', 'content'] })
}

export const patchSettings = (tabMasterManager: TabMasterManager) => {
    const firstCache = new WeakMap<any, any>()
    const secondCache = new WeakMap<any, any>()
    const thirdCache = new WeakMap<any, any>()

    return addPatch('/settings', (props: { path: string; children: ReactElement }) => {
        afterPatch(props.children, 'type', (_: any, ret1: any) => {
            if (!ret1?.type) {
                LogController.raiseError('Failed to find settings element to patch')
                return ret1
            }

            const cachedFirst = firstCache.get(ret1.type)
            if (cachedFirst) {
                ret1.type = cachedFirst
                return ret1
            }

            if (typeof ret1.type !== 'function') return ret1
            const origFirst = ret1.type

            afterPatch(ret1, 'type', (_: any, ret2: any) => {
                // try to get as close to the element using the known path
                const homePage = ret2?.props?.children?.props?.pages?.find((obj: any) => obj.route === '/settings/home')
                if (!homePage) LogController.warn('Location of "home" page setting has changed') // log so we know if valve changes it
                // if the known path has changed try searching from the top of this element
                const homeElement = findHome(homePage ?? ret2)

                if (!homeElement?.type) {
                    LogController.raiseError("Couldn't find home element to patch in settings")
                    return ret2
                }

                const cachedSecond = secondCache.get(homeElement.type)
                if (cachedSecond) {
                    homeElement.type = cachedSecond
                    return ret2
                }

                if (typeof homeElement.type !== 'function') return ret2
                const origSecond = homeElement.type

                afterPatch(homeElement, 'type', (_: any, ret3: any) => {
                    const buttonElementContainer = findInReactTree(ret3, (elt: React.ReactElement) => {
                        return elt?.type?.toString?.().includes('HomeSettings')
                    })

                    if (!buttonElementContainer?.type) {
                        LogController.raiseError("Couldn't find manage button component to patch in settings")
                        return ret3
                    }

                    const cachedThird = thirdCache.get(buttonElementContainer.type)
                    if (cachedThird) {
                        buttonElementContainer.type = cachedThird
                        return ret3
                    }

                    if (typeof buttonElementContainer.type !== 'function') return ret3
                    const origThird = buttonElementContainer.type

                    afterPatch(buttonElementContainer, 'type', (_: any, ret4: any) => {
                        //* if ret exists but cannot find onClick then raise error because it is assumed valve has changed something
                        if (ret4 && !ret4.props?.onClick) {
                            LogController.raiseError("Couldn't patch button onClick fn in settings")
                            return ret4
                        }

                        //* if ret is null then it is assumed that user has no hidden items so there is no button. do not raise error in this case
                        if (!ret4) return ret4

                        const origOnClick = ret4.props.onClick

                        ret4.props.onClick = () => {
                            if (tabMasterManager.getTabs().tabsMap.get('Collections')?.position === -1) {
                                showModal(
                                    <ConfirmModal
                                        strOKButtonText={t('LABEL_COLLECTIONS_UNHIDE_MANAGE', 'Unhide and Manage')}
                                        onOK={() => {
                                            tabMasterManager.showTab('Collections')
                                            origOnClick()
                                        }}
                                        bDestructiveWarning={true}
                                        strTitle={t(
                                            'TITLE_COLLECTIONS_HIDDEN',
                                            'Collections Tab is hidden by Tab Master!'
                                        )}
                                    >
                                        {t(
                                            'MESSAGE_COLLECTIONS_UNHIDE',
                                            'In order to manage hidden apps, Tab Master must unhide your Collections tab.'
                                        )}
                                    </ConfirmModal>
                                )
                            } else {
                                origOnClick()
                            }
                        }

                        return ret4
                    })

                    thirdCache.set(origThird, buttonElementContainer.type)
                    return ret3
                })

                secondCache.set(origSecond, homeElement.type)
                return ret2
            })

            firstCache.set(origFirst, ret1.type)
            return ret1
        })

        return props
    })
}
