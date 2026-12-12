# User Guide

**Prompt Parking Lot** (`AntiParkingLot`) gives you a calm, persistent place to jot down, speak, or screenshot ideas while Antigravity is working so you never lose a train of thought or interrupt an active task.

---

## 1. Opening the Parking Lot

You can open **Parking Lot** in three ways:

1. **Side Pane (Recommended while Antigravity is working):**
   - Click the **`+`** button in the right-hand **Side Pane** header and choose **Parking Lot**.
   - Opening the panel from the `+` menu communicates directly with the plugin server—it **never** interrupts a running conversation.
2. **Left Sidebar (Full-Page Global View):**
   - Click **Parking Lot** in the Antigravity **Left Sidebar** to review and organize ideas across all projects at full width.
3. **From Chat (When Idle):**
   - Ask Antigravity: _"Open my Prompt Parking Lot"_.

---

## 2. Typing, Speaking, or Attaching Screenshots Without Interrupting Antigravity

Once the Side Pane is open:

1. **Type, Dictate (`🎤 Voice`), or Paste Screenshots (`📷 Image` / `Ctrl+V`):**
   - **Screenshots (`Ctrl+V`, Drag & Drop, or `📷 Image`):** Take a screenshot (`Win+Shift+S` on Windows) and press **`Ctrl+V`**, drag & drop image files onto the composer (or an active edit card), or click **📷 Image**. Thumbnail previews appear immediately in the composer; click any thumbnail to zoom full-size in the Lightbox (use **`←`** / **`→`** to browse multiple screenshots, **`Esc`** to close, **📋 Copy Path** to copy the disk path). You can park screenshots alongside text or on their own.
   - **In-App Voice Button (`🎤 Voice` or `Alt+V`):** Click **🎤 Voice** in the composer row and speak naturally. Your speech is transcribed directly into text inside the Parking Lot composer (using Windows Neural Speech Recognition with automatic offline `System.Speech` fallback—and browser Web Speech API fallback on macOS/Linux) without touching the active chat agent. Click **⏹ Stop** (or press `Alt+V` again) when finished.
   - **OS Voice Typing (`Win+H` / `Fn+Fn`):** Because the composer is a native `<textarea>`, Windows Voice Typing (`Win+H`) and macOS Dictation also stream punctuated speech directly into the box anytime.
   - **Auto-Saved Drafts & Clear:** As you type, dictate, or attach screenshots, your unsent draft is saved locally after 450 ms (`Draft saved`). If you close the pane or switch tabs mid-thought, your text and screenshots are restored automatically when you return. Click **Clear** in the composer action row to discard an unsent draft cleanly.
1. _(Optional)_ Add metadata before parking:
   - **Project:** Tag with a workspace/project name (autocomplete suggests existing project tags).
   - **Priority:** `🔥 High`, `⚡ Normal` (default), or `🧊 Low`.
   - **Optional note:** Add file names, line numbers, or quick reminders.
   - **📌 Pin:** Keep critical items pinned to the top of the list.
1. Press **`Ctrl+Enter`** (`Cmd+Enter` on macOS) or click **+ Park Idea**—or use **`Ctrl+Shift+Enter`** / **▶ Send** / **↗ New Chat** right from the composer for instant dispatch.

---

## 3. Sending Ideas When You Are Ready

When Antigravity finishes its current task (or whenever you want to spin off a parallel thread), every parked card gives you four ways to use it:

| Action                      | Behavior                                                                                                                                                                                                                                   |
| :-------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **▶ Send / ▶ Send to Chat** | Sends the parked idea directly into your **current conversation** (including any context note and attached screenshot file paths so Antigravity inspects the images). Automatically marks the card **Done** when _Mark done on send_ is checked (saved across sessions). |
| **↗ New Chat**              | Starts a **brand-new conversation** with that idea (and any attached screenshots) immediately—works in both the Side Pane and the Left Sidebar!                                                                                            |
| **📎 Attach**               | Attaches one or more parked ideas (and screenshot paths) as background context to your **next** chat message so you can type extra instructions in the main chat input.                                                                   |
| **📋 Copy**                 | Copies the formatted prompt text (including screenshot paths) to your clipboard.                                                                                                                                                           |

### Combining Multiple Ideas into One Prompt

Often during a 10-minute agent run, you will jot down or speak two or three related tweaks. Instead of sending them one by one:

1. Check the selection box at the top-left of 2 or more parked cards (or click **Select All** beside the status tabs).
2. Use the **Batch Action Bar** that appears above the list:
   - **▶ Send (N):** Combines all selected ideas into a clean numbered prompt (`1. ... 2. ...`) and sends it to the current chat.
   - **↗ New Chat (N):** Starts a new conversation with all selected ideas combined.
   - **📋 Copy:** Copies the numbered list to your clipboard.
   - **✓ Done / ↩ Reopen:** Marks all selected cards Done or reopens selected Done cards back to Parked.
   - **🗑 Delete:** Deletes selected cards after a 2-click safety confirmation.

---

## 4. Lifecycle & Organization

![Data Model and Lifecycle](./diagrams/03-data-model-and-lifecycle.png)

_Source: [`diagrams/03-data-model-and-lifecycle.mmd`](./diagrams/03-data-model-and-lifecycle.mmd)_

- **Reorder (`↑` / `↓`):** Move parked items up or down manually within their pinned or unpinned group.
- **Pin (`📌`):** Pinned items always stay at the top of the **Parked** list above unpinned items.
- **Edit (`✎`):** Refine the prompt text, project tag, priority, notes, comma-separated **tags**, or attached screenshots inline before sending (`Ctrl+Enter` to save, `Esc` to cancel).
- **Tabs & Filters:** Switch between **Parked**, **Done**, and **All**, filter by **Project** or **Priority**, or instant-search (`/` shortcut) across titles, prompt bodies, notes, tags, and screenshot filenames. Click **Reset Filters** if no items match.
- **Safe 2-Click Delete / Clear Done:** Clicking `✕` on a card, **🗑 Delete** on selected items, or **Clear Done** arms a 3.5-second confirmation prompt (`Del?` / `Confirm Clear?`) before removing items and cleaning up unreferenced screenshot files.

---

## 5. In-App Help & Keyboard Shortcuts

Click **`? Help`** in the top-right header bar (or press **`F1`** or **`?`** when not typing in an input) to open the tabbed **Application Help** modal inside the panel:

- **Quick Start:** Core workflow, screenshots, voice dictation, and Send / New Chat / Attach guide.
- **Shortcuts:** Complete keyboard shortcut cheatsheet and chat shorthand commands.
- **Status & Tips:** Live runtime diagnostics showing your current surface (Side Pane vs. Left Sidebar), connection state, chat/context/New Chat capabilities, and parked/screenshot counts.

| Shortcut | Action |
| :--- | :--- |
| `Ctrl+Enter` (`Cmd+Enter` on Mac) | Park the current idea or save an active card edit |
| `Ctrl+Shift+Enter` | One-click send the composer idea straight to the current chat |
| `Ctrl+V` | Paste clipboard screenshot into composer or active inline edit box |
| `Alt+V` | Start or stop built-in voice-to-text dictation |
| `Win+H` (`Fn+Fn` on Mac) | Start OS-level voice typing inside any text field |
| `/` | Focus the Search input (when not typing in a field) |
| `←` / `→` | Step through previous / next screenshot in Lightbox preview |
| `F1` or `?` | Toggle the built-in Application Help dialog |
| `Esc` | Close the Lightbox preview, close Help, or cancel active card edit |
