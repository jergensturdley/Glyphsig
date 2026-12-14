"use client";

import { useEffect, useState } from "react";
import type { RegistrationMode, VerifyMode } from "@/lib/config";

export interface PublicConfig {
  verify: VerifyMode;
  registration: RegistrationMode;
  autoGrant: boolean;
  billing: { priceLabel: string } | null;
  crypto: { priceLabel: string } | null;
}

/** Instance settings from /api/config; null until loaded. */
export function useInstanceConfig(): PublicConfig | null {
  const [cfg, setCfg] = useState<PublicConfig | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/config")
      .then((r) => r.json())
      .then((c: PublicConfig) => live && setCfg(c))
      .catch(() => live && setCfg({ verify: "smtp", registration: "open", autoGrant: false, billing: null, crypto: null }));
    return () => {
      live = false;
    };
  }, []);
  return cfg;
}
