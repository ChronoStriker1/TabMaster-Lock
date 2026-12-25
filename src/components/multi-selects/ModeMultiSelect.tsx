import { Dropdown, DropdownOption, Field, Focusable, SingleDropdownOption } from '@decky/ui'
import { useState, useMemo } from 'react'
import { MultiSelectStyles } from '../styles/MultiSelectStyles'
import { MultiSelectedOption } from './MultiSelectOption'
import { getOptionKey, MultiSelectProps, useMultiSelection } from './MultiSelect'
import { ListSearchTrigger } from '../modals/ListSearchModal'
import { IconType } from 'react-icons/lib'
import { trans_string as t } from '@utils'
import { LogicalMode } from '@types'

interface ModeMultiSelectPropsGeneric extends Omit<MultiSelectProps, 'onChange' | 'determineEntryIcon'> {
    entryLabel: string
    mode: LogicalMode
    TriggerIcon: IconType
    onChange?: (selected: DropdownOption[], mode: LogicalMode) => void
}

interface ModeMultiSelectPropsDetermined extends ModeMultiSelectPropsGeneric {
    determineEntryIcon: (entry: any) => IconType
    EntryIcon?: never
}

interface ModeMultiSelectPropsStatic extends ModeMultiSelectPropsGeneric {
    EntryIcon: IconType
    determineEntryIcon?: never
}

export type ModeMultiSelectProps = ModeMultiSelectPropsDetermined | ModeMultiSelectPropsStatic

/**
 * A component for multi select dropdown menus that supports modes.
 */
export const ModeMultiSelect = ({
    options,
    selected,
    fieldLabel,
    dropdownLabel,
    mode = 'and',
    onChange = () => {},
    maxOptions,
    fieldProps,
    entryLabel,
    determineEntryIcon,
    EntryIcon,
    TriggerIcon,
}: ModeMultiSelectProps) => {
    const [innerMode, setInnerMode] = useState(mode)
    const { sel, available, dropdownLabelText, onRemove, onSelectedChange } = useMultiSelection(
        options,
        selected,
        next => onChange(next, innerMode),
        dropdownLabel,
        maxOptions
    )

    const modes = useMemo(
        () => [
            { label: t('LABEL_AND', 'And'), data: 'and' },
            { label: t('LABEL_OR', 'Or'), data: 'or' },
        ],
        []
    )

    const onModeChange = (option: DropdownOption) => {
        setInnerMode(option.data)
        onChange(sel, option.data)
    }

    const resolveIcon = useMemo(
        () => (entry: any) => (determineEntryIcon ? determineEntryIcon(entry) : EntryIcon) as IconType,
        [determineEntryIcon, EntryIcon]
    )

    return (
        <Focusable>
            <MultiSelectStyles />
            <Field
                label={fieldLabel}
                description={
                    <div className='multi-select'>
                        <Focusable
                            style={{
                                width: '100%',
                                display: 'flex',
                                flexDirection: 'row',
                                marginBottom: '5px',
                            }}
                        >
                            <Focusable
                                style={{
                                    width: 'calc(100% - 100px)',
                                }}
                            >
                                <ListSearchTrigger
                                    entryLabel={entryLabel}
                                    options={available as SingleDropdownOption[]}
                                    onChange={onSelectedChange}
                                    labelOverride={dropdownLabelText}
                                    disabled={available.length === 0 || (!!maxOptions && sel.length === maxOptions)}
                                    TriggerIcon={TriggerIcon}
                                    determineEntryIcon={resolveIcon}
                                />
                            </Focusable>
                            <Focusable
                                style={{
                                    marginLeft: '10px',
                                    width: '90px',
                                }}
                            >
                                <Dropdown
                                    rgOptions={modes}
                                    selectedOption={innerMode}
                                    onChange={onModeChange}
                                    focusable={true}
                                    // @ts-ignore
                                    onOKActionDescription={t('LABEL_CHANGE_FILTER_MODE', 'Change the filter mode')}
                                />
                            </Focusable>
                        </Focusable>
                    </div>
                }
            />
            <div style={{ width: '100%', marginBottom: '14px' }}>
                {sel.map(option => (
                    <MultiSelectedOption
                        key={getOptionKey(option.data)}
                        option={option}
                        onRemove={onRemove}
                        fieldProps={fieldProps}
                    />
                ))}
            </div>
        </Focusable>
    )
}
