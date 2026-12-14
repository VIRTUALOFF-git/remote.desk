---
name: virtualoff-build
description: Build VIRTUALOFF Remote from this repository with Git, Xmake, and platform toolchains. Use for desktop client, CLI-only, packaging pointers, headless Linux host console, or self-hosted client settings — not for inventing unsupported flags.
---

# Build and deploy VIRTUALOFF Remote

Authoritative guides: [docs/BUILD_EN.md](https://github.com/VIRTUALOFF-git/remote.desk) (desktop), [apps/cli/README.md](https://github.com/VIRTUALOFF-git/remote.desk) / [apps/cli/docs/terminal-client.md](https://github.com/VIRTUALOFF-git/remote.desk) (CLI), [apps/mcp/DEVELOPMENT.md](https://github.com/VIRTUALOFF-git/remote.desk) (MCP), [docs/SELF_HOSTING_EN.md](https://github.com/VIRTUALOFF-git/remote.desk), [docs/HEADLESS_EN.md](https://github.com/VIRTUALOFF-git/remote.desk), [docs/COMMAND_LINE.md](https://github.com/VIRTUALOFF-git/remote.desk).

## Clone

```sh
git clone --recurse-submodules https://github.com/VIRTUALOFF-git/remote.desk
cd virtualoff
```

Needs **Git**, **Xmake 3.1.1+**, and the platform C++/SDK toolchain. First builds fetch tools and archives via Xmake (CMake 3.x ≥ 3.21 and < 4.0, Rust 1.95.0, and others per [docs/BUILD_EN.md](https://github.com/VIRTUALOFF-git/remote.desk)).

## Desktop client

Configure version with `--VIRTUALOFF_VERSION` when packaging. Examples from [docs/BUILD_EN.md](https://github.com/VIRTUALOFF-git/remote.desk):

**Windows (x64, developer PowerShell):**

```powershell
xmake f -c -p windows -a x64 -m release --VIRTUALOFF_VERSION=1.4.3 --USE_CUDA=false -y
xmake b -vy virtualoff
xmake r virtualoff
```

**macOS:**

```bash
xmake f -c -m release --target_minver=14.0 --VIRTUALOFF_VERSION=1.4.3 --USE_CUDA=false -y
xmake b -vy virtualoff
xmake r virtualoff
```

**Linux:** follow [docs/BUILD_EN.md#linux](https://github.com/VIRTUALOFF-git/remote.desk) for distro packages and the optional virtual-desktop Xfce build.

Default Xmake options build the desktop target and leave the CLI off. Packaging/signing scripts live under `apps/desktop/scripts/`.

## CLI only

```sh
./apps/cli/scripts/prepare-deps.sh
xmake f -y --VIRTUALOFF_BUILD_DESKTOP=n --VIRTUALOFF_BUILD_CLI=y --USE_CUDA=n -m release
xmake build virtualoff-cli
```

Restore desktop-only defaults with:

```sh
xmake f -y --VIRTUALOFF_BUILD_DESKTOP=y --VIRTUALOFF_BUILD_CLI=n
```

## MCP from source

Build `virtualoff-cli` first, then:

```sh
cd apps/mcp
npm ci
npm run build
```

From `apps/mcp`, start the Node server with the absolute path to the CLI you built. For example, on macOS arm64:

```sh
node dist/main.js serve --stdio --native-binary "$PWD/../../build/macosx/arm64/release/virtualoff-cli"
```

You can also set `VIRTUALOFF_NATIVE_BINARY` in the MCP server’s environment. The `build-cli` workflow produces platform packages with the native CLI bundled. The `build-mcp` workflow produces the generic MCP package.

## Linux headless host console

ID-mode headless only. If the host is set to IP-direct-only, the console exits. Start with the VIRTUALOFF Remote user:

```sh
virtualoff --headless
# or from a configured build tree:
xmake r virtualoff --headless
```

Type commands **in that same console** (not as separate `virtualoff settings …` argv):

| Command | Purpose |
| --- | --- |
| `status` | Device ID, online state, ID password |
| `settings show` | Show settings |
| `settings set server_host <addr>` | Self-hosted signaling host |
| `settings set server_port <1–65535>` | Signaling port |
| `settings set self_hosted <on\|off>` | Toggle self-hosted |
| `settings set turn <off\|auto\|udp\|tcp>` | Relay mode |
| `password` / `random` | Set or randomize 6-character ID password |
| `help` / `quit` | Help / exit |

## Windows service helpers (installed Release)

From an admin shell in the install directory ([docs/COMMAND_LINE.md](https://github.com/VIRTUALOFF-git/remote.desk)):

- `virtualoff_service.exe --ping` / `--status` → JSON on stdout; check `ok`
- `Virtualoff.exe --unattended-status` → unattended host status (may include secrets)
- `Virtualoff.exe --service-help` and related `--service-*` / `--unattended-*` / driver flags as documented there

Portable and Debug builds do not offer the unattended auto-start switch.

## Self-hosting clients

Deploy [virtualoff-server](https://github.com/VIRTUALOFF-git/remote.desk) with its Compose/`env` files, then on desktop clients: **Settings → General → Self-Hosted Config** — set address and signaling port, enable, save on **both** ends. Trust the TLS root when using the server’s self-signed cert ([docs/SELF_HOSTING_EN.md](https://github.com/VIRTUALOFF-git/remote.desk)). Device IDs belong to a server; changing servers can change IDs.

## Mobile / HarmonyOS

Use the platform READMEs under `apps/ios`, `apps/android`, and `apps/harmony` rather than the desktop Xmake root project.
