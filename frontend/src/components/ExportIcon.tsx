import { Upload } from 'lucide-react';

/** Inverted bracket on top, arrow down. The export mark used everywhere. */
export function ExportIcon({ size = 14, strokeWidth = 2.25 }: { size?: number; strokeWidth?: number }) {
  return (
    <Upload
      size={size}
      strokeWidth={strokeWidth}
      aria-hidden
      style={{ transform: 'scaleY(-1)' }}
    />
  );
}
