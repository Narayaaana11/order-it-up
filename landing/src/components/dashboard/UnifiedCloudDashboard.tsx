"use client";

import React from "react";
import type { AuthUser } from "@/lib/auth";
import CloudPortalPage from "./CloudHqPortal";

export function UnifiedCloudDashboard({
  user,
  onSignOut,
}: {
  user: AuthUser;
  onSignOut: () => void;
}) {
  return <CloudPortalPage user={user} onSignOut={onSignOut} />;
}
