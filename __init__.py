"""Hermes Timeout Meter agent half.

The plugin is a Desktop UI (desktop/plugin.js) with one read-only backend
route (dashboard/plugin_api.py, GET /clarify-timeout). There are no agent
tools, commands, or hooks to register; this module exists so the unified
package loads cleanly as an agent plugin when enabled.
"""


def register(ctx):
    """Register root-level Hermes extensions (none — UI + backend only)."""
    return None
