# AGENTS.md — Hermes Timeout Meter

Standing instructions for any agent working in this repository:

1. **Ensure your changes are compatible with the new Hermes Agent UI in the
   latest main commit.**
   - https://github.com/nousresearch/hermes-agent
   - Before relying on a Desktop SDK surface, config RPC, or registry, check
     it still exists on latest `main` (a fetched `origin/main`, not just the
     local checkout). If a surface moved or was removed, adapt to the new
     one rather than assuming the old shape.

2. **Ensure your changes comply with the development guidelines and remain
   eligible for marketplace / catalog submission.**
   - https://hermesagent.com/docs/developer-guide/plugins
   - https://hermesagent.com/docs/user-guide/features/plugin-catalog
   - If any requested change would violate those guidelines or jeopardise
     eligibility, **stop that task and ask the user how to proceed, with
     compliant suggestions.** Do not silently ship a non-compliant route
     (no runtime core overrides, no undocumented surfaces, no undisclosed
     reads/writes/shell/network behaviour — rules 8, 9, 12, 13, 14).

## This plugin's constraints (see also CONTRACT.md and README.md)

- **Edit `src/`, never the bundle by hand.** `desktop/plugin.js` is generated:
  `node build.mjs` concatenates `src/core.js`, `src/ui.js`, `src/host.js`.
- The desktop half may import only `@hermes/plugin-sdk`, `react`, and
  `react/jsx-runtime`; no JSX syntax (the file is not compiled).
- **Read-only toward Hermes config.** The plugin resolves
  `agent.clarify_timeout` (backend route `dashboard/plugin_api.py` first,
  then `config.get` fallbacks) to pace its ring and display it in Settings,
  with the `hermes config set …` command for the user to run themselves.
  It must never write Hermes config. Future work: if Hermes grows a dedicated
  read-only `clarify_timeout` config getter in both registries, the backend
  route can be dropped (see README “Known limits”).
- Disclose behaviour changes in README “What it touches” in the same change,
  and keep test counts there honest.

## Verify before finishing

```bash
node build.mjs
node --test src/core.test.mjs src/ui.test.mjs harness/integration.test.mjs
python3 -m unittest discover -s dashboard -p 'test_*.py'
hermes plugins validate . --json
```

All must pass. Reinstall with `./install.sh` (standalone) or the linked
package flow in the README (backend half), then confirm the installed copy
matches the built bundle.
