// Builds build/hated-wow-mcp.mcpb, the one-click bundle for Claude Desktop.
//
// It starts from `npm pack`, never from the working tree: a checkout's data/
// holds synced Blizzard-derived files that must not be redistributed.
import { execSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";

const { ALL_TOOLS } = await import("../dist/server.js");
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const stage = "build/package";
const run = (command, cwd = ".") => execSync(command, { cwd, stdio: "inherit" });

rmSync("build", { recursive: true, force: true });
mkdirSync("build");
run("npm pack --ignore-scripts --pack-destination build");
run(`tar -xzf ${pkg.name}-${pkg.version}.tgz`, "build");
cpSync("package-lock.json", `${stage}/package-lock.json`);
cpSync("plugin/.claude-plugin/icon.png", `${stage}/icon.png`);
run("npm ci --omit=dev --ignore-scripts --no-audit --no-fund", stage);

writeFileSync(
  `${stage}/manifest.json`,
  JSON.stringify(
    {
      manifest_version: "0.3",
      name: pkg.name,
      display_name: "Hated WoW MCP",
      icon: "icon.png",
      version: pkg.version,
      description: "World of Warcraft addon development: Lua API, Blizzard's UI source, art lookups and 3D export.",
      author: { name: pkg.author, url: "https://github.com/RdyGaming" },
      repository: { type: "git", url: "https://github.com/RdyGaming/hated-wow-mcp" },
      homepage: pkg.homepage,
      support: pkg.bugs.url,
      license: pkg.license,
      privacy_policies: [`${pkg.homepage.split("#")[0]}#privacy-policy`],
      keywords: pkg.keywords,
      server: {
        type: "node",
        entry_point: "dist/index.js",
        mcp_config: {
          command: "node",
          args: ["${__dirname}/dist/index.js"],
          env: {
            WOW_DEFAULT_FLAVOR: "${user_config.flavor}",
            WOW_INSTALL_PATH: "${user_config.install_path}",
          },
        },
      },
      user_config: {
        flavor: {
          type: "string",
          title: "Default client",
          description: "mainline, mists, cata, wrath, tbc, vanilla or forever",
          default: "mainline",
          required: false,
        },
        install_path: {
          type: "directory",
          title: "World of Warcraft folder",
          description: "Only needed if the game is not in a standard location.",
          required: false,
        },
      },
      tools: ALL_TOOLS.map((t) => ({ name: t.name, description: t.config.title })),
      compatibility: { platforms: ["win32", "darwin", "linux"], runtimes: { node: ">=20" } },
    },
    null,
    2,
  ),
);

const forbidden = readdirSync(stage, { recursive: true })
  .map((p) => String(p).replace(/\\/g, "/"))
  .filter((p) => /^data\/(uisource|files-index|atlas-index|wowexport|\.cache|sync)/.test(p));
if (forbidden.length) throw new Error(`synced game data in the bundle: ${forbidden.join(", ")}`);

run(`npx -y @anthropic-ai/mcpb@2.1.2 pack ${stage} build/${pkg.name}.mcpb`);
