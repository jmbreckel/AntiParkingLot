/**
 * Bridge to Antigravity's local ConversationService (Connect HTTP+JSON)
 * for listing recent conversations and starting new conversations directly
 * from the Parking Lot UI (including from the Global Sidebar view).
 */

export class ConversationBridge {
  getConfig() {
    const address = (process.env.ANTIGRAVITY_LS_ADDRESS || '').trim();
    const csrfToken = (process.env.ANTIGRAVITY_CSRF_TOKEN || '').trim();
    const defaultProjectId = (process.env.ANTIGRAVITY_PROJECT_ID || '').trim();
    const currentConversationId = (process.env.ANTIGRAVITY_CONVERSATION_ID || '').trim();
    return {
      available: Boolean(address && csrfToken),
      address,
      csrfToken,
      defaultProjectId,
      currentConversationId,
    };
  }

  isAvailable() {
    return this.getConfig().available;
  }

  async _call(method, body = {}, timeoutMs = 8000) {
    const cfg = this.getConfig();
    if (!cfg.available) {
      throw new Error(
        'Direct ConversationService bridge is unavailable in this server process. Open Parking Lot from the right-hand Side Pane (+ -> Parking Lot) to send directly into chat.'
      );
    }
    const url = `http://${cfg.address}/product.v1.ConversationService/${method}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Connect-Protocol-Version': '1',
        'x-antigravity-csrf-token': cfg.csrfToken,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });

    const text = await res.text();
    let parsed = null;
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      parsed = null;
    }

    if (!res.ok) {
      const msg = parsed?.message || parsed?.error || text || `HTTP ${res.status}`;
      throw new Error(`ConversationService.${method} failed: ${msg}`);
    }
    return parsed || {};
  }

  async listConversations({ pageSize = 20, projectId = '', timeoutMs = 4000 } = {}) {
    const body = {
      pageSize: Math.min(50, Math.max(1, Number(pageSize) || 20)),
      includeArchived: false,
    };
    if (projectId && String(projectId).trim()) {
      body.projectId = String(projectId).trim();
    }
    const data = await this._call('ListConversations', body, timeoutMs);
    const cfg = this.getConfig();
    const list = Array.isArray(data.conversations) ? data.conversations : [];
    return list.map((c) => ({
      id: c.id,
      title: c.annotations?.title || c.state?.summary || `Conversation ${String(c.id || '').slice(0, 8)}`,
      summary: c.state?.summary || '',
      runState: c.state?.runState || 'RUN_STATE_IDLE',
      projectId: c.metadata?.projectId || '',
      environmentId: c.metadata?.environmentId || '',
      updateTime: c.state?.updateTime || c.metadata?.createTime || '',
      pinned: Boolean(c.annotations?.pinned),
      starred: Boolean(c.annotations?.starred),
      isCurrent: Boolean(cfg.currentConversationId && c.id === cfg.currentConversationId),
    }));
  }

  async createConversation({ promptText, title = '', projectId = '', model = '' } = {}) {
    const cleanPrompt = String(promptText || '').trim();
    if (!cleanPrompt) {
      throw new Error('Prompt text cannot be empty.');
    }

    const cfg = this.getConfig();
    let resolvedProjectId = String(projectId || '').trim() || cfg.defaultProjectId;

    // If no explicit projectId was supplied, infer the most recently active projectId
    if (!resolvedProjectId) {
      try {
        const recent = await this.listConversations({ pageSize: 5, timeoutMs: 1500 });
        const withProj = recent.find((c) => c.projectId);
        if (withProj?.projectId) {
          resolvedProjectId = withProj.projectId;
        }
      } catch {
        // Proceed without projectId if lookup fails
      }
    }

    const autoTitle =
      String(title || '').trim() ||
      cleanPrompt.split('\n')[0].slice(0, 68) + (cleanPrompt.split('\n')[0].length > 68 ? '…' : '');

    const body = {
      title: autoTitle,
      prompt: [{ text: cleanPrompt }],
    };
    if (resolvedProjectId) {
      body.projectId = resolvedProjectId;
    }
    if (model && String(model).trim()) {
      body.model = String(model).trim();
    }

    const data = await this._call('CreateConversation', body, 10000);
    const conv = data.conversation || {};
    return {
      id: conv.id || '',
      title: conv.annotations?.title || autoTitle,
      projectId: conv.metadata?.projectId || resolvedProjectId || '',
      runState: conv.state?.runState || 'RUN_STATE_RUNNING',
    };
  }
}
