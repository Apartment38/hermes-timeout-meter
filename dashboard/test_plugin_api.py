"""Unit tests for the timeout-meter backend route (no network, no Hermes home).

Run: python3 -m unittest discover -s dashboard -p 'test_*.py'
"""
import unittest
from unittest import mock

import plugin_api


class ResolveClarifyTimeoutTests(unittest.TestCase):
    def test_agent_value_wins_when_no_legacy(self):
        cfg = {"agent": {"clarify_timeout": 900}}
        self.assertEqual(plugin_api.resolve_clarify_timeout_from_config(cfg), 900)

    def test_explicit_legacy_wins_over_agent(self):
        cfg = {"agent": {"clarify_timeout": 900}, "clarify": {"timeout": 42}}
        self.assertEqual(plugin_api.resolve_clarify_timeout_from_config(cfg), 42)

    def test_unset_defaults_to_core_90(self):
        self.assertEqual(plugin_api.resolve_clarify_timeout_from_config({}), 90)
        self.assertEqual(plugin_api.resolve_clarify_timeout_from_config({"agent": {}}), 90)

    def test_non_numeric_falls_back_to_core_default(self):
        cfg = {"agent": {"clarify_timeout": "later"}}
        self.assertEqual(plugin_api.resolve_clarify_timeout_from_config(cfg), 90)
        self.assertEqual(
            plugin_api.resolve_clarify_timeout_from_config({"agent": {"clarify_timeout": ""}}), 90
        )
        self.assertEqual(
            plugin_api.resolve_clarify_timeout_from_config({"agent": {"clarify_timeout": False}}), 90
        )
        self.assertEqual(
            plugin_api.resolve_clarify_timeout_from_config({"agent": {"clarify_timeout": True}}), 90
        )

    def test_non_positive_is_unlimited_zero(self):
        self.assertEqual(
            plugin_api.resolve_clarify_timeout_from_config({"agent": {"clarify_timeout": 0}}), 0
        )
        self.assertEqual(
            plugin_api.resolve_clarify_timeout_from_config({"agent": {"clarify_timeout": -5}}), 0
        )

    def test_caps_at_24h(self):
        cfg = {"agent": {"clarify_timeout": 999999}}
        self.assertEqual(plugin_api.resolve_clarify_timeout_from_config(cfg), 86400)

    def test_non_dict_config_defaults(self):
        self.assertEqual(plugin_api.resolve_clarify_timeout_from_config(None), 90)


class RouteTests(unittest.TestCase):
    def test_get_clarify_timeout_reads_effective_config(self):
        cfg = {"agent": {"clarify_timeout": 900}}
        with mock.patch.object(plugin_api, "_load_effective_config", return_value=cfg):
            self.assertEqual(plugin_api.get_clarify_timeout(), {"value": 900})


if __name__ == "__main__":
    unittest.main()
