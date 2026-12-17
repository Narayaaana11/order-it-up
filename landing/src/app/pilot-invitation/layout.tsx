import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Pilot Invitation | Order It Up",
  robots: {
    index: false,
    follow: false,
  },
};

export default function PilotInvitationLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return children;
}
