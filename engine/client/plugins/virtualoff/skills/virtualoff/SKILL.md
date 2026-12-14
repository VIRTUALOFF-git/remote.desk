---
name: virtualoff
description: Orient on VIRTUALOFF Remote (kunkundi/virtualoff), a cross-platform remote desktop with DeskHub, terminal CLI, and MCP. Use when the user asks what VIRTUALOFF Remote is, how to connect by device ID or LAN IP, which client or doc to open, or how to contribute without inventing commands.
---

# VIRTUALOFF Remote

VIRTUALOFF Remote is a lightweight remote desktop for Windows, macOS, and Linux hosts, controlled from desktop, web, mobile, and terminal clients. It is built on MiniRTC and supports self-hosting. Website: https://remote.virtualoff.ru/ · Source: https://github.com/VIRTUALOFF-git/remote.desk · License: GPL-3.0-only.

## Pick the right surface

| Goal | Start here |
| --- | --- |
| Install a GUI client | [README downloads](https://github.com/VIRTUALOFF-git/remote.desk) or https://remote.virtualoff.ru/ |
| Connect by 9-digit device ID | [Quick start](https://github.com/VIRTUALOFF-git/remote.desk) |
| Connect by LAN IP / hostname | [Direct IP](https://github.com/VIRTUALOFF-git/remote.desk) (default port `52888`, six-character password) |
| Terminal control | skill `virtualoff-cli` · [CLI section](https://github.com/VIRTUALOFF-git/remote.desk) · [apps/cli/README.md](https://github.com/VIRTUALOFF-git/remote.desk) |
| Let an agent operate a remote PC | skill `virtualoff-mcp` · [MCP section](https://github.com/VIRTUALOFF-git/remote.desk) · [apps/mcp/README.md](https://github.com/VIRTUALOFF-git/remote.desk) |
| Build from source | skill `virtualoff-build` · [docs/BUILD_EN.md](https://github.com/VIRTUALOFF-git/remote.desk) |
| Self-host signaling / TURN | [docs/SELF_HOSTING_EN.md](https://github.com/VIRTUALOFF-git/remote.desk) · https://github.com/VIRTUALOFF-git/remote.desk |
| Linux headless host console | [docs/HEADLESS_EN.md](https://github.com/VIRTUALOFF-git/remote.desk) · [docs/COMMAND_LINE.md](https://github.com/VIRTUALOFF-git/remote.desk) |
| Trusted-device restriction | [Trusted devices](https://github.com/VIRTUALOFF-git/remote.desk) · [docs/CONNECTIONS.md](https://github.com/VIRTUALOFF-git/remote.desk) |

## Hard rules for agents

1. Prefer project docs over memory. Do not invent CLI flags, MCP tool names, ports, or settings keys.
2. Device IDs are **9 digits**. Connection passwords are entered in the UI, a hidden terminal prompt, or the MCP panel — never ask the user to paste passwords into chat, commits, or agent tool args.
3. Current CLI and MCP connect by device ID only. They do **not** support IP direct, and they cannot join a host that enables “only trusted devices”.
4. Public signaling defaults used by the CLI docs: `remote.virtualoff.ru` port `9099`. Self-hosted clients must use the same server on both ends.
5. When unsure, open [docs/README.md](https://github.com/VIRTUALOFF-git/remote.desk) (doc index) or the English user guide [docs/USER_GUIDE_EN.md](https://github.com/VIRTUALOFF-git/remote.desk).

## Repo map

- `apps/desktop` — Slint desktop controller/host (Xmake target `virtualoff`)
- `apps/cli` — terminal controller (`virtualoff-cli`)
- `apps/mcp` — local MCP server and panels (`@chunkdash/virtualoff-mcp`)
- `apps/android`, `apps/ios`, `apps/harmony` — mobile / HarmonyOS controllers
- `docs/` — user, build, self-hosting, architecture
- `localization/` — UI strings

## Feedback

Ask the user before filing GitHub issues. Desktop diagnostics: **Main menu → Feedback & suggestions → Export diagnostic logs**. Include OS versions, client versions, connection mode, and steps; scrub private data first.
