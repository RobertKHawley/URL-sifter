import { useActivityLogStore } from "../state/activityLogStore";
import { ActivityIcon, TrashIcon } from "./icons";
import { Badge, Button, Details, EmptyState } from "./ui";

export function ActivityLog({
  limit,
  showClear = false,
  compact = false,
}: {
  limit?: number;
  showClear?: boolean;
  compact?: boolean;
}) {
  const entries = useActivityLogStore((state) => state.entries);
  const clear = useActivityLogStore((state) => state.clear);
  const visible = typeof limit === "number" ? entries.slice(0, limit) : entries;

  if (visible.length === 0) {
    return (
      <EmptyState icon={<ActivityIcon size={30} />} title="No activity yet">
        Requests, selector resolutions, and decisions will appear here as the extension works.
      </EmptyState>
    );
  }

  return (
    <div className={`activity-log ${compact ? "activity-log--compact" : ""}`.trim()}>
      <div className="activity-log-header">
        <span className="subtle">{entries.length} event{entries.length === 1 ? "" : "s"} in this tab</span>
        {showClear ? (
          <Button size="sm" variant="ghost" onClick={clear}>
            <TrashIcon size={15} /> Clear
          </Button>
        ) : null}
      </div>
      <ol className="activity-list">
        {visible.map((entry) => (
          <li key={entry.id} className={`activity-item activity-item--${entry.level}`}>
            <div className="activity-dot" aria-hidden="true" />
            <div className="activity-content">
              <div className="activity-meta">
                <span className="activity-time">
                  {new Date(entry.at).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                    second: "2-digit",
                  })}
                </span>
                <Badge
                  tone={
                    entry.level === "error"
                      ? "bad"
                      : entry.level === "warning"
                        ? "warn"
                        : entry.level === "success"
                          ? "good"
                          : "neutral"
                  }
                >
                  {entry.kind}
                </Badge>
              </div>
              <div className="activity-message">{entry.message}</div>
              {entry.detail || entry.requestJson || entry.responseJson ? (
                <Details summary="Details and payload">
                  {entry.detail ? <pre className="code-block code-block--text">{entry.detail}</pre> : null}
                  {entry.requestJson ? (
                    <div className="payload-block">
                      <span className="payload-label">Request</span>
                      <pre className="code-block">{entry.requestJson}</pre>
                    </div>
                  ) : null}
                  {entry.responseJson ? (
                    <div className="payload-block">
                      <span className="payload-label">Response</span>
                      <pre className="code-block">{entry.responseJson}</pre>
                    </div>
                  ) : null}
                </Details>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
