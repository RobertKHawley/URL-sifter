import { formatLogicValue } from "../../shared/logic";
import type { LogicEvaluation, LogicExpression } from "../../shared/types";
import { Badge, OutcomeBadge } from "./ui";

interface ExpressionEntry {
  key: string;
  name: string;
  evaluation: LogicEvaluation;
}

export function ExpressionResults({
  expressions,
  rules,
  legacyRule,
  layout = "inline",
}: {
  expressions: LogicExpression[];
  rules?: Record<string, LogicEvaluation>;
  legacyRule?: LogicEvaluation;
  layout?: "inline" | "stack";
}) {
  const entries: ExpressionEntry[] = expressions.flatMap((expression) => {
    const evaluation = rules?.[expression.id];
    return evaluation
      ? [{ key: expression.id, name: expression.name, evaluation }]
      : [];
  });

  if (entries.length === 0 && legacyRule) {
    entries.push({ key: "legacy", name: "Pass rule", evaluation: legacyRule });
  }

  if (entries.length === 0) {
    return <span className="subtle">—</span>;
  }

  if (layout === "stack") {
    return (
      <div className="expression-results expression-results--stack">
        {entries.map((entry) => (
          <div className="detail-check" key={entry.key}>
            <div>
              <strong>{entry.name}</strong>
              <span className="subtle">
                {formatLogicValue(entry.evaluation)}
                {entry.evaluation.kind === "score"
                  ? ` · threshold ${entry.evaluation.threshold}`
                  : ""}
              </span>
            </div>
            <OutcomeBadge outcome={entry.evaluation.passed ? "pass" : "fail"} />
          </div>
        ))}
      </div>
    );
  }

  return (
    <span className="expression-results expression-results--inline">
      {entries.map((entry) => (
        <span className="check-cell" key={entry.key}>
          <Badge tone={entry.evaluation.passed ? "good" : "bad"}>{entry.name}</Badge>
          <code>{formatLogicValue(entry.evaluation)}</code>
          <Badge tone={entry.evaluation.passed ? "good" : "bad"}>
            {entry.evaluation.passed ? "pass" : "fail"}
          </Badge>
        </span>
      ))}
    </span>
  );
}
