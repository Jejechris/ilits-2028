import type { Metadata } from "next";
import "../workspace/workspace.css";
import "../workspace/[workspaceId]/finance/finance.css";
import "../workspace/[workspaceId]/events/[eventId]/event.css";
import "../workspace/[workspaceId]/docs/docs.css";
import "../workspace/[workspaceId]/feed/feed.css";
import "../workspace/[workspaceId]/copilot/copilot.css";
import { DemoDashboard } from "./demo-dashboard";

export const metadata: Metadata = {
  title: "Mode Demo — INI LHO ITS! 2028",
  description: "Preview interaktif seluruh modul operasional panitia ILITS 2028 dengan data contoh lokal.",
};

export default function DemoPage() {
  return <DemoDashboard />;
}
