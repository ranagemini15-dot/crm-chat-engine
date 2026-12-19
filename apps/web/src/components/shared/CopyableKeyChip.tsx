"use client";

import * as React from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "@/lib/utils";

export interface CopyableKeyChipProps {
  value: string;
  label?: string;
  masked?: boolean;
  onCopied?: () => void;
  className?: string;
}

function maskKey(raw: string): string {
  if (raw.length <= 10) return "••••••••";
  return `${raw.slice(0, 6)}••••${raw.slice(-4)}`;
}

export function CopyableKeyChip({
  value,
  label,
  masked = true,
  onCopied,
  className,
}: CopyableKeyChipProps) {
  const [copied, setCopied] = React.useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      onCopied?.();
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard bisa dibatasi pada context HTTP non-localhost
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      title={copied ? "Tersalin" : `Salin ${label ?? "kunci"}`}
      className={cn(
        "inline-flex max-w-full items-center gap-2 rounded-lg border border-border bg-muted/60 px-2.5 py-1 font-mono text-xs text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        className
      )}
    >
      {label ? (
        <span className="font-sans font-medium text-muted-foreground">
          {label}:
        </span>
      ) : null}
      <span className="truncate">{masked ? maskKey(value) : value}</span>
      {copied ? (
        <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" strokeWidth={1.75} />
      ) : (
        <Copy className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
      )}
    </button>
  );
}