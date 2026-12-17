import { trans_string as t } from '@utils'

export const STEAM_FEATURES_TO_RENDER = [
    1, 2, 8, 9, 18, 20, 22, 23, 24, 25, 27, 28, 29, 30, 31, 32, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 47, 48, 49, 51,
    52, 53, 54, 61,
] as const

export function getSteamFeatureLabel(feature: number): string {
    switch (feature) {
        case 28:
            return t('AppDetails_Feature_FullController', 'Full Controller Support', true)
        case 18:
            return t('AppDetails_Feature_PartialController', 'Partial Controller Support', true)
        case 2:
            return t('AppDetails_Feature_SinglePlayer', 'Single-Player', true)
        case 1:
            return t('AppDetails_Feature_MultiPlayer', 'Multi-Player', true)
        case 20:
            return 'MMO'
        case 49:
            return 'PvP'
        case 36:
            return t('LABEL_ONLINE_PVP', 'Online PvP')
        case 47:
            return 'LAN PvP'
        case 37:
            return t('LABEL_SHARED_SPLIT_SCREEN_PVP', 'Shared/Split Screen PvP')
        case 9:
            return 'Co-op'
        case 38:
            return t('LABEL_ONLINE_COOP', 'Online Co-op')
        case 48:
            return 'LAN Co-op'
        case 39:
            return t('LABEL_SHARED_SPLIT_SCREEN_COOP', 'Shared/Split Screen Co-op')
        case 24:
            return t('LABEL_SHARED_SPLIT_SCREEN', 'Shared/Split Screen')
        case 27:
            return t('LABEL_CROSS_PLATFORM_MULTIPLAYER', 'Cross-Platform Multiplayer')
        case 22:
            return t('AppDetails_Feature_SteamAchievements', 'Achievements', true)
        case 52:
            return t('LABEL_TRACKED_MOTION_CONTROLLER', 'Tracked Motion Controller')
        case 53:
            return t('LABEL_VR_SUPPORTED', 'VR Supported')
        case 54:
            return t('LABEL_VR_ONLY', 'VR Only')
        case 29:
            return t('LABEL_STEAM_TRADING_CARDS', 'Steam Trading Cards')
        case 31:
            return t('AppDetails_Feature_VRSupport', 'VR Support', true)
        case 30:
            return t('AppDetails_Feature_SteamWorkshop', 'Steam Workshop', true)
        case 51:
            return t('LABEL_STEAM_CHINA_WORKSHOP', 'Steam China Workshop')
        case 40:
            return t('LABEL_STEAM_VR_COLLECTIBLES', 'SteamVR Collectibles')
        case 35:
            return t('LABEL_IN_APP_PURCHASES', 'In-App Purchases')
        case 23:
            return t('AppDetails_Feature_SteamCloud', 'Cloud Saves', true)
        case 8:
            return t('LABEL_VAC_ENABLED', 'VAC Enabled')
        case 25:
            return t('LABEL_STEAM_LEADERBOARDS', 'Steam Leaderboards')
        case 32:
            return t('LABEL_STEAM_TURN_NOTIFICATION', 'Steam Turn Notifications')
        case 41:
            return t('LABEL_REMOTE_PLAY_ON_PHONE', 'Remote Play on Phone')
        case 42:
            return t('LABEL_REMOTE_PLAY_ON_TABLET', 'Remote Play on Tablet')
        case 43:
            return t('LABEL_REMOTE_PLAY_ON_TV', 'Remote Play on TV')
        case 44:
            return t('AppDetails_Feature_RemotePlayTogether', 'Remote Play Together', true)
        case 61:
            return t('AppDetails_Feature_HDR', 'HDR Support', true)
        default:
            return t('LABEL_UNKOWN_STEAM_FEATURE', 'Unkown Steam Feature')
    }
}
