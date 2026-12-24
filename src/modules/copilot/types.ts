export interface CopilotSubEventSummary {
  id: string;
  name: string;
  tasksTotal: number;
  tasksDone: number;
  pendingProgress: number;
  stationsTotal: number;
  stationsReady: number;
  nextRundown: Array<{ title: string; start: string; station: string | null }>;
}

export interface CopilotContext {
  workspaceName: string;
  roleLabel: string;
  financeSummary: {
    income: string;
    outgoing: string;
    balance: string;
  } | null;
  subEvents: CopilotSubEventSummary[];
  recentAnnouncements: Array<{
    kind: string;
    title: string;
    subEvent: string | null;
    createdAt: string;
  }>;
  docsCount: number;
  docTitles: string[];
}

export interface CopilotAnswer {
  answer: string;
  source: "gemini" | "heuristic";
  model?: string;
  note?: string;
}
