import { Fragment, useRef, type ReactNode } from "react";
import { analyzeLogic, type LogicBracketInfo, type LogicValueType } from "../../shared/logic";
import type { LogicExpression } from "../../shared/types";
import { ChevronDownIcon, ChevronUpIcon, CopyIcon, PlusIcon, TrashIcon } from "./icons";
import { Button, Details, Field } from "./ui";

export interface LogicReferenceOption {
  ref: string;
  label: string;
}

type InsertMode = "operator" | "word" | "function" | "open" | "close" | "raw" | "not";

interface PaletteToken {
  label: string;
  insert: string;
  mode: InsertMode;
  title: string;
}

const DIGITS: PaletteToken[] = Array.from({ length: 10 }, (_, digit) => ({
  label: String(digit),
  insert: String(digit),
  mode: "raw",
  title: `Insert ${digit}`,
}));

const FLOAT_TOKENS: PaletteToken[] = [
  ...DIGITS,
  { label: ".", insert: ".", mode: "raw", title: "Decimal point (float literal)" },
  { label: "+", insert: "+", mode: "operator", title: "Float addition" },
  { label: "-", insert: "-", mode: "operator", title: "Float subtraction or unary minus" },
  { label: "*", insert: "*", mode: "operator", title: "Float multiplication" },
  { label: "/", insert: "/", mode: "operator", title: "Float division (division by zero is an error)" },
  { label: "<", insert: "<", mode: "operator", title: "Float less than" },
  { label: ">", insert: ">", mode: "operator", title: "Float greater than" },
  { label: "(", insert: "(", mode: "open", title: "Grouping brackets" },
  { label: ")", insert: ")", mode: "close", title: "Grouping brackets" },
  { label: "SUM()", insert: "SUM", mode: "function", title: "Sum float arguments, or enabled scores with no arguments" },
  {
    label: "INT_TO_FLOAT()",
    insert: "INT_TO_FLOAT",
    mode: "function",
    title: "Convert an integer expression to a float",
  },
];

const INTEGER_TOKENS: PaletteToken[] = [
  ...DIGITS,
  { label: "+", insert: "+", mode: "operator", title: "Integer addition" },
  { label: "-", insert: "-", mode: "operator", title: "Integer subtraction or unary minus" },
  { label: "<", insert: "<", mode: "operator", title: "Integer less than" },
  { label: ">", insert: ">", mode: "operator", title: "Integer greater than" },
  { label: "<=", insert: "<=", mode: "operator", title: "Integer less than or equal" },
  { label: ">=", insert: ">=", mode: "operator", title: "Integer greater than or equal" },
  { label: "=", insert: "=", mode: "operator", title: "Integer equality" },
  { label: "!=", insert: "!=", mode: "operator", title: "Integer inequality" },
  { label: "(", insert: "(", mode: "open", title: "Grouping brackets" },
  { label: ")", insert: ")", mode: "close", title: "Grouping brackets" },
  { label: "COUNT()", insert: "COUNT", mode: "function", title: "Count true boolean arguments, or enabled checks that passed" },
  {
    label: "COUNT_TOTAL()",
    insert: "COUNT_TOTAL",
    mode: "function",
    title: "Count boolean arguments whether true or false, or all threshold-enabled checks",
  },
  { label: "INT_SUM()", insert: "INT_SUM", mode: "function", title: "Sum one or more integer arguments" },
  {
    label: "INT_TO_FLOAT()",
    insert: "INT_TO_FLOAT",
    mode: "function",
    title: "Convert an integer expression to a float",
  },
];

const BOOLEAN_TOKENS: PaletteToken[] = [
  { label: "TRUE", insert: "TRUE", mode: "word", title: "Boolean true" },
  { label: "FALSE", insert: "FALSE", mode: "word", title: "Boolean false" },
  { label: "NOT", insert: "NOT", mode: "not", title: "Boolean negation" },
  { label: "AND", insert: "AND", mode: "operator", title: "Boolean AND" },
  { label: "OR", insert: "OR", mode: "operator", title: "Boolean OR" },
  { label: "=", insert: "=", mode: "operator", title: "Boolean equality" },
  { label: "!=", insert: "!=", mode: "operator", title: "Boolean inequality" },
  { label: "(", insert: "(", mode: "open", title: "Grouping brackets" },
  { label: ")", insert: ")", mode: "close", title: "Grouping brackets" },
  { label: "ANY()", insert: "ANY", mode: "function", title: "True if any boolean argument is true, or any enabled check passed" },
  { label: "ALL()", insert: "ALL", mode: "function", title: "True if every boolean argument is true, or every enabled check passed" },
];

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
            returns <code>TRUE</code>. Every expression must return a boolean; blank expressions
            are invalid.
          </li>
          <li>
            Types are strict. Integer and float values do not mix, and booleans are never treated
            as numbers. Float literals need a decimal point (<code>1.0</code>); integer literals do
            not (<code>1</code>). Use <code>INT_TO_FLOAT(...)</code> to convert an integer to a
            float.
          </li>
          <li>
            Floats support <code>+ - * /</code> and comparisons <code>&lt;</code> and{" "}
            <code>&gt;</code> only. Integers support <code>+ -</code> and comparisons{" "}
            <code>&lt; &gt; &lt;= &gt;= = !=</code>. Booleans support <code>NOT</code>,{" "}
            <code>AND</code>, <code>OR</code>, <code>=</code>, and <code>!=</code>. Express float{" "}
            <code>&gt;=</code> with <code>NOT (f1 &lt; 0.7)</code>.
          </li>
          <li>
            <code>f1</code> is a float score. <code>PASS(f1)</code> is the boolean threshold
            verdict; it is true when that {stageLabel}&apos;s thresholds are switched off.
          </li>
          <li>
            Zero-argument <code>ANY()</code>, <code>ALL()</code>, <code>COUNT()</code>,{" "}
            <code>COUNT_TOTAL()</code>, and <code>SUM()</code> use only {stageLabel}s with
            thresholds switched on. <code>COUNT()</code> counts passes;{" "}
            <code>COUNT_TOTAL()</code> counts passes and failures together. With arguments, all
            functions expect booleans except <code>SUM()</code> (floats) and{" "}
            <code>INT_SUM()</code> (one or more integers). <code>INT_TO_FLOAT()</code> converts an
            integer to a float.
          </li>
          <li>
            Precedence: brackets, unary <code>-</code>, <code>* /</code>, <code>+ -</code>,
            comparisons and equality, <code>NOT</code>, <code>AND</code>, <code>OR</code>.
            Comparison chains are evaluated left-to-right. Division by zero is an error.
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
  const highlight = useRef<HTMLPreElement>(null);
  const name = expression.name.trim() || `Expression ${index + 1}`;
  const allowedRefs = refs.map((item) => item.ref);
  const analysis = analyzeLogic(expression.expression, allowedRefs);

  const insert = (token: PaletteToken) => {
    const element = textarea.current;
    if (!element || disabled) return;
    const start = element.selectionStart ?? expression.expression.length;
    const end = element.selectionEnd ?? start;
    const selected = expression.expression.slice(start, end);
    const before = expression.expression.slice(0, start);
    const after = expression.expression.slice(end);

    let insertion = "";
    let cursorOffset = 0;

    switch (token.mode) {
      case "function": {
        insertion = selected ? `${token.insert}(${selected})` : `${token.insert}()`;
        cursorOffset = selected ? insertion.length : token.insert.length + 1;
        break;
      }
      case "open": {
        insertion = selected ? `(${selected})` : "()";
        cursorOffset = selected ? insertion.length : 1;
        break;
      }
      case "not": {
        insertion = selected ? `NOT (${selected})` : "NOT ";
        cursorOffset = insertion.length;
        break;
      }
      case "close":
      case "raw": {
        insertion = token.insert;
        cursorOffset = insertion.length;
        break;
      }
      case "operator": {
        insertion = token.insert;
        cursorOffset = insertion.length;
        break;
      }
      case "word": {
        insertion = token.insert;
        cursorOffset = insertion.length;
        break;
      }
    }

    if (token.mode === "raw" || token.mode === "close") {
      const next = `${before}${insertion}${after}`;
      onChange({ expression: next });
      const position = start + cursorOffset;
      focusAt(position, position);
      return;
    }

    if (token.mode === "not" && !selected) {
      const next = `${before}${insertion}${after}`;
      onChange({ expression: next });
      const position = start + insertion.length;
      focusAt(position, position);
      return;
    }

    const needsSpaceBefore =
      before.length > 0 && !/[\s(,]$/.test(before) && !/^[),.]$/.test(insertion);
    const needsSpaceAfter =
      after.length > 0 && !/^[\s),.]/.test(after) && !/^$/.test(insertion);
    const prefix = needsSpaceBefore ? " " : "";
    const suffix = needsSpaceAfter ? " " : "";
    const next = `${before}${prefix}${insertion}${suffix}${after}`;
    onChange({ expression: next });
    const position = before.length + prefix.length + cursorOffset;
    focusAt(position, position);

    function focusAt(selectionStart: number, selectionEnd: number) {
      requestAnimationFrame(() => {
        element?.focus();
        element?.setSelectionRange(selectionStart, selectionEnd);
      });
    }
  };

  const syncScroll = () => {
    if (!textarea.current || !highlight.current) return;
    highlight.current.scrollTop = textarea.current.scrollTop;
    highlight.current.scrollLeft = textarea.current.scrollLeft;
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

      <Field label="Expression" error={analysis.error ?? undefined}>
        <div
          className={`logic-editor-shell ${disabled ? "logic-editor-shell--disabled" : ""}`.trim()}
        >
          <pre ref={highlight} className="logic-highlight" aria-hidden="true">
            <HighlightedExpression expression={expression.expression} brackets={analysis.brackets} />
            {"\n"}
          </pre>
          <textarea
            ref={textarea}
            className="textarea logic-expression logic-expression--input"
            rows={4}
            value={expression.expression}
            onChange={(event) => onChange({ expression: event.target.value })}
            onScroll={syncScroll}
            disabled={disabled}
            spellCheck={false}
            placeholder="e.g. (f1 > 0.7) AND PASS(f2)"
            aria-label={`Expression ${index + 1} logic`}
          />
        </div>
      </Field>

      <div className="logic-type-legend" aria-label="Bracket colour legend">
        <span className="logic-legend-item">
          <span className="logic-swatch logic-swatch--boolean" /> Boolean brackets
        </span>
        <span className="logic-legend-item">
          <span className="logic-swatch logic-swatch--float" /> Float brackets
        </span>
        <span className="logic-legend-item">
          <span className="logic-swatch logic-swatch--integer" /> Integer brackets
        </span>
        <span className="logic-legend-item logic-legend-item--result">
          {analysis.valueType && !analysis.error
            ? `Returns ${analysis.valueType}`
            : "Expression must return a boolean"}
        </span>
      </div>

      {refs.length > 0 ? (
        <div className="logic-palette-group">
          <span className="logic-palette-label">References</span>
          <div className="logic-toolbar" aria-label={`Expression ${name} check references`}>
            {refs.map((item) => (
              <Fragment key={item.ref}>
                <button
                  type="button"
                  className="logic-chip logic-chip--ref logic-chip--float"
                  onClick={() =>
                    insert({
                      label: item.ref,
                      insert: item.ref,
                      mode: "word",
                      title: `Insert score ${item.label}`,
                    })
                  }
                  disabled={disabled}
                  title={`Score for ${item.label} (float)`}
                >
                  <code>{item.ref}</code>
                  <span>{item.label}</span>
                </button>
                <button
                  type="button"
                  className="logic-chip logic-chip--ref logic-chip--boolean"
                  onClick={() =>
                    insert({
                      label: `PASS(${item.ref})`,
                      insert: `PASS(${item.ref})`,
                      mode: "word",
                      title: `Insert pass verdict for ${item.label}`,
                    })
                  }
                  disabled={disabled}
                  title={`Pass verdict for ${item.label} (boolean)`}
                >
                  <code>PASS({item.ref})</code>
                </button>
              </Fragment>
            ))}
          </div>
        </div>
      ) : null}

      <PaletteGroup
        label="Boolean"
        type="boolean"
        tokens={BOOLEAN_TOKENS}
        disabled={disabled}
        onInsert={insert}
      />
      <PaletteGroup
        label="Float"
        type="float"
        tokens={FLOAT_TOKENS}
        disabled={disabled}
        onInsert={insert}
      />
      <PaletteGroup
        label="Integer"
        type="integer"
        tokens={INTEGER_TOKENS}
        disabled={disabled}
        onInsert={insert}
      />
    </div>
  );
}

function PaletteGroup({
  label,
  type,
  tokens,
  disabled,
  onInsert,
}: {
  label: string;
  type: LogicValueType;
  tokens: PaletteToken[];
  disabled: boolean;
  onInsert: (token: PaletteToken) => void;
}) {
  return (
    <div className="logic-palette-group">
      <span className="logic-palette-label">
        <span className={`logic-swatch logic-swatch--${type}`} /> {label} operators and values
      </span>
      <div className="logic-toolbar" aria-label={`${label} expression helpers`}>
        {tokens.map((token) => (
          <button
            key={`${type}_${token.label}`}
            type="button"
            className={`logic-chip logic-chip--${type} ${
              token.mode === "raw" ? "logic-chip--digit" : ""
            }`.trim()}
            onClick={() => onInsert(token)}
            disabled={disabled}
            title={token.title}
          >
            <code>{token.label}</code>
          </button>
        ))}
      </div>
    </div>
  );
}

function HighlightedExpression({
  expression,
  brackets,
}: {
  expression: string;
  brackets: LogicBracketInfo[];
}): ReactNode {
  if (!expression) return null;
  const bracketTypes = new Map<number, LogicValueType | null>();
  for (const bracket of brackets) {
    bracketTypes.set(bracket.start, bracket.type);
    bracketTypes.set(bracket.end, bracket.type);
  }
  const nodes: ReactNode[] = [];
  let plainStart = 0;
  for (let index = 0; index < expression.length; index += 1) {
    const type = bracketTypes.get(index);
    if (type === undefined) continue;
    if (index > plainStart) nodes.push(expression.slice(plainStart, index));
    nodes.push(
      <span
        key={`${index}_${expression[index]}`}
        className={`logic-bracket logic-bracket--${type ?? "unknown"}`}
      >
        {expression[index]}
      </span>,
    );
    plainStart = index + 1;
  }
  if (plainStart < expression.length) nodes.push(expression.slice(plainStart));
  return <>{nodes}</>;
}
