"use client";

import React from "react";
import { X, ShieldCheck } from "lucide-react";
import type { AuthUser } from "@/lib/auth";
import { triggerOpenAuthModal } from "@/lib/modalEvents";

interface CredentialsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectRole?: (user: AuthUser) => void;
}

export default function CredentialsModal({ isOpen, onClose }: CredentialsModalProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
      <div className="relative w-full max-w-md bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col" role="dialog" aria-modal="true">
        <div className="p-5 bg-gradient-to-r from-orange-50 via-amber-50 to-orange-50 border-b border-orange-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-orange-600" />
            <h3 className="text-base font-extrabold text-slate-900">Sign In Required</h3>
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-xl text-slate-400 hover:text-slate-700" aria-label="Close dialog">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-6 text-sm text-slate-600 space-y-4">
          <p>Demo previews are disabled. Sign in with your live Order It Up Cloud credentials to access your restaurant dashboard.</p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 font-semibold text-xs hover:bg-slate-50">Cancel</button>
            <button
              type="button"
              onClick={() => {
                onClose();
                triggerOpenAuthModal("login");
              }}
              className="px-5 py-2 rounded-xl bg-orange-600 text-white font-semibold text-xs hover:bg-orange-700"
            >
              Sign In
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
