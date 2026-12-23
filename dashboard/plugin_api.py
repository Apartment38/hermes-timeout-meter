"""Hermes Timeout Meter backend: one read-only route for the desktop half.

Mounted by Hermes at /api/plugins/hermes-timeout-meter/ when this plugin is
in `plugins.enabled`. The desktop settings page needs the real
`agent.clarify_timeout` to pace its ring, but on stock Desktop the canonical
owner's `config.get` never serves that key to plugins (key=full is a
presentation projection that strips `agent`). This route resolves the value
server-side instead, with the same precedence the core resolver uses
(`approval.clarify_gateway.resolve_clarify_timeout`): an explicit legacy
`clarify.timeout` wins, else `agent.clarify_timeout`, else the core default
of 90 seconds. `<= 0` means unlimited and is reported as 0.

Read-only by design: no config writes, no other config keys leave this
route. The only value exposed is one integer setting.
"""
from __future__ import annotations

try:
    from fastapi import APIRouter
except Exception:  # Allows local import/tests outside the dashboard runtime.
    class APIRouter:  # type: ignore
        def __init__(self, *_args, **_kwargs):
            pass

        def get(self, *_args, **_kwargs):
            return lambda fn: fn


router = APIRouter()

MAX_TIMEOUT_SEC = 86400
CORE_DEFAULT_SEC = 90


def _load_effective_config() -> dict:
    """The merged effective config for the active Hermes home.

    `hermes_cli.config` is the documented import for plugin backends (see the
    Desktop plugin SDK's backend section). Prefer `load_config_readonly()` when
    available to avoid a defensive deepcopy on this strictly read-only route,
    falling back to `load_config()`. Both merge defaults so
    `agent.clarify_timeout` is present (90) even when unset in the file.
    """
    import hermes_cli.config as hermes_config

    loader = getattr(hermes_config, "load_config_readonly", None) or hermes_config.load_config
    return loader() or {}


def resolve_clarify_timeout_from_config(cfg) -> int:
    """Effective clarify timeout in seconds for an effective-config bag.

    Mirrors `approval.clarify_gateway.resolve_clarify_timeout`, then applies
    the plugin's own presentation bounds: `<= 0` (unlimited) becomes 0 and
    anything above 24h is capped. Non-numeric values fall back to the core
    default, exactly like the core resolver.
    """
    if not isinstance(cfg, dict):
        return CORE_DEFAULT_SEC
    legacy_section = cfg.get("clarify")
    agent_section = cfg.get("agent")
    raw = None
    if isinstance(legacy_section, dict):
        raw = legacy_section.get("timeout")
    if raw is None and isinstance(agent_section, dict):
        raw = agent_section.get("clarify_timeout")
    if raw is None:
        raw = CORE_DEFAULT_SEC
    if isinstance(raw, bool):
        return CORE_DEFAULT_SEC
    try:
        value = int(raw)
    except (TypeError, ValueError):
        return CORE_DEFAULT_SEC
    if value <= 0:
        return 0
    return min(value, MAX_TIMEOUT_SEC)


@router.get("/clarify-timeout")
def get_clarify_timeout() -> dict:
    """GET /api/plugins/hermes-timeout-meter/clarify-timeout -> {"value": <seconds>}"""
    return {"value": resolve_clarify_timeout_from_config(_load_effective_config())}
