import { PRIMARY_MONITOR_ID, type WorkspaceSelection } from '../components/WorkspaceControl';

/**
 * First screen after load. A shared history link wins over a restored Send
 * tab; otherwise the persisted Send tab is restored before the workspace URL.
 */
export function initialWorkspaceSelection(input: {
  sharedView: boolean;
  sendPanelOpen: boolean;
  tab?: string | null;
  view?: string | null;
}): WorkspaceSelection {
  if (input.sharedView || input.tab === 'history') return { kind: 'fixed', id: 'history' };
  if (input.sendPanelOpen) return { kind: 'fixed', id: 'send' };
  if (input.tab === 'import' || input.view === 'database') return { kind: 'fixed', id: 'settings' };
  if (input.view === 'building') return { kind: 'fixed', id: 'building' };
  if (input.view === 'statistics') return { kind: 'fixed', id: 'statistics' };
  return { kind: 'monitor', id: PRIMARY_MONITOR_ID };
}
