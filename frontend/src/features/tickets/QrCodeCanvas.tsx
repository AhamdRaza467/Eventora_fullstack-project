import QRCode from 'qrcode';
import { useEffect, useState } from 'react';

interface QrCodeCanvasProps {
  value: string;
  size?: number;
  alt?: string;
}

export function QrCodeCanvas({
  value,
  size = 180,
  alt = 'Ticket entry QR code',
}: QrCodeCanvasProps) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void QRCode.toDataURL(value, {
      width: size,
      margin: 2,
      color: { dark: '#171614', light: '#ffffff' },
    }).then((url) => {
      if (active) {
        setDataUrl(url);
      }
    });
    return () => {
      active = false;
    };
  }, [value, size]);

  if (!dataUrl) {
    return (
      <div
        style={{
          width: size,
          height: size,
          display: 'grid',
          placeItems: 'center',
          border: '1px solid var(--outline-variant)',
          borderRadius: 'var(--radius)',
          backgroundColor: 'var(--surface)',
          fontSize: '0.8rem',
          color: 'var(--on-surface-variant)',
        }}
      >
        Generating QR…
      </div>
    );
  }

  return (
    <img
      src={dataUrl}
      width={size}
      height={size}
      alt={alt}
      style={{
        display: 'block',
        border: '1px solid var(--outline-variant)',
        borderRadius: 'var(--radius)',
        backgroundColor: '#ffffff',
      }}
    />
  );
}
