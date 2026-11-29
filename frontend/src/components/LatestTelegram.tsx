import type { ReactNode } from 'react';
import type { Telegram } from '../hooks/useWebSocket';
import { useLatestTelegram } from '../hooks/telegramFeed';

/**
 * Renders `children` with the newest telegram from the feed, re-rendering only
 * this subtree per telegram. Lets a parent hand `latestTelegram` to a panel
 * without holding it in its own state (which re-rendered everything else too).
 */
export function LatestTelegram({ children }: { children: (latest: Telegram | null) => ReactNode }) {
  return <>{children(useLatestTelegram())}</>;
}
