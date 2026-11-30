# Hated WoW MCP: the World of Warcraft addon development MCP server

[![npm](https://img.shields.io/npm/v/hated-wow-mcp)](https://www.npmjs.com/package/hated-wow-mcp)
[![license](https://img.shields.io/npm/l/hated-wow-mcp)](LICENSE)

**Zero-config out of the box, full local CASC/art/3D workstation when synced.**

Hated WoW MCP is a free, open source [Model Context Protocol](https://modelcontextprotocol.io)
server that lets AI assistants such as Claude, Cursor and VS Code look up the real
WoW Lua API, read Blizzard's own UI source, lint addon code, find icons and
FileDataIDs, and export 3D models from your local game files. It covers Retail,
Classic, Classic Era and WoW Forever. No account and no API key.

## Install the WoW MCP server

[![Install in Cursor](https://cursor.com/deeplink/mcp-install-dark.svg)](https://cursor.com/en/install-mcp?name=wow&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImhhdGVkLXdvdy1tY3AiXX0%3D)
[![Install in VS Code](https://img.shields.io/badge/VS_Code-Install_Server-0098FF?style=flat-square)](https://insiders.vscode.dev/redirect?url=vscode%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522wow%2522%252C%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522-y%2522%252C%2522hated-wow-mcp%2522%255D%257D)
[![Download for Claude Desktop](https://img.shields.io/badge/Claude_Desktop-Download_.mcpb-D97757?style=flat-square)](https://github.com/RdyGaming/hated-wow-mcp/releases/latest/download/hated-wow-mcp.mcpb)

Needs [Node 20+](https://nodejs.org). Pick your client:

**Claude Code**, in a terminal:

```bash
claude mcp add -s user wow -- npx -y hated-wow-mcp
```

or as a plugin, inside Claude Code:

```
/plugin install hated-wow-mcp --marketplace RdyGaming/hated-wow-mcp
```

Use one or the other, not both, or every tool shows up twice.

**Cursor**: click the button above, or put this in `~/.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "wow": { "command": "npx", "args": ["-y", "hated-wow-mcp"] }
  }
}
```

**Windsurf**: put this in `~/.codeium/windsurf/mcp_config.json`, then press
refresh in the MCP panel:

```json
{
  "mcpServers": {
    "wow": { "command": "npx", "args": ["-y", "hated-wow-mcp"] }
  }
}
```

**VS Code**: click the button above, or put this in `.vscode/mcp.json` (note
`servers`, not `mcpServers`):

```json
{
  "servers": {
    "wow": { "type": "stdio", "command": "npx", "args": ["-y", "hated-wow-mcp"] }
  }
}
```

**Claude Desktop**: download the
[.mcpb bundle](https://github.com/RdyGaming/hated-wow-mcp/releases/latest/download/hated-wow-mcp.mcpb)
and open it. [Codex, Cline, Antigravity and manual setup](#set-up-other-mcp-clients) are below.

That is the whole setup. Ask *"Using the WoW MCP, what does C_Item.GetItemInfo
return?"* and you should get the full 18-value signature.

## What can it do?

| When | What works |
| --- | --- |
| **Right away** | Lua API, event and type search for every client, Lua linting, TOC and XML validation, addon scaffolding |
| **After the first run syncs** (a few minutes, in the background) | Blizzard's UI source, CVars, icons, FileDataIDs, atlases, model search |
| **With World of Warcraft installed** | Export creatures, NPCs, props, buildings and terrain from your local CASC storage to glTF or OBJ with PNG textures, ready for Blender |

29 tools in all. The first launch downloads roughly 250 MB from
[public mirrors](#what-wow-data-does-it-include), more if you have several WoW clients installed.
A tool that needs data still on its way says so, and `wow_data_status` shows
progress. Set `WOW_MCP_AUTO_SYNC=off` to [turn it off](#the-first-run-sync). Questions? See the [FAQ](#faq).

> ### ☕ Support this project
> Hated WoW MCP is free and always will be. If it saves you time, you can buy me
> a coffee, it genuinely helps keep it maintained through patch cycles.
>
> ### **[buymeacoffee.com/rdygaming](https://buymeacoffee.com/rdygaming)**

Everything here is about code that runs *inside* the client. There is no
Battle.net web API in this server, no armory lookups, no auction house.

---

## Set up other MCP clients

### Claude Desktop, by hand

Edit your config file:

| OS | Path |
| --- | --- |
| Windows | `%APPDATA%\Claude\claude_desktop_config.json` |
| macOS | `~/Library/Application Support/Claude/claude_desktop_config.json` |

> **Windows Store install?** If that path doesn't exist, look under
> `%LOCALAPPDATA%\Packages\Claude_*\LocalCache\Roaming\Claude\` instead.

Add the `mcpServers` block. **If the file already has other keys, keep them**:
merge this in rather than replacing the file:

```json
{
  "mcpServers": {
    "wow": {
      "command": "npx",
      "args": ["-y", "hated-wow-mcp"],
      "env": {
        "WOW_DEFAULT_FLAVOR": "mainline"
      }
    }
  }
}
```

Then **fully quit Claude Desktop from the system tray** and reopen it, closing
the window is not enough, and the config is only read at startup.

### Other clients

It is a standard stdio MCP server, so any MCP client can run it. What differs is
the config format. The shapes below come from each client's own documentation.

| Client | Where | Format |
| --- | --- | --- |
| Cursor | `.cursor/mcp.json` in a project, or `~/.cursor/mcp.json` | same `mcpServers` JSON as above |
| Cline | MCP Servers panel, then Configure (CLI: `~/.cline/mcp.json`) | same `mcpServers` JSON |
| Antigravity | `~/.gemini/config/mcp_config.json`, or Settings, Customizations, Open MCP Config | same `mcpServers` JSON. Its docs ask for absolute command paths |
| Windsurf | `~/.codeium/windsurf/mcp_config.json` | same `mcpServers` JSON |
| VS Code | `.vscode/mcp.json`, or the `MCP: Open User Configuration` command | **`servers`**, not `mcpServers` |
| Codex | `~/.codex/config.toml` | **TOML**, see below |

**Codex** reads TOML, not JSON. Either run `codex mcp add wow -- npx -y hated-wow-mcp`
or add this to `~/.codex/config.toml`:

```toml
[mcp_servers.wow]
command = "npx"
args = ["-y", "hated-wow-mcp"]
env = { WOW_DEFAULT_FLAVOR = "mainline" }
startup_timeout_sec = 30
```

Raise `startup_timeout_sec` from Codex's default of 10. The first `npx` run has to
download the package, which took about 9 seconds on a fast connection and would
time out on a slower one. Claude Code has the same knob as `MCP_TIMEOUT`.

**On Windows**, some clients start servers without a shell, and plain `npx` then
fails to launch at all (`ENOENT`). Wrap it in `cmd`:

```json
{
  "mcpServers": {
    "wow": {
      "command": "cmd",
      "args": ["/c", "npx", "-y", "hated-wow-mcp"]
    }
  }
}
```

That starts a live server in about 4 seconds. From a
[clone](#running-from-a-clone), `"command": "node"` with the path to
`dist/index.js` starts in half a second and needs no network.

**Tool approvals.** 22 of the 29 tools only read local data and declare that
(`readOnlyHint`), so a client that prompts per call can safely skip them. The
exceptions are `wow_model_export`, `wow_creature_export`, `wow_texture_export`, `wow_map_export` and `wow_item_search` (only with `outputFile`), which write into the
folder you name, `wow_data_sync`, which downloads
into the data folder, and `wow_addon_scaffold`. The scaffold writes files only when you pass `write`,
and it refuses to overwrite an addon that already exists unless you also pass
`overwrite`. If you use auto-approve, leave that one out of the list.

See `mcp-config.example.json` in this repo for a starting file.

### The first run sync

The Lua API indexes ship inside the package. The UI source and the art data are
too large to ship, so the first launch fetches them in the background: the
exporter's table layouts and the ~149 MB listfile, then Blizzard's UI source (~44
MB per client). It takes a few minutes. Nothing waits for it, and the tools
use each part as soon as it lands.

- It runs once. Later launches only fetch what is missing, and a step that failed
  waits an hour before trying again by itself.
- Close the client partway and the next launch picks up with the unfinished step.
- Several clients share one download.
- **git** is used if you have it, for cheaper updates later, but is not required.

Refresh after a patch by asking your assistant to call `wow_data_sync`, or from a
terminal:

```bash
npx -y hated-wow-mcp sync all
```

Re-running is cheap: an unchanged listfile is revalidated rather than downloaded
again.

To keep the server off the network entirely, set `WOW_MCP_AUTO_SYNC=off` in its
`env`. Then nothing is fetched unless you run the command above or a client calls
`wow_data_sync`.

### Classic and WoW Forever

The first run, like a bare `sync all` or `sync ui-source`, indexes your default client's UI source,
retail unless you set `WOW_DEFAULT_FLAVOR`, **plus every WoW client it finds
installed**. With `_forever_` installed, WoW Forever is indexed with no
flag. With only retail installed, nothing extra is downloaded. The log says what
it chose.

To pick clients yourself, name them. That overrides the detection, and every
sync adds to the same index rather than replacing it:

```bash
npx -y hated-wow-mcp sync ui-source -- forever   # WoW Forever (Camelot)
npx -y hated-wow-mcp sync ui-source -- classic   # Mists / Cata / Wrath / TBC
npx -y hated-wow-mcp sync ui-source -- vanilla   # Classic Era
npx -y hated-wow-mcp sync ui-source -- mainline  # retail only, skip the rest
```

Each client is its own ~46 MB checkout, so a machine with all four installed
downloads about four times what a retail-only one does.

The art data follows the same rule. `sync game-data` builds the texture atlas for
your default client plus every installed one, and you can name clients the same
way (`sync game-data -- forever`). An atlas is small, a few MB, so this costs far
less than the UI source. The file index is shared by every client and is built
once.

Ask a tool about a client you have not synced and it says so and gives you the
command. It does not fall back to retail's source, which would answer with
code that may not exist on that client.

The API index for all four clients ships in the package, so `flavor: "forever"`
works on API search, linting and `.toc` validation with no sync at all. See
[Known limits](#known-limits) for what upstream does not publish for it yet.

### Verify it worked

Ask in your client: *"Using the WoW MCP, what does C_Item.GetItemInfo return?"*
You should get a full 18-value signature. Or run the server directly:

```bash
npx hated-wow-mcp --list
```

That should print all 29 tools.

### Where the data lives

Synced data never goes inside the package. That is what makes `npx` work. It
lands in your OS cache directory:

| Platform | Location |
| --- | --- |
| Windows | `%LOCALAPPDATA%\hated-wow-mcp\Cache` |
| macOS | `~/Library/Caches/hated-wow-mcp` |
| Linux | `$XDG_CACHE_HOME/hated-wow-mcp`, else `~/.cache/hated-wow-mcp` |

Set `WOW_MCP_DATA_DIR` to override, useful for putting ~280 MB on another
drive, or sharing one sync between several installs. `wow_data_status` always
reports where it resolved to and why.

---

## Running from a clone

You only need this to modify the server, or to use the
[local web UI](#browse-it-without-an-mcp-client), which is not part of the
published package. Requires **Node 20+** and **git**.

```bash
git clone https://github.com/RdyGaming/hated-wow-mcp.git
cd hated-wow-mcp
npm install
npm run build
npm run sync-all
npm test
```

`npm test` should report **113 passed, 0 failed**. On Windows, `setup.cmd` does
all five steps and prints the absolute path you need below.

A clone keeps its synced data in `data/` beside the source rather than in the OS
cache, so working on the server never disturbs an npx install you already have.

Point your client at the built entry point instead of npx:

```json
{
  "mcpServers": {
    "wow": {
      "command": "node",
      "args": ["C:\\absolute\\path\\to\\hated-wow-mcp\\dist\\index.js"]
    }
  }
}
```

On Windows, backslashes must be doubled in JSON. On macOS/Linux use a normal
path like `/Users/you/hated-wow-mcp/dist/index.js`.

See [CONTRIBUTING.md](CONTRIBUTING.md) before opening a PR.

---

## Browse it without an MCP client

Every tool also runs in a local web UI: no client, no API key, no tokens.
Useful for looking something up quickly, or for checking what a tool returns
before you wire it into a prompt.

This one needs [a clone](#running-from-a-clone); it is not part of the npm
package.

```bash
npm run web
```

Then open **<http://localhost:3001>**.

Pick a tool from the sidebar and it builds the form for you: the fields, their
types, and the help text all come from the tool's own schema, so the UI always
matches what the tool actually accepts. Results render in a Monaco editor with
a copy button.

This talks to the tools directly. It does **not** speak the MCP protocol, so
nothing here interferes with the server your client is using. Both can run
at the same time.

Two things worth knowing:

- **Run `npm run sync-all` first.** The UI is only as complete as your synced
  data; without it the UI source and game data tools return nothing.
- **Art tools show paths, not pictures.** `wow_icon_search` and friends return
  FileDataIDs and texture paths. Paste a FileDataID into
  [wago.tools](https://wago.tools) to see the actual image, or decode it to PNG
  with `wow_texture_export`.

Set `PORT` if 3001 is taken:

```bash
PORT=4000 npm run web
```

The UI's dependencies (`express`, `cors`) are dev dependencies, so a normal
`npm install` picks them up, and the MCP server itself never imports them.

---

## Configuration

All settings are optional, see `.env.example`.

| Variable | Purpose |
| --- | --- |
| `WOW_DEFAULT_FLAVOR` | Client to answer for when a tool call doesn't name one: `mainline`, `mists`, `cata`, `wrath`, `tbc`, `vanilla`, `forever`. Defaults to `mainline`. |
| `WOW_INSTALL_PATH` | Your WoW folder. Auto-detected if unset. |
| `WOW_ADDON_PATH` | AddOns folder the file tools read and write. Confines them to that directory. |
| `WOW_MCP_DATA_DIR` | Where synced data is stored. Defaults to the [OS cache directory](#where-the-data-lives). |
| `WOW_MCP_AUTO_SYNC` | Set to `off` to stop the first run from downloading the larger data sets. |

---

## What WoW data does it include?

| Data set | Contents | Source |
| --- | --- | --- |
| Lua API index | Retail: 6,440 functions, 1,785 events, 1,697 enums/structures, 6,913 globals. WoW Forever: 6,624 functions, 1,817 events. Classic and Classic Era have their own indexes | Blizzard's own generated `/api` documentation, mirrored at [Gethe/wow-ui-source](https://github.com/Gethe/wow-ui-source) |
| UI source | 4,021 files across 339 `Blizzard_*` packages, 4,045 inheritable XML templates, 3,491 mixins, 26,964 mixin methods (retail) | Same mirror |
| CVars | 1,662 console variables with defaults, categories, scope and Blizzard's own descriptions; 455 also carry usage evidence from the UI source | [Ketho/BlizzardInterfaceResources](https://github.com/Ketho/BlizzardInterfaceResources) + UI source |
| UI schema | Blizzard's `UI.xsd`, parsed for element/attribute validation | Same mirror |
| File index | 176,506 interface files including 37,125 icons, mapped to FileDataIDs | [wowdev/wow-listfile](https://github.com/wowdev/wow-listfile) |
| Atlas index | Named `SetAtlas` elements with sizes and coordinates, one index per client at an exact build (17,507 retail, 20,677 WoW Forever) | [wago.tools](https://wago.tools) DB2 exports |

The counts are from November 2026. All of it is synced from public mirrors by the scripts in `src/sync/`, so it
tracks patches without anyone hand-maintaining a list.

---

## All 29 tools

**API reference**

| Tool | Purpose |
| --- | --- |
| `wow_api_search` | Find a function with its full argument and return signature |
| `wow_api_event_search` | Find an event and its payload arguments, in order |
| `wow_api_type_search` | Find an `Enum.*`, `Constants.*` or structure table |
| `wow_api_diff` | Compare availability across Retail, Classic, Classic Era and WoW Forever |
| `wow_api_stats` | Show which indexes are loaded and when they were synced |

**Blizzard's UI source**

| Tool | Purpose |
| --- | --- |
| `wow_ui_template_search` | Find an inheritable XML template, with its inheritance chain |
| `wow_ui_mixin_search` | Find a mixin by name or by one of its methods |
| `wow_cvar_search` | Find a CVar: default, category, scope, whether it is protected, and how Blizzard uses it |
| `wow_ui_grep` | Regex-search every shipped Lua/XML files |
| `wow_ui_read_file` | Read a shipped source file in context |
| `wow_ui_list_packages` | List the `Blizzard_*` packages |

**Authoring**

| Tool | Purpose |
| --- | --- |
| `wow_lua_lint` | Removed/moved APIs, unknown events, taint, performance traps |
| `wow_xml_validate` | Validate interface XML against Blizzard's `UI.xsd` |
| `wow_toc_validate` | Validate a `.toc`: interface version, flavor suffix, file list |
| `wow_addon_scaffold` | Generate a working addon skeleton |
| `wow_install_info` | Report local installs and installed addons |

**Game data and art**

| Tool | Purpose |
| --- | --- |
| `wow_file_search` | Path ↔ FileDataID, both directions |
| `wow_icon_search` | Find an icon and get both usable reference forms |
| `wow_atlas_search` | Find a `SetAtlas` element with size and coordinates |
| `wow_data_status` | Show which game data sets are synced, and the progress of a background sync |
| `wow_data_sync` | Download or refresh the synced data in the background |

## Export World of Warcraft models to Blender

These tools read your local install directly, headless:

| Tool | Purpose |
| --- | --- |
| `wow_model_search` | Find M2 (creature, prop) and WMO (building) models by path words or FileDataID |
| `wow_model_export` | Export a model to glTF with animations (M2) or OBJ+MTL (WMO), with PNG textures beside it |
| `wow_item_search` | Search every item the client knows, with the hotfix cache (`DBCache.bin`) laid over the game files, so WoW Forever's new items are included. Filter by name, quality, binding, level, slot or new-only; optionally write the matches as JSON. It cannot say where an item drops (that data is server-side) |
| `wow_creature_search` | Find creatures and NPCs by name, creature id or display id |
| `wow_creature_export` | Export a creature or NPC to glTF with animations and its skin. Humanoid NPCs get the right race model, hair and beard geosets, the baked NPC skin and their worn armor; helms, shoulders and weapons come out as separate models with the bone each one attaches to |
| `wow_texture_export` | Decode a BLP texture to PNG |
| `wow_map_search` | Find maps by name, directory or id, and turn a world position into its terrain tile |
| `wow_map_export` | Export terrain tiles (ADT) to OBJ with a blended texture, alpha masks, or geometry only, optionally with the tile's buildings and props |

The exporter opens the CASC storage under your game folder directly and writes
into the folder you name, keeping the game's own folder layout, so the relative
texture paths in the files resolve in Blender. MTL paths use
forward slashes because Blender's importer mangles backslash-relative ones. It
needs the listfile plus table layouts from WoWDBDefs and decryption keys from
TACTKeys, all part of the first run sync; no game files are downloaded. The first export in a session takes about 30 seconds
while the storage index loads. Data synced before 0.8.0 lacks the NPC gear
tables; the next launch fetches them. Not covered yet: armor
that ships as extra skinned meshes (some recent sets), hair and face textures on
humanoids, and player characters.

---

## WoW addon Lua linter

It is built on the per-flavor index rather than a hand-written deprecation list,
so it knows things that are true *for the client you are targeting*:

```
$ wow_lua_lint --flavor mainline
local n = GetContainerNumSlots(0)

  1:9  warning  api/moved-to-namespace
      "GetContainerNumSlots" has moved into a namespace in Retail (Midnight)…
      -> C_Container.GetContainerNumSlots
```

The same code is clean on Classic, because there the global still exists. That
distinction is derived from Blizzard's data, not asserted by hand.

It also catches the taint mistakes that produce "Interface action failed because
of an AddOn": calling protected functions, reassigning Blizzard globals,
touching secure frames during combat lockdown.

**Measured false-positive rate**, checked by running both validators across
Blizzard's own shipped code:

- XML validator: **0 of 1,091** files report an error.
- Lua linter: **48 of 2,551** files (1.9%), and those are almost entirely
  correct: they are Blizzard's own `Blizzard_Deprecated*` shims, which exist
  precisely to redefine removed APIs.

---

## Keeping WoW data current after a patch

Re-run after a patch. `wow_api_stats` and `wow_data_status` show what you have
and when it was synced.

| Command | Fetches | Notes |
| --- | --- | --- |
| `npm run sync-api` | Lua API index for all four clients | ~1,700 small HTTPS requests |
| `npm run sync-ui-source` | Blizzard UI source (shallow git clone, ~44 MB) | Re-run fast-forwards |
| `npm run sync-game-data` | Listfile + atlas tables | Add `--full` for models/maps/sounds |
| `npm run sync-all` | All three | |

Those are the commands for a clone. An installed copy has no package scripts, so
it uses the `sync` subcommand instead:

```bash
npx -y hated-wow-mcp sync all
npx -y hated-wow-mcp sync game-data -- --full
```

`sync-api` is checkout-only: it regenerates data that ships inside the package,
so an installed copy gets a newer API index by upgrading rather than syncing.

The data comes from public upstream mirrors, so re-syncing picks up patch changes
without waiting on a release here. Note that those mirrors typically lag a live
patch by hours to days.

**Re-syncing is cheap when nothing changed.** The 149 MB listfile is revalidated
with its `ETag`, so an unchanged one costs a single round trip rather than a
fresh download, and the index is left alone rather than rebuilt, a no-op
`sync-game-data` finishes in about two seconds. Pass `--force` to ignore the
cache and rebuild regardless.

**The server tells you when it has gone stale.** Once a synced index is more
than 30 days old, answers drawn from it carry a one-line warning, and
`wow_data_status` reports the age of each set. Stale data is the failure mode
worth catching: a confident answer about a function or texture that a patch has
since removed is worse than no answer at all.

### wago.tools access

The atlas comes from wago.tools, which is behind bot protection. If the atlas step
reports HTTP 403, open <https://wago.tools/> in a browser, let it load, and sync
again. If that does not clear it, the site is refusing the connection outright: it blocks many datacentre, cloud and VPN IP ranges. Run it from a
normal desktop connection, with any VPN off.

This never blocks the rest of the sync. The file index in the same script comes
from GitHub and works regardless, and only `wow_atlas_search` depends on the
atlas step. The other tools are unaffected.

---

## Layout

```
src/
  config.ts            flavors, interface versions, install detection
  wowapi/              API index loading, search, rendering
  uisource/            Blizzard UI source index, template/mixin/grep search
  gamedata/            listfile and atlas lookup
  lua/                 tokenizer, analyzer, rule tables
  xml/                 UI.xsd parser, XML validator
  toc/                 .toc parser and validator
  scaffold/            addon generator
  tools/               MCP tool definitions
  sync/                the sync scripts, their shared entry point, and the first run sync
  paths.ts             bundled vs. synced data locations
server.js              local web UI backend (npm run web)
index.html             local web UI frontend
test/smoke.mjs         113 end-to-end checks against real data
data/                  bundled API indexes, plus synced ones in a clone
```

---

## Known limits

- **Widget method inheritance is not modelled.** `Frame:SetPoint` is found, but
  the server does not know that `Button` inherits it from `Frame`. Searching the
  bare method name works.
- **Classic progression flavors share one index.** Blizzard publishes generated
  docs for the clients that are actually running; Cata/Wrath/TBC map onto the
  Classic index, so answers for those are approximate.
- **WoW Forever is its own client.** It is built on the retail codebase
  (Blizzard calls the game type `camelot`) at Interface 16001, so it has its
  own index and does not share Classic Era's. Both upstream mirrors carry it,
  so it has the same five lists as retail. The Battle.net product is `wowf` and
  the install folder is `_forever_`; the old `_classic_beta_` folder from the
  beta is no longer detected.
- **Atlases are built per client, so each has to be synced.** Retail and WoW
  Forever share 16,788 atlas names, but 3,666 exist only on Forever and 720 only
  on retail, so `wow_atlas_search` answers from the client you name and says
  which build it used. A client whose atlas is not built says so and gives the
  command; it does not borrow retail's.
- **Search tools show paths, not pictures.** They return paths, FileDataIDs and
  atlas coordinates. `wow_texture_export` decodes a texture to PNG from your own
  installation.
- **The linter's scope model is approximate.** It is a lexer with a scope stack,
  not a full Lua parser. It errs toward silence on ambiguous code.

---

## Troubleshooting

**Server doesn't appear in Claude Desktop.** Fully quit from the system tray, not
just the window. Check the JSON is valid and backslashes are doubled.

**"Cannot find module ... dist/index.js".** Only applies when running from a
clone: you skipped `npm run build`, or the path in your config is wrong. It must
be absolute. On npx, use `"command": "npx", "args": ["-y", "hated-wow-mcp"]` and
there is no path to get wrong.

**UI source, art or icon lookups say data is missing.** Check `wow_data_status`: it
shows whether the first run sync is still going, what failed, and where the log is.
Call `wow_data_sync` to try again (from a clone, `npm run sync-all`).

**The atlas step fails with HTTP 403.** See [wago.tools access](#wagotools-access).

**Data seems stale after an update.** `npx` caches the package. Force the newest
release with `npx -y hated-wow-mcp@latest`, or clear it with `npm cache clean
--force`. `wow_api_stats` shows which index is actually loaded.

**"Filename too long" / "Clone succeeded, but checkout failed" (Windows).** Some
Blizzard filenames are 108 characters on their own, so a deep clone path can
exceed Windows' 260-character limit. The sync scripts pass `core.longpaths=true`
to git to handle this. If you still hit it, clone somewhere shorter, keep the
path under about 150 characters (`C:\dev\hated-wow-mcp` is plenty of room), or
enable long paths system-wide in Windows.

---

## FAQ

### What is Hated WoW MCP?

Hated WoW MCP is a free, MIT-licensed MCP server for World of Warcraft addon
development. It gives any MCP client 29 tools for looking up the in-game Lua API,
reading Blizzard's UI source, linting Lua, validating TOC and XML files, finding
game art, and exporting 3D models.

### How do I use Claude to write a WoW addon?

Run `claude mcp add -s user wow -- npx -y hated-wow-mcp`, then ask Claude Code for
the addon you want. Claude can then check each API call against the client you
target, see how Blizzard builds the same UI, scaffold the addon, and lint it before
you load the game.

### Which AI assistants and editors does it work with?

Any client that runs stdio MCP servers. Setup is documented for Claude Code, Claude
Desktop, Cursor, Windsurf, VS Code, Codex, Cline and Antigravity.

### Which versions of World of Warcraft does it support?

Retail, Mists of Pandaria Classic, Classic Era and WoW Forever each have an exact API
index. Cataclysm, Wrath and Burning Crusade Classic share the Classic index, so
answers for those are approximate.

### Do I need World of Warcraft installed?

No. API search, linting, validation, UI source and art lookups work without the game.
You need a local install to export models, textures and terrain, or to search
creatures and items.

### Do I need a Battle.net API key?

No. There are no accounts, keys or logins. It does not use the Battle.net web API; it
covers code that runs inside the game client.

### How do I export a WoW model to Blender?

With the game installed, ask your assistant to find the creature or model and export
it. Models and NPCs come out as glTF with animations and PNG textures, buildings and
terrain as OBJ, and both import into Blender.

### How do I find a FileDataID or icon for a WoW addon?

Ask for it by name. `wow_icon_search`, `wow_file_search` and `wow_atlas_search` return
the FileDataID, the texture path or the atlas name, ready to paste into Lua.

### Can it check whether an API function was removed or deprecated?

Yes. `wow_lua_lint` flags removed and moved functions, unknown events and taint
mistakes for the client you target, and `wow_api_diff` shows which clients have a
function.

### Is it an official Blizzard tool?

No. It is a community project and is not affiliated with or endorsed by Blizzard
Entertainment. It ships no Blizzard art or UI source; that data is fetched to your own
machine from public mirrors.

### Does it send my code or game data anywhere?

No. There is no telemetry and nothing is uploaded. The only network use is downloading
data from the public mirrors, which `WOW_MCP_AUTO_SYNC=off` stops from happening
automatically.

---

## Privacy policy

- **Collection:** Hated WoW MCP collects no personal data. It has no accounts, no
  telemetry and no analytics.
- **Use and storage:** it reads your local World of Warcraft files and the addon code
  you give its tools, on your machine. Downloaded reference data stays in the
  [cache folder](#where-the-data-lives) until you delete it.
- **Sharing:** nothing is uploaded or sold. Downloading data contacts GitHub,
  wago.tools and npm, which see your IP address as any website does.
- **Your AI client:** tool results go to the MCP client that asked for them, under that
  client's own privacy policy.
- **Contact:** [open an issue](https://github.com/RdyGaming/hated-wow-mcp/issues).

---

## Contributing

Issues and pull requests welcome at
[github.com/RdyGaming/hated-wow-mcp](https://github.com/RdyGaming/hated-wow-mcp).

[CONTRIBUTING.md](CONTRIBUTING.md) covers the dev setup, how the two data sets
differ, and what to know before adding a tool. Participation is governed by the
[Code of Conduct](CODE_OF_CONDUCT.md).

The most valuable report is a lookup that returns something **wrong** rather
than nothing: there is an issue template for it that asks how you verified the
real behaviour, so the fix can be checked against the game.

Found a security problem? Please report it privately. See
[SECURITY.md](SECURITY.md).

## License

MIT, see [LICENSE](LICENSE). The model exporter includes code from wow.export
(MIT, Kruithne and Marlamin); see [THIRD_PARTY.md](THIRD_PARTY.md).

Not affiliated with or endorsed by Blizzard Entertainment. World of Warcraft is a
trademark of Blizzard Entertainment, Inc. All game data is fetched at runtime
from public community mirrors and is not redistributed by this project.
