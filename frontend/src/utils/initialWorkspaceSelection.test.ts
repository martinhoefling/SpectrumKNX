import { describe, expect, it } from 'vitest';
import { initialWorkspaceSelection } from './initialWorkspaceSelection';

describe('initialWorkspaceSelection', () => {
  it('opens a shared history link ahead of a restored Send tab', () => {
    expect(initialWorkspaceSelection({
      sharedView: true,
      sendPanelOpen: true,
      tab: 'live',
    })).toEqual({ kind: 'fixed', id: 'history' });
  });

  it('restores Send when no shared link is present', () => {
    expect(initialWorkspaceSelection({
      sharedView: false,
      sendPanelOpen: true,
    })).toEqual({ kind: 'fixed', id: 'send' });
  });

  it('opens history from the workspace tab before Send', () => {
    expect(initialWorkspaceSelection({
      sharedView: false,
      sendPanelOpen: true,
      tab: 'history',
    })).toEqual({ kind: 'fixed', id: 'history' });
  });
});
