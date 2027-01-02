import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  ClipboardCopy,
  Download,
  Link2,
  Pause,
  Play,
  ShieldCheck,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { useStudy } from '../context/StudyContext';
import { getTodayKey } from '../utils/storage';
import type { PrivacyMode } from '../utils/privacy';
import {
  AGENT_PACKET_FORMAT,
  AGENT_PROPOSAL_SCOPES,
  AGENT_READ_SCOPES,
  AgentAccessMode,
  AgentAccessStore,
  AgentProposal,
  agentBlockReason,
  appendAgentAudit,
  buildAgentInstructionPrompt,
  buildAgentSummary,
  canImportAgentPacket,
  canShareAgentSummary,
  decideProposal,
  disconnectAllAgents,
  editPendingProposal,
  enforceGlobalPrivacyGate,
  importAgentPacket,
  loadAgentAccessStore,
  parseAgentPacket,
  resetAgentAccess,
  saveAgentAccessStore,
  setAgentAccessMode,
  setAgentAccessPaused,
} from '../utils/agentAccess';

interface AgentAccessPanelProps {
  privacyMode: PrivacyMode;
  strictOffline: boolean;
}

const MODE_COPY: Array<{ id: AgentAccessMode; label: string; detail: string }> = [
  { id: 'private', label: 'Private', detail: 'Linked AI gets nothing. Pending proposals are cancelled.' },
  { id: 'read-only', label: 'Read-only', detail: 'Copy a scoped summary out. No packets can be imported.' },
  { id: 'ask', label: 'Ask Before Writing', detail: 'Packets enter an approval queue. Nothing auto-applies.' },
];

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function AgentAccessPanel({ privacyMode, strictOffline }: AgentAccessPanelProps) {
  const { state, applyProposedActionsBatch, undoLastHeliumRun, canUndoHelium, showToast } = useStudy();
  const gate = useMemo(() => ({ privacyMode, strictOffline }), [privacyMode, strictOffline]);
  const [store, setStore] = useState<AgentAccessStore>(() => loadAgentAccessStore());
  const [packetText, setPacketText] = useState('');
  const [packetError, setPacketError] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<'disconnect' | 'reset' | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editSummaries, setEditSummaries] = useState<Record<string, string>>({});
  const [removedActionIds, setRemovedActionIds] = useState<Set<string>>(new Set());
  const [lastApprovedId, setLastApprovedId] = useState<string | null>(null);

  const persist = useCallback((next: AgentAccessStore) => {
    setStore(saveAgentAccessStore(next));
  }, []);

  useEffect(() => {
    const sync = () => setStore(loadAgentAccessStore());
    const onErased = () => {
      sync();
      setPacketText('');
      setPacketError(null);
      setConfirmAction(null);
      setEditingId(null);
      setEditSummaries({});
      setRemovedActionIds(new Set());
      setLastApprovedId(null);
    };
    window.addEventListener('pr-agent-access-updated', sync);
    window.addEventListener('pr-workspace-erased', onErased);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('pr-agent-access-updated', sync);
      window.removeEventListener('pr-workspace-erased', onErased);
      window.removeEventListener('storage', sync);
    };
  }, []);

  useEffect(() => {
    setStore((current) => {
      const next = enforceGlobalPrivacyGate(current, gate);
      return next === current ? current : saveAgentAccessStore(next);
    });
  }, [gate]);

  const settings = store.settings;
  const blockedReason = agentBlockReason(settings, gate);
  const globalBlocked = privacyMode === 'private' || strictOffline;
  const isBlocked = Boolean(blockedReason);
  // Saved scope choices are preserved while blocked, but they are inactive:
  // nothing is shared or proposed until the block is lifted.
  const readScopesDisabled = isBlocked;
  const proposalScopesDisabled = isBlocked || settings.mode !== 'ask';
  const summary = useMemo(
    () => buildAgentSummary(state, settings, getTodayKey(), gate),
    [state, settings, gate]
  );
  const summaryText = summary ? JSON.stringify(summary, null, 2) : '';
  const mcpUrl = typeof window !== 'undefined' ? `${window.location.origin}/mcp` : '/mcp';
  const instruction = buildAgentInstructionPrompt(settings, mcpUrl);
  const pending = store.proposals.filter((p) => p.status === 'pending');
  const alreadyDisconnected =
    settings.mode === 'private' &&
    settings.readScopes.length === 0 &&
    settings.proposalScopes.length === 0 &&
    pending.length === 0;

  // One-flow setup guidance for Raphael, derived only from the existing
  // Phase 1 state. A step can show as ready/done from local settings, but
  // nothing here claims a live connection: sharing and importing still
  // happen only when the owner copies/pastes below.
  const setupSteps: Array<{ title: string; detail: string; done: boolean }> = [
    {
      title: 'You stay the owner; Private overrides everything',
      detail: globalBlocked
        ? 'Global Private / Strict Offline Shield is on, so Raphael gets nothing. Only leave it above if you deliberately want to share a scoped summary.'
        : 'Global Private / Strict Offline Shield is off. Turning either back on immediately blocks linked AI and cancels pending proposals.',
      done: !globalBlocked,
    },
    {
      title: 'Choose how Raphael may help',
      detail:
        settings.mode === 'private'
          ? 'Pick Read-only for advice from a summary, or Ask Before Writing if Raphael should manage by proposing changes for your approval.'
          : settings.paused
            ? 'Linked AI is paused. Resume below when you want to share or import again.'
            : settings.mode === 'ask'
              ? 'Ask Before Writing is on: Raphael can propose, but every write waits for your approval.'
              : 'Read-only is on: Raphael can advise from a summary you copy, but cannot send proposals back.',
      done: settings.mode !== 'private' && !settings.paused && !globalBlocked,
    },
    {
      title: 'Grant only the scopes Raphael needs',
      detail:
        settings.readScopes.length === 0
          ? 'Select at least one “may see” scope below. Notes, recall answers, keys, and passcodes are never included.'
          : settings.mode === 'ask' && settings.proposalScopes.length === 0
            ? 'Summary scopes are chosen. Add at least one “may propose” scope so Raphael can return an action packet.'
            : 'Scopes are chosen. You can narrow or remove them at any time; unselected areas stay out of the summary and packet validation.',
      done:
        settings.readScopes.length > 0 &&
        (settings.mode !== 'ask' || settings.proposalScopes.length > 0) &&
        !isBlocked,
    },
    {
      title: 'Copy the instructions + scoped summary to Raphael',
      detail: canShareAgentSummary(settings, gate)
        ? 'Ready below: use “Copy instructions”, then check the summary preview and “Copy summary”. Paste both into Raphael yourself — there is no live or public access to this app or your data.'
        : 'This becomes ready after the steps above. Raphael cannot open this browser, browse your workspace, or pull data on its own.',
      done: canShareAgentSummary(settings, gate),
    },
    {
      title: 'Approve Raphael’s proposals before anything writes',
      detail:
        pending.length > 0
          ? `${pending.length} proposal(s) are waiting in the approval queue below. Preview, edit, approve, or reject each one.`
          : canImportAgentPacket(settings, gate)
            ? 'Ask Raphael for a JSON action packet, paste it under “Import action packet”, then preview/edit/approve it. Nothing auto-applies.'
            : 'In Ask Before Writing mode, Raphael’s packet is pasted back here and queued for approval. Nothing auto-applies.',
      done: pending.length > 0 || canImportAgentPacket(settings, gate),
    },
    {
      title: 'Pause or disconnect any time',
      detail:
        'Use Pause, switch back to Private, or “Disconnect all agents” at the bottom. Disconnecting clears scopes and pending proposals; your workspace data itself is not deleted.',
      done: alreadyDisconnected,
    },
  ];

  const updateSettings = (patch: Partial<AgentAccessStore['settings']>) => {
    persist({
      ...store,
      settings: { ...settings, ...patch, updatedAt: new Date().toISOString() },
    });
  };

  const toggleScope = (kind: 'readScopes' | 'proposalScopes', id: string) => {
    const current = settings[kind] as string[];
    const next = current.includes(id) ? current.filter((s) => s !== id) : [...current, id];
    updateSettings({ [kind]: next } as Partial<AgentAccessStore['settings']>);
  };

  const handleCopySummary = async () => {
    if (!summaryText) return;
    const ok = await copyText(summaryText);
    persist(appendAgentAudit(store, 'summary-export', `Scoped summary ${ok ? 'copied' : 'prepared for manual copy'} (${settings.readScopes.join(', ')}).`, ok));
    showToast(ok ? 'Scoped summary copied. Paste it into your linked AI.' : 'Copy failed — select the summary text and copy it manually.', ok ? 'success' : 'warning');
  };

  const handleDownloadSummary = () => {
    if (!summaryText) return;
    const blob = new Blob([summaryText], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `productive-registry-agent-summary-${getTodayKey()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    persist(appendAgentAudit(store, 'summary-export', `Scoped summary downloaded (${settings.readScopes.join(', ')}).`));
    showToast('Scoped summary downloaded.', 'success');
  };

  const handleImport = () => {
    // Base decisions on the freshest store so another tab's changes are
    // not overwritten by this panel's snapshot.
    const result = importAgentPacket(loadAgentAccessStore(), packetText, gate, state);
    persist(result.store);
    if (result.error) {
      setPacketError(result.error);
      showToast(result.error, 'warning');
      return;
    }
    setPacketText('');
    setPacketError(null);
    showToast('Proposal added to the approval queue. Nothing has been applied.', 'success');
  };

  const handleApprove = (proposal: AgentProposal) => {
    const freshStore = loadAgentAccessStore();
    const freshProposal = freshStore.proposals.find((p) => p.id === proposal.id);
    if (!freshProposal || freshProposal.status !== 'pending') {
      setStore(freshStore);
      showToast('This proposal is no longer pending. The queue has been refreshed.', 'warning');
      return;
    }
    if (Date.parse(freshProposal.expiresAt) <= Date.now()) {
      // Persisting renormalizes the expired proposal to closed.
      persist(freshStore);
      showToast('This proposal has expired. Ask your linked AI for a fresh packet.', 'warning');
      return;
    }
    proposal = freshProposal;
    const packet = JSON.stringify({
      format: AGENT_PACKET_FORMAT,
      version: 1,
      source: proposal.source,
      reason: proposal.reason,
      actions: proposal.actions.map((a) => ({ name: a.name, args: a.args, summary: a.summary })),
    });
    const parsed = parseAgentPacket(packet, freshStore.settings, gate, state);
    if (!parsed.ok) {
      setPacketError(parsed.error);
      showToast(parsed.error, 'warning');
      return;
    }
    const actionsWithIds = parsed.packet.actions.map((action, index) => ({
      ...action,
      id: proposal.actions[index]?.id ?? action.id,
    }));
    const result = applyProposedActionsBatch(actionsWithIds, { source: 'linked-ai-mcp' });
    const decision = result.applied === parsed.packet.actions.length
      ? 'approved'
      : result.applied > 0
        ? 'partially-applied'
        : 'failed';
    const summaryLine =
      `${result.applied} applied, ${result.failed} failed from ${proposal.source}.` +
      (result.results.some((r) => !r.ok)
        ? ` ${result.results.filter((r) => !r.ok).map((r) => r.message).join(' ')}`
        : '');
    persist(decideProposal(freshStore, proposal.id, decision, summaryLine, result.appliedIds, result.failedIds));
    setLastApprovedId(result.applied > 0 ? proposal.id : null);
    showToast(summaryLine, decision === 'failed' ? 'warning' : 'success');
  };

  const startEdit = (proposal: AgentProposal) => {
    setEditingId(proposal.id);
    setRemovedActionIds(new Set());
    setEditSummaries(Object.fromEntries(proposal.actions.map((a) => [a.id, a.summary])));
  };

  const saveEdit = (proposal: AgentProposal) => {
    const actions = proposal.actions
      .filter((a) => !removedActionIds.has(a.id))
      .map((a) => ({ ...a, summary: editSummaries[a.id]?.trim() || a.summary }));
    const result = editPendingProposal(loadAgentAccessStore(), proposal.id, actions, gate, state);
    if (result.error) {
      showToast(result.error, 'warning');
      return;
    }
    persist(result.store);
    setEditingId(null);
    showToast('Proposal updated and revalidated.', 'success');
  };

  return (
    <div id="linked-ai-mcp" className="space-y-4 rounded-2xl bg-surface-muted/35 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-sm font-bold text-ink">
            <Link2 className="h-4 w-4 text-primary" aria-hidden="true" />
            Linked AI (MCP)
          </h3>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-ink-secondary">
            Separate from the built-in Personal Assistant, which stays your in-app manager.
            Linked AI cannot read this browser or write live. You copy a scoped summary out;
            any action packet comes back here for preview and approval.
          </p>
        </div>
        <span className="rounded-full bg-surface px-3 py-1.5 text-[11px] font-semibold text-ink-secondary">
          {blockedReason ? 'Private / blocked' : settings.mode === 'ask' ? 'Ask Before Writing' : 'Read-only'}
        </span>
      </div>

      {blockedReason && (
        <p className="flex items-center gap-2 rounded-xl bg-surface/80 p-3 text-xs font-semibold text-ink" role="status">
          <ShieldCheck className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          <span>
            {blockedReason} Checked scopes below are your saved choices only — they stay
            inactive and share/propose nothing while this block is on.
            {globalBlocked
              ? ' Leave global Private / turn off Strict Offline Shield above before choosing Read-only or Ask.'
              : ''}
          </span>
        </p>
      )}

      <section aria-labelledby="connect-raphael-heading" className="space-y-3 rounded-xl bg-surface/70 p-3 sm:p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h4 id="connect-raphael-heading" className="text-xs font-bold text-ink">
              Connect Raphael privately
            </h4>
            <p className="mt-1 max-w-2xl text-[11px] leading-relaxed text-ink-secondary">
              One guided flow using today’s Phase 1 controls: Raphael can act as your
              manager across the scopes you grant — planning and proposing — while you
              remain the owner and final approver. This is <strong>not</strong> a live
              connection yet and your data is never made public: Raphael sees only the
              scoped summary you copy to it, and writes only after you approve a packet here.
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-surface-muted/60 px-2.5 py-1 text-[11px] font-semibold text-ink-secondary">
            Phase 1 · manual, approval-first
          </span>
        </div>
        <ol className="space-y-2">
          {setupSteps.map((step, index) => (
            <li key={step.title} className="flex min-w-0 items-start gap-3 rounded-xl bg-surface-muted/35 p-3">
              <span
                aria-hidden="true"
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${step.done ? 'bg-primary text-primary-ink' : 'bg-surface text-ink-secondary'}`}
              >
                {step.done ? <Check className="h-3.5 w-3.5" /> : index + 1}
              </span>
              <span className="min-w-0">
                <span className="block text-xs font-semibold text-ink">
                  {step.title}
                  <span className="sr-only">{step.done ? ' (ready or done)' : ' (not yet)'}</span>
                </span>
                <span className="mt-0.5 block text-[11px] leading-relaxed text-ink-muted">{step.detail}</span>
              </span>
            </li>
          ))}
        </ol>
        <p className="text-[11px] leading-relaxed text-ink-muted">
          A future live connection would need authenticated, scoped, revocable access —
          it is not enabled by this checklist, and no unauthenticated endpoint is created.
        </p>
      </section>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3" role="group" aria-label="Linked AI mode">
        {MODE_COPY.map((mode) => {
          const active = settings.mode === mode.id;
          const modeDisabled = globalBlocked && mode.id !== 'private';
          return (
            <button
              key={mode.id}
              type="button"
              aria-pressed={active}
              disabled={modeDisabled}
              title={
                modeDisabled
                  ? 'Global Private / Strict Offline Shield overrides Linked AI — change the privacy mode above first'
                  : undefined
              }
              onClick={() => persist(setAgentAccessMode(store, mode.id))}
              className={`min-h-[44px] rounded-xl p-3 text-left disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${active ? 'bg-primary text-primary-ink' : 'bg-surface/70 text-ink hover:bg-surface'}`}
            >
              <span className="block text-xs font-bold">{mode.label}</span>
              <span className={`mt-1 block text-[11px] leading-relaxed ${active ? 'text-primary-ink/85' : 'text-ink-muted'}`}>{mode.detail}</span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={globalBlocked || settings.mode === 'private'}
          title={
            globalBlocked || settings.mode === 'private'
              ? 'Linked AI is already blocked in Private mode — pause/resume applies in Read-only or Ask mode'
              : undefined
          }
          onClick={() => persist(setAgentAccessPaused(store, !settings.paused))}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-line bg-surface px-4 py-2 text-xs font-semibold text-ink disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          {settings.paused ? <Play className="h-4 w-4" aria-hidden="true" /> : <Pause className="h-4 w-4" aria-hidden="true" />}
          {settings.paused ? 'Resume linked AI' : 'Pause linked AI'}
        </button>
        <button
          type="button"
          onClick={async () => showToast(await copyText(mcpUrl) ? 'MCP endpoint copied.' : mcpUrl, 'info')}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-line bg-surface px-4 py-2 text-xs font-semibold text-ink cursor-pointer"
        >
          <ClipboardCopy className="h-4 w-4" aria-hidden="true" /> Copy MCP endpoint
        </button>
        <button
          type="button"
          disabled={isBlocked}
          title={isBlocked ? 'Instructions are unavailable while Linked AI is private, paused, or blocked' : undefined}
          onClick={async () => showToast(await copyText(instruction) ? 'Linked-AI instructions copied.' : 'Copy failed.', 'info')}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-line bg-surface px-4 py-2 text-xs font-semibold text-ink disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          <ClipboardCopy className="h-4 w-4" aria-hidden="true" /> Copy instructions
        </button>
      </div>
      <p className="break-all text-[11px] text-ink-muted">MCP endpoint: {mcpUrl} · Stateless Phase 1 tools only; no account, token, or live personal-data access.</p>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <fieldset className="space-y-2" disabled={readScopesDisabled}>
          <legend className="text-xs font-bold text-ink">What linked AI may see</legend>
          {readScopesDisabled && (
            <p className="text-[11px] leading-relaxed text-ink-muted">
              Inactive while Linked AI is blocked — checked items are saved choices, not current sharing.
            </p>
          )}
          {!readScopesDisabled && settings.readScopes.length === 0 && (
            <p className="text-[11px] leading-relaxed text-ink-muted">
              No read scopes selected — no summary can be copied or downloaded until you choose at least one.
            </p>
          )}
          {AGENT_READ_SCOPES.map((scope) => (
            <label key={scope.id} className={`flex min-h-[44px] items-start gap-3 rounded-xl bg-surface/70 p-3 ${readScopesDisabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}>
              <input
                type="checkbox"
                checked={settings.readScopes.includes(scope.id)}
                disabled={readScopesDisabled}
                onChange={() => toggleScope('readScopes', scope.id)}
                className="mt-0.5 h-5 w-5 shrink-0"
              />
              <span>
                <span className="block text-xs font-semibold text-ink">{scope.label}</span>
                <span className="block text-[11px] text-ink-muted">{scope.detail}</span>
              </span>
            </label>
          ))}
        </fieldset>

        <fieldset className="space-y-2" disabled={proposalScopesDisabled}>
          <legend className="text-xs font-bold text-ink">What linked AI may propose</legend>
          {proposalScopesDisabled && (
            <p className="text-[11px] leading-relaxed text-ink-muted">
              {isBlocked
                ? 'Inactive while Linked AI is blocked — checked items are saved choices, not current permission.'
                : 'Inactive in Read-only mode — switch to Ask Before Writing to use proposal scopes.'}
            </p>
          )}
          {!proposalScopesDisabled && settings.proposalScopes.length === 0 && (
            <p className="text-[11px] leading-relaxed text-ink-muted">
              No proposal scopes selected — action packets cannot be imported until you choose at least one.
            </p>
          )}
          {AGENT_PROPOSAL_SCOPES.map((scope) => (
            <label key={scope.id} className={`flex min-h-[44px] items-start gap-3 rounded-xl bg-surface/70 p-3 ${proposalScopesDisabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}>
              <input
                type="checkbox"
                checked={settings.proposalScopes.includes(scope.id)}
                disabled={proposalScopesDisabled}
                onChange={() => toggleScope('proposalScopes', scope.id)}
                className="mt-0.5 h-5 w-5 shrink-0"
              />
              <span>
                <span className="block text-xs font-semibold text-ink">{scope.label}</span>
                <span className="block text-[11px] text-ink-muted">{scope.detail}</span>
              </span>
            </label>
          ))}
          <p className="text-[11px] leading-relaxed text-ink-muted">
            Never grantable: API keys, passcodes, backup replacement, privacy changes, timers, theme/navigation, or screen-time logging.
          </p>
        </fieldset>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-bold text-ink">Scoped summary preview</h4>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!canShareAgentSummary(settings, gate)} onClick={() => void handleCopySummary()} className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-primary px-4 py-2 text-xs font-bold text-primary-ink disabled:opacity-40 cursor-pointer">
              <ClipboardCopy className="h-4 w-4" aria-hidden="true" /> Copy summary
            </button>
            <button type="button" disabled={!canShareAgentSummary(settings, gate)} onClick={handleDownloadSummary} className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-line bg-surface px-4 py-2 text-xs font-semibold text-ink disabled:opacity-40 cursor-pointer">
              <Download className="h-4 w-4" aria-hidden="true" /> Download
            </button>
          </div>
        </div>
        <textarea
          readOnly
          value={
            summaryText ||
            (isBlocked
              ? 'Private / paused — no summary is generated while linked AI is blocked.'
              : 'No read scopes selected — choose at least one scope above to generate a scoped summary.')
          }
          aria-label="Scoped summary preview"
          className="pr-control min-h-36 w-full resize-y p-3 font-mono text-[11px] leading-relaxed text-ink"
        />
        <p className="text-[11px] text-ink-muted">Notes and recall answers are never included. Check the preview before sharing.</p>
      </div>

      <div className="space-y-2">
        <label htmlFor="agent-packet" className="text-xs font-bold text-ink">Import action packet</label>
        <textarea
          id="agent-packet"
          value={packetText}
          onChange={(e) => { setPacketText(e.target.value); setPacketError(null); }}
          disabled={!canImportAgentPacket(settings, gate)}
          placeholder={
            canImportAgentPacket(settings, gate)
              ? 'Paste the JSON action packet from your linked AI…'
              : globalBlocked
                ? 'Leave global Private / turn off Strict Offline Shield, then use Ask Before Writing to import proposals.'
                : settings.mode === 'private'
                  ? 'Switch Linked AI from Private to Ask Before Writing to import proposals.'
                  : settings.paused
                    ? 'Resume Linked AI to import proposals.'
                    : settings.mode !== 'ask'
                      ? 'Switch to Ask Before Writing to import proposals.'
                      : 'Select at least one proposal scope above to import proposals.'
          }
          className="pr-control min-h-32 w-full resize-y p-3 font-mono text-[11px] leading-relaxed text-ink disabled:opacity-50"
        />
        {packetError && <p className="text-xs font-medium text-alert" role="alert">{packetError}</p>}
        <button type="button" disabled={!canImportAgentPacket(settings, gate) || !packetText.trim()} onClick={handleImport} className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-primary px-4 py-2 text-xs font-bold text-primary-ink disabled:opacity-40 cursor-pointer">
          <Check className="h-4 w-4" aria-hidden="true" /> Validate &amp; queue for approval
        </button>
      </div>

      <div className="space-y-2" aria-live="polite">
        <h4 className="text-xs font-bold text-ink">Approval queue ({pending.length} pending)</h4>
        {store.proposals.length === 0 && <p className="text-xs text-ink-muted">No linked-AI proposals yet.</p>}
        {[...pending, ...store.proposals.filter((p) => p.status !== 'pending')].map((proposal) => (
          <article key={proposal.id} className="space-y-2 rounded-xl bg-surface/80 p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="break-words text-xs font-bold text-ink">{proposal.source} · {proposal.actions.length} action(s)</p>
                <p className="text-[11px] text-ink-muted">
                  {proposal.status} · expires {new Date(proposal.expiresAt).toLocaleString()}
                  {proposal.reason ? ` · ${proposal.reason}` : ''}
                </p>
                {proposal.resultSummary && <p className="mt-1 break-words text-[11px] text-ink-secondary">{proposal.resultSummary}</p>}
              </div>
              {proposal.id === lastApprovedId && canUndoHelium && (
                <button type="button" onClick={() => { if (undoLastHeliumRun()) setLastApprovedId(null); }} className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-line px-3 py-2 text-xs font-semibold text-ink cursor-pointer">
                  <Undo2 className="h-4 w-4" aria-hidden="true" /> Undo
                </button>
              )}
            </div>
            <ul className="space-y-1">
              {proposal.actions.map((action) => (
                <li key={action.id} className="break-words rounded-lg bg-surface-muted/50 px-3 py-2 text-xs text-ink-secondary">
                  {editingId === proposal.id ? (
                    <span className="flex flex-wrap items-center gap-2">
                      <input
                        value={editSummaries[action.id] ?? action.summary}
                        onChange={(e) => setEditSummaries((cur) => ({ ...cur, [action.id]: e.target.value }))}
                        aria-label={`Summary for ${action.name}`}
                        className="pr-control min-h-[44px] min-w-0 flex-1 px-3 py-2 text-xs text-ink"
                      />
                      <label className="flex min-h-[44px] items-center gap-2 text-[11px] font-medium">
                        <input
                          type="checkbox"
                          checked={removedActionIds.has(action.id)}
                          onChange={(e) => setRemovedActionIds((cur) => {
                            const next = new Set(cur);
                            if (e.target.checked) next.add(action.id); else next.delete(action.id);
                            return next;
                          })}
                          className="h-5 w-5"
                        />
                        Remove
                      </label>
                      <span className="block w-full break-all font-mono text-[11px] leading-relaxed text-ink-muted">
                        {action.name} {JSON.stringify(action.args)}
                      </span>
                    </span>
                  ) : (
                    <>
                      <span className="font-semibold text-ink">{action.summary}</span>{' '}
                      <span className="text-ink-muted">({action.name})</span>
                      {/* The summary is written by the linked AI; the validated
                          arguments below are exactly what approval applies. */}
                      <span className="mt-1 block break-all font-mono text-[11px] leading-relaxed text-ink-muted">
                        {JSON.stringify(action.args)}
                      </span>
                    </>
                  )}
                </li>
              ))}
            </ul>
            {proposal.status === 'pending' && (
              <div className="flex flex-wrap gap-2">
                {editingId === proposal.id ? (
                  <>
                    <button type="button" onClick={() => saveEdit(proposal)} className="min-h-[44px] rounded-full bg-primary px-4 py-2 text-xs font-bold text-primary-ink cursor-pointer">Save edit</button>
                    <button type="button" onClick={() => setEditingId(null)} className="min-h-[44px] rounded-full border border-line px-4 py-2 text-xs font-semibold text-ink cursor-pointer">Cancel edit</button>
                  </>
                ) : (
                  <>
                    <button type="button" disabled={Boolean(blockedReason) || settings.mode !== 'ask'} title={settings.mode !== 'ask' && !blockedReason ? 'Switch Linked AI to Ask Before Writing to approve proposals' : undefined} onClick={() => handleApprove(proposal)} className="inline-flex min-h-[44px] items-center gap-1 rounded-full bg-primary px-4 py-2 text-xs font-bold text-primary-ink disabled:opacity-40 cursor-pointer">
                      <Check className="h-4 w-4" aria-hidden="true" /> Approve &amp; apply
                    </button>
                    <button type="button" disabled={isBlocked} title={isBlocked ? 'Editing is unavailable while Linked AI is blocked; you can still reject this proposal' : undefined} onClick={() => startEdit(proposal)} className="min-h-[44px] rounded-full border border-line px-4 py-2 text-xs font-semibold text-ink disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer">Edit</button>
                    <button type="button" onClick={() => persist(decideProposal(loadAgentAccessStore(), proposal.id, 'rejected', `Rejected proposal from ${proposal.source}.`))} className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-line px-4 py-2 text-xs font-semibold text-ink cursor-pointer">
                      <X className="h-4 w-4" aria-hidden="true" /> Reject
                    </button>
                  </>
                )}
              </div>
            )}
          </article>
        ))}
      </div>

      <details className="rounded-xl bg-surface/70 p-3">
        <summary className="min-h-[44px] cursor-pointer py-2 text-xs font-bold text-ink">Linked-AI audit ({store.audit.length})</summary>
        {store.audit.length === 0 ? (
          <p className="text-xs text-ink-muted">No linked-AI activity recorded.</p>
        ) : (
          <ul className="space-y-1">
            {store.audit.slice(0, 20).map((entry) => (
              <li key={entry.id} className="break-words text-[11px] text-ink-secondary">
                {new Date(entry.at).toLocaleString()} · {entry.summary}
              </li>
            ))}
          </ul>
        )}
      </details>

      <div className="flex flex-wrap gap-2">
        {confirmAction ? (
          <>
            <button
              type="button"
              onClick={() => {
                persist(confirmAction === 'disconnect' ? disconnectAllAgents(store) : resetAgentAccess());
                setConfirmAction(null);
                showToast(confirmAction === 'disconnect' ? 'All linked AI disconnected.' : 'Linked AI reset to Private.', 'info');
              }}
              className="min-h-[44px] rounded-full bg-alert px-4 py-2 text-xs font-bold text-white cursor-pointer"
            >
              Confirm {confirmAction === 'disconnect' ? 'disconnect all' : 'reset linked AI'}
            </button>
            <button type="button" onClick={() => setConfirmAction(null)} className="min-h-[44px] rounded-full border border-line px-4 py-2 text-xs font-semibold text-ink cursor-pointer">Cancel</button>
          </>
        ) : (
          <>
            <button type="button" disabled={alreadyDisconnected} title={alreadyDisconnected ? 'Linked AI is already private with no scopes selected' : undefined} onClick={() => setConfirmAction('disconnect')} className="min-h-[44px] rounded-full border border-line bg-surface px-4 py-2 text-xs font-semibold text-ink disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer">Disconnect all agents</button>
            <button type="button" onClick={() => setConfirmAction('reset')} className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-line bg-surface px-4 py-2 text-xs font-semibold text-ink cursor-pointer">
              <Trash2 className="h-4 w-4" aria-hidden="true" /> Reset linked AI
            </button>
          </>
        )}
      </div>
    </div>
  );
}
