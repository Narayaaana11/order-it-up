"use client";

import React from "react";
import { ControlPlaneProvider } from "@/lib/control-plane-store";

export function Providers({ children }: { children: React.ReactNode }) {
  return <ControlPlaneProvider>{children}</ControlPlaneProvider>;
}
