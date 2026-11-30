# Hated WoW MCP

Tools for writing World of Warcraft addons with Claude: look up the real in-game Lua
API, read Blizzard's UI source, lint addon code, find icons and FileDataIDs, and
export 3D models from your own game install. Retail, Classic, Classic Era and WoW
Forever. Needs Node 20 or newer.

```
/plugin install hated-wow-mcp --marketplace RdyGaming/hated-wow-mcp
```

## Try it

- "What does C_Item.GetItemInfo return on WoW Forever?"
- "Scaffold an addon called MyBags, then lint it for retail."
- "Find Blizzard's template for a scrolling list and show me how they use it."
- "Find the wolf creatures and export one to glTF in my Blender folder."

## What it runs, fetches and sends

- **Runs:** the `hated-wow-mcp` npm package, at the exact version in `.mcp.json`,
  through `npx`. Source: https://github.com/RdyGaming/hated-wow-mcp
- **Fetches:** on first launch, about 250 MB of reference data in the background from
  github.com, raw.githubusercontent.com, codeload.github.com and wago.tools: Blizzard's
  UI source, the community FileDataID list, texture atlas tables, table layouts and
  the key list for encrypted game files. Data is parsed, never run. Set
  `WOW_MCP_AUTO_SYNC=off` to fetch only when you ask for it.
- **Reads:** your World of Warcraft folder, if it finds one.
- **Writes:** its own cache folder, plus the folder you name when you export a model
  or scaffold an addon.
- **Sends:** nothing. No telemetry, no accounts, no uploads.

## Privacy policy

https://github.com/RdyGaming/hated-wow-mcp#privacy-policy

## Troubleshooting

Ask Claude to call `wow_data_status`. It shows whether the first download is still
running, what failed, and where the log is. `wow_data_sync` tries again.

Report problems at https://github.com/RdyGaming/hated-wow-mcp/issues

MIT licensed. Not affiliated with or endorsed by Blizzard Entertainment.
