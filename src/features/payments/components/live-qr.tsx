'use client';

import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';

export function useQrVisibleUntil(deadline: number | undefined) {
  const [expired, setExpired] = useState<number>();
  useEffect(() => {
    if (deadline === undefined) return;
    const timeout = window.setTimeout(() => setExpired(deadline), Math.max(0, deadline - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [deadline]);
  return deadline !== undefined && expired !== deadline;
}

export function LiveQr({ payload, label, className }: { payload: string; label: string; className: string }) {
  return <QRCodeSVG value={payload} title={label} role="img" className={className} size={256}
    marginSize={4} fgColor="#000000" bgColor="#ffffff" />;
}
