import type { AppStore, CollectionStore, FriendStore, SettingsStore } from '@types'

export const steamStores = window as unknown as {
    collectionStore: CollectionStore
    appStore: AppStore
    friendStore: FriendStore
    settingsStore: SettingsStore
}
