import {
  App,
  PostMessageTransport,
  McpUiInitializeResultSchema,
  McpUiHostContextChangedNotificationSchema,
  McpUiHostStylesSchema,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';

const app = new App({ name: 'Prompt Parking Lot', version: '1.2.0' }, {});

function applyRawHostContext(ctx) {
  if (!ctx || typeof ctx !== 'object') return;
  if (ctx.theme === 'light' || ctx.theme === 'dark') {
    applyDocumentTheme(ctx.theme);
  }
  if (ctx.styles?.variables && typeof ctx.styles.variables === 'object') {
    const cleanVars = {};
    for (const [k, v] of Object.entries(ctx.styles.variables)) {
      if (typeof k === 'string' && k.startsWith('--') && typeof v === 'string') {
        cleanVars[k] = v;
      }
    }
    applyHostStyleVariables(cleanVars);
  }
}

function sanitizeHostContextForSdk(rawCtx) {
  if (!rawCtx || typeof rawCtx !== 'object') return {};
  const out = {};
  if (rawCtx.theme === 'light' || rawCtx.theme === 'dark') {
    out.theme = rawCtx.theme;
  }
  if (['inline', 'fullscreen', 'pip'].includes(rawCtx.displayMode)) {
    out.displayMode = rawCtx.displayMode;
  } else if (rawCtx.displayMode) {
    out.displayMode = 'inline';
  }
  if (['web', 'desktop', 'mobile'].includes(rawCtx.platform)) {
    out.platform = rawCtx.platform;
  }
  if (typeof rawCtx.locale === 'string') out.locale = rawCtx.locale;
  if (typeof rawCtx.timeZone === 'string') out.timeZone = rawCtx.timeZone;
  if (typeof rawCtx.userAgent === 'string') out.userAgent = rawCtx.userAgent;
  if (rawCtx.styles?.variables && typeof rawCtx.styles.variables === 'object') {
    const safeVars = {};
    for (const [k, v] of Object.entries(rawCtx.styles.variables)) {
      if (typeof v === 'string' && McpUiHostStylesSchema.safeParse({ variables: { [k]: v } }).success) {
        safeVars[k] = v;
      }
    }
    out.styles = { variables: safeVars };
  }
  return out;
}

function createResilientTransport() {
  const inner = new PostMessageTransport(window.parent, null);
  let initReqId = null;

  const origSend = inner.send.bind(inner);
  inner.send = async (message, options) => {
    if (message && message.method === 'ui/initialize' && message.id !== undefined) {
      initReqId = message.id;
    }
    return origSend(message, options);
  };

  const proxy = {
    start: async () => {
      inner.onclose = () => proxy.onclose?.();
      inner.onerror = (err) => proxy.onerror?.(err);
      inner.onmessage = (msg) => {
        if (msg && initReqId !== null && msg.id === initReqId && msg.result && typeof msg.result === 'object') {
          applyRawHostContext(msg.result.hostContext);
          if (!McpUiInitializeResultSchema.safeParse(msg.result).success) {
            const r = msg.result;
            const rawCaps = r.hostCapabilities && typeof r.hostCapabilities === 'object' ? r.hostCapabilities : {};
            const safeCaps = {};
            for (const key of ['serverTools', 'serverResources', 'openLinks', 'downloadFile', 'logging']) {
              if (rawCaps[key] && typeof rawCaps[key] === 'object') safeCaps[key] = {};
            }
            for (const key of ['message', 'updateModelContext']) {
              if (rawCaps[key]) safeCaps[key] = { text: {} };
            }
            msg = {
              ...msg,
              result: {
                protocolVersion: typeof r.protocolVersion === 'string' ? r.protocolVersion : '2026-01-26',
                hostInfo: {
                  name: typeof r.hostInfo?.name === 'string' ? r.hostInfo.name : 'Antigravity',
                  version: typeof r.hostInfo?.version === 'string' ? r.hostInfo.version : '1.0.0',
                },
                hostCapabilities: safeCaps,
                hostContext: sanitizeHostContextForSdk(r.hostContext),
              },
            };
          }
        } else if (msg && msg.method === 'ui/notifications/host-context-changed' && msg.params) {
          applyRawHostContext(msg.params);
          if (!McpUiHostContextChangedNotificationSchema.safeParse(msg).success) {
            msg = {
              ...msg,
              params: sanitizeHostContextForSdk(msg.params),
            };
          }
        }
        proxy.onmessage?.(msg);
      };
      await inner.start();
    },
    send: (message, options) => inner.send(message, options),
    close: () => inner.close(),
    onclose: undefined,
    onerror: undefined,
    onmessage: undefined,
  };
  return proxy;
}

const state = {
  allItems: [],
  projects: [],
  stats: { total: 0, parked: 0, done: 0, pinned: 0 },
  tab: 'parked',
  projectFilter: '',
  priorityFilter: '',
  search: '',
  editingId: null,
  editingDraft: null,
  editingScreenshots: [],
  composerScreenshots: [],
  fullImageCache: new Map(),
  selectedIds: new Set(),
  attachedIds: new Set(),
  draftHydrated: false,
  prefsHydrated: false,
  autoDone: true,
  helpTab: 'quickstart',
  confirmAction: null,
  canSendMessage: false,
  canUpdateContext: false,
  canCreateConversation: false,
  recentConversations: [],
  connected: false,
  voice: {
    active: false,
    mode: null, // 'server' | 'browser'
    cursor: 0,
    pollTimer: null,
    browserRec: null,
  },
};

let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.style.display = 'block';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.style.display = 'none';
  }, 2400);
}

let draftStatusTimer = null;
function setDraftStatus(text, sticky = false) {
  const el = document.getElementById('draft-status');
  if (!el) return;
  el.textContent = text;
  clearTimeout(draftStatusTimer);
  if (text && !sticky) {
    draftStatusTimer = setTimeout(() => {
      el.textContent = '';
    }, 2000);
  }
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatRelTime(iso) {
  if (!iso) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

function appendDictatedText(segment) {
  const clean = String(segment || '').trim();
  if (!clean) return;
  const promptEl = document.getElementById('input-prompt');
  if (!promptEl) return;
  const cur = promptEl.value;
  const sep = cur && !/\s$/.test(cur) ? ' ' : '';
  promptEl.value = `${cur}${sep}${clean}`;
  promptEl.scrollTop = promptEl.scrollHeight;
  scheduleDraftSave();
}

function setVoiceUiState(active, previewText = '') {
  state.voice.active = active;
  const voiceBtn = document.getElementById('btn-voice');
  const composerBox = document.getElementById('composer-box');
  const previewEl = document.getElementById('voice-preview');

  if (voiceBtn) {
    voiceBtn.classList.toggle('active', active);
    voiceBtn.textContent = active ? '⏹ Stop' : '🎤 Voice';
  }
  if (composerBox) {
    composerBox.classList.toggle('listening', active);
  }
  if (previewEl) {
    if (active) {
      previewEl.style.display = 'flex';
      previewEl.textContent = previewText
        ? `🎙️ "${previewText}…"`
        : '🎙️ Listening… speak your idea clearly (click Stop when finished)';
    } else {
      previewEl.style.display = 'none';
      previewEl.textContent = '';
    }
  }
}

function hydrateDraftOnce(draft) {
  if (state.draftHydrated) return;
  state.draftHydrated = true;
  if (!draft || typeof draft !== 'object') return;

  const promptEl = document.getElementById('input-prompt');
  const notesEl = document.getElementById('input-notes');
  const projEl = document.getElementById('input-project');
  const prioEl = document.getElementById('input-priority');
  const pinEl = document.getElementById('input-pinned');

  if (promptEl && !promptEl.value && draft.prompt) {
    promptEl.value = draft.prompt;
    setDraftStatus('Draft restored');
  }
  if (notesEl && !notesEl.value && draft.notes) {
    notesEl.value = draft.notes;
  }
  if (projEl && !projEl.value && draft.project) {
    projEl.value = draft.project;
  }
  if (prioEl && draft.priority) {
    prioEl.value = draft.priority;
  }
  if (pinEl && draft.pinned) {
    pinEl.checked = Boolean(draft.pinned);
  }
  if (Array.isArray(draft.screenshots) && draft.screenshots.length > 0 && state.composerScreenshots.length === 0) {
    state.composerScreenshots = draft.screenshots;
    renderComposerScreenshots();
    setDraftStatus('Draft restored');
  }
  updateComposerClearBtn();
}

function ingestSnapshot(snap) {
  if (!snap || typeof snap !== 'object') return;
  if (Array.isArray(snap.allItems)) {
    state.allItems = snap.allItems;
  } else if (Array.isArray(snap.items)) {
    state.allItems = snap.items;
  }
  if (Array.isArray(snap.projects)) {
    state.projects = snap.projects;
  }
  if (snap.stats) {
    state.stats = snap.stats;
  }
  if (!state.prefsHydrated && snap.prefs && typeof snap.prefs === 'object') {
    state.autoDone = snap.prefs.autoDone !== false;
    const chk = document.getElementById('chk-auto-done');
    if (chk) chk.checked = state.autoDone;
    state.prefsHydrated = true;
  }
  if (snap.serverCapabilities && typeof snap.serverCapabilities === 'object') {
    state.canCreateConversation = Boolean(snap.serverCapabilities.conversationBridge);
  }
  if (Array.isArray(snap.recentConversations)) {
    state.recentConversations = snap.recentConversations;
  }
  if ('draft' in snap) {
    hydrateDraftOnce(snap.draft);
  }
  if (snap.activeFilters) {
    if (snap.activeFilters.project && !state.projectFilter) {
      state.projectFilter = snap.activeFilters.project;
    }
    if (snap.activeFilters.priority && !state.priorityFilter) {
      state.priorityFilter = snap.activeFilters.priority;
    }
    if (snap.activeFilters.status && ['parked', 'done', 'all'].includes(snap.activeFilters.status)) {
      state.tab = snap.activeFilters.status;
    }
  }
  const validIds = new Set(state.allItems.map((x) => x.id));
  for (const id of [...state.selectedIds]) {
    if (!validIds.has(id)) state.selectedIds.delete(id);
  }
  render();
}

let connectPromise = null;

async function ensureConnected() {
  if (state.connected) return;
  if (!connectPromise) {
    connectPromise = (async () => {
      try {
        if (app.transport) {
          await app.close();
        }
        await app.connect(createResilientTransport());
        state.connected = true;

        const ctx = app.getHostContext();
        applyRawHostContext(ctx);

        const caps = app.getHostCapabilities() || {};
        state.canSendMessage = Boolean(caps.message);
        state.canUpdateContext = Boolean(caps.updateModelContext);
      } catch (err) {
        connectPromise = null;
        throw err;
      }
    })();
  }
  return connectPromise;
}

function extractToolError(res) {
  if (!res?.isError) return null;
  const textPart = Array.isArray(res.content)
    ? res.content.find((c) => c?.type === 'text' && c.text)?.text
    : null;
  return textPart || 'Server tool call failed';
}

async function callServer(name, args = {}) {
  await ensureConnected();
  let res;
  try {
    res = await app.callServerTool({ name, arguments: args });
  } catch (err) {
    if (name === 'app_get_state') {
      res = await app.callServerTool({ name: 'list_parked_prompts', arguments: { status: 'all' } });
    } else if (name === 'app_save_item' && !args.id && (!args.screenshots || args.screenshots.length === 0)) {
      res = await app.callServerTool({
        name: 'park_prompt',
        arguments: {
          prompt: args.prompt,
          project: args.project,
          priority: args.priority,
          notes: args.notes,
          tags: args.tags,
          pinned: args.pinned,
        },
      });
    } else {
      throw err;
    }
  }
  const errMsg = extractToolError(res);
  if (errMsg) {
    throw new Error(errMsg);
  }
  if (res?.structuredContent && !res.structuredContent.isVoiceOrDraft) {
    ingestSnapshot(res.structuredContent);
  }
  return res;
}

// ---------------------------------------------------------------------------
// Hybrid Voice-to-Text Dictation (Host OS Speech + Web Speech API Fallback)
// ---------------------------------------------------------------------------

async function stopVoiceDictation() {
  clearInterval(state.voice.pollTimer);
  state.voice.pollTimer = null;

  if (state.voice.mode === 'browser' && state.voice.browserRec) {
    try {
      state.voice.browserRec.stop();
    } catch {}
    state.voice.browserRec = null;
  } else if (state.voice.mode === 'server') {
    try {
      const res = await callServer('app_voice_stop', { cursor: state.voice.cursor });
      const v = res?.structuredContent?.voice;
      if (Array.isArray(v?.newSegments)) {
        v.newSegments.forEach(appendDictatedText);
      }
    } catch {}
  }

  state.voice.mode = null;
  setVoiceUiState(false);
  setDraftStatus('');
  document.getElementById('input-prompt')?.focus();
}

function startBrowserSpeechFallback() {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) {
    showToast('Tip: Press Win+H (or Fn+Fn on Mac) for OS voice typing');
    return false;
  }

  const rec = new SpeechRec();
  rec.continuous = true;
  rec.interimResults = true;
  rec.lang = navigator.language || 'en-US';

  rec.onresult = (event) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const transcript = event.results[i][0]?.transcript || '';
      if (event.results[i].isFinal) {
        appendDictatedText(transcript);
      } else {
        interim += transcript;
      }
    }
    setVoiceUiState(true, interim.trim());
  };

  rec.onerror = (ev) => {
    setVoiceUiState(false);
    state.voice.mode = null;
    state.voice.browserRec = null;
    showToast(`Voice error (${ev?.error || 'unavailable'}) — press Win+H for OS dictation`);
  };

  rec.onend = () => {
    if (state.voice.mode === 'browser') {
      setVoiceUiState(false);
      state.voice.mode = null;
      state.voice.browserRec = null;
    }
  };

  state.voice.mode = 'browser';
  state.voice.browserRec = rec;
  setVoiceUiState(true);
  rec.start();
  return true;
}

async function toggleVoiceDictation() {
  if (state.voice.active) {
    await stopVoiceDictation();
    showToast('✓ Voice dictation stopped');
    return;
  }

  try {
    const startRes = await callServer('app_voice_start', {});
    const v = startRes?.structuredContent?.voice;
    if (v?.supported) {
      state.voice.mode = 'server';
      state.voice.cursor = v.nextCursor || 0;
      setVoiceUiState(true);
      setDraftStatus('🎙️ Mic active', true);

      let pollInFlight = false;
      state.voice.pollTimer = setInterval(async () => {
        if (pollInFlight || !state.voice.active) return;
        pollInFlight = true;
        try {
          const pollRes = await callServer('app_voice_poll', { cursor: state.voice.cursor });
          const pv = pollRes?.structuredContent?.voice;
          if (!pv) return;
          state.voice.cursor = pv.nextCursor ?? state.voice.cursor;
          if (Array.isArray(pv.newSegments) && pv.newSegments.length > 0) {
            pv.newSegments.forEach(appendDictatedText);
          }
          if (pv.error) {
            showToast(`🎤 ${pv.error}`);
            await stopVoiceDictation();
            return;
          }
          if (!pv.active) {
            await stopVoiceDictation();
            return;
          }
          setVoiceUiState(true, pv.partial || '');
        } catch {
          // Ignore transient poll error
        } finally {
          pollInFlight = false;
        }
      }, 350);
      return;
    }
  } catch {
    // Fall back to Web Speech API if server voice tool is unavailable
  }

  startBrowserSpeechFallback();
}

// ---------------------------------------------------------------------------
// Screenshot Capture (Paste / Drag-and-Drop / File Picker + Lightbox Preview)
// ---------------------------------------------------------------------------

function readBlobAsDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(blob);
  });
}

function measureAndMakeThumbnail(dataUrl) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const width = img.naturalWidth || img.width || 0;
      const height = img.naturalHeight || img.height || 0;
      const maxW = 220;
      const maxH = 160;
      const scale = Math.min(1, maxW / Math.max(1, width), maxH / Math.max(1, height));
      const tw = Math.max(1, Math.round(width * scale));
      const th = Math.max(1, Math.round(height * scale));
      let thumbDataUrl = null;
      try {
        const canvas = document.createElement('canvas');
        canvas.width = tw;
        canvas.height = th;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, tw, th);
          thumbDataUrl = canvas.toDataURL('image/webp', 0.8);
          if (!thumbDataUrl.startsWith('data:image/webp')) {
            thumbDataUrl = canvas.toDataURL('image/jpeg', 0.8);
          }
        }
      } catch {
        // Fallback handled on server if small
      }
      resolve({ width, height, thumbDataUrl });
    };
    img.onerror = () => resolve({ width: null, height: null, thumbDataUrl: null });
    img.src = dataUrl;
  });
}

let activeLightbox = { list: [], index: 0, id: null, filePath: '' };
let lastFocusedEl = null;

function isLightboxOpen() {
  const modal = document.getElementById('lightbox-modal');
  return Boolean(modal && modal.style.display === 'flex');
}

function isHelpOpen() {
  const modal = document.getElementById('help-modal');
  return Boolean(modal && modal.style.display === 'flex');
}

function clearConfirmState() {
  if (state.confirmAction?.timer) {
    clearTimeout(state.confirmAction.timer);
  }
  state.confirmAction = null;
}

function armOrConfirm(key, onConfirmed) {
  if (state.confirmAction?.key === key) {
    clearConfirmState();
    return true;
  }
  clearConfirmState();
  const timer = setTimeout(() => {
    state.confirmAction = null;
    render();
  }, 3500);
  state.confirmAction = { key, timer };
  render();
  if (typeof onConfirmed === 'function') onConfirmed();
  return false;
}

function updateComposerClearBtn() {
  const clearBtn = document.getElementById('btn-composer-clear');
  if (!clearBtn) return;
  const hasPrompt = Boolean((document.getElementById('input-prompt')?.value || '').trim());
  const hasNotes = Boolean((document.getElementById('input-notes')?.value || '').trim());
  const hasProj = Boolean((document.getElementById('input-project')?.value || '').trim());
  const hasShots = state.composerScreenshots.length > 0;
  clearBtn.style.display = hasPrompt || hasNotes || hasProj || hasShots ? 'inline-flex' : 'none';
}

function closeLightbox() {
  const modal = document.getElementById('lightbox-modal');
  const img = document.getElementById('lightbox-img');
  const wasOpen = isLightboxOpen();
  if (modal) modal.style.display = 'none';
  if (img) img.removeAttribute('src');
  activeLightbox = { list: [], index: 0, id: null, filePath: '' };
  if (wasOpen && lastFocusedEl && typeof lastFocusedEl.focus === 'function') {
    lastFocusedEl.focus();
    lastFocusedEl = null;
  }
}

function renderHelpDiagnostics() {
  const container = document.getElementById('help-diag');
  if (!container) return;
  const surface =
    window.parent === window
      ? 'Standalone Browser Preview'
      : state.canSendMessage
      ? 'Side Pane (Docked to Active Chat)'
      : 'Global Sidebar (Cross-Project View)';
  const totalShots = state.allItems.reduce(
    (sum, it) => sum + (Array.isArray(it.screenshots) ? it.screenshots.length : 0),
    0
  );
  const rows = [
    ['Surface', surface],
    ['Connection', state.connected ? '✓ Connected to MCP Server' : 'Standalone / Disconnected'],
    ['Send to Current Chat', state.canSendMessage ? '✓ Available' : 'Unavailable here (open Side Pane + → Parking Lot)'],
    ['Attach Context', state.canUpdateContext ? '✓ Available' : 'Unavailable in Global Sidebar'],
    ['New Chat Bridge', state.canCreateConversation || state.canSendMessage ? '✓ Available' : 'Clipboard fallback'],
    ['Parked / Done', `${state.stats.parked ?? 0} parked · ${state.stats.done ?? 0} done · ${totalShots} screenshot(s)`],
  ];
  container.innerHTML = rows
    .map(
      ([k, v]) =>
        `<span class="help-diag-key">${escapeHtml(k)}</span><span class="help-diag-val">${escapeHtml(v)}</span>`
    )
    .join('');
}

function setHelpTab(tabName) {
  state.helpTab = ['quickstart', 'shortcuts', 'diagnostics'].includes(tabName) ? tabName : 'quickstart';
  document.querySelectorAll('[data-help-tab]').forEach((btn) => {
    const active = btn.dataset.helpTab === state.helpTab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  for (const id of ['quickstart', 'shortcuts', 'diagnostics']) {
    const panel = document.getElementById(`help-panel-${id}`);
    if (panel) panel.classList.toggle('active', id === state.helpTab);
  }
  if (state.helpTab === 'diagnostics') {
    renderHelpDiagnostics();
  }
}

function toggleHelpModal(forceOpen) {
  const modal = document.getElementById('help-modal');
  if (!modal) return;
  const openNow = isHelpOpen();
  const next = typeof forceOpen === 'boolean' ? forceOpen : !openNow;
  if (next) {
    lastFocusedEl = document.activeElement;
    if (state.helpTab === 'diagnostics') {
      renderHelpDiagnostics();
    }
    modal.style.display = 'flex';
    document.getElementById('btn-help-close')?.focus();
  } else {
    modal.style.display = 'none';
    if (openNow && lastFocusedEl && typeof lastFocusedEl.focus === 'function') {
      lastFocusedEl.focus();
      lastFocusedEl = null;
    }
  }
}

async function openLightbox(ss, list = null) {
  if (!ss) return;
  const modal = document.getElementById('lightbox-modal');
  const img = document.getElementById('lightbox-img');
  const cap = document.getElementById('lightbox-caption');
  const prevBtn = document.getElementById('btn-lightbox-prev');
  const nextBtn = document.getElementById('btn-lightbox-next');
  const counterEl = document.getElementById('lightbox-counter');
  if (!modal || !img) return;

  if (!isLightboxOpen()) {
    lastFocusedEl = document.activeElement;
  }

  const items = Array.isArray(list) && list.length > 0 ? list : [ss];
  const idx = Math.max(
    0,
    items.findIndex((x) => x?.id === ss.id)
  );
  const current = items[idx];

  activeLightbox = {
    list: items,
    index: idx,
    id: current.id,
    filePath: current.filePath || '',
  };

  const dims = current.width && current.height ? ` (${current.width}×${current.height})` : '';
  if (cap) cap.textContent = `${current.name || current.filename || 'Screenshot'}${dims}`;
  const multi = items.length > 1;
  if (prevBtn) prevBtn.style.display = multi ? 'inline-flex' : 'none';
  if (nextBtn) nextBtn.style.display = multi ? 'inline-flex' : 'none';
  if (counterEl) {
    counterEl.style.display = multi ? 'inline' : 'none';
    counterEl.textContent = `${idx + 1} / ${items.length}`;
  }

  const cached = state.fullImageCache.get(current.id);
  if (cached) {
    img.src = cached;
    modal.style.display = 'flex';
    document.getElementById('btn-lightbox-close')?.focus();
    return;
  }

  if (current.thumbDataUrl) {
    img.src = current.thumbDataUrl;
  } else {
    img.removeAttribute('src');
  }
  modal.style.display = 'flex';
  document.getElementById('btn-lightbox-close')?.focus();

  const targetId = current.id;
  try {
    const res = await callServer('app_get_screenshot', { id: targetId });
    if (activeLightbox.id !== targetId) return;
    const full = res?.structuredContent?.screenshot;
    if (full?.dataUrl) {
      state.fullImageCache.set(targetId, full.dataUrl);
      if (full.filePath) activeLightbox.filePath = full.filePath;
      img.src = full.dataUrl;
    }
  } catch (err) {
    if (activeLightbox.id === targetId) {
      showToast(`Could not load full image: ${err?.message || 'not found'}`);
    }
  }
}

function stepLightbox(delta) {
  if (!isLightboxOpen() || activeLightbox.list.length <= 1) return;
  const len = activeLightbox.list.length;
  const nextIdx = (activeLightbox.index + delta + len) % len;
  openLightbox(activeLightbox.list[nextIdx], activeLightbox.list);
}

function buildScreenshotStripNodes(screenshots, onRemove = null) {
  const frag = document.createDocumentFragment();
  for (const ss of screenshots) {
    const wrap = document.createElement('div');
    wrap.className = 'ss-thumb-wrap';
    const dims = ss.width && ss.height ? ` · ${ss.width}×${ss.height}` : '';
    wrap.title = `${ss.name || ss.filename || 'Screenshot'}${dims} (click to zoom)`;

    const src = state.fullImageCache.get(ss.id) || ss.thumbDataUrl;
    if (src) {
      const img = document.createElement('img');
      img.src = src;
      img.alt = ss.name || 'Screenshot';
      wrap.appendChild(img);
    } else {
      const fb = document.createElement('div');
      fb.className = 'ss-thumb-fallback';
      fb.textContent = '📷';
      wrap.appendChild(fb);
    }

    wrap.onclick = () => openLightbox(ss, screenshots);

    if (onRemove) {
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'ss-remove-btn';
      rm.title = 'Remove screenshot';
      rm.setAttribute('aria-label', 'Remove screenshot');
      rm.textContent = '✕';
      rm.onclick = (ev) => {
        ev.stopPropagation();
        onRemove(ss);
      };
      wrap.appendChild(rm);
    }

    frag.appendChild(wrap);
  }
  return frag;
}

function renderComposerScreenshots() {
  const strip = document.getElementById('composer-screenshots');
  if (!strip) return;
  if (!state.composerScreenshots.length) {
    strip.style.display = 'none';
    strip.innerHTML = '';
    updateComposerClearBtn();
    return;
  }
  strip.style.display = 'flex';
  strip.innerHTML = '';
  strip.appendChild(
    buildScreenshotStripNodes(state.composerScreenshots, async (ss) => {
      state.composerScreenshots = state.composerScreenshots.filter((x) => x.id !== ss.id);
      state.fullImageCache.delete(ss.id);
      renderComposerScreenshots();
      scheduleDraftSave();
      try {
        await callServer('app_delete_screenshot', { id: ss.id });
      } catch {
        // Ignore cleanup errors
      }
    })
  );
  updateComposerClearBtn();
}

async function attachImageFiles(files, target = 'composer') {
  const imageFiles = [...(files || [])].filter((f) => f && String(f.type || '').startsWith('image/'));
  if (!imageFiles.length) return;

  setDraftStatus(`Uploading ${imageFiles.length} image${imageFiles.length === 1 ? '' : 's'}…`, true);
  let added = 0;
  for (const file of imageFiles) {
    try {
      const dataUrl = await readBlobAsDataUrl(file);
      const { width, height, thumbDataUrl } = await measureAndMakeThumbnail(dataUrl);
      const name = file.name && file.name !== 'image.png' ? file.name : `screenshot-${new Date().toISOString().slice(11, 19).replace(/:/g, '')}.png`;
      const res = await callServer('app_upload_screenshot', {
        dataUrl,
        name,
        width,
        height,
        thumbDataUrl,
      });
      const saved = res?.structuredContent?.screenshot;
      if (saved) {
        state.fullImageCache.set(saved.id, dataUrl);
        if (target === 'edit' && state.editingId) {
          state.editingScreenshots.push(saved);
        } else {
          state.composerScreenshots.push(saved);
        }
        added += 1;
      }
    } catch (err) {
      showToast(`⚠️ ${err?.message || 'Failed to attach screenshot'}`);
    }
  }

  setDraftStatus('');
  if (added > 0) {
    if (target === 'edit' && state.editingId) {
      render();
    } else {
      renderComposerScreenshots();
      scheduleDraftSave();
    }
    showToast(`📷 Attached ${added} screenshot${added === 1 ? '' : 's'}`);
  }
}

// ---------------------------------------------------------------------------
// Clipboard, Context Attachment, and Chat Dispatch
// ---------------------------------------------------------------------------

async function copyText(text, label = '📋 Copied to clipboard') {
  try {
    await navigator.clipboard.writeText(text);
    showToast(label);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    showToast(label);
  }
}

function formatScreenshotsForPrompt(item, indent = '') {
  const list = Array.isArray(item.screenshots) ? item.screenshots.filter((s) => s?.filePath) : [];
  if (list.length === 0) return '';
  if (list.length === 1) {
    return `\n${indent}Attached screenshot: ${list[0].filePath}`;
  }
  return `\n${indent}Attached screenshots:\n` + list.map((s) => `${indent}- ${s.filePath}`).join('\n');
}

function buildCombinedPrompt(items) {
  if (items.length === 1) {
    const only = items[0];
    const base = only.notes ? `${only.prompt}\n\n(Context: ${only.notes})` : only.prompt;
    const ssSuffix = formatScreenshotsForPrompt(only);
    return ssSuffix ? `${base}\n${ssSuffix}` : base;
  }
  return items
    .map((it, idx) => {
      const noteLine = it.notes ? `\n   - Note: ${it.notes}` : '';
      const ssLines = Array.isArray(it.screenshots) && it.screenshots.length
        ? it.screenshots.filter((s) => s?.filePath).map((s) => `\n   - Screenshot: ${s.filePath}`).join('')
        : '';
      return `${idx + 1}. ${it.prompt}${noteLine}${ssLines}`;
    })
    .join('\n\n');
}

async function syncAttachedContext() {
  if (!state.canUpdateContext) return;
  const selected = state.allItems.filter((it) => state.attachedIds.has(it.id));
  const banner = document.getElementById('ctx-banner');
  const bannerText = document.getElementById('ctx-banner-text');

  if (selected.length === 0) {
    if (banner) banner.style.display = 'none';
    await app.updateModelContext({ content: [] });
    return;
  }

  if (banner && bannerText) {
    banner.style.display = 'flex';
    bannerText.textContent = `📎 ${selected.length} parked idea${selected.length === 1 ? '' : 's'} attached to your next message`;
  }

  const textBlock = selected
    .map(
      (it, idx) =>
        `[Parked Idea #${idx + 1}${it.project ? ` (${it.project})` : ''}]\n${it.prompt}${it.notes ? `\nNotes: ${it.notes}` : ''}${formatScreenshotsForPrompt(it)}`
    )
    .join('\n\n---\n\n');

  await app.updateModelContext({
    content: [{ type: 'text', text: textBlock }],
  });
}

async function dispatchPromptText({ combinedText, title = '', ids = [], targetNew = false }) {
  const autoDone = Boolean(document.getElementById('chk-auto-done')?.checked);
  const countLabel = ids.length > 1 ? `${ids.length} ideas ` : '';

  const markLaunched = async () => {
    if (!ids.length) return;
    if (autoDone) {
      await callServer('app_set_status', { ids, status: 'done', incrementLaunch: true });
      ids.forEach((id) => state.selectedIds.delete(id));
    } else {
      await callServer('app_set_status', { ids, incrementLaunch: true });
    }
    render();
  };

  // 1. Try native MCP App ui/message when the surface supports messaging
  //    (in Side Pane it sends to the active conversation, or spawns a new one when target: 'new').
  if (state.canSendMessage) {
    try {
      const req = {
        role: 'user',
        content: [{ type: 'text', text: combinedText }],
      };
      if (targetNew) {
        req._meta = {
          'com.google.antigravity/message': { target: 'new' },
        };
      }
      const msgRes = await app.sendMessage(req);
      if (!msgRes?.isError) {
        await markLaunched();
        showToast(
          targetNew
            ? `↗ Launched ${countLabel}in a new conversation!`
            : `▶ Sent ${countLabel}to conversation!`
        );
        return true;
      }
    } catch {
      // Fall through to ConversationService bridge (for New Chat) or clipboard fallback
    }
  }

  // 2. When starting a New Chat (e.g. from Global Sidebar), create a new conversation
  //    via ConversationService.CreateConversation. Never start a New Chat if targetNew is false.
  if (targetNew) {
    try {
      const res = await callServer('app_create_conversation', {
        promptText: combinedText,
        title,
        ids,
        markDone: autoDone,
      });
      if (autoDone) {
        ids.forEach((id) => state.selectedIds.delete(id));
      }
      render();
      const createdTitle = res?.structuredContent?.createdConversation?.title;
      showToast(
        createdTitle
          ? `↗ Started new conversation: "${createdTitle.slice(0, 34)}"`
          : `↗ Launched ${countLabel}in a new conversation!`
      );
      return true;
    } catch {
      // Fall through to clipboard fallback with clear guidance
    }
  }

  // 3. Graceful fallback if opened in Global Sidebar without ConversationService env vars
  await copyText(
    combinedText,
    targetNew
      ? '📋 Copied! Click New Conversation in sidebar and paste (or open Parking Lot via Side Pane +)'
      : '📋 Copied! Open Parking Lot in chat Side Pane (+ → Parking Lot) for 1-click Send'
  );
  return false;
}

async function sendItemsToChat(items, targetNew = false) {
  if (!items || items.length === 0) return;
  const combinedText = buildCombinedPrompt(items);
  const ids = items.map((x) => x.id).filter(Boolean);
  const title = items.length === 1 ? (items[0].title || '') : `Batch (${items.length} parked ideas)`;
  await dispatchPromptText({ combinedText, title, ids, targetNew });
}

function getFilteredItems() {
  const wantProj = state.projectFilter.trim().toLowerCase();
  const wantPrio = state.priorityFilter.trim().toLowerCase();
  const wantSearch = state.search.trim().toLowerCase();

  return state.allItems.filter((it) => {
    if (state.tab === 'parked' && it.status !== 'parked') return false;
    if (state.tab === 'done' && it.status !== 'done') return false;
    if (wantProj && String(it.project || '').trim().toLowerCase() !== wantProj) return false;
    if (wantPrio && String(it.priority || 'normal').toLowerCase() !== wantPrio) return false;
    if (wantSearch) {
      const ssNames = Array.isArray(it.screenshots) && it.screenshots.length
        ? it.screenshots.map((s) => `${s.name || ''} screenshot image`).join(' ')
        : '';
      const hay = `${it.title || ''} ${it.prompt || ''} ${it.notes || ''} ${it.project || ''} ${(it.tags || []).join(' ')} ${ssNames}`.toLowerCase();
      if (!hay.includes(wantSearch)) return false;
    }
    return true;
  });
}

function renderBatchBar() {
  const bar = document.getElementById('batch-bar');
  const countEl = document.getElementById('batch-count');
  const sendBtn = document.getElementById('btn-batch-send');
  const newBtn = document.getElementById('btn-batch-new');
  const doneBtn = document.getElementById('btn-batch-done');
  const reopenBtn = document.getElementById('btn-batch-reopen');
  const deleteBtn = document.getElementById('btn-batch-delete');
  if (!bar) return;

  const selectedItems = state.allItems.filter((it) => state.selectedIds.has(it.id));
  if (selectedItems.length === 0) {
    bar.style.display = 'none';
    return;
  }

  bar.style.display = 'flex';
  if (countEl) {
    countEl.textContent = `${selectedItems.length} idea${selectedItems.length === 1 ? '' : 's'} selected`;
  }
  if (sendBtn) {
    sendBtn.style.display = state.canSendMessage ? 'inline-flex' : 'none';
    sendBtn.textContent = `▶ Send (${selectedItems.length})`;
  }
  if (newBtn) {
    newBtn.style.display = 'inline-flex';
    newBtn.textContent = `↗ New Chat (${selectedItems.length})`;
  }
  const hasParked = selectedItems.some((it) => it.status !== 'done');
  const hasDone = selectedItems.some((it) => it.status === 'done');
  if (doneBtn) doneBtn.style.display = hasParked ? 'inline-flex' : 'none';
  if (reopenBtn) reopenBtn.style.display = hasDone ? 'inline-flex' : 'none';
  if (deleteBtn) {
    const armed = state.confirmAction?.key === 'batch-delete';
    deleteBtn.className = `btn ${armed ? 'btn-confirm' : 'btn-danger'}`;
    deleteBtn.textContent = armed ? `Confirm Delete (${selectedItems.length})?` : '🗑 Delete';
  }
}

function render() {
  const statsSub = document.getElementById('stats-sub');
  if (statsSub) {
    const p = state.stats.parked ?? 0;
    const d = state.stats.done ?? 0;
    statsSub.textContent = `${p} parked · ${d} completed`;
  }

  const safeNoteEl = document.getElementById('safe-note-text');
  if (safeNoteEl) {
    safeNoteEl.innerHTML =
      state.connected && !state.canSendMessage
        ? '🛡️ <b>Global Sidebar view:</b> Park ideas or launch <b>↗ New Chat</b>. Open via <b>+ → Parking Lot</b> beside a chat for <b>▶ Send</b> &amp; <b>📎 Attach</b>.'
        : '🛡️ Type, speak, or paste screenshots (<b>Ctrl+V</b>) while Antigravity works — nothing sends until you click <b>Send</b>.';
  }

  const composerSendBtn = document.getElementById('btn-composer-send');
  if (composerSendBtn) {
    composerSendBtn.style.display = state.canSendMessage || window.parent === window ? 'inline-flex' : 'none';
  }

  const autoDoneWrap = document.getElementById('auto-done-wrap');
  if (autoDoneWrap) {
    autoDoneWrap.style.display = 'inline-flex';
  }

  renderBatchBar();

  const parkedTotal = state.allItems.filter((x) => x.status === 'parked').length;
  const doneTotal = state.allItems.filter((x) => x.status === 'done').length;
  const tabParked = document.getElementById('tab-parked');
  const tabDone = document.getElementById('tab-done');
  const tabAll = document.getElementById('tab-all');
  if (tabParked) tabParked.textContent = `Parked (${parkedTotal})`;
  if (tabDone) tabDone.textContent = `Done (${doneTotal})`;
  if (tabAll) tabAll.textContent = `All (${state.allItems.length})`;

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    const active = btn.dataset.tab === state.tab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });

  const clearDoneBtn = document.getElementById('btn-clear-done');
  if (clearDoneBtn) {
    const showClear = doneTotal > 0 && (state.tab === 'done' || state.tab === 'all');
    clearDoneBtn.style.display = showClear ? 'inline-flex' : 'none';
    const armed = state.confirmAction?.key === 'clear-done';
    clearDoneBtn.className = `btn btn-icon ${armed ? 'btn-confirm' : 'btn-danger'}`;
    clearDoneBtn.textContent = armed ? 'Confirm Clear?' : 'Clear Done';
  }

  const projSelect = document.getElementById('filter-project');
  const projDatalist = document.getElementById('project-datalist');
  if (projSelect) {
    const cur = state.projectFilter;
    projSelect.innerHTML =
      `<option value="">All Projects</option>` +
      state.projects.map((p) => `<option value="${escapeHtml(p)}"${p === cur ? ' selected' : ''}>📁 ${escapeHtml(p)}</option>`).join('');
  }
  if (projDatalist) {
    projDatalist.innerHTML = state.projects.map((p) => `<option value="${escapeHtml(p)}"></option>`).join('');
  }
  const prioSelect = document.getElementById('filter-priority');
  if (prioSelect && prioSelect.value !== state.priorityFilter) {
    prioSelect.value = state.priorityFilter;
  }

  const visible = getFilteredItems();
  const selectAllBtn = document.getElementById('btn-select-all');
  if (selectAllBtn) {
    selectAllBtn.style.display = visible.length > 0 ? 'inline-flex' : 'none';
    const allVisibleSelected = visible.length > 0 && visible.every((it) => state.selectedIds.has(it.id));
    selectAllBtn.textContent = allVisibleSelected ? 'Deselect All' : 'Select All';
  }

  const listEl = document.getElementById('cards-list');
  if (!listEl) return;

  if (visible.length === 0) {
    const hasFilters = Boolean(state.search || state.projectFilter || state.priorityFilter);
    listEl.innerHTML = `
      <div class="empty">
        <div>
          ${
            state.tab === 'done' && !hasFilters
              ? 'No completed ideas yet.'
              : hasFilters
              ? 'No parked ideas match the current filter.'
              : 'No ideas parked right now. Type, paste a screenshot, or click 🎤 Voice above while Antigravity works!'
          }
        </div>
        ${hasFilters ? '<div style="margin-top: 8px;"><button type="button" class="btn" id="btn-reset-filters">Reset Filters</button></div>' : ''}
      </div>
    `;
    const resetBtn = document.getElementById('btn-reset-filters');
    if (resetBtn) {
      resetBtn.onclick = () => {
        state.projectFilter = '';
        state.priorityFilter = '';
        state.search = '';
        const fsIn = document.getElementById('filter-search');
        const fpIn = document.getElementById('filter-project');
        const fprIn = document.getElementById('filter-priority');
        if (fsIn) fsIn.value = '';
        if (fpIn) fpIn.value = '';
        if (fprIn) fprIn.value = '';
        render();
      };
    }
    return;
  }

  const parkedPinnedVisible = visible.filter((x) => x.status === 'parked' && x.pinned);
  const parkedUnpinnedVisible = visible.filter((x) => x.status === 'parked' && !x.pinned);

  listEl.innerHTML = '';
  visible.forEach((item) => {
    const isSelected = state.selectedIds.has(item.id);
    const card = document.createElement('div');
    card.className = `card${item.pinned ? ' pinned' : ''}${isSelected ? ' selected' : ''}${item.status === 'done' ? ' done' : ''}`;

    if (state.editingId === item.id) {
      const ed = state.editingDraft || {
        prompt: item.prompt || '',
        project: item.project || '',
        priority: item.priority || 'normal',
        notes: item.notes || '',
        tags: Array.isArray(item.tags) ? item.tags.join(', ') : '',
      };
      card.classList.add('edit-box');
      card.innerHTML = `
        <textarea id="edit-prompt-${item.id}" aria-label="Edit prompt text">${escapeHtml(ed.prompt)}</textarea>
        <div class="ss-strip" id="edit-ss-strip-${item.id}" style="display: ${state.editingScreenshots.length ? 'flex' : 'none'};"></div>
        <div class="composer-row">
          <input type="text" id="edit-proj-${item.id}" class="input-sm" list="project-datalist" aria-label="Edit project" value="${escapeHtml(ed.project)}" placeholder="Project" style="flex: 1 1 95px;" />
          <select id="edit-prio-${item.id}" aria-label="Edit priority">
            <option value="normal"${ed.priority === 'normal' ? ' selected' : ''}>⚡ Normal</option>
            <option value="high"${ed.priority === 'high' ? ' selected' : ''}>🔥 High</option>
            <option value="low"${ed.priority === 'low' ? ' selected' : ''}>🧊 Low</option>
          </select>
          <input type="text" id="edit-notes-${item.id}" class="input-sm" aria-label="Edit notes" value="${escapeHtml(ed.notes)}" placeholder="Notes…" style="flex: 2 1 115px;" />
          <input type="text" id="edit-tags-${item.id}" class="input-sm" aria-label="Edit tags" value="${escapeHtml(ed.tags)}" placeholder="Tags (a, b)…" style="flex: 1 1 95px;" />
          <input type="file" id="edit-file-${item.id}" accept="image/*" multiple style="display: none;" />
          <button type="button" class="btn btn-photo" data-act="add-edit-ss" title="Add screenshot (or paste/drop)">📷</button>
          <button type="button" class="btn btn-primary" data-act="save-edit" title="Save changes (Ctrl+Enter)">Save</button>
          <button type="button" class="btn" data-act="cancel-edit" title="Cancel editing (Esc)">Cancel</button>
        </div>
      `;
      const promptTa = card.querySelector(`#edit-prompt-${item.id}`);
      const projIn = card.querySelector(`#edit-proj-${item.id}`);
      const prioIn = card.querySelector(`#edit-prio-${item.id}`);
      const notesIn = card.querySelector(`#edit-notes-${item.id}`);
      const tagsIn = card.querySelector(`#edit-tags-${item.id}`);
      const syncEditingDraft = () => {
        state.editingDraft = {
          prompt: promptTa?.value ?? '',
          project: projIn?.value ?? '',
          priority: prioIn?.value ?? 'normal',
          notes: notesIn?.value ?? '',
          tags: tagsIn?.value ?? '',
        };
      };
      promptTa?.addEventListener('input', syncEditingDraft);
      projIn?.addEventListener('input', syncEditingDraft);
      prioIn?.addEventListener('change', syncEditingDraft);
      notesIn?.addEventListener('input', syncEditingDraft);
      tagsIn?.addEventListener('input', syncEditingDraft);

      const saveEdit = async () => {
        syncEditingDraft();
        const newPrompt = (state.editingDraft?.prompt || '').trim();
        if (!newPrompt && state.editingScreenshots.length === 0) return;
        const parsedTags = String(state.editingDraft?.tags || '')
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean);
        await callServer('app_save_item', {
          id: item.id,
          prompt: newPrompt,
          project: (state.editingDraft?.project || '').trim(),
          priority: state.editingDraft?.priority || 'normal',
          notes: (state.editingDraft?.notes || '').trim(),
          tags: parsedTags,
          screenshots: state.editingScreenshots,
        });
        state.editingId = null;
        state.editingDraft = null;
        state.editingScreenshots = [];
        render();
        showToast('Saved changes');
      };

      promptTa?.addEventListener('keydown', (ev) => {
        if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') {
          ev.preventDefault();
          saveEdit();
        }
      });

      const editStrip = card.querySelector(`#edit-ss-strip-${item.id}`);
      if (editStrip && state.editingScreenshots.length) {
        editStrip.appendChild(
          buildScreenshotStripNodes(state.editingScreenshots, (ss) => {
            syncEditingDraft();
            state.editingScreenshots = state.editingScreenshots.filter((x) => x.id !== ss.id);
            render();
          })
        );
      }
      const editFileIn = card.querySelector(`#edit-file-${item.id}`);
      card.querySelector('[data-act="add-edit-ss"]').onclick = () => editFileIn?.click();
      if (editFileIn) {
        editFileIn.onchange = async () => {
          if (editFileIn.files?.length) {
            syncEditingDraft();
            await attachImageFiles(editFileIn.files, 'edit');
            editFileIn.value = '';
          }
        };
      }
      card.ondragover = (ev) => {
        ev.preventDefault();
        card.classList.add('dragover');
      };
      card.ondragleave = () => card.classList.remove('dragover');
      card.ondrop = async (ev) => {
        ev.preventDefault();
        card.classList.remove('dragover');
        if (ev.dataTransfer?.files?.length) {
          syncEditingDraft();
          await attachImageFiles(ev.dataTransfer.files, 'edit');
        }
      };
      card.querySelector('[data-act="save-edit"]').onclick = saveEdit;
      card.querySelector('[data-act="cancel-edit"]').onclick = () => {
        state.editingId = null;
        state.editingDraft = null;
        state.editingScreenshots = [];
        render();
      };
      listEl.appendChild(card);
      return;
    }

    const prioBadge =
      item.priority === 'high'
        ? `<span class="pill pill-high">🔥 HIGH</span>`
        : item.priority === 'low'
        ? `<span class="pill pill-low">🧊 LOW</span>`
        : '';
    const projBadge = item.project ? `<span class="pill pill-proj">📁 ${escapeHtml(item.project)}</span>` : '';
    const pinBadge = item.pinned ? `<span class="pill pill-pin">📌 Pinned</span>` : '';
    const ssList = Array.isArray(item.screenshots) ? item.screenshots : [];
    const ssBadge = ssList.length ? `<span class="pill pill-ss">📷 ${ssList.length}</span>` : '';
    const sentBadge = Number(item.launchCount) > 0 ? `<span class="pill pill-sent">▶ Sent ${item.launchCount}×</span>` : '';
    const tagBadges = (item.tags || []).map((t) => `<span class="pill">#${escapeHtml(t)}</span>`).join('');
    const isAttached = state.attachedIds.has(item.id);
    const pinGroup = item.pinned ? parkedPinnedVisible : parkedUnpinnedVisible;
    const pinIdx = item.status === 'parked' ? pinGroup.findIndex((x) => x.id === item.id) : -1;
    const isFirstInGroup = pinIdx <= 0;
    const isLastInGroup = pinIdx < 0 || pinIdx >= pinGroup.length - 1;
    const delArmed = state.confirmAction?.key === `del:${item.id}`;
    const exactTime = item.createdAt ? new Date(item.createdAt).toLocaleString() : '';

    card.innerHTML = `
      <div class="card-head">
        <div class="card-badges">
          <input type="checkbox" class="card-select-chk" data-act="select" aria-label="Select idea" title="Select to combine or batch-send multiple ideas"${isSelected ? ' checked' : ''} />
          ${pinBadge}${prioBadge}${projBadge}${ssBadge}${sentBadge}${tagBadges}
          <span style="font-size: 11px; color: var(--text-tertiary);" title="${escapeHtml(exactTime)}">${formatRelTime(item.createdAt)}</span>
        </div>
        <div class="action-group">
          ${
            item.status === 'parked'
              ? `<button type="button" class="btn btn-icon" data-act="up" aria-label="Move up" title="Move up"${isFirstInGroup ? ' disabled' : ''}>↑</button>
                 <button type="button" class="btn btn-icon" data-act="down" aria-label="Move down" title="Move down"${isLastInGroup ? ' disabled' : ''}>↓</button>`
              : ''
          }
          <button type="button" class="btn btn-icon" data-act="pin" aria-label="${item.pinned ? 'Unpin' : 'Pin to top'}" title="${item.pinned ? 'Unpin' : 'Pin to top'}">📌</button>
          <button type="button" class="btn btn-icon" data-act="edit" aria-label="Edit idea" title="Edit idea">✎</button>
          <button type="button" class="btn ${delArmed ? 'btn-confirm' : 'btn-danger'} btn-icon" data-act="delete" aria-label="Delete idea" title="${delArmed ? 'Click again to confirm deletion' : 'Delete'}">${delArmed ? 'Del?' : '✕'}</button>
        </div>
      </div>
      <div class="prompt-body">${escapeHtml(item.prompt)}</div>
      ${ssList.length ? `<div class="ss-strip" data-role="card-ss-strip"></div>` : ''}
      ${item.notes ? `<div class="notes-line">💡 ${escapeHtml(item.notes)}</div>` : ''}
      <div class="card-foot">
        <div class="action-group">
          ${
            state.canSendMessage || window.parent === window
              ? `<button type="button" class="btn btn-send" data-act="send-here" title="One-click send into the current conversation">▶ Send to Chat</button>`
              : ''
          }
          <button type="button" class="btn btn-newchat" data-act="send-new" title="One-click start a brand-new conversation with this idea">↗ New Chat</button>
          ${
            state.canUpdateContext
              ? `<button type="button" class="btn ${isAttached ? 'btn-ctx-active' : ''}" data-act="attach-ctx" title="Attach this idea as context on your next message">${isAttached ? '📎 Attached' : '📎 Attach'}</button>`
              : ''
          }
          <button type="button" class="btn" data-act="copy" title="Copy idea text to clipboard">📋 Copy</button>
        </div>
        <div class="action-group">
          <button type="button" class="btn" data-act="toggle-done">
            ${item.status === 'done' ? '↩ Reopen' : '✓ Done'}
          </button>
        </div>
      </div>
    `;

    const bind = (sel, fn) => {
      const b = card.querySelector(sel);
      if (b) b.onclick = fn;
    };

    const chk = card.querySelector('[data-act="select"]');
    if (chk) {
      chk.onchange = () => {
        if (chk.checked) {
          state.selectedIds.add(item.id);
        } else {
          state.selectedIds.delete(item.id);
        }
        render();
      };
    }

    bind('[data-act="send-here"]', () => sendItemsToChat([item], false));
    bind('[data-act="send-new"]', () => sendItemsToChat([item], true));
    bind('[data-act="copy"]', () => copyText(buildCombinedPrompt([item]), '📋 Copied idea to clipboard'));
    bind('[data-act="attach-ctx"]', async () => {
      if (state.attachedIds.has(item.id)) {
        state.attachedIds.delete(item.id);
      } else {
        state.attachedIds.add(item.id);
      }
      render();
      await syncAttachedContext();
    });
    bind('[data-act="toggle-done"]', async () => {
      const next = item.status === 'done' ? 'parked' : 'done';
      await callServer('app_set_status', { id: item.id, status: next });
      if (next === 'done') {
        state.selectedIds.delete(item.id);
        if (state.attachedIds.has(item.id)) {
          state.attachedIds.delete(item.id);
          await syncAttachedContext();
        }
      }
      render();
    });
    const cardStrip = card.querySelector('[data-role="card-ss-strip"]');
    if (cardStrip && ssList.length) {
      cardStrip.appendChild(buildScreenshotStripNodes(ssList, null));
    }

    bind('[data-act="pin"]', () => callServer('app_set_status', { id: item.id, pinned: !item.pinned }));
    bind('[data-act="edit"]', () => {
      state.editingId = item.id;
      state.editingDraft = {
        prompt: item.prompt || '',
        project: item.project || '',
        priority: item.priority || 'normal',
        notes: item.notes || '',
        tags: Array.isArray(item.tags) ? item.tags.join(', ') : '',
      };
      state.editingScreenshots = Array.isArray(item.screenshots) ? [...item.screenshots] : [];
      render();
    });
    bind('[data-act="delete"]', async () => {
      if (!armOrConfirm(`del:${item.id}`)) return;
      state.selectedIds.delete(item.id);
      state.attachedIds.delete(item.id);
      await callServer('app_delete_item', { id: item.id });
      await syncAttachedContext();
      showToast('Removed parked idea');
    });
    bind('[data-act="up"]', () => callServer('app_reorder_item', { id: item.id, direction: 'up' }));
    bind('[data-act="down"]', () => callServer('app_reorder_item', { id: item.id, direction: 'down' }));

    listEl.appendChild(card);
  });
}

let draftDebounce = null;
function scheduleDraftSave() {
  if (!state.connected) return;
  clearTimeout(draftDebounce);
  draftDebounce = setTimeout(async () => {
    const promptInput = document.getElementById('input-prompt');
    const projInput = document.getElementById('input-project');
    const prioInput = document.getElementById('input-priority');
    const notesInput = document.getElementById('input-notes');
    const pinInput = document.getElementById('input-pinned');
    try {
      await callServer('app_save_draft', {
        prompt: promptInput?.value || '',
        project: projInput?.value || '',
        priority: prioInput?.value || 'normal',
        notes: notesInput?.value || '',
        pinned: Boolean(pinInput?.checked),
        screenshots: state.composerScreenshots,
      });
      if (((promptInput?.value || '').trim() || state.composerScreenshots.length > 0) && !state.voice.active) {
        setDraftStatus('Draft saved');
      }
    } catch {
      // Ignore transient draft errors
    }
  }, 450);
}

function bindControls() {
  const parkBtn = document.getElementById('btn-park');
  const composerSendBtn = document.getElementById('btn-composer-send');
  const composerNewBtn = document.getElementById('btn-composer-new');
  const composerClearBtn = document.getElementById('btn-composer-clear');
  const autoDoneChk = document.getElementById('chk-auto-done');
  const voiceBtn = document.getElementById('btn-voice');
  const ssBtn = document.getElementById('btn-screenshot');
  const ssInput = document.getElementById('input-screenshot');
  const composerBox = document.getElementById('composer-box');
  const promptInput = document.getElementById('input-prompt');
  const projInput = document.getElementById('input-project');
  const prioInput = document.getElementById('input-priority');
  const notesInput = document.getElementById('input-notes');
  const pinInput = document.getElementById('input-pinned');

  if (autoDoneChk) {
    autoDoneChk.onchange = async () => {
      state.autoDone = Boolean(autoDoneChk.checked);
      try {
        await callServer('app_save_prefs', { autoDone: state.autoDone });
      } catch {
        // Ignore transient pref errors
      }
    };
  }

  if (composerClearBtn) {
    composerClearBtn.onclick = async () => {
      clearTimeout(draftDebounce);
      const removedShots = [...state.composerScreenshots];
      if (promptInput) promptInput.value = '';
      if (notesInput) notesInput.value = '';
      if (projInput) projInput.value = '';
      if (prioInput) prioInput.value = 'normal';
      if (pinInput) pinInput.checked = false;
      state.composerScreenshots = [];
      renderComposerScreenshots();
      setDraftStatus('');
      try {
        await callServer('app_save_draft', {
          prompt: '',
          notes: '',
          project: '',
          priority: 'normal',
          pinned: false,
          screenshots: [],
        });
        for (const s of removedShots) {
          state.fullImageCache.delete(s.id);
          await callServer('app_delete_screenshot', { id: s.id }).catch(() => {});
        }
      } catch {
        // Ignore transient draft errors
      }
      promptInput?.focus();
    };
  }

  const submitNewPrompt = async () => {
    if (state.voice.active) {
      await stopVoiceDictation();
    }
    const text = (promptInput?.value || '').trim();
    if (!text && state.composerScreenshots.length === 0) {
      promptInput?.focus();
      return;
    }
    clearTimeout(draftDebounce);
    parkBtn.disabled = true;
    try {
      await callServer('app_save_item', {
        prompt: text,
        project: (projInput?.value || '').trim(),
        priority: prioInput?.value || 'normal',
        notes: (notesInput?.value || '').trim(),
        pinned: Boolean(pinInput?.checked),
        screenshots: state.composerScreenshots,
        clearDraft: true,
      });
      if (promptInput) promptInput.value = '';
      if (notesInput) notesInput.value = '';
      if (pinInput) pinInput.checked = false;
      state.composerScreenshots = [];
      renderComposerScreenshots();
      setDraftStatus('');
      state.tab = 'parked';
      render();
      promptInput?.focus();
      showToast('✓ Idea parked!');
    } catch (err) {
      const msg = err?.message || 'Failed to park idea';
      setDraftStatus('⚠️ Save error', true);
      showToast(`⚠️ ${msg}`);
    } finally {
      parkBtn.disabled = false;
    }
  };

  const sendFromComposer = async (targetNew = false) => {
    if (state.voice.active) {
      await stopVoiceDictation();
    }
    const text = (promptInput?.value || '').trim();
    if (!text && state.composerScreenshots.length === 0) {
      promptInput?.focus();
      return;
    }
    clearTimeout(draftDebounce);
    if (composerSendBtn) composerSendBtn.disabled = true;
    if (composerNewBtn) composerNewBtn.disabled = true;
    if (parkBtn) parkBtn.disabled = true;
    try {
      // Save item first (clearing draft & persisting any screenshots on disk)
      const saveRes = await callServer('app_save_item', {
        prompt: text,
        project: (projInput?.value || '').trim(),
        priority: prioInput?.value || 'normal',
        notes: (notesInput?.value || '').trim(),
        pinned: Boolean(pinInput?.checked),
        screenshots: state.composerScreenshots,
        clearDraft: true,
      });
      const savedItem = saveRes?.structuredContent?.lastSaved;
      if (promptInput) promptInput.value = '';
      if (notesInput) notesInput.value = '';
      if (pinInput) pinInput.checked = false;
      state.composerScreenshots = [];
      renderComposerScreenshots();
      setDraftStatus('');

      if (savedItem) {
        await sendItemsToChat([savedItem], targetNew);
      } else {
        await dispatchPromptText({ combinedText: text, ids: [], targetNew });
      }
    } catch (err) {
      const msg = err?.message || 'Failed to send idea';
      setDraftStatus('⚠️ Send error', true);
      showToast(`⚠️ ${msg}`);
    } finally {
      if (composerSendBtn) composerSendBtn.disabled = false;
      if (composerNewBtn) composerNewBtn.disabled = false;
      if (parkBtn) parkBtn.disabled = false;
    }
  };

  if (parkBtn) parkBtn.onclick = submitNewPrompt;
  if (composerSendBtn) composerSendBtn.onclick = () => sendFromComposer(false);
  if (composerNewBtn) composerNewBtn.onclick = () => sendFromComposer(true);
  if (voiceBtn) voiceBtn.onclick = toggleVoiceDictation;
  if (ssBtn && ssInput) {
    ssBtn.onclick = () => ssInput.click();
    ssInput.onchange = async () => {
      if (ssInput.files?.length) {
        await attachImageFiles(ssInput.files, 'composer');
        ssInput.value = '';
      }
    };
  }

  if (composerBox) {
    composerBox.addEventListener('dragover', (e) => {
      if ([...(e.dataTransfer?.types || [])].includes('Files')) {
        e.preventDefault();
        composerBox.classList.add('dragover');
      }
    });
    composerBox.addEventListener('dragleave', (e) => {
      if (!composerBox.contains(e.relatedTarget)) {
        composerBox.classList.remove('dragover');
      }
    });
    composerBox.addEventListener('drop', async (e) => {
      composerBox.classList.remove('dragover');
      if (e.dataTransfer?.files?.length) {
        const hasImg = [...e.dataTransfer.files].some((f) => String(f.type || '').startsWith('image/'));
        if (hasImg) {
          e.preventDefault();
          await attachImageFiles(e.dataTransfer.files, 'composer');
        }
      }
    });
  }

  window.addEventListener('paste', async (e) => {
    const items = [...(e.clipboardData?.items || [])];
    const imageFiles = items
      .filter((it) => it.kind === 'file' && String(it.type || '').startsWith('image/'))
      .map((it) => it.getAsFile())
      .filter(Boolean);
    if (imageFiles.length > 0) {
      e.preventDefault();
      await attachImageFiles(imageFiles, state.editingId ? 'edit' : 'composer');
    }
  });

  const lightboxModal = document.getElementById('lightbox-modal');
  const lightboxClose = document.getElementById('btn-lightbox-close');
  const lightboxCopyPath = document.getElementById('btn-lightbox-path');
  const lightboxPrev = document.getElementById('btn-lightbox-prev');
  const lightboxNext = document.getElementById('btn-lightbox-next');
  if (lightboxModal) {
    lightboxModal.onclick = (e) => {
      if (e.target === lightboxModal) closeLightbox();
    };
  }
  if (lightboxClose) lightboxClose.onclick = closeLightbox;
  if (lightboxPrev) lightboxPrev.onclick = () => stepLightbox(-1);
  if (lightboxNext) lightboxNext.onclick = () => stepLightbox(1);
  if (lightboxCopyPath) {
    lightboxCopyPath.onclick = () => {
      if (activeLightbox.filePath) copyText(activeLightbox.filePath, '📋 Copied screenshot file path');
    };
  }

  const helpBtn = document.getElementById('btn-help');
  const helpModal = document.getElementById('help-modal');
  const helpClose = document.getElementById('btn-help-close');
  if (helpBtn) helpBtn.onclick = () => toggleHelpModal();
  if (helpClose) helpClose.onclick = () => toggleHelpModal(false);
  if (helpModal) {
    helpModal.onclick = (e) => {
      if (e.target === helpModal) toggleHelpModal(false);
    };
  }
  document.querySelectorAll('[data-help-tab]').forEach((btn) => {
    btn.onclick = () => setHelpTab(btn.dataset.helpTab);
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (isLightboxOpen()) {
        closeLightbox();
        return;
      }
      if (isHelpOpen()) {
        toggleHelpModal(false);
        return;
      }
      if (state.editingId) {
        state.editingId = null;
        state.editingDraft = null;
        state.editingScreenshots = [];
        render();
      }
      return;
    }
    if (isLightboxOpen()) {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepLightbox(-1);
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepLightbox(1);
        return;
      }
    }
    if (e.key === 'F1') {
      e.preventDefault();
      toggleHelpModal();
      return;
    }
    const tag = (e.target?.tagName || '').toUpperCase();
    const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable;
    if (!isTyping && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (e.key === '?') {
        e.preventDefault();
        toggleHelpModal();
        return;
      }
      if (e.key === '/' && !isHelpOpen() && !isLightboxOpen()) {
        e.preventDefault();
        document.getElementById('filter-search')?.focus();
        return;
      }
    }
    if (e.altKey && (e.key === 'v' || e.key === 'V')) {
      e.preventDefault();
      toggleVoiceDictation();
    }
  });

  if (promptInput) {
    promptInput.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'Enter') {
        e.preventDefault();
        sendFromComposer(false);
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        submitNewPrompt();
      }
    });
    promptInput.addEventListener('input', () => {
      updateComposerClearBtn();
      scheduleDraftSave();
    });
  }
  if (notesInput) {
    notesInput.addEventListener('input', () => {
      updateComposerClearBtn();
      scheduleDraftSave();
    });
  }
  if (projInput) {
    projInput.addEventListener('input', () => {
      updateComposerClearBtn();
      scheduleDraftSave();
    });
  }
  if (prioInput) prioInput.addEventListener('change', scheduleDraftSave);
  if (pinInput) pinInput.addEventListener('change', scheduleDraftSave);

  const getSelected = () => state.allItems.filter((it) => state.selectedIds.has(it.id));
  const batchSend = document.getElementById('btn-batch-send');
  const batchNew = document.getElementById('btn-batch-new');
  const batchCopy = document.getElementById('btn-batch-copy');
  const batchDone = document.getElementById('btn-batch-done');
  const batchReopen = document.getElementById('btn-batch-reopen');
  const batchDelete = document.getElementById('btn-batch-delete');
  const batchClear = document.getElementById('btn-batch-clear');

  if (batchSend) batchSend.onclick = () => sendItemsToChat(getSelected(), false);
  if (batchNew) batchNew.onclick = () => sendItemsToChat(getSelected(), true);
  if (batchCopy) {
    batchCopy.onclick = () => {
      const sel = getSelected();
      if (sel.length) copyText(buildCombinedPrompt(sel), `📋 Copied ${sel.length} ideas`);
    };
  }
  if (batchDone) {
    batchDone.onclick = async () => {
      const ids = getSelected().map((x) => x.id);
      if (!ids.length) return;
      await callServer('app_set_status', { ids, status: 'done' });
      state.selectedIds.clear();
      render();
      showToast(`✓ Marked ${ids.length} done`);
    };
  }
  if (batchReopen) {
    batchReopen.onclick = async () => {
      const ids = getSelected().map((x) => x.id);
      if (!ids.length) return;
      await callServer('app_set_status', { ids, status: 'parked' });
      state.selectedIds.clear();
      render();
      showToast(`↩ Reopened ${ids.length} idea${ids.length === 1 ? '' : 's'}`);
    };
  }
  if (batchDelete) {
    batchDelete.onclick = async () => {
      const ids = getSelected().map((x) => x.id);
      if (!ids.length) return;
      if (!armOrConfirm('batch-delete')) return;
      await callServer('app_delete_item', { ids });
      ids.forEach((id) => {
        state.selectedIds.delete(id);
        state.attachedIds.delete(id);
      });
      await syncAttachedContext();
      showToast(`Removed ${ids.length} idea${ids.length === 1 ? '' : 's'}`);
    };
  }
  if (batchClear) {
    batchClear.onclick = () => {
      state.selectedIds.clear();
      render();
    };
  }

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.onclick = () => {
      state.tab = btn.dataset.tab || 'parked';
      render();
    };
  });

  const selectAllBtn = document.getElementById('btn-select-all');
  if (selectAllBtn) {
    selectAllBtn.onclick = () => {
      const visible = getFilteredItems();
      const allSelected = visible.length > 0 && visible.every((it) => state.selectedIds.has(it.id));
      if (allSelected) {
        visible.forEach((it) => state.selectedIds.delete(it.id));
      } else {
        visible.forEach((it) => state.selectedIds.add(it.id));
      }
      render();
    };
  }

  const filterProj = document.getElementById('filter-project');
  if (filterProj) {
    filterProj.onchange = () => {
      state.projectFilter = filterProj.value;
      render();
    };
  }

  const filterPrio = document.getElementById('filter-priority');
  if (filterPrio) {
    filterPrio.onchange = () => {
      state.priorityFilter = filterPrio.value;
      render();
    };
  }

  const filterSearch = document.getElementById('filter-search');
  if (filterSearch) {
    filterSearch.oninput = () => {
      state.search = filterSearch.value;
      render();
    };
  }

  const clearDoneBtn = document.getElementById('btn-clear-done');
  if (clearDoneBtn) {
    clearDoneBtn.onclick = async () => {
      if (!armOrConfirm('clear-done')) return;
      await callServer('app_delete_item', { clearDone: true });
      showToast('Cleared completed ideas');
    };
  }

  const refreshBtn = document.getElementById('btn-refresh');
  if (refreshBtn) {
    refreshBtn.onclick = async () => {
      try {
        await callServer('app_get_state', {});
        showToast('Refreshed');
      } catch (err) {
        showToast(`⚠️ ${err?.message || 'Refresh failed'}`);
      }
    };
  }

  const clearCtxBtn = document.getElementById('btn-clear-ctx');
  if (clearCtxBtn) {
    clearCtxBtn.onclick = async () => {
      state.attachedIds.clear();
      render();
      await syncAttachedContext();
    };
  }
}

app.ontoolinput = ({ arguments: args }) => {
  if (args?.project) {
    state.projectFilter = String(args.project);
    const projIn = document.getElementById('input-project');
    if (projIn && !projIn.value) projIn.value = String(args.project);
  }
  if (args?.status && ['parked', 'done', 'all'].includes(args.status)) {
    state.tab = args.status;
  }
};

app.ontoolresult = (result) => {
  if (result?.structuredContent && !result.structuredContent.isVoiceOrDraft) {
    ingestSnapshot(result.structuredContent);
  }
};

app.onhostcontextchanged = (ctx) => {
  applyRawHostContext(ctx);
};

async function boot() {
  bindControls();
  if (window.parent === window) {
    render();
    const statsSub = document.getElementById('stats-sub');
    if (statsSub) statsSub.textContent = 'Standalone preview (open inside Antigravity Side Pane)';
    return;
  }

  try {
    await ensureConnected();
    render();
  } catch (err) {
    render();
    const statsSub = document.getElementById('stats-sub');
    if (statsSub) {
      statsSub.textContent = `Connection error: ${err?.message || 'reopen Parking Lot tab'}`;
    }
    showToast(`⚠️ ${err?.message || 'Could not connect to Antigravity host'}`);
    return;
  }

  try {
    await callServer('app_get_state', {});
  } catch (err) {
    if (state.allItems.length === 0) {
      showToast(`⚠️ ${err?.message || 'Could not load parked ideas'}`);
    }
  }

  document.getElementById('input-prompt')?.focus();
}

boot();
