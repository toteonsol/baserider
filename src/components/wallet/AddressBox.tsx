"use client";
/**
 * An address you can use: the full address, Copy, a QR code a phone wallet
 * can scan, and a BaseScan link. The QR is drawn here (src/lib/money/qr.ts),
 * no image service sees the address.
 */
import { useMemo, useState } from "react";
import { addressUrl } from "@/lib/base/config";
import { encodeQr } from "@/lib/money/qr";

export function QrCode({ text, size = 168, label }: { text: string; size?: number; label: string }) {
  const m = useMemo(() => encodeQr(text), [text]);
  const n = m.length;
  const q = 4; // the quiet zone scanners need
  let d = "";
  m.forEach((row, y) => row.forEach((on, x) => on && (d += `M${x + q} ${y + q}h1v1h-1z`)));
  return (
    <svg viewBox={`0 0 ${n + q * 2} ${n + q * 2}`} width={size} height={size} role="img" aria-label={label} shapeRendering="crispEdges" className="block bg-white" data-testid="qr">
      <rect width="100%" height="100%" fill="#ffffff" />
      <path d={d} fill="#0a0b0d" />
    </svg>
  );
}

export function AddressBox({ address, name, note }: { address: string; name: string; note?: string }) {
  const [copied, setCopied] = useState(false);
  const [qr, setQr] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setQr(true); // no clipboard here: the QR and the full address still work
    }
  };
  return (
    <div className="mt-2" data-testid="address-box">
      <div className="font-telemetry break-all border-2 border-steel bg-ink px-3 py-2 text-[12.5px] leading-snug text-bone" data-testid="address-full">
        {address}
      </div>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        <button onClick={() => void copy()} className="gp-btn display border-2 border-steel px-3 py-1.5 text-[11px] font-bold uppercase tracking-wide text-bone hover:border-[#4d8bff]" data-testid="address-copy">
          {copied ? "Copied" : "Copy"}
        </button>
        <button
          onClick={() => setQr((v) => !v)}
          className={`gp-btn display border-2 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wide ${qr ? "border-[#4d8bff] text-[#8fb3ff]" : "border-steel text-bone hover:border-[#4d8bff]"}`}
          data-testid="address-qr"
        >
          {qr ? "Hide QR" : "QR code"}
        </button>
        <a href={addressUrl(address)} target="_blank" rel="noreferrer" className="gp-btn display border-2 border-steel px-3 py-1.5 text-[11px] font-bold uppercase tracking-wide text-flat hover:text-bone">
          BaseScan
        </a>
      </div>
      {qr && (
        <div className="mt-2 flex items-start gap-3">
          <div className="border-2 border-steel p-1.5">
            <QrCode text={address} label={`QR code for ${name}`} />
          </div>
          <p className="text-[12px] leading-snug text-flat">{note ?? `Scan with a phone wallet to send to your ${name}. Send on the Base network only.`}</p>
        </div>
      )}
    </div>
  );
}
