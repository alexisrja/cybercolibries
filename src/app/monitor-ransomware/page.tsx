import type { Metadata } from "next";
import { Monitor } from "./monitor";

export const metadata: Metadata = {
  title: "Monitor de ransomware",
  robots: { index: false, follow: false },
};

export default function MonitorPage() {
  return <Monitor />;
}
