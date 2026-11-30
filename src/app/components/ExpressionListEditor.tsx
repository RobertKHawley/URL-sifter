import { useRef } from "react";
import { validateLogicRule } from "../../shared/logic";
import type { LogicExpression } from "../../shared/types";
import { ChevronDownIcon, ChevronUpIcon, CopyIcon, PlusIcon, TrashIcon } from "./icons";
import { Button, Details, Field } from "./ui";

export interface LogicReferenceOption {
  ref: string;
  label: string;
}

export function ExpressionListEditor({
  title,
  description,
  emptyText,
  expressions,
  refs,
  disabled = false,
  stageLabel,
  onAdd,
  onChange,
  onRemove,
  onMove,
  onDuplicate,
}: {
  title: string;
  description: string;
  emptyText: string;
  expressions: LogicExpression[];
  refs: LogicReferenceOption[];
  disabled?: boolean;
  stageLabel: "filter" | "check";
  onAdd: () => void;
  onChange: (id: string, patch: Partial<LogicExpression>) => void;
  onRemove: (id: string) => void;
  onMove: (id: string, direction: -1 | 1) => void;
  onDuplicate: (id: string) => void;
}) {
  return (
    <div className="logic-editor expression-list">
      <div className="logic-editor-heading">
        <div>
          <h4>{title}</h4>
          <p className="subtle">{description}</p>
        </div>
        <Button size="sm" onClick={onAdd} disabled={disabled}>
          <PlusIcon size={15} /> Add expression
        </Button>
      </div>

      {expressions.length === 0 ? (
        <div className="subtle-panel">
          <strong>No expressions.</strong> {emptyText}
        </div>
      ) : (
        <div className="rule-list">
          {expressions.map((expression, index) => (
            <ExpressionCard
              key={expression.id}
              expression={expression}
              index={index}
              total={expressions.length}
              refs={refs}
              disabled={disabled}
              stageLabel={stageLabel}
              onChange={(patch) => onChange(expression.id, patch)}
              onRemove={() => onRemove(expression.id)}
              onMove={(direction) => onMove(expression.id, direction)}
              onDuplicate={() => onDuplicate(expression.id)}
            />
          ))}
        </div>
      )}

      <Details summary="How expressions work">
        <ul className="help-list">
          <li>
            Every named expression is an <strong>additional</strong> condition. A row or page
            passes only when every {stageLabel} with thresholds enabled passes and every expression
            passes.
          </li>
          <li>
            <code>AND</code> multiplies scores; <code>OR</code> adds them; <code>NOT x</code> is{" "}
            <code>1.0 - x</code>. These are the score equivalents of boolean logic.
          </li>
          <li>
            <code>COUNT()</code> counts all {stageLabel}s in this stage that passed their own
            yes/no thresholds. <code>SUM()</code> totals all scores. Both also accept named
            references: <code>COUNT(f1, f2)</code> and <code>SUM(f1, f2)</code>.
          </li>
          <li>
            A boolean expression passes when true. A numeric expression passes when it reaches its
            score threshold. New expressions start at <code>0</code>; set a higher threshold for
            scores.
          </li>
        </ul>
      </Details>
    </div>
  );
}

function ExpressionCard({
  expression,
  index,
  total,
  refs,
  disabled,
  stageLabel,
  onChange,
  onRemove,
  onMove,
  onDuplicate,
}: {
  expression: LogicExpression;
  index: number;
  total: number;
  refs: LogicReferenceOption[];
  disabled: boolean;
  stageLabel: "filter" | "check";
  onChange: (patch: Partial<LogicExpression>) => void;
  onRemove: () => void;
  onMove: (direction: -1 | 1) => void;
  onDuplicate: () => void;
}) {
  const textarea = useRef<HTMLTextAreaElement>(null);
  const name = expression.name.trim() || `Expression ${index + 1}`;
  const error = validateLogicRule(
    expression,
    refs.map((item) => item.ref),
    `expression “${name}”`,
  );

  const insert = (token: string) => {
    const element = textarea.current;
    if (!element || disabled) return;
    const start = element.selectionStart ?? expression.expression.length;
    const end = element.selectionEnd ?? start;
    const selected = expression.expression.slice(start, end);
    let insertion = token;
    if (selected && (token === "(" || token === "COUNT()" || token === "SUM()")) {
      insertion = token.replace("()", `(${selected})`);
      if (token === "(") insertion = `(${selected})`;
    }
    const before = expression.expression.slice(0, start);
    const after = expression.expression.slice(end);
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
    <div className="rule-card expression-card">
      <div className="rule-header">
        <div className="rule-title">
          <span className="expression-index">{index + 1}</span>
          <input
            className="input input--title"
            value={expression.name}
            onChange={(event) => onChange({ name: event.target.value })}
            placeholder="Expression name"
            disabled={disabled}
            aria-label={`Expression ${index + 1} name`}
          />
        </div>
        <div className="rule-actions">
          <button
            className="icon-button"
            type="button"
            onClick={() => onMove(-1)}
            disabled={disabled || index === 0}
            aria-label={`Move expression ${name} up`}
            title="Move up"
          >
            <ChevronUpIcon size={17} />
          </button>
          <button
            className="icon-button"
            type="button"
            onClick={() => onMove(1)}
            disabled={disabled || index === total - 1}
            aria-label={`Move expression ${name} down`}
            title="Move down"
          >
            <ChevronDownIcon size={17} />
          </button>
          <button
            className="icon-button"
            type="button"
            onClick={onDuplicate}
            disabled={disabled}
            aria-label={`Duplicate expression ${name}`}
            title="Duplicate expression"
          >
            <CopyIcon size={16} />
          </button>
          <button
            className="icon-button"
            type="button"
            onClick={onRemove}
            disabled={disabled}
            aria-label={`Remove expression ${name}`}
            title="Remove expression"
          >
            <TrashIcon size={17} />
          </button>
        </div>
      </div>

      <Field label="Expression" error={error}>
        <textarea
          ref={textarea}
          className="textarea logic-expression"
          rows={3}
          value={expression.expression}
          onChange={(event) => onChange({ expression: event.target.value })}
          disabled={disabled}
          spellCheck={false}
          placeholder="e.g. (f1 AND f2) OR SUM() > 1.5"
          aria-label={`Expression ${index + 1} logic`}
        />
      </Field>

      <div className="logic-toolbar" aria-label={`Expression ${name} helpers`}>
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
            value={expression.scoreThreshold}
            onChange={(event) => onChange({ scoreThreshold: Number(event.target.value) })}
            disabled={disabled}
            aria-label={`Expression ${index + 1} score threshold`}
          />
        </Field>
        <p className="subtle">
          A boolean result passes when true. A numeric result passes when it is at least this
          threshold. Every {stageLabel} with thresholds enabled must also pass.
        </p>
      </div>
    </div>
  );
}
