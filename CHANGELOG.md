# Changelog

All notable changes to **AntiParkingLot** (*Prompt Parking Lot*) are documented in this file.

## [1.2.0] - 2026-12-12

### Added
- **Composer Quick-Send & Two-Row Layout:** Added one-click **▶ Send** (`Ctrl+Shift+Enter`), **↗ New Chat**, and **Clear** buttons directly in the composer alongside a dedicated metadata row.
- **Global Sidebar New Chat (`ConversationBridge`):** Added `server/conversations.mjs` (`app_list_conversations` / `app_create_conversation`) so **↗ New Chat** works directly from the Left Sidebar as well as the Side Pane.
- **Tabbed In-App Help (`? Help`):** Upgraded Help modal (`F1` / `?`) with **Quick Start**, **Shortcuts**, and **Status & Tips** tabs displaying live surface, connection, capability, and item/screenshot diagnostics.
- **Light & Dark Theme Polish:** Added high-contrast semantic CSS tokens under `:root[data-theme="light"]` for crisp readability in both Antigravity Light and Dark themes.
- **Filtering, Batch & Tag Controls:** Added a **Priority** filter (`#filter-priority`), **Select All / Deselect All**, batch **↩ Reopen** and **🗑 Delete**, inline **Tags** editing, sent-count pill (`▶ Sent N×`), **Reset Filters** empty-state button, and `/` search shortcut.
- **Multi-Image Lightbox Navigation & Safe Confirmations:** Added `‹` / `›` (`ArrowLeft` / `ArrowRight`) navigation + counter in the screenshot Lightbox and 2-click inline confirmation (`Confirm?`) for card delete, batch delete, and **Clear Done**.
- **Persistent Preferences:** Added `app_save_prefs` so the **Mark done on send** toggle persists across sessions in `parking_lot.json`.

### Fixed
- **Resilient MCP Transport & Bundling:** Switched UI bundle to IIFE (`scripts/build.mjs`) and added `createResilientTransport()` in `ui/app.js` to normalize host capabilities/context tokens safely.
- **Inline Edit State Preservation:** Prevented pasting, dropping, or removing screenshots during inline editing from discarding unsaved prompt, project, priority, or notes edits.
- **Pin-Group Reordering & Surface Guards:** Fixed `moveItem()` so `↑`/`↓` reorder respects pinned vs. unpinned boundaries, ensured **Send to Chat** never silently triggers a **New Chat**, and guarded Lightbox async image loading against rapid navigation races.
- **Worker & Network Safety:** Added child process `error` handlers in `server/voice.mjs` and `AbortSignal.timeout()` guards in `server/conversations.mjs`.

## [1.1.0] - 2026-11-25

### Added
- **Screenshot Attachments:** Paste clipboard images (`Ctrl+V` after `Win+Shift+S`), drag & drop image files onto the composer or inline card editor, or attach via **📷 Image** (`png`, `jpg`/`jpeg`, `webp`, `gif`, `bmp` up to 15 MB). Supports parking screenshot-only items or combining text + multiple screenshots.
- **Thumbnails & Lightbox Preview:** Instant client-generated WebP/JPEG thumbnail strips in the composer and parked cards (`📷 N` badge), plus a full-resolution click-to-zoom Lightbox (`Esc` to close, **📋 Copy Path**).
- **Disk Image Management & Handoff:** Saves full-resolution screenshots under `~/.gemini/config/plugin-data/anti-parking-lot/screenshots/` with reference-counted cleanup on item/draft deletion, automatic path inclusion on **Send Here** / **New Chat** / **Attach** / **Copy**, and optional `screenshots` support on `park_prompt`.
- **In-App Help Guide (`? Help`):** Added a built-in Application Help & Keyboard Shortcuts dialog accessible from the top bar (`? Help`) or via `F1` / `?`.

### Fixed
- Corrected repository URL references (`AnitParkingLot` -> `AntiParkingLot`) across manifests and documentation.

## [1.0.0] - 2026-11-24

### Added
- Antigravity Plugin + Side-Pane (`aux_pane`) and Left Sidebar (`global`) MCP App UI (`ui://parking-lot/app.html`).
- Zero-interruption idea capture with 450 ms auto-saved drafts and atomic JSON storage (`~/.gemini/config/plugin-data/anti-parking-lot/parking_lot.json`).
- Native voice-to-text dictation (`WinRT SpeechRecognizer` with offline `System.Speech` fallback on Windows, Web Speech API fallback on macOS/Linux).
- Single and batch prompt actions: **Send Here**, **New Chat**, **Attach**, **Copy**, priority tags, pinning, manual reorder, search, and project filtering.
- Cross-platform global installer (`npm run install:global` / `npm run uninstall:global`) supporting `--mode=register`, `--mode=link`, and `--mode=copy`.
- Full documentation suite and 4x resolution architecture/workflow diagrams in `documentation/`.
