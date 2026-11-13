import { useRef } from "react";
import { validateLogicRule } from "../../shared/logic";
import type { LogicRule } from "../../shared/types";
import { Details, Field } from "./ui";

export interface LogicReferenceOption {
  ref: string;
  label: string;
}

export function LogicRuleEditor({
  title,
  description,
  rule,
  refs,
  onChange,
  disabled = false,
  gateWithChecks,
}: {
  title: string;
  description: string;
  rule: LogicRule;
  refs: LogicReferenceOption[];
  onChange: (patch: Partial<LogicRule>) => void;
  disabled?: boolean;
  gateWithChecks?: "filter" | "check";
}) {
  const textarea = useRef<HTMLTextAreaElement>(null);
  const error = validateLogicRule(rule, refs.map((item) => item.ref));

  const insert = (token: string) => {
    const element = textarea.current;
    if (!element || disabled) return;
    const start = element.selectionStart ?? rule.expression.length;
    const end = element.selectionEnd ?? start;
    const selected = rule.expression.slice(start, end);
    let insertion = token;
    if (selected && (token === "(" || token === "COUNT()" || token === "SUM()")) {
      insertion = token.replace("()", `(${selected})`);
      if (token === "(") insertion = `(${selected})`;
    }
    const before = rule.expression.slice(0, start);
    const after = rule.expression.slice(end);
    const needsSpaceBefore = before.length > 0 && !/[\s(]$/.test(before);
    const needsSpaceAfter = after.length > 0 && !/^[\s),<>]/.test(after);
    const next = `${before}${needsSpaceBefore ? " " : ""}${insertion}${needsSpaceAfter ? " " : ""}${after}`;
    onChange({ expression: next });
    requestAnimationFrame(() => {
      const position = before.length + (needsSpaceBefore ? 1 : 0) + insertion.length;
      element.focus();
      element.setSelectionRange(position, position);
    });
  };

  return (
    <div className="logic-editor">
      <div className="logic-editor-heading">
        <div>
          <h4>{title}</h4>
          <p className="subtle">{description}</p>
        </div>
      </div>

      <Field
        label="Pass expression"
        hint={
          gateWithChecks
            ? `Optional extra condition. Every ${gateWithChecks} with thresholds enabled must also pass. Use check references, brackets, AND / OR / NOT, + - *, comparisons, COUNT(), and SUM().`
            : "Leave blank to require every check to pass. Use check references, brackets, AND / OR / NOT, + - *, comparisons, COUNT(), and SUM()."
        }
        error={error}
      >
        <textarea
          ref={textarea}
          className="textarea logic-expression"
          rows={3}
          value={rule.expression}
          onChange={(event) => onChange({ expression: event.target.value })}
          disabled={disabled}
          spellCheck={false}
          placeholder="e.g. (f1 AND f2) OR SUM() > 1.5"
          aria-label={`${title} pass expression`}
        />
      </Field>

      <div className="logic-toolbar" aria-label={`${title} expression helpers`}>
        {refs.map((item) => (
          <button
            key={item.ref}
            type="button"
            className="logic-chip logic-chip--ref"
            onClick={() => insert(item.ref)}
            disabled={disabled}
            title={`Insert ${item.label}`}
          >
            <code>{item.ref}</code>
            <span>{item.label}</span>
          </button>
        ))}
        <span className="logic-toolbar-divider" />
        {["AND", "OR", "NOT", "(", ")", "<", ">", "COUNT()", "SUM()"].map((token) => (
          <button
            key={token}
            type="button"
            className="logic-chip"
            onClick={() => insert(token)}
            disabled={disabled}
          >
            <code>{token}</code>
          </button>
        ))}
      </div>

      <div className="logic-threshold">
        <Field
          label="Score threshold"
          hint="Only used when the expression returns a score. Scores may exceed 1."
        >
          <input
            className="input input--short"
            type="number"
            min={0}
            max={10000}
            step={0.1}
            value={rule.scoreThreshold}
            onChange={(event) => onChange({ scoreThreshold: Number(event.target.value) })}
            disabled={disabled}
          />
        </Field>
        <p className="subtle">
          {gateWithChecks
            ? rule.expression.trim()
              ? `A boolean result passes when true. A numeric result passes when it is at least this threshold. Every ${gateWithChecks} with thresholds enabled must also pass.`
              : "With no expression, the individual yes/no thresholds for every check decide the result."
            : rule.expression.trim()
              ? "A boolean result passes when true. A numeric result passes when it is at least this threshold."
              : "With no expression, the individual yes/no thresholds for every check decide the result."}
        </p>
      </div>

      <Details summary="How the expression operators work">
        <ul className="help-list">
          <li>
            <code>AND</code> multiplies scores; <code>OR</code> adds them; <code>NOT x</code> is{" "}
            <code>1.0 - x</code>. These are the score equivalents of boolean logic.
          </li>
          <li>
            <code>COUNT()</code> counts all checks in this stage that passed their own yes/no
            thresholds. <code>SUM()</code> totals all check scores. Both also accept named checks:
            <code>COUNT(f1, f2)</code> and <code>SUM(f1, f2)</code>.
          </li>
          <li>
            Comparisons such as <code>SUM() &gt; 1.2</code> or{" "}
            <code>f1 &lt; 0.4</code> turn scores into booleans. Brackets control grouping.
          </li>
          <li>
            Scores stay positive with the supported operations: scores and counts are added or
            multiplied, and <code>NOT</code> subtracts a score from 1.
          </li>
        </ul>
      </Details>
    </div>
  );
}
