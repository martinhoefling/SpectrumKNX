import { useEffect, useState, type ReactNode } from 'react';

/**
 * Paints `placeholder` on the switching frame, then mounts `children` after
 * that paint. The ear header can update before charts or the telegram list run.
 */
export function AfterPaint({
  children,
  placeholder,
}: {
  children: ReactNode;
  placeholder?: ReactNode;
}) {
  const [show, setShow] = useState(false);
  useEffect(() => { setShow(true); }, []);
  return (
    <div style={{ flex: 1, minHeight: 0, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
      {show ? children : placeholder}
    </div>
  );
}
