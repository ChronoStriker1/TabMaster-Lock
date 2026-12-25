import {
    DialogBody,
    DialogButton,
    DialogControlsSection,
    Focusable,
    Marquee,
    ModalRoot,
    PanelSection,
    SingleDropdownOption,
    TextField,
    GamepadEvent,
    GamepadButton,
} from '@decky/ui'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { IconType } from 'react-icons/lib'
import { FixedSizeList as List } from 'react-window'
import { FaMagnifyingGlass } from 'react-icons/fa6'
import { BaseModalProps, CustomDropdown } from '../generic/CustomDropdown'
import { ListSearchModalStyles } from '../styles/ListSearchModalStyles'
import { BiSolidDownArrow, BiSolidUpArrow } from 'react-icons/bi'
import { trans_string as t } from '@utils'

export type ListSearchModalProps = {
    rgOptions: SingleDropdownOption[]
    entryLabel: string
    onSelectOption: (option: SingleDropdownOption) => void
    determineEntryIcon: (entry?: any) => IconType
    closeModal?: () => void
}

const iconStyles = {
    paddingRight: '10px',
    width: '1em',
}

function AutoSizedContainer({
    children,
}: {
    children: (size: { width: number; height: number }) => JSX.Element | null
}) {
    const containerRef = useRef<HTMLDivElement>(null)
    const [size, setSize] = useState({ width: 0, height: 0 })

    useLayoutEffect(() => {
        const node = containerRef.current
        if (!node) return

        const update = () => {
            const width = node.clientWidth
            const height = node.clientHeight
            setSize(prev => (prev.width === width && prev.height === height ? prev : { width, height }))
        }
        update()

        if (typeof ResizeObserver === 'undefined') return
        const observer = new ResizeObserver(update)
        observer.observe(node)
        return () => observer.disconnect()
    }, [])

    return (
        <div ref={containerRef} style={{ width: '100%', height: '100%', flex: '1 1 auto' }}>
            {size.width > 0 && size.height > 0 ? children(size) : null}
        </div>
    )
}

export const ListSearchModal = ({
    rgOptions: list,
    entryLabel,
    determineEntryIcon,
    onSelectOption,
    closeModal,
}: ListSearchModalProps) => {
    const [query, setQuery] = useState('')
    const [renderTopArrow, setRenderTopArrow] = useState(false)
    const [renderBottomArrow, setRenderBottomArrow] = useState(true)
    const searchRef = useRef<any>(null)
    const listRef = useRef<List>(null)

    const filteredList = useMemo(() => {
        const lowerQuery = query.toLowerCase()
        if (!lowerQuery) return list
        return list.filter(entry => String(entry.label ?? '').toLowerCase().includes(lowerQuery))
    }, [list, query])

    const onItemsRendered = useCallback(
        ({ visibleStartIndex, visibleStopIndex }: { visibleStartIndex: number; visibleStopIndex: number }) => {
            setRenderTopArrow(visibleStartIndex !== 0)
            setRenderBottomArrow(filteredList.length > 0 && visibleStopIndex !== filteredList.length - 1)
        },
        [filteredList.length]
    )

    const ListEntry = useMemo<(props: { index: number; style: any }) => JSX.Element>(
        () =>
            ({ index, style }) => {
                const item = filteredList[index]
                const EntryIcon = determineEntryIcon(item)
                return (
                    <div style={style} className='post'>
                        <DialogButton
                            style={{ borderRadius: 'unset', margin: '0', padding: '10px', scrollMarginTop: '0' }}
                            onClick={() => {
                                onSelectOption(item)
                                closeModal?.()
                            }}
                        >
                            <div style={{ display: 'flex', flexDirection: 'row', alignItems: 'center' }}>
                                <EntryIcon style={iconStyles} />
                                <Marquee>{item.label}</Marquee>
                            </div>
                        </DialogButton>
                    </div>
                )
            },
        [filteredList, determineEntryIcon, onSelectOption, closeModal]
    )

    const actionButtonProps = useMemo(
        () => ({
            onButtonDown: (evt: GamepadEvent) => {
                if (evt.detail.button === GamepadButton.SELECT) {
                    searchRef?.current?.Focus?.()
                    searchRef?.current?.element?.click?.()
                }
            },
            actionDescriptionMap: { [GamepadButton.SELECT]: t('LABEL_SEARCH', 'Search') },
        }),
        []
    )

    return (
        <div className='tab-master-list-search-modal'>
            <ListSearchModalStyles />
            <ModalRoot onCancel={closeModal} onEscKeypress={closeModal}>
                <DialogBody>
                    <DialogControlsSection>
                        <Focusable flow-children='right' style={{ display: 'flex' }} {...actionButtonProps}>
                            <div
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    minWidth: 'unset',
                                    width: '40px',
                                    borderRadius: 'unset',
                                    margin: '0',
                                    padding: '10px',
                                    paddingLeft: '0px',
                                }}
                            >
                                <FaMagnifyingGlass />
                            </div>
                            <div style={{ width: '100%' }}>
                                <TextField
                                    value={query}
                                    placeholder={`${t('PLACEHOLDER_SEARCH', 'Search')} ${entryLabel}...`}
                                    onChange={e => {
                                        listRef.current?.scrollToItem(0)
                                        setQuery(e.target.value)
                                    }}
                                    style={{ height: '100%' }}
                                    //@ts-ignore
                                    ref={searchRef}
                                />
                            </div>
                        </Focusable>
                    </DialogControlsSection>
                    <DialogControlsSection style={{ marginTop: '1em' }}>
                        <div style={{ width: '100%', position: 'relative' }}>
                            <div className='more-above-arrow'>
                                {renderTopArrow && <BiSolidUpArrow style={{ fontSize: '0.8em', color: '#343945' }} />}
                            </div>
                            <PanelSection title={`${entryLabel} - ${filteredList.length}`}>
                                <Focusable
                                    style={{
                                        display: 'flex',
                                        gap: '4px',
                                        flexDirection: 'column',
                                        height: '48.7vh',
                                        overflow: 'scroll',
                                    }}
                                    key={filteredList.length}
                                    {...actionButtonProps}
                                >
                                    <AutoSizedContainer>
                                        {({ height, width }) => (
                                            <List
                                                width={width}
                                                height={height}
                                                itemCount={filteredList.length}
                                                itemSize={44}
                                                onItemsRendered={onItemsRendered}
                                                overscanCount={10}
                                                ref={listRef}
                                            >
                                                {ListEntry}
                                            </List>
                                        )}
                                    </AutoSizedContainer>
                                </Focusable>
                            </PanelSection>
                            <div className='more-below-arrow'>
                                {renderBottomArrow && (
                                    <BiSolidDownArrow style={{ fontSize: '0.8em', color: '#343945' }} />
                                )}
                            </div>
                        </div>
                    </DialogControlsSection>
                </DialogBody>
            </ModalRoot>
        </div>
    )
}

export type ListSearchTriggerProps = {
    entryLabel: string
    labelOverride: string
    options: SingleDropdownOption[]
    onChange: (option: SingleDropdownOption) => void
    TriggerIcon: IconType
    determineEntryIcon: (entry?: any) => IconType
    disabled: boolean
}

export function ListSearchTrigger({
    entryLabel,
    labelOverride,
    options,
    onChange,
    TriggerIcon,
    determineEntryIcon,
    disabled,
}: ListSearchTriggerProps) {
    const ModalWrapper = useCallback(
        ({ onSelectOption, rgOptions, closeModal }: BaseModalProps) => (
            <ListSearchModal
                entryLabel={entryLabel}
                rgOptions={rgOptions!}
                onSelectOption={onSelectOption}
                determineEntryIcon={determineEntryIcon}
                closeModal={closeModal}
            />
        ),
        [entryLabel, determineEntryIcon]
    )

    return (
        <CustomDropdown
            rgOptions={options}
            labelOverride={labelOverride}
            customDropdownIcon={<TriggerIcon style={{ margin: 'auto' }} />}
            onChange={onChange}
            useCustomModal={ModalWrapper}
            disabled={disabled}
        />
    )
}

export type ListSearchDropdownProps = {
    entryLabel: string
    rgOptions: SingleDropdownOption[]
    selectedOption: any
    onChange: (option: SingleDropdownOption) => void
    TriggerIcon: IconType
    determineEntryIcon: (entry?: any) => IconType
    disabled?: boolean
}

export function ListSearchDropdown({
    entryLabel,
    rgOptions,
    selectedOption,
    onChange,
    TriggerIcon,
    determineEntryIcon,
    disabled,
}: ListSearchDropdownProps) {
    const [selected, setSelected] = useState<SingleDropdownOption | undefined>(() =>
        rgOptions.find((option: SingleDropdownOption) => option.data === selectedOption)
    )

    useEffect(() => {
        setSelected(rgOptions.find((option: SingleDropdownOption) => option.data === selectedOption))
    }, [selectedOption, rgOptions])

    function onChangeWrapper(data: SingleDropdownOption) {
        setSelected(data)
        onChange(data)
    }

    return (
        <ListSearchTrigger
            entryLabel={entryLabel}
            options={rgOptions}
            onChange={onChangeWrapper}
            labelOverride={(selected?.label as string) ?? ''}
            disabled={disabled ?? false}
            TriggerIcon={TriggerIcon}
            determineEntryIcon={determineEntryIcon}
        />
    )
}
