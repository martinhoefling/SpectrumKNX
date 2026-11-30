import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Clock, RefreshCw, Filter, LineChart } from 'lucide-react';
import { format, formatDistanceToNowStrict } from 'date-fns';
import type { Telegram } from '../hooks/useWebSocket';
import type { FilterOptions } from '../types/filters';
import { apiUrl } from '../utils/basePath';
import { formatDpt } from '../utils/knxSend';
import { BusValueText } from './BusValueText';
import { SendToGaPopover } from './SendToGaPopover';
import { TtAddrStack } from './TtCellLabels';
import { rowIconBtnStyle } from '../utils/buttonStyles';
import { readHasLaterResponse, readOutcomeForTelegram } from '../utils/groupValueEvents';
import { EventTypeLabel } from './EventTypeLabel';
import { useHeaderActionsSlot } from './HeaderActionsSlot';
import {
  GaReadPhaseProvider,
  useGaReadResponseIndex,
} from './GaReadPhase';

const LIMITS = [10, 20, 50, 100] as const;

/** Identity for a telegram row — stable across live prepends (no index). */
function telegramRowBaseKey(t: Telegram): string {
  return [
    t.timestamp,
    t.source_address,
    t.target_address,
    t.simplified_type ?? t.telegram_type ?? '',
    t.raw_hex ?? '',
  ].join('|');
}

/** Stable keys + stripe flags; duplicates get a #n suffix without shifting others. */
function telegramRowKeys(telegrams: Telegram[]): { key: string; stripe: boolean }[] {
  const seen = new Map<string, number>();
  return telegrams.map(t => {
    const base = telegramRowBaseKey(t);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    const key = n === 0 ? base : `${base}#${n}`;
    // Stripe from the identity, not position — prepends must not flip every row.
    let h = 0;
    for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
    return { key, stripe: (h & 1) === 0 };
  });
}

function TelegramTypeLabel({ telegram }: { telegram: Telegram }) {
  const index = useGaReadResponseIndex();
  const answered = telegram.simplified_type === 'Read' && readHasLaterResponse(index, telegram);
  const outcome = readOutcomeForTelegram(index, telegram);
  return (
    <EventTypeLabel
      kind={telegram.simplified_type || telegram.telegram_type || ''}
      answered={answered}
      outcome={outcome}
      style={{ fontWeight: 600, fontSize: '0.72rem', textTransform: 'uppercase' }}
    />
  );
}

interface LastSeenOverlayProps {
  filterOptions: FilterOptions;
  /** One or more addresses to show on open. Multiple are merged (e.g. all GAs of a KO). */
  initialAddresses: string[];
  initialMode: 'ga' | 'pa';
  /** When true, offer send-to-GA popovers on PA-mode target cells. */
  writeEnabled?: boolean;
  sendPanelAddresses?: ReadonlySet<string>;
  activeSendJobAddresses?: ReadonlySet<string>;
  latestTelegram?: Telegram | null;

  limit?: number;
  onLimitChange?: (limit: number) => void;
  autoRefresh?: boolean;
  onAutoRefreshChange?: (refresh: boolean) => void;
  onSelectionChange?: (mode: 'ga' | 'pa', addresses: string[]) => void;
  /** Cross-navigation icons on GA/device rows and the SOURCE/TARGET columns
   * (#341): add-to-filter for both kinds, plus visualize for GAs. */
  onFilterDevice?: (pa: string) => void;
  onFilterGAs?: (addresses: string[]) => void;
  onVisualizeGAs?: (addresses: string[]) => void;
  /** Jump from the send popover's last-value timestamp to the telegram list. */
  onGotoTelegram?: (telegram: Telegram) => void;
}

const thStyle: React.CSSProperties = {
  padding: '0.5rem 0.75rem',
  textAlign: 'left',
  fontWeight: 600,
  fontSize: '0.7rem',
  textTransform: 'uppercase',
  letterSpacing: '0.05em',
  color: 'var(--text-dim)',
  whiteSpace: 'nowrap',
};

const tdStyle: React.CSSProperties = {
  padding: '0.45rem 0.75rem',
  verticalAlign: 'middle',
};

export const LastSeenOverlay: React.FC<LastSeenOverlayProps> = ({
  filterOptions,
  initialAddresses,
  initialMode,
  writeEnabled = false,
  sendPanelAddresses,
  activeSendJobAddresses,
  latestTelegram,
  limit: limitProp,
  onLimitChange,
  autoRefresh: autoRefreshProp,
  onAutoRefreshChange,
  onSelectionChange,
  onFilterDevice,
  onFilterGAs,
  onVisualizeGAs,
  onGotoTelegram,
}) => {
  const [mode, setMode] = useState<'ga' | 'pa'>(initialMode);
  const [selectedAddresses, setSelectedAddresses] = useState<string[]>(initialAddresses);
  const [internalLimit, setInternalLimit] = useState<number>(20);
  const limit = limitProp !== undefined ? limitProp : internalLimit;
  const setLimit = (val: number | ((prev: number) => number)) => {
    const next = typeof val === 'function' ? val(limit) : val;
    setInternalLimit(next);
    onLimitChange?.(next);
  };
  const [telegrams, setTelegrams] = useState<Telegram[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [lastFetchedAt, setLastFetchedAt] = useState<Date | null>(null);
  const [internalAutoRefresh, setInternalAutoRefresh] = useState(false);
  const autoRefresh = autoRefreshProp !== undefined ? autoRefreshProp : internalAutoRefresh;
  const setAutoRefresh = (val: boolean | ((prev: boolean) => boolean)) => {
    const next = typeof val === 'function' ? val(autoRefresh) : val;
    setInternalAutoRefresh(next);
    onAutoRefreshChange?.(next);
  };

  // Props → local selection only. Never mirror local state back via an effect:
  // that fought Filter/Focus updates and re-ran on every unstable parent callback.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMode(prev => (prev !== initialMode ? initialMode : prev));
    setSelectedAddresses(prev => {
      if (prev.length !== initialAddresses.length || prev.some((v, i) => v !== initialAddresses[i])) {
        return initialAddresses;
      }
      return prev;
    });
  }, [initialMode, initialAddresses]);

  // Matching telegrams that arrived while frozen and are not shown yet (#374).
  const [pendingCount, setPendingCount] = useState(0);

  const addressList = mode === 'ga' ? filterOptions.targets : filterOptions.sources;
  const multi = selectedAddresses.length > 1;
  // Stable fetch identity — array reference churn must not refetch / replace the table.
  const selectionKey = `${mode}|${selectedAddresses.join(',')}|${limit}`;
  const fetchGenRef = useRef(0);

  const fetchData = useCallback(async () => {
    if (selectedAddresses.length === 0) {
      setTelegrams([]);
      return;
    }
    const gen = ++fetchGenRef.current;
    setIsLoading(true);
    try {
      // The backend treats a comma-separated value as an OR filter, so a KO's
      // multiple group addresses are merged into one most-recent-first list.
      const param = mode === 'ga' ? 'target_address' : 'source_address';
      const res = await fetch(
        apiUrl(`/api/telegrams?${param}=${encodeURIComponent(selectedAddresses.join(','))}&limit=${limit}`)
      );
      const json = await res.json();
      if (gen !== fetchGenRef.current) return; // stale response — selection moved on
      setTelegrams(json.telegrams ?? []);
      setPendingCount(0);
      setLastFetchedAt(new Date());
    } catch {
      // network errors are non-fatal
    } finally {
      if (gen === fetchGenRef.current) setIsLoading(false);
    }
  // selectionKey captures mode + addresses + limit
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectionKey]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchData();
  }, [fetchData]);

  // Live or frozen (#374). Live shows every matching telegram the moment it
  // arrives over the websocket — including what was just written from here —
  // so there is no refresh timer. Frozen keeps the list as it is and only
  // counts what came in; going live again catches up.
  const wasLiveRef = useRef(autoRefresh);
  useEffect(() => {
    if (autoRefresh && !wasLiveRef.current) void fetchData();
    wasLiveRef.current = autoRefresh;
  }, [autoRefresh, fetchData]);

  // Match against refs so a new addresses[] identity does not replay the last
  // telegram or bump lastFetchedAt (that looked like the table "switching").
  const selectedRef = useRef(selectedAddresses);
  const modeRef = useRef(mode);
  const liveRef = useRef(autoRefresh);
  const limitRef = useRef(limit);
  /* eslint-disable react-hooks/refs -- latestTelegram effect reads these without replaying on identity churn */
  selectedRef.current = selectedAddresses;
  modeRef.current = mode;
  liveRef.current = autoRefresh;
  limitRef.current = limit;
  /* eslint-enable react-hooks/refs */

  useEffect(() => {
    if (!latestTelegram) return;
    const selected = selectedRef.current;
    const m = modeRef.current;
    const match = m === 'ga'
      ? selected.includes(latestTelegram.target_address)
      : selected.includes(latestTelegram.source_address);
    if (!match) return;
    if (!liveRef.current) {
      setPendingCount(n => n + 1);
      return;
    }
    let added = false;
    setTelegrams(prev => {
      const exists = prev.some(t => {
        const tTime = new Date(t.timestamp.endsWith('Z') || t.timestamp.includes('+') ? t.timestamp : t.timestamp + 'Z').getTime();
        const ltTime = new Date(latestTelegram.timestamp.endsWith('Z') || latestTelegram.timestamp.includes('+') ? latestTelegram.timestamp : latestTelegram.timestamp + 'Z').getTime();
        return Math.abs(tTime - ltTime) < 1000
          && t.source_address === latestTelegram.source_address
          && t.target_address === latestTelegram.target_address;
      });
      if (exists) return prev;
      added = true;
      return [latestTelegram, ...prev].slice(0, limitRef.current);
    });
    if (added) setLastFetchedAt(new Date());
  }, [latestTelegram]);

  // Cross-navigation from a SOURCE/TARGET table cell of the "other" kind
  // (e.g. a device shown as a GA telegram's source): switch mode and select
  // it (#341). Notify the parent from the gesture — not from a sync effect.
  const gotoAddress = (address: string, kind: 'ga' | 'pa') => {
    setMode(kind);
    setSelectedAddresses([address]);
    onSelectionChange?.(kind, [address]);
  };

  const selectedInfo = !multi
    ? addressList.find(a => a.address === selectedAddresses[0])
    : undefined;

  const getDelta = (idx: number): string | null => {
    if (idx >= telegrams.length - 1) return null;
    const diffMs =
      new Date(telegrams[idx].timestamp).getTime() -
      new Date(telegrams[idx + 1].timestamp).getTime();
    if (diffMs < 60_000) return `+${(diffMs / 1000).toFixed(1)}s`;
    if (diffMs < 3_600_000) return `+${(diffMs / 60_000).toFixed(1)}m`;
    return `+${(diffMs / 3_600_000).toFixed(1)}h`;
  };

  const rowMeta = useMemo(() => telegramRowKeys(telegrams), [telegrams]);
  // Tick so "… ago" advances once a second without remounting rows on every bus event.
  const [, setAgoTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setAgoTick(n => n + 1), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Limit / Live / refresh sit in the shared tt-header actions ear (before Focus),
  // same chrome as Visualization (quiet toggles + grouped segment + action with icon).
  // Fall back inline when the slot is absent (tests).
  const headerActionsEl = useHeaderActionsSlot();
  const liveTitle = autoRefresh
    ? 'Live: telegrams appear as they arrive — click to freeze the list'
    : pendingCount > 0
      ? `Frozen: ${pendingCount} newer telegram${pendingCount === 1 ? '' : 's'} not shown — click to go live`
      : 'Frozen — click to go live';
  const toolbar = (
    <>
      <div
        className="tt-header-action-group"
        role="group"
        aria-label="Last seen row limit"
        title="How many telegrams to show"
      >
        {LIMITS.map(l => (
          <button
            key={l}
            type="button"
            className="tt-header-action tt-header-action-quiet"
            aria-pressed={limit === l}
            onClick={() => setLimit(l)}
          >
            {l}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="tt-header-action tt-header-action-quiet"
        aria-pressed={autoRefresh}
        onClick={() => setAutoRefresh(r => !r)}
        title={liveTitle}
      >
        {!autoRefresh && pendingCount > 0
          ? `Live · ${pendingCount > 99 ? '99+' : pendingCount}`
          : 'Live'}
      </button>
      <button
        type="button"
        className="tt-header-action"
        onClick={() => void fetchData()}
        disabled={isLoading}
        title="Refresh now"
      >
        <RefreshCw size={14} strokeWidth={2.25} style={{ animation: isLoading ? 'spin 1s linear infinite' : 'none' }} />
        Refresh
      </button>
      {lastFetchedAt && (
        <span
          className="tt-header-text"
          title="Last refreshed"
          style={{ color: 'var(--text-dim)', fontWeight: 500, fontSize: '0.75rem', padding: '0 0.15rem' }}
        >
          {format(lastFetchedAt, 'HH:mm:ss')}
        </span>
      )}
    </>
  );

  return (
    <GaReadPhaseProvider rows={telegrams} mode="merge">
    <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>

      {/* ── Main content ─────────────────────────────────────────────── */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>

        {headerActionsEl && createPortal(toolbar, headerActionsEl)}

        {/* Title / selection — same --bg-tag surface as the active tab ear / viz sheet.
            Toolbar lives in tt-header when the slot is mounted. */}
        <div style={{
          padding: '0.65rem 1rem', borderBottom: '1px solid var(--border-color)',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          flexShrink: 0, gap: '1rem',
          background: 'var(--bg-tag)',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', minWidth: 0 }}>
            <Clock size={15} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} />
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontWeight: 600, fontSize: '0.875rem' }}>Last Seen Values</div>
              {selectedAddresses.length > 0 && (
                <div style={{
                  display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.25rem 0.5rem',
                  marginTop: '0.15rem', minWidth: 0,
                }}>
                  {selectedAddresses.map(addr => {
                    const info = addressList.find(a => a.address === addr);
                    const showSend = writeEnabled && mode === 'ga';
                    return (
                      <span
                        key={addr}
                        data-ga-row={showSend ? '' : undefined}
                        style={{ display: 'inline-flex', minWidth: 0, maxWidth: '100%' }}
                      >
                        <TtAddrStack
                          role={mode === 'ga' ? 'target' : 'source'}
                          address={addr}
                          name={!multi ? info?.name : undefined}
                          showName={!multi && !!info?.name}
                          style={{ width: 'auto', maxWidth: '100%' }}
                          afterAddress={showSend ? (
                            <span onClick={e => e.stopPropagation()}>
                              <SendToGaPopover
                                address={addr}
                                name={info?.name}
                                dptMain={info?.main}
                                dptSub={info?.sub}
                                panelMatched={!!sendPanelAddresses?.has(addr)}
                                jobActive={!!activeSendJobAddresses?.has(addr)}
                                onGotoTelegram={onGotoTelegram}
                                latestTelegram={latestTelegram}
                              />
                            </span>
                          ) : undefined}
                        />
                      </span>
                    );
                  })}
                  {multi && (
                    <span style={{ fontSize: '0.73rem', color: 'var(--text-dim)', whiteSpace: 'nowrap' }}>
                      — {selectedAddresses.length} {mode === 'ga' ? 'group addresses' : 'devices'}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
          {!headerActionsEl && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexShrink: 0 }}>
              {toolbar}
            </div>
          )}
        </div>

        {/* Table */}
        <div style={{ flex: 1, overflowY: 'auto' }}>
          {selectedAddresses.length === 0 ? (
            <div style={{ padding: '4rem', textAlign: 'center', color: 'var(--text-dim)', fontSize: '0.875rem' }}>
              No addresses selected.
            </div>
          ) : !isLoading && telegrams.length === 0 ? (
            <div style={{ padding: '4rem', textAlign: 'center', color: 'var(--text-dim)', fontSize: '0.875rem' }}>
              No telegrams found for <span style={{ fontFamily: "'JetBrains Mono', monospace", color: 'var(--text-main)' }}>{selectedAddresses.join(', ')}</span>.
            </div>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8125rem' }}>
              <thead>
                <tr style={{
                  borderBottom: '1px solid var(--border-color)',
                  position: 'sticky', top: 0,
                  background: 'var(--bg-panel)', zIndex: 1,
                }}>
                  <th style={thStyle}>Time</th>
                  <th style={thStyle}>∆t</th>
                  {multi && <th style={thStyle}>{mode === 'ga' ? 'GA' : 'PA'}</th>}
                  <th style={thStyle}>{mode === 'ga' ? 'Source' : 'Target'}</th>
                  <th style={thStyle}>{mode === 'ga' ? 'Source Name' : 'Target Name'}</th>
                  <th style={thStyle}>Type</th>
                  <th style={thStyle}>Value</th>
                  <th style={thStyle}>DPT</th>
                </tr>
              </thead>
              <tbody>
                {telegrams.map((t, idx) => (
                  <tr
                    key={rowMeta[idx]?.key ?? `${t.timestamp}-${idx}`}
                    style={{
                      borderBottom: '1px solid var(--border-subtle)',
                      background: rowMeta[idx]?.stripe ? 'var(--bg-subtle)' : 'transparent',
                    }}
                  >
                    <td style={tdStyle}>
                      <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: '0.78rem', whiteSpace: 'nowrap' }}>
                        {format(new Date(t.timestamp), 'HH:mm:ss.SSS')}
                      </div>
                      <div style={{ fontSize: '0.65rem', color: 'var(--text-dim)', marginTop: '0.1rem' }}>
                        {formatDistanceToNowStrict(new Date(t.timestamp), { addSuffix: true })}
                      </div>
                    </td>
                    <td style={{ ...tdStyle, fontFamily: "'JetBrains Mono', monospace", fontSize: '0.72rem', color: 'var(--text-dim)', whiteSpace: 'nowrap' }}>
                      {getDelta(idx) ?? '—'}
                    </td>
                    {multi && (
                      <td style={{ ...tdStyle, fontFamily: "'JetBrains Mono', monospace", fontSize: '0.78rem', color: 'var(--accent-primary)', whiteSpace: 'nowrap' }}>
                        {mode === 'ga' ? t.target_address : t.source_address}
                      </td>
                    )}
                    <td style={tdStyle} {...(mode === 'pa' ? { 'data-ga-row': '' } : {})}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}>
                        <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: '0.78rem', color: 'var(--text-dim)' }}>
                          {mode === 'ga' ? t.source_address : t.target_address}
                        </span>
                        {mode === 'pa' && writeEnabled && (
                          <SendToGaPopover
                            address={t.target_address}
                            name={t.target_name}
                            dptMain={t.dpt_main}
                            dptSub={t.dpt_sub}
                            panelMatched={!!sendPanelAddresses?.has(t.target_address)}
                            jobActive={!!activeSendJobAddresses?.has(t.target_address)}
                            onGotoTelegram={onGotoTelegram}
                            latestTelegram={latestTelegram}
                          />
                        )}
                        {/* Cross-navigation icons on the "other kind" address of
                            this telegram (#341): a device shown while viewing a
                            GA's history, or a GA shown while viewing a device's. */}
                        {mode === 'ga' ? (
                          <>
                            {onFilterDevice && (
                              <button
                                style={rowIconBtnStyle}
                                title="Filter by this device"
                                onClick={() => onFilterDevice(t.source_address)}
                                onMouseEnter={e => (e.currentTarget.style.color = 'var(--accent-primary)')}
                                onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-dim)')}
                              >
                                <Filter size={11} />
                              </button>
                            )}
                            <button
                              style={rowIconBtnStyle}
                              title="Show last seen values for this device"
                              onClick={() => gotoAddress(t.source_address, 'pa')}
                              onMouseEnter={e => (e.currentTarget.style.color = 'var(--accent-primary)')}
                              onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-dim)')}
                            >
                              <Clock size={11} />
                            </button>
                          </>
                        ) : (
                          <>
                            {onVisualizeGAs && (
                              <button
                                style={rowIconBtnStyle}
                                title="Visualize this group address"
                                onClick={() => onVisualizeGAs([t.target_address])}
                                onMouseEnter={e => (e.currentTarget.style.color = 'var(--accent-primary)')}
                                onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-dim)')}
                              >
                                <LineChart size={11} />
                              </button>
                            )}
                            {onFilterGAs && (
                              <button
                                style={rowIconBtnStyle}
                                title="Filter by this group address"
                                onClick={() => onFilterGAs([t.target_address])}
                                onMouseEnter={e => (e.currentTarget.style.color = 'var(--accent-primary)')}
                                onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-dim)')}
                              >
                                <Filter size={11} />
                              </button>
                            )}
                            <button
                              style={rowIconBtnStyle}
                              title="Show last seen values for this group address"
                              onClick={() => gotoAddress(t.target_address, 'ga')}
                              onMouseEnter={e => (e.currentTarget.style.color = 'var(--accent-primary)')}
                              onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-dim)')}
                            >
                              <Clock size={11} />
                            </button>
                          </>
                        )}
                      </span>
                    </td>
                    <td style={{ ...tdStyle, color: 'var(--text-dim)', fontSize: '0.78rem', maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {(mode === 'ga' ? t.source_name : t.target_name) || '—'}
                    </td>
                    <td style={tdStyle}>
                      <TelegramTypeLabel telegram={t} />
                    </td>
                    <td style={tdStyle}>
                      <BusValueText
                        value={t}
                        dpt={
                          formatDpt(selectedInfo?.main, selectedInfo?.sub)
                          || formatDpt(t.dpt_main, t.dpt_sub)
                        }
                        as="span"
                      />
                    </td>
                    <td style={{ ...tdStyle, color: 'var(--text-dim)', fontSize: '0.75rem' }}>
                      {t.dpt_name || (t.dpt_main != null ? `DPT ${t.dpt_main}` : '—')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
    </GaReadPhaseProvider>
  );
};
