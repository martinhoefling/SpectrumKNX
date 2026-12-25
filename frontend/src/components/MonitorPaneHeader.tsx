import type { ReactNode } from 'react';
import { PANE_HEADER_H } from './ResizablePane';

/** Ear strip shared by the list and the visualization so a tab switch can paint it alone. */
export function MonitorPaneHeader({
  leading,
  trailing,
}: {
  leading: ReactNode;
  trailing: ReactNode;
}) {
  return (
    <div
      data-tt-header=""
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '0.5rem',
        height: PANE_HEADER_H,
        padding: 0,
        flexShrink: 0,
        minWidth: 0,
        width: '100%',
        boxSizing: 'border-box',
        borderBottom: '1px solid var(--tt-header-rule, var(--border-color))',
      }}
    >
      <div
        data-tt-header-leading=""
        style={{
          flex: '1 1 0',
          minWidth: 0,
          alignSelf: 'stretch',
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'flex-start',
          gap: '0.5rem',
          boxSizing: 'border-box',
        }}
      >
        {leading}
      </div>
      <div
        data-tt-header-trailing=""
        style={{
          flex: '0 0 auto',
          flexShrink: 0,
          minWidth: 'min-content',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-end',
          gap: '0.5rem',
          boxSizing: 'border-box',
        }}
      >
        {trailing}
      </div>
    </div>
  );
}
