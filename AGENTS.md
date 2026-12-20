# LibreMiles

- Expo mobile app in `apps/mobile/`, static website in `apps/website/`, Supabase backend in `supabase/`, design references in `design/`. See [docs/](docs/README.md) for architecture, operations and scope. Keep design tooling separate from application dependencies.
- For UI tasks, find the relevant key in `design/screens.js`. Inspect both theme references under `design/screenshots/` and the matching HTML under `design/stitch/`. Open only the screens needed for the task.
- Use the smooth teal wallet with two mint cards and a silver plane. See `design/brand/icons/expo/` for launcher assets and `design/brand/icons/ui/` for interface SVGs. Keep the logo and page background continuous.
- Keep the prototype's example balances and simulated sign-in separate from production integrations. Never put real credentials, cookies or session exports in fixtures.
- For changes to the references, follow [the design guide](design/README.md). Run `python3 design/stitch_preview.py --check` to check the snapshot. For demo or gallery changes, run `npm --prefix design test` after installing design dependencies. App-only work does not require rebuilding every design.
- Use Antigravity for coding and IntelliJ IDEA MCP for code inspection and diagnostics whenever available. If either is unavailable, note the limitation and continue with the available tools. When calling IntelliJ IDEA MCP on this repository, pass `projectPath: "/Users/ashishpatel/pateash/milesapp"` alongside local CLI checks.
