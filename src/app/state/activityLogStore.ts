import { create } from "zustand";
import {
  MAX_DETAILED_LOG_ENTRIES,
  MAX_LOG_ENTRIES,
  MAX_LOG_PAYLOAD_CHARS,
} from "../../shared/constants";

export type LogLevel = "info" | "success" | "warning" | "error";

export interface LogEntry {
  id: string;
  at: number;
  level: LogLevel;
  kind: string;
  message: string;
  detail?: string;
  requestJson?: string;
  responseJson?: string;
}

export interface LogInput {
  level: LogLevel;
  kind: string;
  message: string;
  detail?: string;
  request?: unknown;
  response?: unknown;
}

interface ActivityLogStore {
  entries: LogEntry[];
  add: (entry: LogInput) => void;
  clear: () => void;
}

let idCounter = 0;

function nextId(): string {
  idCounter += 1;
  return `log_${Date.now()}_${idCounter}`;
}

function truncateJson(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  try {
    const text = JSON.stringify(value, null, 2);
    if (text.length <= MAX_LOG_PAYLOAD_CHARS) return text;
    return `${text.slice(0, MAX_LOG_PAYLOAD_CHARS)}\n\n... truncated ...`;
  } catch {
    return String(value);
  }
}

export const useActivityLogStore = create<ActivityLogStore>((set) => ({
  entries: [],
  add: (input) =>
    set((state) => {
      const entry: LogEntry = {
        id: nextId(),
        at: Date.now(),
        level: input.level,
        kind: input.kind,
        message: input.message,
        detail: input.detail,
        requestJson: truncateJson(input.request),
        responseJson: truncateJson(input.response),
      };
      let entries = [entry, ...state.entries];
      const detailed = entries.filter((item) => item.requestJson || item.responseJson);
      if (detailed.length > MAX_DETAILED_LOG_ENTRIES) {
        const keep = new Set(detailed.slice(0, MAX_DETAILED_LOG_ENTRIES).map((item) => item.id));
        entries = entries.map((item) =>
          (item.requestJson || item.responseJson) && !keep.has(item.id)
            ? { ...item, requestJson: undefined, responseJson: undefined }
            : item,
        );
      }
      return { entries: entries.slice(0, MAX_LOG_ENTRIES) };
    }),
  clear: () => set({ entries: [] }),
}));

export function logActivity(input: LogInput): void {
  useActivityLogStore.getState().add(input);
}
