import { Fragment, createElement } from 'react'
import {
    FilterIcons,
    FilterLabels,
    compatCategoryToLabel,
    steamFrameCompatCategoryToLabel,
    steamMachineCompatCategoryToLabel,
    steamOSCompatCategoryToLabel,
} from './Filters'
import { MicroSDeckInterop } from '@lib'
import {
    trans_string as t,
    getAchievementDisplayData,
    getDateFilterDisplayData,
    getReviewScoreFilterLabel,
    getSizeOnDiskDisplayData,
    getTimePlayed,
} from '@utils'
import { TabFilterSettings, FilterType, SdCardParamType } from '@types'

type FilterPreviewProps<T extends FilterType> = {
    filter: TabFilterSettings<T>
}

function getPreviewDisplayData(
    filter: TabFilterSettings<FilterType>
): { displayData: string | undefined; isInverted?: boolean } | null {
    switch (filter.type) {
        case 'collection': {
            const f = filter as TabFilterSettings<'collection'>
            return { displayData: f.params.name ?? f.params.id, isInverted: f.inverted }
        }
        case 'installed':
            return {
                displayData: (filter as TabFilterSettings<'installed'>).params.installed
                    ? t('LABEL_YES', 'yes')
                    : t('LABEL_NO', 'no'),
            }
        case 'regex': {
            const params = (filter as TabFilterSettings<'regex'>).params
            const suffix = params.caseInsensitive ? ' (i)' : ''
            return { displayData: `${params.regex}${suffix}`, isInverted: filter.inverted }
        }
        case 'friends': {
            const count = (filter as TabFilterSettings<'friends'>).params.friends.length
            return {
                displayData: `${count} ${count == 1 ? t('LABEL_FRIEND_SINGULAR', 'friend') : t('LABEL_FRIENDS_PLURAL', 'friends')}`,
                isInverted: filter.inverted,
            }
        }
        case 'tags': {
            const count = (filter as TabFilterSettings<'tags'>).params.tags.length
            return {
                displayData: `${count} ${count == 1 ? t('LABEL_TAG_SINGULAR', 'tag') : t('LABEL_TAGS_PLURAL', 'tags')}`,
                isInverted: filter.inverted,
            }
        }
        case 'whitelist':
            return {
                displayData: `${(filter as TabFilterSettings<'whitelist'>).params.games.length} ${t('LABEL_WHITELISTED', 'whitelisted')}`,
            }
        case 'blacklist':
            return {
                displayData: `${(filter as TabFilterSettings<'blacklist'>).params.games.length} ${t('LABEL_BLACKLISTED', 'blacklisted')}`,
            }
        case 'merge':
            return {
                displayData: `${(filter as TabFilterSettings<'merge'>).params.filters.length} ${t('LABEL_GROUPED_FILTERS', 'grouped filters')}`,
                isInverted: filter.inverted,
            }
        case 'platform':
            return {
                displayData:
                    (filter as TabFilterSettings<'platform'>).params.platform === 'steam'
                        ? 'Steam'
                        : t('LibraryTab_NonSteam', 'Non Steam', true),
            }
        case 'deck compatibility':
            return {
                displayData: compatCategoryToLabel((filter as TabFilterSettings<'deck compatibility'>).params.category),
                isInverted: filter.inverted,
            }
        case 'steamos compatibility':
            return {
                displayData: steamOSCompatCategoryToLabel(
                    (filter as TabFilterSettings<'steamos compatibility'>).params.category
                ),
                isInverted: filter.inverted,
            }
        case 'machine compatibility':
            return {
                displayData: steamMachineCompatCategoryToLabel(
                    (filter as TabFilterSettings<'machine compatibility'>).params.category
                ),
                isInverted: filter.inverted,
            }
        case 'frame compatibility':
            return {
                displayData: steamFrameCompatCategoryToLabel(
                    (filter as TabFilterSettings<'frame compatibility'>).params.category
                ),
                isInverted: filter.inverted,
            }
        case 'review score': {
            const { scoreThreshold, condition, type } = (filter as TabFilterSettings<'review score'>).params
            return { displayData: getReviewScoreFilterLabel(scoreThreshold, condition, type) }
        }
        case 'time played': {
            const { timeThreshold, condition, units } = (filter as TabFilterSettings<'time played'>).params
            return { displayData: getTimePlayed(timeThreshold, condition, units) }
        }
        case 'recent playtime': {
            const { timeThreshold, condition, units } = (filter as TabFilterSettings<'recent playtime'>).params
            return { displayData: `${getTimePlayed(timeThreshold, condition, units)} (2w)` }
        }
        case 'size on disk': {
            const { gbThreshold, condition } = (filter as TabFilterSettings<'size on disk'>).params
            return { displayData: getSizeOnDiskDisplayData(gbThreshold, condition) }
        }
        case 'release date':
        case 'purchase date':
        case 'last played': {
            const f = filter as TabFilterSettings<'release date' | 'purchase date' | 'last played'>
            return {
                displayData: getDateFilterDisplayData(
                    f.type,
                    f.params.date,
                    f.params.daysAgo,
                    f.params.isUnknown,
                    f.params.condition
                ),
            }
        }
        case 'family sharing':
            return {
                displayData: (filter as TabFilterSettings<'family sharing'>).params.isFamilyShared
                    ? t('LABEL_YES', 'yes')
                    : t('LABEL_NO', 'no'),
            }
        case 'demo':
            return {
                displayData: (filter as TabFilterSettings<'demo'>).params.isDemo
                    ? t('LABEL_YES', 'yes')
                    : t('LABEL_NO', 'no'),
            }
        case 'coming soon':
            return {
                displayData: (filter as TabFilterSettings<'coming soon'>).params.isComingSoon
                    ? t('LABEL_YES', 'yes')
                    : t('LABEL_NO', 'no'),
            }
        case 'streamable':
            return {
                displayData: (filter as TabFilterSettings<'streamable'>).params.isStreamable
                    ? t('LABEL_YES', 'yes')
                    : t('LABEL_NO', 'no'),
            }
        case 'steam features': {
            const count = (filter as TabFilterSettings<'steam features'>).params.features.length
            return {
                displayData: `${count} ${count == 1 ? t('LABEL_FEATURE_SINGULAR', 'feature') : t('LABEL_FEATURE_PLURAL', 'features')}`,
                isInverted: filter.inverted,
            }
        }
        case 'achievements': {
            const { threshold, thresholdType, condition } = (filter as TabFilterSettings<'achievements'>).params
            return {
                displayData: `${threshold}${thresholdType === 'percent' ? '%' : ''} ${getAchievementDisplayData(condition)}`,
            }
        }
        case 'sd card': {
            const card = (filter as TabFilterSettings<'sd card'>).params.card
            let displayData: string
            switch (card) {
                case SdCardParamType.ANY:
                    displayData = t('LABEL_ANY', 'Any')
                    break
                case SdCardParamType.INSTALLED:
                case undefined:
                    displayData = t('LABEL_INSERTED', 'Inserted')
                    break
                default:
                    displayData =
                        (MicroSDeckInterop.isInstallOk() &&
                            window.MicroSDeck?.CardsAndGames.find(([c]) => c.uid === card)?.[0].name) ||
                        card
            }
            return { displayData, isInverted: filter.inverted }
        }
        case 'install folder':
            return {
                displayData: (filter as TabFilterSettings<'install folder'>).params.driveName,
                isInverted: filter.inverted,
            }
        case 'local collection':
            return {
                displayData: (filter as TabFilterSettings<'local collection'>).params.name,
                isInverted: filter.inverted,
            }
        default:
            return null
    }
}

/**
 * Generates the preview data for filters in a merge group.
 */
export const FilterPreview = ({ filter }: FilterPreviewProps<FilterType>) => {
    if (!filter) return <Fragment />
    const preview = getPreviewDisplayData(filter)
    if (!preview) return <Fragment />

    return (
        <div style={{ display: 'flex' }}>
            <div style={{ marginRight: '7px' }}>{createElement(FilterIcons[filter.type], { size: '.8em' })}</div>
            <div>
                <b>{FilterLabels()[filter.type]}</b>
                {' - ' + preview.displayData + (preview.isInverted ? ` (${t('LABEL_FILTER_INVERTED', 'inverted')})` : '')}
            </div>
        </div>
    )
}
