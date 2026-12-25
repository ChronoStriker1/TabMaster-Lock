import { steamStores } from '../../steamStores'
import {
    ButtonItem,
    Dropdown,
    DropdownOption,
    Field,
    Focusable,
    SingleDropdownOption,
    TextField,
    ToggleField,
    showModal,
} from '@decky/ui'
import React, { Fragment, useState, useMemo, ComponentType } from 'react'
import { FaTag, FaTags, FaUser, FaListCheck, FaSteam, FaStar, FaFolder } from 'react-icons/fa6'
import { FaUserFriends } from 'react-icons/fa'
import { MdApps } from 'react-icons/md'
import { IoGrid, IoGridOutline } from 'react-icons/io5'
import { IconType } from 'react-icons/lib'

import {
    compatCategoryToLabel,
    steamFrameCompatCategoryToLabel,
    steamMachineCompatCategoryToLabel,
    steamOSCompatCategoryToLabel,
} from './Filters'
import { SettingsManager, TabMasterContextProvider, useTabMasterContext } from '@state'
import { ModeMultiSelect } from '../multi-selects/ModeMultiSelect'
import { EditMergeFilterModal } from '../modals/EditMergeFilterModal'
import { MultiSelect } from '../multi-selects/MultiSelect'
import { FilterPreview } from './FilterPreview'
import { Slider } from '../generic/Slider'
import { getSteamFeatureLabel, STEAM_FEATURES_TO_RENDER } from './SteamFeatures'
import { MicroSDeckInterop } from '@lib'
import { ListSearchDropdown } from '../modals/ListSearchModal'
import {
    trans_string as t,
    getLogicalMode,
    getReviewScoreFilterLabel,
    getLeastMostThresholdOptions,
    getTimeOptions,
    getTimePlayed,
    getAchievementDisplayData,
    getAchievementOptions,
    getSizeOnDiskDisplayData,
    getAppIconType,
    getAllOverviewsFromTypes,
} from '@utils'
import {
    FilterType,
    TabFilterSettings,
    SteamCollection,
    FriendEntry,
    LogicalMode,
    TagResponse,
    SteamAppOverview,
    ThresholdCondition,
    ReviewScoreType,
    TimeUnit,
    SdCardParamType,
    FilterOptionsProps,
} from '@types'
import { DateFilterOptions } from './utils/DateFilterOptions'

function updateFilterAt<T extends FilterType>(
    containingGroupFilters: TabFilterSettings<FilterType>[],
    index: number,
    filter: TabFilterSettings<T>,
    setContainingGroupFilters: React.Dispatch<React.SetStateAction<TabFilterSettings<FilterType>[]>>,
    mutate: (params: TabFilterSettings<T>['params']) => void
) {
    const updatedFilter = { ...filter, params: { ...filter.params } }
    mutate(updatedFilter.params)
    const updatedFilters = [...containingGroupFilters]
    updatedFilters[index] = updatedFilter
    setContainingGroupFilters(updatedFilters)
}

function getCollectionIcon(entry: any): IconType {
    const collection = steamStores.collectionStore.GetCollection(entry.data)
    return collection?.bIsEditable ? FaUser : FaSteam
}

const CollectionFilterOptions = ({
    index,
    setContainingGroupFilters,
    filter,
    containingGroupFilters,
}: FilterOptionsProps<'collection'>) => {
    const collectionDropdownOptions: SingleDropdownOption[] = useMemo(
        () =>
            steamStores.collectionStore.userCollections
                .concat([{ displayName: t('GameList_Category_Hidden', 'Hidden', true), id: 'hidden' }] as any)
                .map((collection: SteamCollection) => ({
                    label: collection.displayName,
                    data: collection.id,
                })),
        []
    )

    function onChange(data: SingleDropdownOption) {
        updateFilterAt(containingGroupFilters, index, filter, setContainingGroupFilters, params => {
            params.id = data.data
            params.name = data.label as string
        })
    }

    return (
        <Field
            label={t('LABEL_SELECTED_COLLECTION', 'Selected Collection')}
            description={
                <ListSearchDropdown
                    entryLabel={t('LibraryTab_Collections', 'Collections', true)}
                    rgOptions={collectionDropdownOptions}
                    selectedOption={filter.params.id}
                    onChange={onChange}
                    TriggerIcon={IoGrid}
                    determineEntryIcon={getCollectionIcon}
                />
            }
        />
    )
}

const LocalCollectionFilterOptions = ({
    index,
    setContainingGroupFilters,
    filter,
    containingGroupFilters,
}: FilterOptionsProps<'local collection'>) => {
    const localCollectionDropdownOptions: SingleDropdownOption[] = useMemo(
        () =>
            Object.entries(SettingsManager.getLocalCollections()).map(([id, localCollection]) => ({
                label: localCollection.name,
                data: id,
            })),
        []
    )

    function onChange(data: SingleDropdownOption) {
        updateFilterAt(containingGroupFilters, index, filter, setContainingGroupFilters, params => {
            params.id = data.data
            params.name = data.label as string
        })
    }

    if (localCollectionDropdownOptions.length === 0) {
        return (
            <Field
                label={t('LABEL_SELECTED_LOCAL_COLLECTION', 'Selected Local Collection')}
                description={t(
                    'MESSAGE_NO_LOCAL_COLLECTIONS',
                    "You don't have any Local Collections yet. Create one from a game's context menu or in Tab Master's settings."
                )}
            />
        )
    }

    return (
        <Field
            label={t('LABEL_SELECTED_LOCAL_COLLECTION', 'Selected Local Collection')}
            description={
                <ListSearchDropdown
                    entryLabel={t('LABEL_LOCAL_COLLECTIONS', 'Local Collections')}
                    rgOptions={localCollectionDropdownOptions}
                    selectedOption={filter.params.id}
                    onChange={onChange}
                    TriggerIcon={IoGridOutline}
                    determineEntryIcon={() => IoGridOutline}
                />
            }
        />
    )
}

function createToggleFilterOptions<T extends 'installed' | 'family sharing' | 'demo' | 'coming soon' | 'streamable'>(
    getLabel: () => string,
    paramKey: keyof TabFilterSettings<T>['params']
) {
    return ({ index, setContainingGroupFilters, filter, containingGroupFilters }: FilterOptionsProps<T>) => {
        function onChange(checked: boolean) {
            updateFilterAt(containingGroupFilters, index, filter, setContainingGroupFilters, params => {
                ;(params as Record<string, boolean>)[paramKey as string] = checked ?? false
            })
        }
        return (
            <ToggleField
                label={getLabel()}
                checked={(filter.params as Record<string, boolean>)[paramKey as string]}
                onChange={onChange}
            />
        )
    }
}

const InstalledFilterOptions = createToggleFilterOptions<'installed'>(
    () => t('LABEL_IS_INSTALLED', 'Is installed?'),
    'installed'
)
const FamilySharingFilterOptions = createToggleFilterOptions<'family sharing'>(
    () => t('LABEL_FAMILY_SHARING_OPTION', 'Is from a family member?'),
    'isFamilyShared'
)
const DemoFilterOptions = createToggleFilterOptions<'demo'>(() => t('LABEL_IS_DEMO_OPTION', 'Is demo?'), 'isDemo')
const ComingSoonFilterOptions = createToggleFilterOptions<'coming soon'>(
    () => t('LABEL_IS_COMING_SOON', 'Is Coming Soon?'),
    'isComingSoon'
)
const StreamableFilterOptions = createToggleFilterOptions<'streamable'>(
    () => t('LABEL_IS_STREAMABLE_OPTION', 'Is streamable?'),
    'isStreamable'
)

const RegexFilterOptions = ({
    index,
    setContainingGroupFilters,
    filter,
    containingGroupFilters,
}: FilterOptionsProps<'regex'>) => {
    function onChange(e: React.ChangeEvent<HTMLInputElement>) {
        updateFilterAt(containingGroupFilters, index, filter, setContainingGroupFilters, params => {
            params.regex = e?.target.value
        })
    }

    function onCaseChange(checked: boolean) {
        updateFilterAt(containingGroupFilters, index, filter, setContainingGroupFilters, params => {
            params.caseInsensitive = checked
        })
    }

    return (
        <>
            <Field
                label='Regex'
                description={
                    <TextField
                        value={filter.params.regex}
                        placeholder={t('PLACEHOLDER_REGULAR_EXPRESSION', 'Input a Regular Expression')}
                        onChange={onChange}
                    />
                }
            />
            <ToggleField
                label={t('LABEL_REGEX_CASE_INSENSITIVE', 'Case-insensitive')}
                checked={!!filter.params.caseInsensitive}
                onChange={onCaseChange}
            />
        </>
    )
}

const FriendsFilterOptions = ({
    index,
    setContainingGroupFilters,
    filter,
    containingGroupFilters,
}: FilterOptionsProps<'friends'>) => {
    const { currentUsersFriends } = useTabMasterContext()

    const { dropdownOptions, friendNameMap } = useMemo(() => {
        const sorted = [...currentUsersFriends].sort((a: FriendEntry, b: FriendEntry) => a.name.localeCompare(b.name))
        const map = new Map<number, string>()
        const opts: DropdownOption[] = sorted.map(friend => {
            map.set(friend.steamid, friend.name)
            return { label: friend.name, data: friend.steamid }
        })
        return { dropdownOptions: opts, friendNameMap: map }
    }, [currentUsersFriends])

    const selected: DropdownOption[] = useMemo(
        () =>
            filter.params.friends.reduce<DropdownOption[]>((acc, id) => {
                const name = friendNameMap.get(id)
                if (name !== undefined) acc.push({ label: name, data: id })
                return acc
            }, []),
        [filter.params.friends, friendNameMap]
    )

    function onChange(selected: DropdownOption[], mode: LogicalMode) {
        updateFilterAt(containingGroupFilters, index, filter, setContainingGroupFilters, params => {
            params.friends = selected.map(friendEntry => friendEntry.data as number)
            params.mode = mode
        })
    }

    return (
        <ModeMultiSelect
            fieldLabel={t('LABEL_SELECTED_FRIENDS', 'Selected Friends')}
            dropdownLabel={t('LABEL_FRIENDS_OPTIONS_ADD_FRIEND', 'Add a friend')}
            mode={filter.params.mode}
            options={dropdownOptions}
            selected={selected}
            onChange={onChange}
            entryLabel={t('LABEL_FRIENDS_PLURAL', 'friends')}
            EntryIcon={FaUser}
            TriggerIcon={FaUserFriends}
        />
    )
}

const TagsFilterOptions = ({
    index,
    setContainingGroupFilters,
    filter,
    containingGroupFilters,
}: FilterOptionsProps<'tags'>) => {
    const { allStoreTags } = useTabMasterContext()

    const { dropdownOptions, tagNameMap } = useMemo(() => {
        const sorted = [...allStoreTags].sort((a: TagResponse, b: TagResponse) =>
            (a.string ?? '').localeCompare(b.string ?? '')
        )
        const map = new Map<number, string>()
        const opts: DropdownOption[] = sorted.map(storeTag => {
            const label = storeTag.string ?? ''
            map.set(storeTag.tag, label)
            return { label, data: storeTag.tag }
        })
        return { dropdownOptions: opts, tagNameMap: map }
    }, [allStoreTags])

    const selected: DropdownOption[] = useMemo(
        () =>
            filter.params.tags.reduce<DropdownOption[]>((acc, tagNum) => {
                const label = tagNameMap.get(tagNum)
                if (label !== undefined) acc.push({ label, data: tagNum })
                return acc
            }, []),
        [filter.params.tags, tagNameMap]
    )

    function onChange(selected: DropdownOption[], mode: LogicalMode) {
        updateFilterAt(containingGroupFilters, index, filter, setContainingGroupFilters, params => {
            params.tags = selected.map(tagEntry => tagEntry.data as number)
            params.mode = mode
        })
    }

    return (
        <ModeMultiSelect
            fieldLabel={t('LABEL_SELECTED_TAGS', 'Selected Tags')}
            dropdownLabel={t('LABEL_TAGS_OPTIONS_ADD_TAG', 'Add a tag')}
            mode={filter.params.mode}
            options={dropdownOptions}
            selected={selected}
            onChange={onChange}
            entryLabel={t('LABEL_TAGS_PLURAL', 'tags')}
            EntryIcon={FaTag}
            TriggerIcon={FaTags}
        />
    )
}

function createAppListFilterOptions<T extends 'whitelist' | 'blacklist'>(getFieldLabel: () => string) {
    return ({ index, setContainingGroupFilters, filter, containingGroupFilters }: FilterOptionsProps<T>) => {
        const { dropdownOptions, appsById } = useMemo(() => {
            const appsList = getAllOverviewsFromTypes(['games', 'music', 'software'])
            const map = new Map<number, SteamAppOverview>()
            const opts: DropdownOption[] = appsList.map(game => {
                map.set(game.appid, game)
                return { label: game.display_name, data: { appid: game.appid, appType: game.app_type } }
            })
            return { dropdownOptions: opts, appsById: map }
        }, [])

        const selected: DropdownOption[] = useMemo(() => {
            const list: DropdownOption[] = []
            for (const gameid of filter.params.games) {
                const game = appsById.get(gameid)
                if (game) list.push({ label: game.display_name, data: { appid: game.appid, appType: game.app_type } })
            }
            return list
        }, [filter.params.games, appsById])

        function onChange(selected: DropdownOption[]) {
            updateFilterAt(containingGroupFilters, index, filter, setContainingGroupFilters, params => {
                params.games = selected.map(gameEntry => gameEntry.data.appid as number)
            })
        }

        return (
            <MultiSelect
                fieldLabel={getFieldLabel()}
                dropdownLabel={t('LABEL_ADD_APP', 'Add an app')}
                options={dropdownOptions}
                selected={selected}
                onChange={onChange}
                entryLabel={t('LABEL_YOUR_APPS', 'Your Apps')}
                determineEntryIcon={getAppIconType}
                TriggerIcon={MdApps}
            />
        )
    }
}

const WhitelistFilterOptions = createAppListFilterOptions<'whitelist'>(() =>
    t('LABEL_WHITELISTED_APPS', 'Whitelisted Apps')
)
const BlackListFilterOptions = createAppListFilterOptions<'blacklist'>(() =>
    t('LABEL_BLACKLISTED_APPS', 'Blacklisted Apps')
)

const MergeFilterOptions = ({
    index,
    filter,
    containingGroupFilters,
    setContainingGroupFilters,
}: FilterOptionsProps<'merge'>) => {
    const tabMasterManager = useTabMasterContext().tabMasterManager
    const [isEditing, setIsEditing] = useState<boolean>(filter.params.filters.length !== 0)
    const [mergeParams, setMergeParams] = useState<TabFilterSettings<'merge'>['params']>(() => ({
        filters: [...filter.params.filters],
        mode: filter.params.mode,
    }))

    function saveMerge(nextMergeParams: TabFilterSettings<'merge'>['params']) {
        updateFilterAt(containingGroupFilters, index, filter, setContainingGroupFilters, params => {
            params.filters = nextMergeParams.filters
            params.mode = nextMergeParams.mode
        })
        setIsEditing(true)
        setMergeParams({ ...nextMergeParams })
    }

    function onClick() {
        const modal: { instance: any } = { instance: null }
        modal.instance = showModal(
            <TabMasterContextProvider tabMasterManager={tabMasterManager}>
                <EditMergeFilterModal
                    mergeParams={mergeParams}
                    saveMerge={saveMerge}
                    closeModal={() => modal.instance.Close()}
                    isEditing={isEditing}
                />
            </TabMasterContextProvider>
        )
    }

    return (
        <Focusable className='styled-btn'>
            <ButtonItem onClick={onClick}>
                {(isEditing ? t('LABEL_EDIT', 'Edit') : t('LABEL_CREATE', 'Create')) +
                    ' ' +
                    t('TITLE_MERGE_GROUP', 'Merge Group')}
            </ButtonItem>
            <div style={{ marginTop: '7px' }}>
                <b>{t('LABEL_MERGE_MODE', 'Merge Mode')}</b> - {getLogicalMode(mergeParams.mode)}
            </div>
            <div style={{ marginTop: '7px', fontWeight: 'bold' }}>{t('TITLE_FILTERS', 'Filters')}:</div>
            <div className='merge-filter-entries'>
                {mergeParams.filters.map((subFilter, idx) => (
                    <div key={idx} style={{ marginTop: '3px' }}>
                        <FilterPreview filter={subFilter} />
                    </div>
                ))}
            </div>
        </Focusable>
    )
}

const PlatformFilterOptions = ({
    index,
    setContainingGroupFilters,
    filter,
    containingGroupFilters,
}: FilterOptionsProps<'platform'>) => {
    const dropdownOptions: DropdownOption[] = useMemo(
        () => [
            { label: 'Steam', data: 'steam' },
            { label: t('LibraryTab_NonSteam', 'Non Steam', true), data: 'nonSteam' },
        ],
        []
    )

    function onChange(selected: DropdownOption) {
        updateFilterAt(containingGroupFilters, index, filter, setContainingGroupFilters, params => {
            params.platform = selected.data
        })
    }

    return (
        <Field
            label={t('LABEL_SELECTED_PLATFORM', 'Selected Platform')}
            description={
                <Dropdown rgOptions={dropdownOptions} selectedOption={filter.params.platform} onChange={onChange} />
            }
        />
    )
}

function createCompatFilterOptions<
    T extends 'deck compatibility' | 'steamos compatibility' | 'machine compatibility' | 'frame compatibility',
>(levels: readonly number[], toLabel: (level: number) => string) {
    return ({ index, setContainingGroupFilters, filter, containingGroupFilters }: FilterOptionsProps<T>) => {
        const dropdownOptions: DropdownOption[] = useMemo(
            () => levels.map(level => ({ label: toLabel(level), data: level })),
            []
        )

        function onChange(selected: DropdownOption) {
            updateFilterAt(containingGroupFilters, index, filter, setContainingGroupFilters, params => {
                params.category = selected.data
            })
        }

        return (
            <Field
                label={t('LABEL_SELECTED_COMPATIBILITY', 'Selected Compatibility')}
                description={
                    <Dropdown rgOptions={dropdownOptions} selectedOption={filter.params.category} onChange={onChange} />
                }
            />
        )
    }
}

const DeckCompatFilterOptions = createCompatFilterOptions<'deck compatibility'>([0, 1, 2, 3], compatCategoryToLabel)
const SteamOSCompatFilterOptions = createCompatFilterOptions<'steamos compatibility'>(
    [0, 1, 2],
    steamOSCompatCategoryToLabel
)
const SteamMachineCompatFilterOptions = createCompatFilterOptions<'machine compatibility'>(
    [0, 1, 2, 3],
    steamMachineCompatCategoryToLabel
)
const SteamFrameCompatFilterOptions = createCompatFilterOptions<'frame compatibility'>(
    [0, 1, 2, 3],
    steamFrameCompatCategoryToLabel
)

const ReviewScoreFilterOptions = ({
    index,
    setContainingGroupFilters,
    filter,
    containingGroupFilters,
}: FilterOptionsProps<'review score'>) => {
    const [value, setValue] = useState<number>(filter.params.scoreThreshold)
    const [thresholdType, setThresholdType] = useState<ThresholdCondition>(filter.params.condition)
    const [reviewType, setReviewType] = useState<ReviewScoreType>(filter.params.type)

    function updateFilter(threshold: number, threshType: ThresholdCondition, scoreType: ReviewScoreType) {
        updateFilterAt(containingGroupFilters, index, filter, setContainingGroupFilters, params => {
            params.scoreThreshold = threshold
            params.condition = threshType
            params.type = scoreType
        })
    }

    return (
        <Field
            label={getReviewScoreFilterLabel(value, thresholdType, reviewType)}
            description={
                <Focusable style={{ display: 'flex', flexDirection: 'row' }}>
                    <Slider
                        value={value}
                        min={0}
                        max={100}
                        onChange={v => {
                            updateFilter(v, thresholdType, reviewType)
                            setValue(v)
                        }}
                    />
                    <div style={{ marginLeft: '12px', marginRight: '10px' }}>
                        <Dropdown
                            rgOptions={[
                                { label: 'Metacritic', data: 'metacritic' },
                                { label: 'Steam ', data: 'steampercent' },
                            ]}
                            selectedOption={reviewType}
                            onChange={({ data: type }: { data: ReviewScoreType }) => {
                                updateFilter(value, thresholdType, type)
                                setReviewType(type)
                            }}
                        />
                    </div>
                    <div>
                        <Dropdown
                            rgOptions={getLeastMostThresholdOptions()}
                            selectedOption={thresholdType}
                            onChange={({ data: threshType }: { data: ThresholdCondition }) => {
                                updateFilter(value, threshType, reviewType)
                                setThresholdType(threshType)
                            }}
                        />
                    </div>
                </Focusable>
            }
        />
    )
}

const TimePlayedFilterOptions = ({
    index,
    setContainingGroupFilters,
    filter,
    containingGroupFilters,
}: FilterOptionsProps<'time played' | 'recent playtime'>) => {
    const [time, setTime] = useState<number>(filter.params.timeThreshold)
    const [units, setUnits] = useState<TimeUnit>(filter.params.units)
    const [thresholdType, setThresholdType] = useState<ThresholdCondition>(filter.params.condition)

    function updateFilter(threshold: number, threshType: ThresholdCondition, nextUnits: TimeUnit) {
        updateFilterAt(containingGroupFilters, index, filter, setContainingGroupFilters, params => {
            params.timeThreshold = threshold
            params.condition = threshType
            params.units = nextUnits
        })
    }

    return (
        <Field
            label={getTimePlayed(time, thresholdType, units)}
            description={
                <Focusable style={{ display: 'flex', flexDirection: 'row' }}>
                    <Slider
                        value={time}
                        min={0}
                        max={300}
                        onChange={v => {
                            updateFilter(v, thresholdType, units)
                            setTime(v)
                        }}
                    />
                    <div style={{ marginLeft: '12px', marginRight: '10px' }}>
                        <Dropdown
                            rgOptions={getTimeOptions()}
                            selectedOption={units}
                            onChange={({ data: nextUnits }: { data: TimeUnit }) => {
                                updateFilter(time, thresholdType, nextUnits)
                                setUnits(nextUnits)
                            }}
                        />
                    </div>
                    <div>
                        <Dropdown
                            rgOptions={getLeastMostThresholdOptions()}
                            selectedOption={thresholdType}
                            onChange={({ data: threshType }: { data: ThresholdCondition }) => {
                                updateFilter(time, threshType, units)
                                setThresholdType(threshType)
                            }}
                        />
                    </div>
                </Focusable>
            }
        />
    )
}

const SizeOnDiskFilterOptions = ({
    index,
    setContainingGroupFilters,
    filter,
    containingGroupFilters,
}: FilterOptionsProps<'size on disk'>) => {
    const [value, setValue] = useState<string>(filter.params.gbThreshold.toString())
    const [numericValue, setNumericValue] = useState<number>(filter.params.gbThreshold)
    const [thresholdType, setThresholdType] = useState<ThresholdCondition>(filter.params.condition)

    function updateFilter(threshold: number, threshType: ThresholdCondition) {
        updateFilterAt(containingGroupFilters, index, filter, setContainingGroupFilters, params => {
            params.gbThreshold = threshold
            params.condition = threshType
        })
    }

    function onSliderChange(e: React.ChangeEvent<HTMLInputElement>) {
        let parsedValue = 0
        if (e?.target.value !== '' && !isNaN(parseFloat(e?.target.value))) {
            parsedValue = parseFloat(e?.target.value)
        }

        updateFilter(parsedValue, thresholdType)
        setNumericValue(parsedValue)
        setValue(e?.target.value)
    }

    return (
        <Field
            label={getSizeOnDiskDisplayData(numericValue, thresholdType)}
            description={
                <Focusable style={{ display: 'flex', flexDirection: 'row' }} className='size-on-disk-row'>
                    <TextField value={value} onChange={onSliderChange} />
                    <div style={{ marginLeft: '12px' }}>
                        <Dropdown
                            rgOptions={getLeastMostThresholdOptions()}
                            selectedOption={thresholdType}
                            onChange={({ data: threshType }: { data: ThresholdCondition }) => {
                                updateFilter(numericValue, threshType)
                                setThresholdType(threshType)
                            }}
                        />
                    </div>
                </Focusable>
            }
        />
    )
}

const SteamFeatureFilterOptions = ({
    index,
    setContainingGroupFilters,
    filter,
    containingGroupFilters,
}: FilterOptionsProps<'steam features'>) => {
    const dropdownOptions: DropdownOption[] = useMemo(
        () =>
            STEAM_FEATURES_TO_RENDER.map((featureId: number) => ({
                label: getSteamFeatureLabel(featureId),
                data: featureId,
            })),
        []
    )
    const selected: DropdownOption[] = useMemo(
        () =>
            filter.params.features.map((featureId: number) => ({
                label: getSteamFeatureLabel(featureId),
                data: featureId,
            })),
        [filter.params.features]
    )

    function onChange(selected: DropdownOption[], mode: LogicalMode) {
        updateFilterAt(containingGroupFilters, index, filter, setContainingGroupFilters, params => {
            params.features = selected.map(featureEntry => featureEntry.data as number)
            params.mode = mode
        })
    }

    return (
        <ModeMultiSelect
            fieldLabel={t('LABEL_SELECTED_FEATURES', 'Selected Features')}
            dropdownLabel={t('LABEL_ADD_FEATURE', 'Add a feature')}
            mode={filter.params.mode}
            options={dropdownOptions}
            selected={selected}
            onChange={onChange}
            entryLabel={t('LABEL_FEATURE_PLURAL', 'features')}
            EntryIcon={FaSteam}
            TriggerIcon={FaListCheck}
        />
    )
}

const AchievementsFilterOptions = ({
    index,
    setContainingGroupFilters,
    filter,
    containingGroupFilters,
}: FilterOptionsProps<'achievements'>) => {
    const [value, setValue] = useState<number>(filter.params.threshold)
    const [thresholdType, setThresholdType] = useState<'percent' | 'count'>(filter.params.thresholdType)
    const [thresholdCondition, setThresholdCondition] = useState<ThresholdCondition>(filter.params.condition)

    function updateFilter(threshold: number, threshCondition: ThresholdCondition, threshType: 'percent' | 'count') {
        updateFilterAt(containingGroupFilters, index, filter, setContainingGroupFilters, params => {
            params.threshold = threshold
            params.condition = threshCondition
            params.thresholdType = threshType
        })
    }

    const displayData = getAchievementDisplayData(thresholdCondition)

    return (
        <Field
            label={`${value}${thresholdType === 'percent' ? '%' : ''} ${displayData}`}
            description={
                <Focusable style={{ display: 'flex', flexDirection: 'row' }}>
                    <Slider
                        value={value}
                        min={0}
                        max={100}
                        onChange={v => {
                            updateFilter(v, thresholdCondition, thresholdType)
                            setValue(v)
                        }}
                    />
                    <div style={{ marginLeft: '12px' }}>
                        <Dropdown
                            rgOptions={getLeastMostThresholdOptions()}
                            selectedOption={thresholdCondition}
                            onChange={({ data: threshCondition }: { data: ThresholdCondition }) => {
                                updateFilter(value, threshCondition, thresholdType)
                                setThresholdCondition(threshCondition)
                            }}
                        />
                    </div>
                    <div style={{ marginLeft: '12px' }}>
                        <Dropdown
                            rgOptions={getAchievementOptions()}
                            selectedOption={thresholdType}
                            onChange={({ data: threshType }: { data: 'count' | 'percent' }) => {
                                updateFilter(value, thresholdCondition, threshType)
                                setThresholdType(threshType)
                            }}
                        />
                    </div>
                </Focusable>
            }
        />
    )
}

const SDCardFilterOptions = ({
    index,
    setContainingGroupFilters,
    filter,
    containingGroupFilters,
}: FilterOptionsProps<'sd card'>) => {
    const isMicroSDeckInstalled = useMemo(() => MicroSDeckInterop.isInstallOk(), [])
    const cardsAndGames = window.MicroSDeck?.CardsAndGames || []
    const dropdownOptions: DropdownOption[] = [
        {
            label: t('LABEL_INSERTED_CARD', 'Inserted Card'),
            data: SdCardParamType.INSTALLED,
        },
        {
            label: t('LABEL_SPECIFIC_CARD', 'Specific Card'),
            options: cardsAndGames.map(([card]) => ({
                label: card.name || card.uid,
                data: card.uid,
            })),
        },
        {
            label: t('LABEL_ANY_CARD', 'Any Card'),
            data: SdCardParamType.ANY,
        },
    ]

    function onChange({ data }: SingleDropdownOption) {
        updateFilterAt(containingGroupFilters, index, filter, setContainingGroupFilters, params => {
            params.card = data
        })
    }

    return (
        <Field
            label={t('LABEL_MICROSD_CARD', 'Micro SD Card')}
            description={
                <Dropdown
                    rgOptions={dropdownOptions}
                    selectedOption={filter.params.card ?? SdCardParamType.INSTALLED}
                    onChange={onChange}
                    disabled={!isMicroSDeckInstalled}
                />
            }
        />
    )
}

const InstallFolderFilterOptions = ({
    index,
    setContainingGroupFilters,
    filter,
    containingGroupFilters,
}: FilterOptionsProps<'install folder'>) => {
    const collectionDropdownOptions: (SingleDropdownOption & { bIsDefaultFolder: boolean })[] = useMemo(
        () =>
            (typeof installFolderStore !== 'undefined' ? installFolderStore.AllInstallFolders ?? [] : []).map(
                folder => ({
                    label: folder.strUserLabel || folder.strDriveName,
                    data: folder.strDriveName,
                    bIsDefaultFolder: folder.bIsDefaultFolder,
                })
            ),
        []
    )

    function onChange(data: SingleDropdownOption) {
        updateFilterAt(containingGroupFilters, index, filter, setContainingGroupFilters, params => {
            params.driveName = data.data
        })
    }

    return (
        <Field
            label={t('LABEL_SELECT_INSTALL_FILTERS', 'Selected Install Folder')}
            description={
                <ListSearchDropdown
                    entryLabel={t('LABEL_INSTALL_FOLDERS', 'Install Folders')}
                    rgOptions={collectionDropdownOptions}
                    selectedOption={filter.params.driveName}
                    onChange={onChange}
                    TriggerIcon={IoGrid}
                    determineEntryIcon={entry => (entry.bIsDefaultFolder ? FaStar : FaFolder)}
                />
            }
        />
    )
}

const FILTER_OPTIONS_COMPONENTS: Record<FilterType, ComponentType<FilterOptionsProps<any>>> = {
    collection: CollectionFilterOptions,
    installed: InstalledFilterOptions,
    regex: RegexFilterOptions,
    friends: FriendsFilterOptions,
    tags: TagsFilterOptions,
    whitelist: WhitelistFilterOptions,
    blacklist: BlackListFilterOptions,
    merge: MergeFilterOptions,
    platform: PlatformFilterOptions,
    'deck compatibility': DeckCompatFilterOptions,
    'steamos compatibility': SteamOSCompatFilterOptions,
    'machine compatibility': SteamMachineCompatFilterOptions,
    'frame compatibility': SteamFrameCompatFilterOptions,
    'review score': ReviewScoreFilterOptions,
    'time played': TimePlayedFilterOptions,
    'recent playtime': TimePlayedFilterOptions,
    'size on disk': SizeOnDiskFilterOptions,
    'release date': DateFilterOptions,
    'purchase date': DateFilterOptions,
    'last played': DateFilterOptions,
    'family sharing': FamilySharingFilterOptions,
    demo: DemoFilterOptions,
    'coming soon': ComingSoonFilterOptions,
    streamable: StreamableFilterOptions,
    'steam features': SteamFeatureFilterOptions,
    achievements: AchievementsFilterOptions,
    'sd card': SDCardFilterOptions,
    'install folder': InstallFolderFilterOptions,
    'local collection': LocalCollectionFilterOptions,
}

/**
 * The options for an individual filter.
 */
export const FilterOptions = ({
    index,
    filter,
    containingGroupFilters,
    setContainingGroupFilters,
}: FilterOptionsProps<FilterType>) => {
    if (!filter) return <Fragment />
    const Component = FILTER_OPTIONS_COMPONENTS[filter.type]
    if (!Component) return <Fragment />

    const filterCopy = { ...filter, params: { ...filter.params } }
    return (
        <Component
            index={index}
            filter={filterCopy}
            containingGroupFilters={containingGroupFilters}
            setContainingGroupFilters={setContainingGroupFilters}
        />
    )
}
