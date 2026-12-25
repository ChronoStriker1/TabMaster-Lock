import { DropdownOption, Field, FieldProps, Focusable, SingleDropdownOption } from '@decky/ui'
import { useState, useEffect, useMemo, useRef } from 'react'
import { MultiSelectStyles } from '../styles/MultiSelectStyles'
import { MultiSelectedOption } from './MultiSelectOption'
import { ListSearchTrigger } from '../modals/ListSearchModal'
import { IconType } from 'react-icons/lib'
import { trans_string as t } from '@utils'

export type MultiSelectProps = {
    entryLabel: string
    determineEntryIcon: (entry: any) => IconType
    TriggerIcon: IconType
    options: DropdownOption[]
    selected: DropdownOption[]
    fieldLabel: string
    dropdownLabel?: string
    onChange?: (selected: DropdownOption[]) => void
    maxOptions?: number
    fieldProps?: FieldProps
}

export function getOptionKey(data: unknown): string {
    return typeof data === 'object' && data !== null ? JSON.stringify(data) : String(data)
}

export function useMultiSelection(
    options: DropdownOption[],
    selected: DropdownOption[],
    onSelectionChange: (selected: DropdownOption[]) => void,
    dropdownLabel?: string,
    maxOptions?: number
) {
    const [sel, setSel] = useState(selected)
    const isInitialMount = useRef(true)

    const available = useMemo(() => {
        const selectedKeys = new Set(sel.map(selOpt => getOptionKey(selOpt.data)))
        return options.filter(opt => !selectedKeys.has(getOptionKey(opt.data)))
    }, [options, sel])

    const dropdownLabelText =
        available.length === 0
            ? t('LABEL_ALL_MODES_SELECTED', 'All selected')
            : !!maxOptions && sel.length === maxOptions
              ? t('LABEL_MAX_MODES_SELECTED', 'Max selected')
              : (dropdownLabel ?? '')

    useEffect(() => {
        if (isInitialMount.current) {
            isInitialMount.current = false
            return
        }
        onSelectionChange(sel)
    }, [sel])

    const onRemove = (option: DropdownOption) => {
        setSel(prev => prev.filter(item => item !== option))
    }

    const onSelectedChange = (option: DropdownOption) => {
        setSel(prev => [...prev, option])
    }

    return { sel, available, dropdownLabelText, onRemove, onSelectedChange }
}

/**
 * A component for multi select dropdown menus.
 */
export const MultiSelect = ({
    options,
    selected,
    fieldLabel,
    dropdownLabel,
    onChange = () => {},
    maxOptions,
    fieldProps,
    entryLabel,
    determineEntryIcon,
    TriggerIcon,
}: MultiSelectProps) => {
    const { sel, available, dropdownLabelText, onRemove, onSelectedChange } = useMultiSelection(
        options,
        selected,
        onChange,
        dropdownLabel,
        maxOptions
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
                                marginBottom: '5px',
                            }}
                        >
                            <ListSearchTrigger
                                entryLabel={entryLabel}
                                options={available as SingleDropdownOption[]}
                                onChange={onSelectedChange}
                                labelOverride={dropdownLabelText}
                                disabled={available.length === 0 || (!!maxOptions && sel.length === maxOptions)}
                                TriggerIcon={TriggerIcon}
                                determineEntryIcon={determineEntryIcon}
                            />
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
