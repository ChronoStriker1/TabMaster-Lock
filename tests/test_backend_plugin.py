import asyncio
import importlib.util
import json
import logging
import os
from pathlib import Path
import sys
import tempfile
import types
import unittest
from unittest.mock import patch


class FakeSettingsManager:
    def __init__(self, name, settings_directory):
        self.name = name
        self.path = os.path.join(settings_directory, f"{name}.json")
        self.settings = {}
        self.commits = 0

    def read(self):
        if os.path.exists(self.path):
            with open(self.path, encoding="utf-8") as fh:
                self.settings = json.load(fh)

    def getSetting(self, key, default=None):
        return self.settings.get(key, default)

    def setSetting(self, key, value):
        self.settings[key] = value
        self.commit()

    def commit(self):
        self.commits += 1
        with open(self.path, "w", encoding="utf-8") as fh:
            json.dump(self.settings, fh)


sys.modules.setdefault("decky_plugin", types.SimpleNamespace(logger=logging.getLogger("tests")))
sys.modules.setdefault("settings", types.SimpleNamespace(SettingsManager=FakeSettingsManager))
spec = importlib.util.spec_from_file_location("tabmaster_backend_plugin", Path(__file__).parents[1] / "main.py")
backend = importlib.util.module_from_spec(spec)
spec.loader.exec_module(backend)


class PluginBackendTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.env_patch = patch.dict(
            os.environ,
            {
                "DECKY_PLUGIN_SETTINGS_DIR": self.temp.name,
                "DECKY_USER_HOME": self.temp.name,
            },
        )
        self.env_patch.start()
        self.addCleanup(self.env_patch.stop)
        self.settings_patch = patch.object(backend, "SettingsManager", FakeSettingsManager)
        self.settings_patch.start()
        self.addCleanup(self.settings_patch.stop)

        backend.Initialized = False
        backend.Plugin.user_id = None
        backend.Plugin.users_dict = None
        backend.Plugin.tags = None
        backend.Plugin._ready_event = None
        self.plugin = backend.Plugin()

    async def asyncTearDown(self):
        await self.plugin._unload()

    async def test_wait_until_ready_wakes_immediately_on_main(self):
        getter_task = asyncio.create_task(self.plugin.get_tags())
        await asyncio.sleep(0)
        self.assertFalse(getter_task.done())

        await self.plugin._main()
        result = await asyncio.wait_for(getter_task, timeout=0.05)
        self.assertEqual(result, [])

    async def test_unchanged_setters_skip_redundant_disk_commits(self):
        await self.plugin._main()
        await self.plugin.set_active_user_id("u1")
        initial_commits = backend.Plugin.settings.commits

        tabs = {"AllGames": {"id": "AllGames", "title": "All Games", "position": 0}}
        await self.plugin.set_tabs(tabs)
        self.assertEqual(backend.Plugin.settings.commits, initial_commits + 1)

        # Identical payload must not rewrite settings.json
        await self.plugin.set_tabs({"AllGames": {"id": "AllGames", "title": "All Games", "position": 0}})
        self.assertEqual(backend.Plugin.settings.commits, initial_commits + 1)

        tags = [{"tag": 19, "string": "Action"}]
        await self.plugin.set_tags(tags)
        self.assertEqual(backend.Plugin.settings.commits, initial_commits + 2)
        await self.plugin.set_tags([{"tag": 19, "string": "Action"}])
        self.assertEqual(backend.Plugin.settings.commits, initial_commits + 2)

    async def test_getters_handle_missing_subkeys_safely(self):
        await self.plugin._main()
        backend.Plugin.users_dict["u-sparse"] = {}
        await self.plugin.set_active_user_id("u-sparse")

        self.assertEqual(await self.plugin.get_tabs(), {})
        self.assertEqual(await self.plugin.get_friends(), [])
        self.assertEqual(await self.plugin.get_friends_games(), {})
        self.assertEqual(await self.plugin.get_tag_overrides(), {})
        self.assertEqual(await self.plugin.get_local_collections(), {})
        self.assertEqual(await self.plugin.get_tab_profiles(), {})

    async def test_remove_legacy_settings_handles_missing_keys_with_single_commit(self):
        await self.plugin._main()
        backend.Plugin.settings.settings["tabs"] = {"old": {}}
        before = backend.Plugin.settings.commits

        await self.plugin.remove_legacy_settings()
        self.assertNotIn("tabs", backend.Plugin.settings.settings)
        self.assertEqual(backend.Plugin.settings.commits, before + 1)

        # Second call with no legacy keys does not throw or commit
        await self.plugin.remove_legacy_settings()
        self.assertEqual(backend.Plugin.settings.commits, before + 1)

    async def test_restore_rejects_non_object_json_and_backup_is_atomic(self):
        await self.plugin._main()
        await self.plugin.set_active_user_id("u1")

        bad_path = os.path.join(self.temp.name, "bad.json")
        with open(bad_path, "w", encoding="utf-8") as fh:
            json.dump(["not", "a", "dict"], fh)

        self.assertFalse(await self.plugin.restore_settings(bad_path))
        self.assertTrue(self.plugin.save_on_shutdown)

        backup_path = os.path.join(self.temp.name, "backup.json")
        self.assertTrue(await self.plugin.backup_settings(backup_path))
        self.assertTrue(os.path.exists(backup_path))
        self.assertEqual([f for f in os.listdir(self.temp.name) if f.startswith(".tabmaster-backup-")], [])

        self.assertTrue(await self.plugin.restore_settings(backup_path))
        self.assertFalse(self.plugin.save_on_shutdown)

    async def test_unload_relocks_and_allows_clean_reload(self):
        await self.plugin._main()
        await self.plugin.set_active_user_id("u1")
        pin = "123456"
        self.assertTrue((await self.plugin.authenticate_tab("u1", "protect", "secret", pin))["ok"])
        self.assertTrue((await self.plugin.authenticate_tab("u1", "unlock", "secret", pin))["ok"])
        self.assertEqual(self.plugin.locks.status("u1")["unlocked"], ["secret"])

        await self.plugin._unload()
        self.assertFalse(backend.Initialized)
        self.assertEqual(self.plugin.locks.unlocked, set())

        reloaded = backend.Plugin()
        await reloaded._main()
        await reloaded.set_active_user_id("u1")
        self.assertEqual(reloaded.locks.status("u1")["protected"], ["secret"])
        self.assertEqual(reloaded.locks.status("u1")["unlocked"], [])

    async def test_export_and_import_single_tab_json(self):
        await self.plugin._main()
        tab = {
            "id": "custom-1",
            "title": "Cozy",
            "position": 0,
            "filters": [{"type": "installed", "inverted": False, "params": {"installed": True}}],
            "filtersMode": "and",
            "categoriesToInclude": 1,
        }
        dest = os.path.join(self.temp.name, "tab_Cozy.json")
        self.assertTrue(await self.plugin.export_tab_json(dest, tab))
        self.assertEqual([f for f in os.listdir(self.temp.name) if f.startswith(".tabmaster-export-")], [])

        imported = await self.plugin.import_tab_json(dest)
        self.assertEqual(imported["title"], "Cozy")
        self.assertEqual(len(imported["filters"]), 1)

        bad_path = os.path.join(self.temp.name, "bad_tab.json")
        with open(bad_path, "w", encoding="utf-8") as fh:
            json.dump({"title": "MissingFilters"}, fh)
        self.assertIsNone(await self.plugin.import_tab_json(bad_path))


if __name__ == "__main__":
    unittest.main()
