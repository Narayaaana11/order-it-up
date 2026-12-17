import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Table Ordering | Order It Up",
  robots: {
    index: false,
    follow: false,
  },
};

export default function RestaurantTableLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return children;
}
