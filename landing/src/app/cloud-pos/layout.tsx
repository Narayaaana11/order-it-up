import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Cloud POS Redirect | Order It Up",
  robots: {
    index: false,
    follow: true,
  },
};

export default function CloudPosLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return children;
}
