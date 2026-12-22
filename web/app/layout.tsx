import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "StyleShift — try the look, not the person",
  description:
    "See a look you spotted online on yourself, using only the clothes. Faces and skin are removed before anything is generated.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
