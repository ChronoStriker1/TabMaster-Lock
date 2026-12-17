import asyncio
import os
import json
import hashlib
import hmac
import secrets
import tempfile
import time
import math
import re
import decky_plugin
from settings import SettingsManager
from typing import TypeVar


def log(txt):
  decky_plugin.logger.info(txt)

def warn(txt):
  decky_plugin.logger.warn(txt)

def error(txt):
  decky_plugin.logger.error(txt)

Initialized = False

_SALT_RE = re.compile(r"[0-9a-f]{32}")
_DIGEST_RE = re.compile(r"[0-9a-f]{64}")
_PIN_RE = re.compile(r"[0-9]{6}")

DEFAULT_LOCK_SETTINGS = {
  "hideLockedTabs": False,
  "hideProtectedGames": False,
  "lockOnTabSwitch": True,
  "lockOnGameLaunch": False,
  "lockOnGameExit": False,
  "autoLockMinutes": 0,
  "parentalMode": False,
}
ALLOWED_AUTO_LOCK_MINUTES = (0, 5, 15, 30, 60)


def _validate_lock_settings(raw):
  if not isinstance(raw, dict):
    raise ValueError("Invalid tab lock settings")
  validated = dict(DEFAULT_LOCK_SETTINGS)
  for key, value in raw.items():
    if key not in DEFAULT_LOCK_SETTINGS:
      raise ValueError("Invalid tab lock settings")
    if key == "autoLockMinutes":
      if isinstance(value, bool) or not isinstance(value, int) or value not in ALLOWED_AUTO_LOCK_MINUTES:
        raise ValueError("Invalid tab lock settings")
    elif not isinstance(value, bool):
      raise ValueError("Invalid tab lock settings")
    validated[key] = value
  return validated


class TabLocks:
  """Backend-only PIN verifier. No PINs or verifiers enter normal tab backups."""
  def __init__(self, directory):
    self.path = os.path.join(directory, "tab-locks.json")
    self.users = {}
    self.unlocked = set()
    self.parental_unlocked = False
    self.user_id = None
    self.generation = 0
    self.attempts = {}
    self.clock = time.monotonic
    self.mutex = asyncio.Lock()
    if os.path.exists(self.path):
      with open(self.path, encoding="utf-8") as source:
        self.users = json.load(source)
      if not isinstance(self.users, dict):
        raise ValueError("Invalid tab lock settings")
      for record in self.users.values():
        if (not isinstance(record, dict)
            or not isinstance(record.get("tabs"), list)
            or not all(isinstance(tab, str) for tab in record["tabs"])
            or not isinstance(record.get("salt"), str)
            or not _SALT_RE.fullmatch(record["salt"])
            or not isinstance(record.get("digest"), str)
            or not _DIGEST_RE.fullmatch(record["digest"])):
          raise ValueError("Invalid tab lock settings")
        if "settings" in record:
          _validate_lock_settings(record["settings"])

  def activate(self, user_id):
    self.lock()
    self.user_id = user_id

  def lock(self, tab_id=None):
    # Invalidate PIN verifications already in flight, including during suspend.
    self.generation += 1
    if tab_id is None:
      self.unlocked.clear()
      self.parental_unlocked = False
    else:
      self.unlocked.discard(tab_id)

  def status(self, user_id):
    if not user_id or self.user_id != user_id:
      raise ValueError("Tab lock account changed; reopen the plugin")
    record = self.users.get(user_id)
    settings = dict(DEFAULT_LOCK_SETTINGS)
    if record and "settings" in record:
      settings.update(record["settings"])
    return {"configured": record is not None,
            "protected": record["tabs"][:] if record else [],
            "unlocked": sorted(self.unlocked),
            "settings": settings,
            "parentalUnlocked": self.parental_unlocked}

  @staticmethod
  def derive(pin, salt):
    return hashlib.scrypt(pin.encode("ascii"), salt=bytes.fromhex(salt),
                          n=16384, r=8, p=1, dklen=32).hex()

  def persist(self, users):
    os.makedirs(os.path.dirname(self.path), exist_ok=True)
    fd, temporary = tempfile.mkstemp(prefix=".tab-locks-", dir=os.path.dirname(self.path))
    try:
      with os.fdopen(fd, "w", encoding="utf-8") as target:
        json.dump(users, target)
        target.flush()
        os.fsync(target.fileno())
      os.replace(temporary, self.path)
    finally:
      if os.path.exists(temporary):
        os.unlink(temporary)
    self.users = users

  async def authenticate(self, user_id, action, tab_id, pin, new_pin=None, lock_settings=None):
    async with self.mutex:
      self.status(user_id)
      if action not in ("protect", "unlock", "unprotect", "change", "settings", "clear", "parental"):
        raise ValueError("Unknown lock action")
      if action in ("protect", "unlock", "unprotect") and (not isinstance(tab_id, str) or not tab_id or len(tab_id) > 200):
        raise ValueError("Invalid tab")
      if not isinstance(pin, str) or not _PIN_RE.fullmatch(pin):
        return {"ok": False, "message": "Enter six digits."}
      generation = self.generation
      record = self.users.get(user_id)
      failures, retry_at = self.attempts.get(user_id, (0, 0))
      remaining = math.ceil(retry_at - self.clock())
      if remaining > 0:
        return {"ok": False, "message": f"Try again in {remaining} seconds."}
      if record:
        digest = await asyncio.to_thread(self.derive, pin, record["salt"])
        if generation != self.generation or self.user_id != user_id:
          return {"ok": False, "message": "Session changed. Please try again."}
        if not hmac.compare_digest(digest, record["digest"]):
          failures += 1
          delay = min(300, 2 ** min(failures - 5, 9)) if failures >= 5 else 0
          self.attempts[user_id] = (failures, self.clock() + delay)
          return {"ok": False, "message": "Incorrect PIN."}
      elif action != "protect":
        return {"ok": False, "message": "Protect a tab to set up your PIN first."}

      if action == "change" and (not isinstance(new_pin, str) or not _PIN_RE.fullmatch(new_pin)):
        return {"ok": False, "message": "The new PIN must contain six digits."}
      if action == "settings":
        validated_settings = _validate_lock_settings(lock_settings)
      else:
        validated_settings = None

      if action == "clear":
        if generation != self.generation or self.user_id != user_id:
          return {"ok": False, "message": "Session changed. Please try again."}
        next_users = {uid: rec for uid, rec in self.users.items() if uid != user_id}
        self.persist(next_users)
        self.lock()
        self.attempts.pop(user_id, None)
        return {"ok": True, "status": self.status(user_id)}

      if not record or action == "change":
        salt = secrets.token_hex(16)
        digest = await asyncio.to_thread(self.derive, new_pin if record else pin, salt)
        next_record = {"salt": salt, "digest": digest, "tabs": record["tabs"][:] if record else []}
        if record and "settings" in record:
          next_record["settings"] = dict(record["settings"])
        record = next_record
      else:
        record = {**record, "tabs": record["tabs"][:]}
        if "settings" in record:
          record["settings"] = dict(record["settings"])
      if generation != self.generation or self.user_id != user_id:
        return {"ok": False, "message": "Session changed. Please try again."}
      if action == "unlock":
        if tab_id not in record["tabs"]:
          return {"ok": False, "message": "This tab is not protected."}
        self.unlocked.add(tab_id)
      elif action == "parental":
        self.parental_unlocked = True
      elif action == "settings":
        prev_hide = bool(record.get("settings", {}).get("hideLockedTabs", False))
        if validated_settings == DEFAULT_LOCK_SETTINGS:
          record.pop("settings", None)
        else:
          record["settings"] = validated_settings
        self.persist({**self.users, user_id: record})
        if validated_settings["hideLockedTabs"] and not prev_hide:
          self.generation += 1
          self.unlocked.clear()
        if validated_settings["parentalMode"]:
          self.parental_unlocked = True
      else:
        if action == "protect" and tab_id not in record["tabs"]:
          record["tabs"].append(tab_id)
        elif action == "unprotect":
          record["tabs"] = [tab for tab in record["tabs"] if tab != tab_id]
        self.persist({**self.users, user_id: record})
        self.lock(None if action == "change" else tab_id)
      self.attempts.pop(user_id, None)
      return {"ok": True, "status": self.status(user_id)}

class Plugin:
  user_id: str = None
  users_dict: dict[str, dict] = None
  tags: list[dict] = None
  save_on_shutdown = True

  settings: SettingsManager
  locks: TabLocks = None
  _ready_event: asyncio.Event | None = None

  @classmethod
  def _get_ready_event(cls) -> asyncio.Event:
    if cls._ready_event is None:
      cls._ready_event = asyncio.Event()
    return cls._ready_event

  async def _wait_until_ready(self) -> None:
    if Plugin.users_dict is not None and Plugin.tags is not None:
      return
    await self._get_ready_event().wait()

  def _ensure_user_entry(self, user_id: str | None) -> dict:
    if not user_id:
      raise ValueError("Active user not initialized")
    if user_id not in Plugin.users_dict or not isinstance(Plugin.users_dict[user_id], dict):
      Plugin.users_dict[user_id] = {
        "tabs": {},
        "friends": [],
        "friendsGames": {}
      }
    return Plugin.users_dict[user_id]

  async def _set_user_field(self, field: str, value) -> None:
    if not self.save_on_shutdown:
      return
    await self._wait_until_ready()
    if not Plugin.user_id:
      warn(f"Skipping save of '{field}' before active user id is set.")
      return
    user = self._ensure_user_entry(Plugin.user_id)
    if user.get(field) == value:
      return
    user[field] = value
    await Plugin.set_setting(self, "usersDict", Plugin.users_dict)

  def _require_locks(self):
    if self.locks is None:
      raise RuntimeError("Tab lock settings unavailable. Reload the plugin.")
    return self.locks

  async def get_lock_status(self, user_id):
    return self._require_locks().status(user_id)

  async def authenticate_tab(self, user_id, action, tab_id, pin, new_pin=None, lock_settings=None):
    return await self._require_locks().authenticate(user_id, action, tab_id, pin, new_pin, lock_settings)

  async def lock_tabs(self, user_id, tab_id=None):
    locks = self._require_locks()
    locks.status(user_id)
    locks.lock(tab_id)
    return locks.status(user_id)

  async def log_message(self, message, level):
    if level == 0:
      log(message)
    elif level == 1:
      warn(message)
    elif level == 2:
      error(message)

  async def get_user_desktop(self) -> str:
    return os.path.join(os.environ["DECKY_USER_HOME"], "Desktop")

  async def restore_settings(self, source_path: str) -> bool:
    """
    Waits until users_dict is loaded, then restores settings.
    """
    await self._wait_until_ready()

    try:
      with open(source_path, 'r', encoding='utf-8') as settings_file:
        data = json.load(settings_file)
      if not isinstance(data, dict):
        error("Restore settings failed: backup file root is not a JSON object.")
        return False
      self.settings.settings = data
      self.settings.commit()
      self.save_on_shutdown = False
      return True
    except Exception as exc:
      error(f"Restore settings failed: {exc}")
      return False

  async def backup_settings(self, dest_path: str) -> bool:
    """
    Waits until users_dict is loaded, then backs up settings atomically.
    """
    await self._wait_until_ready()

    dest_dir = os.path.dirname(dest_path) or "."
    temporary = None
    try:
      os.makedirs(dest_dir, exist_ok=True)
      fd, temporary = tempfile.mkstemp(prefix=".tabmaster-backup-", dir=dest_dir)
      with os.fdopen(fd, 'w', encoding='utf-8') as settings_file:
        json.dump(self.settings.settings, settings_file, ensure_ascii=False, indent=4)
        settings_file.flush()
        os.fsync(settings_file.fileno())
      os.replace(temporary, dest_path)
      temporary = None
      return True
    except Exception as exc:
      error(f"Backup settings failed: {exc}")
      return False
    finally:
      if temporary and os.path.exists(temporary):
        try:
          os.unlink(temporary)
        except OSError:
          pass
  
  async def backup_default_dir(self, name: str) -> bool:
    await self._wait_until_ready()
    backup = SettingsManager(name=name, settings_directory=os.environ["DECKY_PLUGIN_SETTINGS_DIR"])
    backup.settings = self.settings.settings
    try:
      backup.commit()
      return True
    except Exception as exc:
      error(f"Default dir backup failed: {exc}")
      try:
        os.remove(backup.path)
      except OSError:
        pass
      return False

  async def export_tab_json(self, dest_path: str, tab_data: dict) -> bool:
    """Atomically exports a single custom tab definition to JSON (never includes locks/PINs)."""
    if not isinstance(tab_data, dict):
      return False
    dest_dir = os.path.dirname(dest_path) or "."
    temporary = None
    try:
      os.makedirs(dest_dir, exist_ok=True)
      payload = {"tabmasterExportVersion": 1, "tab": tab_data}
      fd, temporary = tempfile.mkstemp(prefix=".tabmaster-export-", dir=dest_dir)
      with os.fdopen(fd, "w", encoding="utf-8") as target:
        json.dump(payload, target, ensure_ascii=False, indent=2)
        target.flush()
        os.fsync(target.fileno())
      os.replace(temporary, dest_path)
      temporary = None
      return True
    except Exception as exc:
      error(f"Export tab failed: {exc}")
      return False
    finally:
      if temporary and os.path.exists(temporary):
        try:
          os.unlink(temporary)
        except OSError:
          pass

  async def import_tab_json(self, source_path: str) -> dict | None:
    """Reads and validates a single exported custom tab JSON file."""
    try:
      with open(source_path, "r", encoding="utf-8") as source:
        data = json.load(source)
      if not isinstance(data, dict):
        return None
      tab = data.get("tab") if "tab" in data else data
      if (not isinstance(tab, dict)
          or not isinstance(tab.get("title"), str)
          or not isinstance(tab.get("filters"), list)):
        return None
      return tab
    except Exception as exc:
      error(f"Import tab failed: {exc}")
      return None

  # Plugin settings getters
  async def get_users_dict(self) -> dict[str, dict] | None:
    """
    Waits until users_dict is loaded, then returns users_dict.
    """
    await self._wait_until_ready()
    return Plugin.users_dict
  
  async def remove_legacy_settings(self):
    removed = False
    for key in ("tabs", "friends", "friendsGames"):
      if key in Plugin.settings.settings:
        Plugin.settings.settings.pop(key, None)
        removed = True
    if removed:
      Plugin.settings.commit()
    
    log("Legacy settings removal complete.")

  async def migrate_legacy_settings(self):
    await self._wait_until_ready()
    tabs = await Plugin.get_setting(self, "tabs", {})
    friends = await Plugin.get_setting(self, "friends", [])
    friends_games = await Plugin.get_setting(self, "friendsGames", {})

    for tabId in tabs:
      tab = tabs[tabId]
      if "includesHidden" in tab:
        tab["categoriesToInclude"] = 17 if tab["includesHidden"] == True else 1
        del tab["includesHidden"]

    Plugin.users_dict[Plugin.user_id] = {
      "tabs": tabs,
      "friends": friends,
      "friendsGames": friends_games
    }
    await Plugin.set_setting(self, "usersDict", Plugin.users_dict)
    await Plugin.remove_legacy_settings(self)

    log("Legacy settings migration complete.")
  
  async def set_active_user_id(self, user_id: str) -> bool:
    log(f"active user id: {user_id}")
    await self._wait_until_ready()
    Plugin.user_id = user_id
    # Wait for backend initialization before accepting any unlock operation.
    self._require_locks().activate(user_id)

    if user_id not in Plugin.users_dict:
      log(f"User {user_id} had no settings.")

      Plugin.users_dict[user_id] = {
        "tabs": {},
        "friends": [],
        "friendsGames": {}
      }
      await Plugin.set_setting(self, "usersDict", Plugin.users_dict)

    return "tabs" in Plugin.settings.settings
  
  async def get_tabs(self) -> dict[str, dict] | None:
    """
    Waits until tabs are loaded, then returns the tabs.
    """
    await self._wait_until_ready()
    user = self._ensure_user_entry(Plugin.user_id)
    tabs = user.get("tabs") or {}
    log(f"Got {len(tabs)} tabs")
    return tabs
  
  async def get_tag_overrides(self) -> dict[str, dict] | None:
    """
    Waits until tag_overrides are loaded, then returns the tag_overrides.
    """
    await self._wait_until_ready()
    user = self._ensure_user_entry(Plugin.user_id)
    tag_overrides = user.get("tag_overrides") or {}
    log(f"Got {len(tag_overrides)} tag_overrides")
    return tag_overrides

  async def get_local_collections(self) -> dict[str, dict] | None:
    """
    Waits until local_collections are loaded, then returns the local_collections.
    """
    await self._wait_until_ready()
    user = self._ensure_user_entry(Plugin.user_id)
    local_collections = user.get("local_collections") or {}
    log(f"Got {len(local_collections)} local_collections")
    return local_collections

  async def get_shared_tabs(self) -> dict[str, dict] | None:
    """
    Waits until tabs are loaded, then returns the tabs that are available from other users.
    """
    await self._wait_until_ready()
    
    tabs = {}

    for user_id, user_entry in Plugin.users_dict.items():
      if user_id != Plugin.user_id and isinstance(user_entry, dict):
        user_tabs = user_entry.get("tabs") or {}
        
        for tab_name, tab in user_tabs.items():
          if isinstance(tab, dict) and tab.get("visibleToOthers"):
            if user_id not in tabs:
              tabs[user_id] = {}
            
            tabs[user_id][tab_name] = tab

    log(f"Got shared tabs from {len(tabs)} users")
    return tabs

  async def get_tags(self) -> list[dict] | None:
    """
    Waits until tags is loaded, then returns the tags.
    """
    await self._wait_until_ready()
    log(f"Got {len(Plugin.tags)} tags")
    return Plugin.tags

  async def get_friends(self) -> list[dict] | None:
    """
    Waits until friends is loaded, then returns the friends.
    """
    await self._wait_until_ready()
    user = self._ensure_user_entry(Plugin.user_id)
    friends = user.get("friends") or []
    log(f"Got {len(friends)} friends")
    return friends

  async def get_friends_games(self) -> dict[int, list[int]] | None:
    """
    Waits until friends_games is loaded, then returns the friends_games.
    """
    await self._wait_until_ready()
    user = self._ensure_user_entry(Plugin.user_id)
    friends_games = user.get("friendsGames") or {}
    log(f"Got {len(friends_games)} friendsGames")
    return friends_games
  
  async def get_tab_profiles(self) -> dict[str, list[str]] | None:
    """
    Waits until users_dict is loaded, then returns the tab profiles.
    """
    await self._wait_until_ready()
    user = self._ensure_user_entry(Plugin.user_id)
    tab_profiles = user.get("tabProfiles") or {}
    log(f"Got {len(tab_profiles)} tab profiles")
    return tab_profiles

  # Plugin settings setters
  async def set_tabs(self, tabs: dict[str, dict]):
    await self._set_user_field("tabs", tabs)
    
  async def set_tag_overrides(self, tag_overrides: dict[str, dict]):
    await self._set_user_field("tag_overrides", tag_overrides)

  async def set_local_collections(self, local_collections: dict[str, dict]):
    await self._set_user_field("local_collections", local_collections)

  async def set_tags(self, tags: list[dict]):
    if not self.save_on_shutdown:
      return
    await self._wait_until_ready()
    if Plugin.tags == tags:
      return
    Plugin.tags = tags
    await Plugin.set_setting(self, "tags", Plugin.tags)

  async def set_friends(self, friends: list[dict]):
    await self._set_user_field("friends", friends)

  async def set_friends_games(self, friends_games: dict[str, list[int]]):
    await self._set_user_field("friendsGames", friends_games)

  async def set_tab_profiles(self, tab_profiles: dict[str, list[str]]):
    await self._set_user_field("tabProfiles", tab_profiles)

  async def read(self) -> None:
    """
    Reads the json from disk
    """
    Plugin.settings.read()
    users_dict = await Plugin.get_setting(self, "usersDict", {})
    tags = await Plugin.get_setting(self, "tags", [])
    Plugin.users_dict = users_dict if isinstance(users_dict, dict) else {}
    Plugin.tags = tags if isinstance(tags, list) else []

  T = TypeVar("T")

  # Plugin settingsManager wrappers
  async def get_setting(self, key, default: T) -> T:
    """
    Gets the specified setting from the json
    """
    return Plugin.settings.getSetting(key, default)

  async def set_setting(self, key, value: T) -> T:
    """
    Sets the specified setting in the json
    """
    Plugin.settings.setSetting(key, value)
    return value
  
  def del_setting(self, key) -> None:
    """
    Deletes the specified setting in the json
    """
    if key in Plugin.settings.settings:
      del Plugin.settings.settings[key]
      Plugin.settings.commit()

  # Asyncio-compatible long-running code, executed in a task when the plugin is loaded
  async def _main(self):
    global Initialized

    if Initialized:
      return

    Initialized = True
    ready_event = self._get_ready_event()
    ready_event.clear()

    Plugin.settings = SettingsManager(name="settings", settings_directory=os.environ["DECKY_PLUGIN_SETTINGS_DIR"])
    try:
      self.locks = TabLocks(os.environ["DECKY_PLUGIN_SETTINGS_DIR"])
    except Exception:
      error("Tab lock settings could not load; protected content will remain unavailable.")
    await Plugin.read(self)
    ready_event.set()

    log("Initializing Tab Master.")

  # Function called first during the unload process, utilize this to handle your plugin being removed
  async def _unload(self):
    global Initialized
    decky_plugin.logger.info("Unloading Tab Master.")
    if self.locks is not None:
      self.locks.lock()
    Initialized = False
    Plugin.user_id = None
    Plugin.users_dict = None
    Plugin.tags = None
    Plugin._ready_event = None

  # Migrations that should be performed before entering `_main()`.
  async def _migration(self):
    pass
