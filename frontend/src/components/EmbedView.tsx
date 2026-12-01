import { useState, useEffect, useLayoutEffect, useCallback } from 'react';
import { Visualizer } from './Visualizer';
import type { BuildingData } from './BuildingOverlay';
import { useWebSocket, type Telegram } from '../hooks/useWebSocket';
import { loadHistoryTelegrams, type LoadedRange } from '../utils/historyLoad';
import { emptyActiveFilters, hasActiveFilters, matchesTelegram } from '../types/filters';
import { apiUrl, wsUrl } from '../utils/basePath';
import type { VizViewState } from '../utils/viewUrl';

const DEFAULT_REFRESH_SECONDS = 300;
const DEFAULT_LIMIT = 100000;

/** Oldest telegram of these GAs. Empty when the bus has none. */
async function oldestTelegramIso(targets: string[]): Promise<string> {
  const q = new URLSearchParams();
  q.set('order', 'asc');
  q.set('limit', '1');
  if (targets.length > 0) q.set('target_address', targets.join(','));
  const res = await fetch(apiUrl(`/api/telegrams?${q.toString()}`));
  if (!res.ok) throw new Error(`Server error: ${res.status}`);
  const data = await res.json();
  const ts = data.telegrams?.[0]?.timestamp;
  return typeof ts === 'string' ? ts : '';
}

/**
 * Chart links name the window by its edges. `follow` leaves an edge open so
 * it can stay live: the right edge, the left edge at a fixed span, or both.
 * A plain relative link is unchanged.
 */
async function resolveRange(view: VizViewState): Promise<LoadedRange> {
  if (view.followLeft && view.span) {
    const endMs = view.follow
      ? Date.now()
      : view.range.kind === 'absolute' && view.range.endTime
        ? Date.parse(view.range.endTime)
        : Date.now();
    const start = new Date(endMs - view.span * 1000).toISOString();
    const end = view.follow ? '' : new Date(endMs).toISOString();
    return { kind: 'absolute', startTime: start, endTime: end };
  }
  if (!view.fromOldest && !view.follow && !(view.chart && view.range.kind === 'absolute')) {
    return view.range;
  }
  const start = view.fromOldest
    ? await oldestTelegramIso(view.plot)
    : view.range.kind === 'absolute' ? view.range.startTime : '';
  const end = view.follow || view.range.kind !== 'absolute' ? '' : view.range.endTime;
  return { kind: 'absolute', startTime: start, endTime: end };
}

/**
 * Chart-only rendering of a shared view (#150) for iframes / dashboard cards
 * (e.g. a Home Assistant Webpage card). Relative windows stay current via the
 * live websocket feed plus a periodic window re-fetch; absolute windows are
 * static.
 */
export function EmbedView({ view }: { view: VizViewState }) {
  const [telegrams, setTelegrams] = useState<Telegram[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [building, setBuilding] = useState<BuildingData | null>(null);

  // The embed has no filter pane, so this page owns its single building fetch.
  useEffect(() => {
    let cancelled = false;
    fetch(apiUrl('/api/building'))
      .then(r => r.json())
      .then((data: BuildingData) => {
        if (!cancelled && data?.status === 'ok') setBuilding(data);
      })
      .catch(() => {
        if (!cancelled) setBuilding(null);
      });
    return () => { cancelled = true; };
  }, []);

  // A whole-view embed restyles the page. A chart link only recolours text,
  // and can drop the page background when `bg=0`.
  useLayoutEffect(() => {
    if (view.chart) {
      if (!view.frame?.clearBg) return;
      const html = document.documentElement;
      const body = document.body;
      const prevHtml = html.style.background;
      const prevBody = body.style.background;
      const prevImage = body.style.backgroundImage;
      html.style.background = 'transparent';
      body.style.background = 'transparent';
      body.style.backgroundImage = 'none';
      return () => {
        html.style.background = prevHtml;
        body.style.background = prevBody;
        body.style.backgroundImage = prevImage;
      };
    }
    if (view.theme) document.documentElement.setAttribute('data-theme', view.theme);
  }, [view.chart, view.theme, view.frame?.clearBg]);

  const limit = view.limit ?? DEFAULT_LIMIT;
  const liveEdge = view.follow || view.range.kind === 'relative';

  const load = useCallback(() => {
    let cancelled = false;
    const filters = view.chart
      ? { ...emptyActiveFilters(), targets: view.plot }
      : view.filters;
    resolveRange(view)
      .then(range => loadHistoryTelegrams(range, limit, filters))
      .then(({ telegrams: result }) => {
        if (cancelled) return;
        setTelegrams(result);
        setError(null);
      })
      .catch(err => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Load failed');
      })
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => { cancelled = true; };
  }, [view, limit]);

  useEffect(() => {
    const cancel = load();
    if (!liveEdge) return cancel;
    const interval = window.setInterval(load, (view.refresh ?? DEFAULT_REFRESH_SECONDS) * 1000);
    return () => {
      cancel?.();
      window.clearInterval(interval);
    };
  }, [load, liveEdge, view.refresh]);

  // Between re-fetches, append live telegrams. A chart link keeps only its GAs.
  // The newest `limit` rows stay, so the right edge remains the live one.
  const handleTelegram = useCallback((t: Telegram) => {
    if (!liveEdge) return;
    if (view.chart) {
      if (view.plot.length > 0 && !view.plot.includes(t.target_address)) return;
    } else if (hasActiveFilters(view.filters) && !matchesTelegram(t, view.filters)) return;
    setTelegrams(prev => {
      const next = [t, ...prev];
      return next.length > limit ? next.slice(0, limit) : next;
    });
  }, [view, limit, liveEdge]);

  useWebSocket(wsUrl('/ws/telegrams'), handleTelegram);

  if (!loaded) {
    return <div style={centered}>Loading…</div>;
  }
  if (error) {
    return <div style={{ ...centered, color: 'var(--error)' }}>{error}</div>;
  }
  if (telegrams.length === 0) {
    return <div style={centered}>No telegrams in the selected window.</div>;
  }

  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <Visualizer
        telegrams={telegrams}
        selectedTargets={view.plot}
        building={building}
        embed
        bare={view.chart}
        frame={view.frame}
        textTone={view.chart ? view.theme : undefined}
        pinnedHidden={view.hide}
        following={view.follow}
        followSpanMs={view.followLeft && view.span ? view.span * 1000 : undefined}
        zoomRange={view.follow ? null : undefined}
      />
    </div>
  );
}

const centered: React.CSSProperties = {
  height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
  color: 'var(--text-dim)', fontSize: '0.875rem',
};
