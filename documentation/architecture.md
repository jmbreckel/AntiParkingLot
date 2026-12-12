# Architecture & Design

**AntiParkingLot** is engineered around a strict UX requirement:

> _While Antigravity is busy executing a task, the user needs an always-ready scratchpad to type, voice-dictate, or paste screenshots of ideas so they aren't forgotten—without interrupting or queueing behind the active agent run—and then send one or more parked ideas to Antigravity when ready._

---

## 1. High-Level System Architecture

![System Architecture](./diagrams/01-system-architecture.png)

_Source: [`diagrams/01-system-architecture.mmd`](./diagrams/01-system-architecture.mmd)_

```mermaid
flowchart TB
    subgraph Host["Antigravity IDE Host"]
        direction TB
        SidePane["Side Pane UI (aux_pane Entrypoint)"]
        Sidebar["Left Sidebar View (global Entrypoint)"]
        ChatAgent["Active Chat Agent (Uninterrupted While Working)"]
        Discovery["Language Server Plugin Loader"]
    end

    subgraph Plugin["AntiParkingLot Plugin (Repo Folder)"]
        direction TB
        Manifests["plugin.json + mcp_config.json"]
        Skill["skills/parking-lot/SKILL.md"]
        UIApp["Bundled MCP App UI (dist/app.html)"]
        MCPServer["Node.js MCP Server (server/index.mjs)"]
        Voice["VoiceDictationManager (server/voice.mjs)"]
        Bridge["ConversationBridge (server/conversations.mjs)"]
        Store["ParkingLotStore (server/store.mjs)"]
    end

    subgraph OS["Local OS & Persistent Storage"]
        Mic["Windows Neural / Offline Speech-to-Text Mic"]
        ConvSvc["Antigravity ConversationService (HTTP+JSON)"]
        JSONFile["~/.gemini/config/plugin-data/anti-parking-lot/parking_lot.json"]
        ShotsDir["~/.gemini/config/plugin-data/anti-parking-lot/screenshots/"]
        GlobalReg["~/.gemini/config/plugins.json"]
    end

    GlobalReg -->|"Registers plugin path"| Discovery
    Discovery -->|"Loads manifest & skill"| Manifests
    Discovery -->|"Loads skill instructions"| Skill
    Discovery -->|"Spawns stdio MCP process"| MCPServer

    MCPServer -->|"Serves ui://parking-lot/app.html"| UIApp
    UIApp -->|"Renders inside"| SidePane
    UIApp -->|"Renders inside"| Sidebar

    SidePane -->|"Direct app_* / voice / screenshot calls"| MCPServer
    Sidebar -->|"Direct app_* / voice / screenshot / new-chat calls"| MCPServer
    SidePane -.->|"sendMessage / updateModelContext (Only When User Clicks Send)"| ChatAgent
    ChatAgent <-->|"park_prompt / list_parked_prompts"| MCPServer

    MCPServer <-->|"Speech-to-text stream"| Voice
    Voice <-->|"Captures & transcribes voice"| Mic
    MCPServer <-->|"CreateConversation / ListConversations"| Bridge
    Bridge <-->|"Local Connect RPC"| ConvSvc
    MCPServer <-->|"Atomic temp-file + rename"| Store
    Store <-->|"Reads & writes JSON, Draft & Prefs"| JSONFile
    Store <-->|"Saves & cleans up image files"| ShotsDir
```

### Key Architectural Layers

1. **Plugin Manifest & MCP Wiring (`plugin.json`, `mcp_config.json`):**
   - Declares the `anti-parking-lot` plugin metadata, square SVG icon (`assets/logo.svg`), suggested prompts, and stdio Node.js MCP server (`server/index.mjs`).
2. **Host-Integrated MCP App UI (`ui/template.html`, `ui/app.js` -> `dist/app.html`):**
   - Uses `@modelcontextprotocol/ext-apps` (`App`, `applyDocumentTheme`, `applyHostStyleVariables`) with a resilient `PostMessageTransport` wrapper (`createResilientTransport()`) to inherit Antigravity's live Light and Dark theme tokens (`:root` + `:root[data-theme="light"]`) cleanly across host versions.
   - Exposes both `aux_pane` (right-hand **Side Pane `+` menu**) and `global` (**Left Sidebar** full-page view) entrypoints via `_meta["com.google.antigravity/ui"]`, plus a tabbed `? Help` modal (`F1` / `?`) with live diagnostics and a multi-image Lightbox.
3. **App-Scoped Tool Channel (`visibility: ["app"]`):**
   - All Side-Pane CRUD, draft/preference auto-save, voice dictation, screenshot, and conversation-bridge operations (`app_get_state`, `app_save_draft`, `app_save_prefs`, `app_save_item`, `app_set_status`, `app_reorder_item`, `app_delete_item`, `app_voice_*`, `app_*_screenshot`, `app_*_conversations`) are marked `_meta: { ui: { visibility: ["app"] } }`.
   - These calls travel directly between the Side-Pane iframe and the local Node MCP process over JSON-RPC stdio—**completely bypassing the LLM conversation loop** while Antigravity is busy.
4. **Conversation Bridge (`server/conversations.mjs`):**
   - Connects to Antigravity's local `product.v1.ConversationService` HTTP+JSON endpoint (`ANTIGRAVITY_LS_ADDRESS` + `ANTIGRAVITY_CSRF_TOKEN`) with bounded request timeouts (`AbortSignal.timeout`), enabling **↗ New Chat** directly from the Global Sidebar as well as the Side Pane.
5. **Screenshot Storage & Thumbnail Architecture (`server/store.mjs` + `ui/app.js`):**
   - Pasted (`Ctrl+V`), dropped, or selected images generate compact client-side WebP/JPEG thumbnails (`<= 220×160`) stored inline for instant card rendering while keeping MCP `CallToolResult` payloads well under Antigravity's 1 MiB trajectory cap.
   - Full-resolution images are written atomically under `~/.gemini/config/plugin-data/anti-parking-lot/screenshots/`, loaded on-demand in the Lightbox via `app_get_screenshot`, included as file paths when dispatched to Antigravity, and garbage-collected automatically when unreferenced.
6. **Hybrid Speech-to-Text Engine (`server/voice.mjs` + `ui/app.js`):**
   - Sandboxed Electron iframes frequently restrict `webkitSpeechRecognition` or `getUserMedia`. `VoiceDictationManager` bypasses iframe limitations cleanly on Windows by driving WinRT `Windows.Media.SpeechRecognition.SpeechRecognizer` (neural/cloud speech with automatic punctuation) with an automatic offline fallback to `.NET System.Speech.Recognition.SpeechRecognitionEngine` (`DictationGrammar`), plus Web Speech API fallback on macOS/Linux.
7. **Atomic Persistence (`server/store.mjs`):**
   - Every mutation writes to `~/.gemini/config/plugin-data/anti-parking-lot/parking_lot.json.<pid>.tmp` and atomically renames over `parking_lot.json`, persisting items, drafts, and UI preferences (`prefs.autoDone`), and enforcing pin-group boundaries during reordering.

---

## 2. Zero-Interruption Capture, Voice Dictation & Send Sequence

![Zero-Interruption Workflow](./diagrams/02-zero-interruption-workflow.png)

_Source: [`diagrams/02-zero-interruption-workflow.mmd`](./diagrams/02-zero-interruption-workflow.mmd)_

---

## 3. Build & Global Discovery Pipeline

![Build and Discovery Pipeline](./diagrams/04-build-and-discovery-pipeline.png)

_Source: [`diagrams/04-build-and-discovery-pipeline.mmd`](./diagrams/04-build-and-discovery-pipeline.mmd)_

- **Single-File UI Bundle (`scripts/build.mjs`):** Bundles `ui/app.js` and `@modelcontextprotocol/ext-apps` via `esbuild` (`format: "iife"`, `minify: true`) and inlines the resulting `<script>` directly into `ui/template.html` to produce `dist/app.html`.
- **4x Resolution Diagram Renderer (`scripts/render-diagrams.mjs`):** Renders every `documentation/diagrams/*.mmd` source via headless Chromium + `mermaid` at `deviceScaleFactor: 4` into tightly cropped, high-DPI `.png` diagrams.
- **Zero-Copy Global Registration (`~/.gemini/config/plugins.json`):** Running `npm run install:global` points Antigravity's plugin loader at the repository's parent directory (`<path-to-parent-folder>`) with `"include_only": ["AntiParkingLot"]`, making the plugin globally active across every workspace.
