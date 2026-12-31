import type { Metadata } from "next";
import type { ReactNode } from "react";

import "./globals.css";

export const metadata: Metadata = {
  description:
    "Try Fieldwork with your own API keys. Compare providers and see every call and its cost.",
  title: "Fieldwork Playground",
};

const RootLayout = ({ children }: { children: ReactNode }) => (
  <html lang="en-GB">
    <body>{children}</body>
  </html>
);

export default RootLayout;
