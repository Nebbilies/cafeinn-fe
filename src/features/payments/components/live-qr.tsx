'use client';

import { useCallback, useSyncExternalStore } from 'react';
import { QRCodeSVG } from 'qrcode.react';

export function useQrVisibleUntil(deadline: number | undefined) {
  const subscribe = useCallback((notify: () => void) => {
    if (deadline === undefined) return () => {};
    const timeout = window.setTimeout(notify, Math.max(0, deadline - Date.now()));
    window.addEventListener('pageshow', notify);
    document.addEventListener('visibilitychange', notify);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener('pageshow', notify);
      document.removeEventListener('visibilitychange', notify);
    };
  }, [deadline]);
  return useSyncExternalStore(subscribe, () => deadline !== undefined && Date.now() < deadline, () => false);
}

export function LiveQr({ payload, label, className }: { payload: string; label: string; className: string }) {
  return <QRCodeSVG value={payload} title={label} role="img" className={className} size={256}
    marginSize={4} fgColor="#000000" bgColor="#ffffff" />;
}
