# AntiParkingLot — Prompt Parking Lot for Antigravity

An Antigravity **Plugin + Side-Pane MCP App** designed for one core workflow: **type, voice-dictate, or paste screenshots while Antigravity is busy working without interrupting the active run, then send them when you're ready.**

![Prompt Parking Lot Side-Pane UI](./assets/screenshot.png)

## Quick Install (Global on Antigravity)

Requires **Node.js 18+** and **Antigravity**.

```powershell
git clone https://github.com/jmbreckel/AntiParkingLot.git
cd AntiParkingLot
npm run install:global
```

`npm run install:global` installs dependencies, builds `dist/app.html`, and registers the plugin globally in `~/.gemini/config/plugins.json` (no Antigravity restart required). Once installed, open **Parking Lot** from the right-hand **Side Pane `+` menu** or the **Left Sidebar** in any workspace.

See the **[Installation Guide](./documentation/installation.md)** for alternative install modes (`--mode=link`, `--mode=copy`), manual setup, updating, uninstalling (`npm run uninstall:global`), and troubleshooting.

## Quick Highlights

1. **Zero-Interruption Side Pane (`+` → Parking Lot):**
   - Open **Parking Lot** from the right-hand **Side Pane `+` menu** or **Left Sidebar** anytime—even mid-run while Antigravity is working.
   - Type, click **🎤 Voice** (`Alt+V`, or `Win+H`), or attach screenshots via **Ctrl+V paste**, **drag & drop**, or **📷 Image** (with inline thumbnail previews and click-to-zoom Lightbox with `←`/`→` navigation).
   - Clicking **+ Park Idea** (`Ctrl+Enter`) persists directly to `~/.gemini/config/plugin-data/anti-parking-lot/` (`parking_lot.json` + `screenshots/`) without interrupting or queueing messages on the active agent.
   - Unsent composer text, metadata, and pasted screenshots auto-save locally (450 ms debounce) so switching tabs never loses a half-typed thought or snip.

2. **Send When Ready (Composer, Single Card, or Batch):**
   - **▶ Send / ▶ Send to Chat (`Ctrl+Shift+Enter`)** — One-click sends the parked idea (plus notes & attached screenshot paths) straight into your current conversation once Antigravity is ready.
   - **↗ New Chat** — Spins off a brand-new conversation immediately—works from both the Side Pane and the Left Sidebar (`ConversationBridge`).
   - **📎 Attach** — Attaches parked ideas (and screenshot paths) as context to your next message.
   - **Batch Combine & Filters** — Filter by status, project, priority, or keyword (`/`), click **Select All** or check cards to **▶ Send (N)**, **↗ New Chat (N)**, **✓ Done**, **↩ Reopen**, or **🗑 Delete**.
   - **Light/Dark Theme & Tabbed ? Help (`F1` / `?`)** — Automatically adapts to Antigravity's Light/Dark theme and includes a tabbed **Quick Start / Shortcuts / Status & Tips** guide inside the panel.

## Architecture

![System Architecture](./documentation/diagrams/01-system-architecture.png)

## Documentation

Full guides and `4x` resolution architectural/workflow diagrams (`.mmd` + `.png`) are available in **[`/documentation`](./documentation/README.md)**:

- **[Installation Guide](./documentation/installation.md)**
- **[Instructions & Conversation Workflow (`instruction.md`)](./instruction.md)**
- **[Documentation Index & Diagram Gallery](./documentation/README.md)**
- **[User Guide](./documentation/user-guide.md)**
- **[Architecture & Design](./documentation/architecture.md)**
- **[MCP & Storage Reference](./documentation/mcp-reference.md)**

## Project Layout

```text
AntiParkingLot/
├── plugin.json                  # Antigravity plugin manifest
├── mcp_config.json              # Launches Node.js MCP App server
├── assets/
│   ├── logo.svg                 # Square plugin icon
│   └── screenshot.png           # Side-Pane UI screenshot
├── documentation/               # Guides + Mermaid (.mmd) & 4x PNG diagrams
│   ├── README.md
│   ├── installation.md
│   ├── architecture.md
│   ├── user-guide.md
│   ├── mcp-reference.md
│   └── diagrams/
├── server/
│   ├── index.mjs                # MCP server (tools + ui://parking-lot/app.html resource)
│   ├── store.mjs                # Atomic JSON persistence, prefs, drafts & screenshots/
│   ├── voice.mjs                # Native Windows neural/offline speech-to-text engine
│   └── conversations.mjs        # ConversationService HTTP+JSON bridge for New Chat
├── ui/
│   ├── template.html            # Light/Dark host-themed UI shell & tabbed Help modal
│   └── app.js                   # @modelcontextprotocol/ext-apps client + resilient transport
├── dist/app.html                # Bundled single-file MCP App UI
├── scripts/
│   ├── build.mjs                # esbuild single-file UI bundler
│   ├── install-global.mjs       # Cross-platform global Antigravity installer
│   └── render-diagrams.mjs      # Headless 4x resolution Mermaid-to-PNG renderer
├── test/verify_mcp.mjs          # End-to-end MCP server, voice metadata & UI test
└── skills/parking-lot/SKILL.md  # Optional chat workflow instructions
```

## Development & Scripts

```powershell
npm install              # Install runtime and build dependencies
npm run build            # Bundle ui/ into dist/app.html
npm run build:diagrams   # Re-render 4x PNG diagrams from documentation/diagrams/*.mmd
npm test                 # Run end-to-end MCP server, voice metadata & UI verification
npm run install:global   # Build and register globally in Antigravity
npm run uninstall:global # Remove global registration (preserves saved ideas)
```

## Contributing & License

- Contributions, bug reports, and feature requests are welcome — see [CONTRIBUTING.md](./CONTRIBUTING.md) and [CHANGELOG.md](./CHANGELOG.md).
- Licensed under the [MIT License](./LICENSE).
